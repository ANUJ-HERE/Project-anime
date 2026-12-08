'use strict';

const express = require('express');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');

const app = express();
const PORT = Number(process.env.PORT) || 10000;
const WORKER_URL = (process.env.WORKER_URL || "").replace(/\/+$/, '');

app.use(cors());
app.use(express.json({ limit: '100kb' }));

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const ALLANIME_API = 'https://api.allanime.day/api';
const ALLANIME_REFERER = 'https://allmanga.to';
const HIANIME_BASE = 'https://hianime.at';
const XOR_KEY = Buffer.from('otaku-embed-v1');
const PROXY_HMAC_KEY = crypto.randomBytes(32);

const POPULAR_GENRES = [
  'All','Action','Adventure','Comedy','Drama','Fantasy','Horror','Mystery',
  'Psychological','Romance','Sci-Fi','Seinen','Shounen','Slice of Life',
  'Sports','Supernatural','Thriller',
];

const VALID_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const VALID_EP = /^[0-9]{1,5}(\.[0-9]{1,2})?$/;
const VALID_QUALITIES = new Set(['auto','best','worst','1080','720','480','360','1080p','720p','480p','360p']);

const ANDROID_LITE_HTML = "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"UTF-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0, maximum-scale=1.0\">\n<title>aeropahe — Android 5.1 Lite</title>\n<style>\n  * { box-sizing: border-box; margin: 0; padding: 0; }\n  html, body {\n    background: #0b0b0d;\n    color: #f4f4f5;\n    font-family: -apple-system, Roboto, \"Helvetica Neue\", Arial, sans-serif;\n    font-size: 14px;\n    line-height: 1.45;\n  }\n  a { color: inherit; text-decoration: none; }\n  button, input, select {\n    font-family: inherit;\n    font-size: 14px;\n    color: #f4f4f5;\n  }\n  .topbar {\n    background: #111115;\n    border-bottom: 1px solid #24242c;\n    padding: 10px 12px;\n  }\n  .topbar-inner {\n    max-width: 1120px;\n    margin: 0 auto;\n    overflow: hidden;\n  }\n  .brand {\n    float: left;\n    font-size: 20px;\n    font-weight: 700;\n    letter-spacing: -0.5px;\n    line-height: 36px;\n    cursor: pointer;\n  }\n  .brand span { color: #d5015b; }\n  .nav-links {\n    float: left;\n    margin-left: 16px;\n    line-height: 36px;\n  }\n  .nav-btn {\n    background: transparent;\n    border: 0;\n    color: #a1a1aa;\n    padding: 6px 10px;\n    cursor: pointer;\n    font-weight: 600;\n  }\n  .nav-btn.active {\n    color: #ffffff;\n    border-bottom: 2px solid #d5015b;\n  }\n  .search-form {\n    float: right;\n    margin-top: 2px;\n  }\n  .search-input {\n    background: #0b0b0d;\n    border: 1px solid #2c2c35;\n    border-radius: 4px;\n    padding: 7px 10px;\n    width: 185px;\n    outline: none;\n  }\n  .search-input:focus { border-color: #d5015b; }\n  .search-submit {\n    background: #d5015b;\n    border: 0;\n    border-radius: 4px;\n    padding: 8px 12px;\n    color: #ffffff;\n    font-weight: 600;\n    cursor: pointer;\n    margin-left: 4px;\n  }\n  .wrap {\n    max-width: 1120px;\n    margin: 0 auto;\n    padding: 14px 12px 40px;\n  }\n  .section-head {\n    overflow: hidden;\n    margin-bottom: 12px;\n    padding-bottom: 8px;\n    border-bottom: 1px solid #22222a;\n  }\n  .section-title {\n    float: left;\n    font-size: 18px;\n    font-weight: 700;\n    color: #ffffff;\n  }\n  .section-meta {\n    float: right;\n    font-size: 12px;\n    color: #8e8e98;\n    line-height: 24px;\n  }\n  .grid {\n    margin: 0 -6px;\n    font-size: 0;\n  }\n  .card-wide {\n    display: inline-block;\n    vertical-align: top;\n    width: 33.333%;\n    padding: 6px;\n    font-size: 14px;\n  }\n  .card-poster {\n    display: inline-block;\n    vertical-align: top;\n    width: 16.666%;\n    padding: 6px;\n    font-size: 13px;\n  }\n  .card-box {\n    background: #141418;\n    border: 1px solid #23232b;\n    border-radius: 4px;\n    overflow: hidden;\n    cursor: pointer;\n  }\n  .thumb-169 {\n    position: relative;\n    width: 100%;\n    padding-top: 56.25%;\n    background: #1a1a20;\n    overflow: hidden;\n  }\n  .thumb-23 {\n    position: relative;\n    width: 100%;\n    padding-top: 142%;\n    background: #1a1a20;\n    overflow: hidden;\n  }\n  .thumb-169 img, .thumb-23 img {\n    position: absolute;\n    top: 0;\n    left: 0;\n    width: 100%;\n    height: 100%;\n    object-fit: cover;\n  }\n  .scrim {\n    position: absolute;\n    left: 0;\n    right: 0;\n    bottom: 0;\n    padding: 24px 10px 8px;\n    background: linear-gradient(to top, rgba(0,0,0,0.92), rgba(0,0,0,0.45), rgba(0,0,0,0));\n  }\n  .card-title {\n    font-weight: 600;\n    color: #ffffff;\n    font-size: 13px;\n    white-space: nowrap;\n    overflow: hidden;\n    text-overflow: ellipsis;\n  }\n  .card-sub {\n    color: #b4b4be;\n    font-size: 11px;\n    margin-top: 2px;\n  }\n  .ep-tag {\n    position: absolute;\n    top: 8px;\n    right: 8px;\n    background: rgba(11,11,13,0.88);\n    border: 1px solid #2d2d36;\n    color: #ffffff;\n    font-size: 11px;\n    font-weight: 700;\n    padding: 2px 6px;\n    border-radius: 3px;\n  }\n  .poster-info {\n    padding: 8px;\n  }\n  .pager {\n    margin-top: 16px;\n    text-align: center;\n  }\n  .btn {\n    display: inline-block;\n    background: #18181f;\n    border: 1px solid #2b2b35;\n    color: #f4f4f5;\n    padding: 8px 12px;\n    border-radius: 4px;\n    cursor: pointer;\n    font-weight: 600;\n    margin: 3px;\n  }\n  .btn-primary {\n    background: #d5015b;\n    border-color: #d5015b;\n    color: #ffffff;\n  }\n  .btn:disabled {\n    opacity: 0.4;\n    cursor: default;\n  }\n  .az-bar {\n    margin-bottom: 12px;\n    background: #141418;\n    border: 1px solid #23232b;\n    border-radius: 4px;\n    padding: 8px;\n  }\n  .az-btn {\n    background: transparent;\n    border: 1px solid transparent;\n    color: #a1a1aa;\n    padding: 4px 7px;\n    margin: 2px;\n    cursor: pointer;\n    border-radius: 3px;\n    font-weight: 600;\n    font-size: 12px;\n  }\n  .az-btn.active {\n    background: #d5015b;\n    color: #ffffff;\n  }\n  .detail-box {\n    background: #141418;\n    border: 1px solid #23232b;\n    border-radius: 4px;\n    padding: 14px;\n    overflow: hidden;\n    margin-bottom: 14px;\n  }\n  .detail-poster {\n    float: left;\n    width: 140px;\n    margin-right: 16px;\n    margin-bottom: 10px;\n    border-radius: 4px;\n    border: 1px solid #272730;\n  }\n  .detail-title {\n    font-size: 20px;\n    font-weight: 700;\n    color: #ffffff;\n    margin-bottom: 6px;\n  }\n  .detail-meta {\n    color: #a1a1aa;\n    font-size: 12px;\n    margin-bottom: 10px;\n  }\n  .detail-syn {\n    color: #d4d4d8;\n    font-size: 13px;\n    line-height: 1.55;\n    margin-bottom: 12px;\n  }\n  .ep-grid {\n    font-size: 0;\n    margin: 10px -4px 0;\n  }\n  .ep-item {\n    display: inline-block;\n    width: 12.5%;\n    padding: 4px;\n    font-size: 13px;\n  }\n  .ep-btn {\n    display: block;\n    width: 100%;\n    text-align: center;\n    background: #141418;\n    border: 1px solid #282832;\n    color: #f4f4f5;\n    padding: 10px 4px;\n    border-radius: 4px;\n    cursor: pointer;\n    font-weight: 600;\n  }\n  .ep-btn.playing {\n    background: #d5015b;\n    border-color: #d5015b;\n    color: #ffffff;\n  }\n  .player-wrap {\n    background: #000000;\n    border: 1px solid #25252f;\n    border-radius: 4px;\n    overflow: hidden;\n    margin-bottom: 14px;\n  }\n  .player-bar {\n    background: #141418;\n    border-top: 1px solid #25252f;\n    padding: 10px 12px;\n  }\n  video {\n    display: block;\n    width: 100%;\n    max-height: 68vh;\n    background: #000000;\n  }\n  video::cue {\n    background: transparent;\n    color: #ffffff;\n    font-size: 18px;\n    font-weight: 800;\n    text-shadow: -2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 2px 2px 0 #000, -3px 0 0 #000, 3px 0 0 #000, 0 -3px 0 #000, 0 3px 0 #000, 0 0 8px rgba(0,0,0,0.9);\n  }\n  .status-msg {\n    text-align: center;\n    padding: 28px 12px;\n    color: #a1a1aa;\n  }\n  .error-box {\n    background: #2a1219;\n    border: 1px solid #6b1d33;\n    color: #fda4af;\n    padding: 10px 12px;\n    border-radius: 4px;\n    margin: 10px 0;\n  }\n  .footer {\n    border-top: 1px solid #202028;\n    background: #101014;\n    padding: 24px 12px 28px;\n    font-size: 12px;\n    color: #8e8e98;\n  }\n  .footer-inner {\n    max-width: 1120px;\n    margin: 0 auto;\n  }\n  .footer-copy {\n    line-height: 1.6;\n    margin-bottom: 12px;\n    color: #a1a1aa;\n  }\n  .footer-credit {\n    padding-top: 12px;\n    border-top: 1px solid #1e1e26;\n    font-size: 13px;\n    color: #d4d4d8;\n    letter-spacing: 0.4px;\n  }\n  .footer-anuj {\n    color: #ffffff;\n    font-weight: 700;\n    letter-spacing: 2px;\n    border-bottom: 2px solid #d5015b;\n    padding-bottom: 2px;\n  }\n  @media (max-width: 780px) {\n    .brand { float: none; display: block; }\n    .nav-links { float: none; margin-left: 0; margin-top: 4px; }\n    .search-form { float: none; margin-top: 8px; }\n    .search-input { width: 72%; }\n    .card-wide { width: 50%; }\n    .card-poster { width: 33.333%; }\n    .ep-item { width: 20%; }\n    .detail-poster { float: none; display: block; width: 130px; margin: 0 auto 12px; }\n  }\n  @media (max-width: 480px) {\n    .card-wide { width: 100%; }\n    .card-poster { width: 50%; }\n    .ep-item { width: 25%; }\n  }\n</style>\n</head>\n<body>\n<div class=\"topbar\">\n  <div class=\"topbar-inner\">\n    <div class=\"brand\" id=\"brandBtn\">aero<span>pahe</span></div>\n    <div class=\"nav-links\">\n      <button type=\"button\" class=\"nav-btn active\" id=\"navHome\">Home</button>\n      <button type=\"button\" class=\"nav-btn\" id=\"navAnime\">Anime A-Z</button>\n      <button type=\"button\" class=\"nav-btn\" id=\"navTop\">Top</button>\n    </div>\n    <form class=\"search-form\" id=\"searchForm\">\n      <input type=\"text\" class=\"search-input\" id=\"searchInput\" placeholder=\"Search anime...\">\n      <button type=\"submit\" class=\"search-submit\">Go</button>\n    </form>\n  </div>\n</div>\n\n<div class=\"wrap\" id=\"appRoot\">\n  <div class=\"status-msg\">Loading latest anime releases...</div>\n</div>\n\n<div class=\"footer\">\n  <div class=\"footer-inner\">\n    <div class=\"footer-copy\">\n      <strong style=\"color:#ffffff;\">aeropahe</strong> &mdash; Lightweight anime streaming built for low mobile data consumption without sacrificing clarity. Supports 360p, 480p, 720p, and 1080p quality control, Japanese Sub &amp; English Dub voice tracks, WebVTT subtitles, and Android 5.1.1+ native playback.\n      &nbsp;&middot;&nbsp;\n      <a href=\"/?full=1\" style=\"color:#d4d4d8;text-decoration:underline;\">Switch to Full Desktop UI</a>\n    </div>\n    <div class=\"footer-credit\">\n      Developed by <span class=\"footer-anuj\">ANUJ</span>\n    </div>\n  </div>\n</div>\n\n<script>\n(function() {\n  var state = {\n    view: 'home',\n    page: 1,\n    letter: 'ALL',\n    genre: 'All',\n    query: '',\n    show: null,\n    details: null,\n    mode: 'sub',\n    episodes: [],\n    currentEp: null,\n    quality: '360',\n    streamMeta: null\n  };\n\n  var root = document.getElementById('appRoot');\n  var navHome = document.getElementById('navHome');\n  var navAnime = document.getElementById('navAnime');\n  var navTop = document.getElementById('navTop');\n  var searchForm = document.getElementById('searchForm');\n  var searchInput = document.getElementById('searchInput');\n\n  function esc(str) {\n    return String(str == null ? '' : str)\n      .replace(/&/g, '&amp;')\n      .replace(/</g, '&lt;')\n      .replace(/>/g, '&gt;')\n      .replace(/\"/g, '&quot;');\n  }\n\n  function safeUrl(u) {\n    if (!u) return '';\n    if (u.indexOf('https://') === 0 || u.indexOf('http://') === 0 || u.indexOf('/') === 0) return u;\n    return '';\n  }\n\n  function ajaxJson(url, cb) {\n    var xhr = new XMLHttpRequest();\n    xhr.open('GET', url, true);\n    xhr.onreadystatechange = function() {\n      if (xhr.readyState !== 4) return;\n      var parsed = null;\n      try { parsed = JSON.parse(xhr.responseText); } catch (e) {}\n      if (xhr.status >= 200 && xhr.status < 300 && parsed) {\n        cb(null, parsed);\n      } else {\n        cb((parsed && parsed.error) || ('Request failed (' + xhr.status + ')'), null);\n      }\n    };\n    xhr.onerror = function() { cb('Network error', null); };\n    xhr.send();\n  }\n\n  function setNavActive(name) {\n    navHome.className = 'nav-btn' + (name === 'home' ? ' active' : '');\n    navAnime.className = 'nav-btn' + (name === 'anime' ? ' active' : '');\n    navTop.className = 'nav-btn' + (name === 'top' ? ' active' : '');\n  }\n\n  function loadHome(page) {\n    state.view = 'home';\n    state.page = page || 1;\n    setNavActive('home');\n    root.innerHTML = '<div class=\"status-msg\">Loading latest releases...</div>';\n    ajaxJson('/api/recent?page=' + state.page + '&limit=18', function(err, res) {\n      if (err) {\n        root.innerHTML = '<div class=\"error-box\">' + esc(err) + '</div>';\n        return;\n      }\n      renderWideGrid('Latest Releases', res.data || [], res.page || 1, res.total_pages || 1, loadHome);\n    });\n  }\n\n  function loadTop(page) {\n    state.view = 'top';\n    state.page = page || 1;\n    setNavActive('top');\n    root.innerHTML = '<div class=\"status-msg\">Loading top anime...</div>';\n    ajaxJson('/api/top?page=' + state.page + '&limit=24', function(err, res) {\n      if (err) {\n        root.innerHTML = '<div class=\"error-box\">' + esc(err) + '</div>';\n        return;\n      }\n      renderPosterGrid('Top Rated Anime', res.data || [], res.page || 1, res.total_pages || 1, loadTop, false);\n    });\n  }\n\n  function loadDirectory(page) {\n    state.view = 'anime';\n    state.page = page || 1;\n    setNavActive('anime');\n    root.innerHTML = '<div class=\"status-msg\">Loading anime directory...</div>';\n    var url = '/api/directory?page=' + state.page + '&limit=24&letter=' + encodeURIComponent(state.letter) + '&genre=' + encodeURIComponent(state.genre);\n    ajaxJson(url, function(err, res) {\n      if (err) {\n        root.innerHTML = '<div class=\"error-box\">' + esc(err) + '</div>';\n        return;\n      }\n      renderPosterGrid('Anime Directory', res.data || [], res.page || 1, res.total_pages || 1, loadDirectory, true);\n    });\n  }\n\n  function loadSearch(q) {\n    state.view = 'search';\n    state.query = q;\n    setNavActive('');\n    root.innerHTML = '<div class=\"status-msg\">Searching for \"' + esc(q) + '\"...</div>';\n    ajaxJson('/api/search?q=' + encodeURIComponent(q), function(err, res) {\n      if (err) {\n        root.innerHTML = '<div class=\"error-box\">' + esc(err) + '</div>';\n        return;\n      }\n      renderPosterGrid('Search: ' + q, res.data || [], 1, 1, null, false);\n    });\n  }\n\n  function renderWideGrid(heading, items, page, totalPages, onPage) {\n    var html = '<div class=\"section-head\"><div class=\"section-title\">' + esc(heading) + '</div>';\n    html += '<div class=\"section-meta\">Page ' + page + ' of ' + totalPages + '</div></div>';\n    html += '<div class=\"grid\">';\n    for (var i = 0; i < items.length; i++) {\n      var it = items[i];\n      var img = safeUrl(it.banner_url || it.thumbnail_url);\n      var epLabel = it.latest_episode ? ('Ep ' + it.latest_episode) : (it.episodes_sub + ' Eps');\n      var subText = (it.type || 'TV') + (it.updated_at ? ' &middot; ' + it.updated_at : '') + (it.episodes_dub > 0 ? ' &middot; SUB/DUB' : ' &middot; SUB');\n      html += '<div class=\"card-wide\"><div class=\"card-box\" data-idx=\"' + i + '\">';\n      html += '<div class=\"thumb-169\">';\n      if (img) html += '<img src=\"' + esc(img) + '\" alt=\"' + esc(it.title) + '\" referrerpolicy=\"no-referrer\">';\n      html += '<div class=\"ep-tag\">' + esc(epLabel) + '</div>';\n      html += '<div class=\"scrim\"><div class=\"card-title\">' + esc(it.title) + '</div>';\n      html += '<div class=\"card-sub\">' + subText + '</div></div></div></div></div>';\n    }\n    html += '</div>';\n    if (totalPages > 1 && onPage) {\n      html += '<div class=\"pager\">';\n      html += '<button type=\"button\" class=\"btn\" id=\"prevPg\"' + (page <= 1 ? ' disabled' : '') + '>&laquo; Prev</button>';\n      html += '<span style=\"margin:0 8px;color:#a1a1aa;\">' + page + ' / ' + totalPages + '</span>';\n      html += '<button type=\"button\" class=\"btn\" id=\"nextPg\"' + (page >= totalPages ? ' disabled' : '') + '>Next &raquo;</button>';\n      html += '</div>';\n    }\n    root.innerHTML = html;\n\n    var cards = root.querySelectorAll('.card-box');\n    for (var c = 0; c < cards.length; c++) {\n      (function(idx) {\n        cards[idx].onclick = function() { openShow(items[idx]); };\n      })(c);\n    }\n    var prevBtn = document.getElementById('prevPg');\n    var nextBtn = document.getElementById('nextPg');\n    if (prevBtn) prevBtn.onclick = function() { onPage(page - 1); window.scrollTo(0, 0); };\n    if (nextBtn) nextBtn.onclick = function() { onPage(page + 1); window.scrollTo(0, 0); };\n  }\n\n  function renderPosterGrid(heading, items, page, totalPages, onPage, showAz) {\n    var html = '<div class=\"section-head\"><div class=\"section-title\">' + esc(heading) + '</div>';\n    html += '<div class=\"section-meta\">' + items.length + ' titles</div></div>';\n\n    if (showAz) {\n      var letters = ['ALL', '#', 'A','B','C','D','E','F','G','H','I','J','K','L','M','N','O','P','Q','R','S','T','U','V','W','X','Y','Z'];\n      html += '<div class=\"az-bar\">';\n      for (var l = 0; l < letters.length; l++) {\n        var lt = letters[l];\n        html += '<button type=\"button\" class=\"az-btn' + (state.letter === lt ? ' active' : '') + '\" data-letter=\"' + lt + '\">' + lt + '</button>';\n      }\n      html += '</div>';\n    }\n\n    if (!items.length) {\n      html += '<div class=\"status-msg\">No anime found.</div>';\n    } else {\n      html += '<div class=\"grid\">';\n      for (var i = 0; i < items.length; i++) {\n        var it = items[i];\n        var img = safeUrl(it.thumbnail_url);\n        html += '<div class=\"card-poster\"><div class=\"card-box\" data-idx=\"' + i + '\">';\n        html += '<div class=\"thumb-23\">';\n        if (img) html += '<img src=\"' + esc(img) + '\" alt=\"' + esc(it.title) + '\" referrerpolicy=\"no-referrer\">';\n        html += '</div><div class=\"poster-info\"><div class=\"card-title\">' + esc(it.title) + '</div>';\n        html += '<div class=\"card-sub\">' + (it.episodes_sub || 0) + ' Sub' + (it.episodes_dub ? ' &middot; ' + it.episodes_dub + ' Dub' : '') + '</div>';\n        html += '</div></div></div>';\n      }\n      html += '</div>';\n    }\n\n    if (totalPages > 1 && onPage) {\n      html += '<div class=\"pager\">';\n      html += '<button type=\"button\" class=\"btn\" id=\"prevPg\"' + (page <= 1 ? ' disabled' : '') + '>&laquo; Prev</button>';\n      html += '<span style=\"margin:0 8px;color:#a1a1aa;\">' + page + ' / ' + totalPages + '</span>';\n      html += '<button type=\"button\" class=\"btn\" id=\"nextPg\"' + (page >= totalPages ? ' disabled' : '') + '>Next &raquo;</button>';\n      html += '</div>';\n    }\n    root.innerHTML = html;\n\n    var cards = root.querySelectorAll('.card-box');\n    for (var c = 0; c < cards.length; c++) {\n      (function(idx) {\n        cards[idx].onclick = function() { openShow(items[idx]); };\n      })(c);\n    }\n    var azBtns = root.querySelectorAll('.az-btn');\n    for (var a = 0; a < azBtns.length; a++) {\n      (function(btn) {\n        btn.onclick = function() {\n          state.letter = btn.getAttribute('data-letter');\n          loadDirectory(1);\n        };\n      })(azBtns[a]);\n    }\n    var prevBtn = document.getElementById('prevPg');\n    var nextBtn = document.getElementById('nextPg');\n    if (prevBtn) prevBtn.onclick = function() { onPage(page - 1); window.scrollTo(0, 0); };\n    if (nextBtn) nextBtn.onclick = function() { onPage(page + 1); window.scrollTo(0, 0); };\n  }\n\n  function openShow(show) {\n    state.show = show;\n    state.details = null;\n    state.episodes = [];\n    state.currentEp = null;\n    state.streamMeta = null;\n    state.mode = show.episodes_sub > 0 ? 'sub' : 'dub';\n    setNavActive('');\n    root.innerHTML = '<div class=\"status-msg\">Loading ' + esc(show.title) + '...</div>';\n\n    ajaxJson('/api/anime/' + encodeURIComponent(show.id), function(err, det) {\n      state.details = det || show;\n      if (state.details.episodes_sub === 0 && state.details.episodes_dub > 0) {\n        state.mode = 'dub';\n      }\n      loadShowEpisodes();\n    });\n  }\n\n  function loadShowEpisodes() {\n    ajaxJson('/api/episodes/' + encodeURIComponent(state.show.id) + '?mode=' + state.mode, function(err, res) {\n      state.episodes = (res && res.episodes) ? res.episodes : [];\n      renderDetail(err);\n    });\n  }\n\n  function renderDetail(epErr) {\n    var d = state.details || state.show;\n    var poster = safeUrl(d.thumbnail_url);\n    var html = '<div style=\"margin-bottom:10px;\"><button type=\"button\" class=\"btn\" id=\"backBtn\">&laquo; Back</button></div>';\n\n    if (state.currentEp) {\n      html += '<div class=\"player-wrap\" id=\"playerBox\"><div class=\"status-msg\">Loading Episode ' + esc(state.currentEp) + '...</div></div>';\n    }\n\n    html += '<div class=\"detail-box\">';\n    if (poster) html += '<img class=\"detail-poster\" src=\"' + esc(poster) + '\" alt=\"' + esc(d.title) + '\" referrerpolicy=\"no-referrer\">';\n    html += '<div class=\"detail-title\">' + esc(d.title) + '</div>';\n    html += '<div class=\"detail-meta\">' + esc(d.type || 'TV') + ' &middot; ' + esc(d.status || 'Anime') + ' &middot; ' + (d.episodes_sub || 0) + ' Sub / ' + (d.episodes_dub || 0) + ' Dub' + (d.score ? ' &middot; Score ' + d.score : '') + '</div>';\n    if (d.synopsis) html += '<div class=\"detail-syn\">' + esc(d.synopsis) + '</div>';\n    html += '<div>';\n    if (d.episodes_sub > 0) html += '<button type=\"button\" class=\"btn' + (state.mode === 'sub' ? ' btn-primary' : '') + '\" id=\"modeSub\">SUB (' + d.episodes_sub + ')</button>';\n    if (d.episodes_dub > 0) html += '<button type=\"button\" class=\"btn' + (state.mode === 'dub' ? ' btn-primary' : '') + '\" id=\"modeDub\">DUB (' + d.episodes_dub + ')</button>';\n    html += '</div></div>';\n\n    if (epErr) html += '<div class=\"error-box\">' + esc(epErr) + '</div>';\n\n    html += '<div class=\"section-head\"><div class=\"section-title\">Episodes (' + state.episodes.length + ')</div></div>';\n    html += '<div class=\"ep-grid\">';\n    for (var i = 0; i < state.episodes.length; i++) {\n      var ep = state.episodes[i];\n      var cls = 'ep-btn' + (state.currentEp === ep ? ' playing' : '');\n      html += '<div class=\"ep-item\"><button type=\"button\" class=\"' + cls + '\" data-ep=\"' + esc(ep) + '\">' + esc(ep) + '</button></div>';\n    }\n    html += '</div>';\n\n    root.innerHTML = html;\n\n    document.getElementById('backBtn').onclick = function() { loadHome(state.page); };\n    var subBtn = document.getElementById('modeSub');\n    var dubBtn = document.getElementById('modeDub');\n    if (subBtn) subBtn.onclick = function() { state.mode = 'sub'; loadShowEpisodes(); };\n    if (dubBtn) dubBtn.onclick = function() { state.mode = 'dub'; loadShowEpisodes(); };\n\n    var epBtns = root.querySelectorAll('.ep-btn');\n    for (var j = 0; j < epBtns.length; j++) {\n      (function(btn) {\n        btn.onclick = function() {\n          playEpisode(btn.getAttribute('data-ep'));\n        };\n      })(epBtns[j]);\n    }\n\n    if (state.currentEp) {\n      fetchAndMountVideo(state.currentEp);\n    }\n  }\n\n  function playEpisode(epNo) {\n    state.currentEp = epNo;\n    renderDetail(null);\n    window.scrollTo(0, 0);\n  }\n\n  function fetchAndMountVideo(epNo) {\n    var box = document.getElementById('playerBox');\n    if (!box) return;\n    box.innerHTML = '<div class=\"status-msg\">Resolving Episode ' + esc(epNo) + ' (' + state.quality + 'p ' + state.mode.toUpperCase() + ')...</div>';\n\n    var url = '/api/episode-url?show_id=' + encodeURIComponent(state.show.id) +\n      '&ep_no=' + encodeURIComponent(epNo) +\n      '&mode=' + encodeURIComponent(state.mode) +\n      '&quality=' + encodeURIComponent(state.quality);\n\n    ajaxJson(url, function(err, meta) {\n      if (err || !meta) {\n        box.innerHTML = '<div class=\"error-box\" style=\"margin:12px;\">' + esc(err || 'Stream unavailable for this episode.') + '</div>';\n        return;\n      }\n      state.streamMeta = meta;\n      var playSrc = meta.play_url || ('/api/hls/playlist.m3u8?show_id=' + encodeURIComponent(state.show.id) + '&ep_no=' + encodeURIComponent(epNo) + '&mode=' + state.mode + '&quality=' + state.quality);\n      var absPlayUrl = window.location.protocol + '//' + window.location.host + playSrc;\n      var subHtml = '';\n      if (meta.subtitles && meta.subtitles.length) {\n        for (var s = 0; s < meta.subtitles.length; s++) {\n          var tr = meta.subtitles[s];\n          subHtml += '<track kind=\"subtitles\" srclang=\"' + esc(tr.lang || 'en') + '\" label=\"' + esc(tr.label || 'English') + '\" src=\"' + esc(tr.proxy_url) + '\"' + (s === 0 ? ' default' : '') + '>';\n        }\n      }\n\n      var idx = state.episodes.indexOf(epNo);\n      var prevEp = idx > 0 ? state.episodes[idx - 1] : null;\n      var nextEp = (idx >= 0 && idx < state.episodes.length - 1) ? state.episodes[idx + 1] : null;\n\n      var html = '<video id=\"vidEl\" controls playsinline preload=\"metadata\" crossorigin=\"anonymous\" src=\"' + esc(playSrc) + '\">' + subHtml + '</video>';\n      html += '<div class=\"player-bar\">';\n      html += '<div style=\"margin-bottom:8px;font-weight:700;\">Episode ' + esc(epNo) + ' &middot; ' + esc(meta.resolution || state.quality) + ' &middot; ' + (state.mode === 'dub' ? 'English Dub Voice' : 'Japanese Sub + CC') + '</div>';\n      html += '<div style=\"margin-bottom:6px;\">';\n      if (prevEp) html += '<button type=\"button\" class=\"btn\" id=\"pPrev\">&laquo; Ep ' + esc(prevEp) + '</button>';\n      if (nextEp) html += '<button type=\"button\" class=\"btn\" id=\"pNext\">Ep ' + esc(nextEp) + ' &raquo;</button>';\n      var quals = [\n        { id: '360', label: '360p (Low Data)' },\n        { id: '480', label: '480p' },\n        { id: '720', label: '720p HD' },\n        { id: '1080', label: '1080p' },\n        { id: 'auto', label: 'Auto' }\n      ];\n      for (var q = 0; q < quals.length; q++) {\n        var qv = quals[q];\n        html += '<button type=\"button\" class=\"btn' + (state.quality === qv.id ? ' btn-primary' : '') + '\" data-q=\"' + qv.id + '\">' + qv.label + '</button>';\n      }\n      html += '</div>';\n      html += '<div>';\n      html += '<button type=\"button\" class=\"btn' + (state.mode === 'sub' ? ' btn-primary' : '') + '\" id=\"pModeSub\">SUB Voice</button>';\n      html += '<button type=\"button\" class=\"btn' + (state.mode === 'dub' ? ' btn-primary' : '') + '\" id=\"pModeDub\">DUB Voice</button>';\n      if (meta.subtitles && meta.subtitles.length) {\n        html += '<button type=\"button\" class=\"btn btn-primary\" id=\"pSubToggle\">Subtitles: ON</button>';\n      }\n      html += '<a class=\"btn\" href=\"' + esc(absPlayUrl) + '\" target=\"_blank\">Open Stream (VLC / MX)</a>';\n      html += '</div></div>';\n\n      box.innerHTML = html;\n\n      var pPrev = document.getElementById('pPrev');\n      var pNext = document.getElementById('pNext');\n      if (pPrev) pPrev.onclick = function() { playEpisode(prevEp); };\n      if (pNext) pNext.onclick = function() { playEpisode(nextEp); };\n\n      var pModeSub = document.getElementById('pModeSub');\n      var pModeDub = document.getElementById('pModeDub');\n      if (pModeSub) pModeSub.onclick = function() { state.mode = 'sub'; fetchAndMountVideo(epNo); };\n      if (pModeDub) pModeDub.onclick = function() { state.mode = 'dub'; fetchAndMountVideo(epNo); };\n\n      var qBtns = box.querySelectorAll('[data-q]');\n      for (var k = 0; k < qBtns.length; k++) {\n        (function(b) {\n          b.onclick = function() {\n            state.quality = b.getAttribute('data-q');\n            fetchAndMountVideo(epNo);\n          };\n        })(qBtns[k]);\n      }\n\n      var vid = document.getElementById('vidEl');\n      if (vid) {\n        vid.muted = false;\n        vid.volume = 1.0;\n        var enableTrack = function() {\n          if (vid.textTracks && vid.textTracks.length > 0) {\n            vid.textTracks[0].mode = 'showing';\n          }\n        };\n        vid.addEventListener('loadedmetadata', enableTrack);\n        setTimeout(enableTrack, 400);\n\n        var subToggle = document.getElementById('pSubToggle');\n        if (subToggle) {\n          var subOn = true;\n          subToggle.onclick = function() {\n            subOn = !subOn;\n            if (vid.textTracks && vid.textTracks.length > 0) {\n              vid.textTracks[0].mode = subOn ? 'showing' : 'hidden';\n            }\n            subToggle.innerHTML = subOn ? 'Subtitles: ON' : 'Subtitles: OFF';\n            subToggle.className = subOn ? 'btn btn-primary' : 'btn';\n          };\n        }\n\n        if (vid.play) {\n          try { vid.play(); } catch (e) {}\n        }\n      }\n    });\n  }\n\n  document.getElementById('brandBtn').onclick = function() { loadHome(1); };\n  navHome.onclick = function() { loadHome(1); };\n  navAnime.onclick = function() { loadDirectory(1); };\n  navTop.onclick = function() { loadTop(1); };\n  searchForm.onsubmit = function(e) {\n    if (e && e.preventDefault) e.preventDefault();\n    var q = (searchInput.value || '').replace(/^\\s+|\\s+$/g, '');\n    if (q) loadSearch(q);\n    return false;\n  };\n\n  loadHome(1);\n})();\n</script>\n</body>\n</html>";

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

