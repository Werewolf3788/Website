/* Same Steam poster resolver as scripts/steam-art.js (Cloud Functions can only package this folder). */
"use strict";

const CLASSIC = (appid) => [
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900_2x.jpg`,
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_600x900.jpg`,
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/library_capsule.jpg`,
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`,
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/capsule_616x353.jpg`
];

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

async function hashedArt(appid) {
    const input = encodeURIComponent(JSON.stringify({
        ids: [{ appid: Number(appid) }],
        context: { language: "english", country_code: "US", steam_realm: 1 },
        data_request: { include_assets: true }
    }));
    const j = await fetch("https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=" + input).then((r) => r.ok ? r.json() : null).catch(() => null);
    const a = j && j.response && j.response.store_items && j.response.store_items[0] && j.response.store_items[0].assets;
    if (!a) return "";
    const file = a.library_capsule_2x || a.library_capsule || a.header_2x || a.header || a.main_capsule_2x || a.main_capsule;
    return file ? `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appid}/${file}` : "";
}

async function steamArt(appid) {
    appid = String(appid || "").trim();
    if (!/^\d+$/.test(appid)) return "";
    for (const u of CLASSIC(appid)) {
        if (await urlOk(u)) return u;
    }
    const hashed = await hashedArt(appid);
    if (hashed && await urlOk(hashed)) return hashed;
    return CLASSIC(appid)[3];
}

module.exports = { steamArt };
