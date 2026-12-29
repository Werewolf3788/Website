/* ============================================================================
 * COTW Great One photos -> GitHub (mounted on ww-discord-auth)
 *
 *   POST /cotw/greatone-photo   { idToken, killId, image }  -> { url }
 *   POST /cotw/great-one        { idToken, harvestId, image } -> { url }  (alias)
 *   GET  /steam/art/:appid                                 -> { art, poster }
 *   GET  /steam/art?appid=                                 -> { art, poster }
 *
 * Photos land in Images/cotw-greatones/{friendCode}/{killId}.jpg on main.
 * GitHub key: Key Vault user_secrets/{DISCORD_APP_OWNER_KEY}/github_token
 * (env GITHUB_TOKEN overrides). The PAT never goes to the browser.
 * Commits use [skip ci] so a photo does not start a site deploy.
 * ========================================================================== */
'use strict';
const express = require('express');

const REPO = process.env.OVERLAY_REPO || 'Werewolf3788/website';
const BRANCH = process.env.COTW_PHOTO_BRANCH || process.env.OVERLAY_BRANCH || 'main';
const DIR = 'Images/cotw-greatones';
const SITE_ORIGINS = ['https://entertainment-71888.web.app', 'https://entertainment-71888.firebaseapp.com', 'https://werewolf3788.github.io', 'https://supportmylocalcommunity.com', 'https://www.supportmylocalcommunity.com'];
const MAX_B64 = 700000;
const UPLOADS_PER_HOUR = 20;