function signProxyParams(targetUrl, referer) {
  return crypto.createHmac('sha256', PROXY_HMAC_KEY).update(targetUrl + '|' + referer).digest('hex').slice(0, 32);
}
function verifyProxyParams(targetUrl, referer, sig) {
  if (!targetUrl || !sig || sig.length !== 32) return false;
  const expected = signProxyParams(targetUrl, referer);
  try {
    return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(sig, 'utf8'));
  } catch {
    return false;
  }
}
function buildSignedProxyUrl(routePath, targetUrl, referer) {
  const sig = signProxyParams(targetUrl, referer);
  const qs = new URLSearchParams({ u: targetUrl, r: referer, sig });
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
  const url = ALLANIME_API + '?variables=' + encodeURIComponent(JSON.stringify(variables)) + '&query=' + encodeURIComponent(query);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Referer: ALLANIME_REFERER, Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error('Catalog HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// AniList fallback when AllAnime is blocked
async function anilistGql(query, variables) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error('AniList HTTP ' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function mapAnilistShow(m) {
  return {
    id         : String(m.id),
    title      : m.title.english || m.title.romaji || 'Untitled',
    native_title: m.title.native || '',
    thumbnail_url: m.coverImage?.extraLarge || m.coverImage?.large || '',
    banner_url : m.bannerImage || m.coverImage?.extraLarge || '',
    episodes_sub: m.episodes || 0,
    episodes_dub: 0,
    latest_episode: m.episodes ? String(m.episodes) : '1',
    score      : m.averageScore ? Number((m.averageScore / 10).toFixed(1)) : null,
    status     : m.status || '',
    type       : m.format || 'TV',
    season     : m.season ? m.season + ' ' + (m.seasonYear || '') : null,
    genres     : m.genres || [],
    updated_at : '',
  };
}

async function getCatalogPageAniList({ sortBy = 'Latest_Update', query = '', page = 1, limit = 18 }) {
  const sort = sortBy === 'Top' ? 'SCORE_DESC' : 'UPDATED_AT_DESC';
  // Use different GQL depending on whether search query exists — AniList errors on null search
  const gql_search = `query($page:Int,$perPage:Int,$search:String,$sort:[MediaSort]){
    Page(page:$page,perPage:$perPage){
      pageInfo{total lastPage}
      media(type:ANIME,isAdult:false,search:$search,sort:$sort){
        id title{english romaji native} coverImage{extraLarge large}
        bannerImage episodes averageScore status format season seasonYear genres
      }
    }
  }`;
  const gql_browse = `query($page:Int,$perPage:Int,$sort:[MediaSort]){
    Page(page:$page,perPage:$perPage){
      pageInfo{total lastPage}
      media(type:ANIME,isAdult:false,sort:$sort){
        id title{english romaji native} coverImage{extraLarge large}
        bannerImage episodes averageScore status format season seasonYear genres
      }
    }
  }`;
  const vars = { page, perPage: limit, sort: [sort] };
  const json = query
    ? await anilistGql(gql_search, { ...vars, search: query })
    : await anilistGql(gql_browse, vars);
  const media = json?.data?.Page?.media || [];
  const total = json?.data?.Page?.pageInfo?.total || media.length;
  const items = media.map(mapAnilistShow).filter(s => s.id);
  return { items, page, limit, total, total_pages: Math.max(1, Math.ceil(total / limit)) };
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
  const search = { allowAdult: false, allowUnknown: false, sortBy };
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
  return {
    items,
    page,
    limit,
    total,
    total_pages: Math.max(1, Math.min(40, Math.ceil(total / limit))),
  };
}

async function getAnimeDetailsAniList(showId) {
  const gql = `query($id:Int){Media(id:$id,type:ANIME){
    id title{english romaji native} coverImage{extraLarge large} bannerImage
    description status format averageScore season seasonYear genres
    episodes studios{nodes{name}}
    mediaListEntry{status}
  }}`;
  const id_num = parseInt(showId, 10);
  if (!id_num) return null;
  const json = await anilistGql(gql, { id: id_num });
  const m = json?.data?.Media;
  if (!m) return null;
  const ep_count = m.episodes || 0;
  const ep_list  = Array.from({ length: ep_count }, (_, i) => String(i + 1));
  return {
    id           : String(m.id),
    title        : m.title.english || m.title.romaji || 'Untitled',
    title_english: m.title.english || '',
    native_title : m.title.native  || '',
    thumbnail_url: m.coverImage?.extraLarge || m.coverImage?.large || '',
    banner_url   : m.bannerImage || m.coverImage?.extraLarge || '',
    synopsis     : (m.description || '').replace(/<[^>]+>/g, ''),
    status       : m.status || '',
    type         : m.format || 'TV',
    score        : m.averageScore ? Number((m.averageScore / 10).toFixed(1)) : null,
    season       : m.season ? m.season + ' ' + (m.seasonYear || '') : null,
    genres       : m.genres || [],
    studios      : (m.studios?.nodes || []).map(s => s.name),
    duration_min : null,
    episodes_sub : ep_count,
    episodes_dub : 0,
    _subList     : ep_list,
    _dubList     : [],
  };
}

async function getAnimeDetails(showId) {
  const q = `query($showId: String!) {
    show(_id: $showId) {
      _id name englishName nativeName thumbnail banner description status type
      score season genres studios episodeDuration airedStart availableEpisodes availableEpisodesDetail
    }
  }`;
  let json;
  try { json = await allanimeGql(q, { showId }); }
  catch { return getAnimeDetailsAniList(showId); }
  const s = json?.data?.show;
  if (!s) return getAnimeDetailsAniList(showId);
  const subList = Array.isArray(s?.availableEpisodesDetail?.sub) ? s.availableEpisodesDetail.sub : [];
  const dubList = Array.isArray(s?.availableEpisodesDetail?.dub) ? s.availableEpisodesDetail.dub : [];
  const durMs = Number(s.episodeDuration || 0);
  return {
    id: String(s._id),
    title: s.englishName || s.name || 'Untitled',
    title_english: s.englishName || '',
    native_title: s.nativeName || '',
    thumbnail_url: cleanImageUrl(s.thumbnail),
    banner_url: cleanImageUrl(s.banner) || cleanImageUrl(s.thumbnail),
    synopsis: s.description || '',
    status: s.status || '',
    type: s.type || 'TV',
    score: typeof s.score === 'number' && s.score > 0 ? Number(s.score.toFixed(2)) : null,
    season: s.season || null,
    genres: Array.isArray(s.genres) ? s.genres : [],
    studios: Array.isArray(s.studios) ? s.studios : [],
    duration_min: durMs > 0 ? Math.round(durMs / 60000) : null,
    episodes_sub: Number(s?.availableEpisodes?.sub || subList.length || 0),
    episodes_dub: Number(s?.availableEpisodes?.dub || dubList.length || 0),
    _subList: subList,
    _dubList: dubList,
  };
}

// --- Stream & Subtitle Resolver (HiAnime -> ZokoAnime HLS + WebVTT) ---
const slugCache = new Map();
const epListCache = new Map();
const streamCache = new Map();
const catalogCache = new Map();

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

function rewriteM3u8Playlist(rawText, baseUrl, referer, targetQuality) {
  let workingText = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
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
  return workingText.split('\n').map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('#')) {
      if (!trimmed.includes('URI="')) return line;
      return line.replace(/URI="([^"]+)"/g, (_m, uri) => {
        try {
          const abs = new URL(uri, baseUrl).toString();
          if (!validateExternalMediaUrl(abs)) return 'URI="' + uri + '"';
          const isPl = /\.m3u8(\?|$)/i.test(abs) || trimmed.startsWith('#EXT-X-MEDIA:');
          return 'URI="' + buildSignedProxyUrl(isPl ? '/api/hls/manifest.m3u8' : '/api/hls/seg.ts', abs, referer) + '"';
        } catch { return 'URI="' + uri + '"'; }
      });
    }
    try {
      const abs = new URL(trimmed, baseUrl).toString();
      if (!validateExternalMediaUrl(abs)) return line;
      const isNested = /\.m3u8(\?|$)/i.test(abs) || trimmed.includes('index.m3u8');
      return buildSignedProxyUrl(isNested ? '/api/hls/manifest.m3u8' : '/api/hls/seg.ts', abs, referer);
    } catch { return line; }
  }).join('\n');
}

