'use strict';

const express = require('express');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { Readable } = require('stream');

const app = express();
app.set('trust proxy', 1);

const PORT = Number(process.env.PORT) || 10000;
const ANIMEPAHE_API_URL = (process.env.ANIMEPAHE_API_URL || '').replace(/\/+$/, '');

app.use(cors());
app.use(express.json({ limit: '100kb' }));

// Built-in gzip compression for JSON, HTML, M3U8 & VTT (skip binary video & downloads)
app.use((req, res, next) => {
  const ae = String(req.headers['accept-encoding'] || '');
  if (
    !/\bgzip\b/i.test(ae) ||
    req.path === '/api/hls/seg.ts' ||
    req.path === '/api/media/stream' ||
    req.path === '/api/download'
  ) {
    return next();
  }
  const origSend = res.send.bind(res);
  res.send = (body) => {
    if (res.headersSent || res.getHeader('Content-Encoding')) return origSend(body);
    const ct = String(res.getHeader('Content-Type') || '');
    if (typeof body !== 'string' && !/json|text|html|javascript|mpegurl|vtt|xml|svg/i.test(ct)) {
      return origSend(body);
    }
    const buf = Buffer.isBuffer(body)
      ? body
      : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8');
    if (buf.length < 1024) return origSend(body);
    try {
      const gz = zlib.gzipSync(buf, { level: 5 });
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', String(gz.length));
      return origSend(gz);
    } catch {
      return origSend(body);
    }
  };
  next();
});

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const ALLANIME_API = 'https://api.allanime.day/api';
const ALLANIME_SITES = ['https://allanime.day', 'https://allmanga.to'];
const ALLANIME_REFERER = 'https://youtu-chan.com';
const ANIMEGG_BASE = 'https://www.animegg.org';
const ANIMEHEAVEN_BASE = 'https://animeheaven.me';
const KAA_BASE = 'https://kaa.lt';
const KAA_HLS_BASE = 'https://hls.krussdomi.com/manifest';
const ANIMESALT_BASE = 'https://animesalt.cx';
const MMANI_BASE = (process.env.MMANI_BASE_URL || 'https://mmani.bluesagenaturals.com').replace(/\/+$/, '');
const MMANI_ALT_BASE = 'https://mmani.com';
const PAHENIME_BASE = 'https://pahenime.com';
const ANIHQ_BASE = 'https://anihq.cc';
const HIANIME_BASE = 'https://hianime.at';

const XOR_KEY = Buffer.from('otaku-embed-v1');
const PROXY_HMAC_KEY = process.env.PROXY_HMAC_KEY
  ? crypto.createHash('sha256').update(process.env.PROXY_HMAC_KEY).digest()
  : crypto.randomBytes(32);

const POPULAR_GENRES = [
  'All', 'Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Horror', 'Mystery',
  'Psychological', 'Romance', 'Sci-Fi', 'Seinen', 'Shounen', 'Slice of Life',
  'Sports', 'Supernatural', 'Thriller',
];

const VALID_ID = /^[a-zA-Z0-9_-]{1,80}$/;
const VALID_EP = /^[0-9]{1,5}(\.[0-9]{1,2})?$/;
const VALID_QUALITIES = new Set(['auto', 'best', 'worst', '1080', '720', '480', '360', '1080p', '720p', '480p', '360p']);
const VALID_PROVIDERS = new Set([
  'auto', 'animepahe', 'allanime', 'kaa', 'animegg',
  'animesalt', 'pahenime', 'mmani', 'hianime', 'anihq', 'animeheaven',
]);

// Minimum MP4 size (8 MB) to reject AnimeHeaven decoy "Watch episode on AnimeHeaven.Me" clips
const MIN_VALID_MP4_BYTES = 8 * 1024 * 1024;

