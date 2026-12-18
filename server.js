'use strict';

const express = require('express');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const vm = require('vm');
const zlib = require('zlib');
const { Readable } = require('stream');

const app = express();
const PORT = Number(process.env.PORT) || 10000;
const WORKER_URL = (process.env.WORKER_URL || "").replace(/\/+$/, '');
const ANIMEPAHE_API_URL = (process.env.ANIMEPAHE_API_URL || "").replace(/\/+$/, '');
const FFMPEG_BIN = fs.existsSync('/usr/bin/ffmpeg') ? '/usr/bin/ffmpeg' : (fs.existsSync('/usr/local/bin/ffmpeg') ? '/usr/local/bin/ffmpeg' : '');
const HAS_FFMPEG = Boolean(FFMPEG_BIN);

app.use(cors());
app.use(express.json({ limit: '100kb' }));

// Built-in gzip compression for JSON, HTML, M3U8 & VTT (70-85% smaller transfers)
app.use((req, res, next) => {
  const ae = String(req.headers['accept-encoding'] || '');
  if (!/\bgzip\b/i.test(ae) || req.path === '/api/hls/seg.ts' || req.path === '/api/download') return next();
  const origSend = res.send.bind(res);
  res.send = (body) => {
    if (res.headersSent || res.getHeader('Content-Encoding')) return origSend(body);
    const ct = String(res.getHeader('Content-Type') || '');
    if (typeof body !== 'string' && !/json|text|html|javascript|mpegurl|vtt|xml|svg/i.test(ct)) return origSend(body);
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8');
    if (buf.length < 1024) return origSend(body);
    try {
      const gz = zlib.gzipSync(buf, { level: 5 });
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', String(gz.length));
      return origSend(gz);
    } catch { return origSend(body); }
  };
  next();
});

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const ALLANIME_API = 'https://api.allanime.day/api';
const ALLANIME_REFERER = 'https://youtu-chan.com';
const HIANIME_BASE = 'https://hianime.at';
const XOR_KEY = Buffer.from('otaku-embed-v1');
const PROXY_HMAC_KEY = crypto.randomBytes(32);

const POPULAR_GENRES = [
  'All','Action','Adventure','Comedy','Drama','Fantasy','Horror','Mystery',
  'Psychological','Romance','Sci-Fi','Seinen','Shounen','Slice of Life',
  'Sports','Supernatural','Thriller',
];

const VALID_ID = /^[a-zA-Z0-9_-]{1,80}$/;
const VALID_EP = /^[0-9]{1,5}(\.[0-9]{1,2})?$/;
const VALID_QUALITIES = new Set(['auto','best','worst','1080','720','480','360','1080p','720p','480p','360p']);

