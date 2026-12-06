'use strict';

const express          = require('express');
const axios            = require('axios');
const cors             = require('cors');
const path             = require('path');
const { Readable }     = require('stream');

const app  = express();
const PORT = process.env.PORT || 10000;

const WORKER_URL  = (process.env.WORKER_URL  || '').replace(/\/+$/, '');
const REANIME     = 'https://reanime.cz';
const FLIXCLOUD   = 'https://flixcloud.cc';
const UA          = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:120.0) Gecko/20100101 Firefox/120.0';

const re_client = axios.create({
    baseURL     : REANIME,
    timeout     : 20000,
    maxRedirects: 10,
    headers     : { 'User-Agent': UA, 'Referer': REANIME + '/', 'Origin': REANIME },
});

const fx_client = axios.create({
    baseURL     : FLIXCLOUD,
    timeout     : 20000,
    maxRedirects: 10,
    headers     : { 'User-Agent': UA, 'Referer': FLIXCLOUD + '/', 'Origin': FLIXCLOUD },
});

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/ping', (_, res) => res.send('ok'));

// ── Worker helpers ────────────────────────────────────────────────────────────

async function worker_json(endpoint) {
    const resp = await fetch(WORKER_URL + endpoint, { headers: { 'Accept': 'application/json' } });
    const text = await resp.text();
    let data;
    try { data = JSON.parse(text); } catch { throw new Error('Worker returned non-JSON'); }
    if (!resp.ok) throw new Error(data.error || `Worker ${resp.status}`);
    return data;
}

async function worker_stream(endpoint, range_header, res) {
    const hdrs = {};
    if (range_header) hdrs['Range'] = range_header;
    const upstream = await fetch(WORKER_URL + endpoint, { headers: hdrs });
    res.status(upstream.status);
    for (const h of ['content-type','content-length','content-range','accept-ranges','content-disposition']) {
        const v = upstream.headers.get(h);
        if (v) res.setHeader(h, v);
    }
    res.setHeader('Cache-Control', 'no-store');
    if (upstream.body) Readable.fromWeb(upstream.body).pipe(res);
    else res.end();
}

// ── ReAnime helpers ───────────────────────────────────────────────────────────