const ANDROID_LITE_HTML = "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"UTF-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0, maximum-scale=1.0\">\n<title>aero pahe \u2014 Android 5.1 Lite</title>\n<link href=\"https://fonts.googleapis.com/css2?family=Roboto+Condensed:ital,wght@0,500;0,600;0,700;1,500;1,600&display=swap\" rel=\"stylesheet\">\n<style>\n  * { box-sizing: border-box; margin: 0; padding: 0; }\n  html, body {\n    background: #000000;\n    color: #f4f4f5;\n    font-family: -apple-system, Roboto, \"Helvetica Neue\", Arial, sans-serif;\n    font-size: 14px;\n    line-height: 1.45;\n  }\n  a { color: inherit; text-decoration: none; }\n  button, input, select {\n    font-family: inherit;\n    font-size: 14px;\n    color: #f4f4f5;\n  }\n  .topbar {\n    background: #0a0a0c;\n    border-bottom: 1px solid #1e1e24;\n    padding: 10px 12px;\n  }\n  .topbar-inner {\n    max-width: 1120px;\n    margin: 0 auto;\n    overflow: hidden;\n  }\n  .brand {\n    float: left;\n    font-size: 20px;\n    font-weight: 700;\n    letter-spacing: -0.5px;\n    line-height: 36px;\n    cursor: pointer;\n  }\n  .brand span { color: #d5015b; }\n  .nav-links {\n    float: left;\n    margin-left: 16px;\n    line-height: 36px;\n  }\n  .nav-btn {\n    background: transparent;\n    border: 0;\n    color: #a1a1aa;\n    padding: 6px 10px;\n    cursor: pointer;\n    font-weight: 600;\n  }\n  .nav-btn.active {\n    color: #ffffff;\n    border-bottom: 2px solid #d5015b;\n  }\n  .search-form {\n    float: right;\n    margin-top: 2px;\n  }\n  .search-input {\n    background: #0d0d10;\n    border: 1px solid #26262e;\n    border-radius: 4px;\n    padding: 7px 10px;\n    width: 185px;\n    outline: none;\n  }\n  .search-input:focus { border-color: #d5015b; }\n  .search-submit {\n    background: #d5015b;\n    border: 0;\n    border-radius: 4px;\n    padding: 8px 12px;\n    color: #ffffff;\n    font-weight: 600;\n    cursor: pointer;\n    margin-left: 4px;\n  }\n  .notice-bar {\n    position: relative;\n    background: #d5015b;\n    color: #ffffff;\n    text-align: center;\n    padding: 8px 34px 8px 12px;\n    font-size: 13px;\n    line-height: 1.35;\n  }\n  .notice-close {\n    position: absolute;\n    right: 8px;\n    top: 50%;\n    margin-top: -12px;\n    background: transparent;\n    border: 0;\n    color: #ffffff;\n    font-size: 18px;\n    line-height: 24px;\n    width: 24px;\n    height: 24px;\n    cursor: pointer;\n  }\n  .wrap {\n    max-width: 1120px;\n    margin: 0 auto;\n    padding: 16px 12px 40px;\n  }\n  .section-head {\n    overflow: hidden;\n    margin-bottom: 14px;\n  }\n  .section-title {\n    float: left;\n    font-size: 26px;\n    font-weight: 300;\n    color: #ffffff;\n  }\n  .section-meta {\n    float: right;\n    font-size: 12px;\n    color: #8e8e98;\n    line-height: 32px;\n  }\n  .grid {\n    margin: 0 -6px;\n    font-size: 0;\n  }\n  .card-wide {\n    display: inline-block;\n    vertical-align: top;\n    width: 33.333%;\n    padding: 6px;\n    font-size: 14px;\n  }\n  .card-poster {\n    display: inline-block;\n    vertical-align: top;\n    width: 16.666%;\n    padding: 6px;\n    font-size: 13px;\n  }\n  .card-box {\n    background: #0d0d10;\n    border-radius: 2px;\n    overflow: hidden;\n    cursor: pointer;\n  }\n  .thumb-169 {\n    position: relative;\n    width: 100%;\n    padding-top: 56.25%;\n    background: #141418;\n    overflow: hidden;\n  }\n  .thumb-23 {\n    position: relative;\n    width: 100%;\n    padding-top: 142%;\n    background: #141418;\n    overflow: hidden;\n  }\n  .thumb-169 img, .thumb-23 img {\n    position: absolute;\n    top: 0;\n    left: 0;\n    width: 100%;\n    height: 100%;\n    object-fit: cover;\n  }\n  .scrim {\n    position: absolute;\n    left: 0;\n    right: 0;\n    bottom: 0;\n    padding: 28px 12px 10px;\n    background: linear-gradient(to top, rgba(0,0,0,0.88), rgba(0,0,0,0.28), rgba(0,0,0,0));\n    overflow: hidden;\n  }\n  .card-title-wide {\n    float: left;\n    max-width: 82%;\n    font-weight: 400;\n    color: #ffffff;\n    font-size: 15px;\n    white-space: nowrap;\n    overflow: hidden;\n    text-overflow: ellipsis;\n    text-shadow: 0 1px 3px rgba(0,0,0,0.9);\n  }\n  .card-ep-wide {\n    float: right;\n    font-weight: 400;\n    color: #ffffff;\n    font-size: 20px;\n    line-height: 1.1;\n    text-shadow: 0 1px 3px rgba(0,0,0,0.9);\n  }\n  .card-title {\n    font-weight: 600;\n    color: #ffffff;\n    font-size: 13px;\n    white-space: nowrap;\n    overflow: hidden;\n    text-overflow: ellipsis;\n  }\n  .card-sub {\n    color: #b4b4be;\n    font-size: 11px;\n    margin-top: 2px;\n  }\n  .poster-info {\n    padding: 8px;\n  }\n  .pager {\n    margin-top: 18px;\n    text-align: center;\n  }\n  .btn {\n    display: inline-block;\n    background: #141418;\n    border: 1px solid #272730;\n    color: #f4f4f5;\n    padding: 8px 12px;\n    border-radius: 6px;\n    cursor: pointer;\n    font-weight: 600;\n    margin: 3px;\n  }\n  .btn-primary {\n    background: #d5015b;\n    border-color: #d5015b;\n    color: #ffffff;\n  }\n  .btn:disabled {\n    opacity: 0.4;\n    cursor: default;\n  }\n  .az-bar {\n    margin-bottom: 12px;\n    background: #111114;\n    border: 1px solid #22222a;\n    border-radius: 4px;\n    padding: 8px;\n  }\n  .az-btn {\n    background: transparent;\n    border: 1px solid transparent;\n    color: #a1a1aa;\n    padding: 4px 7px;\n    margin: 2px;\n    cursor: pointer;\n    border-radius: 3px;\n    font-weight: 600;\n    font-size: 12px;\n  }\n  .az-btn.active {\n    background: #d5015b;\n    color: #ffffff;\n  }\n\n  /* AnimePahe Detail Hero + Tabs */\n  .detail-hero {\n    position: relative;\n    background: #000000;\n    padding: 18px 12px 20px;\n    text-align: center;\n    overflow: hidden;\n  }\n  .detail-hero-bg {\n    position: absolute;\n    left: 0;\n    top: 0;\n    width: 100%;\n    height: 100%;\n    object-fit: cover;\n    opacity: 0.45;\n  }\n  .detail-hero-grad {\n    position: absolute;\n    left: 0;\n    top: 0;\n    right: 0;\n    bottom: 0;\n    background: linear-gradient(to bottom, rgba(0,0,0,0.22), rgba(0,0,0,0.55), #000000);\n  }\n  .detail-hero-inner {\n    position: relative;\n    z-index: 2;\n  }\n  .detail-poster {\n    display: block;\n    width: 156px;\n    margin: 6px auto 14px;\n    box-shadow: 0 12px 32px rgba(0,0,0,0.9);\n  }\n  .detail-title {\n    font-size: 22px;\n    font-weight: 600;\n    color: #ffffff;\n    margin-bottom: 4px;\n  }\n  .detail-sub {\n    color: #d4d4d8;\n    font-size: 13px;\n  }\n  .detail-tabs {\n    border-bottom: 1px solid #1f1f26;\n    font-size: 0;\n    margin-bottom: 18px;\n    background: #000000;\n  }\n  .detail-tab {\n    display: inline-block;\n    width: 33.333%;\n    text-align: center;\n    padding: 13px 6px;\n    font-size: 15px;\n    color: #d4d4d8;\n    background: transparent;\n    border: 0;\n    border-bottom: 2px solid transparent;\n    cursor: pointer;\n  }\n  .detail-tab.active {\n    color: #ffffff;\n    border-bottom-color: #d5015b;\n  }\n  .detail-syn {\n    color: #f4f4f5;\n    font-size: 15px;\n    line-height: 1.68;\n    margin-bottom: 14px;\n  }\n  .detail-meta {\n    color: #c4c4cc;\n    font-size: 13px;\n    line-height: 1.7;\n    padding-top: 12px;\n    border-top: 1px solid #1b1b22;\n    margin-bottom: 16px;\n  }\n  .rel-group {\n    margin-bottom: 24px;\n  }\n  .rel-head {\n    border-bottom: 1px solid #26262e;\n    margin-bottom: 14px;\n  }\n  .rel-head-txt {\n    display: inline-block;\n    font-size: 18px;\n    font-weight: 400;\n    text-transform: uppercase;\n    letter-spacing: 0.4px;\n    color: #ffffff;\n    padding-bottom: 6px;\n    border-bottom: 2px solid #d5015b;\n    margin-bottom: -1px;\n  }\n  .rel-row {\n    overflow: hidden;\n    margin-bottom: 14px;\n    cursor: pointer;\n  }\n  .rel-thumb {\n    float: left;\n    width: 68px;\n    height: 68px;\n    border-radius: 5px;\n    object-fit: cover;\n    background: #141418;\n    margin-right: 12px;\n  }\n  .rel-body {\n    overflow: hidden;\n    padding-top: 2px;\n  }\n  .rel-title {\n    font-size: 15px;\n    font-weight: 600;\n    color: #ffffff;\n    white-space: nowrap;\n    overflow: hidden;\n    text-overflow: ellipsis;\n  }\n  .rel-info {\n    font-size: 13px;\n    color: #d4d4d8;\n    margin-top: 3px;\n  }\n  .rel-season {\n    font-size: 13px;\n    color: #b4b4be;\n    margin-top: 2px;\n  }\n\n  .ep-grid {\n    font-size: 0;\n    margin: 10px -4px 0;\n  }\n  .ep-item {\n    display: inline-block;\n    width: 12.5%;\n    padding: 4px;\n    font-size: 13px;\n  }\n  .ep-btn {\n    display: block;\n    width: 100%;\n    text-align: center;\n    background: #111114;\n    border: 1px solid #26262e;\n    color: #f4f4f5;\n    padding: 10px 4px;\n    border-radius: 4px;\n    cursor: pointer;\n    font-weight: 600;\n  }\n  .ep-btn.playing {\n    background: #d5015b;\n    border-color: #d5015b;\n    color: #ffffff;\n  }\n  .player-wrap {\n    background: #000000;\n    border: 1px solid #25252f;\n    border-radius: 4px;\n    overflow: hidden;\n    margin-bottom: 14px;\n  }\n  .vid-stage {\n    position: relative;\n    background: #000000;\n    width: 100%;\n    height: 240px;\n    overflow: hidden;\n    display: -webkit-box;\n    display: -webkit-flex;\n    display: flex;\n    -webkit-box-align: center;\n    -webkit-align-items: center;\n    align-items: center;\n    -webkit-box-pack: center;\n    -webkit-justify-content: center;\n    justify-content: center;\n    -webkit-user-select: none;\n    user-select: none;\n  }\n  .vid-stage:-webkit-full-screen { width: 100%; height: 100%; max-height: 100%; }\n  .vid-stage:fullscreen { width: 100%; height: 100%; max-height: 100%; }\n  .vid-frame {\n    position: relative;\n    background: #000000;\n    overflow: hidden;\n    width: 100%;\n    height: 100%;\n  }\n  .player-bar {\n    background: #0b0b0d;\n    border-top: 1px solid #25252f;\n    padding: 10px 12px;\n  }\n  .vid-frame video {\n    display: block;\n    width: 100%;\n    height: 100%;\n    background: #000000;\n  }\n  .buf-overlay {\n    position: absolute;\n    left: 0;\n    right: 0;\n    top: 0;\n    bottom: 0;\n    z-index: 25;\n    background: rgba(0,0,0,0.45);\n    display: none;\n    text-align: center;\n    pointer-events: none;\n  }\n  .buf-badge {\n    position: absolute;\n    left: 50%;\n    top: 50%;\n    width: 128px;\n    margin-left: -64px;\n    margin-top: -42px;\n    text-align: center;\n  }\n  .buf-circle {\n    display: inline-block;\n    width: 54px;\n    height: 54px;\n    line-height: 50px;\n    border-radius: 27px;\n    border: 2px solid #d5015b;\n    background: rgba(0,0,0,0.82);\n    font-size: 26px;\n  }\n  .buf-txt {\n    margin-top: 6px;\n    font-size: 12px;\n    color: #f4f4f5;\n    background: rgba(0,0,0,0.7);\n    padding: 2px 8px;\n    border-radius: 4px;\n    display: inline-block;\n  }\n  .sub-layer {\n    position: absolute;\n    left: 0;\n    right: 0;\n    bottom: 2.4%;\n    z-index: 20;\n    padding: 0 3.5%;\n    text-align: center;\n    pointer-events: none;\n    display: none;\n  }\n  .sub-line-wrap {\n    display: block;\n    position: relative;\n    margin: 0 auto;\n    line-height: 1.15;\n    font-family: \"Roboto Condensed\", \"Trebuchet MS\", \"Arial Narrow\", Roboto, Arial, sans-serif;\n    font-weight: 600;\n    letter-spacing: 0.015em;\n    -webkit-font-smoothing: antialiased;\n  }\n  .sub-stroke {\n    position: absolute;\n    left: 0;\n    right: 0;\n    top: 0;\n    color: #000000;\n    -webkit-text-stroke-color: #000000;\n    -webkit-text-stroke-width: 2.6px;\n    text-shadow: -0.6px -0.6px 0 #000000, 0.6px -0.6px 0 #000000, -0.6px 0.6px 0 #000000, 0.6px 0.6px 0 #000000, 0 1.4px 1.8px rgba(0, 0, 0, 0.88);\n  }\n  .sub-fill { position: relative; z-index: 2; color: #ffffff; }\n  .sub-it { font-style: italic; }\n  video::cue {\n    background: transparent;\n    background-color: transparent;\n    color: #ffffff;\n    font-family: \"Roboto Condensed\", \"Trebuchet MS\", \"Arial Narrow\", Roboto, Arial, sans-serif;\n    font-size: 20px;\n    font-weight: 600;\n    text-shadow: -1.2px -1.2px 0 #000000, 1.2px -1.2px 0 #000000, -1.2px 1.2px 0 #000000, 1.2px 1.2px 0 #000000, 0 -1.2px 0 #000000, 0 1.2px 0 #000000, -1.2px 0 0 #000000, 1.2px 0 0 #000000, 0 1.5px 2px rgba(0, 0, 0, 0.85);\n  }\n  .status-msg { text-align: center; padding: 28px 12px; color: #a1a1aa; }\n  .error-box {\n    background: #2a1219;\n    border: 1px solid #6b1d33;\n    color: #fda4af;\n    padding: 10px 12px;\n    border-radius: 4px;\n    margin: 10px 0;\n  }\n  .footer {\n    border-top: 1px solid #1b1b22;\n    background: #08080a;\n    padding: 24px 12px 28px;\n    font-size: 12px;\n    color: #8e8e98;\n  }\n  .footer-inner { max-width: 1120px; margin: 0 auto; }\n  .footer-copy { line-height: 1.6; margin-bottom: 12px; color: #a1a1aa; }\n  .footer-credit {\n    padding-top: 12px;\n    border-top: 1px solid #1b1b22;\n    font-size: 13px;\n    color: #d4d4d8;\n    letter-spacing: 0.4px;\n  }\n  .footer-anuj {\n    color: #ffffff;\n    font-weight: 700;\n    letter-spacing: 2px;\n    border-bottom: 2px solid #d5015b;\n    padding-bottom: 2px;\n  }\n  @media (max-width: 780px) {\n    .brand { float: none; display: block; }\n    .nav-links { float: none; margin-left: 0; margin-top: 4px; }\n    .search-form { float: none; margin-top: 8px; }\n    .search-input { width: 72%; }\n    .card-wide { width: 50%; }\n    .card-poster { width: 33.333%; }\n    .ep-item { width: 20%; }\n  }\n  @media (max-width: 480px) {\n    .card-wide { width: 100%; }\n    .card-poster { width: 50%; }\n    .ep-item { width: 25%; }\n  }\n</style>\n</head>\n<body>\n<div class=\"topbar\">\n  <div class=\"topbar-inner\">\n    <div class=\"brand\" id=\"brandBtn\">aero<span>pahe</span></div>\n    <div class=\"nav-links\">\n      <button type=\"button\" class=\"nav-btn active\" id=\"navHome\">Home</button>\n      <button type=\"button\" class=\"nav-btn\" id=\"navAnime\">Anime</button>\n      <button type=\"button\" class=\"nav-btn\" id=\"navTop\">Top</button>\n    </div>\n    <form class=\"search-form\" id=\"searchForm\">\n      <input type=\"text\" class=\"search-input\" id=\"searchInput\" placeholder=\"Search\">\n      <button type=\"submit\" class=\"search-submit\">Go</button>\n    </form>\n  </div>\n</div>\n\n<div class=\"notice-bar\" id=\"noticeBar\">\n  <strong>aero pahe</strong> &mdash; Developed by <strong>ANUJ</strong> &middot; Low-Data Android 5.1.1 Lite Mode\n  <button type=\"button\" class=\"notice-close\" id=\"noticeClose\" onclick=\"var n=document.getElementById('noticeBar');if(n)n.style.display='none';\" aria-label=\"Close\">&times;</button>\n</div>\n\n<div class=\"wrap\" id=\"appRoot\">\n  <div class=\"status-msg\">\ud83c\udf65 Loading latest anime releases...</div>\n</div>\n\n<div class=\"footer\">\n  <div class=\"footer-inner\">\n    <div class=\"footer-copy\">\n      <strong style=\"color:#ffffff;\">aero pahe</strong> &mdash; Lightweight anime streaming built for low mobile data consumption without sacrificing clarity. Supports 360p, 480p, 720p, and 1080p quality control, Japanese Sub &amp; English Dub voice tracks, synchronized subtitles, and Android 5.1.1+ native playback.\n      &nbsp;&middot;&nbsp;\n      <a href=\"/?full=1\" style=\"color:#d4d4d8;text-decoration:underline;\">Switch to Full Desktop UI</a>\n    </div>\n    <div class=\"footer-credit\">\n      Developed by <span class=\"footer-anuj\">ANUJ</span>\n    </div>\n  </div>\n</div>\n\n<script>\n(function() {\n  var state = {\n    view: 'home',\n    page: 1,\n    letter: 'ALL',\n    genre: 'All',\n    query: '',\n    show: null,\n    details: null,\n    detailTab: 'summary',\n    mode: 'sub',\n    episodes: [],\n    currentEp: null,\n    quality: '360',\n    streamMeta: null,\n    excludeProviders: []\n  };\n\n  var root = document.getElementById('appRoot');\n  var navHome = document.getElementById('navHome');\n  var navAnime = document.getElementById('navAnime');\n  var navTop = document.getElementById('navTop');\n  var searchForm = document.getElementById('searchForm');\n  var searchInput = document.getElementById('searchInput');\n\n  function esc(str) {\n    return String(str == null ? '' : str)\n      .replace(/&/g, '&amp;')\n      .replace(/</g, '&lt;')\n      .replace(/>/g, '&gt;')\n      .replace(/\"/g, '&quot;');\n  }\n\n  function safeUrl(u) {\n    if (!u) return '';\n    if (u.indexOf('https://') === 0 || u.indexOf('http://') === 0 || u.indexOf('/') === 0) return u;\n    return '';\n  }\n\n  function ajaxJson(url, cb) {\n    var xhr = new XMLHttpRequest();\n    xhr.open('GET', url, true);\n    xhr.onreadystatechange = function() {\n      if (xhr.readyState !== 4) return;\n      var parsed = null;\n      try { parsed = JSON.parse(xhr.responseText); } catch (e) {}\n      if (xhr.status >= 200 && xhr.status < 300 && parsed) {\n        cb(null, parsed);\n      } else {\n        cb((parsed && parsed.error) || ('Request failed (' + xhr.status + ')'), null);\n      }\n    };\n    xhr.onerror = function() { cb('Network error', null); };\n    xhr.send();\n  }\n\n  function setNavActive(name) {\n    navHome.className = 'nav-btn' + (name === 'home' ? ' active' : '');\n    navAnime.className = 'nav-btn' + (name === 'anime' ? ' active' : '');\n    navTop.className = 'nav-btn' + (name === 'top' ? ' active' : '');\n  }\n\n  function loadHome(page) {\n    state.view = 'home';\n    state.page = page || 1;\n    setNavActive('home');\n    root.innerHTML = '<div class=\"status-msg\">\ud83c\udf65 Loading latest releases...</div>';\n    ajaxJson('/api/recent?page=' + state.page + '&limit=18', function(err, res) {\n      if (err) {\n        root.innerHTML = '<div class=\"error-box\">' + esc(err) + '</div>';\n        return;\n      }\n      renderWideGrid('Latest Releases', res.data || [], res.page || 1, res.total_pages || 1, loadHome);\n    });\n  }\n\n  function loadTop(page) {\n    state.view = 'top';\n    state.page = page || 1;\n    setNavActive('top');\n    root.innerHTML = '<div class=\"status-msg\">\ud83c\udf65 Loading top anime...</div>';\n    ajaxJson('/api/top?page=' + state.page + '&limit=24', function(err, res) {\n      if (err) {\n        root.innerHTML = '<div class=\"error-box\">' + esc(err) + '</div>';\n        return;\n      }\n      renderPosterGrid('Top Rated Anime', res.data || [], res.page || 1, res.total_pages || 1, loadTop, false);\n    });\n  }\n\n  function loadDirectory(page) {\n    state.view = 'anime';\n    state.page = page || 1;\n    setNavActive('anime');\n    root.innerHTML = '<div class=\"status-msg\">\ud83c\udf65 Loading anime directory...</div>';\n    var url = '/api/directory?page=' + state.page + '&limit=24&letter=' + encodeURIComponent(state.letter) + '&genre=' + encodeURIComponent(state.genre);\n    ajaxJson(url, function(err, res) {\n      if (err) {\n        root.innerHTML = '<div class=\"error-box\">' + esc(err) + '</div>';\n        return;\n      }\n      renderPosterGrid('Anime Directory', res.data || [], res.page || 1, res.total_pages || 1, loadDirectory, true);\n    });\n  }\n\n  function loadSearch(q) {\n    state.view = 'search';\n    state.query = q;\n    setNavActive('');\n    root.innerHTML = '<div class=\"status-msg\">\ud83c\udf65 Searching for \"' + esc(q) + '\"...</div>';\n    ajaxJson('/api/search?q=' + encodeURIComponent(q), function(err, res) {\n      if (err) {\n        root.innerHTML = '<div class=\"error-box\">' + esc(err) + '</div>';\n        return;\n      }\n      renderPosterGrid('Search: ' + q, res.data || [], 1, 1, null, false);\n    });\n  }\n\n  function openRelatedByTitle(title, romaji) {\n    root.innerHTML = '<div class=\"status-msg\">\ud83c\udf65 Opening ' + esc(title) + '...</div>';\n    ajaxJson('/api/search?q=' + encodeURIComponent(title), function(err, res) {\n      var list = (!err && res && res.data) ? res.data : [];\n      if (list.length) {\n        openShow(list[0]);\n        return;\n      }\n      if (romaji && romaji !== title) {\n        ajaxJson('/api/search?q=' + encodeURIComponent(romaji), function(err2, res2) {\n          var list2 = (!err2 && res2 && res2.data) ? res2.data : [];\n          if (list2.length) openShow(list2[0]);\n          else loadSearch(title);\n        });\n      } else {\n        loadSearch(title);\n      }\n    });\n  }\n\n  function renderWideGrid(heading, items, page, totalPages, onPage) {\n    var html = '<div class=\"section-head\"><div class=\"section-title\">' + esc(heading) + '</div>';\n    html += '<div class=\"section-meta\">Page ' + page + ' / ' + totalPages + '</div></div>';\n    html += '<div class=\"grid\">';\n    for (var i = 0; i < items.length; i++) {\n      var it = items[i];\n      var img = safeUrl(it.banner_url || it.thumbnail_url);\n      var epNum = it.latest_episode ? String(it.latest_episode) : (it.episodes_sub ? String(it.episodes_sub) : '');\n      html += '<div class=\"card-wide\"><div class=\"card-box\" data-idx=\"' + i + '\">';\n      html += '<div class=\"thumb-169\">';\n      if (img) html += '<img src=\"' + esc(img) + '\" alt=\"' + esc(it.title) + '\" referrerpolicy=\"no-referrer\">';\n      html += '<div class=\"scrim\"><div class=\"card-title-wide\">' + esc(it.title) + '</div>';\n      if (epNum) html += '<div class=\"card-ep-wide\">' + esc(epNum) + '</div>';\n      html += '</div></div></div></div>';\n    }\n    html += '</div>';\n    if (totalPages > 1 && onPage) {\n      html += '<div class=\"pager\">';\n      html += '<button type=\"button\" class=\"btn\" id=\"prevPg\"' + (page <= 1 ? ' disabled' : '') + '>&laquo; Prev</button>';\n      html += '<span style=\"margin:0 8px;color:#a1a1aa;\">' + page + ' / ' + totalPages + '</span>';\n      html += '<button type=\"button\" class=\"btn\" id=\"nextPg\"' + (page >= totalPages ? ' disabled' : '') + '>Next &raquo;</button>';\n      html += '</div>';\n    }\n    root.innerHTML = html;\n\n    var cards = root.querySelectorAll('.card-box');\n    for (var c = 0; c < cards.length; c++) {\n      (function(idx) {\n        cards[idx].onclick = function() { openShow(items[idx]); };\n      })(c);\n    }\n    var prevBtn = document.getElementById('prevPg');\n    var nextBtn = document.getElementById('nextPg');\n    if (prevBtn) prevBtn.onclick = function() { onPage(page - 1); window.scrollTo(0, 0); };\n    if (nextBtn) nextBtn.onclick = function() { onPage(page + 1); window.scrollTo(0, 0); };\n  }\n\n  function renderPosterGrid(heading, items, page, totalPages, onPage, showAz) {\n    var html = '<div class=\"section-head\"><div class=\"section-title\">' + esc(heading) + '</div>';\n    html += '<div class=\"section-meta\">' + items.length + ' titles</div></div>';\n\n    if (showAz) {\n      var letters = ['ALL', '#', 'A','B','C','D','E','F','G','H','I','J','K','L','M','N','O','P','Q','R','S','T','U','V','W','X','Y','Z'];\n      html += '<div class=\"az-bar\">';\n      for (var l = 0; l < letters.length; l++) {\n        var lt = letters[l];\n        html += '<button type=\"button\" class=\"az-btn' + (state.letter === lt ? ' active' : '') + '\" data-letter=\"' + lt + '\">' + lt + '</button>';\n      }\n      html += '</div>';\n    }\n\n    if (!items.length) {\n      html += '<div class=\"status-msg\">No anime found.</div>';\n    } else {\n      html += '<div class=\"grid\">';\n      for (var i = 0; i < items.length; i++) {\n        var it = items[i];\n        var img = safeUrl(it.thumbnail_url);\n        html += '<div class=\"card-poster\"><div class=\"card-box\" data-idx=\"' + i + '\">';\n        html += '<div class=\"thumb-23\">';\n        if (img) html += '<img src=\"' + esc(img) + '\" alt=\"' + esc(it.title) + '\" referrerpolicy=\"no-referrer\">';\n        html += '</div><div class=\"poster-info\"><div class=\"card-title\">' + esc(it.title) + '</div>';\n        html += '<div class=\"card-sub\">' + (it.episodes_sub || 0) + ' Sub' + (it.episodes_dub ? ' &middot; ' + it.episodes_dub + ' Dub' : '') + '</div>';\n        html += '</div></div></div>';\n      }\n      html += '</div>';\n    }\n\n    if (totalPages > 1 && onPage) {\n      html += '<div class=\"pager\">';\n      html += '<button type=\"button\" class=\"btn\" id=\"prevPg\"' + (page <= 1 ? ' disabled' : '') + '>&laquo; Prev</button>';\n      html += '<span style=\"margin:0 8px;color:#a1a1aa;\">' + page + ' / ' + totalPages + '</span>';\n      html += '<button type=\"button\" class=\"btn\" id=\"nextPg\"' + (page >= totalPages ? ' disabled' : '') + '>Next &raquo;</button>';\n      html += '</div>';\n    }\n    root.innerHTML = html;\n\n    var cards = root.querySelectorAll('.card-box');\n    for (var c = 0; c < cards.length; c++) {\n      (function(idx) {\n        cards[idx].onclick = function() { openShow(items[idx]); };\n      })(c);\n    }\n    var azBtns = root.querySelectorAll('.az-btn');\n    for (var a = 0; a < azBtns.length; a++) {\n      (function(btn) {\n        btn.onclick = function() {\n          state.letter = btn.getAttribute('data-letter');\n          loadDirectory(1);\n        };\n      })(azBtns[a]);\n    }\n    var prevBtn = document.getElementById('prevPg');\n    var nextBtn = document.getElementById('nextPg');\n    if (prevBtn) prevBtn.onclick = function() { onPage(page - 1); window.scrollTo(0, 0); };\n    if (nextBtn) nextBtn.onclick = function() { onPage(page + 1); window.scrollTo(0, 0); };\n  }\n\n  function openShow(show) {\n    state.show = show;\n    state.details = null;\n    state.detailTab = 'summary';\n    state.episodes = [];\n    state.currentEp = null;\n    state.streamMeta = null;\n    state.relatedLoading = false;\n    state.mode = show.episodes_sub > 0 ? 'sub' : 'dub';\n    setNavActive('');\n    root.innerHTML = '<div class=\"status-msg\">\ud83c\udf65 Loading ' + esc(show.title) + '...</div>';\n\n    var targetId = show.id;\n    ajaxJson('/api/anime/' + encodeURIComponent(targetId) + '?fast=1', function(err, det) {\n      if (!state.show || state.show.id !== targetId) return;\n      state.details = det || show;\n      if (state.details.episodes_sub === 0 && state.details.episodes_dub > 0) {\n        state.mode = 'dub';\n      }\n      var emb = state.mode === 'dub' ? state.details.episodes_dub_list : state.details.episodes_sub_list;\n      if (emb && emb.length) {\n        state.episodes = emb;\n        renderDetail(null);\n      } else {\n        loadShowEpisodes();\n      }\n      var hasRel = state.details.relations && state.details.relations.length;\n      var hasRec = state.details.recommendations && state.details.recommendations.length;\n      if (state.details.enrichment_pending || (!hasRel && !hasRec)) {\n        state.relatedLoading = true;\n        var relUrl = '/api/anime/' + encodeURIComponent(targetId) + '/related?title=' + encodeURIComponent(state.details.title || '');\n        ajaxJson(relUrl, function(_rErr, rel) {\n          state.relatedLoading = false;\n          if (!state.show || state.show.id !== targetId || !rel) return;\n          if (rel.relations && rel.relations.length) state.details.relations = rel.relations;\n          if (rel.recommendations && rel.recommendations.length) state.details.recommendations = rel.recommendations;\n          if (!state.details.banner_url && rel.banner_url) state.details.banner_url = rel.banner_url;\n          if (rel.synopsis && (!state.details.synopsis || rel.synopsis.length >= state.details.synopsis.length * 0.7)) {\n            state.details.synopsis = rel.synopsis;\n          }\n          if (!state.currentEp) renderDetail(null);\n        });\n      }\n    });\n  }\n\n  function loadShowEpisodes() {\n    if (state.details) {\n      var emb = state.mode === 'dub' ? state.details.episodes_dub_list : state.details.episodes_sub_list;\n      if (emb && emb.length) {\n        state.episodes = emb;\n        renderDetail(null);\n        return;\n      }\n    }\n    ajaxJson('/api/episodes/' + encodeURIComponent(state.show.id) + '?mode=' + state.mode, function(err, res) {\n      state.episodes = (res && res.episodes) ? res.episodes : [];\n      renderDetail(err);\n    });\n  }\n\n  function renderRelatedRow(it, idx, kind) {\n    var img = safeUrl(it.thumbnail_url);\n    var epStr = (typeof it.episodes === 'number' && it.episodes > 0)\n      ? (it.episodes + (it.episodes === 1 ? ' Episode' : ' Episodes'))\n      : '? Episode';\n    var h = '<div class=\"rel-row\" data-rel-kind=\"' + kind + '\" data-rel-idx=\"' + idx + '\">';\n    if (img) h += '<img class=\"rel-thumb\" src=\"' + esc(img) + '\" alt=\"' + esc(it.title) + '\" referrerpolicy=\"no-referrer\">';\n    else h += '<div class=\"rel-thumb\"></div>';\n    h += '<div class=\"rel-body\">';\n    h += '<div class=\"rel-title\">' + esc(it.title) + '</div>';\n    h += '<div class=\"rel-info\"><strong style=\"color:#ffffff;\">' + esc(it.type || 'TV') + '</strong> - ' + esc(epStr) + ' (' + esc(it.status || 'Finished Airing') + ')</div>';\n    if (it.season_label) h += '<div class=\"rel-season\">' + esc(it.season_label) + '</div>';\n    h += '</div></div>';\n    return h;\n  }\n\n  function renderDetail(epErr) {\n    var d = state.details || state.show;\n    var poster = safeUrl(d.thumbnail_url);\n    var banner = safeUrl(d.banner_url || d.thumbnail_url);\n    var html = '<div style=\"margin-bottom:8px;\"><button type=\"button\" class=\"btn\" id=\"backBtn\">&laquo; Back</button></div>';\n\n    if (state.currentEp) {\n      html += '<div class=\"player-wrap\" id=\"playerBox\"><div class=\"status-msg\">\ud83c\udf65 Loading Episode ' + esc(state.currentEp) + '...</div></div>';\n    }\n\n    html += '<div class=\"detail-hero\">';\n    if (banner) html += '<img class=\"detail-hero-bg\" src=\"' + esc(banner) + '\" alt=\"\" referrerpolicy=\"no-referrer\">';\n    html += '<div class=\"detail-hero-grad\"></div>';\n    html += '<div class=\"detail-hero-inner\">';\n    if (poster) html += '<img class=\"detail-poster\" src=\"' + esc(poster) + '\" alt=\"' + esc(d.title) + '\" referrerpolicy=\"no-referrer\">';\n    html += '<div class=\"detail-title\">' + esc(d.title) + '</div>';\n    html += '<div class=\"detail-sub\">' + esc(d.native_title || d.title) + '</div>';\n    html += '</div></div>';\n\n    html += '<div class=\"detail-tabs\">';\n    html += '<button type=\"button\" class=\"detail-tab' + (state.detailTab === 'summary' ? ' active' : '') + '\" data-dtab=\"summary\">Summary</button>';\n    html += '<button type=\"button\" class=\"detail-tab' + (state.detailTab === 'relations' ? ' active' : '') + '\" data-dtab=\"relations\">Relations</button>';\n    html += '<button type=\"button\" class=\"detail-tab' + (state.detailTab === 'recommendations' ? ' active' : '') + '\" data-dtab=\"recommendations\">Recommendations</button>';\n    html += '</div>';\n\n    var relList = (d.relations && d.relations.length) ? d.relations : [];\n    var recList = (d.recommendations && d.recommendations.length) ? d.recommendations : [];\n\n    if (state.detailTab === 'summary') {\n      if (d.synopsis) {\n        var paras = String(d.synopsis).split(/\\n{2,}/);\n        for (var p = 0; p < paras.length; p++) {\n          var trimmedP = paras[p].replace(/^\\s+|\\s+$/g, '');\n          if (trimmedP) html += '<div class=\"detail-syn\">' + esc(trimmedP) + '</div>';\n        }\n      }\n      html += '<div class=\"detail-meta\">';\n      html += '<div><strong style=\"color:#fff;\">Type:</strong> ' + esc(d.type || 'TV') + '</div>';\n      html += '<div><strong style=\"color:#fff;\">Status:</strong> ' + esc(d.status || 'Anime') + '</div>';\n      html += '<div><strong style=\"color:#fff;\">Episodes:</strong> ' + (d.episodes_sub || 0) + ' Sub' + (d.episodes_dub ? ' / ' + d.episodes_dub + ' Dub' : '') + '</div>';\n      if (d.score) html += '<div><strong style=\"color:#fff;\">Score:</strong> ' + esc(d.score) + '</div>';\n      html += '</div>';\n    } else if (state.detailTab === 'relations') {\n      if (!relList.length) {\n        html += '<div class=\"status-msg\">' + (state.relatedLoading ? '\ud83c\udf65 Loading relations...' : 'No related anime found.') + '</div>';\n      } else {\n        var groups = {};\n        var order = [];\n        for (var r = 0; r < relList.length; r++) {\n          var rt = relList[r].relation_type || 'OTHER';\n          if (!groups[rt]) { groups[rt] = []; order.push(rt); }\n          groups[rt].push({ item: relList[r], idx: r });\n        }\n        for (var g = 0; g < order.length; g++) {\n          var gName = order[g];\n          html += '<div class=\"rel-group\"><div class=\"rel-head\"><span class=\"rel-head-txt\">' + esc(gName) + '</span></div>';\n          for (var gi = 0; gi < groups[gName].length; gi++) {\n            html += renderRelatedRow(groups[gName][gi].item, groups[gName][gi].idx, 'rel');\n          }\n          html += '</div>';\n        }\n      }\n    } else if (state.detailTab === 'recommendations') {\n      html += '<div class=\"rel-group\"><div class=\"rel-head\"><span class=\"rel-head-txt\">ANIME YOU MIGHT LIKE</span></div>';\n      if (!recList.length) {\n        html += '<div class=\"status-msg\">' + (state.relatedLoading ? '\ud83c\udf65 Loading recommendations...' : 'No recommendations available yet.') + '</div>';\n      } else {\n        for (var rc = 0; rc < recList.length; rc++) {\n          html += renderRelatedRow(recList[rc], rc, 'rec');\n        }\n      }\n      html += '</div>';\n    }\n\n    if (epErr) html += '<div class=\"error-box\">' + esc(epErr) + '</div>';\n\n    html += '<div style=\"margin-top:20px;margin-bottom:10px;\">';\n    if (d.episodes_sub > 0) html += '<button type=\"button\" class=\"btn' + (state.mode === 'sub' ? ' btn-primary' : '') + '\" id=\"modeSub\">SUB (' + d.episodes_sub + ')</button>';\n    if (d.episodes_dub > 0) html += '<button type=\"button\" class=\"btn' + (state.mode === 'dub' ? ' btn-primary' : '') + '\" id=\"modeDub\">DUB (' + d.episodes_dub + ')</button>';\n    html += '</div>';\n\n    html += '<div class=\"rel-head\"><span class=\"rel-head-txt\">EPISODES (' + state.episodes.length + ')</span></div>';\n    html += '<div class=\"ep-grid\">';\n    for (var i = 0; i < state.episodes.length; i++) {\n      var ep = state.episodes[i];\n      var cls = 'ep-btn' + (state.currentEp === ep ? ' playing' : '');\n      html += '<div class=\"ep-item\"><button type=\"button\" class=\"' + cls + '\" data-ep=\"' + esc(ep) + '\">' + esc(ep) + '</button></div>';\n    }\n    html += '</div>';\n\n    root.innerHTML = html;\n\n    document.getElementById('backBtn').onclick = function() { loadHome(state.page); };\n    var dTabs = root.querySelectorAll('[data-dtab]');\n    for (var t = 0; t < dTabs.length; t++) {\n      (function(tb) {\n        tb.onclick = function() {\n          state.detailTab = tb.getAttribute('data-dtab');\n          renderDetail(epErr);\n        };\n      })(dTabs[t]);\n    }\n    var relRows = root.querySelectorAll('.rel-row');\n    for (var rr = 0; rr < relRows.length; rr++) {\n      (function(row) {\n        row.onclick = function() {\n          var knd = row.getAttribute('data-rel-kind');\n          var ridx = parseInt(row.getAttribute('data-rel-idx'), 10);\n          var target = knd === 'rel' ? relList[ridx] : recList[ridx];\n          if (target) openRelatedByTitle(target.title, target.romaji_title);\n        };\n      })(relRows[rr]);\n    }\n    var subBtn = document.getElementById('modeSub');\n    var dubBtn = document.getElementById('modeDub');\n    if (subBtn) subBtn.onclick = function() { state.mode = 'sub'; loadShowEpisodes(); };\n    if (dubBtn) dubBtn.onclick = function() { state.mode = 'dub'; loadShowEpisodes(); };\n\n    var epBtns = root.querySelectorAll('.ep-btn');\n    for (var j = 0; j < epBtns.length; j++) {\n      (function(btn) {\n        btn.onclick = function() {\n          playEpisode(btn.getAttribute('data-ep'));\n        };\n      })(epBtns[j]);\n    }\n\n    if (state.currentEp) {\n      fetchAndMountVideo(state.currentEp);\n    }\n  }\n\n  function playEpisode(epNo) {\n    state.currentEp = epNo;\n    state.excludeProviders = [];\n    renderDetail(null);\n    window.scrollTo(0, 0);\n  }\n\n  function ajaxText(url, cb) {\n    var xhr = new XMLHttpRequest();\n    xhr.open('GET', url, true);\n    xhr.onreadystatechange = function() {\n      if (xhr.readyState !== 4) return;\n      if (xhr.status >= 200 && xhr.status < 300) cb(null, xhr.responseText || '');\n      else cb('HTTP ' + xhr.status, '');\n    };\n    xhr.onerror = function() { cb('Network error', ''); };\n    xhr.send();\n  }\n\n  function parseVttTime(ts) {\n    var cleaned = String(ts || '').replace(/^\\s+|\\s+$/g, '').replace(',', '.');\n    var parts = cleaned.split(':');\n    var n0 = parseFloat(parts[0]);\n    var n1 = parts.length > 1 ? parseFloat(parts[1]) : 0;\n    var n2 = parts.length > 2 ? parseFloat(parts[2]) : 0;\n    if (parts.length === 3) return (isNaN(n0) ? 0 : n0 * 3600) + (isNaN(n1) ? 0 : n1 * 60) + (isNaN(n2) ? 0 : n2);\n    if (parts.length === 2) return (isNaN(n0) ? 0 : n0 * 60) + (isNaN(n1) ? 0 : n1);\n    return isNaN(n0) ? 0 : n0;\n  }\n\n  function parseVttEs5(raw) {\n    var text = String(raw || '').replace(/^\\uFEFF/, '').replace(/\\r\\n/g, '\\n').replace(/\\r/g, '\\n');\n    var localOffset = 0;\n    var mapM = text.match(/X-TIMESTAMP-MAP=.*LOCAL:([0-9:.]+)/i);\n    if (mapM && mapM[1]) {\n      var parsedLocal = parseVttTime(mapM[1]);\n      if (parsedLocal > 0 && parsedLocal < 3600) localOffset = parsedLocal;\n    }\n    var blocks = text.split(/\\n{2,}/);\n    var cues = [];\n    for (var i = 0; i < blocks.length; i++) {\n      var rawLines = blocks[i].split('\\n');\n      var lines = [];\n      for (var r = 0; r < rawLines.length; r++) {\n        var tr = rawLines[r].replace(/^\\s+|\\s+$/g, '');\n        if (tr) lines.push(tr);\n      }\n      var arrowIdx = -1;\n      for (var a = 0; a < lines.length; a++) {\n        if (lines[a].indexOf('-->') !== -1) { arrowIdx = a; break; }\n      }\n      if (arrowIdx === -1) continue;\n      var timing = lines[arrowIdx].split('-->');\n      if (timing.length < 2) continue;\n      var start = Math.max(0, parseVttTime(timing[0]) - localOffset);\n      var endPart = timing[1].replace(/^\\s+/, '').split(/\\s+/)[0];\n      var end = Math.max(0, parseVttTime(endPart) - localOffset);\n      if (end <= start) continue;\n      var outLines = [];\n      for (var k = arrowIdx + 1; k < lines.length; k++) {\n        var ln = lines[k];\n        var isIt = /<i\\b[^>]*>/i.test(ln);\n        var clean = ln\n          .replace(/<[^>]*>/g, '')\n          .replace(/&amp;/g, '&')\n          .replace(/&lt;/g, '<')\n          .replace(/&gt;/g, '>')\n          .replace(/&quot;/g, '\"')\n          .replace(/&#39;/g, \"'\")\n          .replace(/&#039;/g, \"'\")\n          .replace(/^\\s+|\\s+$/g, '');\n        if (clean) outLines.push({ text: clean, italic: isIt });\n      }\n      if (outLines.length) cues.push({ start: start, end: end, lines: outLines });\n    }\n    cues.sort(function(a, b) { return a.start - b.start || a.end - b.end; });\n    return cues;\n  }\n\n  function fetchAndMountVideo(epNo) {\n    var box = document.getElementById('playerBox');\n    if (!box) return;\n    box.innerHTML = '<div class=\"status-msg\">\ud83c\udf65 Resolving Episode ' + esc(epNo) + ' (' + state.quality + 'p ' + state.mode.toUpperCase() + ')...</div>';\n\n    var url = '/api/episode-url?show_id=' + encodeURIComponent(state.show.id) +\n      '&ep_no=' + encodeURIComponent(epNo) +\n      '&mode=' + encodeURIComponent(state.mode) +\n      '&quality=' + encodeURIComponent(state.quality) +\n      '&low_data=1' +\n      (state.excludeProviders.length ? '&exclude=' + encodeURIComponent(state.excludeProviders.join(',')) : '');\n\n    ajaxJson(url, function(err, meta) {\n      if (err || !meta) {\n        box.innerHTML = '<div class=\"error-box\" style=\"margin:12px;\">' + esc(err || 'Stream unavailable for this episode.') + '</div>';\n        return;\n      }\n      state.streamMeta = meta;\n      var playSrc = meta.play_url || ('/api/hls/playlist.m3u8?show_id=' + encodeURIComponent(state.show.id) + '&ep_no=' + encodeURIComponent(epNo) + '&mode=' + state.mode + '&quality=' + state.quality);\n      var absPlayUrl = window.location.protocol + '//' + window.location.host + playSrc;\n      var subList = (meta.subtitles && meta.subtitles.length) ? meta.subtitles : [];\n      var subHtml = '';\n      if (subList.length) {\n        for (var s = 0; s < subList.length; s++) {\n          var tr = subList[s];\n          subHtml += '<track kind=\"subtitles\" srclang=\"' + esc(tr.lang || 'en') + '\" label=\"' + esc(tr.label || 'English') + '\" src=\"' + esc(tr.proxy_url) + '\"' + (s === 0 ? ' default' : '') + '>';\n        }\n      }\n\n      var idx = state.episodes.indexOf(epNo);\n      var prevEp = idx > 0 ? state.episodes[idx - 1] : null;\n      var nextEp = (idx >= 0 && idx < state.episodes.length - 1) ? state.episodes[idx + 1] : null;\n\n      var html = '<div class=\"vid-stage\" id=\"vidStage\">';\n      html += '<div class=\"vid-frame\" id=\"vidFrame\">';\n      html += '<video id=\"vidEl\" controls playsinline preload=\"metadata\" crossorigin=\"anonymous\" src=\"' + esc(playSrc) + '\">' + subHtml + '</video>';\n      html += '<div class=\"sub-layer\" id=\"subLayer\"></div>';\n      html += '<div class=\"buf-overlay\" id=\"bufOverlay\"><div class=\"buf-badge\"><div class=\"buf-circle\">\ud83c\udf65</div><div class=\"buf-txt\">Buffering...</div></div></div>';\n      html += '</div>';\n      html += '</div>';\n      html += '<div class=\"player-bar\">';\n      html += '<div style=\"margin-bottom:8px;font-weight:700;\">Episode ' + esc(epNo) + ' &middot; ' + esc(meta.resolution || state.quality) + ' &middot; ' + (state.mode === 'dub' ? 'English Dub Voice' : 'Japanese Sub + CC') + '</div>';\n      html += '<div style=\"margin-bottom:6px;\">';\n      if (prevEp) html += '<button type=\"button\" class=\"btn\" id=\"pPrev\">&larr; Ep ' + esc(prevEp) + '</button>';\n      if (nextEp) html += '<button type=\"button\" class=\"btn\" id=\"pNext\">Ep ' + esc(nextEp) + ' &rarr;</button>';\n      var quals = [\n        { id: '360', label: '360p (Low Data)' },\n        { id: '480', label: '480p' },\n        { id: '720', label: '720p HD' },\n        { id: '1080', label: '1080p' },\n        { id: 'auto', label: 'Auto' }\n      ];\n      for (var q = 0; q < quals.length; q++) {\n        var qv = quals[q];\n        html += '<button type=\"button\" class=\"btn' + (state.quality === qv.id ? ' btn-primary' : '') + '\" data-q=\"' + qv.id + '\">' + qv.label + '</button>';\n      }\n      html += '</div>';\n      html += '<div>';\n      html += '<button type=\"button\" class=\"btn' + (state.mode === 'sub' ? ' btn-primary' : '') + '\" id=\"pModeSub\">SUB Voice</button>';\n      html += '<button type=\"button\" class=\"btn' + (state.mode === 'dub' ? ' btn-primary' : '') + '\" id=\"pModeDub\">DUB Voice</button>';\n      if (subList.length) {\n        html += '<button type=\"button\" class=\"btn btn-primary\" id=\"pSubToggle\">CC: ON</button>';\n        html += '<button type=\"button\" class=\"btn\" id=\"pSubSize\">MD</button>';\n        html += '<button type=\"button\" class=\"btn\" id=\"pSubEarly\">-0.2s</button>';\n        html += '<button type=\"button\" class=\"btn\" id=\"pSubReset\">0.0s</button>';\n        html += '<button type=\"button\" class=\"btn\" id=\"pSubLate\">+0.2s</button>';\n      }\n      html += '<button type=\"button\" class=\"btn\" id=\"pFullBtn\">Full</button>';\n      var dlSrc = meta.download_url || ('/api/download?show_id=' + encodeURIComponent(state.show.id) + '&ep_no=' + encodeURIComponent(epNo) + '&mode=' + state.mode + '&quality=' + state.quality + (meta.source ? '&provider=' + encodeURIComponent(meta.source) : ''));\n      html += '<a class=\"btn btn-primary\" href=\"' + esc(dlSrc) + '\" download>Download</a>';\n      html += '<a class=\"btn\" href=\"' + esc(absPlayUrl) + '\" target=\"_blank\">VLC</a>';\n      html += '</div></div>';\n\n      box.innerHTML = html;\n\n      var pPrev = document.getElementById('pPrev');\n      var pNext = document.getElementById('pNext');\n      if (pPrev) pPrev.onclick = function() { playEpisode(prevEp); };\n      if (pNext) pNext.onclick = function() { playEpisode(nextEp); };\n\n      var pModeSub = document.getElementById('pModeSub');\n      var pModeDub = document.getElementById('pModeDub');\n      if (pModeSub) pModeSub.onclick = function() { state.mode = 'sub'; fetchAndMountVideo(epNo); };\n      if (pModeDub) pModeDub.onclick = function() { state.mode = 'dub'; fetchAndMountVideo(epNo); };\n\n      var qBtns = box.querySelectorAll('[data-q]');\n      for (var k = 0; k < qBtns.length; k++) {\n        (function(b) {\n          b.onclick = function() {\n            state.quality = b.getAttribute('data-q');\n            fetchAndMountVideo(epNo);\n          };\n        })(qBtns[k]);\n      }\n\n      var vid = document.getElementById('vidEl');\n      var stageEl = document.getElementById('vidStage');\n      var frameEl = document.getElementById('vidFrame');\n      var subLayer = document.getElementById('subLayer');\n      var bufOverlay = document.getElementById('bufOverlay');\n      var parsedCues = [];\n      var subOn = true;\n      var subSize = 'md';\n      var subOffset = 0;\n      var lastCueKey = '';\n      var frameH = 240;\n      var isBuffering = true;\n      var hasPaintedFrame = false;\n      var lastPresentedFrames = -1;\n      var lastPlaybackTime = -1;\n      var lastProgressMs = 0;\n      var pollTimer = null;\n\n      function isFullscreenNow() {\n        var fsEl = document.fullscreenElement || document.webkitFullscreenElement;\n        return Boolean(fsEl);\n      }\n\n      function clearSubsNow() {\n        if (subLayer) subLayer.style.display = 'none';\n        lastCueKey = '';\n      }\n\n      function setBufVisible(show) {\n        if (bufOverlay) bufOverlay.style.display = show ? 'block' : 'none';\n      }\n\n      function fitVideoFrame() {\n        if (!stageEl || !frameEl || !vid) return;\n        var inFs = isFullscreenNow();\n        var vw = vid.videoWidth || 16;\n        var vh = vid.videoHeight || 9;\n        var stageW = stageEl.clientWidth || 320;\n        var stageH;\n        if (inFs) {\n          stageEl.style.height = '100%';\n          stageH = stageEl.clientHeight || window.innerHeight || 360;\n        } else {\n          var maxH = Math.round((window.innerHeight || 600) * 0.68);\n          var naturalH = Math.round(stageW * (vh / vw));\n          stageH = Math.max(180, Math.min(maxH, naturalH));\n          stageEl.style.height = stageH + 'px';\n        }\n        var scale = Math.min(stageW / vw, stageH / vh);\n        var fw = Math.max(1, Math.round(vw * scale));\n        var fh = Math.max(1, Math.round(vh * scale));\n        frameEl.style.width = fw + 'px';\n        frameEl.style.height = fh + 'px';\n        frameH = fh;\n        lastCueKey = '';\n        if (hasPaintedFrame && !isBuffering && !vid.seeking && vid.readyState >= 2) {\n          renderSubCuesAt(vid.currentTime || 0);\n        }\n      }\n\n      function hideNativeTracks() {\n        if (!vid || !vid.textTracks) return;\n        var inNativeVidFs = (document.fullscreenElement || document.webkitFullscreenElement) === vid;\n        for (var ti = 0; ti < vid.textTracks.length; ti++) {\n          if (!subOn || ti !== 0) {\n            vid.textTracks[ti].mode = 'hidden';\n          } else {\n            vid.textTracks[ti].mode = (inNativeVidFs || !parsedCues.length) ? 'showing' : 'hidden';\n          }\n        }\n      }\n\n      function renderSubCuesAt(rawTime) {\n        if (!vid || !subLayer) return;\n        var inNativeVidFs = (document.fullscreenElement || document.webkitFullscreenElement) === vid;\n        if (!subOn || inNativeVidFs || !parsedCues.length || isBuffering || !hasPaintedFrame || vid.seeking || vid.readyState < 2) {\n          clearSubsNow();\n          return;\n        }\n        var mediaTime = rawTime + subOffset;\n        var active = [];\n        for (var ci = 0; ci < parsedCues.length; ci++) {\n          var c = parsedCues[ci];\n          if (mediaTime >= c.start && mediaTime < c.end) {\n            for (var li = 0; li < c.lines.length; li++) active.push(c.lines[li]);\n          }\n        }\n        if (!active.length) {\n          clearSubsNow();\n          return;\n        }\n        var mult = subSize === 'sm' ? 0.82 : (subSize === 'lg' ? 1.22 : 1);\n        var fontPx = Math.max(14, Math.min(44, Math.round((frameH || 240) * 0.058 * mult)));\n        var strokePx = Math.max(2.0, Math.round(fontPx * 0.145 * 10) / 10);\n        var key = fontPx + '|' + strokePx + '|';\n        for (var ki = 0; ki < active.length; ki++) key += active[ki].text + (active[ki].italic ? '1' : '0') + '|';\n        if (key === lastCueKey) return;\n        lastCueKey = key;\n\n        var out = '';\n        for (var ai = 0; ai < active.length; ai++) {\n          var lineObj = active[ai];\n          var cls = 'sub-line-wrap' + (lineObj.italic ? ' sub-it' : '');\n          var safeTxt = esc(lineObj.text);\n          out += '<div class=\"' + cls + '\" style=\"font-size:' + fontPx + 'px;\">' +\n            '<span class=\"sub-stroke\" aria-hidden=\"true\" style=\"-webkit-text-stroke-width:' + strokePx + 'px;\">' + safeTxt + '</span>' +\n            '<span class=\"sub-fill\">' + safeTxt + '</span></div>';\n        }\n        subLayer.innerHTML = out;\n        subLayer.style.display = 'block';\n      }\n\n      function markBuffering(showBadge) {\n        isBuffering = true;\n        hasPaintedFrame = false;\n        clearSubsNow();\n        setBufVisible(Boolean(showBadge));\n      }\n\n      function toggleFullscreen() {\n        if (!stageEl) return;\n        var fsEl = document.fullscreenElement || document.webkitFullscreenElement;\n        if (fsEl) {\n          if (document.exitFullscreen) document.exitFullscreen();\n          else if (document.webkitExitFullscreen) document.webkitExitFullscreen();\n        } else {\n          if (stageEl.requestFullscreen) stageEl.requestFullscreen();\n          else if (stageEl.webkitRequestFullscreen) stageEl.webkitRequestFullscreen();\n          else if (vid && vid.webkitEnterFullscreen) vid.webkitEnterFullscreen();\n        }\n      }\n\n      if (subList.length && subList[0].proxy_url) {\n        ajaxText(subList[0].proxy_url, function(sErr, vttText) {\n          if (!sErr && vttText) {\n            parsedCues = parseVttEs5(vttText);\n            hideNativeTracks();\n            if (vid && hasPaintedFrame && !isBuffering && !vid.seeking && vid.readyState >= 2) {\n              renderSubCuesAt(vid.currentTime || 0);\n            }\n          }\n        });\n      }\n\n      var fullBtn = document.getElementById('pFullBtn');\n      if (fullBtn) fullBtn.onclick = toggleFullscreen;\n\n      function onLiteFsChange() {\n        hideNativeTracks();\n        fitVideoFrame();\n        setTimeout(fitVideoFrame, 80);\n        setTimeout(fitVideoFrame, 260);\n      }\n\n      window.addEventListener('resize', fitVideoFrame);\n      document.addEventListener('fullscreenchange', onLiteFsChange);\n      document.addEventListener('webkitfullscreenchange', onLiteFsChange);\n\n      if (vid) {\n        vid.muted = false;\n        vid.volume = 1.0;\n        markBuffering(true);\n        vid.addEventListener('seeking', function() { markBuffering(true); });\n        vid.addEventListener('waiting', function() { markBuffering(true); });\n        vid.addEventListener('stalled', function() { markBuffering(true); });\n        vid.addEventListener('emptied', function() { markBuffering(false); });\n        vid.addEventListener('pause', function() { setBufVisible(false); });\n        vid.addEventListener('loadedmetadata', function() {\n          hideNativeTracks();\n          fitVideoFrame();\n        });\n        vid.addEventListener('resize', fitVideoFrame);\n        vid.addEventListener('loadeddata', function() {\n          hasPaintedFrame = true;\n          isBuffering = false;\n          setBufVisible(false);\n          fitVideoFrame();\n        });\n        vid.addEventListener('canplay', function() {\n          isBuffering = false;\n          setBufVisible(false);\n        });\n        vid.addEventListener('playing', function() {\n          hasPaintedFrame = true;\n          isBuffering = false;\n          setBufVisible(false);\n          fitVideoFrame();\n          lastProgressMs = (new Date()).getTime();\n        });\n        vid.addEventListener('error', function() {\n          if (meta.source && state.excludeProviders.indexOf(meta.source) === -1 && state.excludeProviders.length < 6) {\n            state.excludeProviders.push(meta.source);\n            fetchAndMountVideo(epNo);\n          }\n        });\n\n        if (typeof vid.requestVideoFrameCallback === 'function') {\n          var onVideoFrame = function(_now, fmeta) {\n            if (!document.getElementById('vidEl') || document.getElementById('vidEl') !== vid) return;\n            var presented = (fmeta && typeof fmeta.presentedFrames === 'number') ? fmeta.presentedFrames : -1;\n            var mTime = (fmeta && typeof fmeta.mediaTime === 'number') ? fmeta.mediaTime : (vid.currentTime || 0);\n            var isBlankStart = vid.paused && mTime < 0.08 && !hasPaintedFrame;\n            var isNew = (presented === -1 || presented !== lastPresentedFrames);\n            if (!vid.seeking && vid.readyState >= 2 && !isBlankStart && isNew) {\n              lastPresentedFrames = presented;\n              hasPaintedFrame = true;\n              isBuffering = false;\n              lastPlaybackTime = vid.currentTime || mTime;\n              lastProgressMs = (new Date()).getTime();\n              setBufVisible(false);\n              renderSubCuesAt(mTime);\n            }\n            vid.requestVideoFrameCallback(onVideoFrame);\n          };\n          vid.requestVideoFrameCallback(onVideoFrame);\n        }\n\n        // High-precision 40ms timer for smooth cue timing + silent stall detection on Android 5.1\n        pollTimer = setInterval(function() {\n          if (!document.getElementById('vidEl') || document.getElementById('vidEl') !== vid) {\n            clearInterval(pollTimer);\n            return;\n          }\n          var nowMs = (new Date()).getTime();\n          var cur = vid.currentTime || 0;\n          if (vid.seeking || vid.readyState < 2) {\n            if (!isBuffering) markBuffering(!vid.paused);\n            return;\n          }\n          if (!vid.paused && !vid.ended) {\n            if (Math.abs(cur - lastPlaybackTime) > 0.008) {\n              lastPlaybackTime = cur;\n              lastProgressMs = nowMs;\n              if (typeof vid.requestVideoFrameCallback !== 'function' && vid.readyState >= 3) {\n                hasPaintedFrame = true;\n                isBuffering = false;\n                setBufVisible(false);\n              }\n              if (hasPaintedFrame && !isBuffering) renderSubCuesAt(cur);\n            } else if (lastProgressMs > 0 && nowMs - lastProgressMs > 500) {\n              if (!isBuffering) markBuffering(true);\n            }\n          }\n        }, 40);\n\n        setTimeout(hideNativeTracks, 400);\n        setTimeout(fitVideoFrame, 120);\n\n        var subToggle = document.getElementById('pSubToggle');\n        if (subToggle) {\n          subToggle.onclick = function() {\n            subOn = !subOn;\n            hideNativeTracks();\n            if (!subOn) clearSubsNow();\n            else if (hasPaintedFrame && !isBuffering && !vid.seeking && vid.readyState >= 2) renderSubCuesAt(vid.currentTime || 0);\n            subToggle.innerHTML = subOn ? 'CC: ON' : 'CC: OFF';\n            subToggle.className = subOn ? 'btn btn-primary' : 'btn';\n          };\n        }\n\n        var subSizeBtn = document.getElementById('pSubSize');\n        if (subSizeBtn) {\n          subSizeBtn.onclick = function() {\n            subSize = subSize === 'sm' ? 'md' : (subSize === 'md' ? 'lg' : 'sm');\n            subSizeBtn.innerHTML = subSize.toUpperCase();\n            lastCueKey = '';\n            if (hasPaintedFrame && !isBuffering && !vid.seeking && vid.readyState >= 2) renderSubCuesAt(vid.currentTime || 0);\n          };\n        }\n\n        var subResetBtn = document.getElementById('pSubReset');\n        function refreshSubOffsetLabel() {\n          if (subResetBtn) subResetBtn.innerHTML = (subOffset > 0 ? '+' : '') + subOffset.toFixed(1) + 's';\n          lastCueKey = '';\n          if (hasPaintedFrame && !isBuffering && !vid.seeking && vid.readyState >= 2) renderSubCuesAt(vid.currentTime || 0);\n        }\n        var subEarlyBtn = document.getElementById('pSubEarly');\n        var subLateBtn = document.getElementById('pSubLate');\n        if (subEarlyBtn) subEarlyBtn.onclick = function() { subOffset = Math.max(-5, Math.round((subOffset - 0.2) * 10) / 10); refreshSubOffsetLabel(); };\n        if (subLateBtn) subLateBtn.onclick = function() { subOffset = Math.min(5, Math.round((subOffset + 0.2) * 10) / 10); refreshSubOffsetLabel(); };\n        if (subResetBtn) subResetBtn.onclick = function() { subOffset = 0; refreshSubOffsetLabel(); };\n\n        if (vid.play) {\n          try { vid.play(); } catch (e) {}\n        }\n      }\n    });\n  }\n\n  document.getElementById('brandBtn').onclick = function() { loadHome(1); };\n  navHome.onclick = function() { loadHome(1); };\n  navAnime.onclick = function() { loadDirectory(1); };\n  navTop.onclick = function() { loadTop(1); };\n  searchForm.onsubmit = function(e) {\n    if (e && e.preventDefault) e.preventDefault();\n    var q = (searchInput.value || '').replace(/^\\s+|\\s+$/g, '');\n    if (q) loadSearch(q);\n    return false;\n  };\n\n  loadHome(1);\n})();\n</script>\n</body>\n</html>";

