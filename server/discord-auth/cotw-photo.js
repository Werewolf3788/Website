/* ============================================================================
 * COTW Great One photos -> GitHub (mounted on ww-discord-auth)
 *
 *   POST /cotw/great-one     { idToken, harvestId, image }  -> { url, path }
 *   GET  /steam/art?appid=   public Steam poster lookup     -> { appid, poster }
 *
 * Photos are committed to the Website repo (Images/cotw/great-ones/...), never
 * Firebase Storage. The GitHub key stays on the server:
 *   Key Vault  user_secrets/{DISCORD_APP_OWNER_KEY}/github_token
 *   (env GITHUB_TOKEN overrides)
 * Branch: COTW_PHOTO_BRANCH, else OVERLAY_BRANCH, else Claude-Test.
 * ========================================================================== */
'use strict';
const express = require('express');

const REPO = process.env.OVERLAY_REPO || 'Werewolf3788/Website';
const BRANCH = process.env.COTW_PHOTO_BRANCH || process.env.OVERLAY_BRANCH || 'Claude-Test';
const SITE_ORIGINS = [
  'https://entertainment-71888.web.app',
  'https://entertainment-71888.firebaseapp.com',
  'https://werewolf3788.github.io',
  'https://supportmylocalcommunity.com',
  'https://www.supportmylocalcommunity.com'
];
const MAX_IMAGE = 900000;          // ~900 KB decoded JPEG
const UPLOADS_PER_HOUR = 20;
const ART_CACHE_MS = 6 * 3600 * 1000;

function mountCotwPhoto(app, { admin, fetchFn, cors: baseCors }) {
  const db = () => admin.database();
  const cors = (req, res) => {
    const o = req.headers.origin;
    if (o && SITE_ORIGINS.includes(o)) { res.setHeader('Access-Control-Allow-Origin', o); res.setHeader('Vary', 'Origin'); }
    else baseCors(req, res);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  };

  app.options('/cotw/great-one', (req, res) => { cors(req, res); res.status(204).end(); });
  app.options('/steam/art', (req, res) => { cors(req, res); res.status(204).end(); });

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
    const r = await fetchFn('https://api.github.com/repos/' + REPO + '/contents/' + path + (method === 'GET' ? '?ref=' + BRANCH : ''), {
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

  const artCache = new Map();
  async function urlOk(url) {
    try {
      const r = await fetchFn(url, { method: 'HEAD', redirect: 'follow' });
      if (r.ok) return true;
      if (r.status === 405 || r.status === 403) {
        const g = await fetchFn(url, { method: 'GET', redirect: 'follow' });
        return g.ok;
      }
      return false;
    } catch (e) { return false; }
  }
  async function resolveArt(appid) {
    const hit = artCache.get(appid);
    if (hit && Date.now() - hit.at < ART_CACHE_MS) return hit.poster;
    const classic = [
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900_2x.jpg`,
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`,
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`,
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/capsule_616x353.jpg`
    ];
    for (const u of classic) if (await urlOk(u)) { artCache.set(appid, { at: Date.now(), poster: u }); return u; }
    try {
      const r = await fetchFn('https://store.steampowered.com/api/appdetails?appids=' + appid);
      const j = await r.json();
      const d = j && j[appid] && j[appid].data;
      const poster = (d && (d.header_image || d.capsule_image)) || '';
      artCache.set(appid, { at: Date.now(), poster });
      return poster;
    } catch (e) { return ''; }
  }

  app.get('/steam/art', async (req, res) => {
    cors(req, res);
    const appid = String(req.query.appid || '').replace(/\D/g, '');
    if (!appid) return res.status(400).json({ error: 'appid required' });
    try {
      const poster = await resolveArt(appid);
      if (!poster) return res.status(404).json({ error: 'no art' });
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.json({ appid, poster });
    } catch (e) { res.status(502).json({ error: 'try again' }); }
  });

  app.post('/cotw/great-one', express.json({ limit: '1.4mb' }), async (req, res) => {
    cors(req, res);
    try {
      const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      if (limited(ip)) return res.status(429).json({ error: 'Too many uploads - wait a bit and try again.' });
      const b = req.body || {};
      let uid = '';
      try { uid = (await admin.auth().verifyIdToken(String(b.idToken || ''))).uid; } catch (e) { return res.status(401).json({ error: 'Sign in again, then retry.' }); }
      const user = await admin.auth().getUser(uid);
      const email = String(user.email || '').toLowerCase();
      if (!email) return res.status(403).json({ error: 'This account has no email.' });
      const emailKey = email.replace(/@/g, '_at_').replace(/\./g, '_');
      const code = String((await db().ref('users/' + emailKey + '/friend_code').once('value')).val() || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!code) return res.status(403).json({ error: 'Save a friend code in Settings first.' });
      const harvestId = String(b.harvestId || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
      if (!harvestId) return res.status(400).json({ error: 'Missing kill id.' });
      const raw = String(b.image || '');
      const m = raw.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i);
      if (!m) return res.status(400).json({ error: 'Send a JPEG, PNG or WebP photo.' });
      const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
      if (!buf.length || buf.length > MAX_IMAGE) return res.status(400).json({ error: 'That photo is too large.' });
      const ext = m[1].toLowerCase() === 'png' ? 'png' : m[1].toLowerCase() === 'webp' ? 'webp' : 'jpg';
      const path = 'Images/cotw/great-ones/' + code + '/' + harvestId + '.' + ext;
      const existing = await gh('GET', path);
      const body = {
        message: 'COTW Great One photo ' + code + '/' + harvestId + ' [skip ci]',
        content: buf.toString('base64'),
        branch: BRANCH,
        committer: { name: 'Pack Hub', email: 'pack-hub@users.noreply.github.com' }
      };
      if (existing.status === 200 && existing.json && existing.json.sha) body.sha = existing.json.sha;
      let put = await gh('PUT', path, body);
      if (put.status === 409 || put.status === 422) {
        const again = await gh('GET', path);
        if (again.json && again.json.sha) body.sha = again.json.sha;
        put = await gh('PUT', path, body);
      }
      if (put.status !== 200 && put.status !== 201) {
        console.error('[cotw photo]', put.status, JSON.stringify(put.json).slice(0, 300));
        return res.status(put.status === 401 || put.status === 403 || put.status === 404 ? 503 : 502).json({
          error: (put.status === 401 || put.status === 403 || put.status === 404)
            ? 'Photo saving is switched off right now (the site’s GitHub key can’t write files).'
            : 'GitHub didn’t accept the photo. Try again.'
        });
      }
      const url = 'https://raw.githubusercontent.com/' + REPO + '/' + BRANCH + '/' + path;
      res.json({ url, path });
    } catch (e) {
      console.error('[cotw photo]', e && e.message);
      res.status(e && e.code === 'NOKEY' ? 503 : 500).json({ error: e && e.code === 'NOKEY' ? 'Photo saving isn’t set up yet (no GitHub key).' : 'Could not save the photo right now.' });
    }
  });
}

module.exports = { mountCotwPhoto };
