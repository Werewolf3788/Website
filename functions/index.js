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
