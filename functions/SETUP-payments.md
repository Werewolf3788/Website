# Turning on "No ads" payments (Sawdust Valley)

The game's **No ads** button calls two Firebase functions in `functions/`:

- `createCheckout` opens a Stripe checkout for 1 day ($0.99), 7 days ($5.00) or 30 days ($10.00).
- `claimNoAds` runs when the player comes back from Stripe. It asks Stripe whether that checkout was really paid, and only then grants the ad-free days. A made-up link gets nothing.

Until these steps are done, the buttons say "Payments are not available right now" and the game keeps working normally.

## 1. Firebase plan
Cloud Functions that call Stripe need the **Blaze (pay as you go)** plan on project `entertainment-71888`
(Firebase console → ⚙ → Usage and billing). At this game's size it should stay within the free monthly allowance.

## 2. Stripe secret key
1. Stripe dashboard → Developers → API keys. Copy the **secret key** (start with the `sk_test_...` one to try it out).
2. Firebase console → Realtime Database → `user_secrets` → add a child named `STRIPE_SECRET_KEY` with that key as its value.
3. Check your database **Rules**: nobody may read `user_secrets` or `noads_claims` from a browser. For example:
   ```json
   "user_secrets": { ".read": false, ".write": false },
   "noads_claims": { ".read": false, ".write": false }
   ```
   (The functions use admin access, so these rules don't block them.)

## 3. Deploy the functions
In the folder of your website project (the one with `firebase.json`):
1. Copy the `functions` folder there.
2. In `firebase.json`, add: `"functions": { "source": "functions" }`
3. Run:
   ```
   cd functions && npm install && cd ..
   firebase deploy --only functions
   ```
   The game expects them at `https://us-central1-entertainment-71888.cloudfunctions.net`. If the deploy prints a different region, tell Claude so `PAY_API` in `index.html` can be changed.

## 4. Upload the game and test
1. Upload the new `index.html` to `games/mobile/log`.
2. With the `sk_test_` key: tap **No ads → 7 days**, pay with test card `4242 4242 4242 4242` (any future date, any CVC). You should land back in the game with "No ads for 7 days!".
3. When that works, replace the key in `user_secrets/STRIPE_SECRET_KEY` with your `sk_live_...` key, then run `firebase deploy --only functions` again so the functions pick up the new key.

Note: the ad-free time is stored on the player's device. Someone who edits their own browser storage could still give themselves ad-free time, but nobody can get it from a link anymore.
