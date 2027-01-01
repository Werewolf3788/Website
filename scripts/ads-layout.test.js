// node scripts/ads-layout.test.js
// Overlay ads stay off the top; inline Sponsored slots stay in the page flow and compact on phones.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const ads = fs.readFileSync(path.join(root, 'assets', 'ww-ads.js'), 'utf8');
const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const logGame = fs.readFileSync(path.join(root, 'games', 'mobile', 'log', 'index.html'), 'utf8');

function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git' || name === 'server') continue;
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (name.endsWith('.html')) out.push(p);
  }
  return out;
}

const pages = walk(root);
let adPages = 0;
for (const file of pages) {
  const html = fs.readFileSync(file, 'utf8');
  const rel = path.relative(root, file);
  const loadsShared = html.includes('ww-ads.js');
  const loadsGoogle = html.includes('pagead2.googlesyndication.com/pagead/js/adsbygoogle.js');
  if (!loadsShared && !loadsGoogle) continue;
  adPages++;
  assert.ok(html.includes('data-overlays="bottom"'), rel + ' keeps overlay ads off the top of the page');
  const bodyAt = html.search(/<body[\s>]/i);
  const adsAt = html.search(/ww-ads\.js|adsbygoogle\.js/);
  assert.ok(adsAt !== -1 && (bodyAt === -1 || adsAt < bodyAt), rel + ' loads ads from the head, not as the first body element');
  assert.ok(!/<body[^>]*>[\s\S]{0,200}adsbygoogle/i.test(html), rel + ' does not put an ad slot at the top of the body');
}

assert.ok(adPages >= 40, 'expected the shared ads loader on the site pages');
assert.ok(ads.includes("s.dataset.overlays = 'bottom'"), 'shared loader forces bottom overlays even if a page omits the attribute');
assert.ok(ads.includes("ADSENSE_BANNER_SLOT_ID = '7536100738'"), 'manual inline slot uses the existing AdSense unit');
assert.ok(ads.includes("data-ad-format', 'horizontal'"), 'inline slots use a horizontal banner format');
assert.ok(ads.includes("data-full-width-responsive', 'false'"), 'phone slots do not expand into a full-screen square');
assert.ok(ads.includes("ins.style.height = '100px'"), 'phone slots stay a compact 320x100 banner');
assert.ok(ads.includes('ww-ad-slot'), 'inline ads sit in a dedicated Sponsored section');
assert.ok(ads.includes("label.textContent = 'Sponsored'"), 'inline ads are labeled Sponsored');
assert.ok(ads.includes('position:static'), 'inline ad sections stay in the page flow');
assert.ok(!/padding-bottom:\s*calc\(.*1[0-9]{2}px/.test(ads), 'loader does not reserve a huge empty anchor gap');
assert.ok(!ads.includes('position:fixed') && !ads.includes('position:sticky'), 'dedicated slots are never floating or sticky');
assert.ok(home.includes('data-ww-ad-anchor'), 'home has a dedicated inline ad space');
assert.ok(home.indexOf('id="cinema"') < home.indexOf('data-ww-ad-anchor'), 'home ad space sits below Cinema');
assert.ok(home.indexOf('data-ww-ad-anchor') < home.indexOf('id="games"'), 'home ad space sits above Games, between lower sections');
assert.ok(home.indexOf('app-hero') < home.indexOf('data-ww-ad-anchor'), 'home ad space is not the first thing on the page');
assert.ok(logGame.includes('data-overlays="bottom"'), 'Sawdust Valley keeps overlay ads off the top');

console.log('ads layout ok');
