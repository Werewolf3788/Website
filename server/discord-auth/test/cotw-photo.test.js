'use strict';
const test = require('node:test');
const assert = require('node:assert');
process.env.DISCORD_APP_OWNER_KEY = 'owner';
process.env.GITHUB_TOKEN = 'gh-test';
process.env.COTW_PHOTO_BRANCH = 'Claude-Test';
const { fakeAdmin, start } = require('./helpers');

test('steam art lookup and great-one upload stay off the browser GitHub key', async () => {
  const puts = [];
  const fetchFn = async (url, opt) => {
    if (String(url).includes('store.steampowered.com')) {
      return { ok: true, status: 200, json: async () => ({ 3749720: { data: { header_image: 'https://example.test/division.jpg' } } }) };
    }
    if (String(url).includes('cdn.cloudflare.steamstatic.com')) return { ok: false, status: 404 };
    if (String(url).includes('api.github.com')) {
      if (!opt || opt.method === 'GET') return { status: 404, json: async () => ({}) };
      puts.push(JSON.parse(opt.body));
      return { status: 201, json: async () => ({ content: { sha: 'abc' } }) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };
  const f = fakeAdmin({
    'users/a_at_b_com/friend_code': 'ABCD12'
  }, { tokA: { uid: 'u1', email: 'a@b.com' } });
  f.admin.auth = () => ({
    verifyIdToken: async t => t === 'tokA' ? { uid: 'u1' } : Promise.reject(new Error('bad')),
    getUser: async () => ({ email: 'a@b.com' })
  });
  const { createApp } = require('../server.js');
  const h = start(createApp({ admin: f.admin, fetchFn }));
  try {
    const art = await h.get('/steam/art?appid=3749720');
    assert.strictEqual(art.s, 200);
    assert.strictEqual(art.j.poster, 'https://example.test/division.jpg');
    const denied = await fetch(h.base + '/cotw/great-one', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ harvestId: 'h1', image: 'data:image/jpeg;base64,aaaa' }) });
    assert.strictEqual(denied.status, 401);
    const img = 'data:image/jpeg;base64,' + Buffer.from('fake-jpeg-bytes-for-test').toString('base64');
    const ok = await fetch(h.base + '/cotw/great-one', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: 'tokA', harvestId: 'h99', image: img }) });
    const body = await ok.json();
    assert.strictEqual(ok.status, 200);
    assert.match(body.url, /Images\/cotw\/great-ones\/ABCD12\/h99\.jpg/);
    assert.ok(puts.length >= 1);
    assert.ok(!JSON.stringify(body).includes('gh-test'));
  } finally { h.srv.close(); }
});
