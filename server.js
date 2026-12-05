'use strict';

const express = require('express');
const axios   = require('axios');
const cors    = require('cors');
const path    = require('path');

const app  = express();
const PORT = process.env.PORT || 3000;

const ALLANIME_API  = 'https://api.allmanga.to';
const ALLANIME_REFR = 'https://allmanga.to';
const ANILIST_API   = 'https://graphql.anilist.co';

const agent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:150.0) Gecko/20100101 Firefox/150.0';

const al_client = axios.create({
    baseURL : ALLANIME_API,
    timeout : 20000,
    headers : { 'User-Agent': agent, 'Referer': ALLANIME_REFR, 'Origin': ALLANIME_REFR },
});

const anilist_client = axios.create({
    baseURL : ANILIST_API,
    timeout : 15000,
    headers : { 'Content-Type': 'application/json', 'Accept': 'application/json' },
});

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/ping', (_, res) => res.send('ok'));

async function allanime_gql(query, variables) {
    const r = await al_client.post('/api', { query, variables });
    return r.data;
}

async function anilist_gql(query, variables) {
    const r = await anilist_client.post('', { query, variables });
    return r.data;
}

app.get('/api/recent', async (req, res) => {
    try {
        const data = await anilist_gql(`
            query { Page(page:1,perPage:30) { media(type:ANIME,sort:TRENDING_DESC,isAdult:false) {
                id title { english romaji } coverImage { large } episodes status
            }}}
        `, {});
        const items = (data.data.Page.media || []).map(m => ({
            session     : String(m.id),
            anime_title : m.title.english || m.title.romaji,
            poster      : m.coverImage.large,
            episode     : m.episodes || '?',
        }));
        res.json({ data: items });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/search', async (req, res) => {
    const q = req.query.q;
    if (!q) return res.status(400).json({ error: 'query required' });
    try {
        const data = await anilist_gql(`
            query($search:String) { Page(page:1,perPage:30) { media(type:ANIME,search:$search,isAdult:false) {
                id title { english romaji } coverImage { large } episodes format status
            }}}
        `, { search: q });
        const items = (data.data.Page.media || []).map(m => ({
            session  : String(m.id),
            title    : m.title.english || m.title.romaji,
            poster   : m.coverImage.large,
            type     : m.format || 'TV',
            episodes : m.episodes || '?',
        }));
        res.json({ data: items });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// AniList id → AllAnime show id
async function resolve_allanime_id(anilist_id, title) {
    const search_gql = `
        query($search:SearchInput $limit:Int $page:Int $translationType:VaildTranslationTypeEnumType $countryOrigin:VaildCountryOriginEnumType) {
            shows(search:$search limit:$limit page:$page translationType:$translationType countryOrigin:$countryOrigin) {
                edges { _id name englishName availableEpisodes availableEpisodesDetail }
            }
        }`;
    const r = await allanime_gql(search_gql, {
        search: { allowAdult: false, allowUnknown: false, query: title },
        limit: 10, page: 1, translationType: 'sub', countryOrigin: 'JP',
    });
    const edges = r.data.shows.edges || [];
    return edges.length ? edges[0]._id : null;
}

app.get('/api/episodes', async (req, res) => {
    const { session, page = 1 } = req.query;
    if (!session) return res.status(400).json({ error: 'session required' });
    try {
        const meta = await anilist_gql(`
            query($id:Int) { Media(id:$id,type:ANIME) {
                title { english romaji } episodes coverImage { large }
            }}
        `, { id: parseInt(session) });

        const media    = meta.data.Media;
        const title    = media.title.english || media.title.romaji;
        const al_id    = await resolve_allanime_id(session, title);

        if (!al_id) return res.status(404).json({ error: 'anime not found on AllAnime' });

        const ep_gql = `query($showId:String!) { show(_id:$showId) { availableEpisodesDetail } }`;
        const ep_r   = await allanime_gql(ep_gql, { showId: al_id });
        const detail = ep_r.data.show.availableEpisodesDetail;
        const sub_eps = (detail.sub || []).sort((a, b) => parseFloat(a) - parseFloat(b));

        const per_page = 50;
        const start    = (parseInt(page) - 1) * per_page;
        const slice    = sub_eps.slice(start, start + per_page);

        const episodes = slice.map(ep => ({
            anime_id : al_id,
            session  : String(ep),
            episode  : String(ep),
            snapshot : '',
            duration : '',
        }));

        res.json({ data: episodes, last_page: Math.ceil(sub_eps.length / per_page), total: sub_eps.length, al_id });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

const decode_map = {
    '79':'A','7a':'B','7b':'C','7c':'D','7d':'E','7e':'F','7f':'G','70':'H','71':'I','72':'J','73':'K','74':'L','75':'M','76':'N','77':'O',
    '68':'P','69':'Q','6a':'R','6b':'S','6c':'T','6d':'U','6e':'V','6f':'W','60':'X','61':'Y','62':'Z',
    '59':'a','5a':'b','5b':'c','5c':'d','5d':'e','5e':'f','5f':'g','50':'h','51':'i','52':'j','53':'k','54':'l','55':'m','56':'n','57':'o',
    '48':'p','49':'q','4a':'r','4b':'s','4c':'t','4d':'u','4e':'v','4f':'w','40':'x','41':'y','42':'z',
    '08':'0','09':'1','0a':'2','0b':'3','0c':'4','0d':'5','0e':'6','0f':'7','00':'8','01':'9',
    '15':'-','16':'.','67':'_','46':'~','02':':','17':'/','07':'?','1b':'#','63':'[','65':']','78':'@',
    '19':'!','1c':'$','1e':'&','10':'(','11':')','12':'*','13':'+','14':',','03':';','05':'=','1d':'%',
};

function decode_provider_id(hex) {
    let result = '';
    for (let i = 0; i < hex.length; i += 2) result += decode_map[hex.substring(i, i + 2)] || '';
    return result.replace('/clock', '/clock.json');
}

async function get_stream_links(show_id, ep_no, mode = 'sub') {
    const ep_gql = `
        query($showId:String! $translationType:VaildTranslationTypeEnumType! $episodeString:String!) {
            episode(showId:$showId translationType:$translationType episodeString:$episodeString) {
                episodeString sourceUrls
            }
        }`;
    const r         = await allanime_gql(ep_gql, { showId: show_id, translationType: mode, episodeString: String(ep_no) });
    const ep        = r.data.episode;
    if (!ep || !ep.sourceUrls) return [];

    const raw      = JSON.stringify(ep.sourceUrls).replace(/\\u002F/g,'/').replace(/\\\//g,'/').replace(/\\u0026/g,'&');
    const sources  = [];
    const re       = /"sourceUrl":"([^"]+)"[^}]*"sourceName":"([^"]+)"/g;
    let m;
    while ((m = re.exec(raw)) !== null) {
        let url  = m[1];
        const name = m[2];
        if (url.startsWith('--')) url = decode_provider_id(url.substring(2));
        sources.push({ name, url });
    }

    const links = [];
    for (const src of sources) {
        if (!src.url || src.url.includes('youtube') || src.url.includes('tools.fast4speed')) continue;
        try {
            const fetch_url = src.url.startsWith('http') ? src.url : `https://allmanga.to${src.url}`;
            const pr = await axios.get(fetch_url, {
                headers: { 'User-Agent': agent, 'Referer': ALLANIME_REFR },
                timeout: 8000,
            });
            const pd = pr.data;
            if (pd.links) {
                for (const lk of pd.links) {
                    if (lk.link && (lk.link.includes('.mp4') || lk.link.includes('.m3u8'))) {
                        links.push({ url: lk.link, resolution: lk.resolutionStr || 'auto', provider: src.name });
                    }
                }
            }
        } catch { continue; }
    }
    return links;
}

app.get('/api/stream', async (req, res) => {
    const { anime_id, ep_no, mode = 'sub' } = req.query;
    if (!anime_id || !ep_no) return res.status(400).json({ error: 'anime_id and ep_no required' });
    try {
        const links = await get_stream_links(anime_id, ep_no, mode);
        if (!links.length) return res.status(404).json({ error: 'no streams found' });
        links.sort((a, b) => (parseInt(b.resolution) || 0) - (parseInt(a.resolution) || 0));
        res.json({ links, best: links[0] });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/proxy-stream', async (req, res) => {
    const { url } = req.query;
    if (!url) return res.status(400).send('url required');
    try {
        const headers = { 'User-Agent': agent, 'Referer': ALLANIME_REFR, 'Origin': ALLANIME_REFR, 'Accept': '*/*' };
        if (req.headers.range) headers['Range'] = req.headers.range;
        const r = await axios.get(url, { headers, responseType: 'stream', timeout: 30000 });
        res.set('Content-Type', r.headers['content-type'] || 'video/mp4');
        res.set('Accept-Ranges', 'bytes');
        res.set('Access-Control-Allow-Origin', '*');
        if (r.headers['content-length']) res.set('Content-Length', r.headers['content-length']);
        if (r.headers['content-range']) res.set('Content-Range', r.headers['content-range']);
        r.data.pipe(res);
    } catch (e) { res.status(500).send(e.message); }
});

app.get('/api/proxy-m3u8', async (req, res) => {
    const { url } = req.query;
    if (!url) return res.status(400).send('url required');
    try {
        const r        = await axios.get(url, { headers: { 'User-Agent': agent, 'Referer': ALLANIME_REFR }, responseType: 'text' });
        const base_url = url.substring(0, url.lastIndexOf('/') + 1);
        const rewritten = r.data.replace(/^(?!#)(.+)$/gm, (line) => {
            const src = line.trim().startsWith('http') ? line.trim() : base_url + line.trim();
            return `/api/proxy-segment?url=${encodeURIComponent(src)}`;
        });
        res.set('Content-Type', 'application/vnd.apple.mpegurl');
        res.send(rewritten);
    } catch (e) { res.status(500).send(e.message); }
});

app.get('/api/proxy-segment', async (req, res) => {
    const { url } = req.query;
    if (!url) return res.status(400).send('url required');
    try {
        const r = await axios.get(url, { headers: { 'User-Agent': agent, 'Referer': ALLANIME_REFR }, responseType: 'arraybuffer' });
        res.set('Content-Type', r.headers['content-type'] || 'video/mp2t');
        res.send(r.data);
    } catch (e) { res.status(500).send(e.message); }
});

app.listen(PORT, () => console.log(`[aero] server :${PORT}`));