async function resolvePlayableStream(showId, epNo, mode, quality) {
  const cacheKey = showId + ':' + epNo + ':' + mode + ':' + quality;
  const cached = streamCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 600000) return cached.result;

  const details = await getAnimeDetails(showId).catch(() => null);
  const title = details?.title || showId;
  const altTitle = details?.native_title || details?.title_english || '';

  const hit = await findHiAnimeMatch(showId, title, altTitle);
  if (!hit) return null;
  const episodes = await fetchHiAnimeEpisodes(hit.numId);
  const epFloat = parseFloat(epNo);
  const matchedEp = episodes.find((e) => e.epNo === epNo)
    || episodes.find((e) => parseFloat(e.epNo) === epFloat)
    || episodes[Math.max(0, Math.min(episodes.length - 1, Math.round(epFloat) - 1))];
  if (!matchedEp) return null;

  const serversRaw = await fetchText(HIANIME_BASE + '/api/theme/episode/servers?episodeId=' + matchedEp.epId, { Referer: HIANIME_BASE + '/' });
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
  const chosenHash = mode === 'dub' ? (dubHash || subHash) : (subHash || dubHash);
  if (!chosenHash) return null;

  const embedUrl = Buffer.from(chosenHash, 'base64').toString('utf8').trim();
  const safeEmbed = validateExternalMediaUrl(embedUrl);
  if (!safeEmbed) return null;
  const embedHtml = await fetchText(safeEmbed.toString(), { Referer: HIANIME_BASE + '/' });
  const blobMatch = embedHtml.match(/window\.__P="([^"]+)"/);
  if (!blobMatch) return null;

  const decoded = decodeZokoBlob(blobMatch[1]);
  const masterUrl = typeof decoded?.src === 'string' ? decoded.src.trim() : '';
  if (!masterUrl || !validateExternalMediaUrl(masterUrl)) return null;
  const referer = safeEmbed.origin + '/';

  let variants = [];
  try {
    const masterText = await fetchText(masterUrl, { Referer: referer });
    if (masterText.includes('#EXTM3U')) variants = parseMasterVariants(masterText, masterUrl);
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

  const result = {
    url: masterUrl,
    referer,
    isHls: true,
    resolution: resolvedRes,
    availableQualities: availQuals.length ? availQuals : ['360p', '720p', '1080p'],
    variants,
    subtitles,
    availableModes,
    provider: 'zokoanime',
  };
  streamCache.set(cacheKey, { result, ts: Date.now() });
  return result;
}

