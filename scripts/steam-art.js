/* ============================================================================
 * Steam cover / poster URLs.
 * Newer Steam apps (The Division Resurgence, and others) no longer publish
 * library_600x900.jpg on the classic CDN path. Resolve a URL that actually
 * returns 200: classic library art, then header/capsule, then the hashed
 * store_item_assets URL from the public Store API.
 * ============================================================================ */
"use strict";

const CLASSIC = (appid) => ([
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900_2x.jpg`,
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`,
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`,
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/capsule_616x353.jpg`
]);

const cache = new Map();

async function urlOk(url) {
    try {
        const r = await fetch(url, { method: "HEAD", redirect: "follow" });
        if (r.ok) return true;
        if (r.status === 405 || r.status === 403) {
            const g = await fetch(url, { method: "GET", redirect: "follow" });
            return g.ok;
        }
        return false;
    } catch (e) { return false; }
}

async function storeArt(appid) {
    try {
        const r = await fetch(`https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(appid)}`);
        if (!r.ok) return "";
        const j = await r.json();
        const d = j && j[String(appid)] && j[String(appid)].data;
        return (d && (d.header_image || d.capsule_image)) || "";
    } catch (e) { return ""; }
}

/** Best poster URL for a Steam appid. Cached for the life of the process. */
async function steamArt(appid) {
    const id = String(appid || "").replace(/\D/g, "");
    if (!id) return "";
    if (cache.has(id)) return cache.get(id);
    for (const u of CLASSIC(id)) {
        if (await urlOk(u)) { cache.set(id, u); return u; }
    }
    const hashed = await storeArt(id);
    const out = hashed || CLASSIC(id)[1];
    cache.set(id, out);
    return out;
}

function classicFallbacks(appid) { return CLASSIC(String(appid || "").replace(/\D/g, "")); }

module.exports = { steamArt, classicFallbacks, storeArt, urlOk };