// ============================================================================
// SECURITY, VALIDATION & SHARED UTILITIES
// ============================================================================
function cleanMode(m) {
  return String(m || '').toLowerCase() === 'dub' ? 'dub' : 'sub';
}
function cleanQuality(q) {
  const val = String(q || 'auto').toLowerCase().trim();
  return VALID_QUALITIES.has(val) ? val : 'auto';
}
function cleanProvider(p) {
  const val = String(p || 'auto').toLowerCase().trim();
  return VALID_PROVIDERS.has(val) ? val : 'auto';
}
function parseExcludeList(raw) {
  return new Set(
    String(raw || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => VALID_PROVIDERS.has(s) && s !== 'auto')
  );
}
function sanitizeFilename(raw) {
  return String(raw || 'episode')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 96) || 'episode';
}
function isPrivateOrBlockedHost(hostname) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (h === '::1' || h === '::' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd')) return true;
  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}
function validateExternalMediaUrl(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (u.username || u.password) return null;
    if (isPrivateOrBlockedHost(u.hostname)) return null;
    return u;
  } catch {
    return null;
  }
}

function signProxyParams(targetUrl, referer, flags = '') {
  return crypto
    .createHmac('sha256', PROXY_HMAC_KEY)
    .update(targetUrl + '|' + referer + '|' + flags)
    .digest('hex')
    .slice(0, 32);
}
function verifyProxyParams(targetUrl, referer, sig, flags = '') {
  if (!targetUrl || !sig || sig.length !== 32) return false;
  const expected = signProxyParams(targetUrl, referer, flags);
  try {
    return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(sig, 'utf8'));
  } catch {
    return false;
  }
}
function buildSignedProxyUrl(routePath, targetUrl, referer, flags = '') {
  const sig = signProxyParams(targetUrl, referer, flags);
  const params = { u: targetUrl, r: referer, sig };
  if (flags) params.f = flags;
  return routePath + '?' + new URLSearchParams(params).toString();
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&#8217;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}
function stripTags(html) {
  return decodeHtmlEntities(String(html || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());
}
function normalizeTitle(str) {
  return decodeHtmlEntities(str)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’'`]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function scoreTitleMatch(query, candidate) {
  const q = normalizeTitle(query);
  const c = normalizeTitle(candidate);
  if (!q || !c) return 0;
  if (q === c) return 1000;
  if (c.startsWith(q)) return 850 - Math.min(200, Math.abs(c.length - q.length));
  if (c.includes(q)) return 700 - Math.min(200, Math.abs(c.length - q.length));
  if (q.includes(c) && c.length >= 4) return 650 - Math.min(200, Math.abs(q.length - c.length));
  const qw = new Set(q.split(' ').filter((w) => w.length > 1));
  const cw = new Set(c.split(' ').filter((w) => w.length > 1));
  if (!qw.size || !cw.size) return 0;
  let overlap = 0;
  for (const w of qw) if (cw.has(w)) overlap++;
  const union = new Set([...qw, ...cw]).size || 1;
  return (overlap / union) * 600;
}
function bestTitleScore(titles, candidate) {
  let best = 0;
  for (const t of titles) {
    if (!t) continue;
    const s = scoreTitleMatch(t, candidate);
    if (s > best) best = s;
  }
  return best;
}
function buildSearchQueries(title, altTitle) {
  const list = [];
  const push = (v) => {
    const cleaned = String(v || '').replace(/[●★☆♪]/g, ' ').replace(/\s+/g, ' ').trim();
    if (cleaned.length >= 2 && !list.some((x) => x.toLowerCase() === cleaned.toLowerCase())) list.push(cleaned);
  };
  push(title);
  push(altTitle);
  for (const base of [title, altTitle]) {
    if (!base) continue;
    const noSeason = String(base)
      .replace(/\b(?:the\s+)?final\s+season\b/gi, ' ')
      .replace(/\b(?:season|part|cour|stage)\s*\d+\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    push(noSeason);
    const shortT = String(base).split(/[:\-–—]/)[0]?.trim();
    if (shortT && shortT.length >= 3) push(shortT);
    const noApos = String(base).replace(/[’']s\b/gi, '').replace(/[’']/g, '');
    push(noApos);
  }
  return list.slice(0, 6);
}
function dedupeCatalogItems(items) {
  const seenId = new Set();
  const seenTitle = new Set();
  const out = [];
  for (const it of items || []) {
    if (!it || !it.id) continue;
    const idKey = String(it.id);
    const tKey = normalizeTitle(it.title || '') + '|' + String(it.type || '').toLowerCase();
    if (seenId.has(idKey) || (tKey.length > 2 && seenTitle.has(tKey))) continue;
    seenId.add(idKey);
    if (tKey.length > 2) seenTitle.add(tKey);
    out.push(it);
  }
  return out;
}
function dedupeEpisodeList(list) {
  const seen = new Set();
  const out = [];
  for (const ep of list || []) {
    const s = String(ep).trim();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  out.sort((a, b) => (parseFloat(a) || 0) - (parseFloat(b) || 0));
  return out;
}

const HTML_ATTRS_RX = `((?:[^>"']|"[^"]*"|'[^']*')*)`;
function htmlAttr(attributes, name) {
  const match = String(attributes || '').match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'));
  return match ? decodeHtmlEntities(match[1] ?? match[2] ?? '') : '';
}
function absoluteHttpUrl(value, base) {
  try {
    const u = new URL(decodeHtmlEntities(String(value || '').trim()), base);
    return /^https?:$/.test(u.protocol) && validateExternalMediaUrl(u.href) ? u.href : '';
  } catch {
    return '';
  }
}

function captureCookies(jar, response) {
  const setCookie = typeof response.headers?.getSetCookie === 'function'
    ? response.headers.getSetCookie()
    : (response.headers?.get('set-cookie') ? [response.headers.get('set-cookie')] : []);
  for (const raw of setCookie) {
    const parts = String(raw).split(';').map((part) => part.trim());
    const pair = parts[0] ?? '';
    const index = pair.indexOf('=');
    if (index <= 0) continue;
    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1);
    const maxAge = parts.slice(1).find((part) => /^max-age=/i.test(part))?.split('=')[1];
    if (!value || (maxAge !== undefined && Number(maxAge) <= 0)) jar.delete(name);
    else jar.set(name, value);
  }
}
function cookieHeader(jar, extra = {}) {
  const copy = new Map(jar);
  for (const [k, v] of Object.entries(extra)) if (v) copy.set(k, v);
  return [...copy].map(([name, value]) => `${name}=${value}`).join('; ');
}

function mediaPayloadOffset(data) {
  if (!Buffer.isBuffer(data) || data.length < 12) return null;
  const types = ['ftyp', 'styp', 'moof', 'moov', 'sidx'];
  let earliest = null;
  for (const type of types) {
    const marker = Buffer.from(type);
    let index = data.indexOf(marker);
    while (index >= 4) {
      const offset = index - 4;
      const size = data.readUInt32BE(offset);
      if (size >= 8 && (size === 0 || offset + size <= data.length)) {
        if (earliest === null || offset < earliest) earliest = offset;
        break;
      }
      index = data.indexOf(marker, index + 1);
    }
  }
  return earliest;
}

function stripM3u8Prefix(rawText) {
  const idx = String(rawText || '').indexOf('#EXTM3U');
  return idx >= 0 ? String(rawText).slice(idx) : String(rawText || '');
}

async function fetchText(url, headers = {}, timeoutMs = 9500, init = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      headers: { 'User-Agent': UA, ...headers },
      redirect: 'follow',
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      const err = new Error('HTTP ' + res.status);
      err.status = res.status;
      err.rawBody = text.slice(0, 600);
      throw err;
    }
    return text;
  } finally {
    clearTimeout(timer);
  }
}

// Probe MP4 reachability AND total byte size (catches AnimeHeaven decoy clips!)
async function probeDirectMp4(url, { referer = '', cookie = '', minBytes = 0, timeoutMs = 6000 } = {}) {
  const safe = validateExternalMediaUrl(url);
  if (!safe) return { ok: false, size: 0 };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = {
      'User-Agent': UA,
      Accept: '*/*',
      Range: 'bytes=0-1023',
      'Sec-Fetch-Dest': 'video',
      'Sec-Fetch-Mode': 'no-cors',
    };
    if (referer) headers.Referer = referer;
    if (cookie) headers.Cookie = cookie;
    const r = await fetch(safe.toString(), { method: 'GET', headers, redirect: 'follow', signal: controller.signal });
    if (!r.ok && r.status !== 206) return { ok: false, size: 0 };
    const ct = String(r.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json') || ct.includes('text/plain')) {
      return { ok: false, size: 0 };
    }
    let totalSize = 0;
    const cr = String(r.headers.get('content-range') || '');
    const crMatch = cr.match(/\/(\d+)$/);
    if (crMatch) totalSize = Number(crMatch[1]);
    else if (r.status === 200) totalSize = Number(r.headers.get('content-length') || 0);
    // Reject tiny decoy/anti-hotlink videos (e.g. AnimeHeaven's "Watch episode on AnimeHeaven.Me" clip)
    if (minBytes > 0 && totalSize > 0 && totalSize < minBytes) {
      return { ok: false, size: totalSize, decoy: true };
    }
    if (minBytes > 0 && totalSize === 0) {
      // Couldn't determine total size for AnimeHeaven — reject to be safe against decoys
      return { ok: false, size: 0 };
    }
    return { ok: true, size: totalSize };
  } catch {
    return { ok: false, size: 0 };
  } finally {
    clearTimeout(timer);
  }
}

// Smart provider circuit breaker (tracks consecutive failures so dead hosts don't stall playback)
const providerHealth = new Map();
function markProviderOk(name, ms) {
  providerHealth.set(name, { ok: true, fails: 0, lastMs: ms, ts: Date.now(), cooldownUntil: 0 });
}
function markProviderFail(name, reason) {
  const prev = providerHealth.get(name) || { fails: 0 };
  const fails = (prev.fails || 0) + 1;
  const cooldownMs = fails >= 3 ? 120000 : 0;
  providerHealth.set(name, {
    ok: false,
    fails,
    reason: String(reason || 'failed').slice(0, 80),
    ts: Date.now(),
    cooldownUntil: cooldownMs ? Date.now() + cooldownMs : 0,
  });
}
function isProviderCoolingDown(name) {
  const st = providerHealth.get(name);
  return Boolean(st && st.cooldownUntil && st.cooldownUntil > Date.now());
}

// ============================================================================
// CATALOG: ALLANIME + ANILIST GRAPHQL FALLBACK & ENRICHMENT
// ============================================================================
function cleanImageUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
  if (raw.startsWith('//')) return 'https:' + raw;
  return 'https://wp.youtube-anime.com/aln.youtube-anime.com/' + raw.replace(/^\/+/, '');
}

