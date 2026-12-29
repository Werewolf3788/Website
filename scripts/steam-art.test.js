// node scripts/steam-art.test.js
'use strict';
const assert = require('assert');
const { steamArt } = require('./steam-art.js');
(async () => {
    const div = await steamArt('3749720');
    assert.ok(/library_capsule|header/.test(div), 'Division Resurgence should resolve hashed art, got ' + div);
    const endwar = await steamArt('21800');
    assert.ok(/header\.jpg|library_/.test(endwar), 'EndWar should resolve a real poster, got ' + endwar);
    const deed = await steamArt('420740');
    assert.ok(/header\.jpg|capsule_/.test(deed), 'The Deed should resolve a real poster, got ' + deed);
    for (const u of [div, endwar, deed]) {
        const r = await fetch(u, { method: 'HEAD' });
        assert.ok(r.ok, u + ' -> ' + r.status);
    }
    console.log('steam-art ok');
})().catch((e) => { console.error(e); process.exit(1); });
