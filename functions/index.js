// "No ads" payments for the whole site (bought on no-ads.html, also from Sawdust Valley's No ads button).
// createCheckout: starts a Stripe Checkout for 1, 7 or 30 ad-free days.
// claimNoAds: no-ads.html calls this after checkout; it asks Stripe whether the session was really paid
// and returns the ad-free end time. Each paid session maps to one fixed end time, so sharing the link gives nothing extra.
// If the buyer is signed in (Authorization: Bearer <Firebase ID token>), the days are added once to noads/{uid}
// so the pass works on their other devices.
const { onRequest } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
const Stripe = require('stripe');

admin.initializeApp();
const db = admin.database();

const PLANS = { 1: 99, 7: 500, 30: 1000 }; // days -> price in US cents
const SITE = 'https://entertainment-71888.web.app';

// The Stripe secret key lives in the Realtime Database at /user_secrets/STRIPE_SECRET_KEY (never in the game code).
let stripe;
async function getStripe() {
  if (!stripe) {
    const key = (await db.ref('user_secrets/STRIPE_SECRET_KEY').get()).val();
    if (!key) throw new Error('STRIPE_SECRET_KEY missing at /user_secrets');
    stripe = new Stripe(key);
  }
  return stripe;
}

exports.createCheckout = onRequest({ cors: true }, async (req, res) => {
  const days = Number(req.body?.days ?? req.query.days);
  if (!PLANS[days]) return res.status(400).json({ error: 'days must be 1, 7 or 30' });
  // where to send the buyer afterwards: a path on this site only
  let back = String(req.body?.return ?? req.query.return ?? '/');
  if (!/^\/(?!\/)[^\s\\]*$/.test(back) || back.length > 300) back = '/';
  try {
    const session = await (await getStripe()).checkout.sessions.create({
      mode: 'payment',
      line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: PLANS[days], product_data: { name: `No ads on the whole site for ${days} day${days > 1 ? 's' : ''}` } } }],
      metadata: { days: String(days) },
      success_url: SITE + '/no-ads?return=' + encodeURIComponent(back) + '&session_id={CHECKOUT_SESSION_ID}',
      cancel_url: SITE + back,
    });
    res.json({ url: session.url });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'could not start checkout' });
  }
});

exports.claimNoAds = onRequest({ cors: true }, async (req, res) => {
  const id = String(req.query.session_id || '');
  if (!/^cs_[A-Za-z0-9_]+$/.test(id)) return res.status(400).json({ error: 'bad session id' });
  try {
    const ref = db.ref('noads_claims/' + id);
    let claim = (await ref.get()).val();
    if (!claim) {
      const session = await (await getStripe()).checkout.sessions.retrieve(id);
      const days = Number(session.metadata?.days);
      if (session.payment_status !== 'paid' || !PLANS[days]) return res.status(402).json({ error: 'not paid' });
      // transaction so two quick calls for the same session agree on one end time
      const until = Date.now() + days * 864e5;
      claim = (await ref.transaction(cur => cur || { until, days, paidAt: Date.now() })).snapshot.val();
    }
    let accountUntil = null;
    const tok = (req.get('Authorization') || '').replace(/^Bearer /, '');
    if (tok) {
      const uid = (await admin.auth().verifyIdToken(tok).catch(() => null))?.uid;
      // link each paid session to one account, once, so re-claiming never adds days twice
      const linked = uid && (await ref.child('uid').transaction(cur => cur || uid)).snapshot.val() === uid;
      if (linked) {
        const acc = db.ref('noads/' + uid);
        const applied = (await ref.child('applied').transaction(cur => cur ? undefined : true)).committed;
        if (applied) await acc.child('until').transaction(cur => Math.max(cur || 0, Date.now()) + claim.days * 864e5);
        accountUntil = (await acc.child('until').get()).val();
      }
    }
    res.json({ until: Math.max(claim.until, accountUntil || 0), days: claim.days });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'could not check payment' });
  }
});

