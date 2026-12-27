// node scripts/steam-art.test.js
'use strict';
const assert = require('assert');
const { steamArt, classicFallbacks } = require('./steam-art.js');

(async () => {
    const fb = classicFallbacks(3749720);
    assert.ok(fb[0].includes('library_600x900_2x.jpg'));
    assert.ok(fb[2].includes('header.jpg'));
    const division = await steamArt(3749720);
    assert.ok(division && /^https:\/\//.test(division), 'Division Resurgence poster URL');
    assert.ok(!/library_600x900\.jpg$/.test(division) || division.includes('store_item_assets'), 'hashed or working art, not the 404 library path');
    const endwar = await steamArt(21800);
    assert.ok(/header\.jpg|library_600x900|store_item_assets/.test(endwar), 'EndWar has a working poster');
    const deed = await steamArt(420740);
    assert.ok(/header\.jpg|capsule_616x353|library_600x900|store_item_assets/.test(deed), 'The Deed has a working poster');
    console.log('steam-art ok', { division, endwar, deed });
})().catch((e) => { console.error(e); process.exit(1); });