const ANDROID_LITE_HTML = "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"UTF-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0, maximum-scale=1.0\">\n<title>aero pahe — Android 5.1 Lite</title>\n<link rel=\"canonical\" href=\"https://aeropahe.onrender.com/\">\n<link rel=\"icon\" type=\"image/png\" href=\"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAMAAABg3Am1AAABFFBMVEVSLn04JF4iG0aWSc8WBUiyXtmIO801L0+QT7NpN5G0dcmyadgUDzMNCBG0i+DMcfk3C3F6NcQoFVEWAUYcAFMiA1gtJF8rBGPJcOyqV9d1TYpwL69YLIlNMGrCauy7Y+VBGHhTUnFKNFfajviGPL3GbPQRAzsJADfUd/pWSE/Zcv8DAScDAhe9YPYnGjcAAAEbFyVhCq+kcLAgGR1MFYyXa8U1Kjb9+/wXExnzzPYiHCazjM4qJTh1YZP06PaJW6R9YnjNsahBND3vrvdiT1xaRGmGdnGGZnzKodxrUXR1WWusjZ1mTG9GN0fnybKWcZJ1WXXfvbWLaIKSbIb92cTmlPmwWPFqVGQsJitDSGg+RWM6QV7JdZJLAAAADnRSTlMBL5H++fr8/Pz5kf3882iUrBwAAARkSURBVEjHfZYLW6pKFIYxbna2hIGkpshWU0Imx9KUTLOLOunWcuMpb///f5w1YGbCcz58hpFZ73yzhnmGYRiqyNGJzMZPFZVTE9pZwpOmaVB41ST8uKMI86UIy6dScprj4ueZLATpemJPamILJbktEjkV+FxONjQ18Tura6qqKaqYL6iqmlB9+RC4eUSkmL4QcqmSrJc5zjRpQFlNKNtgRVEVr8IlOOAowRppgQWLy2jZDwaZKpCUNRVLOVNojeOATphgkM5kLljeSOcqx7b5JQ/YV5n2wimQxj+/BF5Ip/lc2riMKmaIRO+pZ6sXjphoKlcx2FJJzvFG8RiZtm3CZW9vXhHbuXJKjEmVIPjKkEuyYaSqdri8QZlqGUqG9wi+VJFzhoGQbW9/yN7VdwidDybDU6CSTsklI4rRt+zdbQuo3pwzFzw1KNSqhpyLIiT5UfY3gXYEOCTjzHUaHHgJY12u3GCpjqhLDMENCoT3ABrfuGUuLmCaYCwY1/UCbp7TGqp6FFToHxw7U3wg2ThpMTmBrfB1TBtAukFLR4GiVsWeEC7/VhDNQUvetu4YOZXRHfyl9n0Tt3FbBLpa9ftAuNOlDmVVazzcFZneXjjG1uPTsyW1OzbGou8AoxJvRESXVjx695Ji8A/19YE1tKrNqoSbovekhp0CEZGimIn4a+vh4QDQR9Z4+Ees6Uks+s62pFiTKjoXPaDV+glI+iA/td7O9duTLOTgIbFsVm8X3mGNx69fDwE8nRSc57f32e19b9K1YnTGuq/3vdn7BJlaXCgGAFwYFKpPf0fuedd15wXIvXnz68btzacxtXH70AoCuDYYDP99nBEXND+zsUTmrtvrt0V4Ca2H12IAgHchvr2PuoRauIVqbDZ358TBdhb6/yh9hgDNwfBpQAiB+Pl8NiGExmP7vNW6+8woIUBhtHiakUfiAjSnovEYKff3WQWhICANRoM/c+rg0pKQ6XZNmSZdi0GgPlosFnPy6PoWhCxm071mBjmHOY8mk75FvuUPaQcEcxiMJmTa9EMhATJc4v8HmuPFmNSXACw8qrnX5tRDADzokz6RngmBkQ1J80ebEwa0x+Pxoo+nczImw+eDxjAAT2fj/mMTP5PheHnYxjihBFn0SR3Xm1KgiWmHE4/98TgYjSWRwaEAbltj1wo+zecZqR3ugZcWOUy4kx+smOXSkTDdtIJyvmdUqjm4tl6t12tm2fF2Odhny7Cjhno5HXGdF5fd1Xq1WjM0M6mcjDdASc4MIs5m7ambh2K1YY5g4arxhiCwgnDd0A4JJG46Mar1BvpfrY6YCEbl+DX7KculTyHTUMyD/r19PBbr5D2bFXx3JVtrsFfFj5ePyys2E9fsYBLIFof+uDb0w27Ghc/ix93dy8vl52kjGQvLPJ+nmWzy/lGgwVZuju8B+CiBRSIISBJkANfq67DBf/TY6KtnAVnYIcCms9nkN3vnmSPdoBZF9rihlX9awDqQ2pvnzfb48x8tNYc30PEK4wAAAABJRU5ErkJggg==\">\n<link rel=\"shortcut icon\" type=\"image/png\" href=\"/favicon.png\">\n<link href=\"https://fonts.googleapis.com/css2?family=Roboto+Condensed:ital,wght@0,500;0,600;0,700;1,500;1,600&display=swap\" rel=\"stylesheet\">\n<script src=\"https://cdn.jsdelivr.net/npm/hls.js@0.14.17/dist/hls.min.js\"></script>\n<style>\n  * { box-sizing: border-box; margin: 0; padding: 0; }\n  html, body {\n    background: #000000;\n    color: #f4f4f5;\n    font-family: -apple-system, Roboto, \"Helvetica Neue\", Arial, sans-serif;\n    font-size: 14px;\n    line-height: 1.45;\n  }\n  a { color: inherit; text-decoration: none; }\n  button, input, select {\n    font-family: inherit;\n    font-size: 14px;\n    color: #f4f4f5;\n  }\n  .topbar {\n    background: #0a0a0c;\n    border-bottom: 1px solid #1e1e24;\n    padding: 10px 12px;\n  }\n  .topbar-inner {\n    max-width: 1120px;\n    margin: 0 auto;\n    overflow: hidden;\n  }\n  .brand {\n    float: left;\n    font-size: 20px;\n    font-weight: 700;\n    letter-spacing: -0.5px;\n    line-height: 36px;\n    cursor: pointer;\n  }\n  .brand span { color: #d5015b; }\n  .nav-links {\n    float: left;\n    margin-left: 16px;\n    line-height: 36px;\n  }\n  .nav-btn {\n    background: transparent;\n    border: 0;\n    color: #a1a1aa;\n    padding: 6px 10px;\n    cursor: pointer;\n    font-weight: 600;\n  }\n  .nav-btn.active {\n    color: #ffffff;\n    border-bottom: 2px solid #d5015b;\n  }\n  .search-form {\n    float: right;\n    margin-top: 2px;\n  }\n  .search-input {\n    background: #0d0d10;\n    border: 1px solid #26262e;\n    border-radius: 4px;\n    padding: 7px 10px;\n    width: 185px;\n    outline: none;\n  }\n  .search-input:focus { border-color: #d5015b; }\n  .search-submit {\n    background: #d5015b;\n    border: 0;\n    border-radius: 4px;\n    padding: 8px 12px;\n    color: #ffffff;\n    font-weight: 600;\n    cursor: pointer;\n    margin-left: 4px;\n  }\n  .notice-bar {\n    position: relative;\n    background: #d5015b;\n    color: #ffffff;\n    text-align: center;\n    padding: 8px 34px 8px 12px;\n    font-size: 13px;\n    line-height: 1.35;\n  }\n  .notice-close {\n    position: absolute;\n    right: 8px;\n    top: 50%;\n    margin-top: -12px;\n    background: transparent;\n    border: 0;\n    color: #ffffff;\n    font-size: 18px;\n    line-height: 24px;\n    width: 24px;\n    height: 24px;\n    cursor: pointer;\n  }\n  .wrap {\n    max-width: 1120px;\n    margin: 0 auto;\n    padding: 16px 12px 40px;\n  }\n  .section-head {\n    overflow: hidden;\n    margin-bottom: 14px;\n  }\n  .section-title {\n    float: left;\n    font-size: 26px;\n    font-weight: 300;\n    color: #ffffff;\n  }\n  .section-meta {\n    float: right;\n    font-size: 12px;\n    color: #8e8e98;\n    line-height: 32px;\n  }\n  .grid {\n    margin: 0 -6px;\n    font-size: 0;\n  }\n  .card-wide {\n    display: inline-block;\n    vertical-align: top;\n    width: 33.333%;\n    padding: 6px;\n    font-size: 14px;\n  }\n  .card-poster {\n    display: inline-block;\n    vertical-align: top;\n    width: 16.666%;\n    padding: 6px;\n    font-size: 13px;\n  }\n  .card-box {\n    background: #0d0d10;\n    border-radius: 2px;\n    overflow: hidden;\n    cursor: pointer;\n  }\n  .thumb-169 {\n    position: relative;\n    width: 100%;\n    padding-top: 56.25%;\n    background: #141418;\n    overflow: hidden;\n  }\n  .thumb-23 {\n    position: relative;\n    width: 100%;\n    padding-top: 142%;\n    background: #141418;\n    overflow: hidden;\n  }\n  .thumb-169 img, .thumb-23 img {\n    position: absolute;\n    top: 0;\n    left: 0;\n    width: 100%;\n    height: 100%;\n    object-fit: cover;\n  }\n  .scrim {\n    position: absolute;\n    left: 0;\n    right: 0;\n    bottom: 0;\n    padding: 28px 12px 10px;\n    background: linear-gradient(to top, rgba(0,0,0,0.88), rgba(0,0,0,0.28), rgba(0,0,0,0));\n    overflow: hidden;\n  }\n  .card-title-wide {\n    float: left;\n    max-width: 82%;\n    font-weight: 400;\n    color: #ffffff;\n    font-size: 15px;\n    white-space: nowrap;\n    overflow: hidden;\n    text-overflow: ellipsis;\n    text-shadow: 0 1px 3px rgba(0,0,0,0.9);\n  }\n  .card-ep-wide {\n    float: right;\n    font-weight: 400;\n    color: #ffffff;\n    font-size: 20px;\n    line-height: 1.1;\n    text-shadow: 0 1px 3px rgba(0,0,0,0.9);\n  }\n  .card-done {\n    color: #22c55e;\n    font-weight: 700;\n    font-size: 20px;\n  }\n  .card-title {\n    font-weight: 600;\n    color: #ffffff;\n    font-size: 13px;\n    white-space: nowrap;\n    overflow: hidden;\n    text-overflow: ellipsis;\n  }\n  .card-sub {\n    color: #b4b4be;\n    font-size: 11px;\n    margin-top: 2px;\n  }\n  .poster-info {\n    padding: 8px;\n  }\n  .pager {\n    margin-top: 18px;\n    text-align: center;\n  }\n  .btn {\n    display: inline-block;\n    background: #141418;\n    border: 1px solid #272730;\n    color: #f4f4f5;\n    padding: 8px 12px;\n    border-radius: 6px;\n    cursor: pointer;\n    font-weight: 600;\n    margin: 3px;\n  }\n  .btn-primary {\n    background: #d5015b;\n    border-color: #d5015b;\n    color: #ffffff;\n  }\n  .btn:disabled {\n    opacity: 0.4;\n    cursor: default;\n  }\n  .az-bar {\n    margin-bottom: 12px;\n    background: #111114;\n    border: 1px solid #22222a;\n    border-radius: 4px;\n    padding: 8px;\n  }\n  .az-btn {\n    background: transparent;\n    border: 1px solid transparent;\n    color: #a1a1aa;\n    padding: 4px 7px;\n    margin: 2px;\n    cursor: pointer;\n    border-radius: 3px;\n    font-weight: 600;\n    font-size: 12px;\n  }\n  .az-btn.active {\n    background: #d5015b;\n    color: #ffffff;\n  }\n\n  /* AnimePahe Detail Hero + Tabs */\n  .detail-hero {\n    position: relative;\n    background: #000000;\n    padding: 18px 12px 20px;\n    text-align: center;\n    overflow: hidden;\n  }\n  .detail-hero-bg {\n    position: absolute;\n    left: 0;\n    top: 0;\n    width: 100%;\n    height: 100%;\n    object-fit: cover;\n    opacity: 0.45;\n  }\n  .detail-hero-grad {\n    position: absolute;\n    left: 0;\n    top: 0;\n    right: 0;\n    bottom: 0;\n    background: linear-gradient(to bottom, rgba(0,0,0,0.22), rgba(0,0,0,0.55), #000000);\n  }\n  .detail-hero-inner {\n    position: relative;\n    z-index: 2;\n  }\n  .detail-poster {\n    display: block;\n    width: 156px;\n    margin: 6px auto 14px;\n    box-shadow: 0 12px 32px rgba(0,0,0,0.9);\n  }\n  .detail-title {\n    font-size: 22px;\n    font-weight: 600;\n    color: #ffffff;\n    margin-bottom: 4px;\n  }\n  .detail-sub {\n    color: #d4d4d8;\n    font-size: 13px;\n  }\n  .detail-tabs {\n    border-bottom: 1px solid #1f1f26;\n    font-size: 0;\n    margin-bottom: 18px;\n    background: #000000;\n  }\n  .detail-tab {\n    display: inline-block;\n    width: 33.333%;\n    text-align: center;\n    padding: 13px 6px;\n    font-size: 15px;\n    color: #d4d4d8;\n    background: transparent;\n    border: 0;\n    border-bottom: 2px solid transparent;\n    cursor: pointer;\n  }\n  .detail-tab.active {\n    color: #ffffff;\n    border-bottom-color: #d5015b;\n  }\n  .detail-syn {\n    color: #f4f4f5;\n    font-size: 15px;\n    line-height: 1.68;\n    margin-bottom: 14px;\n  }\n  .detail-meta {\n    color: #c4c4cc;\n    font-size: 13px;\n    line-height: 1.7;\n    padding-top: 12px;\n    border-top: 1px solid #1b1b22;\n    margin-bottom: 16px;\n  }\n  .rel-group {\n    margin-bottom: 24px;\n  }\n  .rel-head {\n    border-bottom: 1px solid #26262e;\n    margin-bottom: 14px;\n  }\n  .rel-head-txt {\n    display: inline-block;\n    font-size: 18px;\n    font-weight: 400;\n    text-transform: uppercase;\n    letter-spacing: 0.4px;\n    color: #ffffff;\n    padding-bottom: 6px;\n    border-bottom: 2px solid #d5015b;\n    margin-bottom: -1px;\n  }\n  .rel-row {\n    overflow: hidden;\n    margin-bottom: 14px;\n    cursor: pointer;\n  }\n  .rel-thumb {\n    float: left;\n    width: 68px;\n    height: 68px;\n    border-radius: 5px;\n    object-fit: cover;\n    background: #141418;\n    margin-right: 12px;\n  }\n  .rel-body {\n    overflow: hidden;\n    padding-top: 2px;\n  }\n  .rel-title {\n    font-size: 15px;\n    font-weight: 600;\n    color: #ffffff;\n    white-space: nowrap;\n    overflow: hidden;\n    text-overflow: ellipsis;\n  }\n  .rel-info {\n    font-size: 13px;\n    color: #d4d4d8;\n    margin-top: 3px;\n  }\n  .rel-season {\n    font-size: 13px;\n    color: #b4b4be;\n    margin-top: 2px;\n  }\n\n  .ep-grid {\n    font-size: 0;\n    margin: 10px -4px 0;\n  }\n  .ep-item {\n    display: inline-block;\n    width: 12.5%;\n    padding: 4px;\n    font-size: 13px;\n  }\n  .ep-btn {\n    display: block;\n    width: 100%;\n    text-align: center;\n    background: #111114;\n    border: 1px solid #26262e;\n    color: #f4f4f5;\n    padding: 10px 4px;\n    border-radius: 4px;\n    cursor: pointer;\n    font-weight: 600;\n  }\n  .ep-btn.playing {\n    background: #d5015b;\n    border-color: #d5015b;\n    color: #ffffff;\n  }\n  .player-wrap {\n    background: #000000;\n    border: 1px solid #25252f;\n    border-radius: 4px;\n    overflow: hidden;\n    margin-bottom: 14px;\n  }\n  .vid-stage {\n    position: relative;\n    background: #000000;\n    width: 100%;\n    height: 240px;\n    overflow: hidden;\n    display: -webkit-box;\n    display: -webkit-flex;\n    display: flex;\n    -webkit-box-align: center;\n    -webkit-align-items: center;\n    align-items: center;\n    -webkit-box-pack: center;\n    -webkit-justify-content: center;\n    justify-content: center;\n    -webkit-user-select: none;\n    user-select: none;\n  }\n  .vid-stage:-webkit-full-screen { width: 100%; height: 100%; max-height: 100%; }\n  .vid-stage:fullscreen { width: 100%; height: 100%; max-height: 100%; }\n  .vid-frame {\n    position: relative;\n    background: #000000;\n    overflow: hidden;\n    width: 100%;\n    height: 100%;\n  }\n  .player-bar {\n    background: #0b0b0d;\n    border-top: 1px solid #25252f;\n    padding: 10px 12px;\n  }\n  .vid-frame video {\n    display: block;\n    width: 100%;\n    height: 100%;\n    background: #000000;\n  }\n  .buf-overlay {\n    position: absolute;\n    left: 0;\n    right: 0;\n    top: 0;\n    bottom: 0;\n    z-index: 25;\n    background: rgba(0,0,0,0.45);\n    display: none;\n    text-align: center;\n    pointer-events: none;\n  }\n  .buf-badge {\n    position: absolute;\n    left: 50%;\n    top: 50%;\n    width: 128px;\n    margin-left: -64px;\n    margin-top: -42px;\n    text-align: center;\n  }\n  @-webkit-keyframes aeroLiteSpin {\n    0% { -webkit-transform: rotate(0deg); transform: rotate(0deg); }\n    100% { -webkit-transform: rotate(360deg); transform: rotate(360deg); }\n  }\n  @keyframes aeroLiteSpin {\n    0% { -webkit-transform: rotate(0deg); transform: rotate(0deg); }\n    100% { -webkit-transform: rotate(360deg); transform: rotate(360deg); }\n  }\n  .buf-circle {\n    display: inline-block;\n    width: 54px;\n    height: 54px;\n    border-radius: 27px;\n    border: 2px solid #d5015b;\n    background: rgba(0,0,0,0.82);\n    padding: 13px;\n  }\n  .buf-spinner {\n    width: 24px;\n    height: 24px;\n    border-radius: 12px;\n    border: 3px solid rgba(255,255,255,0.2);\n    border-top-color: #d5015b;\n    -webkit-animation: aeroLiteSpin 0.85s linear infinite;\n    animation: aeroLiteSpin 0.85s linear infinite;\n  }\n  .buf-txt {\n    margin-top: 6px;\n    font-size: 12px;\n    color: #f4f4f5;\n    background: rgba(0,0,0,0.7);\n    padding: 2px 8px;\n    border-radius: 4px;\n    display: inline-block;\n  }\n  .sub-layer {\n    position: absolute;\n    left: 0;\n    right: 0;\n    bottom: 2.4%;\n    z-index: 20;\n    padding: 0 3.5%;\n    text-align: center;\n    pointer-events: none;\n    display: none;\n  }\n  .sub-line-wrap {\n    display: block;\n    position: relative;\n    margin: 0 auto;\n    line-height: 1.15;\n    font-family: \"Roboto Condensed\", \"Trebuchet MS\", \"Arial Narrow\", Roboto, Arial, sans-serif;\n    font-weight: 600;\n    letter-spacing: 0.015em;\n    -webkit-font-smoothing: antialiased;\n  }\n  .sub-stroke {\n    position: absolute;\n    left: 0;\n    right: 0;\n    top: 0;\n    color: #000000;\n    -webkit-text-stroke-color: #000000;\n    -webkit-text-stroke-width: 2.6px;\n    text-shadow: -0.6px -0.6px 0 #000000, 0.6px -0.6px 0 #000000, -0.6px 0.6px 0 #000000, 0.6px 0.6px 0 #000000, 0 1.4px 1.8px rgba(0, 0, 0, 0.88);\n  }\n  .sub-fill { position: relative; z-index: 2; color: #ffffff; }\n  .sub-it { font-style: italic; }\n  video::cue {\n    background: transparent;\n    background-color: transparent;\n    color: #ffffff;\n    font-family: \"Roboto Condensed\", \"Trebuchet MS\", \"Arial Narrow\", Roboto, Arial, sans-serif;\n    font-size: 20px;\n    font-weight: 600;\n    text-shadow: -1.2px -1.2px 0 #000000, 1.2px -1.2px 0 #000000, -1.2px 1.2px 0 #000000, 1.2px 1.2px 0 #000000, 0 -1.2px 0 #000000, 0 1.2px 0 #000000, -1.2px 0 0 #000000, 1.2px 0 0 #000000, 0 1.5px 2px rgba(0, 0, 0, 0.85);\n  }\n  .status-msg { text-align: center; padding: 28px 12px; color: #a1a1aa; }\n  .error-box {\n    background: #2a1219;\n    border: 1px solid #6b1d33;\n    color: #fda4af;\n    padding: 10px 12px;\n    border-radius: 4px;\n    margin: 10px 0;\n  }\n  .footer {\n    border-top: 1px solid #1b1b22;\n    background: #08080a;\n    padding: 24px 12px 28px;\n    font-size: 12px;\n    color: #8e8e98;\n  }\n  .footer-inner { max-width: 1120px; margin: 0 auto; }\n  .footer-copy { line-height: 1.6; margin-bottom: 12px; color: #a1a1aa; }\n  .footer-credit {\n    padding-top: 12px;\n    border-top: 1px solid #1b1b22;\n    font-size: 13px;\n    color: #d4d4d8;\n    letter-spacing: 0.4px;\n  }\n  .footer-anuj {\n    color: #ffffff;\n    font-weight: 700;\n    letter-spacing: 2px;\n    border-bottom: 2px solid #d5015b;\n    padding-bottom: 2px;\n  }\n  @media (max-width: 780px) {\n    .brand { float: none; display: block; }\n    .nav-links { float: none; margin-left: 0; margin-top: 4px; }\n    .search-form { float: none; margin-top: 8px; }\n    .search-input { width: 72%; }\n    .card-wide { width: 50%; }\n    .card-poster { width: 33.333%; }\n    .ep-item { width: 20%; }\n  }\n  @media (max-width: 480px) {\n    .card-wide { width: 100%; }\n    .card-poster { width: 50%; }\n    .ep-item { width: 25%; }\n  }\n</style>\n</head>\n<body>\n<div class=\"topbar\">\n  <div class=\"topbar-inner\">\n    <div class=\"brand\" id=\"brandBtn\">aero <span>pahe</span></div>\n    <div class=\"nav-links\">\n      <button type=\"button\" class=\"nav-btn active\" id=\"navHome\">Home</button>\n      <button type=\"button\" class=\"nav-btn\" id=\"navAnime\">Anime</button>\n      <button type=\"button\" class=\"nav-btn\" id=\"navTop\">Top</button>\n    </div>\n    <form class=\"search-form\" id=\"searchForm\">\n      <input type=\"text\" class=\"search-input\" id=\"searchInput\" placeholder=\"Search\">\n      <button type=\"submit\" class=\"search-submit\">Go</button>\n    </form>\n  </div>\n</div>\n\n<div class=\"notice-bar\" id=\"noticeBar\">\n  <strong>aeropahe.onrender.com</strong> &mdash; Developed by <strong>ANUJ</strong> &middot; Low-Data Android 5.1.1 Lite Mode\n  <button type=\"button\" class=\"notice-close\" id=\"noticeClose\" onclick=\"var n=document.getElementById('noticeBar');if(n)n.style.display='none';\" aria-label=\"Close\">&times;</button>\n</div>\n\n<div class=\"wrap\" id=\"appRoot\">\n  <div class=\"status-msg\">Loading latest anime releases...</div>\n</div>\n\n<div class=\"footer\">\n  <div class=\"footer-inner\">\n    <div class=\"footer-copy\">\n      <strong style=\"color:#ffffff;\">aero pahe</strong> &mdash; Lightweight anime streaming built for low mobile data consumption without sacrificing clarity. Supports 360p, 480p, 720p, and 1080p quality control, Japanese Sub &amp; English Dub voice tracks, synchronized subtitles, and Android 5.1.1+ native playback.\n      &nbsp;&middot;&nbsp;\n      <a href=\"/?full=1\" style=\"color:#d4d4d8;text-decoration:underline;\">Switch to Full Desktop UI</a>\n    </div>\n    <div class=\"footer-credit\">\n      Developed by <span class=\"footer-anuj\">ANUJ</span>\n    </div>\n  </div>\n</div>\n\n<script>\n(function() {\n  var navConnInit = navigator.connection || navigator.mozConnection || navigator.webkitConnection;\n  var initLowData = Boolean(\n    navConnInit && (\n      navConnInit.saveData ||\n      String(navConnInit.type || '').toLowerCase() === 'cellular' ||\n      /2g|3g/i.test(String(navConnInit.effectiveType || ''))\n    )\n  );\n  var state = {\n    view: 'home',\n    page: 1,\n    letter: 'ALL',\n    genre: 'All',\n    query: '',\n    show: null,\n    details: null,\n    detailTab: 'summary',\n    mode: 'sub',\n    episodes: [],\n    currentEp: null,\n    quality: initLowData ? '360' : '480',\n    streamMeta: null,\n    hls: null\n  };\n\n  function destroyLiteHls() {\n    if (state.hls) {\n      try { state.hls.destroy(); } catch (e) {}\n      state.hls = null;\n    }\n  }\n\n  var root = document.getElementById('appRoot');\n  var navHome = document.getElementById('navHome');\n  var navAnime = document.getElementById('navAnime');\n  var navTop = document.getElementById('navTop');\n  var searchForm = document.getElementById('searchForm');\n  var searchInput = document.getElementById('searchInput');\n\n  function esc(str) {\n    return String(str == null ? '' : str)\n      .replace(/&/g, '&amp;')\n      .replace(/</g, '&lt;')\n      .replace(/>/g, '&gt;')\n      .replace(/\"/g, '&quot;');\n  }\n\n  function safeUrl(u) {\n    if (!u) return '';\n    if (u.indexOf('https://') === 0 || u.indexOf('http://') === 0 || u.indexOf('/') === 0) return u;\n    return '';\n  }\n\n  function ajaxJson(url, cb) {\n    var xhr = new XMLHttpRequest();\n    xhr.open('GET', url, true);\n    xhr.onreadystatechange = function() {\n      if (xhr.readyState !== 4) return;\n      var parsed = null;\n      try { parsed = JSON.parse(xhr.responseText); } catch (e) {}\n      if (xhr.status >= 200 && xhr.status < 300 && parsed) {\n        cb(null, parsed);\n      } else {\n        cb((parsed && parsed.error) || ('Request failed (' + xhr.status + ')'), null);\n      }\n    };\n    xhr.onerror = function() { cb('Network error', null); };\n    xhr.send();\n  }\n\n  function setNavActive(name) {\n    navHome.className = 'nav-btn' + (name === 'home' ? ' active' : '');\n    navAnime.className = 'nav-btn' + (name === 'anime' ? ' active' : '');\n    navTop.className = 'nav-btn' + (name === 'top' ? ' active' : '');\n  }\n\n  function loadHome(page) {\n    destroyLiteHls();\n    state.view = 'home';\n    state.page = page || 1;\n    setNavActive('home');\n    root.innerHTML = '<div class=\"status-msg\">Loading latest releases...</div>';\n    ajaxJson('/api/recent?page=' + state.page + '&limit=18', function(err, res) {\n      if (err) {\n        root.innerHTML = '<div class=\"error-box\">' + esc(err) + '</div>';\n        return;\n      }\n      renderWideGrid('Latest Releases', res.data || [], res.page || 1, res.total_pages || 1, loadHome);\n    });\n  }\n\n  function loadTop(page) {\n    destroyLiteHls();\n    state.view = 'top';\n    state.page = page || 1;\n    setNavActive('top');\n    root.innerHTML = '<div class=\"status-msg\">Loading top anime...</div>';\n    ajaxJson('/api/top?page=' + state.page + '&limit=24', function(err, res) {\n      if (err) {\n        root.innerHTML = '<div class=\"error-box\">' + esc(err) + '</div>';\n        return;\n      }\n      renderPosterGrid('Top Rated Anime', res.data || [], res.page || 1, res.total_pages || 1, loadTop, false);\n    });\n  }\n\n  function loadDirectory(page) {\n    destroyLiteHls();\n    state.view = 'anime';\n    state.page = page || 1;\n    setNavActive('anime');\n    root.innerHTML = '<div class=\"status-msg\">Loading anime directory...</div>';\n    var url = '/api/directory?page=' + state.page + '&limit=24&letter=' + encodeURIComponent(state.letter) + '&genre=' + encodeURIComponent(state.genre);\n    ajaxJson(url, function(err, res) {\n      if (err) {\n        root.innerHTML = '<div class=\"error-box\">' + esc(err) + '</div>';\n        return;\n      }\n      renderPosterGrid('Anime Directory', res.data || [], res.page || 1, res.total_pages || 1, loadDirectory, true);\n    });\n  }\n\n  function loadSearch(q) {\n    state.view = 'search';\n    state.query = q;\n    setNavActive('');\n    root.innerHTML = '<div class=\"status-msg\">Searching for \"' + esc(q) + '\"...</div>';\n    ajaxJson('/api/search?q=' + encodeURIComponent(q), function(err, res) {\n      if (err) {\n        root.innerHTML = '<div class=\"error-box\">' + esc(err) + '</div>';\n        return;\n      }\n      renderPosterGrid('Search: ' + q, res.data || [], 1, 1, null, false);\n    });\n  }\n\n  function openRelatedByTitle(title, romaji) {\n    root.innerHTML = '<div class=\"status-msg\">Opening ' + esc(title) + '...</div>';\n    ajaxJson('/api/search?q=' + encodeURIComponent(title), function(err, res) {\n      var list = (!err && res && res.data) ? res.data : [];\n      if (list.length) {\n        openShow(list[0]);\n        return;\n      }\n      if (romaji && romaji !== title) {\n        ajaxJson('/api/search?q=' + encodeURIComponent(romaji), function(err2, res2) {\n          var list2 = (!err2 && res2 && res2.data) ? res2.data : [];\n          if (list2.length) openShow(list2[0]);\n          else loadSearch(title);\n        });\n      } else {\n        loadSearch(title);\n      }\n    });\n  }\n\n  function isCompleted(st) {\n    return /finished|completed/i.test(String(st || ''));\n  }\n\n  function renderWideGrid(heading, items, page, totalPages, onPage) {\n    var html = '<div class=\"section-head\"><div class=\"section-title\">' + esc(heading) + '</div>';\n    html += '<div class=\"section-meta\">Page ' + page + ' / ' + totalPages + '</div></div>';\n    html += '<div class=\"grid\">';\n    for (var i = 0; i < items.length; i++) {\n      var it = items[i];\n      var img = safeUrl(it.banner_url || it.thumbnail_url);\n      var epNum = it.latest_episode ? String(it.latest_episode) : (it.episodes_sub ? String(it.episodes_sub) : '');\n      var done = isCompleted(it.status);\n      html += '<div class=\"card-wide\"><div class=\"card-box\" data-idx=\"' + i + '\">';\n      html += '<div class=\"thumb-169\">';\n      if (img) html += '<img src=\"' + esc(img) + '\" alt=\"' + esc(it.title) + '\" referrerpolicy=\"no-referrer\">';\n      html += '<div class=\"scrim\"><div class=\"card-title-wide\">' + esc(it.title) + '</div>';\n      if (done) html += '<div class=\"card-ep-wide card-done\" title=\"Completed\">&#10004;</div>';\n      else if (epNum) html += '<div class=\"card-ep-wide\">' + esc(epNum) + '</div>';\n      html += '</div></div></div></div>';\n    }\n    html += '</div>';\n    if (totalPages > 1 && onPage) {\n      html += '<div class=\"pager\">';\n      html += '<button type=\"button\" class=\"btn\" id=\"prevPg\"' + (page <= 1 ? ' disabled' : '') + '>&laquo; Prev</button>';\n      html += '<span style=\"margin:0 8px;color:#a1a1aa;\">' + page + ' / ' + totalPages + '</span>';\n      html += '<button type=\"button\" class=\"btn\" id=\"nextPg\"' + (page >= totalPages ? ' disabled' : '') + '>Next &raquo;</button>';\n      html += '</div>';\n    }\n    root.innerHTML = html;\n\n    var cards = root.querySelectorAll('.card-box');\n    for (var c = 0; c < cards.length; c++) {\n      (function(idx) {\n        cards[idx].onclick = function() { openShow(items[idx]); };\n      })(c);\n    }\n    var prevBtn = document.getElementById('prevPg');\n    var nextBtn = document.getElementById('nextPg');\n    if (prevBtn) prevBtn.onclick = function() { onPage(page - 1); window.scrollTo(0, 0); };\n    if (nextBtn) nextBtn.onclick = function() { onPage(page + 1); window.scrollTo(0, 0); };\n  }\n\n  function renderPosterGrid(heading, items, page, totalPages, onPage, showAz) {\n    var html = '<div class=\"section-head\"><div class=\"section-title\">' + esc(heading) + '</div>';\n    html += '<div class=\"section-meta\">' + items.length + ' titles</div></div>';\n\n    if (showAz) {\n      var letters = ['ALL', '#', 'A','B','C','D','E','F','G','H','I','J','K','L','M','N','O','P','Q','R','S','T','U','V','W','X','Y','Z'];\n      html += '<div class=\"az-bar\">';\n      for (var l = 0; l < letters.length; l++) {\n        var lt = letters[l];\n        html += '<button type=\"button\" class=\"az-btn' + (state.letter === lt ? ' active' : '') + '\" data-letter=\"' + lt + '\">' + lt + '</button>';\n      }\n      html += '</div>';\n    }\n\n    if (!items.length) {\n      html += '<div class=\"status-msg\">No anime found.</div>';\n    } else {\n      html += '<div class=\"grid\">';\n      for (var i = 0; i < items.length; i++) {\n        var it = items[i];\n        var img = safeUrl(it.thumbnail_url);\n        html += '<div class=\"card-poster\"><div class=\"card-box\" data-idx=\"' + i + '\">';\n        html += '<div class=\"thumb-23\">';\n        if (img) html += '<img src=\"' + esc(img) + '\" alt=\"' + esc(it.title) + '\" referrerpolicy=\"no-referrer\">';\n        html += '</div><div class=\"poster-info\"><div class=\"card-title\">' + esc(it.title) + '</div>';\n        html += '<div class=\"card-sub\">' + (it.episodes_sub || 0) + ' Sub' + (it.episodes_dub ? ' &middot; ' + it.episodes_dub + ' Dub' : '') + (isCompleted(it.status) ? ' <span style=\"color:#22c55e;font-weight:700;\">&#10004;</span>' : '') + '</div>';\n        html += '</div></div></div>';\n      }\n      html += '</div>';\n    }\n\n    if (totalPages > 1 && onPage) {\n      html += '<div class=\"pager\">';\n      html += '<button type=\"button\" class=\"btn\" id=\"prevPg\"' + (page <= 1 ? ' disabled' : '') + '>&laquo; Prev</button>';\n      html += '<span style=\"margin:0 8px;color:#a1a1aa;\">' + page + ' / ' + totalPages + '</span>';\n      html += '<button type=\"button\" class=\"btn\" id=\"nextPg\"' + (page >= totalPages ? ' disabled' : '') + '>Next &raquo;</button>';\n      html += '</div>';\n    }\n    root.innerHTML = html;\n\n    var cards = root.querySelectorAll('.card-box');\n    for (var c = 0; c < cards.length; c++) {\n      (function(idx) {\n        cards[idx].onclick = function() { openShow(items[idx]); };\n      })(c);\n    }\n    var azBtns = root.querySelectorAll('.az-btn');\n    for (var a = 0; a < azBtns.length; a++) {\n      (function(btn) {\n        btn.onclick = function() {\n          state.letter = btn.getAttribute('data-letter');\n          loadDirectory(1);\n        };\n      })(azBtns[a]);\n    }\n    var prevBtn = document.getElementById('prevPg');\n    var nextBtn = document.getElementById('nextPg');\n    if (prevBtn) prevBtn.onclick = function() { onPage(page - 1); window.scrollTo(0, 0); };\n    if (nextBtn) nextBtn.onclick = function() { onPage(page + 1); window.scrollTo(0, 0); };\n  }\n\n  function openShow(show) {\n    state.show = show;\n    state.details = null;\n    state.detailTab = 'summary';\n    state.episodes = [];\n    state.currentEp = null;\n    state.streamMeta = null;\n    state.relatedLoading = false;\n    state.mode = show.episodes_sub > 0 ? 'sub' : 'dub';\n    setNavActive('');\n    root.innerHTML = '<div class=\"status-msg\">Loading ' + esc(show.title) + '...</div>';\n\n    var targetId = show.id;\n    var titleParam = show.title ? '&title=' + encodeURIComponent(show.title) : '';\n    ajaxJson('/api/anime/' + encodeURIComponent(targetId) + '?fast=1' + titleParam, function(err, det) {\n      if (!state.show || state.show.id !== targetId) return;\n      state.details = det || show;\n      if (state.details.episodes_sub === 0 && state.details.episodes_dub > 0) {\n        state.mode = 'dub';\n      }\n      var emb = state.mode === 'dub' ? state.details.episodes_dub_list : state.details.episodes_sub_list;\n      if (emb && emb.length) {\n        state.episodes = emb;\n        renderDetail(null);\n      } else {\n        loadShowEpisodes();\n      }\n      var hasRel = state.details.relations && state.details.relations.length;\n      var hasRec = state.details.recommendations && state.details.recommendations.length;\n      if (state.details.enrichment_pending || (!hasRel && !hasRec)) {\n        state.relatedLoading = true;\n        var relUrl = '/api/anime/' + encodeURIComponent(targetId) + '/related?title=' + encodeURIComponent(state.details.title || '');\n        ajaxJson(relUrl, function(_rErr, rel) {\n          state.relatedLoading = false;\n          if (!state.show || state.show.id !== targetId || !rel) return;\n          if (rel.relations && rel.relations.length) state.details.relations = rel.relations;\n          if (rel.recommendations && rel.recommendations.length) state.details.recommendations = rel.recommendations;\n          if (!state.details.banner_url && rel.banner_url) state.details.banner_url = rel.banner_url;\n          if (rel.synopsis && (!state.details.synopsis || rel.synopsis.length >= state.details.synopsis.length * 0.7)) {\n            state.details.synopsis = rel.synopsis;\n          }\n          if (!state.currentEp) renderDetail(null);\n        });\n      }\n    });\n  }\n\n  function loadShowEpisodes() {\n    if (state.details) {\n      var emb = state.mode === 'dub' ? state.details.episodes_dub_list : state.details.episodes_sub_list;\n      if ((!emb || !emb.length) && state.mode === 'dub' && state.details.episodes_sub_list && state.details.episodes_sub_list.length) {\n        emb = state.details.episodes_sub_list;\n      }\n      if (emb && emb.length) {\n        state.episodes = emb;\n        renderDetail(null);\n        return;\n      }\n    }\n    var epTitleParam = state.show && state.show.title ? '&title=' + encodeURIComponent(state.show.title) : '';\n    ajaxJson('/api/episodes/' + encodeURIComponent(state.show.id) + '?mode=' + state.mode + epTitleParam, function(err, res) {\n      var list = (res && res.episodes) ? res.episodes : [];\n      if (!list.length && state.mode === 'dub' && state.details && state.details.episodes_sub_list) {\n        list = state.details.episodes_sub_list;\n      }\n      if (!list.length && state.show) {\n        var cnt = state.mode === 'dub' ? (state.show.episodes_dub || 0) : (state.show.episodes_sub || 0);\n        if (cnt > 0 && cnt <= 2000) {\n          list = [];\n          for (var ci = 1; ci <= cnt; ci++) list.push(String(ci));\n          err = null;\n        }\n      }\n      state.episodes = list;\n      renderDetail(err);\n    });\n  }\n\n  function renderRelatedRow(it, idx, kind) {\n    var img = safeUrl(it.thumbnail_url);\n    var epStr = (typeof it.episodes === 'number' && it.episodes > 0)\n      ? (it.episodes + (it.episodes === 1 ? ' Episode' : ' Episodes'))\n      : '? Episode';\n    var h = '<div class=\"rel-row\" data-rel-kind=\"' + kind + '\" data-rel-idx=\"' + idx + '\">';\n    if (img) h += '<img class=\"rel-thumb\" src=\"' + esc(img) + '\" alt=\"' + esc(it.title) + '\" referrerpolicy=\"no-referrer\">';\n    else h += '<div class=\"rel-thumb\"></div>';\n    h += '<div class=\"rel-body\">';\n    h += '<div class=\"rel-title\">' + esc(it.title) + '</div>';\n    h += '<div class=\"rel-info\"><strong style=\"color:#ffffff;\">' + esc(it.type || 'TV') + '</strong> - ' + esc(epStr) + ' (' + esc(it.status || 'Finished Airing') + ')</div>';\n    if (it.season_label) h += '<div class=\"rel-season\">' + esc(it.season_label) + '</div>';\n    h += '</div></div>';\n    return h;\n  }\n\n  function renderDetail(epErr) {\n    var d = state.details || state.show;\n    var poster = safeUrl(d.thumbnail_url);\n    var banner = safeUrl(d.banner_url || d.thumbnail_url);\n    var html = '<div style=\"margin-bottom:8px;\"><button type=\"button\" class=\"btn\" id=\"backBtn\">&laquo; Back</button></div>';\n\n    if (state.currentEp) {\n      html += '<div class=\"player-wrap\" id=\"playerBox\"><div class=\"status-msg\">Loading Episode ' + esc(state.currentEp) + '...</div></div>';\n    }\n\n    html += '<div class=\"detail-hero\">';\n    if (banner) html += '<img class=\"detail-hero-bg\" src=\"' + esc(banner) + '\" alt=\"\" referrerpolicy=\"no-referrer\">';\n    html += '<div class=\"detail-hero-grad\"></div>';\n    html += '<div class=\"detail-hero-inner\">';\n    if (poster) html += '<img class=\"detail-poster\" src=\"' + esc(poster) + '\" alt=\"' + esc(d.title) + '\" referrerpolicy=\"no-referrer\">';\n    html += '<div class=\"detail-title\">' + esc(d.title) + '</div>';\n    html += '<div class=\"detail-sub\">' + esc(d.native_title || d.title) + '</div>';\n    html += '</div></div>';\n\n    html += '<div class=\"detail-tabs\">';\n    html += '<button type=\"button\" class=\"detail-tab' + (state.detailTab === 'summary' ? ' active' : '') + '\" data-dtab=\"summary\">Summary</button>';\n    html += '<button type=\"button\" class=\"detail-tab' + (state.detailTab === 'relations' ? ' active' : '') + '\" data-dtab=\"relations\">Relations</button>';\n    html += '<button type=\"button\" class=\"detail-tab' + (state.detailTab === 'recommendations' ? ' active' : '') + '\" data-dtab=\"recommendations\">Recommendations</button>';\n    html += '</div>';\n\n    var relList = (d.relations && d.relations.length) ? d.relations : [];\n    var recList = (d.recommendations && d.recommendations.length) ? d.recommendations : [];\n\n    if (state.detailTab === 'summary') {\n      if (d.synopsis) {\n        var paras = String(d.synopsis).split(/\\n{2,}/);\n        for (var p = 0; p < paras.length; p++) {\n          var trimmedP = paras[p].replace(/^\\s+|\\s+$/g, '');\n          if (trimmedP) html += '<div class=\"detail-syn\">' + esc(trimmedP) + '</div>';\n        }\n      }\n      html += '<div class=\"detail-meta\">';\n      html += '<div><strong style=\"color:#fff;\">Type:</strong> ' + esc(d.type || 'TV') + '</div>';\n      html += '<div><strong style=\"color:#fff;\">Status:</strong> ' + esc(d.status || 'Anime') + '</div>';\n      html += '<div><strong style=\"color:#fff;\">Episodes:</strong> ' + (d.episodes_sub || 0) + ' Sub' + (d.episodes_dub ? ' / ' + d.episodes_dub + ' Dub' : '') + '</div>';\n      if (d.score) html += '<div><strong style=\"color:#fff;\">Score:</strong> ' + esc(d.score) + '</div>';\n      html += '</div>';\n    } else if (state.detailTab === 'relations') {\n      if (!relList.length) {\n        html += '<div class=\"status-msg\">' + (state.relatedLoading ? 'Loading relations...' : 'No related anime found.') + '</div>';\n      } else {\n        var groups = {};\n        var order = [];\n        for (var r = 0; r < relList.length; r++) {\n          var rt = relList[r].relation_type || 'OTHER';\n          if (!groups[rt]) { groups[rt] = []; order.push(rt); }\n          groups[rt].push({ item: relList[r], idx: r });\n        }\n        for (var g = 0; g < order.length; g++) {\n          var gName = order[g];\n          html += '<div class=\"rel-group\"><div class=\"rel-head\"><span class=\"rel-head-txt\">' + esc(gName) + '</span></div>';\n          for (var gi = 0; gi < groups[gName].length; gi++) {\n            html += renderRelatedRow(groups[gName][gi].item, groups[gName][gi].idx, 'rel');\n          }\n          html += '</div>';\n        }\n      }\n    } else if (state.detailTab === 'recommendations') {\n      html += '<div class=\"rel-group\"><div class=\"rel-head\"><span class=\"rel-head-txt\">ANIME YOU MIGHT LIKE</span></div>';\n      if (!recList.length) {\n        html += '<div class=\"status-msg\">' + (state.relatedLoading ? 'Loading recommendations...' : 'No recommendations available yet.') + '</div>';\n      } else {\n        for (var rc = 0; rc < recList.length; rc++) {\n          html += renderRelatedRow(recList[rc], rc, 'rec');\n        }\n      }\n      html += '</div>';\n    }\n\n    if (epErr) html += '<div class=\"error-box\">' + esc(epErr) + '</div>';\n\n    html += '<div style=\"margin-top:20px;margin-bottom:10px;\">';\n    html += '<button type=\"button\" class=\"btn' + (state.mode === 'sub' ? ' btn-primary' : '') + '\" id=\"modeSub\">SUB' + (d.episodes_sub > 0 ? ' (' + d.episodes_sub + ')' : '') + '</button>';\n    html += '<button type=\"button\" class=\"btn' + (state.mode === 'dub' ? ' btn-primary' : '') + '\" id=\"modeDub\">ENG DUB' + (d.episodes_dub > 0 ? ' (' + d.episodes_dub + ')' : '') + '</button>';\n    html += '</div>';\n\n    html += '<div class=\"rel-head\"><span class=\"rel-head-txt\">EPISODES (' + state.episodes.length + ')</span></div>';\n    html += '<div class=\"ep-grid\">';\n    for (var i = 0; i < state.episodes.length; i++) {\n      var ep = state.episodes[i];\n      var cls = 'ep-btn' + (state.currentEp === ep ? ' playing' : '');\n      html += '<div class=\"ep-item\"><button type=\"button\" class=\"' + cls + '\" data-ep=\"' + esc(ep) + '\">' + esc(ep) + '</button></div>';\n    }\n    html += '</div>';\n\n    root.innerHTML = html;\n\n    document.getElementById('backBtn').onclick = function() { loadHome(state.page); };\n    var dTabs = root.querySelectorAll('[data-dtab]');\n    for (var t = 0; t < dTabs.length; t++) {\n      (function(tb) {\n        tb.onclick = function() {\n          state.detailTab = tb.getAttribute('data-dtab');\n          renderDetail(epErr);\n        };\n      })(dTabs[t]);\n    }\n    var relRows = root.querySelectorAll('.rel-row');\n    for (var rr = 0; rr < relRows.length; rr++) {\n      (function(row) {\n        row.onclick = function() {\n          var knd = row.getAttribute('data-rel-kind');\n          var ridx = parseInt(row.getAttribute('data-rel-idx'), 10);\n          var target = knd === 'rel' ? relList[ridx] : recList[ridx];\n          if (target) openRelatedByTitle(target.title, target.romaji_title);\n        };\n      })(relRows[rr]);\n    }\n    var subBtn = document.getElementById('modeSub');\n    var dubBtn = document.getElementById('modeDub');\n    if (subBtn) subBtn.onclick = function() { state.mode = 'sub'; loadShowEpisodes(); };\n    if (dubBtn) dubBtn.onclick = function() { state.mode = 'dub'; loadShowEpisodes(); };\n\n    var epBtns = root.querySelectorAll('.ep-btn');\n    for (var j = 0; j < epBtns.length; j++) {\n      (function(btn) {\n        btn.onclick = function() {\n          playEpisode(btn.getAttribute('data-ep'));\n        };\n      })(epBtns[j]);\n    }\n\n    if (state.currentEp) {\n      fetchAndMountVideo(state.currentEp);\n    }\n  }\n\n  function playEpisode(epNo) {\n    state.currentEp = epNo;\n    renderDetail(null);\n    window.scrollTo(0, 0);\n  }\n\n  function ajaxText(url, cb) {\n    var xhr = new XMLHttpRequest();\n    xhr.open('GET', url, true);\n    xhr.onreadystatechange = function() {\n      if (xhr.readyState !== 4) return;\n      if (xhr.status >= 200 && xhr.status < 300) cb(null, xhr.responseText || '');\n      else cb('HTTP ' + xhr.status, '');\n    };\n    xhr.onerror = function() { cb('Network error', ''); };\n    xhr.send();\n  }\n\n  function parseVttTime(ts) {\n    var cleaned = String(ts || '').replace(/^\\s+|\\s+$/g, '').replace(',', '.');\n    var parts = cleaned.split(':');\n    var n0 = parseFloat(parts[0]);\n    var n1 = parts.length > 1 ? parseFloat(parts[1]) : 0;\n    var n2 = parts.length > 2 ? parseFloat(parts[2]) : 0;\n    if (parts.length === 3) return (isNaN(n0) ? 0 : n0 * 3600) + (isNaN(n1) ? 0 : n1 * 60) + (isNaN(n2) ? 0 : n2);\n    if (parts.length === 2) return (isNaN(n0) ? 0 : n0 * 60) + (isNaN(n1) ? 0 : n1);\n    return isNaN(n0) ? 0 : n0;\n  }\n\n  function parseVttEs5(raw) {\n    var text = String(raw || '').replace(/^\\uFEFF/, '').replace(/\\r\\n/g, '\\n').replace(/\\r/g, '\\n');\n    var localOffset = 0;\n    var mapM = text.match(/X-TIMESTAMP-MAP=.*LOCAL:([0-9:.]+)/i);\n    if (mapM && mapM[1]) {\n      var parsedLocal = parseVttTime(mapM[1]);\n      if (parsedLocal > 0 && parsedLocal < 3600) localOffset = parsedLocal;\n    }\n    var blocks = text.split(/\\n{2,}/);\n    var cues = [];\n    for (var i = 0; i < blocks.length; i++) {\n      var rawLines = blocks[i].split('\\n');\n      var lines = [];\n      for (var r = 0; r < rawLines.length; r++) {\n        var tr = rawLines[r].replace(/^\\s+|\\s+$/g, '');\n        if (tr) lines.push(tr);\n      }\n      var arrowIdx = -1;\n      for (var a = 0; a < lines.length; a++) {\n        if (lines[a].indexOf('-->') !== -1) { arrowIdx = a; break; }\n      }\n      if (arrowIdx === -1) continue;\n      var timing = lines[arrowIdx].split('-->');\n      if (timing.length < 2) continue;\n      var start = Math.max(0, parseVttTime(timing[0]) - localOffset);\n      var endPart = timing[1].replace(/^\\s+/, '').split(/\\s+/)[0];\n      var end = Math.max(0, parseVttTime(endPart) - localOffset);\n      if (end <= start) continue;\n      var outLines = [];\n      for (var k = arrowIdx + 1; k < lines.length; k++) {\n        var ln = lines[k];\n        var isIt = /<i\\b[^>]*>/i.test(ln);\n        var clean = ln\n          .replace(/<[^>]*>/g, '')\n          .replace(/&amp;/g, '&')\n          .replace(/&lt;/g, '<')\n          .replace(/&gt;/g, '>')\n          .replace(/&quot;/g, '\"')\n          .replace(/&#39;/g, \"'\")\n          .replace(/&#039;/g, \"'\")\n          .replace(/^\\s+|\\s+$/g, '');\n        if (clean) outLines.push({ text: clean, italic: isIt });\n      }\n      if (outLines.length) cues.push({ start: start, end: end, lines: outLines });\n    }\n    cues.sort(function(a, b) { return a.start - b.start || a.end - b.end; });\n    return cues;\n  }\n\n  function fetchAndMountVideo(epNo) {\n    destroyLiteHls();\n    var box = document.getElementById('playerBox');\n    if (!box) return;\n    box.innerHTML = '<div class=\"status-msg\">Resolving Episode ' + esc(epNo) + ' (' + (state.quality === 'auto' ? 'Auto' : state.quality + 'p') + ' ' + state.mode.toUpperCase() + ')...</div>';\n\n    var url = '/api/episode-url?show_id=' + encodeURIComponent(state.show.id) +\n      '&ep_no=' + encodeURIComponent(epNo) +\n      '&mode=' + encodeURIComponent(state.mode) +\n      '&quality=' + encodeURIComponent(state.quality);\n\n    ajaxJson(url, function(err, meta) {\n      if (err || !meta) {\n        var errHtml = '<div class=\"error-box\" style=\"margin:12px;\">' + esc(err || 'Stream unavailable for this episode.');\n        if (state.mode === 'dub') {\n          errHtml += '<div style=\"margin-top:8px;\"><button type=\"button\" class=\"btn btn-primary\" id=\"errToSub\">Switch to Japanese Sub</button></div>';\n        }\n        errHtml += '</div>';\n        box.innerHTML = errHtml;\n        var toSubBtn = document.getElementById('errToSub');\n        if (toSubBtn) toSubBtn.onclick = function() { state.mode = 'sub'; fetchAndMountVideo(epNo); };\n        return;\n      }\n      state.streamMeta = meta;\n      var playSrc = meta.play_url || ('/api/hls/playlist.m3u8?show_id=' + encodeURIComponent(state.show.id) + '&ep_no=' + encodeURIComponent(epNo) + '&mode=' + state.mode + '&quality=' + state.quality);\n      var absPlayUrl = window.location.protocol + '//' + window.location.host + playSrc;\n      var safeTitle = String((state.show && state.show.title) || 'anime').replace(/[^a-zA-Z0-9\\s]/g, '').replace(/\\s+/g, '_');\n      var dlQual = state.quality === 'auto' ? '720' : state.quality;\n      var dlHref = '/api/download?show_id=' + encodeURIComponent(state.show.id) +\n        '&ep_no=' + encodeURIComponent(epNo) +\n        '&mode=' + encodeURIComponent(state.mode) +\n        '&quality=' + encodeURIComponent(dlQual) +\n        '&filename=' + encodeURIComponent(safeTitle + '_E' + epNo + '_' + dlQual + 'p');\n      var subList = (meta.subtitles && meta.subtitles.length) ? meta.subtitles : [];\n      var subHtml = '';\n      if (subList.length) {\n        for (var s = 0; s < subList.length; s++) {\n          var tr = subList[s];\n          subHtml += '<track kind=\"subtitles\" srclang=\"' + esc(tr.lang || 'en') + '\" label=\"' + esc(tr.label || 'English') + '\" src=\"' + esc(tr.proxy_url) + '\"' + (s === 0 ? ' default' : '') + '>';\n        }\n      }\n\n      var idx = state.episodes.indexOf(epNo);\n      var prevEp = idx > 0 ? state.episodes[idx - 1] : null;\n      var nextEp = (idx >= 0 && idx < state.episodes.length - 1) ? state.episodes[idx + 1] : null;\n\n      var html = '<div class=\"vid-stage\" id=\"vidStage\">';\n      html += '<div class=\"vid-frame\" id=\"vidFrame\">';\n      html += '<video id=\"vidEl\" controls playsinline preload=\"metadata\" crossorigin=\"anonymous\">' + subHtml + '</video>';\n      html += '<div class=\"sub-layer\" id=\"subLayer\"></div>';\n      html += '<div class=\"buf-overlay\" id=\"bufOverlay\"><div class=\"buf-badge\"><div class=\"buf-circle\"><div class=\"buf-spinner\"></div></div><div class=\"buf-txt\">Buffering...</div></div></div>';\n      html += '</div>';\n      html += '</div>';\n      html += '<div class=\"player-bar\">';\n      html += '<div style=\"margin-bottom:8px;font-weight:700;\">Episode ' + esc(epNo) + ' &middot; ' + esc(meta.resolution || (state.quality === 'auto' ? 'Auto' : state.quality + 'p')) + ' &middot; ' + (state.mode === 'dub' ? 'English Dub Voice' : 'Japanese Sub + CC') + '</div>';\n      html += '<div style=\"margin-bottom:6px;\">';\n      if (prevEp) html += '<button type=\"button\" class=\"btn\" id=\"pPrev\">&larr; Ep ' + esc(prevEp) + '</button>';\n      if (nextEp) html += '<button type=\"button\" class=\"btn\" id=\"pNext\">Ep ' + esc(nextEp) + ' &rarr;</button>';\n      var quals = [\n        { id: '360', label: '360p (Low Data)' },\n        { id: '480', label: '480p' },\n        { id: '720', label: '720p HD' },\n        { id: '1080', label: '1080p' },\n        { id: 'auto', label: 'Auto' }\n      ];\n      for (var q = 0; q < quals.length; q++) {\n        var qv = quals[q];\n        html += '<button type=\"button\" class=\"btn' + (state.quality === qv.id ? ' btn-primary' : '') + '\" data-q=\"' + qv.id + '\">' + qv.label + '</button>';\n      }\n      html += '</div>';\n      html += '<div>';\n      html += '<button type=\"button\" class=\"btn' + (state.mode === 'sub' ? ' btn-primary' : '') + '\" id=\"pModeSub\">SUB Voice</button>';\n      html += '<button type=\"button\" class=\"btn' + (state.mode === 'dub' ? ' btn-primary' : '') + '\" id=\"pModeDub\">DUB Voice</button>';\n      if (subList.length) {\n        html += '<button type=\"button\" class=\"btn btn-primary\" id=\"pSubToggle\">CC: ON</button>';\n        html += '<button type=\"button\" class=\"btn\" id=\"pSubSize\">MD</button>';\n        html += '<button type=\"button\" class=\"btn\" id=\"pSubEarly\">-0.2s</button>';\n        html += '<button type=\"button\" class=\"btn\" id=\"pSubReset\">0.0s</button>';\n        html += '<button type=\"button\" class=\"btn\" id=\"pSubLate\">+0.2s</button>';\n      }\n      html += '<button type=\"button\" class=\"btn\" id=\"pFullBtn\">Full</button>';\n      html += '<button type=\"button\" class=\"btn btn-primary\" id=\"pDlBtn\">Download MP4</button>';\n      html += '<a class=\"btn\" href=\"' + esc(absPlayUrl) + '\" target=\"_blank\">VLC</a>';\n      html += '</div></div>';\n\n      box.innerHTML = html;\n\n      var pDlBtn = document.getElementById('pDlBtn');\n      if (pDlBtn) {\n        pDlBtn.onclick = function() {\n          if (pDlBtn.disabled) return;\n          pDlBtn.disabled = true;\n          pDlBtn.innerHTML = 'Packaging MP4...';\n          var xhr = new XMLHttpRequest();\n          xhr.open('GET', dlHref, true);\n          xhr.responseType = 'blob';\n          xhr.onprogress = function(ev) {\n            if (ev && ev.lengthComputable && ev.total > 0) {\n              var pct = Math.round((ev.loaded / ev.total) * 100);\n              var mb = (ev.loaded / 1048576).toFixed(1);\n              var tot = (ev.total / 1048576).toFixed(1);\n              pDlBtn.innerHTML = 'Downloading ' + pct + '% (' + mb + '/' + tot + 'MB)';\n            } else if (ev && ev.loaded > 0) {\n              pDlBtn.innerHTML = 'Downloading ' + (ev.loaded / 1048576).toFixed(1) + 'MB';\n            }\n          };\n          xhr.onload = function() {\n            pDlBtn.disabled = false;\n            var ct = String(xhr.getResponseHeader('Content-Type') || '').toLowerCase();\n            if (xhr.status >= 200 && xhr.status < 300 && xhr.response && ct.indexOf('text/html') === -1 && ct.indexOf('application/json') === -1 && xhr.response.size > 1024) {\n              var ext = ct.indexOf('mp2t') !== -1 ? '.ts' : '.mp4';\n              var fname = safeTitle + '_E' + epNo + '_' + dlQual + 'p' + ext;\n              var blobUrl = (window.URL || window.webkitURL).createObjectURL(xhr.response);\n              var a = document.createElement('a');\n              a.href = blobUrl;\n              a.download = fname;\n              a.style.display = 'none';\n              document.body.appendChild(a);\n              a.click();\n              setTimeout(function() {\n                try { document.body.removeChild(a); } catch (e) {}\n                try { (window.URL || window.webkitURL).revokeObjectURL(blobUrl); } catch (e) {}\n              }, 60000);\n              pDlBtn.innerHTML = 'Saved (' + (xhr.response.size / 1048576).toFixed(1) + 'MB)';\n            } else {\n              pDlBtn.innerHTML = 'Retry Download';\n            }\n          };\n          xhr.onerror = function() {\n            pDlBtn.disabled = false;\n            pDlBtn.innerHTML = 'Retry Download';\n          };\n          xhr.send();\n        };\n      }\n\n      var pPrev = document.getElementById('pPrev');\n      var pNext = document.getElementById('pNext');\n      if (pPrev) pPrev.onclick = function() { playEpisode(prevEp); };\n      if (pNext) pNext.onclick = function() { playEpisode(nextEp); };\n\n      var pModeSub = document.getElementById('pModeSub');\n      var pModeDub = document.getElementById('pModeDub');\n      if (pModeSub) pModeSub.onclick = function() { state.mode = 'sub'; fetchAndMountVideo(epNo); };\n      if (pModeDub) pModeDub.onclick = function() { state.mode = 'dub'; fetchAndMountVideo(epNo); };\n\n      var qBtns = box.querySelectorAll('[data-q]');\n      for (var k = 0; k < qBtns.length; k++) {\n        (function(b) {\n          b.onclick = function() {\n            state.quality = b.getAttribute('data-q');\n            fetchAndMountVideo(epNo);\n          };\n        })(qBtns[k]);\n      }\n\n      var vid = document.getElementById('vidEl');\n      var stageEl = document.getElementById('vidStage');\n      var frameEl = document.getElementById('vidFrame');\n      var subLayer = document.getElementById('subLayer');\n      var bufOverlay = document.getElementById('bufOverlay');\n      var parsedCues = [];\n      var subOn = true;\n      var subSize = 'md';\n      var subOffset = 0;\n      var lastCueKey = '';\n      var frameH = 240;\n      var isBuffering = true;\n      var hasPaintedFrame = false;\n      var lastPresentedFrames = -1;\n      var lastPlaybackTime = -1;\n      var lastProgressMs = 0;\n      var pollTimer = null;\n\n      function isFullscreenNow() {\n        var fsEl = document.fullscreenElement || document.webkitFullscreenElement;\n        return Boolean(fsEl);\n      }\n\n      function clearSubsNow() {\n        if (subLayer) subLayer.style.display = 'none';\n        lastCueKey = '';\n      }\n\n      function setBufVisible(show) {\n        if (bufOverlay) bufOverlay.style.display = show ? 'block' : 'none';\n      }\n\n      function fitVideoFrame() {\n        if (!stageEl || !frameEl || !vid) return;\n        var inFs = isFullscreenNow();\n        var vw = vid.videoWidth || 16;\n        var vh = vid.videoHeight || 9;\n        var stageW = stageEl.clientWidth || 320;\n        var stageH;\n        if (inFs) {\n          stageEl.style.height = '100%';\n          stageH = stageEl.clientHeight || window.innerHeight || 360;\n        } else {\n          var maxH = Math.round((window.innerHeight || 600) * 0.68);\n          var naturalH = Math.round(stageW * (vh / vw));\n          stageH = Math.max(180, Math.min(maxH, naturalH));\n          stageEl.style.height = stageH + 'px';\n        }\n        var scale = Math.min(stageW / vw, stageH / vh);\n        var fw = Math.max(1, Math.round(vw * scale));\n        var fh = Math.max(1, Math.round(vh * scale));\n        frameEl.style.width = fw + 'px';\n        frameEl.style.height = fh + 'px';\n        frameH = fh;\n        lastCueKey = '';\n        if (hasPaintedFrame && !isBuffering && !vid.seeking && vid.readyState >= 2) {\n          renderSubCuesAt(vid.currentTime || 0);\n        }\n      }\n\n      function hideNativeTracks() {\n        if (!vid || !vid.textTracks) return;\n        var inNativeVidFs = (document.fullscreenElement || document.webkitFullscreenElement) === vid;\n        for (var ti = 0; ti < vid.textTracks.length; ti++) {\n          if (!subOn || ti !== 0) {\n            vid.textTracks[ti].mode = 'hidden';\n          } else {\n            vid.textTracks[ti].mode = (inNativeVidFs || !parsedCues.length) ? 'showing' : 'hidden';\n          }\n        }\n      }\n\n      function renderSubCuesAt(rawTime) {\n        if (!vid || !subLayer) return;\n        var inNativeVidFs = (document.fullscreenElement || document.webkitFullscreenElement) === vid;\n        if (!subOn || inNativeVidFs || !parsedCues.length || isBuffering || !hasPaintedFrame || vid.seeking || vid.readyState < 2) {\n          clearSubsNow();\n          return;\n        }\n        var mediaTime = rawTime + subOffset;\n        var active = [];\n        for (var ci = 0; ci < parsedCues.length; ci++) {\n          var c = parsedCues[ci];\n          if (mediaTime >= c.start && mediaTime < c.end) {\n            for (var li = 0; li < c.lines.length; li++) active.push(c.lines[li]);\n          }\n        }\n        if (!active.length) {\n          clearSubsNow();\n          return;\n        }\n        var mult = subSize === 'sm' ? 0.82 : (subSize === 'lg' ? 1.22 : 1);\n        var fontPx = Math.max(14, Math.min(44, Math.round((frameH || 240) * 0.058 * mult)));\n        var strokePx = Math.max(2.0, Math.round(fontPx * 0.145 * 10) / 10);\n        var key = fontPx + '|' + strokePx + '|';\n        for (var ki = 0; ki < active.length; ki++) key += active[ki].text + (active[ki].italic ? '1' : '0') + '|';\n        if (key === lastCueKey) return;\n        lastCueKey = key;\n\n        var out = '';\n        for (var ai = 0; ai < active.length; ai++) {\n          var lineObj = active[ai];\n          var cls = 'sub-line-wrap' + (lineObj.italic ? ' sub-it' : '');\n          var safeTxt = esc(lineObj.text);\n          out += '<div class=\"' + cls + '\" style=\"font-size:' + fontPx + 'px;\">' +\n            '<span class=\"sub-stroke\" aria-hidden=\"true\" style=\"-webkit-text-stroke-width:' + strokePx + 'px;\">' + safeTxt + '</span>' +\n            '<span class=\"sub-fill\">' + safeTxt + '</span></div>';\n        }\n        subLayer.innerHTML = out;\n        subLayer.style.display = 'block';\n      }\n\n      function markBuffering(showBadge) {\n        isBuffering = true;\n        hasPaintedFrame = false;\n        clearSubsNow();\n        setBufVisible(Boolean(showBadge));\n      }\n\n      function toggleFullscreen() {\n        if (!stageEl) return;\n        var fsEl = document.fullscreenElement || document.webkitFullscreenElement;\n        if (fsEl) {\n          if (document.exitFullscreen) document.exitFullscreen();\n          else if (document.webkitExitFullscreen) document.webkitExitFullscreen();\n        } else {\n          if (stageEl.requestFullscreen) stageEl.requestFullscreen();\n          else if (stageEl.webkitRequestFullscreen) stageEl.webkitRequestFullscreen();\n          else if (vid && vid.webkitEnterFullscreen) vid.webkitEnterFullscreen();\n        }\n      }\n\n      if (subList.length && subList[0].proxy_url) {\n        ajaxText(subList[0].proxy_url, function(sErr, vttText) {\n          if (!sErr && vttText) {\n            parsedCues = parseVttEs5(vttText);\n            hideNativeTracks();\n            if (vid && hasPaintedFrame && !isBuffering && !vid.seeking && vid.readyState >= 2) {\n              renderSubCuesAt(vid.currentTime || 0);\n            }\n          }\n        });\n      }\n\n      var fullBtn = document.getElementById('pFullBtn');\n      if (fullBtn) fullBtn.onclick = toggleFullscreen;\n\n      function onLiteFsChange() {\n        hideNativeTracks();\n        fitVideoFrame();\n        setTimeout(fitVideoFrame, 80);\n        setTimeout(fitVideoFrame, 260);\n      }\n\n      window.addEventListener('resize', fitVideoFrame);\n      document.addEventListener('fullscreenchange', onLiteFsChange);\n      document.addEventListener('webkitfullscreenchange', onLiteFsChange);\n\n      if (vid) {\n        vid.muted = false;\n        vid.volume = 1.0;\n        markBuffering(true);\n        vid.addEventListener('seeking', function() { markBuffering(true); });\n        vid.addEventListener('waiting', function() { markBuffering(true); });\n        vid.addEventListener('stalled', function() { markBuffering(true); });\n        vid.addEventListener('emptied', function() { markBuffering(false); });\n        vid.addEventListener('pause', function() { setBufVisible(false); });\n        vid.addEventListener('loadedmetadata', function() {\n          hideNativeTracks();\n          fitVideoFrame();\n        });\n        vid.addEventListener('resize', fitVideoFrame);\n        vid.addEventListener('playing', function() {\n          fitVideoFrame();\n          lastProgressMs = (new Date()).getTime();\n        });\n\n        if (typeof vid.requestVideoFrameCallback === 'function') {\n          var onVideoFrame = function(_now, fmeta) {\n            if (!document.getElementById('vidEl') || document.getElementById('vidEl') !== vid) return;\n            var presented = (fmeta && typeof fmeta.presentedFrames === 'number') ? fmeta.presentedFrames : -1;\n            var mTime = (fmeta && typeof fmeta.mediaTime === 'number') ? fmeta.mediaTime : (vid.currentTime || 0);\n            var isBlankStart = vid.paused && mTime < 0.08 && !hasPaintedFrame;\n            var isNew = (presented === -1 || presented !== lastPresentedFrames);\n            if (!vid.seeking && vid.readyState >= 2 && !isBlankStart && isNew) {\n              lastPresentedFrames = presented;\n              hasPaintedFrame = true;\n              isBuffering = false;\n              lastPlaybackTime = vid.currentTime || mTime;\n              lastProgressMs = (new Date()).getTime();\n              setBufVisible(false);\n              renderSubCuesAt(mTime);\n            }\n            vid.requestVideoFrameCallback(onVideoFrame);\n          };\n          vid.requestVideoFrameCallback(onVideoFrame);\n        }\n\n        // High-precision 40ms timer for smooth cue timing + silent stall detection on Android 5.1\n        pollTimer = setInterval(function() {\n          if (!document.getElementById('vidEl') || document.getElementById('vidEl') !== vid) {\n            clearInterval(pollTimer);\n            return;\n          }\n          var nowMs = (new Date()).getTime();\n          var cur = vid.currentTime || 0;\n          if (vid.seeking || vid.readyState < 2) {\n            if (!isBuffering) markBuffering(!vid.paused);\n            return;\n          }\n          if (!vid.paused && !vid.ended) {\n            if (Math.abs(cur - lastPlaybackTime) > 0.008) {\n              lastPlaybackTime = cur;\n              lastProgressMs = nowMs;\n              if (typeof vid.requestVideoFrameCallback !== 'function' && vid.readyState >= 3) {\n                hasPaintedFrame = true;\n                isBuffering = false;\n                setBufVisible(false);\n              }\n              if (hasPaintedFrame && !isBuffering) renderSubCuesAt(cur);\n            } else if (lastProgressMs > 0 && nowMs - lastProgressMs > 500) {\n              if (!isBuffering) markBuffering(true);\n            }\n          }\n        }, 40);\n\n        setTimeout(hideNativeTracks, 400);\n        setTimeout(fitVideoFrame, 120);\n\n        var subToggle = document.getElementById('pSubToggle');\n        if (subToggle) {\n          subToggle.onclick = function() {\n            subOn = !subOn;\n            hideNativeTracks();\n            if (!subOn) clearSubsNow();\n            else if (hasPaintedFrame && !isBuffering && !vid.seeking && vid.readyState >= 2) renderSubCuesAt(vid.currentTime || 0);\n            subToggle.innerHTML = subOn ? 'CC: ON' : 'CC: OFF';\n            subToggle.className = subOn ? 'btn btn-primary' : 'btn';\n          };\n        }\n\n        var subSizeBtn = document.getElementById('pSubSize');\n        if (subSizeBtn) {\n          subSizeBtn.onclick = function() {\n            subSize = subSize === 'sm' ? 'md' : (subSize === 'md' ? 'lg' : 'sm');\n            subSizeBtn.innerHTML = subSize.toUpperCase();\n            lastCueKey = '';\n            if (hasPaintedFrame && !isBuffering && !vid.seeking && vid.readyState >= 2) renderSubCuesAt(vid.currentTime || 0);\n          };\n        }\n\n        var subResetBtn = document.getElementById('pSubReset');\n        function refreshSubOffsetLabel() {\n          if (subResetBtn) subResetBtn.innerHTML = (subOffset > 0 ? '+' : '') + subOffset.toFixed(1) + 's';\n          lastCueKey = '';\n          if (hasPaintedFrame && !isBuffering && !vid.seeking && vid.readyState >= 2) renderSubCuesAt(vid.currentTime || 0);\n        }\n        var subEarlyBtn = document.getElementById('pSubEarly');\n        var subLateBtn = document.getElementById('pSubLate');\n        if (subEarlyBtn) subEarlyBtn.onclick = function() { subOffset = Math.max(-5, Math.round((subOffset - 0.2) * 10) / 10); refreshSubOffsetLabel(); };\n        if (subLateBtn) subLateBtn.onclick = function() { subOffset = Math.min(5, Math.round((subOffset + 0.2) * 10) / 10); refreshSubOffsetLabel(); };\n        if (subResetBtn) subResetBtn.onclick = function() { subOffset = 0; refreshSubOffsetLabel(); };\n\n        // Mount HLS via ES5 hls.js@0.14.17 on Android 5.1.1 Chrome/WebView (MSE), fallback to native src\n        if (meta.is_hls && window.Hls && window.Hls.isSupported()) {\n          var navC = navigator.connection || navigator.mozConnection || navigator.webkitConnection;\n          var lowNet = Boolean(\n            navC && (\n              navC.saveData ||\n              String(navC.type || '').toLowerCase() === 'cellular' ||\n              /2g|3g/i.test(String(navC.effectiveType || ''))\n            )\n          );\n          var hls = new window.Hls({\n            autoStartLoad: false,\n            enableWorker: false,\n            capLevelToPlayerSize: false,\n            maxBufferLength: lowNet ? 14 : 20,\n            maxMaxBufferLength: lowNet ? 22 : 30,\n            maxBufferSize: (lowNet ? 12 : 20) * 1000 * 1000,\n            backBufferLength: 5,\n            abrEwmaDefaultEstimate: lowNet ? 500000 : 950000,\n            abrBandWidthFactor: 0.82,\n            abrBandWidthUpFactor: 0.60,\n            fragLoadingTimeOut: 22000,\n            fragLoadingMaxRetry: 5,\n            manifestLoadingTimeOut: 12000,\n            levelLoadingTimeOut: 12000\n          });\n          state.hls = hls;\n          hls.loadSource(playSrc);\n          hls.attachMedia(vid);\n          hls.on(window.Hls.Events.MANIFEST_PARSED, function(_ev, data) {\n            if (data && data.levels && data.levels.length > 0) {\n              var lowestIdx = 0;\n              var lowestH = data.levels[0].height || 99999;\n              var cap720Idx = 0;\n              var cap720H = 0;\n              for (var k = 0; k < data.levels.length; k++) {\n                var kh = data.levels[k].height || 0;\n                if (kh > 0 && kh < lowestH) { lowestH = kh; lowestIdx = k; }\n                if (kh > 0 && kh <= 720 && kh > cap720H) { cap720H = kh; cap720Idx = k; }\n              }\n              if (state.quality !== 'auto') {\n                var wantH = parseInt(state.quality, 10) || 480;\n                var bestIdx = lowestIdx;\n                var bestDiff = 99999;\n                for (var li = 0; li < data.levels.length; li++) {\n                  var lh = data.levels[li].height || 0;\n                  if (lh <= 0) continue;\n                  var diff = Math.abs(lh - wantH);\n                  if (diff < bestDiff) {\n                    bestDiff = diff;\n                    bestIdx = li;\n                  }\n                }\n                hls.autoLevelCapping = bestIdx;\n                hls.startLevel = bestIdx;\n                hls.currentLevel = bestIdx;\n              } else {\n                hls.autoLevelCapping = cap720H > 0 ? cap720Idx : lowestIdx;\n                hls.startLevel = lowestIdx;\n                hls.currentLevel = -1;\n              }\n            }\n            hls.startLoad(-1);\n            if (vid.play) {\n              try { vid.play(); } catch (e) {}\n            }\n          });\n          hls.on(window.Hls.Events.ERROR, function(_ev, data) {\n            if (!data || !data.fatal) return;\n            if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) {\n              hls.recoverMediaError();\n            } else {\n              destroyLiteHls();\n              vid.src = playSrc;\n              vid.load();\n              if (vid.play) {\n                try { vid.play(); } catch (e) {}\n              }\n            }\n          });\n        } else {\n          vid.src = playSrc;\n          vid.load();\n          if (vid.play) {\n            try { vid.play(); } catch (e) {}\n          }\n        }\n      }\n    });\n  }\n\n  document.getElementById('brandBtn').onclick = function() { loadHome(1); };\n  navHome.onclick = function() { loadHome(1); };\n  navAnime.onclick = function() { loadDirectory(1); };\n  navTop.onclick = function() { loadTop(1); };\n  searchForm.onsubmit = function(e) {\n    if (e && e.preventDefault) e.preventDefault();\n    var q = (searchInput.value || '').replace(/^\\s+|\\s+$/g, '');\n    if (q) loadSearch(q);\n    return false;\n  };\n\n  loadHome(1);\n})();\n</script>\n</body>\n</html>";
const FAVICON_PNG_BUF = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAMAAABg3Am1AAABFFBMVEVSLn04JF4iG0aWSc8WBUiyXtmIO801L0+QT7NpN5G0dcmyadgUDzMNCBG0i+DMcfk3C3F6NcQoFVEWAUYcAFMiA1gtJF8rBGPJcOyqV9d1TYpwL69YLIlNMGrCauy7Y+VBGHhTUnFKNFfajviGPL3GbPQRAzsJADfUd/pWSE/Zcv8DAScDAhe9YPYnGjcAAAEbFyVhCq+kcLAgGR1MFYyXa8U1Kjb9+/wXExnzzPYiHCazjM4qJTh1YZP06PaJW6R9YnjNsahBND3vrvdiT1xaRGmGdnGGZnzKodxrUXR1WWusjZ1mTG9GN0fnybKWcZJ1WXXfvbWLaIKSbIb92cTmlPmwWPFqVGQsJitDSGg+RWM6QV7JdZJLAAAADnRSTlMBL5H++fr8/Pz5kf3882iUrBwAAARkSURBVEjHfZYLW6pKFIYxbna2hIGkpshWU0Imx9KUTLOLOunWcuMpb///f5w1YGbCcz58hpFZ73yzhnmGYRiqyNGJzMZPFZVTE9pZwpOmaVB41ST8uKMI86UIy6dScprj4ueZLATpemJPamILJbktEjkV+FxONjQ18Tura6qqKaqYL6iqmlB9+RC4eUSkmL4QcqmSrJc5zjRpQFlNKNtgRVEVr8IlOOAowRppgQWLy2jZDwaZKpCUNRVLOVNojeOATphgkM5kLljeSOcqx7b5JQ/YV5n2wimQxj+/BF5Ip/lc2riMKmaIRO+pZ6sXjphoKlcx2FJJzvFG8RiZtm3CZW9vXhHbuXJKjEmVIPjKkEuyYaSqdri8QZlqGUqG9wi+VJFzhoGQbW9/yN7VdwidDybDU6CSTsklI4rRt+zdbQuo3pwzFzw1KNSqhpyLIiT5UfY3gXYEOCTjzHUaHHgJY12u3GCpjqhLDMENCoT3ABrfuGUuLmCaYCwY1/UCbp7TGqp6FFToHxw7U3wg2ThpMTmBrfB1TBtAukFLR4GiVsWeEC7/VhDNQUvetu4YOZXRHfyl9n0Tt3FbBLpa9ftAuNOlDmVVazzcFZneXjjG1uPTsyW1OzbGou8AoxJvRESXVjx695Ji8A/19YE1tKrNqoSbovekhp0CEZGimIn4a+vh4QDQR9Z4+Ees6Uks+s62pFiTKjoXPaDV+glI+iA/td7O9duTLOTgIbFsVm8X3mGNx69fDwE8nRSc57f32e19b9K1YnTGuq/3vdn7BJlaXCgGAFwYFKpPf0fuedd15wXIvXnz68btzacxtXH70AoCuDYYDP99nBEXND+zsUTmrtvrt0V4Ca2H12IAgHchvr2PuoRauIVqbDZ358TBdhb6/yh9hgDNwfBpQAiB+Pl8NiGExmP7vNW6+8woIUBhtHiakUfiAjSnovEYKff3WQWhICANRoM/c+rg0pKQ6XZNmSZdi0GgPlosFnPy6PoWhCxm071mBjmHOY8mk75FvuUPaQcEcxiMJmTa9EMhATJc4v8HmuPFmNSXACw8qrnX5tRDADzokz6RngmBkQ1J80ebEwa0x+Pxoo+nczImw+eDxjAAT2fj/mMTP5PheHnYxjihBFn0SR3Xm1KgiWmHE4/98TgYjSWRwaEAbltj1wo+zecZqR3ugZcWOUy4kx+smOXSkTDdtIJyvmdUqjm4tl6t12tm2fF2Odhny7Cjhno5HXGdF5fd1Xq1WjM0M6mcjDdASc4MIs5m7ambh2K1YY5g4arxhiCwgnDd0A4JJG46Mar1BvpfrY6YCEbl+DX7KculTyHTUMyD/r19PBbr5D2bFXx3JVtrsFfFj5ePyys2E9fsYBLIFof+uDb0w27Ghc/ix93dy8vl52kjGQvLPJ+nmWzy/lGgwVZuju8B+CiBRSIISBJkANfq67DBf/TY6KtnAVnYIcCms9nkN3vnmSPdoBZF9rihlX9awDqQ2pvnzfb48x8tNYc30PEK4wAAAABJRU5ErkJggg==", 'base64');

