'use strict';

const express = require('express');
const cors    = require('cors');
const path    = require('path');
const { Readable } = require('stream');

const app  = express();
const PORT = process.env.PORT || 10000;

// Set WORKER_URL in Render environment variables (no trailing slash)
const WORKER_URL = (process.env.WORKER_URL || 'https://your-anime-worker.your-subdomain.workers.dev').replace(/\/+$/, '');

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const VALID_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const VALID_EP = /^[0-9]{1,5}(\.[0-9]{1,2})?$/;
const VALID_QUALITIES = new Set(['best', 'worst', '1080', '720', '480', '360', '1080p', '720p', '480p', '360p']);

function cleanMode(mode) {
    return mode === 'dub' ? 'dub' : 'sub';
}

function cleanQuality(q) {
    const val = String(q || 'best').toLowerCase().trim();
    return VALID_QUALITIES.has(val) ? val : 'best';
}

async function workerJson(endpoint, options = {}) {
    const resp = await fetch(`${WORKER_URL}${endpoint}`, {
        ...options,
        headers: {
            'Accept': 'application/json',
            ...(options.headers || {}),
        },
    });
    const text = await resp.text();
    let data;
    try {
        data = JSON.parse(text);
    } catch {
        throw new Error(`Upstream returned non-JSON (${resp.status})`);
    }
    if (!resp.ok) {
        const err = new Error(data.error || `Worker error ${resp.status}`);
        err.status = resp.status;
        throw err;
    }
    return data;
}

// Health check + worker verification
app.get('/api/health', async (req, res) => {
    try {
        const info = await workerJson('/');
        res.json({ status: 'ok', worker: WORKER_URL, upstream: info });
    } catch (err) {
        res.status(502).json({ status: 'error', error: err.message });
    }
});

// Search anime via Cloudflare Worker
app.get('/api/search', async (req, res) => {
    const q = String(req.query.q || req.query.query || '').trim();
    if (!q) return res.status(400).json({ error: 'query required' });

    try {
        const results = await workerJson(`/search?query=${encodeURIComponent(q)}`);
        res.json({ data: results });
    } catch (err) {
        res.status(err.status || 500).json({ error: err.message });
    }
});

// Anime details (poster, synopsis, status, sub/dub counts)
app.get('/api/anime/:id', async (req, res) => {
    const { id } = req.params;
    if (!VALID_ID.test(id)) return res.status(400).json({ error: 'invalid anime id' });

    try {
        const details = await workerJson(`/anime/${encodeURIComponent(id)}`);
        res.json(details);
    } catch (err) {
        res.status(err.status || 500).json({ error: err.message });
    }
});

// Batch thumbnails
app.post('/api/thumbnails', async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((id) => VALID_ID.test(String(id))).slice(0, 40) : [];
    if (!ids.length) return res.status(400).json({ error: 'ids array required' });

    try {
        const thumbs = await workerJson('/thumbnails', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ids }),
        });
        res.json(thumbs);
    } catch (err) {
        res.status(err.status || 500).json({ error: err.message });
    }
});

// Episodes list (sub or dub)
app.get('/api/episodes/:id', async (req, res) => {
    const { id } = req.params;
    if (!VALID_ID.test(id)) return res.status(400).json({ error: 'invalid anime id' });
    const mode = cleanMode(req.query.mode);

    try {
        const data = await workerJson(`/episodes/${encodeURIComponent(id)}?mode=${mode}`);
        res.json(data);
    } catch (err) {
        res.status(err.status || 500).json({ error: err.message });
    }
});

// Episode metadata & thumbnails
app.get('/api/episode_info', async (req, res) => {
    const showId = String(req.query.show_id || '');
    const epNo   = String(req.query.ep_no || '');
    if (!VALID_ID.test(showId) || !VALID_EP.test(epNo)) {
        return res.status(400).json({ error: 'valid show_id and ep_no required' });
    }

    try {
        const info = await workerJson(`/episode_info?show_id=${encodeURIComponent(showId)}&ep_no=${encodeURIComponent(epNo)}`);
        res.json(info);
    } catch (err) {
        res.status(err.status || 500).json({ error: err.message });
    }
});

