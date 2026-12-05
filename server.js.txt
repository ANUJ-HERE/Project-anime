'use strict';

const express    = require('express');
const axios      = require('axios');
const cors       = require('cors');
const path       = require('path');

const app  = express();
const PORT = process.env.PORT || 3000;

const pahe_base = 'https://animepahe.ru';

const default_headers = {
    'User-Agent'      : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept'          : 'application/json, text/plain, */*',
    'Accept-Language' : 'en-US,en;q=0.9',
    'Referer'         : pahe_base + '/',
    'Origin'          : pahe_base,
};

const pahe_client = axios.create({
    baseURL        : pahe_base,
    headers        : default_headers,
    timeout        : 15000,
    withCredentials: false,
});

const kwik_client = axios.create({
    headers: {
        ...default_headers,
        'Referer': pahe_base + '/',
    },
    timeout        : 15000,
    maxRedirects   : 5,
    withCredentials: false,
});

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function extract_m3u8_from_kwik(html, kwik_url) {
    const packed_re  = /eval\(function\(p,a,c,k,e,d\).*?\)\)/s;
    const packed     = html.match(packed_re);
    if (!packed) return null;

    const unpacked = unpack_p_a_c_k_e_r(packed[0]);
    const m3u8_re  = /https?:\/\/[^\s'"]+\.m3u8[^\s'"]*/;
    const m3u8     = unpacked.match(m3u8_re);
    if (m3u8) return m3u8[0];

    const direct_re = /source src="([^"]+\.m3u8[^"]*)"/;
    const direct    = html.match(direct_re);
    return direct ? direct[1] : null;
}

function unpack_p_a_c_k_e_r(packed_str) {
    try {
        const regex   = /\('([^']+)',\s*(\d+),\s*(\d+),\s*'([^']+)'\.split\('\|'\)/;
        const match   = packed_str.match(regex);
        if (!match) return packed_str;

        let [, p, a, c, k] = match;
        a = parseInt(a);
        const words = k.split('|');
        const lookup = {};

        for (let i = 0; i < words.length; i++) {
            if (words[i]) lookup[i.toString(a > 10 ? 36 : a)] = words[i];
        }

        return p.replace(/\b\w+\b/g, (w) => lookup[w] || w);
    } catch {
        return packed_str;
    }
}

function base36_encode(n) {
    if (n < 36) return n.toString(36);
    return base36_encode(Math.floor(n / 36)) + (n % 36).toString(36);
}

app.get('/api/search', async (req, res) => {
    const q = req.query.q;
    if (!q) return res.status(400).json({ error: 'query required' });

    try {
        const response = await pahe_client.get(`/api?m=search&q=${encodeURIComponent(q)}&l=16`);
        res.json(response.data);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/episodes', async (req, res) => {
    const { session, page = 1 } = req.query;
    if (!session) return res.status(400).json({ error: 'session required' });

    try {
        const response = await pahe_client.get(`/api?m=release&id=${session}&sort=episode_asc&page=${page}`);
        res.json(response.data);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/links', async (req, res) => {
    const { anime_id, session } = req.query;
    if (!anime_id || !session) return res.status(400).json({ error: 'anime_id and session required' });

    try {
        const response = await pahe_client.get(`/api?m=links&id=${anime_id}&session=${session}&p=kwik`);
        res.json(response.data);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/stream', async (req, res) => {
    const { kwik_url } = req.query;
    if (!kwik_url) return res.status(400).json({ error: 'kwik_url required' });

    try {
        const response = await kwik_client.get(kwik_url, {
            headers: { 'Referer': pahe_base + '/' },
        });

        const m3u8 = extract_m3u8_from_kwik(response.data, kwik_url);
        if (!m3u8) return res.status(500).json({ error: 'failed to extract stream url' });

        const kwik_host = new URL(kwik_url).origin;
        res.json({ stream_url: m3u8, referer: kwik_host });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/proxy-m3u8', async (req, res) => {
    const { url, referer } = req.query;
    if (!url) return res.status(400).json({ error: 'url required' });

    try {
        const response = await axios.get(url, {
            headers: {
                ...default_headers,
                'Referer': referer || pahe_base + '/',
            },
            responseType: 'text',
        });

        const base_url   = url.substring(0, url.lastIndexOf('/') + 1);
        const rewritten  = response.data.replace(
            /^(?!#)(.+\.ts.*|.+\.m3u8.*)$/gm,
            (line) => {
                if (line.startsWith('http')) return `/api/proxy-segment?url=${encodeURIComponent(line)}&referer=${encodeURIComponent(referer || '')}`;
                return `/api/proxy-segment?url=${encodeURIComponent(base_url + line)}&referer=${encodeURIComponent(referer || '')}`;
            }
        );

        res.set('Content-Type', 'application/vnd.apple.mpegurl');
        res.send(rewritten);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/proxy-segment', async (req, res) => {
    const { url, referer } = req.query;
    if (!url) return res.status(400).send('url required');

    try {
        const response = await axios.get(url, {
            headers: {
                ...default_headers,
                'Referer': referer || pahe_base + '/',
            },
            responseType: 'arraybuffer',
        });

        const content_type = response.headers['content-type'] || 'video/mp2t';
        res.set('Content-Type', content_type);
        res.send(response.data);
    } catch (err) {
        res.status(500).send(err.message);
    }
});

app.get('/api/recent', async (req, res) => {
    try {
        const response = await pahe_client.get('/api?m=airing&page=1');
        res.json(response.data);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.listen(PORT, () => console.log(`[aero] server on :${PORT}`));
