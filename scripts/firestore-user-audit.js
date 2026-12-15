/* ============================================================================
 * File: firestore-user-audit.js
 * Location: /scripts/firestore-user-audit.js
 * Run by .github/workflows/firestore-user-audit.yml (Actions -> "Firestore User Audit").
 * READ ONLY. Lists every doc id under Firestore user/ and its platform/game saves, and flags
 * saves kept under an email-style key (user/<name>_at_<domain>/...) instead of the friend code.
 * Nothing is written, moved or deleted. Email keys are masked in the log (the repo is public).
 * ============================================================================ */
"use strict";
const { initializeApp, cert } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { getDatabase } = require("firebase-admin/database");

const raw = (process.env.GCP_SA_KEY_WEBSITE || "").trim();
if (!raw) { console.error("GCP_SA_KEY_WEBSITE is missing."); process.exit(1); }
const creds = raw.startsWith("{") ? JSON.parse(raw) : JSON.parse(Buffer.from(raw, "base64").toString("utf-8"));
if (typeof creds.private_key === "string") creds.private_key = creds.private_key.replace(/\\n/g, "\n");
const app = initializeApp({ credential: cert(creds), databaseURL: "https://entertainment-71888-default-rtdb.firebaseio.com" });
const fs = getFirestore(app), rtdb = getDatabase(app);

const isEmailKey = (k) => k.indexOf("_at_") > -1;
const mask = (k) => { if (!isEmailKey(k)) return k; const i = k.indexOf("_at_"); return k.slice(0, Math.min(2, i)) + "***" + k.slice(i); };
const ts = (v) => (v && typeof v.toMillis === "function" ? v.toMillis() : Number(v) || 0);
const iso = (v) => { const t = ts(v); return t ? new Date(t).toISOString() : "none"; };
const size = (v) => Array.isArray(v) ? v.length : (v && typeof v === "object" ? Object.keys(v).length : (v == null ? 0 : 1));

function summarize(d) {
    d = d || {};
    let collected = 0, ranked = 0;
    Object.values(d.collectibles || {}).forEach((g) => Object.values((g && g.items) || {}).forEach((it) => { if (it && it.collected) collected++; else if (it && Number(it.level) > 0) ranked++; }));
    const cnt = (o, f) => Object.values(o || {}).filter((x) => x && f(x)).length;
    const parts = [];
    if (collected) parts.push("collected=" + collected);
    if (ranked) parts.push("in-progress=" + ranked);
    const m = cnt(d.missions, (x) => x.completed); if (m) parts.push("missions=" + m);
    const t = cnt(d.trophies, (x) => x.earned); if (t) parts.push("trophies=" + t);
    const md = cnt(d.medals, (x) => x.earned || Number(x.progress) > 0); if (md) parts.push("medals=" + md);
    const rb = cnt(d.ribbons, (x) => Number(x.count) > 0 || x.earned); if (rb) parts.push("ribbons=" + rb);
    if (size(d.harvestLog)) parts.push("harvestLog=" + size(d.harvestLog));
    const known = new Set(["collectibles", "missions", "trophies", "medals", "ribbons", "harvestLog", "updatedAt"]);
    const other = Object.keys(d).filter((k) => !known.has(k)).map((k) => k + "(" + size(d[k]) + ")");
    if (other.length) parts.push("other: " + other.slice(0, 15).join(" ") + (other.length > 15 ? " +" + (other.length - 15) : ""));
    return parts.join(", ") || "empty";
}

async function main() {
    console.log("Mode: read-only audit (nothing is written).");
    const users = (await rtdb.ref("users").once("value")).val() || {};
    const codeOf = {}, ownerOfCode = {};
    for (const [k, u] of Object.entries(users)) {
        const c = String((u && u.friend_code) || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
        if (c) { codeOf[k] = c; ownerOfCode[c] = k; }
    }
    const rtdbKeys = Object.keys(users);
    console.log("RTDB /users records: " + rtdbKeys.length + ", with a friend code: " + Object.keys(codeOf).length +
        ", WITHOUT a friend code: " + rtdbKeys.filter((k) => !codeOf[k]).map(mask).join(" ") );

    const refs = await fs.collection("user").listDocuments();
    console.log("Firestore user/ doc ids: " + refs.length);
    const emailHits = [];
    for (const ref of refs.sort((a, b) => a.id.localeCompare(b.id))) {
        const id = ref.id, email = isEmailKey(id);
        const subs = (await ref.listCollections()).map((c) => c.id);
        const plats = subs.includes("platform") ? await ref.collection("platform").listDocuments() : [];
        const label = email ? "EMAIL-KEY " + mask(id) + " (friend code: " + (codeOf[id] || "none in RTDB") + ")"
            : id + (ownerOfCode[id] ? "" : " (no RTDB user has this friend code)");
        console.log("\nuser/" + label + "  subcollections: " + (subs.join(",") || "none"));
        for (const p of plats) {
            const games = await p.collection("game").get();
            const pSubs = (await p.listCollections()).map((c) => c.id).filter((c) => c !== "game");
            console.log("  platform/" + p.id + ": " + games.size + " game doc(s)" + (pSubs.length ? "  other: " + pSubs.join(",") : ""));
            for (const g of games.docs) {
                const d = g.data() || {};
                const line = "    game/" + g.id + "  updatedAt=" + iso(d.updatedAt) + "  " + summarize(d);
                if (email) {
                    console.log(line);
                    let codeCopy = "no friend code";
                    if (codeOf[id]) {
                        const c = await fs.collection("user").doc(codeOf[id]).collection("platform").doc(p.id).collection("game").doc(g.id).get();
                        codeCopy = c.exists ? "friend-code copy updatedAt=" + iso((c.data() || {}).updatedAt) + " (" + (ts((c.data() || {}).updatedAt) >= ts(d.updatedAt) ? "same/newer" : "OLDER than email copy") + ")" : "NO friend-code copy";
                    }
                    console.log("      -> " + codeCopy);
                    emailHits.push(mask(id) + " " + p.id + "/" + g.id + " -> " + (codeOf[id] || "?") + ": " + codeCopy);
                } else if (games.size <= 40) console.log(line);
            }
        }
    }
    console.log("\n==== SUMMARY ====");
    console.log("Email-key user docs: " + refs.filter((r) => isEmailKey(r.id)).length + " of " + refs.length);
    console.log("Email-key game saves: " + emailHits.length);
    emailHits.forEach((h) => console.log("  " + h));
    console.log("Nothing was written.");
}
main().then(() => process.exit(0)).catch((e) => { console.error(e.stack || e.message); process.exit(1); });