// --- Security & Validation Helpers ---
function cleanMode(m) {
  return String(m || '').toLowerCase() === 'dub' ? 'dub' : 'sub';
}
function cleanQuality(q) {
  const val = String(q || 'auto').toLowerCase().trim();
  return VALID_QUALITIES.has(val) ? val : 'auto';
}
function sanitizeFilename(raw) {
  return String(raw || 'episode').replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_{2,}/g, '_').slice(0, 96) || 'episode';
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

function signProxyParams(targetUrl, referer, tr) {
  const payload = tr ? (targetUrl + '|' + referer + '|' + tr) : (targetUrl + '|' + referer);
  return crypto.createHmac('sha256', PROXY_HMAC_KEY).update(payload).digest('hex').slice(0, 32);
}
function verifyProxyParams(targetUrl, referer, sig, tr) {
  if (!targetUrl || !sig || sig.length !== 32) return false;
  if (tr && tr !== '360' && tr !== '480') return false;
  const expected = signProxyParams(targetUrl, referer, tr);
  try {
    return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(sig, 'utf8'));
  } catch {
    return false;
  }
}
function buildSignedProxyUrl(routePath, targetUrl, referer, tr) {
  const cleanTr = (tr === '360' || tr === '480') ? tr : '';
  const sig = signProxyParams(targetUrl, referer, cleanTr || undefined);
  const qs = new URLSearchParams({ u: targetUrl, r: referer, sig });
  if (cleanTr) qs.set('tr', cleanTr);
  return routePath + '?' + qs.toString();
}