function extract_m3u8(html) {
    const pats = [
        /["']([^"']*fetch\d*\.flixcloud\.cc[^"']*master\.m3u8[^"']*)/,
        /"url"\s*:\s*"([^"]+\.m3u8[^"]*)"/,
        /file:\s*["']([^"']+\.m3u8[^"']*)/,
        /hls\.loadSource\(["']([^"']+)/,
        /source:\s*["']([^"']+\.m3u8[^"']*)/,
        /["']([^"']+\.m3u8\?[^"']*token[^"']*)/,
    ];
    for (const re of pats) {
        const m = html.match(re);
        if (m && m[1] && m[1].startsWith('http')) return m[1];
    }
    return null;
}

function extract_mp4(html) {
    const pats = [
        /["']([^"']*fetch\d*\.flixcloud\.cc[^"']*\.mp4[^"']*)/,
        /"url"\s*:\s*"([^"]+\.mp4[^"]*)"/,
        /file:\s*["']([^"']+\.mp4[^"']*)/,
    ];
    for (const re of pats) {
        const m = html.match(re);
        if (m && m[1] && m[1].startsWith('http')) return m[1];
    }
    return null;
}

async function resolve_flixcloud(embed_url) {
    try {
        const r    = await fx_client.get(embed_url);
        const html = r.data;
        const m3u8 = extract_m3u8(html);
        if (m3u8) return { url: m3u8, type: 'm3u8' };
        const mp4  = extract_mp4(html);
        if (mp4)  return { url: mp4,  type: 'mp4' };
        return null;
    } catch { return null; }
}

// ── API routes ────────────────────────────────────────────────────────────────

// Search — tries Worker first, falls back to ReAnime
app.get('/api/search', async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) return res.status(400).json({ error: 'query required' });

    if (WORKER_URL) {
        try {
            const data = await worker_json(`/search?query=${encodeURIComponent(q)}`);
            const items = (Array.isArray(data) ? data : []).map(a => ({
                session  : a.id,
                title    : a.title,
                poster   : '',
                episodes : a.episodes_sub || '?',
                type     : 'TV',
                source   : 'worker',
            }));
            if (items.length) return res.json({ data: items });
        } catch {}
    }

    try {
        const r     = await re_client.get(`/api/v1/search?q=${encodeURIComponent(q)}&limit=30`);
        const raw   = r.data.data || r.data.results || r.data || [];
        const items = raw.map(a => ({
            session  : a.slug || a.id,
            title    : a.title || a.name,
            poster   : a.poster || a.image || a.cover || '',
            episodes : a.episodes || '?',
            type     : a.type || 'TV',
            source   : 'reanime',
        }));
        res.json({ data: items });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// Recent/trending
app.get('/api/recent', async (req, res) => {
    try {
        const r     = await re_client.get('/api/v1/anime?sort=latest&limit=30');
        const raw   = r.data.data || r.data.results || r.data || [];
        const items = raw.map(a => ({
            session     : a.slug || a.id,
            anime_title : a.title || a.name,
            poster      : a.poster || a.image || a.cover || '',
            episode     : a.episodes || '',
        }));
        res.json({ data: items });
    } catch {
        try {
            const r2    = await re_client.get('/api/v1/search?q=naruto&limit=20');
            const raw   = r2.data.data || r2.data.results || r2.data || [];
            const items = raw.map(a => ({
                session     : a.slug || a.id,
                anime_title : a.title || a.name,
                poster      : a.poster || a.image || a.cover || '',
                episode     : '',
            }));
            res.json({ data: items });
        } catch (e) { res.status(500).json({ error: e.message }); }
    }
});

// Episodes — ReAnime
app.get('/api/episodes', async (req, res) => {
    const { session, page = 1 } = req.query;
    if (!session) return res.status(400).json({ error: 'session required' });
    try {
        const [info_r, ep_r] = await Promise.all([
            re_client.get(`/api/v1/anime/${session}`),
            re_client.get(`/api/v1/anime/${session}/episodes`),
        ]);
        const info       = info_r.data.data || info_r.data;
        const anilist_id = info.anilist_id || info.anilistId || null;
        const poster     = info.poster || info.image || info.cover || '';
        const title      = info.title || info.name || session;
        const raw        = ep_r.data.data || ep_r.data.episodes || ep_r.data || [];

        const per_page = 50;
        const start    = (parseInt(page) - 1) * per_page;
        const slice    = raw.slice(start, start + per_page);

        const episodes = slice.map(ep => ({
            anime_id   : session,
            anilist_id : anilist_id,
            session    : String(ep.episode || ep.number || ep.ep || ep.id),
            episode    : String(ep.episode || ep.number || ep.ep || ep.id),
            snapshot   : ep.thumbnail || ep.image || poster,
        }));

        res.json({ data: episodes, last_page: Math.ceil(raw.length / per_page), total: raw.length, poster, title, anilist_id });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// Worker episodes (AllAnime)
app.get('/api/episodes-worker', async (req, res) => {
    const { id, mode = 'sub' } = req.query;
    if (!id || !WORKER_URL) return res.status(400).json({ error: 'id and WORKER_URL required' });
    try {
        const data = await worker_json(`/episodes/${encodeURIComponent(id)}?mode=${mode}`);
        res.json(data);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// Stream resolution — tries ReAnime FlixCloud, falls back to Worker
app.get('/api/stream', async (req, res) => {
    const { anime_id, ep_no, anilist_id, source = 'auto' } = req.query;
    if (!anime_id || !ep_no) return res.status(400).json({ error: 'anime_id and ep_no required' });

    // Try Worker (AllAnime) if available and source not forced reanime
    if (WORKER_URL && source !== 'reanime') {
        try {
            const data = await worker_json(`/episode_url?show_id=${encodeURIComponent(anime_id)}&ep_no=${encodeURIComponent(ep_no)}&quality=best&mode=sub`);
            if (data.episode_url) {
                return res.json({ streams: [{ url: `/api/play?show_id=${encodeURIComponent(anime_id)}&ep_no=${encodeURIComponent(ep_no)}&quality=best&mode=sub`, type: 'proxy', label: 'Worker Sub', via: 'worker' }], via: 'worker' });
            }
        } catch {}
    }

    // ReAnime FlixCloud path
    try {
        let al_id = anilist_id;
        if (!al_id) {
            const info_r = await re_client.get(`/api/v1/anime/${anime_id}`);
            const info   = info_r.data.data || info_r.data;
            al_id        = info.anilist_id || info.anilistId || null;
        }
        if (!al_id) return res.status(404).json({ error: 'could not resolve anilist id' });

        const flix_r    = await re_client.get(`/api/flix/${al_id}/${ep_no}`);
        const flix      = flix_r.data;
        const sub_srvs  = flix.sub  || flix.servers?.sub  || [];
        const dub_srvs  = flix.dub  || flix.servers?.dub  || [];
        const all_srvs  = [...sub_srvs, ...dub_srvs];
        if (!all_srvs.length) return res.status(404).json({ error: 'no servers from reanime' });

        const streams = [];
        for (const srv of all_srvs.slice(0, 4)) {
            const embed = srv.dataLink || srv.link || srv.url || srv.embedUrl;
            if (!embed) continue;
            const resolved = await resolve_flixcloud(embed);
            if (resolved) {
                streams.push({ url: resolved.url, type: resolved.type, referer: FLIXCLOUD, label: (srv.serverName || 'HD') + ' ' + (srv.dataType || 'sub').toUpperCase(), via: 'reanime' });
                if (streams.length >= 3) break;
            }
        }
        if (!streams.length) return res.status(404).json({ error: 'flixcloud extraction failed' });
        res.json({ streams, via: 'reanime' });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// Worker play/download endpoints
app.get('/api/play', async (req, res) => {
    if (!WORKER_URL) return res.status(503).json({ error: 'worker not configured' });
    const { show_id, ep_no, quality = 'best', mode = 'sub' } = req.query;
    try {
        await worker_stream(`/play?show_id=${encodeURIComponent(show_id)}&ep_no=${encodeURIComponent(ep_no)}&quality=${quality}&mode=${mode}`, req.headers.range, res);
    } catch (e) { res.status(502).json({ error: e.message }); }
});

app.get('/api/download-worker', async (req, res) => {
    if (!WORKER_URL) return res.status(503).json({ error: 'worker not configured' });
    const { show_id, ep_no, quality = 'best', mode = 'sub', title = '' } = req.query;
    try {
        await worker_stream(`/download?show_id=${encodeURIComponent(show_id)}&ep_no=${encodeURIComponent(ep_no)}&quality=${quality}&mode=${mode}&title=${encodeURIComponent(title)}`, null, res);
    } catch (e) { res.status(502).json({ error: e.message }); }
});

// Generic proxy for FlixCloud streams
app.get('/api/proxy-stream', async (req, res) => {
    const { url, referer } = req.query;
    if (!url) return res.status(400).send('url required');
    try {
        const hdrs = { 'User-Agent': UA, 'Referer': referer || FLIXCLOUD + '/', 'Origin': referer || FLIXCLOUD, 'Accept': '*/*' };
        if (req.headers.range) hdrs['Range'] = req.headers.range;
        const r = await axios.get(url, { headers: hdrs, responseType: 'stream', timeout: 30000, maxRedirects: 10 });
        res.set('Content-Type', r.headers['content-type'] || 'video/mp4');
        res.set('Accept-Ranges', 'bytes');
        res.set('Access-Control-Allow-Origin', '*');
        if (r.headers['content-length']) res.set('Content-Length', r.headers['content-length']);
        if (r.headers['content-range'])  res.set('Content-Range',  r.headers['content-range']);
        r.data.pipe(res);
    } catch (e) { res.status(500).send(e.message); }
});

app.get('/api/proxy-m3u8', async (req, res) => {
    const { url, referer } = req.query;
    if (!url) return res.status(400).send('url required');
    try {
        const r        = await axios.get(url, { headers: { 'User-Agent': UA, 'Referer': referer || FLIXCLOUD + '/' }, responseType: 'text', maxRedirects: 10 });
        const base_url = url.substring(0, url.lastIndexOf('/') + 1);
        const rewritten = r.data.replace(/^(?!#)(.+)$/gm, (line) => {
            const src = line.trim().startsWith('http') ? line.trim() : base_url + line.trim();
            return `/api/proxy-segment?url=${encodeURIComponent(src)}&referer=${encodeURIComponent(referer || '')}`;
        });
        res.set('Content-Type', 'application/vnd.apple.mpegurl');
        res.send(rewritten);
    } catch (e) { res.status(500).send(e.message); }
});

app.get('/api/proxy-segment', async (req, res) => {
    const { url, referer } = req.query;
    if (!url) return res.status(400).send('url required');
    try {
        const r = await axios.get(url, { headers: { 'User-Agent': UA, 'Referer': referer || FLIXCLOUD + '/' }, responseType: 'arraybuffer', maxRedirects: 10 });
        res.set('Content-Type', r.headers['content-type'] || 'video/mp2t');
        res.send(r.data);
    } catch (e) { res.status(500).send(e.message); }
});

app.listen(PORT, () => console.log(`[aero] :${PORT} worker=${WORKER_URL || 'none'}`));