// --- API Routes ---
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', app: 'AeroPahe', worker: WORKER_URL || 'direct' });
});

app.get('/api/recent', async (req, res) => {
  const page  = Math.max(1, Math.min(20, parseInt(String(req.query.page  || '1'),  10) || 1));
  const limit = Math.max(6, Math.min(36, parseInt(String(req.query.limit || '18'), 10) || 18));
  const key   = 'recent:' + page + ':' + limit;
  const cached = catalogCache.get(key);
  if (cached && Date.now() - cached.ts < 300000) return res.json(cached.data);
  try {
    let r;
    try { r = await getCatalogPage({ sortBy: 'Latest_Update', page, limit }); }
    catch { r = await getCatalogPageAniList({ sortBy: 'Latest_Update', page, limit }); }
    const payload = { data: r.items, page: r.page, total: r.total, total_pages: r.total_pages };
    if (r.items.length) catalogCache.set(key, { data: payload, ts: Date.now() });
    res.json(payload);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/top', async (req, res) => {
  const page  = Math.max(1, Math.min(20, parseInt(String(req.query.page  || '1'),  10) || 1));
  const limit = Math.max(6, Math.min(36, parseInt(String(req.query.limit || '24'), 10) || 24));
  const key   = 'top:' + page + ':' + limit;
  const cached = catalogCache.get(key);
  if (cached && Date.now() - cached.ts < 300000) return res.json(cached.data);
  try {
    let r;
    try { r = await getCatalogPage({ sortBy: 'Top', page, limit }); }
    catch { r = await getCatalogPageAniList({ sortBy: 'Top', page, limit }); }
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
    const tryMain = async (opts) => { try { return await getCatalogPage(opts); } catch { return getCatalogPageAniList(opts); } };
    if (letter !== 'ALL') {
      r = await tryMain({ sortBy, genre, query: letter === '#' ? '0' : letter.toLowerCase(), page, limit: 36 });
      const filtered = r.items.filter((it) => {
        const ch = it.title.trim().charAt(0).toUpperCase();
        return letter === '#' ? !/[A-Z]/.test(ch) : ch === letter;
      });
      if (filtered.length) r.items = filtered;
    } else {
      r = await tryMain({ sortBy, genre, page, limit });
    }
    res.json({ data: r.items, page: r.page, total: r.total, total_pages: r.total_pages, genres: POPULAR_GENRES });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || req.query.query || '').trim();
  if (!q) return res.status(400).json({ error: 'Search query required' });
  try {
    let r;
    try { r = await getCatalogPage({ sortBy: 'Top', query: q, page: 1, limit: 30 }); }
    catch { r = await getCatalogPageAniList({ sortBy: 'Top', query: q, page: 1, limit: 30 }); }
    res.json({ data: r.items });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/anime/:id', async (req, res) => {
  const { id } = req.params;
  if (!VALID_ID.test(id)) return res.status(400).json({ error: 'Invalid anime ID' });
  try {
    const d = await getAnimeDetails(id);
    if (!d) return res.status(404).json({ error: 'Anime not found' });
    const { _subList, _dubList, ...clean } = d;
    res.json(clean);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/episodes/:id', async (req, res) => {
  const { id } = req.params;
  if (!VALID_ID.test(id)) return res.status(400).json({ error: 'Invalid anime ID' });
  const mode = cleanMode(req.query.mode);
  try {
    const d = await getAnimeDetails(id);
    if (!d) return res.status(404).json({ error: 'Anime not found' });
    const raw = mode === 'dub' ? d._dubList : d._subList;
    const episodes = raw.map(String).sort((a, b) => parseFloat(a) - parseFloat(b));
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
    res.json({
      episode_url: resolved.url,
      play_url: '/api/hls/playlist.m3u8?' + qs.toString(),
      master_play_url: '/api/hls/playlist.m3u8?' + masterQs.toString(),
      mode,
      available_modes: resolved.availableModes,
      resolution: resolved.resolution,
      is_hls: true,
      available_qualities: resolved.availableQualities,
      variants: resolved.variants.map((v) => ({
        quality: v.quality,
        height: v.height,
        bandwidth: v.bandwidth,
        estimated_mbps: v.estimatedMbps,
        estimated_mb_per_min: v.estimatedMbPerMin,
        proxy_url: '/api/hls/playlist.m3u8?' + new URLSearchParams({ show_id: showId, ep_no: epNo, mode, quality: String(v.height || v.quality) }).toString(),
      })),
      subtitles: resolved.subtitles.map((s) => ({
        lang: s.lang,
        label: s.label,
        is_default: s.isDefault,
        proxy_url: buildSignedProxyUrl('/api/hls/subs.vtt', s.url, resolved.referer),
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
    const up = await fetch(safeUrl.toString(), { headers: { 'User-Agent': UA, Referer: resolved.referer }, redirect: 'follow' });
    if (!up.ok) return res.status(502).json({ error: 'Upstream HTTP ' + up.status });
    const rawText = await up.text();
    const rewritten = rewriteM3u8Playlist(rawText, up.url || safeUrl.toString(), resolved.referer, quality);
    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(rewritten);
  } catch (e) { res.status(502).json({ error: e.message }); }
});

app.get('/api/hls/manifest.m3u8', async (req, res) => {
  const target = String(req.query.u || '');
  const referer = String(req.query.r || '');
  const sig = String(req.query.sig || '');
  if (!verifyProxyParams(target, referer, sig)) return res.status(403).json({ error: 'Invalid signature' });
  const safeUrl = validateExternalMediaUrl(target);
  if (!safeUrl) return res.status(400).json({ error: 'Invalid URL' });
  try {
    const up = await fetch(safeUrl.toString(), { headers: { 'User-Agent': UA, ...(referer ? { Referer: referer } : {}) }, redirect: 'follow' });
    if (!up.ok) return res.status(502).json({ error: 'Upstream HTTP ' + up.status });
    const rewritten = rewriteM3u8Playlist(await up.text(), up.url || safeUrl.toString(), referer);
    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(rewritten);
  } catch (e) { res.status(502).json({ error: e.message }); }
});

app.get('/api/hls/seg.ts', async (req, res) => {
  const target = String(req.query.u || '');
  const referer = String(req.query.r || '');
  const sig = String(req.query.sig || '');
  if (!verifyProxyParams(target, referer, sig)) return res.status(403).json({ error: 'Invalid signature' });
  const safeUrl = validateExternalMediaUrl(target);
  if (!safeUrl) return res.status(400).json({ error: 'Invalid URL' });
  try {
    const headers = { 'User-Agent': UA, Accept: '*/*' };
    if (referer) headers.Referer = referer;
    if (req.headers.range) headers.Range = req.headers.range;
    const up = await fetch(safeUrl.toString(), { headers, redirect: 'follow' });
    if (!up.ok && up.status !== 206) return res.status(502).json({ error: 'Segment HTTP ' + up.status });
    res.status(up.status);
    res.setHeader('Content-Type', /\.key(\?|$)/i.test(safeUrl.pathname) ? 'application/octet-stream' : 'video/mp2t');
    const len = up.headers.get('content-length');
    if (len) res.setHeader('Content-Length', len);
    const rng = up.headers.get('content-range');
    if (rng) res.setHeader('Content-Range', rng);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    if (up.body) {
      const stream = Readable.fromWeb(up.body);
      req.on('close', () => stream.destroy());
      stream.pipe(res);
    } else res.end();
  } catch (e) { res.status(502).json({ error: e.message }); }
});

app.get('/api/hls/subs.vtt', async (req, res) => {
  const target = String(req.query.u || '');
  const referer = String(req.query.r || '');
  const sig = String(req.query.sig || '');
  if (!verifyProxyParams(target, referer, sig)) return res.status(403).json({ error: 'Invalid signature' });
  const safeUrl = validateExternalMediaUrl(target);
  if (!safeUrl) return res.status(400).json({ error: 'Invalid URL' });
  try {
    const up = await fetch(safeUrl.toString(), { headers: { 'User-Agent': UA, ...(referer ? { Referer: referer } : {}) }, redirect: 'follow' });
    if (!up.ok) return res.status(502).json({ error: 'Subtitle HTTP ' + up.status });
    let txt = await up.text();
    if (!txt.trimStart().startsWith('WEBVTT')) {
      txt = 'WEBVTT\n\n' + txt.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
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

app.get('/api/download', async (req, res) => {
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
    const up = await fetch(safeUrl.toString(), { headers: { 'User-Agent': UA, Referer: resolved.referer }, redirect: 'follow' });
    if (!up.ok) return res.status(502).json({ error: 'Upstream HTTP ' + up.status });
    const origin = req.protocol + '://' + req.get('host');
    const rewritten = rewriteM3u8Playlist(await up.text(), up.url || safeUrl.toString(), resolved.referer, quality)
      .replace(/\/api\/hls\//g, origin + '/api/hls/');
    const filename = sanitizeFilename(showId) + '_E' + epNo + '_' + mode + '_' + quality + '.m3u8';
    res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="' + filename + '"');
    res.send(rewritten);
  } catch (e) { res.status(502).json({ error: e.message }); }
});

// Always return JSON for unknown /api/* routes (never HTML <!DOCTYPE>)
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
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
  console.log('[aeropahe] listening on :' + PORT);
});