// Direct resolved stream URL
app.get('/api/episode_url', async (req, res) => {
    const showId  = String(req.query.show_id || '');
    const epNo    = String(req.query.ep_no || '');
    const mode    = cleanMode(req.query.mode);
    const quality = cleanQuality(req.query.quality);

    if (!VALID_ID.test(showId) || !VALID_EP.test(epNo)) {
        return res.status(400).json({ error: 'valid show_id and ep_no required' });
    }

    try {
        const data = await workerJson(
            `/episode_url?show_id=${encodeURIComponent(showId)}&ep_no=${encodeURIComponent(epNo)}&quality=${encodeURIComponent(quality)}&mode=${mode}`
        );
        res.json(data);
    } catch (err) {
        res.status(err.status || 500).json({ error: err.message });
    }
});

// Stream video directly via Cloudflare Worker with Range support for seeking
app.get('/api/play', async (req, res) => {
    const showId  = String(req.query.show_id || '');
    const epNo    = String(req.query.ep_no || '');
    const mode    = cleanMode(req.query.mode);
    const quality = cleanQuality(req.query.quality);

    if (!VALID_ID.test(showId) || !VALID_EP.test(epNo)) {
        return res.status(400).json({ error: 'valid show_id and ep_no required' });
    }

    try {
        const headers = {};
        if (req.headers.range) headers['Range'] = req.headers.range;

        const upstream = await fetch(
            `${WORKER_URL}/play?show_id=${encodeURIComponent(showId)}&ep_no=${encodeURIComponent(epNo)}&quality=${encodeURIComponent(quality)}&mode=${mode}`,
            { headers }
        );

        if (!upstream.ok && upstream.status !== 206) {
            return res.status(upstream.status).json({ error: `Upstream playback error (${upstream.status})` });
        }

        res.status(upstream.status);
        for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'content-disposition']) {
            const val = upstream.headers.get(h);
            if (val) res.setHeader(h, val);
        }
        res.setHeader('Cache-Control', 'no-store');

        if (upstream.body) {
            Readable.fromWeb(upstream.body).pipe(res);
        } else {
            res.end();
        }
    } catch (err) {
        res.status(502).json({ error: err.message });
    }
});

// Download video directly via Cloudflare Worker
app.get('/api/download', async (req, res) => {
    const showId  = String(req.query.show_id || '');
    const epNo    = String(req.query.ep_no || '');
    const mode    = cleanMode(req.query.mode);
    const quality = cleanQuality(req.query.quality);
    const title   = req.query.title ? String(req.query.title).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100) : '';

    if (!VALID_ID.test(showId) || !VALID_EP.test(epNo)) {
        return res.status(400).json({ error: 'valid show_id and ep_no required' });
    }

    try {
        const qs = new URLSearchParams({ show_id: showId, ep_no: epNo, quality, mode });
        if (title) qs.set('title', title);

        const upstream = await fetch(`${WORKER_URL}/download?${qs.toString()}`);
        if (!upstream.ok) {
            return res.status(upstream.status).json({ error: `Upstream download error (${upstream.status})` });
        }

        res.status(upstream.status);
        for (const h of ['content-type', 'content-length', 'content-disposition']) {
            const val = upstream.headers.get(h);
            if (val) res.setHeader(h, val);
        }

        if (upstream.body) {
            Readable.fromWeb(upstream.body).pipe(res);
        } else {
            res.end();
        }
    } catch (err) {
        res.status(502).json({ error: err.message });
    }
});

app.listen(PORT, () => {
    console.log(`[aero] server on :${PORT} -> worker ${WORKER_URL}`);
});
