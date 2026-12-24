// node scripts/squad-online.test.js
// Guard Squad Co-Op Ledger online-only visibility, tracker presence writes, and 85vw layout.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const all = read('games/all.html');
const uni = read('games/Universal.js');
const np = read('assets/now-playing.js');

assert.ok(all.includes('width: 85vw'), 'desktop tracker uses 85vw');
assert.ok(all.includes('max-width: 85vw'), 'desktop tracker max-width 85vw');
assert.ok(all.includes('../assets/now-playing.js'), 'tracker loads shared now-playing reader');
assert.ok(all.includes('id="friendsRosterContainer"'), 'squad roster mount');
assert.ok(all.includes('Your Friend Code:'), 'friend code stays on the ledger');

assert.ok(np.includes('WWNowPlaying'), 'shared now-playing reader');
assert.ok(np.includes('squadStatus'), 'squad online helper lives in now-playing.js');
assert.ok(np.includes('TRACKER_FRESH_MS'), '15 minute tracker window');
assert.ok(np.includes('trackerPresence'), 'reads tracker presence');

assert.ok(uni.includes('WWNowPlaying'), 'Universal.js uses the shared reader');
assert.ok(uni.includes('squadStatus'), 'Universal.js asks for squad online status');
assert.ok(uni.includes('publishTrackerPresence'), 'marking writes tracker presence');
assert.ok(uni.includes('trackerPresence'), 'tracker presence path');
assert.ok(uni.includes('Show offline squad'), 'collapsed ledger can reveal offline friends');
assert.ok(uni.includes('Show offline'), 'mixed online/offline toggle');
assert.ok(uni.includes('squad-online-pill'), 'online status pill');
assert.ok(uni.includes('Online on PS'), 'PS online pill copy');
assert.ok(uni.includes('Active on mobile'), 'mobile online pill copy');
assert.ok(uni.includes('Active on tracker'), 'tracker online pill copy');
assert.ok(!/docRef\.set\([^)]*trackerPresence/.test(uni), 'presence writes stay off collectible save docs');
assert.ok(uni.includes('Never write tracker presence into the collectible save'), 'presence write is isolated from marks');

console.log('squad-online.test.js ok');