function mountCotwPhoto(app, { admin, fetchFn, cors: baseCors }) {
  const db = () => admin.database();
  const doFetch = fetchFn || fetch;
  const cors = (req, res) => {
    const o = req.headers.origin;
    if (o && SITE_ORIGINS.includes(o)) { res.setHeader('Access-Control-Allow-Origin', o); res.setHeader('Vary', 'Origin'); }
    else baseCors(req, res);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  };

  async function urlOk(url) {
    try {
      const r = await doFetch(url, { method: 'HEAD', redirect: 'follow' });
      if (r.ok) return true;
      if (r.status === 405 || r.status === 403) return (await doFetch(url, { method: 'GET', redirect: 'follow' })).ok;
      return false;
    } catch (e) { return false; }
  }
  async function steamArt(appid) {
    const classic = [
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900_2x.jpg`,
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`,
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_capsule.jpg`,
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`,
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/capsule_616x353.jpg`
    ];
    for (const u of classic) if (await urlOk(u)) return u;
    const input = encodeURIComponent(JSON.stringify({ ids: [{ appid: Number(appid) }], context: { language: 'english', country_code: 'US', steam_realm: 1 }, data_request: { include_assets: true } }));
    const j = await doFetch('https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=' + input).then(r => r.ok ? r.json() : null).catch(() => null);
    const a = j && j.response && j.response.store_items && j.response.store_items[0] && j.response.store_items[0].assets;
    const file = a && (a.library_capsule_2x || a.library_capsule || a.header_2x || a.header || a.main_capsule);
    if (file) {
      const hashed = `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/${file}`;
      if (await urlOk(hashed)) return hashed;
    }
    try {
      const r = await doFetch('https://store.steampowered.com/api/appdetails?appids=' + appid);
      const body = await r.json();
      const d = body && body[appid] && body[appid].data;
      if (d && (d.header_image || d.capsule_image)) return d.header_image || d.capsule_image;
    } catch (e) {}
    return classic[3];
  }

  let tok = { v: '', at: 0 };
  async function ghToken() {
    if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN.trim();
    if (tok.v && Date.now() - tok.at < 300000) return tok.v;
    const owner = process.env.DISCORD_APP_OWNER_KEY; let v = '';
    if (owner) { try { v = String((await db().ref('user_secrets/' + owner + '/github_token').once('value')).val() || '').trim(); } catch (e) { console.error('[cotw photo key]', e && e.message); } }
    tok = { v, at: Date.now() }; return v;
  }
  async function gh(method, path, body) {
    const t = await ghToken(); if (!t) throw Object.assign(new Error('no github_token in Key Vault'), { code: 'NOKEY' });
    const r = await doFetch('https://api.github.com/repos/' + REPO + '/contents/' + path + (method === 'GET' ? '?ref=' + BRANCH : ''), {
      method, headers: { Authorization: 'Bearer ' + t, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'ww-cotw-photo', 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    });
    return { status: r.status, json: await r.json().catch(() => null) };
  }

  const hits = new Map();
  function limited(ip) {
    const now = Date.now(), list = (hits.get(ip) || []).filter(t => now - t < 3600000);
    list.push(now); hits.set(ip, list); if (hits.size > 5000) hits.clear();
    return list.length > UPLOADS_PER_HOUR;
  }

  async function sendArt(req, res, appid) {
    cors(req, res); res.setHeader('Cache-Control', 'public, max-age=86400');
    if (!/^\d{1,10}$/.test(appid)) return res.status(400).json({ error: 'bad appid' });
    try {
      const art = await steamArt(appid);
      res.json({ appid, art, poster: art });
    } catch (e) {
      console.error('[steam art]', e && e.message);
      res.status(502).json({ error: 'try again' });
    }
  }

  async function savePhoto(req, res) {
    cors(req, res);
    try {
      const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      if (limited(ip)) return res.status(429).json({ error: 'Too many uploads - wait a bit and try again.' });
      const b = req.body || {};
      const tokUser = String(b.idToken || (req.headers.authorization || '').replace(/^Bearer /i, '')).trim();
      if (!tokUser) return res.status(401).json({ error: 'Sign in to upload a Great One photo.' });
      let decoded;
      try { decoded = await admin.auth().verifyIdToken(tokUser); } catch (e) { return res.status(401).json({ error: 'Sign in to upload a Great One photo.' }); }
      let email = String(decoded.email || '').toLowerCase();
      if (!email && decoded.uid && admin.auth().getUser) {
        try { email = String((await admin.auth().getUser(decoded.uid)).email || '').toLowerCase(); } catch (e) {}
      }
      if (!email) return res.status(401).json({ error: 'Sign in to upload a Great One photo.' });
      const emailKey = email.replace(/@/g, '_at_').replace(/\./g, '_');
      const code = String((await db().ref('users/' + emailKey + '/friend_code').once('value')).val() || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!code) return res.status(400).json({ error: 'Friend code missing on this account.' });
      const killId = String(b.killId || b.harvestId || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
      if (!killId) return res.status(400).json({ error: 'Missing kill id.' });
      let raw = String(b.image || '');
      const m = raw.match(/^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/i);
      if (m) raw = m[2];
      raw = raw.replace(/\s+/g, '');
      if (!raw || raw.length > MAX_B64) return res.status(400).json({ error: 'Photo is missing or too large.' });
      let buf;
      try { buf = Buffer.from(raw, 'base64'); } catch (e) { return res.status(400).json({ error: 'Photo could not be read.' }); }
      if (buf.length < 32 || buf.length > 500000) return res.status(400).json({ error: 'Photo is missing or too large.' });
      const path = DIR + '/' + code + '/' + killId + '.jpg';
      let sha = '';
      const existing = await gh('GET', path);
      if (existing.status === 200 && existing.json && existing.json.sha) sha = existing.json.sha;
      const body = {
        message: 'COTW Great One photo ' + code + '/' + killId + ' [skip ci]',
        content: buf.toString('base64'), branch: BRANCH,
        committer: { name: 'Pack Hub', email: 'cotw-photos@users.noreply.github.com' }
      };
      if (sha) body.sha = sha;
      let r = await gh('PUT', path, body);
      if (r.status === 409 || r.status === 422) {
        const again = await gh('GET', path); if (again.json && again.json.sha) body.sha = again.json.sha;
        r = await gh('PUT', path, body);
      }
      if (r.status !== 200 && r.status !== 201) {
        console.error('[cotw photo]', r.status, JSON.stringify(r.json).slice(0, 300));
        return res.status(502).json({ error: (r.status === 401 || r.status === 403 || r.status === 404)
          ? 'Photo saving is switched off right now (the site’s GitHub key can’t write files).'
          : 'GitHub didn’t accept the photo (' + r.status + '). Try again.' });
      }
      const url = 'https://raw.githubusercontent.com/' + REPO + '/' + BRANCH + '/' + path;
      res.json({ url, path });
    } catch (e) {
      console.error('[cotw photo]', e && e.message);
      res.status(e && e.code === 'NOKEY' ? 503 : 500).json({ error: e && e.code === 'NOKEY' ? 'Photo saving isn’t set up yet (no GitHub key).' : 'Could not save the photo right now. Try again.' });
    }
  }

  const jsonBody = express.json({ limit: '800kb' });
  app.options('/cotw/greatone-photo', (req, res) => { cors(req, res); res.status(204).end(); });
  app.options('/cotw/great-one', (req, res) => { cors(req, res); res.status(204).end(); });
  app.options('/steam/art/:appid', (req, res) => { cors(req, res); res.status(204).end(); });
  app.options('/steam/art', (req, res) => { cors(req, res); res.status(204).end(); });

  app.get('/steam/art/:appid', (req, res) => sendArt(req, res, String(req.params.appid || '')));
  app.get('/steam/art', (req, res) => sendArt(req, res, String(req.query.appid || '').replace(/\D/g, '')));
  app.post('/cotw/greatone-photo', jsonBody, savePhoto);
  app.post('/cotw/great-one', jsonBody, savePhoto);
}

module.exports = { mountCotwPhoto };