// --- AllAnime Catalog Queries ---
function cleanImageUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
  if (raw.startsWith('//')) return 'https:' + raw;
  return 'https://wp.youtube-anime.com/aln.youtube-anime.com/' + raw.replace(/^\/+/, '');
}

async function allanimeGql(query, variables) {
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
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
      const data = await res.json();
      if (data && typeof data === 'object') return data;
      throw new Error('Empty catalog response');
    } catch (e) {
      lastErr = e;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 250));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr || new Error('Catalog request failed');
}

// --- AniList GraphQL Fallback (used automatically when AllAnime blocks Render datacenter IPs) ---
async function anilistGql(query, variables) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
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
    title: m.title?.english || m.title?.romaji || 'Untitled',
    native_title: m.title?.native || '',
    thumbnail_url: m.coverImage?.extraLarge || m.coverImage?.large || '',
    banner_url: m.bannerImage || m.coverImage?.extraLarge || m.coverImage?.large || '',
    episodes_sub: eps,
    episodes_dub: 0,
    latest_episode: String(eps),
    score: m.averageScore ? Number((m.averageScore / 10).toFixed(1)) : null,
    status: m.status || '',
    type: m.format || 'TV',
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
  const gql = 'query(' + argDefs.join(',') + '){Page(page:$page,perPage:$perPage){pageInfo{total lastPage}media(' + mediaArgs.join(',') + '){id title{english romaji native}coverImage{extraLarge large}bannerImage episodes nextAiringEpisode{episode}averageScore status format season seasonYear genres}}}';
  const json = await anilistGql(gql, vars);
  const media = json?.data?.Page?.media || [];
  const total = Number(json?.data?.Page?.pageInfo?.total || media.length);
  const items = media.map(mapAnilistShow).filter((s) => s.id);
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
  const edges = Array.isArray(m?.relations?.edges) ? m.relations.edges : [];
  for (const e of edges) {
    const n = e?.node;
    if (!n || String(n.type || '').toUpperCase() !== 'ANIME') continue;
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
  const gql = `query($search:String!){Media(search:$search,type:ANIME){id description(asHtml:false) bannerImage coverImage{extraLarge large} relations{edges{relationType(version:2) node{id type title{english romaji native} format episodes status season seasonYear coverImage{large medium}}}} recommendations(sort:RATING_DESC,page:1,perPage:16){nodes{mediaRecommendation{id type title{english romaji native} format episodes status season seasonYear coverImage{large medium}}}}}}`;
  try {
    const json = await anilistGql(gql, { search: q });
    const m = json?.data?.Media;
    if (!m) { anilistMetaCache.set(key, { data: null, ts: Date.now() }); return null; }
    const res = {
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
  const idNum = parseInt(showId, 10);
  if (!Number.isFinite(idNum) || String(idNum) !== String(showId)) return null;
  const gql = `query($id:Int){Media(id:$id,type:ANIME){id title{english romaji native}coverImage{extraLarge large}bannerImage description(asHtml:false) status format duration averageScore season seasonYear genres episodes nextAiringEpisode{episode}studios{nodes{name}} relations{edges{relationType(version:2) node{id type title{english romaji native} format episodes status season seasonYear coverImage{large medium}}}} recommendations(sort:RATING_DESC,page:1,perPage:16){nodes{mediaRecommendation{id type title{english romaji native} format episodes status season seasonYear coverImage{large medium}}}}}}`;
  const json = await anilistGql(gql, { id: idNum });
  const m = json?.data?.Media;
  if (!m) return null;
  const epCount = estimateAnilistEpisodes(m);
  const epList = Array.from({ length: epCount }, (_, i) => String(i + 1));
  return {
    id: String(m.id),
    title: m.title?.english || m.title?.romaji || 'Untitled',
    title_english: m.title?.english || '',
    native_title: m.title?.native || '',
    thumbnail_url: m.coverImage?.extraLarge || m.coverImage?.large || '',
    banner_url: m.bannerImage || m.coverImage?.extraLarge || m.coverImage?.large || '',
    synopsis: cleanSynopsisText(m.description),
    status: fmtAlStatus(m.status),
    type: fmtAlType(m.format),
    score: m.averageScore ? Number((m.averageScore / 10).toFixed(1)) : null,
    season: m.seasonYear ? { quarter: m.season || '', year: m.seasonYear } : null,
    genres: Array.isArray(m.genres) ? m.genres : [],
    studios: Array.isArray(m.studios?.nodes) ? m.studios.nodes.map((s) => s.name) : [],
    duration_min: m.duration || null,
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
    score: typeof edge.score === 'number' && edge.score > 0 ? Number(edge.score.toFixed(2)) : null,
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
    const search = { allowAdult: false, allowUnknown: true, sortBy };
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
    const items = edges.map(mapShowSummary).filter((s) => s.id && (s.episodes_sub > 0 || s.episodes_dub > 0));
    if (items.length > 0) {
      return {
        items,
        page,
        limit,
        total,
        total_pages: Math.max(1, Math.min(40, Math.ceil(total / limit))),
      };
    }
  } catch {
    // Fall back to AniList when AllAnime returns 403 on cloud hosting IPs
  }
  return getCatalogPageAniList({ sortBy, genre, query, page, limit });
}

const baseDetailCache = new Map();
async function getAnimeBaseDetails(showId) {
  const cached = baseDetailCache.get(showId);
  if (cached && Date.now() - cached.ts < 900000) return cached.data;
  if (/^\d+$/.test(String(showId))) {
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
      score season genres studios episodeDuration airedStart availableEpisodes availableEpisodesDetail
    }
  }`;
  try {
    const json = await allanimeGql(q, { showId });
    const s = json?.data?.show;
    if (s) {
      const subList = (Array.isArray(s?.availableEpisodesDetail?.sub) ? s.availableEpisodesDetail.sub : []).map(String).sort((a, b) => parseFloat(a) - parseFloat(b));
      const dubList = (Array.isArray(s?.availableEpisodesDetail?.dub) ? s.availableEpisodesDetail.dub : []).map(String).sort((a, b) => parseFloat(a) - parseFloat(b));
      const durMs = Number(s.episodeDuration || 0);
      const baseTitle = s.englishName || s.name || 'Untitled';
      const rawSyn = cleanSynopsisText(s.description || '');
      const base = {
        id: String(s._id),
        title: baseTitle,
        title_english: s.englishName || '',
        native_title: s.nativeName || '',
        thumbnail_url: cleanImageUrl(s.thumbnail),
        banner_url: cleanImageUrl(s.banner) || cleanImageUrl(s.thumbnail) || '',
        synopsis: rawSyn,
        status: s.status || '',
        type: s.type || 'TV',
        score: typeof s.score === 'number' && s.score > 0 ? Number(s.score.toFixed(2)) : null,
        season: s.season || null,
        genres: Array.isArray(s.genres) ? s.genres : [],
        studios: Array.isArray(s.studios) ? s.studios : [],
        duration_min: durMs > 0 ? Math.round(durMs / 60000) : null,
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
  } catch {
    // Fall back to AniList
  }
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
      thumbnail_url: base.thumbnail_url || en?.thumbnail_url || '',
      banner_url: base.banner_url || en?.banner_url || '',
      synopsis: (en?.synopsis && en.synopsis.length >= rawSyn.length * 0.7) ? en.synopsis : (rawSyn || en?.synopsis || ''),
      relations: en?.relations || [],
      recommendations: en?.recommendations || [],
      enrichment_pending: false,
    };
  }
  if (fastMode) {
    enrichFromAniList(base.title, base.title_english).catch(() => null);
    return { ...base, enrichment_pending: true };
  }
  const en = await Promise.race([
    enrichFromAniList(base.title, base.title_english).catch(() => null),
    new Promise((r) => setTimeout(() => r(null), 2200)),
  ]);
  const rawSyn = base.synopsis || '';
  return {
    ...base,
    thumbnail_url: base.thumbnail_url || en?.thumbnail_url || '',
    banner_url: base.banner_url || en?.banner_url || '',
    synopsis: (en?.synopsis && en.synopsis.length >= rawSyn.length * 0.7) ? en.synopsis : (rawSyn || en?.synopsis || ''),
    relations: en?.relations || [],
    recommendations: en?.recommendations || [],
    enrichment_pending: !en,
  };
}

// --- Stream & Subtitle Resolver (HiAnime -> ZokoAnime HLS + WebVTT) ---
const slugCache = new Map();
const epListCache = new Map();
const streamCache = new Map();
const catalogCache = new Map();
const manifestCache = new Map();
const subCache = new Map();

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&#039;/g, "'").replace(/&#x27;/g, "'").replace(/&#8217;/g, "'")
    .replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}
function normalizeTitle(str) {
  return decodeHtmlEntities(str).toLowerCase().replace(/[’'`]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}
function scoreTitleMatch(query, candidate) {
  const q = normalizeTitle(query);
  const c = normalizeTitle(candidate);
  if (!q || !c) return 0;
  if (q === c) return 1000;
  if (c.startsWith(q)) return 850 - Math.abs(c.length - q.length);
  if (c.includes(q)) return 700 - Math.abs(c.length - q.length);
  const qw = new Set(q.split(' ').filter((w) => w.length > 1));
  const cw = new Set(c.split(' ').filter((w) => w.length > 1));
  let overlap = 0;
  for (const w of qw) if (cw.has(w)) overlap++;
  const union = new Set([...qw, ...cw]).size || 1;
  return (overlap / union) * 600;
}