async function allanimeGql(query, variables, timeoutMs = 9500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(ALLANIME_API, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': UA,
        Referer: ALLANIME_REFERER,
        Accept: 'application/json',
      },
      body: JSON.stringify({ query, variables }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error('Catalog HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function anilistGql(query, variables) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 11000);
  try {
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': UA },
      body: JSON.stringify({ query, variables }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error('AniList HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function estimateAnilistEpisodes(m) {
  if (m.episodes && m.episodes > 0) return m.episodes;
  if (m.nextAiringEpisode && m.nextAiringEpisode.episode > 1) return m.nextAiringEpisode.episode - 1;
  return m.status === 'RELEASING' ? 12 : 1;
}

function mapAnilistShow(m) {
  const eps = estimateAnilistEpisodes(m);
  return {
    id: String(m.id),
    anilist_id: Number(m.id) || null,
    mal_id: Number(m.idMal) || null,
    title: m.title?.english || m.title?.romaji || 'Untitled',
    native_title: m.title?.native || '',
    thumbnail_url: m.coverImage?.extraLarge || m.coverImage?.large || '',
    banner_url: m.bannerImage || m.coverImage?.extraLarge || m.coverImage?.large || '',
    episodes_sub: eps,
    episodes_dub: 0,
    latest_episode: String(eps),
    score: m.averageScore ? Number((m.averageScore / 10).toFixed(1)) : null,
    status: m.status || '',
    type: fmtAlType(m.format),
    season: m.seasonYear ? { quarter: m.season || '', year: m.seasonYear } : null,
    genres: Array.isArray(m.genres) ? m.genres : [],
    updated_at: '',
  };
}

async function getCatalogPageAniList({ sortBy = 'Latest_Update', genre = 'All', query = '', page = 1, limit = 18 }) {
  const sort = sortBy === 'Top' ? 'SCORE_DESC' : 'UPDATED_AT_DESC';
  const hasGenre = genre && genre !== 'All';
  const argDefs = ['$page:Int', '$perPage:Int', '$sort:[MediaSort]'];
  const mediaArgs = ['type:ANIME', 'sort:$sort'];
  const vars = { page, perPage: limit, sort: [sort] };
  if (query) {
    argDefs.push('$search:String');
    mediaArgs.push('search:$search');
    vars.search = query;
  }
  if (hasGenre) {
    argDefs.push('$genre:String');
    mediaArgs.push('genre:$genre');
    vars.genre = genre;
  }
  const gql = 'query(' + argDefs.join(',') + '){Page(page:$page,perPage:$perPage){pageInfo{total lastPage}media(' + mediaArgs.join(',') + '){id idMal title{english romaji native}coverImage{extraLarge large}bannerImage episodes nextAiringEpisode{episode}averageScore status format season seasonYear genres}}}';
  const json = await anilistGql(gql, vars);
  const media = json?.data?.Page?.media || [];
  const total = Number(json?.data?.Page?.pageInfo?.total || media.length);
  const items = dedupeCatalogItems(media.map(mapAnilistShow));
  return { items, page, limit, total, total_pages: Math.max(1, Math.min(40, Math.ceil(total / limit))) };
}

const anilistMetaCache = new Map();
function fmtAlType(fmt) {
  const m = { TV: 'TV', TV_SHORT: 'TV Short', MOVIE: 'Movie', SPECIAL: 'Special', OVA: 'OVA', ONA: 'ONA', MUSIC: 'Music' };
  return m[String(fmt || '').toUpperCase()] || fmt || 'TV';
}
function fmtAlStatus(st) {
  const m = { FINISHED: 'Finished Airing', RELEASING: 'Currently Airing', NOT_YET_RELEASED: 'Not yet aired', CANCELLED: 'Cancelled', HIATUS: 'On Hiatus' };
  return m[String(st || '').toUpperCase()] || st || 'Finished Airing';
}
function fmtAlSeason(season, year) {
  if (!year) return '';
  if (!season) return String(year);
  return season.charAt(0).toUpperCase() + season.slice(1).toLowerCase() + ' ' + year;
}
function fmtRelType(rt) {
  const m = { SEQUEL: 'SEQUEL', PREQUEL: 'PREQUEL', PARENT: 'PARENT STORY', SIDE_STORY: 'SIDE STORY', ALTERNATIVE: 'ALTERNATIVE VERSION', SPIN_OFF: 'SPIN OFF', SUMMARY: 'SUMMARY', CHARACTER: 'CHARACTER', COMPILATION: 'COMPILATION', CONTAINS: 'CONTAINS', OTHER: 'OTHER' };
  return m[String(rt || 'OTHER').toUpperCase()] || String(rt || 'OTHER').replace(/_/g, ' ');
}
function cleanSynopsisText(raw) {
  return String(raw || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
    .replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
function mapAniListRelations(m) {
  const out = [];
  const seen = new Set();
  const edges = Array.isArray(m?.relations?.edges) ? m.relations.edges : [];
  for (const e of edges) {
    const n = e?.node;
    if (!n || String(n.type || '').toUpperCase() !== 'ANIME') continue;
    const key = String(n.id) + ':' + String(e.relationType || '');
    if (seen.has(key)) continue;
    seen.add(key);
    const t = n.title?.english || n.title?.romaji || n.title?.native || '';
    if (!t) continue;
    out.push({ id: 'al_' + n.id, anilist_id: Number(n.id) || undefined, title: t, romaji_title: n.title?.romaji || '', thumbnail_url: n.coverImage?.large || n.coverImage?.medium || '', type: fmtAlType(n.format), episodes: typeof n.episodes === 'number' ? n.episodes : null, status: fmtAlStatus(n.status), season_label: fmtAlSeason(n.season, n.seasonYear), relation_type: fmtRelType(e.relationType) });
  }
  return out;
}
function mapAniListRecommendations(m) {
  const out = [];
  const seen = new Set();
  const nodes = Array.isArray(m?.recommendations?.nodes) ? m.recommendations.nodes : [];
  for (const r of nodes) {
    const n = r?.mediaRecommendation;
    if (!n || String(n.type || '').toUpperCase() !== 'ANIME') continue;
    const nid = Number(n.id);
    if (seen.has(nid)) continue;
    seen.add(nid);
    const t = n.title?.english || n.title?.romaji || n.title?.native || '';
    if (!t) continue;
    out.push({ id: 'al_' + n.id, anilist_id: nid || undefined, title: t, romaji_title: n.title?.romaji || '', thumbnail_url: n.coverImage?.large || n.coverImage?.medium || '', type: fmtAlType(n.format), episodes: typeof n.episodes === 'number' ? n.episodes : null, status: fmtAlStatus(n.status), season_label: fmtAlSeason(n.season, n.seasonYear) });
  }
  return out;
}

async function enrichFromAniList(title, altTitle) {
  const q = String(title || altTitle || '').trim();
  if (!q) return null;
  const key = q.toLowerCase();
  const cached = anilistMetaCache.get(key);
  if (cached && Date.now() - cached.ts < 1800000) return cached.data;
  const gql = `query($search:String!){Media(search:$search,type:ANIME){id idMal title{english romaji native} format seasonYear duration description(asHtml:false) bannerImage coverImage{extraLarge large} genres relations{edges{relationType(version:2) node{id type title{english romaji native} format episodes status season seasonYear coverImage{large medium}}}} recommendations(sort:RATING_DESC,page:1,perPage:16){nodes{mediaRecommendation{id type title{english romaji native} format episodes status season seasonYear coverImage{large medium}}}}}}`;
  try {
    const json = await anilistGql(gql, { search: q });
    const m = json?.data?.Media;
    if (!m) { anilistMetaCache.set(key, { data: null, ts: Date.now() }); return null; }
    const res = {
      anilist_id: Number(m.id) || null,
      mal_id: Number(m.idMal) || null,
      season_year: m.seasonYear || null,
      duration_min: m.duration || null,
      format: m.format || '',
      genres: Array.isArray(m.genres) ? m.genres : [],
      romaji_title: m.title?.romaji || '',
      english_title: m.title?.english || '',
      native_title: m.title?.native || '',
      synopsis: cleanSynopsisText(m.description),
      banner_url: m.bannerImage || '',
      thumbnail_url: m.coverImage?.extraLarge || m.coverImage?.large || '',
      relations: mapAniListRelations(m),
      recommendations: mapAniListRecommendations(m),
    };
    anilistMetaCache.set(key, { data: res, ts: Date.now() });
    return res;
  } catch {
    return null;
  }
}

async function getAnimeDetailsAniList(showId) {
  const idNum = parseInt(String(showId).replace(/^al_/, ''), 10);
  if (!Number.isFinite(idNum) || idNum <= 0) return null;
  const gql = `query($id:Int){Media(id:$id,type:ANIME){id idMal title{english romaji native}coverImage{extraLarge large}bannerImage description(asHtml:false) status format duration averageScore season seasonYear genres episodes nextAiringEpisode{episode}studios{nodes{name}} relations{edges{relationType(version:2) node{id type title{english romaji native} format episodes status season seasonYear coverImage{large medium}}}} recommendations(sort:RATING_DESC,page:1,perPage:16){nodes{mediaRecommendation{id type title{english romaji native} format episodes status season seasonYear coverImage{large medium}}}}}}`;
  const json = await anilistGql(gql, { id: idNum });
  const m = json?.data?.Media;
  if (!m) return null;
  const epCount = estimateAnilistEpisodes(m);
  const epList = Array.from({ length: epCount }, (_, i) => String(i + 1));
  return {
    id: String(m.id),
    anilist_id: Number(m.id),
    mal_id: Number(m.idMal) || null,
    title: m.title?.english || m.title?.romaji || 'Untitled',
    title_english: m.title?.english || '',
    title_romaji: m.title?.romaji || '',
    native_title: m.title?.native || '',
    thumbnail_url: m.coverImage?.extraLarge || m.coverImage?.large || '',
    banner_url: m.bannerImage || m.coverImage?.extraLarge || m.coverImage?.large || '',
    synopsis: cleanSynopsisText(m.description),
    status: fmtAlStatus(m.status),
    type: fmtAlType(m.format),
    raw_format: m.format || 'TV',
    score: m.averageScore ? Number((m.averageScore / 10).toFixed(1)) : null,
    season: m.seasonYear ? { quarter: m.season || '', year: m.seasonYear } : null,
    genres: Array.isArray(m.genres) ? m.genres : [],
    studios: Array.isArray(m.studios?.nodes) ? m.studios.nodes.map((s) => s.name) : [],
    duration_min: m.duration || 24,
    episodes_sub: epCount,
    episodes_dub: 0,
    relations: mapAniListRelations(m),
    recommendations: mapAniListRecommendations(m),
    _subList: epList,
    _dubList: [],
  };
}

function mapShowSummary(edge) {
  const subCount = Number(edge?.availableEpisodes?.sub || 0);
  const dubCount = Number(edge?.availableEpisodes?.dub || 0);
  const lastSub = edge?.lastEpisodeInfo?.sub?.episodeString;
  return {
    id: String(edge._id || ''),
    title: edge.englishName || edge.name || 'Untitled',
    native_title: edge.nativeName || '',
    thumbnail_url: cleanImageUrl(edge.thumbnail),
    banner_url: cleanImageUrl(edge.banner) || cleanImageUrl(edge.thumbnail),
    episodes_sub: subCount,
    episodes_dub: dubCount,
    latest_episode: lastSub ? String(lastSub) : (subCount > 0 ? String(subCount) : '1'),
    score: typeof edge.score === 'number' && edge.score > 0 ? Number(edge.score.toFixed(1)) : null,
    status: edge.status || '',
    type: edge.type || 'TV',
    season: edge.season || null,
    genres: Array.isArray(edge.genres) ? edge.genres : [],
    updated_at: edge.lastUpdateEnd || '',
  };
}

const SHOWS_QUERY = `query($search: SearchInput, $limit: Int, $page: Int, $translationType: VaildTranslationTypeEnumType, $countryOrigin: VaildCountryOriginEnumType) {
  shows(search: $search, limit: $limit, page: $page, translationType: $translationType, countryOrigin: $countryOrigin) {
    pageInfo { total }
    edges {
      _id name englishName nativeName thumbnail banner score status type
      season genres availableEpisodes lastEpisodeInfo lastUpdateEnd
    }
  }
}`;

async function getCatalogPage({ sortBy = 'Latest_Update', genre = 'All', query = '', page = 1, limit = 18 }) {
  try {
    const search = { allowAdult: true, allowUnknown: true, sortBy };
    if (query) search.query = query;
    if (genre && genre !== 'All') search.genres = [genre];
    const json = await allanimeGql(SHOWS_QUERY, {
      search,
      limit,
      page,
      translationType: 'sub',
      countryOrigin: 'ALL',
    });
    const edges = json?.data?.shows?.edges || [];
    const total = Number(json?.data?.shows?.pageInfo?.total || edges.length);
    const items = dedupeCatalogItems(edges.map(mapShowSummary).filter((s) => s.id && (s.episodes_sub > 0 || s.episodes_dub > 0)));
    if (items.length > 0) {
      return { items, page, limit, total, total_pages: Math.max(1, Math.min(40, Math.ceil(total / limit))) };
    }
  } catch {}
  return getCatalogPageAniList({ sortBy, genre, query, page, limit });
}

const baseDetailCache = new Map();
async function getAnimeBaseDetails(showId) {
  const cached = baseDetailCache.get(showId);
  if (cached && Date.now() - cached.ts < 900000) return cached.data;
  if (/^(?:al_)?\d+$/.test(String(showId))) {
    const al = await getAnimeDetailsAniList(showId).catch(() => null);
    if (al) {
      al.episodes_sub_list = al._subList;
      al.episodes_dub_list = al._dubList;
      baseDetailCache.set(showId, { data: al, ts: Date.now() });
      return al;
    }
  }
  const q = `query($showId: String!) {
    show(_id: $showId) {
      _id name englishName nativeName thumbnail banner description status type
      score season genres studios episodeDuration airedStart availableEpisodes availableEpisodesDetail aniListId malId
    }
  }`;
  try {
    const json = await allanimeGql(q, { showId });
    const s = json?.data?.show;
    if (s) {
      const subList = dedupeEpisodeList(Array.isArray(s?.availableEpisodesDetail?.sub) ? s.availableEpisodesDetail.sub : []);
      const dubList = dedupeEpisodeList(Array.isArray(s?.availableEpisodesDetail?.dub) ? s.availableEpisodesDetail.dub : []);
      const durMs = Number(s.episodeDuration || 0);
      const baseTitle = s.englishName || s.name || 'Untitled';
      const rawSyn = cleanSynopsisText(s.description || '');
      const base = {
        id: String(s._id),
        allanime_id: String(s._id),
        anilist_id: Number(s.aniListId) || null,
        mal_id: Number(s.malId) || null,
        title: baseTitle,
        title_english: s.englishName || '',
        title_romaji: s.name || '',
        native_title: s.nativeName || '',
        thumbnail_url: cleanImageUrl(s.thumbnail),
        banner_url: cleanImageUrl(s.banner) || cleanImageUrl(s.thumbnail) || '',
        synopsis: rawSyn,
        status: s.status || '',
        type: s.type || 'TV',
        raw_format: s.type || 'TV',
        score: typeof s.score === 'number' && s.score > 0 ? Number(s.score.toFixed(2)) : null,
        season: s.season || null,
        genres: Array.isArray(s.genres) ? s.genres : [],
        studios: Array.isArray(s.studios) ? s.studios : [],
        duration_min: durMs > 0 ? Math.round(durMs / 60000) : 24,
        episodes_sub: Number(s?.availableEpisodes?.sub || subList.length || 0),
        episodes_dub: Number(s?.availableEpisodes?.dub || dubList.length || 0),
        episodes_sub_list: subList,
        episodes_dub_list: dubList,
        relations: [],
        recommendations: [],
        _subList: subList,
        _dubList: dubList,
      };
      baseDetailCache.set(showId, { data: base, ts: Date.now() });
      return base;
    }
  } catch {}
  return getAnimeDetailsAniList(showId);
}

async function getAnimeDetails(showId, fastMode = false) {
  const base = await getAnimeBaseDetails(showId);
  if (!base) return null;
  if ((base.relations && base.relations.length) || (base.recommendations && base.recommendations.length)) {
    return { ...base, enrichment_pending: false };
  }
  const key = String(base.title || '').trim().toLowerCase();
  const cached = anilistMetaCache.get(key);
  if (cached && Date.now() - cached.ts < 1800000) {
    const en = cached.data;
    const rawSyn = base.synopsis || '';
    return {
      ...base,
      anilist_id: base.anilist_id || en?.anilist_id || null,
      mal_id: base.mal_id || en?.mal_id || null,
      duration_min: base.duration_min || en?.duration_min || 24,
      genres: base.genres?.length ? base.genres : (en?.genres || []),
      thumbnail_url: base.thumbnail_url || en?.thumbnail_url || '',
      banner_url: base.banner_url || en?.banner_url || '',
      synopsis: (en?.synopsis && en.synopsis.length >= rawSyn.length * 0.7) ? en.synopsis : (rawSyn || en?.synopsis || ''),
      relations: en?.relations || [],
      recommendations: en?.recommendations || [],
      enrichment_pending: false,
    };
  }
  if (fastMode) {
    enrichFromAniList(base.title, base.title_romaji || base.title_english).catch(() => null);
    return { ...base, enrichment_pending: true };
  }
  const en = await Promise.race([
    enrichFromAniList(base.title, base.title_romaji || base.title_english).catch(() => null),
    new Promise((r) => setTimeout(() => r(null), 2200)),
  ]);
  const rawSyn = base.synopsis || '';
  return {
    ...base,
    anilist_id: base.anilist_id || en?.anilist_id || null,
    mal_id: base.mal_id || en?.mal_id || null,
    duration_min: base.duration_min || en?.duration_min || 24,
    genres: base.genres?.length ? base.genres : (en?.genres || []),
    thumbnail_url: base.thumbnail_url || en?.thumbnail_url || '',
    banner_url: base.banner_url || en?.banner_url || '',
    synopsis: (en?.synopsis && en.synopsis.length >= rawSyn.length * 0.7) ? en.synopsis : (rawSyn || en?.synopsis || ''),
    relations: en?.relations || [],
    recommendations: en?.recommendations || [],
    enrichment_pending: !en,
  };
}

// ============================================================================
// CACHES & SHARED HLS PLAYLIST HELPERS
// ============================================================================
const streamCache = new Map();
const catalogCache = new Map();
const manifestCache = new Map();
const subCache = new Map();

function decodeZokoBlob(b64) {
  const raw = Buffer.from(b64, 'base64');
  const out = Buffer.alloc(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw[i] ^ XOR_KEY[i % XOR_KEY.length];
  return JSON.parse(out.toString('utf8'));
}

function parseMasterVariants(masterM3u8, masterUrl) {
  const lines = stripM3u8Prefix(masterM3u8).replace(/\r/g, '').split('\n');
  const variants = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith('#EXT-X-STREAM-INF:')) continue;
    const bwM = line.match(/BANDWIDTH=(\d+)/);
    const resM = line.match(/RESOLUTION=\d+x(\d+)/);
    const nextUri = lines.slice(i + 1).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
    if (!nextUri) continue;
    let absUrl = '';
    try { absUrl = new URL(nextUri, masterUrl).toString(); } catch { continue; }
    const height = resM ? parseInt(resM[1], 10) : 0;
    const bandwidth = bwM ? parseInt(bwM[1], 10) : 0;
    variants.push({
      quality: height > 0 ? height + 'p' : 'auto',
      height,
      bandwidth,
      estimatedMbps: bandwidth > 0 ? Number((bandwidth / 1000000).toFixed(2)) : 0,
      estimatedMbPerMin: bandwidth > 0 ? Number(((bandwidth * 60) / 8 / 1024 / 1024).toFixed(1)) : 0,
      url: absUrl,
    });
  }
  variants.sort((a, b) => a.height - b.height || a.bandwidth - b.bandwidth);
  return variants;
}

function pickQualityItem(items, quality, getHeight, lowData = false) {
  if (!items.length) return null;
  const sorted = [...items].sort((a, b) => (getHeight(a) || 0) - (getHeight(b) || 0));
  if (quality === 'worst') return sorted[0];
  if (quality === 'auto' && lowData) {
    // Low-data sweet spot: sharp 480p if available, else 360p (lowest efficient)
    const under480 = sorted.filter((it) => getHeight(it) > 0 && getHeight(it) <= 480);
    return under480.length ? under480[under480.length - 1] : sorted[0];
  }
  if (quality === 'auto' || quality === 'best') return sorted[sorted.length - 1];
  const wantH = parseInt(String(quality).replace(/p$/i, ''), 10);
  if (!Number.isFinite(wantH) || wantH <= 0) return sorted[sorted.length - 1];
  const exact = sorted.find((it) => getHeight(it) === wantH);
  if (exact) return exact;
  const under = sorted.filter((it) => getHeight(it) > 0 && getHeight(it) <= wantH);
  return under.length ? under[under.length - 1] : sorted[0];
}

function isJapaneseLang(language) {
  return /^(?:ja|jpn|jp|japanese)(?:[-_].*)?$/i.test(String(language || '').trim())
    || /japanese/i.test(String(language || ''));
}

function parseHlsAudioTracks(manifest, manifestUrl) {
  const tracks = [];
  for (const line of String(manifest || '').split(/\r?\n/)) {
    if (!/^#EXT-X-MEDIA:/i.test(line) || !/\bTYPE=AUDIO\b/i.test(line)) continue;
    const attrs = {};
    const body = line.slice(line.indexOf(':') + 1);
    for (const match of body.matchAll(/([A-Z0-9-]+)=((?:"[^"]*")|[^,]*)/gi)) {
      attrs[match[1].toLowerCase()] = match[2].replace(/^"|"$/g, '');
    }
    const language = String(attrs.language || '').trim();
    const name = String(attrs.name || language).trim();
    const url = attrs.uri ? absoluteHttpUrl(attrs.uri, manifestUrl) : '';
    if (!language && !name) continue;
    tracks.push({ language, name, url });
  }
  return tracks;
}

function rewriteM3u8Playlist(rawText, baseUrl, referer, targetQuality, opts = {}) {
  const stripPrefix = Boolean(opts.stripPrefix);
  const lowData = Boolean(opts.lowData);
  const preferredAudio = opts.preferredAudio || null;
  let workingText = stripM3u8Prefix(rawText).replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  const shouldLockQuality = (targetQuality && targetQuality !== 'auto' && targetQuality !== 'best') || (targetQuality === 'auto' && lowData);
  if (shouldLockQuality && workingText.includes('#EXT-X-STREAM-INF:')) {
    const rawLines = workingText.split('\n');
    const headerLines = [];
    const pairs = [];
    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i].trim();
      if (line.startsWith('#EXT-X-STREAM-INF:')) {
        const nextIdx = rawLines.findIndex((l, idx) => idx > i && l.trim() && !l.trim().startsWith('#'));
        if (nextIdx !== -1) {
          const resM = line.match(/RESOLUTION=\d+x(\d+)/i);
          const bwM = line.match(/BANDWIDTH=(\d+)/i);
          pairs.push({
            inf: rawLines[i],
            uri: rawLines[nextIdx].trim(),
            height: resM ? parseInt(resM[1], 10) : 0,
            bw: bwM ? parseInt(bwM[1], 10) : 0,
          });
          i = nextIdx;
          continue;
        }
      }
      if (!line.startsWith('#EXT-X-I-FRAME-STREAM-INF:')) headerLines.push(rawLines[i]);
    }
    if (pairs.length) {
      const chosen = pickQualityItem(pairs, targetQuality || 'auto', (p) => p.height || p.bw, lowData) || pairs[0];
      workingText = [...headerLines, chosen.inf, chosen.uri].join('\n');
    }
  }

  const flags = stripPrefix ? 'strip' : '';
  const looksLikeM3u8 = (absUrl) => {
    if (/\.m3u8(\?|$)/i.test(absUrl)) return true;
    try {
      const u = new URL(absUrl);
      const inner = u.searchParams.get('url') || u.searchParams.get('u') || '';
      if (inner && /\.m3u8(\?|$)/i.test(inner)) return true;
    } catch {}
    return false;
  };

  return workingText.split('\n').map((origLine) => {
    let line = origLine;
    const trimmed = line.trim();
    if (!trimmed) return '';
    if (preferredAudio && /^#EXT-X-MEDIA:/i.test(trimmed) && /\bTYPE=AUDIO\b/i.test(trimmed)) {
      const attrs = {};
      for (const match of trimmed.slice(trimmed.indexOf(':') + 1).matchAll(/([A-Z0-9-]+)=((?:"[^"]*")|[^,]*)/gi)) {
        attrs[match[1].toLowerCase()] = match[2].replace(/^"|"$/g, '');
      }
      const selected = (attrs.language || attrs.name) === (preferredAudio.language || preferredAudio.name)
        && (!attrs.name || attrs.name === preferredAudio.name);
      const flag = selected ? 'YES' : 'NO';
      line = /\bDEFAULT=(?:YES|NO)/i.test(line)
        ? line.replace(/\bDEFAULT=(?:YES|NO)/i, `DEFAULT=${flag}`)
        : `${line},DEFAULT=${flag}`;
    }
    if (trimmed.startsWith('#')) {
      if (!line.includes('URI="')) return line;
      return line.replace(/URI="([^"]+)"/g, (_m, uri) => {
        try {
          const abs = new URL(uri, baseUrl).toString();
          if (!validateExternalMediaUrl(abs)) return 'URI="' + uri + '"';
          const isPl = looksLikeM3u8(abs) || trimmed.startsWith('#EXT-X-MEDIA:');
          const isKey = trimmed.startsWith('#EXT-X-KEY:');
          return 'URI="' + buildSignedProxyUrl(isPl ? '/api/hls/manifest.m3u8' : '/api/hls/seg.ts', abs, referer, isKey ? '' : flags) + '"';
        } catch {
          return 'URI="' + uri + '"';
        }
      });
    }
    try {
      const abs = new URL(trimmed, baseUrl).toString();
      if (!validateExternalMediaUrl(abs)) return line;
      const isNested = looksLikeM3u8(abs) || trimmed.includes('index.m3u8');
      return buildSignedProxyUrl(isNested ? '/api/hls/manifest.m3u8' : '/api/hls/seg.ts', abs, referer, flags);
    } catch {
      return line;
    }
  }).join('\n');
}

// ============================================================================
// PROVIDER 1: ALLANIME DIRECT (allanime.day + allmanga.to clock.json)
// ============================================================================
const allanimeMatchCache = new Map();

function decodeAllAnimeSourceUrl(raw) {
  const s = String(raw || '').trim();
  if (!s.startsWith('--')) return s;
  const hex = s.slice(2);
  let out = '';
  for (let i = 0; i + 1 < hex.length; i += 2) {
    const byte = parseInt(hex.slice(i, i + 2), 16);
    if (Number.isNaN(byte)) return '';
    out += String.fromCharCode(byte ^ 0x38);
  }
  return out;
}

async function findAllAnimeShowId(showId, titles) {
  if (showId && !/^(?:al_)?\d+$/.test(showId) && !showId.startsWith('ap_')) return showId;
  const cached = allanimeMatchCache.get(showId);
  if (cached && Date.now() - cached.ts < 3600000) return cached.id;

  const queries = buildSearchQueries(titles[0], titles[1]);
  for (const q of queries.slice(0, 3)) {
    try {
      const json = await allanimeGql(SHOWS_QUERY, {
        search: { allowAdult: true, allowUnknown: true, query: q },
        limit: 12,
        page: 1,
        translationType: 'sub',
        countryOrigin: 'ALL',
      }, 7500);
      const edges = json?.data?.shows?.edges || [];
      if (!edges.length) continue;
      edges.sort((a, b) => bestTitleScore(titles, b.englishName || b.name) - bestTitleScore(titles, a.englishName || a.name));
      const best = edges[0];
      if (best?._id && bestTitleScore(titles, best.englishName || best.name) >= 320) {
        allanimeMatchCache.set(showId, { id: String(best._id), ts: Date.now() });
        return String(best._id);
      }
    } catch {}
  }
  return null;
}

async function resolveViaAllAnime(ctx) {
  const aaId = await findAllAnimeShowId(ctx.showId, ctx.titles);
  if (!aaId) return null;

  const gql = `query($showId: String!, $translationType: VaildTranslationTypeEnumType!, $episodeString: String!) {
    episode(showId: $showId, translationType: $translationType, episodeString: $episodeString) {
      episodeString
      sourceUrls
    }
  }`;
  const json = await allanimeGql(gql, { showId: aaId, translationType: ctx.mode, episodeString: String(ctx.epNo) }, 8500);
  const sourceUrls = json?.data?.episode?.sourceUrls;
  if (!Array.isArray(sourceUrls) || !sourceUrls.length) return null;

  const ordered = [...sourceUrls].sort((a, b) => (Number(b.priority) || 0) - (Number(a.priority) || 0));
  const candidates = [];

  for (const entry of ordered.slice(0, 10)) {
    const decoded = decodeAllAnimeSourceUrl(entry?.sourceUrl);
    if (!decoded) continue;
    if (decoded.startsWith('/apivtwo/clock')) {
      const clockPath = decoded.replace('/clock?', '/clock.json?').replace(/\/clock$/, '/clock.json');
      let data = null;
      for (const site of ALLANIME_SITES) {
        try {
          data = JSON.parse(await fetchText(site + clockPath, { Referer: ALLANIME_REFERER, Accept: 'application/json' }, 6500));
          if (Array.isArray(data?.links) && data.links.length) break;
        } catch {}
      }
      const links = Array.isArray(data?.links) ? data.links : [];
      for (const lk of links) {
        const url = String(lk?.link || lk?.src || '').trim();
        if (!url || !validateExternalMediaUrl(url)) continue;
        const isHls = Boolean(lk?.hls) || /\.m3u8(\?|$)/i.test(url);
        const isMp4 = Boolean(lk?.mp4) || /\.mp4(\?|$)/i.test(url);
        if (!isHls && !isMp4 && !/wixmp|sharepoint|fast4speed|repackager/i.test(url)) continue;
        const resM = String(lk?.resolutionStr || '').match(/(\d{3,4})/);
        const height = resM ? parseInt(resM[1], 10) : 720;
        const ref = lk?.headers?.Referer || lk?.headers?.referer || ALLANIME_REFERER + '/';
        const subs = Array.isArray(lk?.subtitles)
          ? lk.subtitles.filter((s) => s?.src && validateExternalMediaUrl(s.src)).map((s, idx) => ({
              lang: String(s.lang || 'en').slice(0, 12),
              label: String(s.label || s.lang || 'English').slice(0, 48),
              isDefault: idx === 0,
              url: String(s.src).trim(),
            }))
          : [];
        candidates.push({ url, isHls, height, referer: ref, subtitles: subs });
      }
    } else if (/^https?:\/\//i.test(decoded) && /\.(mp4|m3u8)(\?|$)/i.test(decoded) && validateExternalMediaUrl(decoded)) {
      candidates.push({ url: decoded, isHls: /\.m3u8(\?|$)/i.test(decoded), height: 720, referer: ALLANIME_REFERER + '/', subtitles: [] });
    }
    if (candidates.length >= 6) break;
  }

  if (!candidates.length) return null;
  const hlsList = candidates.filter((c) => c.isHls);
  const mp4List = candidates.filter((c) => !c.isHls);

  // Prefer multi-quality HLS first (enables genuine 360p/480p Low Data + 720p/1080p HD switching!)
  // Fall back to direct MP4 if HLS unavailable
  const orderedPool = (ctx.lowData || ctx.quality === '360' || ctx.quality === '480' || hlsList.length)
    ? [...hlsList, ...mp4List]
    : [...mp4List, ...hlsList];

  for (const cand of orderedPool) {
    if (cand.isHls) {
      try {
        const txt = await fetchText(cand.url, { Referer: cand.referer }, 6500);
        if (txt.includes('#EXTM3U')) {
          const rawMasterText = stripM3u8Prefix(txt);
          const variants = parseMasterVariants(rawMasterText, cand.url);
          const pickedVar = pickQualityItem(variants, ctx.quality, (v) => v.height, ctx.lowData);
          const availQuals = variants.length ? [...new Set(variants.map((v) => v.quality))] : ['720p'];
          return {
            url: cand.url,
            downloadUrl: mp4List[0]?.url || '',
            rawMasterText,
            referer: cand.referer,
            isHls: true,
            resolution: pickedVar?.quality || (cand.height ? cand.height + 'p' : '720p'),
            availableQualities: availQuals,
            variants,
            subtitles: cand.subtitles,
            availableModes: [ctx.mode],
            provider: 'allanime',
          };
        }
      } catch {}
    } else {
      const probe = await probeDirectMp4(cand.url, { referer: cand.referer, minBytes: 512 * 1024, timeoutMs: 5500 });
      if (probe.ok) {
        const picked = pickQualityItem(mp4List, ctx.quality, (c) => c.height, ctx.lowData) || cand;
        return {
          url: picked.url,
          downloadUrl: picked.url,
          rawMasterText: '',
          referer: picked.referer,
          isHls: false,
          resolution: (picked.height || 720) + 'p',
          availableQualities: [...new Set(mp4List.map((m) => (m.height || 720) + 'p'))],
          variants: [],
          subtitles: picked.subtitles,
          availableModes: [ctx.mode],
          provider: 'allanime',
        };
      }
    }
  }
  return null;
}

// ============================================================================
// PROVIDER 2: KAA (kaa.lt -> krussdomi.com master HLS with full quality ladder)
// ============================================================================
const kaaMatchCache = new Map();

async function kaaFetchJson(url, init = {}, timeoutMs = 8500) {
  const txt = await fetchText(url, { Accept: 'application/json', ...(init.headers || {}) }, timeoutMs, init);
  return JSON.parse(txt);
}

async function resolveViaKaa(ctx) {
  let series = kaaMatchCache.get(ctx.showId);
  if (!series || Date.now() - series.ts >= 3600000) {
    const queries = buildSearchQueries(ctx.titles[0], ctx.titles[1]).slice(0, 3);
    const all = new Map();
    for (const q of queries) {
      try {
        const data = await kaaFetchJson(`${KAA_BASE}/api/fsearch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ page: 1, query: q }),
        }, 7500);
        for (const r of (Array.isArray(data?.result) ? data.result : [])) {
          if (r?.slug && !all.has(r.slug)) all.set(r.slug, r);
        }
        if (all.size >= 4) break;
      } catch {}
    }
    if (!all.size) return null;
    const scored = [...all.values()].map((c) => {
      let sc = Math.max(
        bestTitleScore(ctx.titles, c.title_en || ''),
        bestTitleScore(ctx.titles, c.title || ''),
        bestTitleScore(ctx.titles, String(c.slug || '').replace(/-/g, ' '))
      );
      if (ctx.year && c.year) {
        const diff = Math.abs(Number(ctx.year) - Number(c.year));
        sc *= diff === 0 ? 1.15 : diff === 1 ? 0.9 : 0.7;
      }
      return { c, sc };
    }).sort((a, b) => b.sc - a.sc);
    if (!scored.length || scored[0].sc < 340) return null;
    series = { slug: scored[0].c.slug, locales: Array.isArray(scored[0].c.locales) ? scored[0].c.locales : [], ts: Date.now() };
    kaaMatchCache.set(ctx.showId, series);
  }

  const showInfo = await kaaFetchJson(`${KAA_BASE}/api/show/${encodeURIComponent(series.slug)}`, {}, 7500);
  const locales = Array.isArray(showInfo?.locales) ? showInfo.locales : series.locales;
  if (ctx.mode === 'dub' && !locales.includes('en-US')) return null;

  let fullSlug = '';
  const epNum = parseFloat(ctx.epNo);
  if (showInfo?.type === 'movie') {
    const m = String(showInfo.watch_uri || '').match(/\/(ep-\d+-[a-f0-9]+)$/i);
    if (m) fullSlug = m[1];
  } else {
    const langParam = ctx.mode === 'dub' ? 'en-US' : 'ja-JP';
    const epData = await kaaFetchJson(`${KAA_BASE}/api/show/${encodeURIComponent(series.slug)}/episodes?ep=${encodeURIComponent(ctx.epNo)}&lang=${langParam}`, {}, 7500).catch(() => null);
    let list = Array.isArray(epData?.result) ? epData.result : [];
    let ep = list.find((e) => Number(e.episode_number) === epNum);
    if (!ep && Array.isArray(epData?.pages) && epData.pages.length > 1) {
      const targetPage = epData.pages.find((pg) => Array.isArray(pg.eps) && pg.eps.some((n) => Number(n) === epNum));
      if (targetPage?.eps?.[0]) {
        const d2 = await kaaFetchJson(`${KAA_BASE}/api/show/${encodeURIComponent(series.slug)}/episodes?ep=${targetPage.eps[0]}&lang=${langParam}`, {}, 7500).catch(() => null);
        list = Array.isArray(d2?.result) ? d2.result : list;
        ep = list.find((e) => Number(e.episode_number) === epNum);
      }
    }
    ep = ep || list[0];
    if (ep?.slug) fullSlug = `ep-${ep.episode_number}-${ep.slug}`;
  }
  if (!fullSlug) return null;

  const epServers = await kaaFetchJson(`${KAA_BASE}/api/show/${encodeURIComponent(series.slug)}/episode/${encodeURIComponent(fullSlug)}`, {}, 7500);
  const servers = Array.isArray(epServers?.servers) ? epServers.servers : [];
  for (const s of servers) {
    const idM = String(s?.src || '').match(/[?&]id=([^&]+)/);
    if (!idM) continue;
    const masterUrl = `${KAA_HLS_BASE}/${idM[1]}/master.m3u8`;
    const referer = 'https://krussdomi.com/';
    try {
      const txt = await fetchText(masterUrl, { Referer: referer }, 7000);
      if (!txt.includes('#EXTM3U')) continue;
      const rawMasterText = stripM3u8Prefix(txt);
      const variants = parseMasterVariants(rawMasterText, masterUrl);
      const availQuals = [...new Set(variants.map((v) => v.quality))];
      const pickedVar = pickQualityItem(variants, ctx.quality, (v) => v.height, ctx.lowData);
      return {
        url: masterUrl,
        downloadUrl: '',
        rawMasterText,
        referer,
        isHls: true,
        resolution: pickedVar?.quality || availQuals[availQuals.length - 1] || '720p',
        availableQualities: availQuals.length ? availQuals : ['360p', '720p', '1080p'],
        variants,
        subtitles: [],
        availableModes: locales.includes('en-US') ? ['sub', 'dub'] : ['sub'],
        provider: 'kaa',
      };
    } catch {}
  }
  return null;
}

// ============================================================================
// PROVIDER 3: ANIMEGG (animegg.org -> embed videoSources MP4 / HLS)
// ============================================================================
const animeggSearchCache = new Map();
const animeggMatchCache = new Map();

async function searchAnimeGG(query) {
  const key = String(query || '').trim().toLowerCase();
  if (!key) return [];
  const cached = animeggSearchCache.get(key);
  if (cached && Date.now() - cached.ts < 120000) return cached.items;
  const html = await fetchText(`${ANIMEGG_BASE}/search/?q=${encodeURIComponent(query)}`, { Referer: `${ANIMEGG_BASE}/` }, 8500);
  const items = [];
  const seen = new Set();
  for (const m of html.matchAll(/<a\b[^>]*class=["'][^"']*\bmse\b[^"']*["'][^>]*>[\s\S]*?<\/a>/gi)) {
    const tag = m[0].match(/<a\b[^>]*>/i)?.[0] || '';
    const href = htmlAttr(tag, 'href');
    const slug = href.match(/^\/series\/([^/?#]+)/)?.[1];
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    const strong = m[0].match(/<strong[^>]*>([\s\S]*?)<\/strong>/i)?.[1];
    items.push({ slug, title: strong ? stripTags(strong) : slug.replace(/-/g, ' ') });
  }
  animeggSearchCache.set(key, { items, ts: Date.now() });
  return items;
}

function parseAnimeGGVideoSources(html) {
  const m = String(html || '').match(/var\s+videoSources\s*=\s*(\[[\s\S]*?\]);/);
  if (!m) return [];
  let parsed = [];
  try {
    const asJson = m[1]
      .replace(/([{,]\s*)([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g, '$1"$2":')
      .replace(/:\s*'([^']*)'/g, ': "$1"')
      .replace(/,\s*([}\]])/g, '$1');
    parsed = JSON.parse(asJson);
  } catch {
    return [];
  }
  return parsed.map((s) => {
    let backup = '';
    if (s.bk) {
      try { backup = decodeURIComponent(Buffer.from(String(s.bk), 'base64').toString('utf8')); } catch {}
    }
    const rawFile = String(s.file || '').trim();
    const url = rawFile ? (rawFile.startsWith('http') ? rawFile : `${ANIMEGG_BASE}${rawFile.startsWith('/') ? '' : '/'}${rawFile}`) : '';
    const hm = String(s.label || '').match(/(\d{3,4})/);
    return {
      quality: s.label || '720p',
      height: hm ? parseInt(hm[1], 10) : 720,
      url: validateExternalMediaUrl(url) ? url : '',
      backup: validateExternalMediaUrl(backup) ? backup : '',
    };
  }).filter((s) => s.url || s.backup);
}

async function resolveViaAnimeGG(ctx) {
  const cacheKey = `${ctx.showId}:${ctx.mode}`;
  let slug = animeggMatchCache.get(cacheKey)?.slug || '';
  if (!slug || Date.now() - (animeggMatchCache.get(cacheKey)?.ts || 0) >= 3600000) {
    const queries = buildSearchQueries(ctx.titles[0], ctx.titles[1]);
    const firstWord = String(ctx.titles[0] || '').split(/\s+/)[0]?.replace(/[^a-zA-Z0-9]/g, '');
    if (firstWord && firstWord.length >= 4 && !queries.includes(firstWord)) queries.push(firstWord);
    const all = new Map();
    for (const q of queries.slice(0, 3)) {
      try {
        const res = await searchAnimeGG(q);
        for (const r of res) if (!all.has(r.slug)) all.set(r.slug, r);
        if (all.size >= 4) break;
      } catch {}
    }
    const wantDub = ctx.mode === 'dub';
    const cands = [...all.values()].filter((c) => {
      const str = `${c.slug} ${c.title}`;
      const isDub = /(?:^|[-\s(])dub(?:bed)?(?:$|[-\s)])/i.test(str);
      const isSub = /(?:^|[-\s(])sub(?:bed)?(?:$|[-\s)])/i.test(str);
      if (wantDub && isSub) return false;
      if (!wantDub && isDub) return false;
      return true;
    });
    if (!cands.length) return null;
    cands.sort((a, b) => bestTitleScore(ctx.titles, b.title) - bestTitleScore(ctx.titles, a.title));
    if (bestTitleScore(ctx.titles, cands[0].title) < 340) return null;
    slug = cands[0].slug;
    animeggMatchCache.set(cacheKey, { slug, ts: Date.now() });
  }

  const seriesHtml = await fetchText(`${ANIMEGG_BASE}/series/${encodeURIComponent(slug)}`, { Referer: `${ANIMEGG_BASE}/` }, 8500);
  const episodes = [];
  for (const m of seriesHtml.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const block = m[1];
    if (!/\banm_det_pop\b/.test(block)) continue;
    const link = block.match(/<a\b[^>]*class=["'][^"']*anm_det_pop[^"']*["'][^>]*>/i)?.[0] || '';
    const href = htmlAttr(link, 'href').replace(/#.*$/, '').replace(/^\//, '');
    const strong = stripTags(block.match(/<strong[^>]*>([\s\S]*?)<\/strong>/i)?.[1] || '');
    const numMatch = strong.match(/(\d+)-(\d+)\s*$/) || strong.match(/(\d+)\s*$/);
    if (!numMatch || !href) continue;
    episodes.push({ number: parseInt(numMatch[1], 10), epSlug: href });
  }
  const epFloat = parseFloat(ctx.epNo);
  const ep = episodes.find((e) => e.number === epFloat)
    || episodes[Math.max(0, Math.min(episodes.length - 1, Math.round(epFloat) - 1))];
  if (!ep) return null;

  const watchHtml = await fetchText(`${ANIMEGG_BASE}/${ep.epSlug}`, { Referer: `${ANIMEGG_BASE}/` }, 8500);
  const tabs = [];
  for (const m of watchHtml.matchAll(/<a\b[^>]*data-toggle=["']tab["'][^>]*>/gi)) {
    const tag = m[0];
    const embedId = htmlAttr(tag, 'data-id');
    const version = htmlAttr(tag, 'data-version') || 'subbed';
    if (!embedId) continue;
    const norm = version.startsWith('dub') ? 'dub' : 'sub';
    if (norm === ctx.mode) tabs.push({ embedId, embedUrl: `${ANIMEGG_BASE}/embed/${embedId}` });
  }
  if (!tabs.length) return null;

  for (const tab of tabs.slice(0, 3)) {
    try {
      const embedHtml = await fetchText(tab.embedUrl, { Referer: `${ANIMEGG_BASE}/` }, 8000);
      const sources = parseAnimeGGVideoSources(embedHtml);
      if (!sources.length) continue;
      const chosen = pickQualityItem(sources, ctx.quality, (s) => s.height, ctx.lowData) || sources[0];
      for (const mediaUrl of [chosen.url, chosen.backup].filter(Boolean)) {
        const isHls = /\.m3u8(\?|$)/i.test(mediaUrl);
        if (isHls) {
          const txt = await fetchText(mediaUrl, { Referer: `${ANIMEGG_BASE}/` }, 6500).catch(() => '');
          if (txt.includes('#EXTM3U')) {
            const rawMasterText = stripM3u8Prefix(txt);
            const variants = parseMasterVariants(rawMasterText, mediaUrl);
            return {
              url: mediaUrl,
              downloadUrl: '',
              rawMasterText,
              referer: `${ANIMEGG_BASE}/`,
              isHls: true,
              resolution: chosen.quality,
              availableQualities: [...new Set(sources.map((s) => s.quality))],
              variants,
              subtitles: [],
              availableModes: [ctx.mode],
              provider: 'animegg',
            };
          }
        } else {
          const probe = await probeDirectMp4(mediaUrl, { referer: `${ANIMEGG_BASE}/`, minBytes: 2 * 1024 * 1024, timeoutMs: 5500 });
          if (probe.ok) {
            return {
              url: mediaUrl,
              downloadUrl: mediaUrl,
              rawMasterText: '',
              referer: `${ANIMEGG_BASE}/`,
              isHls: false,
              resolution: chosen.quality,
              availableQualities: [...new Set(sources.map((s) => s.quality))],
              variants: [],
              subtitles: [],
              availableModes: [ctx.mode],
              provider: 'animegg',
            };
          }
        }
      }
    } catch {}
  }
  return null;
}

// ============================================================================
// PROVIDER 4: ANIMESALT (animesalt.cx -> Ravok getVideo HLS + multi-audio)
// ============================================================================
const saltMatchCache = new Map();

function parseSaltSearch(html) {
  const results = [];
  for (const match of String(html || '').matchAll(/<article\b[^>]*>[\s\S]*?<\/article>/gi)) {
    const block = match[0];
    const linkTag = block.match(/<a\b[^>]*href=["'][^"']*\/series\/[^"']+["'][^>]*>/i)?.[0];
    if (!linkTag) continue;
    const href = absoluteHttpUrl(htmlAttr(linkTag, 'href'), ANIMESALT_BASE);
    if (!href) continue;
    const slug = new URL(href).pathname.match(/\/series\/([^/]+)/)?.[1];
    if (!slug) continue;
    const heading = block.match(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/i)?.[1];
    const title = stripTags(heading ?? htmlAttr(linkTag, 'title') ?? '') || slug.replace(/-/g, ' ');
    results.push({ slug, title });
  }
  return results;
}

function parseSaltEpisodeLinks(html) {
  const episodes = new Map();
  for (const match of String(html || '').matchAll(/<a\b[^>]*>/gi)) {
    const href = absoluteHttpUrl(htmlAttr(match[0], 'href'), ANIMESALT_BASE);
    if (!href) continue;
    const slug = new URL(href).pathname.match(/\/episode\/([^/]+)/)?.[1];
    if (!slug || episodes.has(slug)) continue;
    const coords = slug.match(/(?:^|[-/])(\d+)x(\d+(?:\.\d+)?)(?:$|[-/])/i);
    episodes.set(slug, { slug, url: href, season: coords ? Number(coords[1]) : 1, number: coords ? Number(coords[2]) : null });
  }
  return [...episodes.values()];
}

function parseSaltScriptRequest(js, embedUrl) {
  const endpoint = [...String(js || '').matchAll(/url\s*:\s*["']([^"']+)["']\s*\+\s*ID\s*\+\s*["']([^"']+)["']/gi)]
    .find((m) => /getVideo/i.test(m[2]));
  if (!endpoint) return null;
  const code = js.slice(endpoint.index);
  const fieldsBlock = code.match(/data\s*:\s*\{([^}]+)\}\s*,\s*success\s*:/i)?.[1] ?? '';
  const fields = [...fieldsBlock.matchAll(/(?:^|,)\s*([\w$]+)\s*:\s*(ID|document\.referrer)/g)].map((m) => [m[1], m[2]]);
  if (!fields.some(([, v]) => v === 'ID')) return null;
  return { url: (id) => new URL(`${endpoint[1]}${encodeURIComponent(id)}${endpoint[2]}`, embedUrl).href, fields };
}

async function resolveViaAnimeSalt(ctx) {
  let series = saltMatchCache.get(ctx.showId);
  if (!series || Date.now() - series.ts >= 3600000) {
    const queries = buildSearchQueries(ctx.titles[0], ctx.titles[1]).slice(0, 3);
    const all = new Map();
    for (const q of queries) {
      try {
        const html = await fetchText(`${ANIMESALT_BASE}/?s=${encodeURIComponent(q)}`, { Referer: `${ANIMESALT_BASE}/` }, 8500);
        for (const r of parseSaltSearch(html)) if (!all.has(r.slug)) all.set(r.slug, r);
        if (all.size >= 3) break;
      } catch {}
    }
    if (!all.size) return null;
    const ranked = [...all.values()].sort((a, b) => bestTitleScore(ctx.titles, b.title) - bestTitleScore(ctx.titles, a.title));
    if (bestTitleScore(ctx.titles, ranked[0].title) < 340) return null;

    const pageUrl = `${ANIMESALT_BASE}/series/${encodeURIComponent(ranked[0].slug)}/`;
    const html = await fetchText(pageUrl, { Referer: `${ANIMESALT_BASE}/` }, 8500);
    const seasonBtns = [];
    for (const m of html.matchAll(/<a\b[^>]*class=["'][^"']*\bseason-btn\b[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi)) {
      const tag = m[0].match(/<a\b[^>]*>/i)?.[0] || '';
      const season = Number(htmlAttr(tag, 'data-season'));
      const post = htmlAttr(tag, 'data-post');
      if (post && Number.isInteger(season) && season >= 0) seasonBtns.push({ season, post });
    }
    let episodes = parseSaltEpisodeLinks(html);
    if (seasonBtns.length) {
      const action = html.match(/\?action=([a-z0-9_]+)&season=/i)?.[1] || 'action_select_season';
      const ajaxRaw = html.match(/["']url["']\s*:\s*["']([^"']*admin-ajax\.php[^"']*)/i)?.[1] || '/wp-admin/admin-ajax.php';
      const ajaxUrl = absoluteHttpUrl(ajaxRaw, ANIMESALT_BASE) || `${ANIMESALT_BASE}/wp-admin/admin-ajax.php`;
      const seasonM = ctx.titles.join(' ').match(/\bseason\s*(\d+)\b/i);
      const wantedSeason = seasonM ? Number(seasonM[1]) : 1;
      const opt = seasonBtns.find((s) => s.season === wantedSeason) || seasonBtns[0];
      if (opt && opt.post && opt.season > 0) {
        try {
          const u = new URL(ajaxUrl);
          u.search = new URLSearchParams({ action, season: String(opt.season), post: opt.post });
          const ajaxHtml = await fetchText(u.href, { Referer: pageUrl, 'X-Requested-With': 'XMLHttpRequest' }, 8000);
          const fetched = parseSaltEpisodeLinks(ajaxHtml);
          if (fetched.length) episodes = fetched;
        } catch {}
      }
    }
    if (!episodes.length) return null;
    series = { slug: ranked[0].slug, episodes, ts: Date.now() };
    saltMatchCache.set(ctx.showId, series);
  }

  const epFloat = parseFloat(ctx.epNo);
  const ep = series.episodes.find((e) => e.number === epFloat)
    || series.episodes[Math.max(0, Math.min(series.episodes.length - 1, Math.round(epFloat) - 1))];
  if (!ep) return null;

  const epHtml = await fetchText(ep.url, { Referer: `${ANIMESALT_BASE}/` }, 8500);
  const frames = [];
  for (const m of epHtml.matchAll(/<iframe\b[^>]*>/gi)) {
    const url = absoluteHttpUrl(htmlAttr(m[0], 'data-src') || htmlAttr(m[0], 'src'), ep.url);
    if (url) frames.push(url);
  }
  const ravokUrl = frames.find((u) => /ravok/i.test(new URL(u).hostname));
  if (!ravokUrl) return null;

  const embedHtml = await fetchText(ravokUrl, { Referer: ep.url }, 8000);
  const embedOrigin = new URL(ravokUrl).origin;
  const scriptUrls = [...embedHtml.matchAll(/<script\b[^>]*src=["']([^"']+)["'][^>]*>/gi)]
    .map((m) => absoluteHttpUrl(m[1], ravokUrl))
    .filter((u) => u && new URL(u).origin === embedOrigin);

  let api = null;
  for (const sUrl of scriptUrls.slice(0, 5)) {
    const js = await fetchText(sUrl, { Referer: ravokUrl }, 6500).catch(() => '');
    api = parseSaltScriptRequest(js, ravokUrl);
    if (api) break;
  }
  if (!api) return null;

  const videoId = new URL(ravokUrl).pathname.split('/').filter(Boolean).at(-1);
  if (!videoId) return null;
  const body = new URLSearchParams();
  for (const [k, v] of api.fields) body.set(k, v === 'ID' ? videoId : ep.url);

  const rawResp = await fetchText(api.url(videoId), {
    Referer: ravokUrl,
    Origin: embedOrigin,
    Accept: 'application/json, text/javascript, */*; q=0.01',
    'X-Requested-With': 'XMLHttpRequest',
    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
  }, 8000, { method: 'POST', body });
  const data = JSON.parse(rawResp);
  const manifestUrl = absoluteHttpUrl(data?.videoSource ?? data?.securedLink, ravokUrl);
  if (!manifestUrl || data?.hls === false) return null;

  const manifest = stripM3u8Prefix(await fetchText(manifestUrl, { Accept: 'application/vnd.apple.mpegurl,*/*', Referer: ravokUrl }, 7500));
  if (!manifest.startsWith('#EXTM3U')) return null;

  const audioTracks = parseHlsAudioTracks(manifest, manifestUrl);
  const eligible = audioTracks.filter((t) => {
    const jp = isJapaneseLang(t.language) || isJapaneseLang(t.name);
    return ctx.mode === 'sub' ? jp : !jp;
  });
  const preferredAudio = ctx.mode === 'sub'
    ? (eligible[0] || audioTracks[0] || null)
    : (eligible.find((t) => /^(?:en|eng|english)/i.test(`${t.language} ${t.name}`)) || eligible[0] || null);
  if (audioTracks.length && !preferredAudio) return null;

  const variants = parseMasterVariants(manifest, manifestUrl);
  const availQuals = [...new Set(variants.map((v) => v.quality))];
  const pickedVar = pickQualityItem(variants, ctx.quality, (v) => v.height, ctx.lowData);
  const hasSub = !audioTracks.length || audioTracks.some((t) => isJapaneseLang(t.language) || isJapaneseLang(t.name));
  const hasDub = audioTracks.some((t) => !isJapaneseLang(t.language) && !isJapaneseLang(t.name));

  return {
    url: manifestUrl,
    downloadUrl: '',
    rawMasterText: manifest,
    referer: ravokUrl,
    isHls: true,
    preferredAudio,
    resolution: pickedVar?.quality || availQuals[availQuals.length - 1] || '720p',
    availableQualities: availQuals.length ? availQuals : ['720p'],
    variants,
    subtitles: [],
    availableModes: [hasSub ? 'sub' : null, hasDub ? 'dub' : null].filter(Boolean),
    provider: 'animesalt',
  };
}

// ============================================================================
// PROVIDER 5: PAHENIME (pahenime.com -> dual-audio HLS + ftyp prefix stripping)
// ============================================================================
const pahenimeCookieJar = new Map();
const pahenimeMatchCache = new Map();

async function pahenimeFetchJson(url, referer = `${PAHENIME_BASE}/`, init = {}) {
  const { headers: extraHeaders = {}, ...rest } = init;
  const cookie = cookieHeader(pahenimeCookieJar);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(url, {
      ...rest,
      headers: {
        'User-Agent': UA,
        Accept: 'application/json',
        Referer: referer,
        Origin: PAHENIME_BASE,
        'X-Requested-With': 'XMLHttpRequest',
        'Sec-Fetch-Dest': 'empty',
        'Sec-Fetch-Mode': 'cors',
        'Sec-Fetch-Site': 'same-origin',
        ...(cookie ? { Cookie: cookie } : {}),
        ...extraHeaders,
      },
      redirect: 'follow',
      signal: controller.signal,
    });
    captureCookies(pahenimeCookieJar, response);
    const raw = await response.text();
    if (!response.ok) throw new Error(`Pahenime HTTP ${response.status}`);
    return JSON.parse(raw);
  } finally {
    clearTimeout(timer);
  }
}

async function resolveViaPahenime(ctx) {
  let seriesData = pahenimeMatchCache.get(ctx.showId);
  if (!seriesData || Date.now() - seriesData.ts >= 1800000) {
    const queries = buildSearchQueries(ctx.titles[0], ctx.titles[1]).slice(0, 3);
    const candidates = new Map();
    for (const q of queries) {
      try {
        const ref = `${PAHENIME_BASE}/search?q=${encodeURIComponent(q)}`;
        const res = await pahenimeFetchJson(`${PAHENIME_BASE}/api/catalog/find`, ref, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ q, page: 1 }),
        });
        const list = Array.isArray(res?.data) ? res.data : [];
        for (const it of list) if (it?.id && !candidates.has(String(it.id))) candidates.set(String(it.id), it);
        if (ctx.anilistId && list.some((it) => Number(it.anilist_id ?? it.anilistId) === ctx.anilistId)) break;
      } catch {}
    }
    if (!candidates.size) return null;

    const scored = [...candidates.values()].map((it) => {
      const itAl = Number(it.anilist_id ?? it.anilistId) || null;
      const exactAl = ctx.anilistId && itAl === ctx.anilistId ? 5000 : 0;
      const tScore = Math.max(
        bestTitleScore(ctx.titles, it.english_title || it.name || ''),
        bestTitleScore(ctx.titles, it.romaji_title || it.name || '')
      );
      return { it, score: exactAl + tScore };
    }).sort((a, b) => b.score - a.score);

    let resolvedSeries = null;
    for (const { it, score } of scored.slice(0, 3)) {
      if (score < 320) break;
      try {
        const rec = await pahenimeFetchJson(`${PAHENIME_BASE}/api/anime/${encodeURIComponent(it.id)}`);
        if (!rec?.series || !Array.isArray(rec.episodes) || !rec.episodes.length) continue;
        resolvedSeries = { series: rec.series, episodes: rec.episodes, ts: Date.now() };
        break;
      } catch {}
    }
    if (!resolvedSeries) return null;
    seriesData = resolvedSeries;
    pahenimeMatchCache.set(ctx.showId, seriesData);
  }

  const epFloat = parseFloat(ctx.epNo);
  const rows = seriesData.episodes.map((r) => {
    const m = String(r?.episode_number ?? r?.number ?? '').trim().match(/^(\d+(?:\.\d+)?)/);
    return { id: String(r?.id ?? '').trim(), number: m ? Number(m[1]) : null, isDualAudio: r?.is_dual_audio === true };
  }).filter((r) => r.id && r.number !== null);

  const ep = rows.find((r) => r.number === epFloat) || rows[Math.max(0, Math.min(rows.length - 1, Math.round(epFloat) - 1))];
  if (!ep || (ctx.mode === 'dub' && !ep.isDualAudio)) return null;

  const playerUrl = `${PAHENIME_BASE}/player?id=${encodeURIComponent(ep.id)}`;
  const metadata = await pahenimeFetchJson(`${PAHENIME_BASE}/stream/metadata/${encodeURIComponent(ep.id)}`, playerUrl);
  const tracks = Array.isArray(metadata?.audioTracks) ? metadata.audioTracks : [];
  const wantedLang = ctx.mode === 'dub' ? /^(en|eng|english)$/i : /^(ja|jpn|jp|japanese)$/i;
  const audioTrack = tracks.find((t) => wantedLang.test(String(t.lang ?? t.language ?? ''))) ?? (ctx.mode === 'sub' ? tracks[0] : null);
  const resolutions = Array.isArray(metadata?.resolutions) ? metadata.resolutions : [];
  const servers = Array.isArray(metadata?.servers) ? metadata.servers : [];
  if (!audioTrack || !resolutions.length || !servers.length) return null;

  const chosenResObj = pickQualityItem(
    resolutions,
    ctx.quality,
    (r) => Number(String(r.quality ?? '').match(/\d+/)?.[0]) || 0,
    ctx.lowData
  );
  const chosenQuality = String(chosenResObj?.quality || resolutions[0].quality);

  for (const server of servers) {
    if (typeof server?.url !== 'string') continue;
    const startRes = await pahenimeFetchJson(`${PAHENIME_BASE}/stream/start/${encodeURIComponent(ep.id)}`, playerUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ quality: chosenQuality, audioIndex: Number(audioTrack.index) || 0, serverUrl: server.url }),
    }).catch(() => null);
    const streamUrl = String(startRes?.streamUrl || '').trim();
    if (!streamUrl || !validateExternalMediaUrl(streamUrl)) continue;

    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 8000);
      const mr = await fetch(streamUrl, {
        headers: { 'User-Agent': UA, Accept: '*/*', Referer: playerUrl, Range: 'bytes=0-65535' },
        redirect: 'follow',
        signal: controller.signal,
      });
      clearTimeout(t);
      if (!mr.ok && mr.status !== 206) continue;
      const rawBuf = Buffer.from(await mr.arrayBuffer());
      const mOff = rawBuf.indexOf(Buffer.from('#EXTM3U'));
      if (mOff < 0) continue;
      return {
        url: streamUrl,
        downloadUrl: '',
        rawMasterText: rawBuf.subarray(mOff).toString('utf8'),
        referer: playerUrl,
        isHls: true,
        stripMediaPrefix: true,
        resolution: chosenQuality,
        availableQualities: resolutions.map((r) => String(r.quality)),
        variants: resolutions.map((r) => {
          const h = Number(String(r.quality).match(/\d+/)?.[0]) || 720;
          const bw = h >= 1080 ? 2400000 : h >= 720 ? 1250000 : h >= 480 ? 680000 : 420000;
          return { quality: String(r.quality), height: h, bandwidth: bw, estimatedMbps: Number((bw / 1000000).toFixed(2)), estimatedMbPerMin: Number(((bw * 60) / 8 / 1024 / 1024).toFixed(1)), url: streamUrl };
        }),
        subtitles: [],
        availableModes: ep.isDualAudio ? ['sub', 'dub'] : ['sub'],
        provider: 'pahenime',
      };
    } catch {}
  }
  return null;
}

// ============================================================================
// PROVIDER 6: MMANI (mmani.bluesagenaturals.com / mmani.com -> HLS + sub.vtt)
// ============================================================================
const mmaniSessions = new Map();
const mmaniMatchCache = new Map();
const MMANI_FILE_ID = /\b(\d{14}(?:2160|1440|1080|720|480|360)p\d{6,})\b/;

function mmaniExtractTokens(html) {
  const text = String(html || '');
  const found = [];
  const add = (v) => { if (v && !found.includes(v)) found.push(v); };
  for (const m of text.matchAll(/(?:kf[-_ ]?req|kfreq|req[-_]?(?:id|token)|csrf|nonce|token|x-kf)\W{1,24}([0-9a-f]{24})\b/gi)) add(m[1]);
  const cfg = text.match(/AppConfig\s*=\s*\{[\s\S]{0,4000}?\}\s*;?/)?.[0] ?? '';
  for (const m of cfg.matchAll(/\b([0-9a-f]{24})\b/gi)) add(m[1]);
  for (const m of text.matchAll(/["'=]\s*([0-9a-f]{24})\s*["'<]/gi)) add(m[1]);
  return found.slice(0, 5);
}

async function mmaniAjax(origin, pathAndQuery, pageUrl) {
  let st = mmaniSessions.get(origin);
  if (!st || Date.now() - st.ts > 900000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);
    let body = '';
    let cookie = '';
    try {
      const r = await fetch(pageUrl, {
        headers: { 'User-Agent': UA, Accept: 'text/html,*/*', 'Accept-Language': 'en-US,en;q=0.9', Referer: `${origin}/` },
        redirect: 'follow',
        signal: controller.signal,
      });
      const jar = new Map();
      captureCookies(jar, r);
      cookie = cookieHeader(jar);
      body = await r.text();
    } catch {} finally { clearTimeout(timer); }
    st = { tokens: mmaniExtractTokens(body), cookie, workingToken: null, ts: Date.now() };
    mmaniSessions.set(origin, st);
  }
  const target = new URL(pathAndQuery, `${origin}/`).href;
  const tryTokens = st.workingToken ? [st.workingToken, null] : [...st.tokens, null];
  for (const tok of tryTokens) {
    try {
      const txt = await fetchText(target, {
        Accept: '*/*',
        Referer: pageUrl,
        'X-Requested-With': 'XMLHttpRequest',
        ...(tok ? { 'X-KF-Req': tok } : {}),
        ...(st.cookie ? { Cookie: st.cookie } : {}),
      }, 8000);
      st.workingToken = tok;
      return txt;
    } catch (e) {
      if (e.status !== 403) throw e;
    }
  }
  throw new Error('MMani HTTP 403');
}

async function mmaniAjaxAny(pathAndQuery, pagePath = '/') {
  for (const origin of [MMANI_BASE, MMANI_ALT_BASE]) {
    try { return { origin, body: await mmaniAjax(origin, pathAndQuery, new URL(pagePath, `${origin}/`).href) }; } catch {}
  }
  return null;
}

function parseMmaniSearch(text) {
  const results = [];
  const seen = new Set();
  const push = (id, title, img) => {
    if (!id || !title || seen.has(id)) return;
    seen.add(id);
    const alM = String(img || '').match(/anilistcdn\/media\/anime\/cover\/[^/]+\/bx?(\d+)-/i);
    results.push({ id: String(id), title: stripTags(title), anilistId: alM ? Number(alM[1]) : null });
  };
  const body = String(text || '').trim();
  if (/^[[{]/.test(body)) {
    try {
      const visit = (node) => {
        if (Array.isArray(node)) return node.forEach(visit);
        if (typeof node === 'string' && node.includes('/up/')) {
          for (const item of parseMmaniSearch(node)) push(item.id, item.title, '');
          return;
        }
        if (!node || typeof node !== 'object') return;
        const title = node.postname || node.title || node.name;
        const id = String(node.url || node.link || '').match(/\/up\/(\d+)/)?.[1] || (/^\d+$/.test(String(node.postid || node.id || '')) ? String(node.postid || node.id) : '');
        if (title && id) {
          push(id, typeof title === 'string' ? title : (title.english || title.romaji || ''), node.ani_cover_large || node.image || node.cover || '');
          return;
        }
        Object.values(node).forEach(visit);
      };
      visit(JSON.parse(body));
      if (results.length) return results;
    } catch {}
  }
  for (const m of body.matchAll(new RegExp(`<a\\b${HTML_ATTRS_RX}>([\\s\\S]*?)</a>`, 'gi'))) {
    const id = htmlAttr(m[1], 'href').match(/\/up\/(\d+)\/?(?:[?#].*)?$/)?.[1];
    if (!id) continue;
    const nameM = m[2].match(/class=["'][^"']*\bext-json-name\b[^"']*["'][^>]*>([\s\S]*?)<\//i)?.[1];
    const imgTag = m[2].match(new RegExp(`<img\\b${HTML_ATTRS_RX}>`, 'i'))?.[1] || '';
    push(id, nameM || htmlAttr(m[1], 'title') || stripTags(m[2]), htmlAttr(imgTag, 'src'));
  }
  return results;
}

function mmaniEntryFromSrc(src, pageUrl) {
  try {
    const u = new URL(src, pageUrl);
    const fileId = u.searchParams.get('url') || '';
    if (!MMANI_FILE_ID.test(fileId)) return null;
    const folder = u.searchParams.get('id') || 'mmani2';
    const qm = fileId.match(/^\d{14}(\d{3,4})p/);
    return {
      fileId,
      height: qm ? Number(qm[1]) : 720,
      referer: `${u.origin}/`,
      url: `${u.origin}/hls/${folder}/${Buffer.from(fileId, 'utf8').toString('base64')}/index.m3u8`,
    };
  } catch { return null; }
}

async function resolveViaMMani(ctx) {
  if (ctx.mode !== 'sub') return null;
  let match = mmaniMatchCache.get(ctx.showId);
  if (!match || Date.now() - match.ts >= 3600000) {
    const queries = buildSearchQueries(ctx.titles[0], ctx.titles[1]).slice(0, 3);
    const all = new Map();
    for (const q of queries) {
      const enc = encodeURIComponent(q).replace(/%20/g, '+');
      const res = await mmaniAjaxAny(`/ajax.php?search&keyword=${enc}&page=1&limit=20`, `/search/?wd=${enc}`);
      if (!res) continue;
      for (const r of parseMmaniSearch(res.body)) if (!all.has(r.id)) all.set(r.id, r);
      if (ctx.anilistId && [...all.values()].some((r) => r.anilistId === ctx.anilistId)) break;
    }
    if (!all.size) return null;
    const exact = ctx.anilistId ? [...all.values()].find((r) => r.anilistId === ctx.anilistId) : null;
    let best = exact;
    if (!best) {
      const sorted = [...all.values()].sort((a, b) => bestTitleScore(ctx.titles, b.title) - bestTitleScore(ctx.titles, a.title));
      if (bestTitleScore(ctx.titles, sorted[0].title) >= 340) best = sorted[0];
    }
    if (!best) return null;
    match = { id: best.id, anilistId: best.anilistId || ctx.anilistId, ts: Date.now() };
    mmaniMatchCache.set(ctx.showId, match);
  }

  const epid = match.anilistId || ctx.anilistId;
  if (!epid) return null;
  const slugPad = String(parseInt(ctx.epNo, 10) || 1).padStart(2, '0');
  const pagePath = `/up/${match.id}/watch/?server=10&slug=${slugPad}`;
  const epRes = await mmaniAjaxAny(`/ajax.php?episodes&epid=${encodeURIComponent(epid)}`, pagePath);
  if (!epRes) return null;

  let epJson;
  try { epJson = JSON.parse(epRes.body); } catch { return null; }
  const serverList = Array.isArray(epJson) ? epJson : (Array.isArray(epJson?.data) ? epJson.data : []);
  const epNum = Number(ctx.epNo);
  const chosenLinks = [];
  for (const srv of serverList) {
    if (!Array.isArray(srv?.server_data)) continue;
    const found = srv.server_data.find((e) => String(e.slug) === slugPad || Number(e.slug) === epNum || Number(e.name) === epNum);
    if (found?.link) chosenLinks.push({ id: String(srv.id), link: String(found.link) });
  }
  chosenLinks.sort((a, b) => Number(b.id === '10') - Number(a.id === '10'));
  if (!chosenLinks.length) return null;

  const watchUrl = new URL(pagePath, `${epRes.origin}/`).href;
  const entries = [];
  for (const item of chosenLinks.slice(0, 2)) {
    const lkRes = await mmaniAjaxAny(`/ajax.php?eplink&data=${encodeURIComponent(item.link)}`, pagePath);
    if (!lkRes) continue;
    let srcJson;
    try { srcJson = JSON.parse(lkRes.body); } catch { continue; }
    const srcs = Array.isArray(srcJson) ? srcJson : (Array.isArray(srcJson?.data) ? srcJson.data : []);
    for (const s of srcs) {
      if (!s?.link) continue;
      const e = mmaniEntryFromSrc(s.link, watchUrl);
      if (e) entries.push(e);
      else if (/\.m3u8(?:[?#]|$)/i.test(s.link)) {
        const u = absoluteHttpUrl(s.link, watchUrl);
        if (u) entries.push({ fileId: null, height: 720, referer: `${new URL(u).origin}/`, url: u });
      }
    }
    if (entries.length) break;
  }
  if (!entries.length) return null;

  const chosen = pickQualityItem(entries, ctx.quality, (e) => e.height, ctx.lowData) || entries[0];
  const playlistText = stripM3u8Prefix(await fetchText(chosen.url, { Referer: chosen.referer, Origin: new URL(chosen.referer).origin }, 7500));
  if (!playlistText.startsWith('#EXTM3U')) return null;

  const subtitles = [];
  if (chosen.fileId) {
    const firstSeg = playlistText.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
    if (firstSeg) {
      try {
        const segUrl = new URL(firstSeg, chosen.url);
        if (segUrl.pathname.includes(`/${chosen.fileId}/`)) {
          const subUrl = new URL('sub.vtt', segUrl.href.slice(0, segUrl.href.lastIndexOf('/') + 1)).href;
          const subTxt = await fetchText(subUrl, { Referer: chosen.referer }, 4500).catch(() => '');
          if (subTxt.replace(/^\uFEFF/, '').trimStart().startsWith('WEBVTT')) {
            subtitles.push({ lang: 'en', label: 'English', isDefault: true, url: subUrl });
          }
        }
      } catch {}
    }
  }

  return {
    url: chosen.url,
    downloadUrl: '',
    rawMasterText: playlistText,
    referer: chosen.referer,
    isHls: true,
    resolution: `${chosen.height}p`,
    availableQualities: [...new Set(entries.map((e) => `${e.height}p`))],
    variants: parseMasterVariants(playlistText, chosen.url),
    subtitles,
    availableModes: ['sub'],
    provider: 'mmani',
  };
}

// ============================================================================
// PROVIDER 7: HIANIME / ZOKOANIME (HLS + WebVTT Subtitles)
// ============================================================================
const hianimeSlugCache = new Map();
const hianimeEpCache = new Map();

async function resolveViaHiAnime(ctx) {
  let hit = hianimeSlugCache.get(ctx.showId)?.hit;
  if (!hit || Date.now() - (hianimeSlugCache.get(ctx.showId)?.ts || 0) >= 3600000) {
    const queries = buildSearchQueries(ctx.titles[0], ctx.titles[1]).slice(0, 3);
    let hits = [];
    for (const q of queries) {
      try {
        const html = await fetchText(HIANIME_BASE + '/search?keyword=' + encodeURIComponent(q), { Referer: HIANIME_BASE + '/' }, 7500);
        const mainPart = html.split('id="main-sidebar"')[0] || html;
        const rx = /<h3 class="film-name">\s*<a href="[^"]*\/([^"\/?#]+)"\s*title="([^"]+)"/g;
        let m;
        const found = [];
        while ((m = rx.exec(mainPart)) !== null) {
          const slug = m[1];
          const numId = slug.split('-').pop() || '';
          if (/^\d+$/.test(numId)) found.push({ slug, numId, title: decodeHtmlEntities(m[2]) });
        }
        if (found.length) { hits = found; break; }
      } catch {}
    }
    if (!hits.length) return null;
    hits.sort((a, b) => bestTitleScore(ctx.titles, b.title) - bestTitleScore(ctx.titles, a.title));
    if (bestTitleScore(ctx.titles, hits[0].title) < 300) return null;
    hit = hits[0];
    hianimeSlugCache.set(ctx.showId, { hit, ts: Date.now() });
  }

  let episodes = hianimeEpCache.get(hit.numId)?.list;
  if (!episodes || Date.now() - (hianimeEpCache.get(hit.numId)?.ts || 0) >= 900000) {
    const raw = await fetchText(HIANIME_BASE + '/api/theme/episode/list/' + hit.numId, { Referer: HIANIME_BASE + '/' }, 7500);
    const unescaped = raw.replace(/\\/g, '');
    episodes = [];
    const rx = /data-number="([^"]+)"[^>]*data-id="(\d+)"/g;
    let m;
    while ((m = rx.exec(unescaped)) !== null) episodes.push({ epNo: m[1], epId: m[2] });
    if (episodes.length) hianimeEpCache.set(hit.numId, { list: episodes, ts: Date.now() });
  }
  if (!episodes.length) return null;
  const epFloat = parseFloat(ctx.epNo);
  const matchedEp = episodes.find((e) => e.epNo === ctx.epNo)
    || episodes.find((e) => parseFloat(e.epNo) === epFloat)
    || episodes[Math.max(0, Math.min(episodes.length - 1, Math.round(epFloat) - 1))];
  if (!matchedEp) return null;

  const serversRaw = await fetchText(HIANIME_BASE + '/api/theme/episode/servers?episodeId=' + matchedEp.epId, { Referer: HIANIME_BASE + '/' }, 7000);
  const serversHtml = serversRaw.replace(/\\"/g, '"').replace(/\\\//g, '/');
  const getHashes = (kind) => {
    const out = [];
    const r1 = new RegExp('data-type="' + kind + '"[^>]*data-server-name="ZokoAnime"[^>]*data-hash="([^"]+)"', 'g');
    const r2 = new RegExp('data-server-name="ZokoAnime"[^>]*data-type="' + kind + '"[^>]*data-hash="([^"]+)"', 'g');
    const rAny = new RegExp('data-type="' + kind + '"[^>]*data-hash="([^"]+)"', 'g');
    let m;
    while ((m = r1.exec(serversHtml)) !== null) out.push(m[1]);
    while ((m = r2.exec(serversHtml)) !== null) out.push(m[1]);
    while ((m = rAny.exec(serversHtml)) !== null) out.push(m[1]);
    return [...new Set(out)];
  };
  const subHashes = getHashes('sub');
  const dubHashes = getHashes('dub');
  const hashes = ctx.mode === 'dub' ? (dubHashes.length ? dubHashes : subHashes) : (subHashes.length ? subHashes : dubHashes);
  if (!hashes.length) return null;

  for (const h of hashes) {
    try {
      const embedUrl = Buffer.from(h, 'base64').toString('utf8').trim();
      const safeEmbed = validateExternalMediaUrl(embedUrl);
      if (!safeEmbed) continue;
      const embedHtml = await fetchText(safeEmbed.toString(), { Referer: HIANIME_BASE + '/' }, 7000);
      const blobMatch = embedHtml.match(/window\.__P="([^"]+)"/);
      if (!blobMatch) continue;
      const decoded = decodeZokoBlob(blobMatch[1]);
      const masterUrl = typeof decoded?.src === 'string' ? decoded.src.trim() : '';
      if (!masterUrl || !validateExternalMediaUrl(masterUrl)) continue;
      const referer = safeEmbed.origin + '/';

      const masterText = await fetchText(masterUrl, { Referer: referer }, 7000).catch(() => '');
      if (!masterText.includes('#EXTM3U')) continue;
      const rawMasterText = stripM3u8Prefix(masterText);
      const variants = parseMasterVariants(rawMasterText, masterUrl);

      const rawSubList = Array.isArray(decoded?.subtitles) ? decoded.subtitles
        : Array.isArray(decoded?.tracks) ? decoded.tracks
        : Array.isArray(decoded?.subs) ? decoded.subs : [];
      const rawSubs = rawSubList
        .filter((s) => {
          if (!s) return false;
          const src = typeof s.src === 'string' ? s.src : typeof s.file === 'string' ? s.file : '';
          if (!src || !validateExternalMediaUrl(src)) return false;
          return String(s.kind || '').toLowerCase() !== 'thumbnails' && !String(s.label || '').toLowerCase().includes('thumb');
        })
        .map((s) => ({
          lang: String(s.lang || s.srclang || 'en').slice(0, 12),
          label: String(s.label || s.name || 'English').slice(0, 48),
          isDefault: Boolean(s.default),
          url: (typeof s.src === 'string' ? s.src : s.file).trim(),
        }));
      rawSubs.sort((a, b) => {
        const aEn = (a.lang.toLowerCase().startsWith('en') || a.label.toLowerCase().includes('english')) ? 1 : 0;
        const bEn = (b.lang.toLowerCase().startsWith('en') || b.label.toLowerCase().includes('english')) ? 1 : 0;
        if (aEn !== bEn) return bEn - aEn;
        return (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0);
      });
      const subtitles = rawSubs.map((s, idx) => ({ ...s, isDefault: idx === 0 }));
      const availQuals = [...new Set(variants.map((v) => v.quality))];
      const pickedVar = pickQualityItem(variants, ctx.quality, (v) => v.height, ctx.lowData);
      return {
        url: masterUrl,
        downloadUrl: '',
        rawMasterText,
        referer,
        isHls: true,
        resolution: pickedVar?.quality || availQuals[availQuals.length - 1] || 'Auto',
        availableQualities: availQuals.length ? availQuals : ['360p', '720p', '1080p'],
        variants,
        subtitles,
        availableModes: [subHashes.length ? 'sub' : null, dubHashes.length ? 'dub' : null].filter(Boolean),
        provider: 'hianime',
      };
    } catch {}
  }
  return null;
}

// ============================================================================
// PROVIDER 8: ANIHQ (anihq.cc -> WP nonce search + direct embed extractor)
// ============================================================================
let anihqNonce = { value: '', ts: 0 };
const anihqMatchCache = new Map();

async function getAniHqNonce() {
  if (anihqNonce.value && Date.now() - anihqNonce.ts < 300000) return anihqNonce.value;
  const html = await fetchText(`${ANIHQ_BASE}/`, {}, 8000);
  const m = html.match(/search_actions\\?["']\s*:\s*\\?["']([a-z0-9_-]+)\\?["']/i);
  if (!m) throw new Error('AniHQ nonce missing');
  anihqNonce = { value: m[1], ts: Date.now() };
  return m[1];
}

async function extractDirectFromEmbed(embedUrl, referer) {
  const html = await fetchText(embedUrl, { Referer: referer }, 7500);
  const origin = `${new URL(embedUrl).origin}/`;
  const urls = [];
  for (const m of html.matchAll(/["'](https?:\/\/[^"'\s\\]+?\.(?:m3u8|mp4)(?:\?[^"'\s\\]*)?)["']/gi)) {
    const clean = m[1].replace(/\\\//g, '/');
    if (validateExternalMediaUrl(clean)) urls.push(clean);
  }
  for (const m of html.matchAll(/["'](?:hls|mp4|file|source)["']\s*:\s*["']([A-Za-z0-9+/=]{24,})["']/gi)) {
    try {
      const dec = Buffer.from(m[1], 'base64').toString('utf8').trim();
      if (/^https?:\/\//i.test(dec) && validateExternalMediaUrl(dec)) urls.push(dec);
    } catch {}
  }
  for (const u of [...new Set(urls)]) {
    const isHls = /\.m3u8(\?|$)/i.test(u);
    if (isHls) {
      const txt = await fetchText(u, { Referer: origin }, 6000).catch(() => '');
      if (txt.includes('#EXTM3U')) return { url: u, isHls: true, rawMasterText: stripM3u8Prefix(txt), referer: origin };
    } else {
      const probe = await probeDirectMp4(u, { referer: origin, minBytes: 2 * 1024 * 1024, timeoutMs: 5000 });
      if (probe.ok) return { url: u, isHls: false, rawMasterText: '', referer: origin };
    }
  }
  return null;
}

async function resolveViaAniHq(ctx) {
  const cacheKey = `${ctx.showId}:${ctx.mode}`;
  let variant = anihqMatchCache.get(cacheKey);
  if (!variant || Date.now() - variant.ts >= 3600000) {
    const nonce = await getAniHqNonce();
    const queries = buildSearchQueries(ctx.titles[0], ctx.titles[1]).slice(0, 3);
    const cands = new Map();
    for (const q of queries) {
      try {
        const ep = new URL('/wp-admin/admin-ajax.php', ANIHQ_BASE);
        ep.search = new URLSearchParams({ action: 'instant_search', query: q, nonce });
        const data = JSON.parse(await fetchText(ep.href, { Accept: 'application/json', Referer: `${ANIHQ_BASE}/`, 'X-Requested-With': 'XMLHttpRequest' }, 7500));
        if (data?.success !== true || typeof data?.data?.html !== 'string') continue;
        for (const m of data.data.html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
          const href = absoluteHttpUrl(htmlAttr(m[1], 'href'), ANIHQ_BASE);
          if (!href || !new URL(href).pathname.startsWith('/anime-show/')) continue;
          const slug = new URL(href).pathname.split('/').filter(Boolean).at(-1) || '';
          const am = slug.match(/-english-(subbed|dubbed)$/i);
          const audio = am ? (am[1].toLowerCase() === 'dubbed' ? 'dub' : 'sub') : null;
          if (audio && audio !== ctx.mode) continue;
          const baseSlug = slug.replace(/-english-(?:subbed|dubbed)$/i, '');
          const title = (htmlAttr(m[1], 'title') || baseSlug.replace(/-/g, ' ')).replace(/\s+english\s+(?:subbed|dubbed)\s*$/i, '').trim();
          if (!cands.has(slug)) cands.set(slug, { url: href, slug, baseSlug, title });
        }
        if (cands.size >= 3) break;
      } catch {}
    }
    if (!cands.size) return null;
    const sorted = [...cands.values()].sort((a, b) => bestTitleScore(ctx.titles, b.title) - bestTitleScore(ctx.titles, a.title));
    if (bestTitleScore(ctx.titles, sorted[0].title) < 340) return null;
    const chosen = sorted[0];

    let animeId = '';
    try {
      const posts = JSON.parse(await fetchText(`${ANIHQ_BASE}/wp-json/wp/v2/anime?slug=${encodeURIComponent(chosen.baseSlug)}`, { Accept: 'application/json', Referer: `${ANIHQ_BASE}/` }, 7500));
      const p = Array.isArray(posts) ? posts.find((x) => x?.slug === chosen.baseSlug) : null;
      if (p?.id) animeId = String(p.id);
    } catch {}
    if (!animeId) {
      const pageHtml = await fetchText(chosen.url, { Referer: `${ANIHQ_BASE}/` }, 7500);
      animeId = pageHtml.match(/\bpostid-(\d+)\b/)?.[1] || pageHtml.match(/\bdata-post-id=["'](\d+)["']/i)?.[1] || '';
    }
    if (!animeId) return null;

    const epUrl = new URL('/wp-admin/admin-ajax.php', ANIHQ_BASE);
    epUrl.search = new URLSearchParams({ action: 'get_episodes', anime_id: animeId, page: '1', order: 'asc' });
    const epRes = JSON.parse(await fetchText(epUrl.href, { Accept: 'application/json', Referer: chosen.url, 'X-Requested-With': 'XMLHttpRequest' }, 7500));
    const rows = Array.isArray(epRes?.data?.episodes) ? epRes.data.episodes : [];
    const episodes = rows.map((r) => ({
      number: Number(r?.meta_number ?? String(r?.number ?? '').match(/\d+(?:\.\d+)?/)?.[0]),
      watchUrl: absoluteHttpUrl(r?.url, chosen.url),
    })).filter((e) => Number.isFinite(e.number) && e.watchUrl);
    if (!episodes.length) return null;
    variant = { url: chosen.url, episodes, ts: Date.now() };
    anihqMatchCache.set(cacheKey, variant);
  }

  const epNum = parseFloat(ctx.epNo);
  const ep = variant.episodes.find((e) => e.number === epNum) || variant.episodes[Math.max(0, Math.min(variant.episodes.length - 1, Math.round(epNum) - 1))];
  if (!ep) return null;

  const watchHtml = await fetchText(ep.watchUrl, { Referer: variant.url }, 8000);
  const embeds = [];
  for (const m of watchHtml.matchAll(/<iframe\b([^>]*)>/gi)) {
    for (const attrName of ['src', 'data-src', 'data-lazy-src', 'data-aniturbo-src']) {
      const u = absoluteHttpUrl(htmlAttr(m[1], attrName), ep.watchUrl);
      if (u && !embeds.includes(u)) embeds.push(u);
    }
  }
  for (const embedUrl of embeds.slice(0, 3)) {
    try {
      const extracted = await extractDirectFromEmbed(embedUrl, ep.watchUrl);
      if (!extracted) continue;
      const variants = extracted.isHls ? parseMasterVariants(extracted.rawMasterText, extracted.url) : [];
      return {
        url: extracted.url,
        downloadUrl: extracted.isHls ? '' : extracted.url,
        rawMasterText: extracted.rawMasterText,
        referer: extracted.referer,
        isHls: extracted.isHls,
        resolution: '720p',
        availableQualities: variants.length ? [...new Set(variants.map((v) => v.quality))] : ['720p'],
        variants,
        subtitles: [],
        availableModes: [ctx.mode],
        provider: 'anihq',
      };
    } catch {}
  }
  return null;
}

// ============================================================================
// PROVIDER 9: ANIMEHEAVEN (Strictly validated >= 8MB MP4, rejects decoy clip!)
// ============================================================================
const heavenCookieJar = new Map();
const heavenSearchCache = new Map();
const heavenMatchCache = new Map();

async function heavenFetch(reqPath, { params, headers = {}, key } = {}) {
  const url = new URL(reqPath, ANIMEHEAVEN_BASE);
  for (const [name, value] of Object.entries(params ?? {})) url.searchParams.set(name, String(value));
  const cookie = cookieHeader(heavenCookieJar, key ? { key } : {});
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        Referer: `${ANIMEHEAVEN_BASE}/`,
        ...(cookie ? { Cookie: cookie } : {}),
        ...headers,
      },
      redirect: 'follow',
      signal: controller.signal,
    });
    captureCookies(heavenCookieJar, response);
    const body = await response.text();
    if (!response.ok) throw new Error(`AnimeHeaven HTTP ${response.status}`);
    return body;
  } finally {
    clearTimeout(timer);
  }
}

function parseHeavenSearch(html) {
  const results = [];
  for (const match of html.matchAll(new RegExp(`<a\\b${HTML_ATTRS_RX}>([\\s\\S]*?)</a>`, 'gi'))) {
    const href = htmlAttr(match[1], 'href');
    if (!/anime\.php\?/i.test(href)) continue;
    const id = href.split('?')[1]?.trim();
    const inner = match[2];
    const fastName = inner.match(/<([a-z][a-z0-9]*)\b[^>]*class=["'][^"']*\bfastname\b[^"']*["'][^>]*>([\s\S]*?)<\/\1>/i)?.[2];
    const imgTag = inner.match(new RegExp(`<img\\b${HTML_ATTRS_RX}>`, 'i'))?.[1] ?? '';
    const title = (fastName ? stripTags(fastName) : '') || htmlAttr(imgTag, 'alt').trim();
    if (!id || !title) continue;
    results.push({ id, title });
  }
  return results;
}

function parseHeavenEpisodes(html) {
  const episodes = [];
  for (const match of html.matchAll(new RegExp(`<a\\b${HTML_ATTRS_RX}>([\\s\\S]*?)</a>`, 'gi'))) {
    const attributes = match[1];
    const inner = match[2];
    const text = stripTags(inner);
    const attrs = [htmlAttr(attributes, 'onmouseover'), htmlAttr(attributes, 'onclick'), htmlAttr(attributes, 'href')].join(' ');
    if (!/(?:gate[ha]\s*\(|gate\.php|episode)/i.test(`${attrs} ${text}`)) continue;
    const key = attrs.match(/gate[ha]\s*\(\s*["']([^"']+)["']/i)?.[1]
      || attrs.match(/gate[ha]\s*\(\s*([^,)\s]+)/i)?.[1]
      || htmlAttr(attributes, 'href').match(/[?&](?:key|id)=([^&#]+)/i)?.[1];
    const watch2 = inner.match(/<[^>]*class=["'][^"']*\bwatch2\b[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i)?.[1];
    const rawNum = (watch2 ? stripTags(watch2) : '')
      || text.match(/episode\s*([0-9]+(?:\.[0-9]+)?)/i)?.[1]
      || text.match(/^([0-9]+(?:\.[0-9]+)?)$/)?.[1]
      || '';
    if (!key || !rawNum) continue;
    const number = Number(rawNum.replace(/^0+(\d)/, '$1'));
    if (!Number.isFinite(number)) continue;
    let decodedKey = key;
    try { decodedKey = decodeURIComponent(key); } catch {}
    episodes.push({ number, key: decodedKey });
  }
  const byNum = new Map();
  for (const ep of episodes) if (!byNum.has(ep.number)) byNum.set(ep.number, ep);
  return [...byNum.values()].sort((a, b) => a.number - b.number);
}

function parseHeavenGateSources(html) {
  if (/watch\s+episode\s+on\s+animeheaven\.me/i.test(stripTags(html))) return null;
  const sources = [];
  for (const video of html.matchAll(/<video\b[\s\S]*?<\/video>/gi)) {
    for (const source of video[0].matchAll(new RegExp(`<source\\b${HTML_ATTRS_RX}>`, 'gi'))) {
      let src = htmlAttr(source[1], 'src').trim();
      if (src.startsWith('//')) src = `https:${src}`;
      if (/^https?:\/\//i.test(src) && validateExternalMediaUrl(src)) sources.push(src);
    }
  }
  const unique = [...new Set(sources)];
  return unique.sort((a, b) => Number(/\.mp4(?:$|\?)/i.test(b)) - Number(/\.mp4(?:$|\?)/i.test(a)));
}

function parseHeavenGateDownloads(html) {
  if (/watch\s+episode\s+on\s+animeheaven\.me/i.test(stripTags(html))) return [];
  const downloads = [];
  for (const match of html.matchAll(new RegExp(`<a\\b${HTML_ATTRS_RX}>([\\s\\S]*?)</a>`, 'gi'))) {
    let href = String(htmlAttr(match[1], 'href') || '').trim();
    if (href.startsWith('//')) href = `https:${href}`;
    if (!/^https?:\/\//i.test(href) || !validateExternalMediaUrl(href)) continue;
    const label = stripTags(match[2]);
    if (!/download/i.test(label) && !/\bdwn\s*\(/i.test(match[2])) continue;
    downloads.push({ url: href, label });
  }
  const seen = new Set();
  return downloads.filter((d) => (seen.has(d.url) ? false : (seen.add(d.url), true)));
}

async function resolveViaAnimeHeaven(ctx) {
  const wantDub = ctx.mode === 'dub';
  const cacheKey = `${ctx.showId}:${ctx.mode}`;
  let match = heavenMatchCache.get(cacheKey);
  if (!match || Date.now() - match.ts >= 3600000) {
    const queries = buildSearchQueries(ctx.titles[0], ctx.titles[1]);
    const allHits = new Map();
    for (const q of queries.slice(0, 3)) {
      const k = q.toLowerCase();
      let res = heavenSearchCache.get(k)?.items;
      if (!res || Date.now() - (heavenSearchCache.get(k)?.ts || 0) >= 120000) {
        try {
          res = parseHeavenSearch(await heavenFetch('/fastsearch.php', { params: { xhr: 1, s: q }, headers: { Accept: 'text/html,*/*' } }));
          heavenSearchCache.set(k, { items: res, ts: Date.now() });
        } catch { res = []; }
      }
      for (const r of res) if (!allHits.has(r.id)) allHits.set(r.id, r);
      if (allHits.size >= 3) break;
    }
    const candidates = [...allHits.values()].filter((c) => {
      const isDub = /(?:^|[-\s(])dub(?:bed)?(?:$|[-\s)])/i.test(c.title);
      return wantDub ? isDub : !isDub;
    });
    if (!candidates.length) return null;
    candidates.sort((a, b) => bestTitleScore(ctx.titles, b.title) - bestTitleScore(ctx.titles, a.title));
    if (bestTitleScore(ctx.titles, candidates[0].title) < 280) return null;
    match = { id: candidates[0].id, title: candidates[0].title, ts: Date.now() };
    heavenMatchCache.set(cacheKey, match);
  }

  const episodes = parseHeavenEpisodes(await heavenFetch(`/anime.php?${match.id}`));
  if (!episodes.length) return null;
  const epFloat = parseFloat(ctx.epNo);
  const ep = episodes.find((e) => e.number === epFloat)
    || episodes[Math.max(0, Math.min(episodes.length - 1, Math.round(epFloat) - 1))];
  if (!ep) return null;

  const gateHtml = await heavenFetch('/gate.php', {
    key: ep.key,
    headers: {
      Referer: `${ANIMEHEAVEN_BASE}/anime.php?${match.id}`,
      Origin: ANIMEHEAVEN_BASE,
      'Cache-Control': 'no-cache',
      'Sec-Fetch-Dest': 'document',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Site': 'same-origin',
    },
  });
  const sources = parseHeavenGateSources(gateHtml);
  if (!sources || !sources.length) return null;
  const downloads = parseHeavenGateDownloads(gateHtml);
  const cookie = cookieHeader(heavenCookieJar, { key: ep.key });
  const gateReferer = `${ANIMEHEAVEN_BASE}/gate.php`;

  // Verify each MP4 candidate is >= 8 MB (rejects "Watch episode on AnimeHeaven.Me" decoy MP4!)
  for (const srcUrl of [...sources, ...downloads.map((d) => d.url)]) {
    if (/\/(?:block|notice|decoy|watch_on)/i.test(srcUrl)) continue;
    const probe = await probeDirectMp4(srcUrl, { referer: gateReferer, cookie, minBytes: MIN_VALID_MP4_BYTES, timeoutMs: 6500 });
    if (probe.ok) {
      const dl = downloads.find((d) => d.url.replace(/[?&]d$/, '') === srcUrl.replace(/[?&]d$/, ''))?.url || srcUrl;
      return {
        url: srcUrl,
        downloadUrl: dl,
        rawMasterText: '',
        referer: gateReferer,
        proxyFlags: 'ah',
        isHls: false,
        resolution: '720p',
        availableQualities: ['720p'],
        variants: [],
        subtitles: [],
        availableModes: [ctx.mode],
        provider: 'animeheaven',
      };
    }
  }
  return null;
}

// ============================================================================
// PROVIDER 10: ANIMEPAHE API (Optional External Adapter via env or custom URL)
// ============================================================================
const paheSearchCache = new Map();
const paheShowMeta = new Map();
const paheEpCache = new Map();
const paheSrcCache = new Map();
const paheM3u8Cache = new Map();
const paheMatchCache = new Map();

function isPaheId(id) { return String(id || '').startsWith('ap_') && String(id || '').length > 3; }
function paheSessionOf(id) { return isPaheId(id) ? String(id).slice(3) : String(id); }
function paheExtractArr(json, keys) {
  if (Array.isArray(json)) return json;
  if (!json || typeof json !== 'object') return [];
  for (const k of keys) if (Array.isArray(json[k])) return json[k];
  return [];
}
async function paheFetchJson(url, timeoutMs = 13000) {
  const safe = validateExternalMediaUrl(url);
  if (!safe) throw new Error('Invalid Animepahe API URL');
  const txt = await fetchText(safe.toString(), { Accept: 'application/json, text/plain, */*' }, timeoutMs);
  try { return JSON.parse(txt); } catch { return txt; }
}
async function searchAnimepaheApi(query, apiBase = ANIMEPAHE_API_URL) {
  if (!apiBase) return [];
  const q = String(query || '').replace(/[●★☆♪]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!q) return [];
  const key = apiBase + '|' + q.toLowerCase();
  const c = paheSearchCache.get(key);
  if (c && Date.now() - c.ts < 600000) return c.items;
  const json = await paheFetchJson(apiBase + '/search?q=' + encodeURIComponent(q), 11000);
  const rows = paheExtractArr(json, ['data', 'results', 'animes', 'anime', 'items']);
  const items = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const session = String(row.session || row.anime_session || row.slug || row.id || '').trim();
    const title = String(row.title || row.name || '').trim();
    if (!session || !title) continue;
    const yr = Number(row.year);
    const sc = Number(row.score);
    const item = {
      session, title,
      poster: String(row.poster || row.image || row.thumbnail || row.cover || '').trim(),
      type: String(row.type || 'TV'),
      episodes: parseInt(String(row.episodes || row.episodeCount || 0), 10) || 0,
      status: String(row.status || ''),
      season: String(row.season || ''),
      year: Number.isFinite(yr) && yr > 1900 ? yr : null,
      score: Number.isFinite(sc) && sc > 0 ? Number(sc.toFixed(2)) : null,
    };
    items.push(item);
    paheShowMeta.set(session, item);
  }
  if (items.length) paheSearchCache.set(key, { items, ts: Date.now() });
  return items;
}
async function getAnimepaheEpisodesApi(animeSession, apiBase = ANIMEPAHE_API_URL) {
  const key = apiBase + '|' + animeSession;
  const c = paheEpCache.get(key);
  if (c && Date.now() - c.ts < 900000) return c.items;
  const parseRows = (j) => paheExtractArr(j, ['data', 'episodes', 'results', 'items']).map((r) => ({
    episode: String(r.episode ?? r.number ?? r.ep ?? '').trim(),
    session: String(r.session || r.episode_session || r.id || '').trim(),
    title: String(r.title || ''),
    snapshot: String(r.snapshot || r.thumbnail || '').trim(),
    audio: /eng|dub/i.test(String(r.audio || 'jpn')) ? 'dub' : 'sub',
  })).filter((e) => e.episode && e.session);
  const first = await paheFetchJson(apiBase + '/episodes?session=' + encodeURIComponent(animeSession), 13000);
  const all = parseRows(first);
  const lastPage = Number(first?.last_page || first?.total_pages || 1);
  const curPage = Number(first?.current_page || first?.page || 1);
  if (Number.isFinite(lastPage) && lastPage > curPage && all.length) {
    const pages = [];
    for (let p = curPage + 1; p <= Math.min(lastPage, 12); p++) pages.push(p);
    const extra = await Promise.all(pages.map((p) => paheFetchJson(apiBase + '/episodes?session=' + encodeURIComponent(animeSession) + '&page=' + p, 11000).then(parseRows).catch(() => [])));
    for (const l of extra) all.push(...l);
  }
  const seen = new Set();
  const deduped = all.filter((e) => { if (seen.has(e.episode)) return false; seen.add(e.episode); return true; });
  deduped.sort((a, b) => (parseFloat(a.episode) || 0) - (parseFloat(b.episode) || 0));
  if (deduped.length) paheEpCache.set(key, { items: deduped, ts: Date.now() });
  return deduped;
}
async function resolveViaAnimepaheApi(ctx) {
  const apiBase = ctx.customApiUrl || ANIMEPAHE_API_URL;
  if (!apiBase) return null;
  let animeSession = isPaheId(ctx.showId) ? paheSessionOf(ctx.showId) : '';
  if (!animeSession) {
    const mKey = apiBase + '|' + ctx.showId;
    const cm = paheMatchCache.get(mKey);
    if (cm && Date.now() - cm.ts < 3600000) animeSession = cm.session;
    else {
      const queries = buildSearchQueries(ctx.titles[0], ctx.titles[1]).slice(0, 3);
      let hits = [];
      for (const q of queries) {
        try { const f = await searchAnimepaheApi(q, apiBase); if (f.length) { hits = f; break; } } catch {}
      }
      if (!hits.length) return null;
      hits.sort((a, b) => bestTitleScore(ctx.titles, b.title) - bestTitleScore(ctx.titles, a.title));
      animeSession = hits[0].session;
      paheMatchCache.set(mKey, { session: animeSession, ts: Date.now() });
    }
  }
  const eps = await getAnimepaheEpisodesApi(animeSession, apiBase);
  if (!eps.length) return null;
  const epF = parseFloat(ctx.epNo);
  const ep = eps.find((e) => e.episode === ctx.epNo) || eps.find((e) => parseFloat(e.episode) === epF) || eps[Math.max(0, Math.min(eps.length - 1, Math.round(epF) - 1))];
  if (!ep) return null;

  const srcKey = apiBase + '|' + animeSession + ':' + ep.session;
  let sources = paheSrcCache.get(srcKey)?.items;
  if (!sources || Date.now() - (paheSrcCache.get(srcKey)?.ts || 0) >= 900000) {
    const sj = await paheFetchJson(apiBase + '/sources?anime_session=' + encodeURIComponent(animeSession) + '&episode_session=' + encodeURIComponent(ep.session), 13000);
    const raw = paheExtractArr(sj, ['sources', 'data', 'links', 'streams', 'results']);
    sources = raw.map((r) => {
      const u = String(r.url || r.kwik || r.kwik_url || r.src || r.link || '').trim();
      const rm = String(r.resolution ?? r.quality ?? r.label ?? '720').match(/(1080|720|480|360)/);
      const res = rm ? parseInt(rm[1], 10) : 720;
      const isDub = r.isDub === true || r.dub === true || /eng|dub/i.test(String(r.audio || r.lang || r.type || r.label || ''));
      return { kwikUrl: u, resolution: res, quality: res + 'p', audio: isDub ? 'dub' : 'sub' };
    }).filter((s) => s.kwikUrl && validateExternalMediaUrl(s.kwikUrl));
    sources.sort((a, b) => a.resolution - b.resolution);
    if (sources.length) paheSrcCache.set(srcKey, { items: sources, ts: Date.now() });
  }
  if (!sources.length) return null;
  const subs = sources.filter((s) => s.audio === 'sub');
  const dubs = sources.filter((s) => s.audio === 'dub');
  const pool = ctx.mode === 'dub' ? (dubs.length ? dubs : subs) : (subs.length ? subs : dubs);
  const byRes = new Map();
  for (const s of pool) if (!byRes.has(s.resolution)) byRes.set(s.resolution, s);
  const uniq = Array.from(byRes.values()).sort((a, b) => a.resolution - b.resolution);
  const chosen = pickQualityItem(uniq, ctx.quality, (s) => s.resolution, ctx.lowData) || uniq[uniq.length - 1];

  let m3u8 = paheM3u8Cache.get(chosen.kwikUrl)?.url || '';
  if (!m3u8 || Date.now() - (paheM3u8Cache.get(chosen.kwikUrl)?.ts || 0) >= 900000) {
    const mj = await paheFetchJson(apiBase + '/m3u8?url=' + encodeURIComponent(chosen.kwikUrl), 14000);
    m3u8 = typeof mj === 'string' ? mj.trim() : String(mj?.m3u8 || mj?.m3u8_url || mj?.url || mj?.stream || mj?.source || mj?.data?.m3u8 || mj?.data?.url || mj?.proxy_url || '').trim();
    if (m3u8.startsWith('/')) m3u8 = apiBase + m3u8;
    if (m3u8 && validateExternalMediaUrl(m3u8)) paheM3u8Cache.set(chosen.kwikUrl, { url: m3u8, ts: Date.now() });
  }
  if (!m3u8 || !validateExternalMediaUrl(m3u8)) return null;
  const proxied = m3u8.startsWith(apiBase + '/proxy') ? m3u8 : (apiBase + '/proxy?url=' + encodeURIComponent(m3u8));
  let streamUrl = m3u8;
  let streamReferer = 'https://kwik.cx/';
  let rawMasterText = '';
  try {
    const t = await fetchText(proxied, { Referer: apiBase + '/' }, 8500);
    if (t.includes('#EXTM3U')) { rawMasterText = t; streamUrl = proxied; streamReferer = apiBase + '/'; }
  } catch {}
  if (!rawMasterText) {
    try {
      const t2 = await fetchText(m3u8, { Referer: 'https://kwik.cx/', Origin: 'https://kwik.cx' }, 8500);
      if (t2.includes('#EXTM3U')) { rawMasterText = t2; streamUrl = m3u8; streamReferer = 'https://kwik.cx/'; }
    } catch {}
  }
  return {
    url: streamUrl,
    downloadUrl: '',
    rawMasterText,
    referer: streamReferer,
    isHls: true,
    resolution: chosen.quality,
    availableQualities: uniq.map((s) => s.quality),
    variants: uniq.map((s) => {
      const bw = s.resolution >= 1080 ? 2600000 : s.resolution >= 720 ? 1350000 : s.resolution >= 480 ? 750000 : 450000;
      return { quality: s.quality, height: s.resolution, bandwidth: bw, estimatedMbps: Number((bw / 1000000).toFixed(2)), estimatedMbPerMin: Number(((bw * 60) / 8 / 1024 / 1024).toFixed(1)), url: s.kwikUrl };
    }),
    subtitles: [],
    availableModes: [subs.length ? 'sub' : null, dubs.length ? 'dub' : null].filter(Boolean),
    provider: 'animepahe',
  };
}

// ============================================================================
// FAST PARALLEL TIERED MULTI-PROVIDER RESOLVER + LIVE HEALTH CHECK
// ============================================================================
function getAvailableProviders(hasCustomApi = false) {
  const list = ['auto', 'allanime', 'kaa', 'animegg', 'animesalt', 'pahenime', 'mmani', 'hianime', 'anihq', 'animeheaven'];
  if (ANIMEPAHE_API_URL || hasCustomApi) list.splice(1, 0, 'animepahe');
  return list;
}

function firstWorking(tasks) {
  if (!tasks.length) return Promise.resolve(null);
  return new Promise((resolve) => {
    let remaining = tasks.length;
    let settled = false;
    for (const { name, run } of tasks) {
      const t0 = Date.now();
      Promise.resolve()
        .then(run)
        .then((res) => {
          if (res && res.url) {
            markProviderOk(name, Date.now() - t0);
            if (!settled) { settled = true; resolve(res); }
          } else {
            markProviderFail(name, 'no match');
            remaining--;
            if (!settled && remaining === 0) resolve(null);
          }
        })
        .catch((err) => {
          markProviderFail(name, err?.message || 'error');
          remaining--;
          if (!settled && remaining === 0) resolve(null);
        });
    }
  });
}

async function resolvePlayableStream(showId, epNo, mode, quality, opts = {}) {
  const prov = cleanProvider(opts.provider);
  const excludeSet = opts.exclude instanceof Set ? opts.exclude : new Set();
  const lowData = Boolean(opts.lowData);
  const customApiUrl = opts.customApiUrl && validateExternalMediaUrl(opts.customApiUrl)
    ? opts.customApiUrl.replace(/\/+$/, '')
    : '';

  const exclKey = [...excludeSet].sort().join(',');
  const cacheKey = `${showId}:${epNo}:${mode}:${quality}:${lowData ? 1 : 0}:${prov}:${exclKey}:${customApiUrl}`;
  const cached = streamCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 600000) return cached.result;

  let title = showId;
  let altTitle = '';
  let anilistId = /^\d+$/.test(String(showId)) ? Number(showId) : null;
  let year = null;

  if (isPaheId(showId)) {
    const meta = paheShowMeta.get(paheSessionOf(showId));
    title = meta?.title || showId;
    year = meta?.year || null;
  } else {
    const details = await getAnimeBaseDetails(showId).catch(() => null);
    if (details) {
      title = details.title || showId;
      altTitle = details.title_romaji || details.title_english || details.native_title || '';
      anilistId = details.anilist_id || anilistId;
      year = details.season?.year || null;
    }
  }

  if (!anilistId) {
    const enCached = anilistMetaCache.get(String(title || '').trim().toLowerCase())?.data;
    if (enCached?.anilist_id) anilistId = enCached.anilist_id;
  }

  const titles = [...new Set([title, altTitle].filter(Boolean))];
  const ctx = { showId, epNo, mode, quality, lowData, titles, anilistId, year, customApiUrl };

  const runners = {
    animepahe: () => resolveViaAnimepaheApi(ctx),
    allanime: () => resolveViaAllAnime(ctx),
    kaa: () => resolveViaKaa(ctx),
    animegg: () => resolveViaAnimeGG(ctx),
    animesalt: () => resolveViaAnimeSalt(ctx),
    pahenime: () => resolveViaPahenime(ctx),
    mmani: () => resolveViaMMani(ctx),
    hianime: () => resolveViaHiAnime(ctx),
    anihq: () => resolveViaAniHq(ctx),
    animeheaven: () => resolveViaAnimeHeaven(ctx),
  };

  let result = null;
  if (prov !== 'auto' && runners[prov]) {
    const t0 = Date.now();
    try {
      result = await runners[prov]();
      if (result && result.url) markProviderOk(prov, Date.now() - t0);
      else markProviderFail(prov, 'no stream');
    } catch (e) {
      markProviderFail(prov, e.message);
      result = null;
    }
  } else {
    // Tier 1: Fast multi-quality HLS & verified MP4 sources (NO AnimeHeaven here!)
    const tier1Names = [
      (ANIMEPAHE_API_URL || customApiUrl) ? 'animepahe' : null,
      'allanime', 'kaa', 'animegg', 'animesalt',
    ].filter((name) => name && !excludeSet.has(name) && !isProviderCoolingDown(name));

    result = await firstWorking(tier1Names.map((name) => ({ name, run: runners[name] })));

    // Tier 2: Pahenime, MMani, HiAnime, AniHQ
    if (!result) {
      if (!ctx.anilistId) {
        const en = await enrichFromAniList(title, altTitle).catch(() => null);
        if (en?.anilist_id) ctx.anilistId = en.anilist_id;
      }
      const tier2Names = ['pahenime', 'mmani', 'hianime', 'anihq']
        .filter((name) => !excludeSet.has(name) && !isProviderCoolingDown(name));
      result = await firstWorking(tier2Names.map((name) => ({ name, run: runners[name] })));
    }

    // Tier 3 (last resort): AnimeHeaven (with strict >= 8MB anti-decoy check!) + any cooled-down providers
    if (!result && !excludeSet.has('animeheaven')) {
      result = await firstWorking([{ name: 'animeheaven', run: runners.animeheaven }]);
    }
  }

  if (result && result.url) {
    streamCache.set(cacheKey, { result, ts: Date.now() });
    while (streamCache.size > 400) streamCache.delete(streamCache.keys().next().value);
    return result;
  }

  if (prov === 'auto' && mode === 'dub') {
    return resolvePlayableStream(showId, epNo, 'sub', quality, { ...opts, provider: 'auto' });
  }
  return null;
}

async function checkAllProvidersLive(customApiUrl = '') {
  const probes = [
    { name: 'allanime', url: ALLANIME_API, method: 'POST', headers: { 'Content-Type': 'application/json', Referer: ALLANIME_REFERER }, body: JSON.stringify({ query: '{ __typename }' }) },
    { name: 'kaa', url: `${KAA_BASE}/api/fsearch`, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page: 1, query: 'naruto' }) },
    { name: 'animegg', url: `${ANIMEGG_BASE}/search/?q=naruto`, method: 'GET', headers: { Referer: `${ANIMEGG_BASE}/` } },
    { name: 'animesalt', url: `${ANIMESALT_BASE}/?s=naruto`, method: 'GET', headers: { Referer: `${ANIMESALT_BASE}/` } },
    { name: 'pahenime', url: `${PAHENIME_BASE}/api/catalog/find`, method: 'POST', headers: { 'Content-Type': 'application/json', Referer: `${PAHENIME_BASE}/` }, body: JSON.stringify({ q: 'naruto', page: 1 }) },
    { name: 'mmani', url: `${MMANI_BASE}/`, method: 'GET', headers: {} },
    { name: 'hianime', url: `${HIANIME_BASE}/search?keyword=naruto`, method: 'GET', headers: { Referer: `${HIANIME_BASE}/` } },
    { name: 'anihq', url: `${ANIHQ_BASE}/`, method: 'GET', headers: {} },
    { name: 'animeheaven', url: `${ANIMEHEAVEN_BASE}/fastsearch.php?xhr=1&s=naruto`, method: 'GET', headers: { Referer: `${ANIMEHEAVEN_BASE}/` } },
  ];
  const paheBase = (customApiUrl && validateExternalMediaUrl(customApiUrl)) ? customApiUrl.replace(/\/+$/, '') : ANIMEPAHE_API_URL;
  if (paheBase) probes.unshift({ name: 'animepahe', url: `${paheBase}/search?q=naruto`, method: 'GET', headers: {} });

  const results = await Promise.all(probes.map(async (p) => {
    const t0 = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    try {
      const r = await fetch(p.url, {
        method: p.method,
        headers: { 'User-Agent': UA, ...p.headers },
        body: p.body,
        redirect: 'follow',
        signal: controller.signal,
      });
      const txt = await r.text();
      const ms = Date.now() - t0;
      const cfBlocked = /just a moment|cf-challenge|attention required/i.test(txt);
      const ok = r.ok && !cfBlocked;
      if (ok) markProviderOk(p.name, ms);
      else markProviderFail(p.name, cfBlocked ? 'Cloudflare block' : `HTTP ${r.status}`);
      return { name: p.name, ok, status: r.status, ms, note: cfBlocked ? 'Cloudflare block' : (ok ? 'Online' : `HTTP ${r.status}`) };
    } catch (e) {
      const ms = Date.now() - t0;
      markProviderFail(p.name, e.name === 'AbortError' ? 'Timeout' : e.message);
      return { name: p.name, ok: false, status: 0, ms, note: e.name === 'AbortError' ? 'Timeout' : e.message };
    } finally {
      clearTimeout(timer);
    }
  }));
  return results;
}

// ============================================================================
// REAL VIDEO DOWNLOADER (Direct MP4 OR Pure-Node Merged HLS .mp4 / .ts)
// ============================================================================
async function streamHlsAsVideoDownload(res, masterUrl, rawMasterText, referer, quality, lowData, stripPrefix, baseFilename) {
  let playlistText = rawMasterText || '';
  let playlistUrl = masterUrl;
  if (!playlistText) {
    const up = await fetch(masterUrl, { headers: { 'User-Agent': UA, Referer: referer }, redirect: 'follow' });
    if (!up.ok) throw new Error('Playlist HTTP ' + up.status);
    playlistText = await up.text();
    playlistUrl = up.url || masterUrl;
  }
  playlistText = stripM3u8Prefix(playlistText);

  if (playlistText.includes('#EXT-X-STREAM-INF:')) {
    const variants = parseMasterVariants(playlistText, playlistUrl);
    const chosen = pickQualityItem(variants, quality, (v) => v.height || v.bandwidth, lowData) || variants[0];
    if (!chosen) throw new Error('No HLS variant found');
    const up = await fetch(chosen.url, { headers: { 'User-Agent': UA, Referer: referer }, redirect: 'follow' });
    if (!up.ok) throw new Error('Variant HTTP ' + up.status);
    playlistText = stripM3u8Prefix(await up.text());
    playlistUrl = up.url || chosen.url;
  }

  const lines = playlistText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  let initUri = '';
  let mediaSeq = 0;
  let currentKey = null;
  const segments = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) {
      mediaSeq = parseInt(line.split(':')[1], 10) || 0;
    } else if (line.startsWith('#EXT-X-MAP:')) {
      const m = line.match(/URI="([^"]+)"/);
      if (m) initUri = new URL(m[1], playlistUrl).toString();
    } else if (line.startsWith('#EXT-X-KEY:')) {
      const methodM = line.match(/METHOD=([^,\s]+)/);
      const method = methodM ? methodM[1].toUpperCase() : 'NONE';
      if (method === 'AES-128') {
        const uriM = line.match(/URI="([^"]+)"/);
        const ivM = line.match(/IV=0x([0-9a-fA-F]+)/);
        currentKey = {
          uri: uriM ? new URL(uriM[1], playlistUrl).toString() : '',
          ivHex: ivM ? ivM[1].padStart(32, '0').slice(-32) : null,
        };
      } else {
        currentKey = null;
      }
    } else if (!line.startsWith('#')) {
      try {
        const segUrl = new URL(line, playlistUrl).toString();
        if (validateExternalMediaUrl(segUrl)) {
          segments.push({ url: segUrl, seq: mediaSeq + segments.length, key: currentKey });
        }
      } catch {}
    }
  }

  if (!segments.length) throw new Error('No media segments found in playlist');

  const isFmp4 = Boolean(initUri || stripPrefix || /\.(m4s|mp4)(\?|$)/i.test(segments[0].url));
  const ext = isFmp4 ? '.mp4' : '.ts';
  const contentType = isFmp4 ? 'video/mp4' : 'video/mp2t';

  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${baseFilename}${ext}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.flushHeaders();

  let aborted = false;
  res.on('close', () => { aborted = true; });

  const keyCache = new Map();
  async function getAesKey(uri) {
    if (keyCache.has(uri)) return keyCache.get(uri);
    const r = await fetch(uri, { headers: { 'User-Agent': UA, Referer: referer }, redirect: 'follow' });
    if (!r.ok) throw new Error('Key HTTP ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    keyCache.set(uri, buf);
    return buf;
  }

  async function fetchSegmentBuffer(url, keyInfo, seq) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const r = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: '*/*', ...(referer ? { Referer: referer } : {}) },
        redirect: 'follow',
        signal: controller.signal,
      });
      if (!r.ok) return null;
      let buf = Buffer.from(await r.arrayBuffer());
      if (keyInfo && keyInfo.uri) {
        const keyBuf = await getAesKey(keyInfo.uri);
        let ivBuf;
        if (keyInfo.ivHex) ivBuf = Buffer.from(keyInfo.ivHex, 'hex');
        else { ivBuf = Buffer.alloc(16, 0); ivBuf.writeUInt32BE(seq >>> 0, 12); }
        const decipher = crypto.createDecipheriv('aes-128-cbc', keyBuf, ivBuf);
        buf = Buffer.concat([decipher.update(buf), decipher.final()]);
      }
      if (stripPrefix) {
        const off = mediaPayloadOffset(buf);
        if (off !== null && off > 0) buf = buf.subarray(off);
      }
      return buf;
    } finally {
      clearTimeout(timer);
    }
  }

  async function writeChunk(chunk) {
    if (aborted || res.writableEnded || !chunk || !chunk.length) return;
    if (!res.write(chunk)) await new Promise((resolve) => res.once('drain', resolve));
  }

  if (initUri && !aborted) {
    const initBuf = await fetchSegmentBuffer(initUri, null, 0);
    if (initBuf) await writeChunk(initBuf);
  }

  const BATCH = 4;
  for (let i = 0; i < segments.length && !aborted; i += BATCH) {
    const slice = segments.slice(i, i + BATCH);
    const bufs = await Promise.all(slice.map((seg) => fetchSegmentBuffer(seg.url, seg.key, seg.seq).catch(() => null)));
    for (const buf of bufs) {
      if (aborted) break;
      if (buf) await writeChunk(buf);
    }
  }
  if (!res.writableEnded) res.end();
}

// ============================================================================
// API ROUTES
// ============================================================================
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    app: 'AeroPahe',
    providers: getAvailableProviders(),
    health: Object.fromEntries(providerHealth),
  });
});

app.get('/api/providers/check', async (req, res) => {
  const customApiUrl = String(req.query.api_url || '').trim();
  try {
    const results = await checkAllProvidersLive(customApiUrl);
    res.json({ results, checked_at: new Date().toISOString() });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/recent', async (req, res) => {
  const page = Math.max(1, Math.min(40, parseInt(String(req.query.page || '1'), 10) || 1));
  const limit = Math.max(6, Math.min(36, parseInt(String(req.query.limit || '18'), 10) || 18));
  const key = 'recent:' + page + ':' + limit;
  const cached = catalogCache.get(key);
  if (cached && Date.now() - cached.ts < 300000) return res.json(cached.data);
  try {
    const r = await getCatalogPage({ sortBy: 'Latest_Update', page, limit });
    const payload = { data: r.items, page: r.page, total: r.total, total_pages: r.total_pages };
    if (r.items.length) catalogCache.set(key, { data: payload, ts: Date.now() });
    res.json(payload);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/top', async (req, res) => {
  const page = Math.max(1, Math.min(40, parseInt(String(req.query.page || '1'), 10) || 1));
  const limit = Math.max(6, Math.min(36, parseInt(String(req.query.limit || '24'), 10) || 24));
  const key = 'top:' + page + ':' + limit;
  const cached = catalogCache.get(key);
  if (cached && Date.now() - cached.ts < 300000) return res.json(cached.data);
  try {
    const r = await getCatalogPage({ sortBy: 'Top', page, limit });
    const payload = { data: r.items, page: r.page, total: r.total, total_pages: r.total_pages };
    if (r.items.length) catalogCache.set(key, { data: payload, ts: Date.now() });
    res.json(payload);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/directory', async (req, res) => {
  const page = Math.max(1, Math.min(40, parseInt(String(req.query.page || '1'), 10) || 1));
  const limit = Math.max(6, Math.min(36, parseInt(String(req.query.limit || '24'), 10) || 24));
  const sortBy = req.query.sort === 'Latest_Update' ? 'Latest_Update' : 'Top';
  const rawGenre = String(req.query.genre || 'All').trim();
  const genre = POPULAR_GENRES.includes(rawGenre) ? rawGenre : 'All';
  const rawLetter = String(req.query.letter || 'ALL').trim().toUpperCase();
  const letter = /^[A-Z]$/.test(rawLetter) || rawLetter === '#' ? rawLetter : 'ALL';
  try {
    let r;
    if (letter !== 'ALL') {
      r = await getCatalogPage({ sortBy, genre, query: letter === '#' ? '0' : letter.toLowerCase(), page, limit: 36 });
      const filtered = r.items.filter((it) => {
        const ch = it.title.trim().charAt(0).toUpperCase();
        return letter === '#' ? !/[A-Z]/.test(ch) : ch === letter;
      });
      if (filtered.length) r.items = filtered;
    } else {
      r = await getCatalogPage({ sortBy, genre, page, limit });
    }
    res.json({ data: r.items, page: r.page, total: r.total, total_pages: r.total_pages, genres: POPULAR_GENRES });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || req.query.query || '').trim();
  const customApiUrl = String(req.query.api_url || '').trim();
  const apiBase = (customApiUrl && validateExternalMediaUrl(customApiUrl)) ? customApiUrl.replace(/\/+$/, '') : ANIMEPAHE_API_URL;
  if (!q) return res.status(400).json({ error: 'Search query required' });
  try {
    if (apiBase) {
      try {
        const hits = await searchAnimepaheApi(q, apiBase);
        if (hits.length) {
          return res.json({
            data: dedupeCatalogItems(hits.map((it) => ({
              id: 'ap_' + it.session,
              title: it.title,
              thumbnail_url: it.poster,
              episodes_sub: it.episodes,
              episodes_dub: 0,
              latest_episode: it.episodes > 0 ? String(it.episodes) : '',
              score: it.score,
              status: it.status,
              type: it.type || 'TV',
              season: it.year ? { quarter: it.season || undefined, year: it.year } : null,
            }))),
            source: 'animepahe',
          });
        }
      } catch {}
    }
    const r = await getCatalogPage({ sortBy: 'Top', query: q, page: 1, limit: 30 });
    res.json({ data: r.items });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/anime/:id', async (req, res) => {
  const { id } = req.params;
  if (!VALID_ID.test(id)) return res.status(400).json({ error: 'Invalid anime ID' });
  const fastMode = req.query.fast === '1' || req.query.fast === 'true';
  const customApiUrl = String(req.query.api_url || '').trim();
  const apiBase = (customApiUrl && validateExternalMediaUrl(customApiUrl)) ? customApiUrl.replace(/\/+$/, '') : ANIMEPAHE_API_URL;
  try {
    if (isPaheId(id) && apiBase) {
      const sess = paheSessionOf(id);
      const meta = paheShowMeta.get(sess);
      const eps = await getAnimepaheEpisodesApi(sess, apiBase).catch(() => []);
      const epList = dedupeEpisodeList(eps.map((e) => e.episode));
      const title = meta?.title || ('Anime (' + sess.slice(0, 8) + ')');
      const en = meta?.title
        ? (fastMode
            ? (enrichFromAniList(title, '').catch(() => null), anilistMetaCache.get(title.toLowerCase())?.data)
            : await Promise.race([enrichFromAniList(title, '').catch(() => null), new Promise((r) => setTimeout(() => r(null), 2200))]))
        : null;
      res.setHeader('Cache-Control', 'public, max-age=120');
      return res.json({
        id, title, title_english: title, native_title: en?.native_title || '',
        anilist_id: en?.anilist_id || null,
        mal_id: en?.mal_id || null,
        thumbnail_url: meta?.poster || eps[0]?.snapshot || en?.thumbnail_url || '',
        banner_url: en?.banner_url || '',
        synopsis: en?.synopsis || '',
        status: meta?.status || 'Unknown', type: meta?.type || 'TV',
        score: meta?.score ?? null,
        season: meta?.year ? { quarter: meta.season || undefined, year: meta.year } : null,
        genres: en?.genres || [], studios: [], duration_min: en?.duration_min || 24,
        episodes_sub: epList.length || meta?.episodes || 0,
        episodes_dub: 0,
        episodes_sub_list: epList,
        episodes_dub_list: epList,
        relations: en?.relations || [],
        recommendations: en?.recommendations || [],
        enrichment_pending: !en && Boolean(meta?.title),
      });
    }
    const d = await getAnimeDetails(id, fastMode);
    if (!d) return res.status(404).json({ error: 'Anime not found' });
    const { _subList, _dubList, ...clean } = d;
    res.setHeader('Cache-Control', 'public, max-age=120');
    res.json(clean);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/anime/:id/related', async (req, res) => {
  const { id } = req.params;
  if (!VALID_ID.test(id)) return res.status(400).json({ error: 'Invalid anime ID' });
  const qTitle = String(req.query.title || '').trim() || (isPaheId(id) ? (paheShowMeta.get(paheSessionOf(id))?.title || '') : '');
  try {
    let enriched = null;
    if (qTitle) enriched = await enrichFromAniList(qTitle, '').catch(() => null);
    else {
      const base = await getAnimeBaseDetails(id).catch(() => null);
      if (base) enriched = await enrichFromAniList(base.title, base.title_romaji || base.title_english).catch(() => null);
    }
    res.setHeader('Cache-Control', 'public, max-age=600');
    res.json(enriched || { relations: [], recommendations: [] });
  } catch { res.json({ relations: [], recommendations: [] }); }
});

app.get('/api/episodes/:id', async (req, res) => {
  const { id } = req.params;
  if (!VALID_ID.test(id)) return res.status(400).json({ error: 'Invalid anime ID' });
  const mode = cleanMode(req.query.mode);
  const customApiUrl = String(req.query.api_url || '').trim();
  const apiBase = (customApiUrl && validateExternalMediaUrl(customApiUrl)) ? customApiUrl.replace(/\/+$/, '') : ANIMEPAHE_API_URL;
  try {
    if (isPaheId(id) && apiBase) {
      const eps = await getAnimepaheEpisodesApi(paheSessionOf(id), apiBase);
      res.setHeader('Cache-Control', 'public, max-age=120');
      return res.json({ mode, episodes: dedupeEpisodeList(eps.map((e) => e.episode)) });
    }
    const d = await getAnimeBaseDetails(id);
    if (!d) return res.status(404).json({ error: 'Anime not found' });
    const raw = mode === 'dub' ? (d._dubList || d.episodes_dub_list || []) : (d._subList || d.episodes_sub_list || []);
    res.setHeader('Cache-Control', 'public, max-age=120');
    res.json({ mode, episodes: dedupeEpisodeList(raw) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get(['/api/episode-info', '/api/episode_info'], (_req, res) => {
  res.json({ title: '', description: '', thumbnails: [] });
});

app.get(['/api/episode-url', '/api/episode_url'], async (req, res) => {
  const showId = String(req.query.show_id || '');
  const epNo = String(req.query.ep_no || '');
  const mode = cleanMode(req.query.mode);
  const quality = cleanQuality(req.query.quality);
  const provider = cleanProvider(req.query.provider);
  const lowData = req.query.low_data === '1' || req.query.low_data === 'true';
  const exclude = parseExcludeList(req.query.exclude);
  const customApiUrl = String(req.query.api_url || '').trim();
  if (!VALID_ID.test(showId) || !VALID_EP.test(epNo)) {
    return res.status(400).json({ error: 'Valid show_id and ep_no required' });
  }
  try {
    const resolved = await resolvePlayableStream(showId, epNo, mode, quality, { provider, exclude, lowData, customApiUrl });
    if (!resolved) {
      return res.status(404).json({
        error: 'No playable stream found for this episode or audio mode.',
        available_providers: getAvailableProviders(Boolean(customApiUrl)),
      });
    }
    const qs = new URLSearchParams({
      show_id: showId, ep_no: epNo, mode, quality,
      provider: resolved.provider,
      ...(lowData ? { low_data: '1' } : {}),
      ...(customApiUrl ? { api_url: customApiUrl } : {}),
    });
    const playUrl = resolved.isHls
      ? '/api/hls/playlist.m3u8?' + qs.toString()
      : buildSignedProxyUrl('/api/media/stream', resolved.url, resolved.referer || '', resolved.proxyFlags || '');

    res.json({
      episode_url: resolved.url,
      play_url: playUrl,
      download_url: '/api/download?' + qs.toString(),
      mode,
      available_modes: resolved.availableModes || [mode],
      resolution: resolved.resolution || '720p',
      is_hls: Boolean(resolved.isHls),
      available_qualities: resolved.availableQualities || ['720p'],
      available_providers: getAvailableProviders(Boolean(customApiUrl)),
      variants: (resolved.variants || []).map((v) => ({
        quality: v.quality,
        height: v.height,
        bandwidth: v.bandwidth,
        estimated_mbps: v.estimatedMbps,
        estimated_mb_per_min: v.estimatedMbPerMin,
        proxy_url: resolved.isHls
          ? '/api/hls/playlist.m3u8?' + new URLSearchParams({ show_id: showId, ep_no: epNo, mode, quality: String(v.height || v.quality), provider: resolved.provider }).toString()
          : playUrl,
      })),
      subtitles: (resolved.subtitles || []).map((s) => ({
        lang: s.lang,
        label: s.label,
        is_default: s.isDefault,
        proxy_url: buildSignedProxyUrl('/api/hls/subs.vtt', s.url, resolved.referer || ''),
      })),
      source: resolved.provider,
    });
  } catch (e) { res.status(502).json({ error: e.message }); }
});

// Range-aware Direct MP4 streaming proxy (forwards AnimeHeaven cookie when flags === 'ah')
app.get('/api/media/stream', async (req, res) => {
  const target = String(req.query.u || '');
  const referer = String(req.query.r || '');
  const sig = String(req.query.sig || '');
  const flags = String(req.query.f || '');
  if (!verifyProxyParams(target, referer, sig, flags)) return res.status(403).json({ error: 'Invalid signature' });
  const safeUrl = validateExternalMediaUrl(target);
  if (!safeUrl) return res.status(400).json({ error: 'Invalid URL' });

  const controller = new AbortController();
  res.on('close', () => { if (!res.writableEnded) controller.abort(); });
  try {
    const headers = {
      'User-Agent': UA,
      Accept: '*/*',
      'Sec-Fetch-Dest': 'video',
      'Sec-Fetch-Mode': 'no-cors',
    };
    if (referer) headers.Referer = referer;
    if (flags === 'ah') {
      const ck = cookieHeader(heavenCookieJar);
      if (ck) headers.Cookie = ck;
    }
    if (req.headers.range) headers.Range = req.headers.range;
    const up = await fetch(safeUrl.toString(), { headers, redirect: 'follow', signal: controller.signal });
    if (!up.ok && up.status !== 206) return res.status(502).json({ error: 'Media HTTP ' + up.status });

    res.status(up.status);
    res.setHeader('Content-Type', up.headers.get('content-type') || 'video/mp4');
    res.setHeader('Accept-Ranges', up.headers.get('accept-ranges') || 'bytes');
    const len = up.headers.get('content-length');
    if (len) res.setHeader('Content-Length', len);
    const rng = up.headers.get('content-range');
    if (rng) res.setHeader('Content-Range', rng);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.flushHeaders();

    if (up.body) {
      const stream = Readable.fromWeb(up.body);
      stream.on('error', () => { if (!res.writableEnded) res.end(); });
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    } else {
      res.end();
    }
  } catch (e) {
    if (controller.signal.aborted && res.destroyed) return;
    if (!res.headersSent) res.status(502).json({ error: e.message });
    else res.end();
  }
});

app.get('/api/hls/playlist.m3u8', async (req, res) => {
  const showId = String(req.query.show_id || '');
  const epNo = String(req.query.ep_no || '');
  const mode = cleanMode(req.query.mode);
  const quality = cleanQuality(req.query.quality);
  const provider = cleanProvider(req.query.provider);
  const lowData = req.query.low_data === '1' || req.query.low_data === 'true';
  const customApiUrl = String(req.query.api_url || '').trim();
  if (!VALID_ID.test(showId) || !VALID_EP.test(epNo)) return res.status(400).json({ error: 'Invalid params' });
  try {
    const resolved = await resolvePlayableStream(showId, epNo, mode, quality, { provider, lowData, customApiUrl });
    if (!resolved) return res.status(404).json({ error: 'Stream unavailable' });
    const safeUrl = validateExternalMediaUrl(resolved.url);
    if (!safeUrl) return res.status(400).json({ error: 'Invalid upstream URL' });
    let rawText = resolved.rawMasterText || '';
    let baseUrl = safeUrl.toString();
    if (!rawText) {
      const c = manifestCache.get(baseUrl);
      if (c && Date.now() - c.ts < 300000) { rawText = c.text; baseUrl = c.finalUrl; }
      else {
        const up = await fetch(baseUrl, { headers: { 'User-Agent': UA, Referer: resolved.referer }, redirect: 'follow' });
        if (!up.ok) return res.status(502).json({ error: 'Upstream HTTP ' + up.status });
        rawText = stripM3u8Prefix(await up.text());
        baseUrl = up.url || baseUrl;
        if (rawText.includes('#EXTM3U')) manifestCache.set(safeUrl.toString(), { text: rawText, finalUrl: baseUrl, ts: Date.now() });
      }
    }
    const rewritten = rewriteM3u8Playlist(rawText, baseUrl, resolved.referer, quality, {
      stripPrefix: Boolean(resolved.stripMediaPrefix),
      lowData,
      preferredAudio: resolved.preferredAudio || null,
    });
    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=180');
    res.send(rewritten);
  } catch (e) { res.status(502).json({ error: e.message }); }
});

app.get('/api/hls/manifest.m3u8', async (req, res) => {
  const target = String(req.query.u || '');
  const referer = String(req.query.r || '');
  const sig = String(req.query.sig || '');
  const flags = String(req.query.f || '');
  if (!verifyProxyParams(target, referer, sig, flags)) return res.status(403).json({ error: 'Invalid signature' });
  const safeUrl = validateExternalMediaUrl(target);
  if (!safeUrl) return res.status(400).json({ error: 'Invalid URL' });
  try {
    const targetStr = safeUrl.toString();
    const c = manifestCache.get(targetStr);
    let rawText = '';
    let baseUrl = targetStr;
    if (c && Date.now() - c.ts < 300000) { rawText = c.text; baseUrl = c.finalUrl; }
    else {
      const up = await fetch(targetStr, { headers: { 'User-Agent': UA, ...(referer ? { Referer: referer } : {}) }, redirect: 'follow' });
      if (!up.ok) return res.status(502).json({ error: 'Upstream HTTP ' + up.status });
      rawText = stripM3u8Prefix(await up.text());
      baseUrl = up.url || targetStr;
      if (rawText.includes('#EXTM3U')) manifestCache.set(targetStr, { text: rawText, finalUrl: baseUrl, ts: Date.now() });
    }
    const rewritten = rewriteM3u8Playlist(rawText, baseUrl, referer, null, { stripPrefix: flags === 'strip' });
    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=180');
    res.send(rewritten);
  } catch (e) { res.status(502).json({ error: e.message }); }
});

app.get('/api/hls/seg.ts', async (req, res) => {
  const target = String(req.query.u || '');
  const referer = String(req.query.r || '');
  const sig = String(req.query.sig || '');
  const flags = String(req.query.f || '');
  if (!verifyProxyParams(target, referer, sig, flags)) return res.status(403).json({ error: 'Invalid signature' });
  const safeUrl = validateExternalMediaUrl(target);
  if (!safeUrl) return res.status(400).json({ error: 'Invalid URL' });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 22000);
  res.on('close', () => { if (!res.writableEnded) controller.abort(); });
  try {
    const headers = { 'User-Agent': UA, Accept: '*/*' };
    if (referer) headers.Referer = referer;
    if (req.headers.range && flags !== 'strip') headers.Range = req.headers.range;
    const up = await fetch(safeUrl.toString(), { headers, redirect: 'follow', signal: controller.signal });
    if (!up.ok && up.status !== 206) { clearTimeout(timer); return res.status(502).json({ error: 'Segment HTTP ' + up.status }); }

    if (flags === 'strip') {
      const raw = Buffer.from(await up.arrayBuffer());
      clearTimeout(timer);
      const off = mediaPayloadOffset(raw);
      const payload = off !== null ? raw.subarray(off) : raw;
      res.setHeader('Content-Type', off !== null ? 'video/mp4' : (up.headers.get('content-type') || 'application/octet-stream'));
      res.setHeader('Content-Length', String(payload.length));
      res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
      return res.send(payload);
    }

    res.status(up.status);
    const innerUrl = safeUrl.searchParams.get('url') || '';
    const upCt = up.headers.get('content-type') || '';
    const isKey = /\.key(\?|$)/i.test(safeUrl.pathname) || /\.key(\?|$)/i.test(innerUrl) || /octet-stream/i.test(upCt);
    const isMp4Seg = /\.(m4s|mp4)(\?|$)/i.test(safeUrl.pathname) || /video\/mp4/i.test(upCt);
    res.setHeader('Content-Type', isKey ? 'application/octet-stream' : (isMp4Seg ? 'video/mp4' : 'video/mp2t'));
    const len = up.headers.get('content-length');
    if (len) res.setHeader('Content-Length', len);
    const rng = up.headers.get('content-range');
    if (rng) res.setHeader('Content-Range', rng);
    res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    res.flushHeaders();
    if (up.body) {
      const stream = Readable.fromWeb(up.body);
      stream.on('end', () => clearTimeout(timer));
      stream.on('error', () => { clearTimeout(timer); if (!res.writableEnded) res.end(); });
      res.on('close', () => { clearTimeout(timer); stream.destroy(); });
      stream.pipe(res);
    } else {
      clearTimeout(timer);
      res.end();
    }
  } catch (e) {
    clearTimeout(timer);
    if (controller.signal.aborted && res.destroyed) return;
    if (!res.headersSent) res.status(502).json({ error: e.message });
    else res.end();
  }
});

app.get('/api/hls/subs.vtt', async (req, res) => {
  const target = String(req.query.u || '');
  const referer = String(req.query.r || '');
  const sig = String(req.query.sig || '');
  const flags = String(req.query.f || '');
  if (!verifyProxyParams(target, referer, sig, flags)) return res.status(403).json({ error: 'Invalid signature' });
  const safeUrl = validateExternalMediaUrl(target);
  if (!safeUrl) return res.status(400).json({ error: 'Invalid URL' });
  try {
    const targetStr = safeUrl.toString();
    const c = subCache.get(targetStr);
    let txt = '';
    if (c && Date.now() - c.ts < 900000) txt = c.text;
    else {
      const up = await fetch(targetStr, { headers: { 'User-Agent': UA, ...(referer ? { Referer: referer } : {}) }, redirect: 'follow' });
      if (!up.ok) return res.status(502).json({ error: 'Subtitle HTTP ' + up.status });
      txt = await up.text();
      if (!txt.trimStart().startsWith('WEBVTT')) {
        txt = 'WEBVTT\n\n' + txt.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
      }
      subCache.set(targetStr, { text: txt, ts: Date.now() });
    }
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(txt);
  } catch (e) { res.status(502).json({ error: e.message }); }
});

app.get('/api/play', async (req, res) => {
  const showId = String(req.query.show_id || '');
  const epNo = String(req.query.ep_no || '');
  const mode = cleanMode(req.query.mode);
  const quality = cleanQuality(req.query.quality);
  const provider = cleanProvider(req.query.provider);
  const lowData = req.query.low_data === '1' || req.query.low_data === 'true';
  if (!VALID_ID.test(showId) || !VALID_EP.test(epNo)) return res.status(400).json({ error: 'Invalid params' });
  try {
    const resolved = await resolvePlayableStream(showId, epNo, mode, quality, { provider, lowData });
    if (!resolved) return res.status(404).json({ error: 'Stream unavailable' });
    if (!resolved.isHls) {
      return res.redirect(302, buildSignedProxyUrl('/api/media/stream', resolved.url, resolved.referer || '', resolved.proxyFlags || ''));
    }
    res.redirect(302, '/api/hls/playlist.m3u8?' + new URLSearchParams({ show_id: showId, ep_no: epNo, mode, quality, provider: resolved.provider }).toString());
  } catch (e) { res.status(502).json({ error: e.message }); }
});

// REAL VIDEO DOWNLOADER (Direct MP4 OR Pure-Node Merged HLS .mp4/.ts)
app.get('/api/download', async (req, res) => {
  const showId = String(req.query.show_id || '');
  const epNo = String(req.query.ep_no || '');
  const mode = cleanMode(req.query.mode);
  const quality = cleanQuality(req.query.quality);
  const provider = cleanProvider(req.query.provider);
  const lowData = req.query.low_data === '1' || req.query.low_data === 'true';
  const format = String(req.query.format || 'video').toLowerCase();
  const customTitle = String(req.query.title || '').trim();
  const customApiUrl = String(req.query.api_url || '').trim();
  if (!VALID_ID.test(showId) || !VALID_EP.test(epNo)) return res.status(400).json({ error: 'Invalid params' });

  try {
    const resolved = await resolvePlayableStream(showId, epNo, mode, quality, { provider, lowData, customApiUrl });
    if (!resolved) return res.status(404).json({ error: 'Stream unavailable for download' });

    const baseName = sanitizeFilename((customTitle || showId) + '_Ep' + epNo + '_' + mode + '_' + (resolved.resolution || quality));

    if (format === 'm3u8' && resolved.isHls) {
      const safeUrl = validateExternalMediaUrl(resolved.url);
      if (!safeUrl) return res.status(400).json({ error: 'Invalid upstream URL' });
      const up = await fetch(safeUrl.toString(), { headers: { 'User-Agent': UA, Referer: resolved.referer }, redirect: 'follow' });
      if (!up.ok) return res.status(502).json({ error: 'Upstream HTTP ' + up.status });
      const origin = req.protocol + '://' + req.get('host');
      const rewritten = rewriteM3u8Playlist(await up.text(), up.url || safeUrl.toString(), resolved.referer, quality, {
        stripPrefix: Boolean(resolved.stripMediaPrefix),
        lowData,
        preferredAudio: resolved.preferredAudio || null,
      }).replace(/\/api\/hls\//g, origin + '/api/hls/');
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${baseName}.m3u8"`);
      return res.send(rewritten);
    }

    const directMp4 = resolved.downloadUrl || (!resolved.isHls ? resolved.url : '');
    if (directMp4 && validateExternalMediaUrl(directMp4)) {
      const controller = new AbortController();
      res.on('close', () => { if (!res.writableEnded) controller.abort(); });
      const dlHeaders = { 'User-Agent': UA, Accept: '*/*', ...(resolved.referer ? { Referer: resolved.referer } : {}) };
      if (resolved.proxyFlags === 'ah') {
        const ck = cookieHeader(heavenCookieJar);
        if (ck) dlHeaders.Cookie = ck;
      }
      const up = await fetch(directMp4, { headers: dlHeaders, redirect: 'follow', signal: controller.signal });
      if (up.ok && up.body) {
        res.setHeader('Content-Type', 'video/mp4');
        res.setHeader('Content-Disposition', `attachment; filename="${baseName}.mp4"`);
        const len = up.headers.get('content-length');
        if (len) res.setHeader('Content-Length', len);
        res.setHeader('Cache-Control', 'no-store');
        res.flushHeaders();
        const stream = Readable.fromWeb(up.body);
        stream.on('error', () => { if (!res.writableEnded) res.end(); });
        res.on('close', () => stream.destroy());
        return stream.pipe(res);
      }
    }

    if (resolved.isHls) {
      return await streamHlsAsVideoDownload(
        res,
        resolved.url,
        resolved.rawMasterText,
        resolved.referer,
        quality,
        lowData,
        Boolean(resolved.stripMediaPrefix),
        baseName
      );
    }

    return res.status(502).json({ error: 'Unable to download media from upstream' });
  } catch (e) {
    if (!res.headersSent) res.status(502).json({ error: e.message });
    else if (!res.writableEnded) res.end();
  }
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

app.get(['/lite', '/android'], (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.send(ANDROID_LITE_HTML);
});

app.get('/', (req, res, next) => {
  const ua = String(req.headers['user-agent'] || '');
  if (req.query.full !== '1' && /Android\s+[45]\./i.test(ua)) {
    return res.redirect(302, '/lite');
  }
  return next();
});

app.use(express.static(path.join(__dirname, 'public')));
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log('[aeropahe] listening on :' + PORT + ' | providers: ' + getAvailableProviders().join(', '));
});