// COTW Great One photos: signed-in hunter uploads a JPEG; this function commits it to GitHub.
// GitHub key: /user_secrets/{OWNER}/github_token or GITHUB_TOKEN. Never sent to the browser.
const GH_REPO = process.env.OVERLAY_REPO || 'Werewolf3788/website';
const GH_BRANCH = process.env.OVERLAY_BRANCH || 'main';
async function githubToken() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN.trim();
  const owner = process.env.DISCORD_APP_OWNER_KEY || 'raykevin71888_at_gmail_com';
  return String((await db.ref('user_secrets/' + owner + '/github_token').get()).val() || '').trim();
}
async function ghContents(method, path, body) {
  const t = await githubToken();
  if (!t) throw Object.assign(new Error('no github_token'), { code: 'NOKEY' });
  const r = await fetch('https://api.github.com/repos/' + GH_REPO + '/contents/' + path + (method === 'GET' ? '?ref=' + GH_BRANCH : ''), {
    method, headers: { Authorization: 'Bearer ' + t, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'ww-cotw-photo', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: r.status, json: await r.json().catch(() => null) };
}

exports.uploadCotwGreatOne = onRequest({ cors: true }, async (req, res) => {
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const tok = String((req.body && req.body.idToken) || (req.get('Authorization') || '').replace(/^Bearer /i, '')).trim();
    if (!tok) return res.status(401).json({ error: 'Sign in to upload a Great One photo.' });
    const decoded = await admin.auth().verifyIdToken(tok).catch(() => null);
    if (!decoded || !decoded.email) return res.status(401).json({ error: 'Sign in to upload a Great One photo.' });
    const emailKey = String(decoded.email).toLowerCase().replace(/@/g, '_at_').replace(/\./g, '_');
    const code = String((await db.ref('users/' + emailKey + '/friend_code').get()).val() || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!code) return res.status(400).json({ error: 'Friend code missing on this account.' });
    const killId = String((req.body && (req.body.killId || req.body.harvestId)) || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
    if (!killId) return res.status(400).json({ error: 'Missing kill id.' });
    let raw = String((req.body && req.body.image) || '');
    const m = raw.match(/^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/i);
    if (m) raw = m[2];
    raw = raw.replace(/\s+/g, '');
    if (!raw || raw.length > 700000) return res.status(400).json({ error: 'Photo is missing or too large.' });
    const buf = Buffer.from(raw, 'base64');
    if (buf.length < 32 || buf.length > 500000) return res.status(400).json({ error: 'Photo is missing or too large.' });
    const path = 'Images/cotw-greatones/' + code + '/' + killId + '.jpg';
    let sha = '';
    const existing = await ghContents('GET', path);
    if (existing.status === 200 && existing.json && existing.json.sha) sha = existing.json.sha;
    const body = { message: 'COTW Great One photo ' + code + '/' + killId + ' [skip ci]', content: buf.toString('base64'), branch: GH_BRANCH,
      committer: { name: 'Pack Hub', email: 'cotw-photos@users.noreply.github.com' } };
    if (sha) body.sha = sha;
    let r = await ghContents('PUT', path, body);
    if (r.status === 409 || r.status === 422) {
      const again = await ghContents('GET', path); if (again.json && again.json.sha) body.sha = again.json.sha;
      r = await ghContents('PUT', path, body);
    }
    if (r.status !== 200 && r.status !== 201) return res.status(502).json({ error: 'GitHub didn’t accept the photo (' + r.status + ').' });
    res.json({ url: 'https://raw.githubusercontent.com/' + GH_REPO + '/' + GH_BRANCH + '/' + path, path });
  } catch (e) {
    console.error(e);
    res.status(e && e.code === 'NOKEY' ? 503 : 500).json({ error: e && e.code === 'NOKEY' ? 'Photo saving isn’t set up yet (no GitHub key).' : 'Could not save the photo right now.' });
  }
});

exports.steamArt = onRequest({ cors: true }, async (req, res) => {
  const appid = String(req.query.appid || req.path.split('/').pop() || '');
  if (!/^\d{1,10}$/.test(appid)) return res.status(400).json({ error: 'bad appid' });
  try {
    const art = require('./steam-art.js');
    res.set('Cache-Control', 'public, max-age=86400');
    const poster = await art.steamArt(appid);
    res.json({ art: poster, poster });
  } catch (e) {
    console.error(e);
    res.status(502).json({ error: 'try again' });
  }
});