async function fetchText(url, headers = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: controller.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function searchHiAnime(query) {
  const cleaned = String(query || '').replace(/[●★☆♪]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const html = await fetchText(HIANIME_BASE + '/search?keyword=' + encodeURIComponent(cleaned), { Referer: HIANIME_BASE + '/' });
  const mainPart = html.split('id="main-sidebar"')[0] || html;
  const rx = /<h3 class="film-name">\s*<a href="[^"]*\/([^"\/?#]+)"\s*title="([^"]+)"/g;
  const hits = [];
  let m;
  while ((m = rx.exec(mainPart)) !== null) {
    const slug = m[1];
    const numId = slug.split('-').pop() || '';
    if (!/^\d+$/.test(numId)) continue;
    hits.push({ slug, numId, title: decodeHtmlEntities(m[2]) });
  }
  return hits;
}

async function findHiAnimeMatch(showId, title, altTitle) {
  const cached = slugCache.get(showId);
  if (cached && Date.now() - cached.ts < 3600000) return cached.hit;
  const queries = [title];
  if (altTitle && altTitle !== title) queries.push(altTitle);
  const shortTitle = title.split(/[:\-–—]/)[0]?.trim();
  if (shortTitle && shortTitle.length >= 3 && !queries.includes(shortTitle)) queries.push(shortTitle);
  let hits = [];
  for (const q of queries) {
    try {
      const found = await searchHiAnime(q);
      if (found.length) { hits = found; break; }
    } catch {}
  }
  if (!hits.length) return null;
  hits.sort((a, b) => Math.max(scoreTitleMatch(title, b.title), altTitle ? scoreTitleMatch(altTitle, b.title) : 0)
    - Math.max(scoreTitleMatch(title, a.title), altTitle ? scoreTitleMatch(altTitle, a.title) : 0));
  const best = hits[0];
  slugCache.set(showId, { hit: best, ts: Date.now() });
  return best;
}

async function fetchHiAnimeEpisodes(numId) {
  const cached = epListCache.get(numId);
  if (cached && Date.now() - cached.ts < 900000) return cached.list;
  const raw = await fetchText(HIANIME_BASE + '/api/theme/episode/list/' + numId, { Referer: HIANIME_BASE + '/' });
  const unescaped = raw.replace(/\\/g, '');
  const list = [];
  const rx = /data-number="([^"]+)"[^>]*data-id="(\d+)"/g;
  let m;
  while ((m = rx.exec(unescaped)) !== null) list.push({ epNo: m[1], epId: m[2] });
  if (list.length) epListCache.set(numId, { list, ts: Date.now() });
  return list;
}

function decodeZokoBlob(b64) {
  const raw = Buffer.from(b64, 'base64');
  const out = Buffer.alloc(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw[i] ^ XOR_KEY[i % XOR_KEY.length];
  return JSON.parse(out.toString('utf8'));
}

function parseMasterVariants(masterM3u8, masterUrl) {
  const lines = masterM3u8.replace(/\r/g, '').split('\n');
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
  variants.sort((a, b) => a.height - b.height);
  return variants;
}

function rewriteM3u8Playlist(rawText, baseUrl, referer, targetQuality, audioMode, options) {
  let workingText = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (
    options && options.injectTranscodeTiers &&
    workingText.includes('#EXT-X-STREAM-INF:') &&
    !/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO/i.test(workingText)
  ) {
    const rawLines = workingText.split('\n');
    const foundPairs = [];
    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i].trim();
      if (!line.startsWith('#EXT-X-STREAM-INF:')) continue;
      const nextIdx = rawLines.findIndex((l, idx) => idx > i && l.trim() && !l.trim().startsWith('#'));
      if (nextIdx !== -1) {
        const resM = line.match(/RESOLUTION=\d+x(\d+)/i);
        foundPairs.push({ height: resM ? parseInt(resM[1], 10) : 0, uri: rawLines[nextIdx].trim() });
        i = nextIdx;
      }
    }
    const validPairs = foundPairs.filter((p) => p.height > 0).sort((a, b) => a.height - b.height);
    if (validPairs.length > 0) {
      const smallest = validPairs[0];
      const has360 = validPairs.some((p) => p.height <= 400);
      const has480 = validPairs.some((p) => p.height > 400 && p.height <= 540);
      const injected = [];
      if (!has360 && smallest.height > 400) {
        injected.push('#EXT-X-STREAM-INF:BANDWIDTH=380000,RESOLUTION=640x360', '__AERO_TR_360__' + smallest.uri);
      }
      if (!has480 && smallest.height > 540) {
        injected.push('#EXT-X-STREAM-INF:BANDWIDTH=520000,RESOLUTION=854x480', '__AERO_TR_480__' + smallest.uri);
      }
      if (injected.length) {
        workingText = [workingText.trimEnd(), ...injected].join('\n');
      }
    }
  }
  if (targetQuality && targetQuality !== 'auto' && targetQuality !== 'best' && workingText.includes('#EXT-X-STREAM-INF:')) {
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
          pairs.push({ inf: rawLines[i], uri: rawLines[nextIdx].trim(), height: resM ? parseInt(resM[1], 10) : 0, bw: bwM ? parseInt(bwM[1], 10) : 0 });
          i = nextIdx;
          continue;
        }
      }
      if (!line.startsWith('#EXT-X-I-FRAME-STREAM-INF:')) headerLines.push(rawLines[i]);
    }
    if (pairs.length) {
      pairs.sort((a, b) => a.height - b.height || a.bw - b.bw);
      let chosen = pairs[0];
      const wantH = parseInt(String(targetQuality).replace(/p$/i, ''), 10);
      if (targetQuality !== 'worst' && Number.isFinite(wantH) && wantH > 0) {
        const exact = pairs.find((p) => p.height === wantH);
        if (exact) chosen = exact;
        else {
          const under = pairs.filter((p) => p.height > 0 && p.height <= wantH);
          chosen = under.length ? under[under.length - 1] : pairs[0];
        }
      }
      workingText = [...headerLines, chosen.inf, chosen.uri].join('\n');
    }
  }
  const looksLikeM3u8 = (absUrl) => {
    if (/\.m3u8(\?|$)/i.test(absUrl)) return true;
    try {
      const u = new URL(absUrl);
      const inner = u.searchParams.get('url') || u.searchParams.get('u') || '';
      if (inner && /\.m3u8(\?|$)/i.test(inner)) return true;
    } catch {}
    return false;
  };
  const lines = workingText.split('\n');
  let matchedAudioLineIdx = -1;
  if (audioMode) {
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].trim();
      if (!t.startsWith('#EXT-X-MEDIA:') || !/TYPE=AUDIO/i.test(t)) continue;
      const lang = (t.match(/LANGUAGE="([^"]+)"/i)?.[1] || '').toLowerCase();
      const name = (t.match(/NAME="([^"]+)"/i)?.[1] || '').toLowerCase();
      const isMatch = audioMode === 'dub'
        ? (/^(en|eng)\b/.test(lang) || /\benglish\b/.test(name))
        : (/^(ja|jpn|jap)\b/.test(lang) || /\bjapanese\b/.test(name));
      if (isMatch) { matchedAudioLineIdx = i; break; }
    }
  }
  const mediaTr = (options && (options.transcodeHeight === 360 || options.transcodeHeight === 480))
    ? String(options.transcodeHeight)
    : '';
  const collectedSegments = [];
  let prevWasStreamInf = false;
  const out = lines.map((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('#')) {
      if (trimmed.startsWith('#EXT-X-STREAM-INF:')) prevWasStreamInf = true;
      let outLine = line;
      if (matchedAudioLineIdx !== -1 && trimmed.startsWith('#EXT-X-MEDIA:') && /TYPE=AUDIO/i.test(trimmed)) {
        const flag = idx === matchedAudioLineIdx ? 'YES' : 'NO';
        outLine = /\bDEFAULT=(?:YES|NO)/i.test(outLine)
          ? outLine.replace(/\bDEFAULT=(?:YES|NO)/gi, 'DEFAULT=' + flag)
          : (outLine + ',DEFAULT=' + flag);
        if (/\bAUTOSELECT=(?:YES|NO)/i.test(outLine)) {
          outLine = outLine.replace(/\bAUTOSELECT=(?:YES|NO)/gi, 'AUTOSELECT=' + flag);
        }
      }
      if (!outLine.includes('URI="')) return outLine;
      return outLine.replace(/URI="([^"]+)"/g, (_m, uri) => {
        try {
          const abs = new URL(uri, baseUrl).toString();
          if (!validateExternalMediaUrl(abs)) return 'URI="' + uri + '"';
          const isPl = looksLikeM3u8(abs) || trimmed.startsWith('#EXT-X-MEDIA:');
          return 'URI="' + buildSignedProxyUrl(isPl ? '/api/hls/manifest.m3u8' : '/api/hls/seg.ts', abs, referer) + '"';
        } catch { return 'URI="' + uri + '"'; }
      });
    }
    const isVariantAfterInf = prevWasStreamInf;
    prevWasStreamInf = false;
    let lineTr = '';
    let rawUri = trimmed;
    if (rawUri.startsWith('__AERO_TR_360__')) {
      lineTr = '360';
      rawUri = rawUri.slice('__AERO_TR_360__'.length);
    } else if (rawUri.startsWith('__AERO_TR_480__')) {
      lineTr = '480';
      rawUri = rawUri.slice('__AERO_TR_480__'.length);
    }
    try {
      const abs = new URL(rawUri, baseUrl).toString();
      if (!validateExternalMediaUrl(abs)) return line;
      const isNested = isVariantAfterInf || looksLikeM3u8(abs) || rawUri.includes('index.m3u8');
      const activeTr = isNested ? lineTr : mediaTr;
      if (!isNested) collectedSegments.push({ url: abs, referer, tr: activeTr });
      return buildSignedProxyUrl(isNested ? '/api/hls/manifest.m3u8' : '/api/hls/seg.ts', abs, referer, activeTr || undefined);
    } catch { return line; }
  }).join('\n');
  if (options && typeof options.onSegments === 'function' && collectedSegments.length > 0) {
    options.onSegments(collectedSegments);
  }
  return out;
}

// --- Kitsune Anikoto + MegaPlay (proxy-playable HLS + WebVTT) Resolver ---
const ANIKOTO_BASE = 'https://anikototv.bz';
const anikotoSearchCache = new Map();
const anikotoShowCache = new Map();
const anikotoScriptCache = new Map();
const ANIKOTO_LANG_MAP = {
  english: 'en', eng: 'en', en: 'en', spanish: 'es', portuguese: 'pt',
  french: 'fr', german: 'de', italian: 'it', arabic: 'ar', russian: 'ru',
  indonesian: 'id', japanese: 'ja', korean: 'ko', chinese: 'zh', hindi: 'hi',
  thai: 'th', vietnamese: 'vi', turkish: 'tr', polish: 'pl',
};
const ANIKOTO_MODS = ['movie', 'ova', 'ona', 'special', 'recap', 'mini', 'chibi', 'short', 'spin-off', 'theatre'];

function anikotoSeasonTag(str) {
  const s = normalizeTitle(str);
  const m = s.match(/\bseason\s*(\d+)\b/) || s.match(/\b(\d+)(?:st|nd|rd|th)\s+season\b/) || s.match(/\bs(\d+)\b/);
  if (m) return Number(m[1]);
  if (/\b(?:2nd|second)\s+season\b/.test(s)) return 2;
  if (/\b(?:3rd|third)\s+season\b/.test(s)) return 3;
  if (/\b(?:4th|fourth)\s+season\b/.test(s)) return 4;
  return null;
}
function anikotoScoreCandidate(cand, title, altTitle) {
  const cName = normalizeTitle(cand.name);
  const cJp = normalizeTitle(cand.jp);
  const cSlug = normalizeTitle(cand.slug.replace(/-[a-z0-9]{4,6}$/, '').replace(/-/g, ' '));
  const tMain = normalizeTitle(title);
  const tAlt = normalizeTitle(altTitle || '');
  let score = 0;
  for (const target of [tMain, tAlt].filter(Boolean)) {
    const isMain = target === tMain;
    if (cName === target) score = Math.max(score, isMain ? 1200 : 1050);
    else if (cJp && cJp === target) score = Math.max(score, isMain ? 1100 : 1000);
    else if (cSlug === target) score = Math.max(score, isMain ? 1020 : 940);
    else if (cName.startsWith(target) || target.startsWith(cName)) score = Math.max(score, 840 - Math.abs(cName.length - target.length) * 3);
    else if (cName.includes(target) || target.includes(cName)) score = Math.max(score, 680 - Math.abs(cName.length - target.length) * 2);
    else {
      const tw = new Set(target.split(' ').filter((w) => w.length > 1));
      const cw = new Set(cName.split(' ').filter((w) => w.length > 1));
      let overlap = 0;
      for (const w of tw) if (cw.has(w)) overlap++;
      if (overlap > 0) score = Math.max(score, Math.round((overlap / (new Set([...tw, ...cw]).size || 1)) * 620));
    }
  }
  const wantedSeason = anikotoSeasonTag(title) ?? anikotoSeasonTag(altTitle || '');
  const candSeason = anikotoSeasonTag(cand.name) ?? anikotoSeasonTag(cand.jp);
  if (wantedSeason && candSeason && wantedSeason === candSeason) score += 220;
  else if (wantedSeason && wantedSeason > 1 && candSeason !== wantedSeason) score -= 420;
  else if (!wantedSeason && candSeason && candSeason > 1) score -= 360;
  const targetLower = tMain + ' ' + tAlt;
  for (const mod of ANIKOTO_MODS) {
    if ((cName.includes(mod) || cSlug.includes(mod)) && !targetLower.includes(mod)) score -= 320;
  }
  return score;
}
function mpDecodeStr(value) {
  return value.replace(/\\u([\dA-Fa-f]{4})|\\x([\dA-Fa-f]{2})|\\([\\'"bnfrtv0])/g, (_, u, x, esc) => {
    if (u) return String.fromCharCode(parseInt(u, 16));
    if (x) return String.fromCharCode(parseInt(x, 16));
    return ({ b: '\b', n: '\n', f: '\f', r: '\r', t: '\t', v: '\v', '0': '\0' })[esc] ?? esc;
  });
}
function mpGetScriptStrings(script) {
  const strings = [];
  let i = 0, prev = '';
  while (i < script.length) {
    const ch = script[i];
    if (ch === '/' && script[i + 1] === '/') { i = script.indexOf('\n', i + 2); if (i < 0) break; continue; }
    if (ch === '/' && script[i + 1] === '*') { i = script.indexOf('*/', i + 2); if (i < 0) break; i += 2; continue; }
    if (ch === '/' && /[=(:,[!&|?{};]/.test(prev)) {
      i++; let inClass = false;
      while (i < script.length) {
        if (script[i] === '\\') { i += 2; continue; }
        if (script[i] === '[') inClass = true;
        if (script[i] === ']') inClass = false;
        if (script[i] === '/' && !inClass) { i++; while (/[a-z]/i.test(script[i] || '')) i++; break; }
        i++;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      const q = ch; let val = ''; i++;
      while (i < script.length && script[i] !== q) {
        if (script[i] === '\\' && i + 1 < script.length) val += script[i++];
        val += script[i++];
      }
      strings.push(mpDecodeStr(val)); i++; continue;
    }
    if (ch === '`') { i++; while (i < script.length && script[i] !== '`') i += script[i] === '\\' ? 2 : 1; i++; continue; }
    if (!/\s/.test(ch)) prev = ch;
    i++;
  }
  return [...new Set(strings)];
}
function mpDecryptSource(value, script) {
  if (!value) return null;
  const encrypted = Buffer.from(value, 'base64url');
  if (!encrypted.length || encrypted.length % 16) return null;
  const values = mpGetScriptStrings(script).filter((s) => Buffer.byteLength(s) > 0 && Buffer.byteLength(s) <= 32);
  const ivs = values.filter((s) => Buffer.byteLength(s) === 16);
  for (const kv of values) {
    const key = Buffer.alloc(32); Buffer.from(kv).copy(key);
    for (const ivv of ivs) {
      try {
        const dec = crypto.createDecipheriv('aes-256-cbc', key, Buffer.from(ivv));
        const out = Buffer.concat([dec.update(encrypted), dec.final()]);
        const data = JSON.parse(out.toString('utf8'));
        const src = data?.file ?? data?.url ?? data?.sources?.file ?? data?.sources?.[0]?.file;
        if (typeof src === 'string' && src) return src;
      } catch {}
    }
  }
  return null;
}
function mpGetSigningKey(script) {
  const objectName = script.match(/\blet\s+([A-Za-z_$][\w$]*)\s*;\s*!\s*function\s*\(\)\s*\{/i)?.[1];
  const entry = script.match(/\bconst\s+[A-Za-z_$][\w$]*\s*=\s*new URLSearchParams\b/);
  if (!objectName || !entry || entry.index === undefined) return null;
  const encIdx = script.indexOf('new TextEncoder();return');
  if (encIdx < 0) return null;
  const keyVar = script.slice(encIdx, encIdx + 1600).match(/new TextEncoder\(\);return[\s\S]{0,1200}?\]\(([A-Za-z_$][\w$]*)\),\{/i)?.[1];
  if (!keyVar) return null;
  const keyExpr = script.match(new RegExp('(?:const|let|var)\\s+' + keyVar + '\\s*=\\s*(' + objectName + '\\.[A-Za-z_$][\\w$]*\\(\\d+\\))'))?.[1];
  if (!keyExpr) return null;
  try {
    const ctx = { console, decodeURI, encodeURI, Math, String, Array, Object, RegExp, Error, SyntaxError };
    ctx.globalThis = ctx;
    vm.runInNewContext(script.slice(0, entry.index) + ';globalThis.__mpKey=' + keyExpr + ';', ctx, { timeout: 3000 });
    return typeof ctx.__mpKey === 'string' ? ctx.__mpKey : null;
  } catch { return null; }
}
function mpSignUrl(value, signingKey) {
  if (!value || !signingKey || /[?&]token=/i.test(value)) return value;
  const m = String(value).match(/\/([a-f0-9]{32})\/([a-f0-9]{32})\//i);
  if (!m) return value;
  const payload = (Math.floor(Date.now() / 1000) + 90) + '|' + m[1].toLowerCase() + '/' + m[2].toLowerCase();
  const sig = crypto.createHmac('sha256', signingKey).update(payload).digest('base64url');
  const ep = new URL(value);
  ep.searchParams.set('token', Buffer.from(payload).toString('base64url') + '.' + sig);
  return ep.href;
}
async function mpExtractDetails(embedUrl) {
  const pageUrl = new URL(embedUrl);
  const pageHtml = await fetchText(pageUrl.href, { Referer: ANIKOTO_BASE + '/' }, 7500);
  const fileId = pageHtml.match(/data-id=["']([^"']+)["']/i)?.[1];
  if (!fileId) return null;
  const scriptUrls = [...pageHtml.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map((m) => new URL(m[1], pageUrl).href);
  const scripts = (await Promise.all(scriptUrls.map(async (u) => {
    const c = anikotoScriptCache.get(u);
    if (c && Date.now() - c.ts < 1800000) return c.text;
    try {
      const txt = await fetchText(u, { Referer: pageUrl.href }, 6500);
      anikotoScriptCache.set(u, { text: txt, ts: Date.now() });
      return txt;
    } catch { return null; }
  }))).filter(Boolean);
  const script = scripts.find((s) => /getSources/i.test(s) && /AES-CBC/i.test(s));
  const signingScript = scripts.find((s) => s.includes('[a-f0-9]{32}') && s.includes('token='));
  if (!script) return null;
  const routes = mpGetScriptStrings(script).filter((v) => /^stream\/getSources[\w/-]*$/i.test(v)).sort((a, b) => a.length - b.length);
  const legacy = routes[0] || null;
  const modern = routes.find((r) => r !== legacy && r.startsWith(legacy)) || null;
  if (!legacy && !modern) return null;
  const buildU = (rt) => { const u = new URL(rt, pageUrl.origin); u.searchParams.append('id', fileId); u.searchParams.append('id', fileId); return u.href; };
  const hdr = { Referer: pageUrl.href, 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json,*/*' };
  const [mData, lData] = await Promise.all([
    modern ? fetchText(buildU(modern), hdr, 7000).then((t) => JSON.parse(t)).catch(() => null) : null,
    legacy ? fetchText(buildU(legacy), hdr, 7000).then((t) => JSON.parse(t)).catch(() => null) : null,
  ]);
  const sk = signingScript ? mpGetSigningKey(signingScript) : null;
  const mUrl = mpSignUrl(mData?.sources?.file ?? mpDecryptSource(mData?.enc, script), sk);
  const lUrl = mpSignUrl(lData?.sources?.file ?? mpDecryptSource(lData?.enc, script), sk);
  const sources = [mUrl, lUrl].filter((u, idx, arr) => u && arr.indexOf(u) === idx);
  if (!sources.length) return null;
  const meta = mData ?? lData ?? {};
  return { origin: pageUrl.origin, sources, tracks: Array.isArray(meta.tracks) ? meta.tracks : [] };
}
const anikotoCardCache = new Map();
function isAnikotoId(id) { return typeof id === 'string' && id.startsWith('ak_') && id.length > 3; }
function anikotoSlugOf(id) { return id.startsWith('ak_') ? id.slice(3) : id; }

async function searchAnikotoCards(query) {
  const cleaned = String(query || '').replace(/[●★☆♪]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const key = cleaned.toLowerCase();
  const cached = anikotoSearchCache.get(key);
  if (cached && Date.now() - cached.ts < 600000) return cached.items;
  const html = await fetchText(ANIKOTO_BASE + '/filter?keyword=' + encodeURIComponent(cleaned), { Referer: ANIKOTO_BASE + '/' }, 7500);
  const items = [];
  const seen = new Set();
  const cardBlocks = html.split(/<div\s+class="item\b[^"]*"[^>]*>/i).slice(1);
  for (const rawBlock of cardBlocks) {
    const block = rawBlock.slice(0, 3200);
    const tm = block.match(/<a\s+class="name d-title"\s+href="(?:https?:\/\/anikototv\.[a-z]+)?\/watch\/([^"\/]+)(?:\/ep-\d+)?"[^>]*data-jp="([^"]*)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!tm || seen.has(tm[1])) continue;
    seen.add(tm[1]);
    const pm = block.match(/<img[^>]+(?:data-src|src)="([^"]+)"/i);
    const subM = block.match(/class="[^"]*\bep-status\s+sub\b[^"]*"[^>]*>(?:<[^>]+>)*\s*(\d+)/i);
    const dubM = block.match(/class="[^"]*\bep-status\s+dub\b[^"]*"[^>]*>(?:<[^>]+>)*\s*(\d+)/i);
    const cand = {
      slug: tm[1],
      jp: decodeHtmlEntities(tm[2].trim()),
      name: decodeHtmlEntities(tm[3].replace(/<[^>]*>/g, '').trim()),
      poster: pm && validateExternalMediaUrl(pm[1]) ? pm[1] : '',
      subCount: subM ? (parseInt(subM[1], 10) || 0) : 0,
      dubCount: dubM ? (parseInt(dubM[1], 10) || 0) : 0,
    };
    items.push(cand);
    anikotoCardCache.set(cand.slug, cand);
  }
  const rx = /<a\s+class="name d-title"\s+href="(?:https?:\/\/anikototv\.[a-z]+)?\/watch\/([^"\/]+)(?:\/ep-\d+)?"[^>]*data-jp="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = rx.exec(html)) !== null) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    const cand = { slug: m[1], jp: decodeHtmlEntities(m[2].trim()), name: decodeHtmlEntities(m[3].replace(/<[^>]*>/g, '').trim()), poster: '', subCount: 0, dubCount: 0 };
    items.push(cand);
    anikotoCardCache.set(cand.slug, cand);
  }
  anikotoSearchCache.set(key, { items, ts: Date.now() });
  return items;
}

async function loadAnikotoShowBySlug(slug, cacheKeyId) {
  const cached = anikotoShowCache.get(cacheKeyId);
  if (cached && Date.now() - cached.ts < 1200000) return cached.show;
  try {
    const watchHtml = await fetchText(ANIKOTO_BASE + '/watch/' + slug, { Referer: ANIKOTO_BASE + '/' }, 7500);
    const numericId = watchHtml.match(/data-id="(\d+)"/)?.[1];
    if (!numericId) return null;
    const listJson = JSON.parse(await fetchText(ANIKOTO_BASE + '/ajax/episode/list/' + numericId, { 'X-Requested-With': 'XMLHttpRequest', Referer: ANIKOTO_BASE + '/watch/' + slug }, 7500));
    const rows = [];
    for (const match of (listJson?.result || '').matchAll(/<a\s+[^>]*data-id="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)) {
      const tag = match[0];
      const g = (n) => tag.match(new RegExp('data-' + n + '="([^"]*)"'))?.[1] || '';
      const num = parseInt(g('num'), 10);
      const ids = g('ids');
      if (Number.isInteger(num) && ids) rows.push({ number: num, ids, hasSub: g('sub') === '1', hasDub: g('dub') === '1' });
    }
    if (!rows.length) return null;
    const card = anikotoCardCache.get(slug);
    const show = { slug, showId: numericId, name: card?.name || slug.replace(/-[a-z0-9]{4,6}$/i, '').replace(/-/g, ' '), episodes: rows };
    anikotoShowCache.set(cacheKeyId, { show, ts: Date.now() });
    return show;
  } catch { return null; }
}

async function findAnikotoShowForTitle(showId, title, altTitle) {
  if (isAnikotoId(showId)) return loadAnikotoShowBySlug(anikotoSlugOf(showId), showId);
  const existing = anikotoShowCache.get(showId);
  if (existing && Date.now() - existing.ts < 1200000) return existing.show;
  const queries = [title, altTitle || '', String(title || '').split(/[:\-–—]/)[0]?.trim() || '']
    .map((q) => String(q || '').replace(/[●★☆♪]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((q, i, a) => q.length >= 2 && a.indexOf(q) === i);
  const pool = new Map();
  for (const q of queries.slice(0, 3)) {
    try {
      const items = await searchAnikotoCards(q);
      for (const h of items) if (!pool.has(h.slug)) pool.set(h.slug, h);
      if (items.some((h) => anikotoScoreCandidate(h, title, altTitle) >= 950)) break;
    } catch {}
  }
  const ranked = [...pool.values()].map((c) => ({ cand: c, score: anikotoScoreCandidate(c, title, altTitle) }))
    .filter((x) => x.score >= 380).sort((a, b) => b.score - a.score).slice(0, 3);
  for (const { cand } of ranked) {
    const show = await loadAnikotoShowBySlug(cand.slug, showId);
    if (show) return show;
  }
  return null;
}

async function lookupAnikotoEpisodesByTitle(showId, title, altTitle) {
  try {
    const show = await findAnikotoShowForTitle(showId, title, altTitle);
    if (!show || !show.episodes.length) return { sub: [], dub: [] };
    const sub = show.episodes.filter((e) => e.hasSub).map((e) => String(e.number));
    const dub = show.episodes.filter((e) => e.hasDub).map((e) => String(e.number));
    return { sub: sub.length ? sub : show.episodes.map((e) => String(e.number)), dub };
  } catch { return { sub: [], dub: [] }; }
}

async function resolveViaAnikoto(showId, epNo, mode, quality, title, altTitle) {
  const epNum = Math.round(parseFloat(epNo));
  if (!Number.isFinite(epNum) || epNum <= 0) return null;
  const show = await findAnikotoShowForTitle(showId, title, altTitle);
  if (!show) return null;
  const targetEp = show.episodes.find((e) => e.number === epNum);
  if (!targetEp) return null;
  const availableModes = [];
  if (targetEp.hasSub) availableModes.push('sub');
  if (targetEp.hasDub) availableModes.push('dub');
  if ((mode === 'dub' && !targetEp.hasDub) || (mode === 'sub' && !targetEp.hasSub)) return null;
  const srvJson = JSON.parse(await fetchText(ANIKOTO_BASE + '/ajax/server/list?servers=' + encodeURIComponent(targetEp.ids), { 'X-Requested-With': 'XMLHttpRequest', Referer: ANIKOTO_BASE + '/' }, 7500));
  const serverItems = [];
  const typeRe = /<div class="type" data-type="([^"]+)">([\s\S]*?)<\/ul>\s*<\/div>/g;
  let tm;
  while ((tm = typeRe.exec(srvJson?.result || '')) !== null) {
    if (tm[1] !== mode && !(mode === 'sub' && tm[1] === 'hsub')) continue;
    for (const li of tm[2].matchAll(/<li\s+([^>]*data-link-id[^>]*)>([\s\S]*?)<\/li>/g)) {
      const lid = li[1].match(/data-link-id="([^"]+)"/)?.[1];
      if (lid) serverItems.push({ linkId: lid, name: li[2].replace(/<[^>]+>/g, '').trim(), hardsub: tm[1] === 'hsub' });
    }
  }
  serverItems.sort((a, b) => {
    const rk = (x) => (x.hardsub ? 10 : 0) + (/hd-2/i.test(x.name) ? 0 : /hd-1/i.test(x.name) ? 1 : /vidstream/i.test(x.name) ? 2 : 5);
    return rk(a) - rk(b);
  });
  let singleVariantFallback = null;
  let extraChecksAfterSingle = 0;
  for (const item of serverItems.slice(0, 4)) {
    if (singleVariantFallback && extraChecksAfterSingle >= 2) break;
    if (singleVariantFallback) extraChecksAfterSingle++;
    try {
      const resv = JSON.parse(await fetchText(ANIKOTO_BASE + '/ajax/server?get=' + encodeURIComponent(item.linkId), { 'X-Requested-With': 'XMLHttpRequest', Referer: ANIKOTO_BASE + '/' }, 7000));
      const embedUrl = String(resv?.result?.url || '').trim();
      if (!embedUrl || !/megaplay\.[^/]+\/stream\//i.test(embedUrl)) continue;
      const det = await mpExtractDetails(embedUrl);
      if (!det || !det.sources.length) continue;
      const referer = det.origin + '/';
      for (const masterUrl of det.sources) {
        if (!validateExternalMediaUrl(masterUrl)) continue;
        try {
          const masterText = await fetchText(masterUrl, { Referer: referer, Origin: det.origin, Accept: '*/*' }, 7500);
          if (!masterText.includes('#EXTM3U')) continue;
          const variants = parseMasterVariants(masterText, masterUrl);
          const availQuals = variants.map((v) => v.quality);
          const resolvedRes = (quality === 'auto' || quality === 'best')
            ? (availQuals[availQuals.length - 1] || '1080p')
            : (variants.find((v) => v.quality === String(quality).replace(/p$/i, '') + 'p')?.quality || availQuals[0] || '720p');
          const rawSubs = [];
          const subSeen = new Set();
          for (const t of det.tracks) {
            const u = String(t?.file || '').trim();
            if (!u || subSeen.has(u) || !validateExternalMediaUrl(u)) continue;
            const kind = String(t?.kind || '').toLowerCase();
            const label = String(t?.label || 'English').trim();
            if (kind === 'thumbnails' || /thumb/i.test(label)) continue;
            subSeen.add(u);
            const fw = label.toLowerCase().split(/[\s-_]/)[0] || '';
            rawSubs.push({ lang: ANIKOTO_LANG_MAP[fw] || 'en', label: label.slice(0, 48) || 'English', isDefault: Boolean(t?.default), url: u });
          }
          rawSubs.sort((a, b) => {
            const ae = (a.lang === 'en' || /english/i.test(a.label)) ? 1 : 0;
            const be = (b.lang === 'en' || /english/i.test(b.label)) ? 1 : 0;
            return (be - ae) || ((b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0));
          });
          const candidate = {
            url: masterUrl,
            rawMasterText: masterText,
            directPreferred: false,
            edgeHosts: [],
            embedUrl,
            referer,
            isHls: true,
            hasSeparateAudio: /#EXT-X-MEDIA:[^\n]*TYPE=AUDIO/i.test(masterText),
            resolution: resolvedRes,
            availableQualities: availQuals.length ? availQuals : ['360p', '720p', '1080p'],
            variants,
            subtitles: rawSubs.map((s, idx) => ({ ...s, isDefault: idx === 0 })),
            availableModes: availableModes.length ? availableModes : [mode],
            provider: 'anikoto',
          };
          if (variants.length >= 2) return candidate;
          if (!singleVariantFallback) singleVariantFallback = candidate;
        } catch {}
      }
    } catch {}
  }
  return singleVariantFallback;
}

// --- AnimeSalt (Ravok proxy-playable HLS) Resolver ---
const ANIMESALT_SITE = 'https://animesalt.cx';
const saltSlugCache = new Map();
const saltEpCache = new Map();

function saltStripSeason(title) {
  return String(title || '')
    .replace(/\b(?:the\s+)?final\s+season\b/gi, ' ')
    .replace(/\bseason\s*(?:\d+(?:st|nd|rd|th)?|one|two|three|four|five|six|[ivx]+)\b/gi, ' ')
    .replace(/\b(?:\d+(?:st|nd|rd|th)|first|second|third|fourth|fifth)\s+season\b/gi, ' ')
    .replace(/\bpart\s*(?:\d+|one|two|three|[ivx]+)\b/gi, ' ')
    .replace(/[:\-–—]+\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}
function saltExtractSeason(titles) {
  const map = { one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4, five: 5, fifth: 5, i: 1, ii: 2, iii: 3, iv: 4, v: 5 };
  for (const t of titles) {
    const m = String(t || '').match(/\bseason\s*(\d+(?:st|nd|rd|th)?|one|two|three|four|five|[ivx]+)\b/i)
      || String(t || '').match(/\b(\d+(?:st|nd|rd|th)?|first|second|third|fourth|fifth)\s+season\b/i);
    if (m) {
      const raw = m[1].toLowerCase().replace(/(?:st|nd|rd|th)$/i, '');
      if (map[raw]) return map[raw];
      if (/^\d+$/.test(raw)) return Number(raw);
    }
  }
  return 1;
}
function saltReadAttr(tag, name) {
  const m = tag.match(new RegExp('\\b' + name + '=["\']([^"\']+)["\']', 'i'));
  return m ? decodeHtmlEntities(m[1]) : '';
}
async function resolveViaAnimeSalt(showId, epNo, mode, quality, title, altTitle) {
  const epNum = Math.round(parseFloat(epNo));
  if (!Number.isFinite(epNum) || epNum <= 0) return null;
  let slug = saltSlugCache.get(showId)?.slug || '';
  if (!slug || Date.now() - (saltSlugCache.get(showId)?.ts || 0) > 3600000) {
    const baseTitle = saltStripSeason(title);
    const queries = [baseTitle, title, altTitle ? saltStripSeason(altTitle) : ''].filter((q, i, a) => q && q.length >= 2 && a.indexOf(q) === i);
    let best = { slug: '', score: 0 };
    for (const q of queries.slice(0, 2)) {
      try {
        const html = await fetchText(ANIMESALT_SITE + '/?s=' + encodeURIComponent(q), { Referer: ANIMESALT_SITE + '/' }, 7500);
        for (const m of html.matchAll(/<article\b[^>]*>[\s\S]*?<\/article>/gi)) {
          const linkTag = m[0].match(/<a\b[^>]*href=["'][^"']*\/series\/[^"']+["'][^>]*>/i)?.[0];
          if (!linkTag) continue;
          const href = saltReadAttr(linkTag, 'href');
          const sMatch = href.match(/\/series\/([^/?#]+)/);
          if (!sMatch) continue;
          const heading = m[0].match(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/i)?.[1] || '';
          const hitTitle = decodeHtmlEntities(heading.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim() || sMatch[1].replace(/-/g, ' ');
          const sc = Math.max(scoreTitleMatch(baseTitle, hitTitle), scoreTitleMatch(title, hitTitle));
          if (sc > best.score) best = { slug: sMatch[1], score: sc };
        }
        if (best.score >= 850) break;
      } catch {}
    }
    if (!best.slug || best.score < 420) return null;
    slug = best.slug;
    saltSlugCache.set(showId, { slug, ts: Date.now() });
  }
  const wantedSeason = saltExtractSeason([title, altTitle || '']);
  const epCacheKey = slug + ':s' + wantedSeason;
  let episodes = saltEpCache.get(epCacheKey)?.episodes;
  if (!episodes || Date.now() - (saltEpCache.get(epCacheKey)?.ts || 0) > 900000) {
    const seriesUrl = ANIMESALT_SITE + '/series/' + slug + '/';
    const html = await fetchText(seriesUrl, { Referer: ANIMESALT_SITE + '/' }, 8000);
    const btns = Array.from(html.matchAll(/<a\b[^>]*season-btn[^>]*>/gi)).map((m) => ({
      post: saltReadAttr(m[0], 'data-post'),
      season: Number(saltReadAttr(m[0], 'data-season') || 0),
    })).filter((b) => b.post && b.season > 0);
    const targetBtn = btns.find((b) => b.season === wantedSeason) || (wantedSeason === 1 ? btns[0] : null);
    let epHtmlSrc = html;
    if (targetBtn) {
      epHtmlSrc = await fetchText(ANIMESALT_SITE + '/wp-admin/admin-ajax.php?action=action_select_season&season=' + targetBtn.season + '&post=' + encodeURIComponent(targetBtn.post), { Referer: seriesUrl }, 7500);
    }
    episodes = [];
    const seen = new Set();
    for (const m of epHtmlSrc.matchAll(/<a\b[^>]*href=["']([^"']*\/episode\/[^"']+)["'][^>]*>/gi)) {
      let abs = '';
      try { abs = new URL(decodeHtmlEntities(m[1]), ANIMESALT_SITE).href; } catch { continue; }
      if (seen.has(abs)) continue;
      seen.add(abs);
      const nm = abs.match(/(\d+)x(\d+)\/?$/i);
      if (nm) episodes.push({ season: Number(nm[1]), number: Number(nm[2]), url: abs });
    }
    if (!targetBtn) episodes = episodes.filter((e) => e.season === wantedSeason);
    saltEpCache.set(epCacheKey, { episodes, ts: Date.now() });
  }
  const ep = episodes.find((e) => e.number === epNum);
  if (!ep) return null;
  const epHtml = await fetchText(ep.url, { Referer: ANIMESALT_SITE + '/series/' + slug + '/' }, 8000);
  const frames = [];
  for (const m of epHtml.matchAll(/<(?:iframe|frame)\b[^>]*>/gi)) {
    const raw = saltReadAttr(m[0], 'data-src') || saltReadAttr(m[0], 'src');
    if (!raw) continue;
    try {
      const u = new URL(raw, ep.url).href;
      if (!frames.includes(u)) frames.push(u);
    } catch {}
  }
  frames.sort((a, b) => (/ravok\.buzz/i.test(b) ? 1 : 0) - (/ravok\.buzz/i.test(a) ? 1 : 0));
  for (const frameUrl of frames) {
    if (!validateExternalMediaUrl(frameUrl)) continue;
    try {
      const playerHtml = await fetchText(frameUrl, { Referer: ep.url }, 7500);
      const videoId = playerHtml.match(/\bFirePlayer\(\s*["']([^"']+)["']/i)?.[1]
        || new URL(frameUrl).pathname.match(/\/video\/([^/?#]+)/i)?.[1] || '';
      if (!videoId) continue;
      const getVideoUrl = new URL('/player/index.php?data=' + encodeURIComponent(videoId) + '&do=getVideo', frameUrl).href;
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 7500);
      let rawJson = '';
      try {
        const r = await fetch(getVideoUrl, {
          method: 'POST',
          headers: {
            'User-Agent': UA,
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'X-Requested-With': 'XMLHttpRequest',
            Referer: frameUrl,
            Origin: new URL(frameUrl).origin,
          },
          body: new URLSearchParams({ hash: videoId, r: ep.url }).toString(),
          signal: ctrl.signal,
        });
        if (!r.ok) continue;
        rawJson = await r.text();
      } finally { clearTimeout(t); }
      const payload = JSON.parse(rawJson);
      const masterUrl = new URL(String(payload?.videoSource || payload?.securedLink || ''), frameUrl).href;
      if (!validateExternalMediaUrl(masterUrl)) continue;
      const masterText = await fetchText(masterUrl, { Referer: frameUrl, Origin: new URL(frameUrl).origin }, 7500);
      if (!masterText.includes('#EXTM3U')) continue;
      let hasJa = false, hasEn = false, hasAudio = false;
      for (const ln of masterText.split(/\r?\n/)) {
        const tr = ln.trim();
        if (!tr.startsWith('#EXT-X-MEDIA:') || !/TYPE=AUDIO/i.test(tr)) continue;
        hasAudio = true;
        const lg = (tr.match(/LANGUAGE="([^"]+)"/i)?.[1] || '').toLowerCase();
        const nm = (tr.match(/NAME="([^"]+)"/i)?.[1] || '').toLowerCase();
        if (/^(ja|jpn|jap)\b/.test(lg) || /\bjapanese\b/.test(nm)) hasJa = true;
        if (/^(en|eng)\b/.test(lg) || /\benglish\b/.test(nm)) hasEn = true;
      }
      if (hasAudio && ((mode === 'dub' && !hasEn) || (mode === 'sub' && !hasJa))) continue;
      const variants = parseMasterVariants(masterText, masterUrl);
      const availQuals = variants.map((v) => v.quality);
      const resolvedRes = (quality === 'auto' || quality === 'best')
        ? (availQuals[availQuals.length - 1] || '1080p')
        : (variants.find((v) => v.quality === String(quality).replace(/p$/i, '') + 'p')?.quality || availQuals[0] || '720p');
      const availableModes = [];
      if (hasJa || !hasAudio) availableModes.push('sub');
      if (hasEn) availableModes.push('dub');
      return {
        url: masterUrl,
        rawMasterText: masterText,
        directPreferred: false,
        edgeHosts: [],
        embedUrl: frameUrl,
        referer: frameUrl,
        isHls: true,
        resolution: resolvedRes,
        availableQualities: availQuals.length ? availQuals : ['360p', '480p', '720p', '1080p'],
        variants,
        subtitles: [],
        availableModes: availableModes.length ? availableModes : [mode],
        provider: 'animesalt',
      };
    } catch {}
  }
  return null;
}

// --- Animepahe API (Node.js) Adapter ---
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
async function paheFetchJson(url, timeoutMs = 15000) {
  const safe = validateExternalMediaUrl(url);
  if (!safe) throw new Error('Invalid Animepahe API URL');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const r = await fetch(safe.toString(), { headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*' }, signal: controller.signal });
    const txt = await r.text();
    if (!r.ok) throw new Error('Animepahe API HTTP ' + r.status);
    try { return JSON.parse(txt); } catch { return txt; }
  } finally { clearTimeout(timer); }
}
async function searchAnimepaheApi(query) {
  if (!ANIMEPAHE_API_URL) return [];
  const q = String(query || '').replace(/[●★☆♪]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!q) return [];
  const key = q.toLowerCase();
  const c = paheSearchCache.get(key);
  if (c && Date.now() - c.ts < 600000) return c.items;
  const json = await paheFetchJson(ANIMEPAHE_API_URL + '/search?q=' + encodeURIComponent(q), 14000);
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
async function getAnimepaheEpisodesApi(animeSession) {
  const c = paheEpCache.get(animeSession);
  if (c && Date.now() - c.ts < 900000) return c.items;
  const parseRows = (j) => paheExtractArr(j, ['data', 'episodes', 'results', 'items']).map((r) => ({
    episode: String(r.episode ?? r.number ?? r.ep ?? '').trim(),
    session: String(r.session || r.episode_session || r.id || '').trim(),
    title: String(r.title || ''),
    snapshot: String(r.snapshot || r.thumbnail || '').trim(),
    audio: /eng|dub/i.test(String(r.audio || 'jpn')) ? 'dub' : 'sub',
  })).filter((e) => e.episode && e.session);
  const first = await paheFetchJson(ANIMEPAHE_API_URL + '/episodes?session=' + encodeURIComponent(animeSession), 16000);
  const all = parseRows(first);
  const lastPage = Number(first?.last_page || first?.total_pages || 1);
  const curPage = Number(first?.current_page || first?.page || 1);
  if (Number.isFinite(lastPage) && lastPage > curPage && all.length) {
    const pages = [];
    for (let p = curPage + 1; p <= Math.min(lastPage, 12); p++) pages.push(p);
    const extra = await Promise.all(pages.map((p) => paheFetchJson(ANIMEPAHE_API_URL + '/episodes?session=' + encodeURIComponent(animeSession) + '&page=' + p, 14000).then(parseRows).catch(() => [])));
    for (const l of extra) all.push(...l);
  }
  const seen = new Set();
  const deduped = all.filter((e) => { if (seen.has(e.episode)) return false; seen.add(e.episode); return true; });
  deduped.sort((a, b) => (parseFloat(a.episode) || 0) - (parseFloat(b.episode) || 0));
  if (deduped.length) paheEpCache.set(animeSession, { items: deduped, ts: Date.now() });
  return deduped;
}
async function resolveViaAnimepaheApi(showId, epNo, mode, quality, title, altTitle) {
  if (!ANIMEPAHE_API_URL) return null;
  let animeSession = isPaheId(showId) ? paheSessionOf(showId) : '';
  if (!animeSession) {
    const cm = paheMatchCache.get(showId);
    if (cm && Date.now() - cm.ts < 3600000) animeSession = cm.session;
    else {
      const queries = [title];
      if (altTitle && altTitle !== title) queries.push(altTitle);
      const shortT = title.split(/[:\-–—]/)[0]?.trim();
      if (shortT && shortT.length >= 3 && !queries.includes(shortT)) queries.push(shortT);
      let hits = [];
      for (const q of queries) {
        try { const f = await searchAnimepaheApi(q); if (f.length) { hits = f; break; } } catch {}
      }
      if (!hits.length) return null;
      hits.sort((a, b) => Math.max(scoreTitleMatch(title, b.title), altTitle ? scoreTitleMatch(altTitle, b.title) : 0)
        - Math.max(scoreTitleMatch(title, a.title), altTitle ? scoreTitleMatch(altTitle, a.title) : 0));
      animeSession = hits[0].session;
      paheMatchCache.set(showId, { session: animeSession, ts: Date.now() });
    }
  }
  const eps = await getAnimepaheEpisodesApi(animeSession);
  if (!eps.length) return null;
  const epF = parseFloat(epNo);
  const ep = eps.find((e) => e.episode === epNo) || eps.find((e) => parseFloat(e.episode) === epF) || eps[Math.max(0, Math.min(eps.length - 1, Math.round(epF) - 1))];
  if (!ep) return null;

  const srcKey = animeSession + ':' + ep.session;
  let sources = paheSrcCache.get(srcKey)?.items;
  if (!sources || Date.now() - (paheSrcCache.get(srcKey)?.ts || 0) >= 900000) {
    const sj = await paheFetchJson(ANIMEPAHE_API_URL + '/sources?anime_session=' + encodeURIComponent(animeSession) + '&episode_session=' + encodeURIComponent(ep.session), 16000);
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
  const availableModes = [];
  if (subs.length) availableModes.push('sub');
  if (dubs.length) availableModes.push('dub');
  const pool = mode === 'dub' ? (dubs.length ? dubs : subs) : (subs.length ? subs : dubs);
  const byRes = new Map();
  for (const s of pool) if (!byRes.has(s.resolution)) byRes.set(s.resolution, s);
  const uniq = Array.from(byRes.values()).sort((a, b) => a.resolution - b.resolution);
  let chosen = uniq[uniq.length - 1];
  if (quality === 'worst') chosen = uniq[0];
  else if (quality !== 'auto' && quality !== 'best') {
    const wh = parseInt(String(quality).replace(/p$/i, ''), 10);
    if (Number.isFinite(wh) && wh > 0) {
      const exact = uniq.find((s) => s.resolution === wh);
      if (exact) chosen = exact;
      else { const under = uniq.filter((s) => s.resolution <= wh); chosen = under.length ? under[under.length - 1] : uniq[0]; }
    }
  }
  let m3u8 = paheM3u8Cache.get(chosen.kwikUrl)?.url || '';
  if (!m3u8 || Date.now() - (paheM3u8Cache.get(chosen.kwikUrl)?.ts || 0) >= 900000) {
    const mj = await paheFetchJson(ANIMEPAHE_API_URL + '/m3u8?url=' + encodeURIComponent(chosen.kwikUrl), 18000);
    m3u8 = typeof mj === 'string' ? mj.trim() : String(mj?.m3u8 || mj?.m3u8_url || mj?.url || mj?.stream || mj?.source || mj?.data?.m3u8 || mj?.data?.url || mj?.proxy_url || '').trim();
    if (m3u8.startsWith('/')) m3u8 = ANIMEPAHE_API_URL + m3u8;
    if (m3u8 && validateExternalMediaUrl(m3u8)) paheM3u8Cache.set(chosen.kwikUrl, { url: m3u8, ts: Date.now() });
  }
  if (!m3u8 || !validateExternalMediaUrl(m3u8)) return null;
  const proxied = m3u8.startsWith(ANIMEPAHE_API_URL + '/proxy') ? m3u8 : (ANIMEPAHE_API_URL + '/proxy?url=' + encodeURIComponent(m3u8));
  let streamUrl = m3u8;
  let streamReferer = 'https://kwik.cx/';
  let rawMasterText = '';
  try {
    const t = await fetchText(proxied, { Referer: ANIMEPAHE_API_URL + '/' }, 10000);
    if (t.includes('#EXTM3U')) {
      rawMasterText = t;
      streamUrl = proxied;
      streamReferer = ANIMEPAHE_API_URL + '/';
    }
  } catch {}
  if (!rawMasterText) {
    try {
      const t2 = await fetchText(m3u8, { Referer: 'https://kwik.cx/', Origin: 'https://kwik.cx' }, 10000);
      if (t2.includes('#EXTM3U')) {
        rawMasterText = t2;
        streamUrl = m3u8;
        streamReferer = 'https://kwik.cx/';
      }
    } catch {}
  }
  return {
    url: streamUrl,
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
    hardsubbed: chosen.audio === 'sub',
    availableModes: availableModes.length ? availableModes : [mode],
    provider: 'animepahe',
  };
}

async function resolvePlayableStream(showId, epNo, mode, quality, skipAnikoto) {
  const baseKey = showId + ':' + epNo + ':' + mode;
  const exactKey = baseKey + ':' + quality;
  if (!skipAnikoto) {
    const cachedExact = streamCache.get(exactKey);
    if (cachedExact && Date.now() - cachedExact.ts < 900000) return cachedExact.result;
    if (!ANIMEPAHE_API_URL) {
      const cached = streamCache.get(baseKey);
      if (cached && Date.now() - cached.ts < 900000) {
        const r = cached.result;
        const availQuals = r.variants.map((v) => v.quality);
        const resolvedRes = (quality === 'auto' || quality === 'best')
          ? (availQuals[availQuals.length - 1] || r.resolution)
          : (r.variants.find((v) => v.quality === String(quality).replace(/p$/i, '') + 'p')?.quality || availQuals[0] || r.resolution);
        return { ...r, resolution: resolvedRes };
      }
    }
  }

  let title = showId;
  let altTitle = '';
  if (isPaheId(showId)) {
    title = paheShowMeta.get(paheSessionOf(showId))?.title || showId;
  } else if (isAnikotoId(showId)) {
    const slug = anikotoSlugOf(showId);
    title = anikotoCardCache.get(slug)?.name || anikotoShowCache.get(showId)?.show?.name || slug.replace(/-[a-z0-9]{4,6}$/i, '').replace(/-/g, ' ');
  } else {
    const details = await getAnimeBaseDetails(showId).catch(() => null);
    title = details?.title || showId;
    altTitle = details?.native_title || details?.title_english || '';
  }

  if (ANIMEPAHE_API_URL) {
    try {
      const paheRes = await resolveViaAnimepaheApi(showId, epNo, mode, quality, title, altTitle);
      if (paheRes) {
        streamCache.set(exactKey, { result: paheRes, ts: Date.now() });
        return paheRes;
      }
    } catch {}
  }

  if (!skipAnikoto) {
    try {
      const anikotoRes = await resolveViaAnikoto(showId, epNo, mode, quality, title, altTitle);
      if (anikotoRes) {
        streamCache.set(baseKey, { result: anikotoRes, ts: Date.now() });
        return anikotoRes;
      }
    } catch {}
  }

  async function resolveViaHiAnimeZoko() {
    const hit = await findHiAnimeMatch(showId, title, altTitle);
    if (!hit) return null;
    const episodes = await fetchHiAnimeEpisodes(hit.numId);
    const epFloat = parseFloat(epNo);
    const matchedEp = episodes.find((e) => e.epNo === epNo)
      || episodes.find((e) => parseFloat(e.epNo) === epFloat)
      || episodes[Math.max(0, Math.min(episodes.length - 1, Math.round(epFloat) - 1))];
    if (!matchedEp) return null;

    const serversRaw = await fetchText(HIANIME_BASE + '/api/theme/episode/servers?episodeId=' + matchedEp.epId, { Referer: HIANIME_BASE + '/' }, 7500);
    const serversHtml = serversRaw.replace(/\\"/g, '"').replace(/\\\//g, '/');
    const getHash = (kind) => {
      const r1 = new RegExp('data-type="' + kind + '"[^>]*data-server-name="ZokoAnime"[^>]*data-hash="([^"]+)"');
      const r2 = new RegExp('data-server-name="ZokoAnime"[^>]*data-type="' + kind + '"[^>]*data-hash="([^"]+)"');
      const m = serversHtml.match(r1) || serversHtml.match(r2);
      return m ? m[1] : null;
    };
    const subHash = getHash('sub');
    const dubHash = getHash('dub');
    const availableModes = [];
    if (subHash) availableModes.push('sub');
    if (dubHash) availableModes.push('dub');
    const chosenHash = mode === 'dub' ? dubHash : (subHash || dubHash);
    if (!chosenHash) return null;

    const embedUrl = Buffer.from(chosenHash, 'base64').toString('utf8').trim();
    const safeEmbed = validateExternalMediaUrl(embedUrl);
    if (!safeEmbed) return null;
    const embedHtml = await fetchText(safeEmbed.toString(), { Referer: HIANIME_BASE + '/' }, 7500);
    const blobMatch = embedHtml.match(/window\.__P="([^"]+)"/);
    if (!blobMatch) return null;

    const decoded = decodeZokoBlob(blobMatch[1]);
    const masterUrl = typeof decoded?.src === 'string' ? decoded.src.trim() : '';
    if (!masterUrl || !validateExternalMediaUrl(masterUrl)) return null;
    const referer = safeEmbed.origin + '/';

    const edgeHosts = [];
    const pushEdge = (c) => {
      if (typeof c !== 'string' || !c.trim()) return;
      const raw = c.trim().startsWith('http') ? c.trim() : ('https://' + c.trim());
      const safe = validateExternalMediaUrl(raw);
      if (safe && !edgeHosts.includes(safe.origin)) edgeHosts.push(safe.origin);
    };
    if (Array.isArray(decoded?.edges)) {
      for (const e of decoded.edges) pushEdge(typeof e === 'string' ? e : (e?.base || e?.url || e?.host));
    } else if (decoded?.edges && typeof decoded.edges === 'object') {
      if (Array.isArray(decoded.edges.hosts)) {
        for (const h of decoded.edges.hosts) pushEdge(typeof h === 'string' ? h : (h?.base || h?.url || h?.host));
      }
      if (Array.isArray(decoded.edges.known)) {
        for (const k of decoded.edges.known) pushEdge(k);
      }
    }
    pushEdge(masterUrl);

    let variants = [];
    let rawMasterText = '';
    try {
      const masterText = await fetchText(masterUrl, { Referer: referer }, 3500);
      if (masterText.includes('#EXTM3U')) {
        rawMasterText = masterText;
        variants = parseMasterVariants(masterText, masterUrl);
      }
    } catch {}

    const rawSubList = Array.isArray(decoded?.subtitles) ? decoded.subtitles
      : Array.isArray(decoded?.tracks) ? decoded.tracks
      : Array.isArray(decoded?.subs) ? decoded.subs : [];

    const rawSubs = rawSubList
      .filter((s) => {
        if (!s) return false;
        const src = typeof s.src === 'string' ? s.src : typeof s.file === 'string' ? s.file : '';
        if (!src || !validateExternalMediaUrl(src)) return false;
        const kind = String(s.kind || '').toLowerCase();
        const lbl = String(s.label || '').toLowerCase();
        return kind !== 'thumbnails' && !lbl.includes('thumb');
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
    const availQuals = variants.map((v) => v.quality);
    const resolvedRes = (quality === 'auto' || quality === 'best')
      ? (availQuals[availQuals.length - 1] || 'Auto')
      : (variants.find((v) => v.quality === String(quality).replace(/p$/i, '') + 'p')?.quality || availQuals[0] || quality);

    return {
      url: masterUrl,
      rawMasterText,
      directPreferred: true,
      edgeHosts,
      embedUrl: safeEmbed.toString(),
      referer,
      isHls: true,
      resolution: resolvedRes,
      availableQualities: availQuals.length ? availQuals : ['360p', '720p', '1080p'],
      variants,
      subtitles,
      availableModes,
      provider: 'zokoanime',
    };
  }

  if (mode === 'dub') {
    // Race AnimeSalt + HiAnime/Zoko in parallel for maximum fastest English Dub coverage
    const [saltSettled, zokoSettled] = await Promise.allSettled([
      resolveViaAnimeSalt(showId, epNo, 'dub', quality, title, altTitle),
      resolveViaHiAnimeZoko(),
    ]);
    const saltDub = saltSettled.status === 'fulfilled' ? saltSettled.value : null;
    const zokoDub = zokoSettled.status === 'fulfilled' ? zokoSettled.value : null;
    const bestDub = saltDub || zokoDub;
    if (bestDub) {
      streamCache.set(baseKey, { result: bestDub, ts: Date.now() });
      return bestDub;
    }
    return null;
  }

  const zokoRes = await resolveViaHiAnimeZoko().catch(() => null);
  if (zokoRes) {
    streamCache.set(baseKey, { result: zokoRes, ts: Date.now() });
    return zokoRes;
  }
  const saltSub = await resolveViaAnimeSalt(showId, epNo, 'sub', quality, title, altTitle).catch(() => null);
  if (saltSub) {
    streamCache.set(baseKey, { result: saltSub, ts: Date.now() });
    return saltSub;
  }
  return null;
}

// --- API Routes ---
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', app: 'AeroPahe', source: ANIMEPAHE_API_URL ? 'animepahe' : (WORKER_URL ? 'worker' : 'direct') });
});

app.get('/api/recent', async (req, res) => {
  const page = Math.max(1, Math.min(20, parseInt(String(req.query.page || '1'), 10) || 1));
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
  const page = Math.max(1, Math.min(20, parseInt(String(req.query.page || '1'), 10) || 1));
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
  const page = Math.max(1, Math.min(20, parseInt(String(req.query.page || '1'), 10) || 1));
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
  if (!q) return res.status(400).json({ error: 'Search query required' });
  try {
    if (ANIMEPAHE_API_URL) {
      try {
        const hits = await searchAnimepaheApi(q);
        if (hits.length) {
          return res.json({
            data: hits.map((it) => ({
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
            })),
            source: 'animepahe',
          });
        }
      } catch {}
    }
    const [catRes, akRes] = await Promise.allSettled([
      getCatalogPage({ sortBy: 'Top', query: q, page: 1, limit: 30 }),
      searchAnikotoCards(q),
    ]);
    const baseItems = catRes.status === 'fulfilled' ? (catRes.value.items || []) : [];
    const seenNorm = new Set(baseItems.map((it) => String(it.title || '').toLowerCase().replace(/[^a-z0-9]/g, '')));
    const akItems = (akRes.status === 'fulfilled' ? akRes.value : [])
      .filter((c) => {
        const k = String(c.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        if (!k || seenNorm.has(k)) return false;
        seenNorm.add(k);
        return true;
      })
      .slice(0, 14)
      .map((c) => ({
        id: 'ak_' + c.slug,
        title: c.name,
        native_title: c.jp || c.name,
        thumbnail_url: c.poster || '',
        banner_url: '',
        episodes_sub: c.subCount || 0,
        episodes_dub: c.dubCount || 0,
        latest_episode: c.subCount ? String(c.subCount) : '',
        score: null,
        status: '',
        type: 'TV',
        season: null,
        genres: [],
      }));
    res.json({ data: [...baseItems, ...akItems] });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/anime/:id', async (req, res) => {
  const { id } = req.params;
  if (!VALID_ID.test(id)) return res.status(400).json({ error: 'Invalid anime ID' });
  const fastMode = req.query.fast === '1' || req.query.fast === 'true';
  const qTitle = String(req.query.title || '').trim().slice(0, 180);
  try {
    if (isPaheId(id) && ANIMEPAHE_API_URL) {
      const sess = paheSessionOf(id);
      const meta = paheShowMeta.get(sess);
      const eps = await getAnimepaheEpisodesApi(sess).catch(() => []);
      const epList = eps.map((e) => e.episode);
      const title = meta?.title || ('Anime (' + sess.slice(0, 8) + ')');
      const en = meta?.title ? (fastMode ? (enrichFromAniList(title, '').catch(() => null), anilistMetaCache.get(title.toLowerCase())?.data) : await Promise.race([enrichFromAniList(title, '').catch(() => null), new Promise((r) => setTimeout(() => r(null), 2200))])) : null;
      res.setHeader('Cache-Control', 'public, max-age=120');
      return res.json({
        id, title, title_english: title, native_title: '',
        thumbnail_url: meta?.poster || eps[0]?.snapshot || en?.thumbnail_url || '',
        banner_url: en?.banner_url || '',
        synopsis: en?.synopsis || '',
        status: meta?.status || 'Unknown', type: meta?.type || 'TV',
        score: meta?.score ?? null,
        season: meta?.year ? { quarter: meta.season || undefined, year: meta.year } : null,
        genres: [], studios: [], duration_min: null,
        episodes_sub: epList.length || meta?.episodes || 0,
        episodes_dub: 0,
        episodes_sub_list: epList,
        episodes_dub_list: epList,
        relations: en?.relations || [],
        recommendations: en?.recommendations || [],
        enrichment_pending: !en && Boolean(meta?.title),
      });
    }
    if (isAnikotoId(id)) {
      const slug = anikotoSlugOf(id);
      const card = anikotoCardCache.get(slug);
      const show = await loadAnikotoShowBySlug(slug, id);
      if (!show && !card) return res.status(404).json({ error: 'Anime not found' });
      const title = show?.name || card?.name || slug.replace(/-[a-z0-9]{4,6}$/i, '').replace(/-/g, ' ');
      const subList = show ? show.episodes.filter((e) => e.hasSub).map((e) => String(e.number)) : [];
      const dubList = show ? show.episodes.filter((e) => e.hasDub).map((e) => String(e.number)) : [];
      const effSub = subList.length ? subList : (show ? show.episodes.map((e) => String(e.number)) : []);
      const en = fastMode ? (enrichFromAniList(title, card?.jp || '').catch(() => null), anilistMetaCache.get(title.toLowerCase())?.data) : await Promise.race([enrichFromAniList(title, card?.jp || '').catch(() => null), new Promise((r) => setTimeout(() => r(null), 2000))]);
      res.setHeader('Cache-Control', 'public, max-age=120');
      return res.json({
        id, title, title_english: title, native_title: card?.jp || '',
        thumbnail_url: card?.poster || en?.thumbnail_url || '',
        banner_url: en?.banner_url || '',
        synopsis: en?.synopsis || '',
        status: 'Finished Airing', type: 'TV', score: null, season: null,
        genres: [], studios: [], duration_min: null,
        episodes_sub: effSub.length, episodes_dub: dubList.length,
        episodes_sub_list: effSub, episodes_dub_list: dubList,
        relations: en?.relations || [], recommendations: en?.recommendations || [],
        enrichment_pending: !en,
      });
    }
    let d = await getAnimeDetails(id, fastMode);
    if (!d && qTitle) {
      const akEps = await lookupAnikotoEpisodesByTitle(id, qTitle);
      if (akEps.sub.length || akEps.dub.length) {
        d = {
          id, title: qTitle, title_english: qTitle, native_title: '',
          thumbnail_url: '', banner_url: '', synopsis: '', status: 'Releasing',
          type: 'TV', score: null, season: null, genres: [], studios: [],
          duration_min: null, episodes_sub: akEps.sub.length, episodes_dub: akEps.dub.length,
          episodes_sub_list: akEps.sub, episodes_dub_list: akEps.dub,
          relations: [], recommendations: [], enrichment_pending: true,
        };
      }
    }
    if (!d) return res.status(404).json({ error: 'Anime not found' });
    if ((!d.episodes_sub_list || !d.episodes_sub_list.length) || (!d.episodes_dub_list || !d.episodes_dub_list.length)) {
      const akEps = await lookupAnikotoEpisodesByTitle(id, d.title, d.title_english || d.native_title);
      if ((!d.episodes_sub_list || !d.episodes_sub_list.length) && akEps.sub.length) {
        d.episodes_sub_list = akEps.sub;
        d.episodes_sub = Math.max(d.episodes_sub || 0, akEps.sub.length);
      }
      if ((!d.episodes_dub_list || !d.episodes_dub_list.length) && akEps.dub.length) {
        d.episodes_dub_list = akEps.dub;
        d.episodes_dub = Math.max(d.episodes_dub || 0, akEps.dub.length);
      }
    }
    const { _subList, _dubList, ...clean } = d;
    res.setHeader('Cache-Control', 'public, max-age=120');
    res.json(clean);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/anime/:id/related', async (req, res) => {
  const { id } = req.params;
  if (!VALID_ID.test(id)) return res.status(400).json({ error: 'Invalid anime ID' });
  const qTitle = String(req.query.title || '').trim()
    || (isPaheId(id) ? (paheShowMeta.get(paheSessionOf(id))?.title || '') : '')
    || (isAnikotoId(id) ? (anikotoCardCache.get(anikotoSlugOf(id))?.name || '') : '');
  try {
    let enriched = null;
    if (qTitle) {
      enriched = await enrichFromAniList(qTitle, '').catch(() => null);
    } else {
      const base = await getAnimeBaseDetails(id).catch(() => null);
      if (base) enriched = await enrichFromAniList(base.title, base.title_english).catch(() => null);
    }
    res.setHeader('Cache-Control', 'public, max-age=600');
    res.json(enriched || { relations: [], recommendations: [] });
  } catch { res.json({ relations: [], recommendations: [] }); }
});

app.get('/api/episodes/:id', async (req, res) => {
  const { id } = req.params;
  if (!VALID_ID.test(id)) return res.status(400).json({ error: 'Invalid anime ID' });
  const mode = cleanMode(req.query.mode);
  const qTitle = String(req.query.title || '').trim().slice(0, 180);
  try {
    if (isPaheId(id) && ANIMEPAHE_API_URL) {
      const eps = await getAnimepaheEpisodesApi(paheSessionOf(id));
      res.setHeader('Cache-Control', 'public, max-age=120');
      return res.json({ mode, episodes: eps.map((e) => e.episode) });
    }
    if (isAnikotoId(id)) {
      const show = await loadAnikotoShowBySlug(anikotoSlugOf(id), id);
      const raw = show ? show.episodes.filter((e) => mode === 'dub' ? e.hasDub : e.hasSub).map((e) => String(e.number)) : [];
      const fallback = (!raw.length && mode === 'sub' && show) ? show.episodes.map((e) => String(e.number)) : raw;
      res.setHeader('Cache-Control', 'public, max-age=120');
      return res.json({ mode, episodes: fallback });
    }
    const d = await getAnimeBaseDetails(id).catch(() => null);
    const raw = d ? (mode === 'dub' ? (d._dubList || d.episodes_dub_list || []) : (d._subList || d.episodes_sub_list || [])) : [];
    let episodes = raw.map(String).sort((a, b) => parseFloat(a) - parseFloat(b));
    if (!episodes.length && (d?.title || qTitle)) {
      const akEps = await lookupAnikotoEpisodesByTitle(id, d?.title || qTitle, d?.title_english || d?.native_title);
      episodes = mode === 'dub' ? akEps.dub : akEps.sub;
    }
    if (!d && !episodes.length) return res.status(404).json({ error: 'Anime not found' });
    res.setHeader('Cache-Control', 'public, max-age=120');
    res.json({ mode, episodes });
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
  if (!VALID_ID.test(showId) || !VALID_EP.test(epNo)) {
    return res.status(400).json({ error: 'Valid show_id and ep_no required' });
  }
  try {
    const resolved = await resolvePlayableStream(showId, epNo, mode, quality);
    if (!resolved) return res.status(404).json({ error: 'No playable stream found for this episode.' });
    const qs = new URLSearchParams({ show_id: showId, ep_no: epNo, mode, quality });
    const masterQs = new URLSearchParams({ show_id: showId, ep_no: epNo, mode, quality: 'auto' });
    const baseVariants = resolved.variants.map((v) => ({
      quality: v.quality,
      height: v.height,
      bandwidth: v.bandwidth,
      estimated_mbps: v.estimatedMbps,
      estimated_mb_per_min: v.estimatedMbPerMin,
      proxy_url: '/api/hls/playlist.m3u8?' + new URLSearchParams({ show_id: showId, ep_no: epNo, mode, quality: String(v.height || v.quality) }).toString(),
    }));
    const canSynthesize = HAS_FFMPEG && !resolved.hasSeparateAudio && baseVariants.length > 0;
    const minBaseH = canSynthesize ? Math.min(...baseVariants.map((v) => v.height || 0).filter((h) => h > 0), 9999) : 0;
    const synthList = [];
    if (canSynthesize && minBaseH > 400 && !baseVariants.some((v) => v.height > 0 && v.height <= 400)) {
      synthList.push({
        quality: '360p',
        height: 360,
        bandwidth: 380000,
        estimated_mbps: 0.38,
        estimated_mb_per_min: 2.7,
        proxy_url: '/api/hls/playlist.m3u8?' + new URLSearchParams({ show_id: showId, ep_no: epNo, mode, quality: '360' }).toString(),
      });
    }
    if (canSynthesize && minBaseH > 540 && !baseVariants.some((v) => v.height > 400 && v.height <= 540)) {
      synthList.push({
        quality: '480p',
        height: 480,
        bandwidth: 520000,
        estimated_mbps: 0.52,
        estimated_mb_per_min: 3.5,
        proxy_url: '/api/hls/playlist.m3u8?' + new URLSearchParams({ show_id: showId, ep_no: epNo, mode, quality: '480' }).toString(),
      });
    }
    const outVariants = [...synthList, ...baseVariants];
    const synthQLabels = synthList.map((v) => v.quality);
    const outQualities = synthQLabels.length
      ? [...synthQLabels, ...resolved.availableQualities.filter((q) => !synthQLabels.includes(q))]
      : resolved.availableQualities;
    res.json({
      episode_url: resolved.url,
      play_url: '/api/hls/playlist.m3u8?' + qs.toString(),
      master_play_url: '/api/hls/playlist.m3u8?' + masterQs.toString(),
      direct_preferred: Boolean(resolved.directPreferred),
      edge_hosts: resolved.edgeHosts || [],
      embed_url: resolved.embedUrl || '',
      mode,
      available_modes: resolved.availableModes,
      resolution: resolved.resolution,
      is_hls: true,
      has_separate_audio: Boolean(resolved.hasSeparateAudio),
      available_qualities: outQualities,
      variants: outVariants,
      subtitles: resolved.subtitles.map((s) => ({
        lang: s.lang,
        label: s.label,
        is_default: s.isDefault,
        proxy_url: buildSignedProxyUrl('/api/hls/subs.vtt', s.url, resolved.referer),
        direct_url: s.url,
      })),
      source: resolved.provider,
    });
  } catch (e) { res.status(502).json({ error: e.message }); }
});

app.get('/api/hls/playlist.m3u8', async (req, res) => {
  const showId = String(req.query.show_id || '');
  const epNo = String(req.query.ep_no || '');
  const mode = cleanMode(req.query.mode);
  const quality = cleanQuality(req.query.quality);
  if (!VALID_ID.test(showId) || !VALID_EP.test(epNo)) return res.status(400).json({ error: 'Invalid params' });
  try {
    const resolved = await resolvePlayableStream(showId, epNo, mode, quality);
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
        rawText = await up.text();
        baseUrl = up.url || baseUrl;
        if (rawText.includes('#EXTM3U')) manifestCache.set(safeUrl.toString(), { text: rawText, finalUrl: baseUrl, ts: Date.now() });
      }
    }
    const rewritten = rewriteM3u8Playlist(rawText, baseUrl, resolved.referer, quality, mode, {
      injectTranscodeTiers: HAS_FFMPEG,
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
  const tr = String(req.query.tr || '');
  if (!verifyProxyParams(target, referer, sig, tr || undefined)) return res.status(403).json({ error: 'Invalid signature' });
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
      rawText = await up.text();
      baseUrl = up.url || targetStr;
      if (rawText.includes('#EXTM3U')) manifestCache.set(targetStr, { text: rawText, finalUrl: baseUrl, ts: Date.now() });
    }
    const transcodeHeight = (HAS_FFMPEG && (tr === '360' || tr === '480')) ? Number(tr) : undefined;
    const rewritten = rewriteM3u8Playlist(rawText, baseUrl, referer, undefined, undefined, {
      transcodeHeight,
      onSegments: (segs) => registerSegLookahead(segs),
    });
    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=180');
    res.send(rewritten);
  } catch (e) { res.status(502).json({ error: e.message }); }
});

// Bounded 32 MB hot-segment LRU cache (90s TTL) + 2-segment lookahead prefetch + inflight dedup
const segHotCache = new Map();
let segHotBytes = 0;
const SEG_HOT_MAX_BYTES = 32 * 1024 * 1024;
const SEG_HOT_TTL = 90000;
const segLookaheadMap = new Map();
const segInflightMap = new Map();
const activeLookaheadKeys = new Set();

function makeSegCacheKey(url, tr) {
  return tr ? (url + '|tr=' + tr) : url;
}

function putSegHot(key, buf, contentType) {
  if (buf.length === 0 || buf.length > 4 * 1024 * 1024) return;
  const old = segHotCache.get(key);
  if (old) { segHotBytes -= old.buf.length; segHotCache.delete(key); }
  while (segHotBytes + buf.length > SEG_HOT_MAX_BYTES && segHotCache.size > 0) {
    const firstKey = segHotCache.keys().next().value;
    const evicted = segHotCache.get(firstKey);
    if (evicted) segHotBytes -= evicted.buf.length;
    segHotCache.delete(firstKey);
  }
  segHotCache.set(key, { buf, contentType, ts: Date.now() });
  segHotBytes += buf.length;
}

function registerSegLookahead(segs) {
  if (!segs || segs.length < 2) return;
  for (let i = 0; i < segs.length - 1; i++) {
    const key = makeSegCacheKey(segs[i].url, segs[i].tr);
    if (segLookaheadMap.size > 1400) {
      const oldest = segLookaheadMap.keys().next().value;
      if (oldest !== undefined) segLookaheadMap.delete(oldest);
    }
    segLookaheadMap.set(key, segs.slice(i + 1, i + 3));
  }
}

function stripTsFakePrefix(buf) {
  if (buf.length < 376 || (buf[0] === 0x47 && buf[188] === 0x47)) return buf;
  const lim = Math.min(buf.length - 376, 4096);
  for (let k = 1; k < lim; k++) {
    if (buf[k] === 0x47 && buf[k + 188] === 0x47) return buf.subarray(k);
  }
  return buf;
}

let activeTranscodes = 0;
const transcodeWaiters = [];
async function acquireTranscodeSlot() {
  if (activeTranscodes < 2) { activeTranscodes++; return; }
  await new Promise((resolve) => transcodeWaiters.push(resolve));
  activeTranscodes++;
}
function releaseTranscodeSlot() {
  activeTranscodes = Math.max(0, activeTranscodes - 1);
  const next = transcodeWaiters.shift();
  if (next) next();
}

async function transcodeTsSegment(inputBuf, height) {
  if (!HAS_FFMPEG || inputBuf.length < 188) return inputBuf;
  await acquireTranscodeSlot();
  const runId = crypto.randomBytes(6).toString('hex');
  const inFile = path.join(os.tmpdir(), 'aero_tr_in_' + runId + '.ts');
  const outFile = path.join(os.tmpdir(), 'aero_tr_out_' + runId + '.ts');
  try {
    await fs.promises.writeFile(inFile, stripTsFakePrefix(inputBuf));
    const crf = height === 360 ? '27' : '26';
    const maxrate = height === 360 ? '240k' : '400k';
    const bufsize = height === 360 ? '440k' : '720k';
    const exitCode = await new Promise((resolve) => {
      const ff = spawn(FFMPEG_BIN, [
        '-y', '-hide_banner', '-loglevel', 'error', '-threads', '2', '-copyts',
        '-i', inFile, '-map', '0:v:0', '-map', '0:a:0?',
        '-vf', 'scale=-2:' + height + ':flags=lanczos',
        '-vsync', 'passthrough',
        '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'animation', '-profile:v', 'main', '-level:v', '3.1',
        '-bf', '2', '-crf', crf, '-maxrate', maxrate, '-bufsize', bufsize, '-pix_fmt', 'yuv420p',
        '-x264-params', 'repeat-headers=1:aud=1',
        '-c:a', 'copy',
        '-mpegts_copyts', '1', '-muxdelay', '0', '-muxpreload', '0',
        '-f', 'mpegts', outFile,
      ], { stdio: ['ignore', 'ignore', 'ignore'] });
      const kt = setTimeout(() => { try { ff.kill('SIGKILL'); } catch {} }, 12000);
      ff.on('close', (code) => { clearTimeout(kt); resolve(code); });
      ff.on('error', () => { clearTimeout(kt); resolve(-1); });
    });
    if (exitCode === 0) {
      const outBuf = await fs.promises.readFile(outFile);
      if (outBuf.length >= 188) return outBuf;
    }
    return inputBuf;
  } catch {
    return inputBuf;
  } finally {
    releaseTranscodeSlot();
    fs.promises.unlink(inFile).catch(() => {});
    fs.promises.unlink(outFile).catch(() => {});
  }
}

function fetchAndPrepareSegment(segUrl, referer, tr) {
  const cacheKey = makeSegCacheKey(segUrl, tr);
  const cached = segHotCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < SEG_HOT_TTL) {
    return Promise.resolve({ buf: cached.buf, contentType: cached.contentType });
  }
  const existing = segInflightMap.get(cacheKey);
  if (existing) return existing;

  const job = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18000);
    try {
      const headers = { 'User-Agent': UA, Accept: '*/*' };
      if (referer) headers.Referer = referer;
      const up = await fetch(segUrl, { headers, redirect: 'follow', signal: controller.signal });
      if (!up.ok) return null;
      const parsed = validateExternalMediaUrl(segUrl);
      const innerUrl = parsed ? (parsed.searchParams.get('url') || '') : '';
      const upCt = up.headers.get('content-type') || '';
      const isKey = /\.key(\?|$)/i.test(parsed ? parsed.pathname : '') || /\.key(\?|$)/i.test(innerUrl) || /octet-stream/i.test(upCt);
      const contentType = isKey ? 'application/octet-stream' : 'video/mp2t';
      const rawBuf = Buffer.from(await up.arrayBuffer());
      if (rawBuf.length === 0) return null;
      const finalBuf = (!isKey && HAS_FFMPEG && (tr === '360' || tr === '480'))
        ? await transcodeTsSegment(rawBuf, Number(tr))
        : rawBuf;
      putSegHot(cacheKey, finalBuf, contentType);
      return { buf: finalBuf, contentType };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      segInflightMap.delete(cacheKey);
    }
  })();

  segInflightMap.set(cacheKey, job);
  return job;
}

function scheduleSegLookahead(currentKey) {
  const upcoming = segLookaheadMap.get(currentKey);
  if (!upcoming || !upcoming.length || activeLookaheadKeys.has(currentKey)) return;
  activeLookaheadKeys.add(currentKey);
  (async () => {
    try {
      for (const nextSeg of upcoming) {
        const nextKey = makeSegCacheKey(nextSeg.url, nextSeg.tr);
        const hit = segHotCache.get(nextKey);
        if (hit && Date.now() - hit.ts < SEG_HOT_TTL) continue;
        if (segInflightMap.has(nextKey)) continue;
        await fetchAndPrepareSegment(nextSeg.url, nextSeg.referer, nextSeg.tr);
      }
    } finally {
      activeLookaheadKeys.delete(currentKey);
    }
  })();
}

app.get('/api/hls/seg.ts', async (req, res) => {
  const target = String(req.query.u || '');
  const referer = String(req.query.r || '');
  const sig = String(req.query.sig || '');
  const tr = String(req.query.tr || '');
  if (!verifyProxyParams(target, referer, sig, tr || undefined)) return res.status(403).json({ error: 'Invalid signature' });
  const safeUrl = validateExternalMediaUrl(target);
  if (!safeUrl) return res.status(400).json({ error: 'Invalid URL' });

  const targetStr = safeUrl.toString();
  const activeTr = (HAS_FFMPEG && (tr === '360' || tr === '480')) ? tr : '';
  const cacheKey = makeSegCacheKey(targetStr, activeTr);

  if (!req.headers.range) {
    scheduleSegLookahead(cacheKey);

    const cached = segHotCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < SEG_HOT_TTL) {
      segHotCache.delete(cacheKey);
      segHotCache.set(cacheKey, cached);
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Content-Length', String(cached.buf.length));
      res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
      res.setHeader('X-Aero-Cache', 'HIT');
      return res.end(cached.buf);
    }

    const inflight = segInflightMap.get(cacheKey);
    if (inflight) {
      const prepared = await inflight;
      if (prepared && !res.destroyed) {
        res.setHeader('Content-Type', prepared.contentType);
        res.setHeader('Content-Length', String(prepared.buf.length));
        res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
        res.setHeader('X-Aero-Cache', 'PREFETCH');
        return res.end(prepared.buf);
      }
    }
  }

  if (activeTr && !req.headers.range) {
    const prepared = await fetchAndPrepareSegment(targetStr, referer, activeTr);
    if (!prepared) {
      if (!res.headersSent) return res.status(502).json({ error: 'Failed to transcode segment' });
      return res.end();
    }
    if (!res.destroyed) {
      res.setHeader('Content-Type', prepared.contentType);
      res.setHeader('Content-Length', String(prepared.buf.length));
      res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
      res.setHeader('X-Aero-Cache', 'TRANSCODE');
      return res.end(prepared.buf);
    }
    return;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 22000);
  res.on('close', () => { if (!res.writableEnded) controller.abort(); });
  try {
    const headers = { 'User-Agent': UA, Accept: '*/*' };
    if (referer) headers.Referer = referer;
    if (req.headers.range) headers.Range = req.headers.range;
    const up = await fetch(targetStr, { headers, redirect: 'follow', signal: controller.signal });
    if (!up.ok && up.status !== 206) {
      clearTimeout(timer);
      return res.status(up.status === 429 ? 429 : 502).json({ error: 'Segment HTTP ' + up.status });
    }
    res.status(up.status);
    const innerUrl = safeUrl.searchParams.get('url') || '';
    const upCt = up.headers.get('content-type') || '';
    const isKey = /\.key(\?|$)/i.test(safeUrl.pathname) || /\.key(\?|$)/i.test(innerUrl) || /octet-stream/i.test(upCt);
    const contentType = isKey ? 'application/octet-stream' : 'video/mp2t';
    res.setHeader('Content-Type', contentType);
    const len = up.headers.get('content-length');
    const lenNum = len ? parseInt(len, 10) : 0;
    if (len) res.setHeader('Content-Length', len);
    const rng = up.headers.get('content-range');
    if (rng) res.setHeader('Content-Range', rng);
    res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    res.setHeader('X-Aero-Cache', 'MISS');
    res.flushHeaders();
    if (up.body) {
      const canCache = up.status === 200 && !req.headers.range && (lenNum === 0 || lenNum <= 4 * 1024 * 1024);
      const chunks = canCache ? [] : null;
      let total = 0;
      const stream = Readable.fromWeb(up.body);
      stream.on('data', (chunk) => {
        if (chunks) {
          total += chunk.length;
          if (total <= 4 * 1024 * 1024) chunks.push(chunk);
          else chunks.length = 0;
        }
      });
      stream.on('end', () => {
        clearTimeout(timer);
        if (chunks && chunks.length > 0 && total <= 4 * 1024 * 1024) {
          putSegHot(cacheKey, Buffer.concat(chunks, total), contentType);
        }
      });
      stream.on('error', () => { clearTimeout(timer); if (!res.writableEnded) res.end(); });
      res.on('close', () => { clearTimeout(timer); stream.destroy(); });
      stream.pipe(res);
    } else { clearTimeout(timer); res.end(); }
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
  if (!verifyProxyParams(target, referer, sig)) return res.status(403).json({ error: 'Invalid signature' });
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

app.get('/api/play', (req, res) => {
  const showId = String(req.query.show_id || '');
  const epNo = String(req.query.ep_no || '');
  const mode = cleanMode(req.query.mode);
  const quality = cleanQuality(req.query.quality);
  if (!VALID_ID.test(showId) || !VALID_EP.test(epNo)) return res.status(400).json({ error: 'Invalid params' });
  res.redirect(302, '/api/hls/playlist.m3u8?' + new URLSearchParams({ show_id: showId, ep_no: epNo, mode, quality }).toString());
});

function stripFakeTsHeader(buf) {
  if (!buf || buf.length < 376) return buf;
  if (buf[0] === 0x47 && buf[188] === 0x47) return buf;
  const maxScan = Math.min(buf.length - 189, 2048);
  for (let i = 1; i < maxScan; i++) {
    if (buf[i] === 0x47 && buf[i + 188] === 0x47) return buf.subarray(i);
  }
  return buf;
}

function parseMediaSegmentUrls(m3u8Text, baseUrl) {
  const urls = [];
  const lines = String(m3u8Text || '').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    try {
      urls.push(new URL(line, baseUrl).toString());
    } catch {}
  }
  return urls;
}

app.get('/api/download', async (req, res) => {
  const showId = String(req.query.show_id || '');
  const epNo = String(req.query.ep_no || '');
  const mode = cleanMode(req.query.mode);
  const quality = cleanQuality(req.query.quality);
  const customName = String(req.query.filename || '').trim();
  if (!VALID_ID.test(showId) || !VALID_EP.test(epNo)) return res.status(400).json({ error: 'Invalid params' });
  const baseFilename = sanitizeFilename(customName || (showId + '_E' + epNo + '_' + mode + '_' + quality));
  let aborted = false;
  req.on('close', () => { aborted = true; });
  try {
    for (let resolveAttempt = 0; resolveAttempt < 2; resolveAttempt++) {
      const resolved = await resolvePlayableStream(showId, epNo, mode, quality, resolveAttempt === 1);
      if (!resolved) return res.status(404).json({ error: 'Stream unavailable' });
      const safeUrl = validateExternalMediaUrl(resolved.url);
      if (!safeUrl) return res.status(400).json({ error: 'Invalid upstream URL' });

      const upHeaders = { 'User-Agent': UA, ...(resolved.referer ? { Referer: resolved.referer } : {}) };
      let masterText = resolved.rawMasterText || '';
      let masterBase = safeUrl.toString();
      if (!masterText) {
        const mRes = await fetch(masterBase, { headers: upHeaders, redirect: 'follow' });
        if (mRes.status === 429) {
          if (resolveAttempt === 0) continue;
          return res.status(429).json({ error: 'Upstream video host is temporarily rate-limited' });
        }
        if (mRes.status === 403 && resolved.directPreferred) {
          return res.status(409).json({
            error: 'direct_required',
            direct_url: resolved.url,
            edge_hosts: resolved.edgeHosts || [],
            has_separate_audio: Boolean(resolved.hasSeparateAudio),
          });
        }
        if (!mRes.ok) return res.status(502).json({ error: 'Upstream HTTP ' + mRes.status });
        masterText = await mRes.text();
        masterBase = mRes.url || masterBase;
      }

      // Pick variant & matching separate JA/EN audio track (if master playlist)
      let mediaUrl = masterBase;
      let mediaText = masterText;
      let audioPlaylistUrl = '';
      if (masterText.includes('#EXT-X-STREAM-INF')) {
        const mLines = masterText.replace(/\r/g, '').split('\n');
        const audioTracks = [];
        for (let li = 0; li < mLines.length; li++) {
          const ln = mLines[li].trim();
          if (ln.startsWith('#EXT-X-MEDIA:') && /TYPE=AUDIO/i.test(ln)) {
            const gM = ln.match(/GROUP-ID="([^"]+)"/i);
            const lM = ln.match(/LANGUAGE="([^"]+)"/i);
            const nM = ln.match(/NAME="([^"]+)"/i);
            const uM = ln.match(/URI="([^"]+)"/i);
            if (uM) {
              try {
                audioTracks.push({
                  groupId: gM ? gM[1] : '',
                  lang: (lM ? lM[1] : '').toLowerCase(),
                  name: (nM ? nM[1] : '').toLowerCase(),
                  isDefault: /DEFAULT=YES/i.test(ln),
                  url: new URL(uM[1], masterBase).toString(),
                });
              } catch {}
            }
          }
        }
        const variants = parseMasterVariants(masterText, masterBase);
        if (variants.length > 0) {
          const wantH = parseInt(String(quality).replace(/p$/i, ''), 10) || 0;
          let chosen = variants[variants.length - 1];
          if (wantH > 0) {
            chosen = variants.reduce((best, cur) =>
              Math.abs((cur.height || 0) - wantH) < Math.abs((best.height || 0) - wantH) ? cur : best,
            variants[0]);
          }
          if (audioTracks.length > 0) {
            const pickedAudio = mode === 'dub'
              ? (audioTracks.find((a) => a.lang.startsWith('en') || a.name.includes('eng')) || audioTracks.find((a) => a.isDefault) || audioTracks[0])
              : (audioTracks.find((a) => a.lang.startsWith('ja') || a.lang.startsWith('jp') || a.name.includes('jap')) || audioTracks.find((a) => a.isDefault) || audioTracks[0]);
            if (pickedAudio && validateExternalMediaUrl(pickedAudio.url)) audioPlaylistUrl = pickedAudio.url;
          }
          mediaUrl = chosen.url;
          const vRes = await fetch(mediaUrl, { headers: upHeaders, redirect: 'follow' });
          if (vRes.status === 429) {
            if (resolveAttempt === 0) continue;
            return res.status(429).json({ error: 'Upstream video host is temporarily rate-limited' });
          }
          if (vRes.status === 403 && resolved.directPreferred) {
            return res.status(409).json({
              error: 'direct_required',
              direct_url: resolved.url,
              edge_hosts: resolved.edgeHosts || [],
              has_separate_audio: Boolean(resolved.hasSeparateAudio),
            });
          }
          if (!vRes.ok) return res.status(502).json({ error: 'Variant HTTP ' + vRes.status });
          mediaText = await vRes.text();
          mediaUrl = vRes.url || mediaUrl;
        }
      }

      const segUrls = parseMediaSegmentUrls(mediaText, mediaUrl);
      if (!segUrls.length) return res.status(502).json({ error: 'No video segments found in playlist' });

      // Probe segment 0 before spawning ffmpeg: catches HTTP 429 immediately and retries alternate provider!
      let firstSegBuf = null;
      try {
        const probe = await fetch(segUrls[0], { headers: upHeaders, redirect: 'follow' });
        if (probe.status === 429) {
          if (resolveAttempt === 0) continue;
          return res.status(429).json({ error: 'Upstream video CDN rate-limited — try again shortly' });
        }
        if (probe.ok) firstSegBuf = stripFakeTsHeader(Buffer.from(await probe.arrayBuffer()));
      } catch {}

      let audioSegUrls = [];
      if (audioPlaylistUrl) {
        try {
          const aRes = await fetch(audioPlaylistUrl, { headers: upHeaders, redirect: 'follow' });
          if (aRes.ok) audioSegUrls = parseMediaSegmentUrls(await aRes.text(), aRes.url || audioPlaylistUrl);
        } catch {}
      }

      const hasFfmpeg = fs.existsSync('/usr/bin/ffmpeg') || fs.existsSync('/usr/local/bin/ffmpeg');
      if (hasFfmpeg) {
        const ffmpegBin = fs.existsSync('/usr/bin/ffmpeg') ? '/usr/bin/ffmpeg' : '/usr/local/bin/ffmpeg';
        const runId = crypto.randomBytes(6).toString('hex');
        const tmpPath = path.join(os.tmpdir(), 'aeropahe_' + runId + '.mp4');
        const tmpVid = path.join(os.tmpdir(), 'aeropahe_v_' + runId + '.ts');
        const tmpAud = path.join(os.tmpdir(), 'aeropahe_a_' + runId + '.ts');
        const cleanup = () => {
          fs.promises.unlink(tmpPath).catch(() => {});
          fs.promises.unlink(tmpVid).catch(() => {});
          fs.promises.unlink(tmpAud).catch(() => {});
        };
        const dlToStream = async (urls, ws, conc, prefetchedFirst) => {
          let startIdx = 0;
          if (prefetchedFirst && prefetchedFirst.length > 0 && !aborted) {
            if (!ws.write(prefetchedFirst)) await new Promise((r) => ws.once('drain', r));
            startIdx = 1;
          }
          for (let i = startIdx; i < urls.length && !aborted; i += conc) {
            const slice = urls.slice(i, i + conc);
            const bufs = await Promise.all(slice.map(async (u) => {
              for (let attempt = 0; attempt < 2; attempt++) {
                try {
                  const r = await fetch(u, { headers: upHeaders, redirect: 'follow' });
                  if (r.status === 429) {
                    await new Promise((w) => setTimeout(w, 600));
                    continue;
                  }
                  if (r.ok) return stripFakeTsHeader(Buffer.from(await r.arrayBuffer()));
                } catch {}
              }
              return Buffer.alloc(0);
            }));
            for (const b of bufs) {
              if (aborted) break;
              if (b.length > 0 && !ws.write(b)) {
                await new Promise((r) => ws.once('drain', r));
              }
            }
          }
        };
        try {
          if (audioSegUrls.length > 0) {
            const vWs = fs.createWriteStream(tmpVid);
            const aWs = fs.createWriteStream(tmpAud);
            const vDone = new Promise((r) => vWs.on('finish', r));
            const aDone = new Promise((r) => aWs.on('finish', r));
            await Promise.all([
              dlToStream(segUrls, vWs, 3, firstSegBuf).then(() => { vWs.end(); return vDone; }),
              dlToStream(audioSegUrls, aWs, 2, null).then(() => { aWs.end(); return aDone; }),
            ]);
            if (aborted) { cleanup(); return; }
            const ff = spawn(ffmpegBin, [
              '-hide_banner', '-loglevel', 'error',
              '-i', tmpVid, '-i', tmpAud,
              '-map', '0:v:0', '-map', '1:a:0',
              '-c', 'copy', '-movflags', '+faststart', '-y', tmpPath,
            ], { stdio: ['ignore', 'ignore', 'pipe'] });
            let ffErr = '';
            ff.stderr.on('data', (d) => { ffErr += d.toString(); });
            await new Promise((resolve, reject) => {
              ff.on('error', reject);
              ff.on('close', (code) => code === 0 ? resolve() : reject(new Error(ffErr || ('ffmpeg exit ' + code))));
            });
            fs.promises.unlink(tmpVid).catch(() => {});
            fs.promises.unlink(tmpAud).catch(() => {});
          } else {
            const ff = spawn(ffmpegBin, [
              '-hide_banner', '-loglevel', 'error',
              '-i', 'pipe:0',
              '-c', 'copy', '-movflags', '+faststart', '-y', tmpPath,
            ], { stdio: ['pipe', 'ignore', 'pipe'] });
            let ffErr = '';
            ff.stderr.on('data', (d) => { ffErr += d.toString(); });
            const ffDone = new Promise((resolve, reject) => {
              ff.on('error', reject);
              ff.on('close', (code) => code === 0 ? resolve() : reject(new Error(ffErr || ('ffmpeg exit ' + code))));
            });
            await dlToStream(segUrls, ff.stdin, 4, firstSegBuf);
            ff.stdin.end();
            if (aborted) { ff.kill('SIGKILL'); cleanup(); return; }
            await ffDone;
          }
          const st = await fs.promises.stat(tmpPath);
          res.setHeader('Content-Type', 'video/mp4');
          res.setHeader('Content-Length', String(st.size));
          res.setHeader('Content-Disposition', 'attachment; filename="' + baseFilename.replace(/\.mp4$/i, '') + '.mp4"');
          res.setHeader('Cache-Control', 'no-store');
          const rs = fs.createReadStream(tmpPath);
          rs.on('close', cleanup);
          rs.on('error', () => { cleanup(); if (!res.writableEnded) res.end(); });
          req.on('close', () => { rs.destroy(); cleanup(); });
          rs.pipe(res);
          return;
        } catch {
          cleanup();
        }
      }

      // Polite TS stream fallback (when ffmpeg isn't installed on Render container)
      res.setHeader('Content-Type', 'video/mp2t');
      res.setHeader('Content-Disposition', 'attachment; filename="' + baseFilename.replace(/\.(mp4|ts)$/i, '') + '.ts"');
      res.setHeader('Cache-Control', 'no-store');
      res.flushHeaders();

      let startTsIdx = 0;
      if (firstSegBuf && firstSegBuf.length > 0 && !aborted && !res.writableEnded) {
        if (!res.write(firstSegBuf)) await new Promise((r) => res.once('drain', r));
        startTsIdx = 1;
      }
      const CONC = 4;
      for (let i = startTsIdx; i < segUrls.length && !aborted; i += CONC) {
        const slice = segUrls.slice(i, i + CONC);
        const bufs = await Promise.all(slice.map(async (u) => {
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const r = await fetch(u, { headers: upHeaders, redirect: 'follow' });
              if (r.ok) return stripFakeTsHeader(Buffer.from(await r.arrayBuffer()));
            } catch {}
          }
          return Buffer.alloc(0);
        }));
        for (const b of bufs) {
          if (aborted || res.writableEnded) break;
          if (b.length > 0 && !res.write(b)) {
            await new Promise((r) => res.once('drain', r));
          }
        }
      }
      if (!res.writableEnded) res.end();
      return;
    }
  } catch (e) {
    if (!res.headersSent) res.status(502).json({ error: e.message });
    else if (!res.writableEnded) res.end();
  }
});

// Always return JSON for unknown /api/* routes (never HTML <!DOCTYPE>)
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

// Mascot favicon & touch icon
app.get(['/favicon.ico', '/favicon.png'], (_req, res) => {
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.send(FAVICON_PNG_BUF);
});

// Dedicated Android 5.1.1 pure-ES5 Lite Page
app.get(['/lite', '/android'], (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.send(ANDROID_LITE_HTML);
});

// Auto-route legacy Android 4.x / 5.x devices to /lite unless ?full=1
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
  console.log('[aeropahe] https://aeropahe.onrender.com listening on :' + PORT);
});
