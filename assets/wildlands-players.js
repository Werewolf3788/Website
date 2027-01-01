/* Wildlands Players / Squad Loadouts.
 * Platform-isolated reads: a PlayStation save never appears on Steam, Xbox, or PC.
 * Progress numbers come from the player's save on ONE platform plus wildlands.json. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.WWWildlandsPlayers = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const PLATFORMS = [
        { id: 'ps', label: 'PlayStation' },
        { id: 'xbox', label: 'Xbox' },
        { id: 'steam', label: 'Steam' },
        { id: 'pc', label: 'PC' }
    ];
    const PLATFORM_IDS = PLATFORMS.map(p => p.id);
    const SKILL_GROUPS = [
        ['weapon_skills', 'Weapon'],
        ['drone_skills', 'Drone'],
        ['item_skills', 'Item'],
        ['physical_skills', 'Physical'],
        ['squad_skills', 'Squad'],
        ['rebel_support_skills', 'Rebel Support']
    ];
    const SKILL_IDS = SKILL_GROUPS.map(g => g[0]);
    const WALLET_RES = [
        ['res_skill_points', 'Skill Points'],
        ['res_gasoline', 'Gasoline'],
        ['res_medication', 'Medication'],
        ['res_comms', 'Comms'],
        ['res_food', 'Food']
    ];
    const PROFILE_FIELDS = [
        ['pf_role', 'Role'],
        ['pf_avgkill', 'Avg kill'],
        ['pf_tactical', 'Tactical'],
        ['pf_stealth', 'Stealth'],
        ['pf_lifetime', 'Combat time'],
        ['pf_longshot', 'Longest shot'],
        ['pf_precision', 'Precision'],
        ['pf_favweapon', 'Favorite weapon'],
        ['pf_favweapon2', '2nd favorite'],
        ['pf_revived', 'Revived'],
        ['pf_c4kills', 'C4 / mines'],
        ['pf_drone', 'Drone'],
        ['pf_air', 'Air'],
        ['pf_ground', 'Ground'],
        ['pf_parachute', 'Parachute'],
        ['pf_mapdisc', 'Map discovered']
    ];

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
    function normalizePlatformKey(p) {
        const v = String(p || '').toLowerCase().trim();
        if (!v) return '';
        if (v.startsWith('play') || v === 'psn' || v === 'ps5' || v === 'ps4') return 'ps';
        return PLATFORM_IDS.indexOf(v) >= 0 ? v : '';
    }
    function platformLabel(id) {
        const hit = PLATFORMS.find(p => p.id === id);
        return hit ? hit.label : String(id || '').toUpperCase();
    }
    function onPlatform(entry, platform) {
        if (!entry || !Array.isArray(entry.platforms) || !entry.platforms.length) return true;
        const plat = normalizePlatformKey(platform);
        return entry.platforms.some(p => normalizePlatformKey(p) === plat || String(p).toLowerCase() === plat);
    }
    function itemsOf(group, platform) {
        if (!group) return [];
        if (!onPlatform(group, platform)) return [];
        let items = [];
        if (Array.isArray(group.items)) items = group.items.filter(Boolean);
        else if (group.items && typeof group.items === 'object') items = Object.values(group.items).filter(Boolean);
        else if (Array.isArray(group)) items = group.filter(Boolean);
        return items.filter(it => onPlatform(it, platform));
    }
    function catalogGroups(catalog, platform) {
        const cols = (catalog && catalog.collectibles) || {};
        return Object.keys(cols).map(id => {
            const g = cols[id] || {};
            if (!onPlatform(g, platform)) return null;
            return { id, label: g.quest_name || id, skill: SKILL_IDS.indexOf(id) >= 0 };
        }).filter(Boolean);
    }
    function savedItem(save, group, id) {
        const g = save && save.collectibles && save.collectibles[group];
        const items = g && g.items ? g.items : g;
        return items && items[id] ? items[id] : null;
    }
    function itemCollected(save, group, item) {
        if (!item || !item.id) return false;
        const it = savedItem(save, group, item.id);
        if (it && (it.collected || (Number(it.level) || 0) > 0)) return true;
        const lids = Array.isArray(item.legacy_ids) ? item.legacy_ids : [];
        if (lids.some(lid => {
            const cols = (save && save.collectibles) || {};
            return Object.keys(cols).some(k => {
                const row = savedItem(save, k, lid);
                return row && (row.collected || (Number(row.level) || 0) > 0);
            });
        })) return true;
        return false;
    }
    function groupCount(save, catalog, group, platform) {
        const items = itemsOf(catalog && catalog.collectibles && catalog.collectibles[group], platform);
        let done = 0;
        const found = [];
        items.forEach(it => {
            if (itemCollected(save, group, it)) {
                done++;
                found.push(it.name || it.id);
            }
        });
        return { done, total: items.length, found };
    }
    function skillProgress(save, catalog) {
        let ranks = 0, rankTotal = 0, stars = 0, starTotal = 0, maxed = 0, skills = 0;
        const groups = SKILL_GROUPS.map(([id, label]) => {
            const items = itemsOf(catalog && catalog.collectibles && catalog.collectibles[id]);
            let a = 0, b = 0, st = 0, stt = 0, mx = 0;
            const rows = items.map(it => {
                const levels = Number(it.levels) || 1;
                const saved = savedItem(save, id, it.id) || {};
                const lv = Math.min(levels, Math.max(0, Number(saved.level) || (saved.collected ? 1 : 0)));
                a += lv; b += levels; skills++;
                if (lv >= levels) { mx++; maxed++; }
                let star = false;
                if (it.bonus) {
                    stt++; starTotal++;
                    if (saved.bonusEarned) { st++; stars++; star = true; }
                }
                return { id: it.id, name: it.name || it.id, level: lv, levels, bonus: !!it.bonus, star };
            });
            ranks += a; rankTotal += b;
            return { id, label, ranks: a, rankTotal: b, stars: st, starTotal: stt, maxed: mx, skills: items.length, rows };
        });
        return { ranks, rankTotal, stars, starTotal, maxed, skills, groups };
    }
    function provinceBreakdown(save, catalog, platform) {
        const provinces = (catalog && catalog.item_code_key && catalog.item_code_key.provinces)
            || (catalog && catalog.world_map && catalog.world_map.provinces)
            || {};
        const groups = ['weapons_by_province', 'skill_points', 'accessory_cases', 'bonus_medal_locations', 'kingslayer_files', 'intel', 'major_intel'];
        const byName = {};
        Object.keys(provinces).forEach(code => {
            byName[provinces[code]] = { code, name: provinces[code], done: 0, total: 0, parts: {} };
        });
        groups.forEach(group => {
            itemsOf(catalog && catalog.collectibles && catalog.collectibles[group], platform).forEach(it => {
                const name = String(it.region || '').trim();
                if (!name || !byName[name]) return;
                byName[name].total++;
                if (!byName[name].parts[group]) byName[name].parts[group] = { done: 0, total: 0 };
                byName[name].parts[group].total++;
                if (itemCollected(save, group, it)) {
                    byName[name].done++;
                    byName[name].parts[group].done++;
                }
            });
        });
        return Object.values(byName).filter(p => p.total > 0).sort((a, b) => a.name.localeCompare(b.name));
    }
    function missionProgress(save, catalog, platform) {
        const keys = ['last_rites', 'the_jungle_moved'];
        const fromSave = save && save.missions && typeof save.missions === 'object' ? save.missions : {};
        let done = 0, total = 0;
        const rows = keys.map(group => {
            const c = groupCount(save, catalog, group, platform);
            done += c.done; total += c.total;
            return { id: group, label: (catalog.collectibles[group] && catalog.collectibles[group].quest_name) || group, done: c.done, total: c.total, found: c.found };
        });
        Object.keys(fromSave).forEach(id => {
            total++;
            if (fromSave[id] && (fromSave[id].completed || fromSave[id].earned)) done++;
        });
        return { done, total, rows };
    }
    function trophyProgress(save, catalog) {
        const trophies = (save && save.trophies) || {};
        const list = Array.isArray(catalog && catalog.trophies) ? catalog.trophies : [];
        const total = Math.max(Object.keys(trophies).length, list.length, Number(save && save.trophies_total) || 0);
        let done = 0;
        const earned = [];
        Object.keys(trophies).forEach(id => {
            if (trophies[id] && (trophies[id].earned || trophies[id].completed)) {
                done++;
                earned.push(trophies[id].name || id);
            }
        });
        if (!done && save && save.sync) done = Number(save.sync.earned) || 0;
        return { done, total, earned };
    }
    function ownedWeapons(save, catalog, gunsmith) {
        if (!gunsmith) return { done: 0, total: 0, owned: [], missing: [] };
        const cat = gunsmith.catalog(catalog || {});
        const st = { collectibles: (save && save.collectibles) || {} };
        const owned = [], missing = [];
        (cat.weapons || []).forEach(w => {
            (gunsmith.weaponOwned(st, w) ? owned : missing).push(w.name);
        });
        return { done: owned.length, total: cat.weapons.length, owned, missing };
    }
    function overallProgress(save, catalog, trackScore) {
        if (trackScore && typeof trackScore.score === 'function') return trackScore.score(save || {}, catalog || null);
        const groups = catalogGroups(catalog).map(g => groupCount(save, catalog, g.id));
        const skills = skillProgress(save, catalog);
        const trophies = trophyProgress(save, catalog);
        const done = groups.reduce((n, g) => n + g.done, 0) + skills.ranks + trophies.done;
        const total = groups.reduce((n, g) => n + g.total, 0) + skills.rankTotal + trophies.total;
        const progress = total ? Math.round(done / total * 100) : null;
        return { done, total, progress, note: total ? (done + '/' + total + ' tracked') : '' };
    }
    function tierApi() {
        if (typeof WWWildlandsTier !== 'undefined') return WWWildlandsTier;
        if (typeof window !== 'undefined' && window.WWWildlandsTier) return window.WWWildlandsTier;
        if (typeof require === 'function') {
            try { return require('./wildlands-tier.js'); } catch (e) { return null; }
        }
        return null;
    }
    function walletStats(save) {
        const w = (save && save.wallet) || {};
        const extra = [];
        if (w.credits != null && w.credits !== '') extra.push({ id: 'credits', label: 'Credits', value: w.credits });
        if (w.xp != null && w.xp !== '') extra.push({ id: 'xp', label: 'XP', value: w.xp });
        const api = tierApi();
        return {
            level: Number(w.level) || 1,
            tier: api ? api.read(w) : null,
            resources: WALLET_RES.map(([id, label]) => ({ id, label, value: w[id] == null || w[id] === '' ? 0 : w[id] })),
            extra,
            profile: PROFILE_FIELDS.map(([id, label]) => ({ id, label, value: w[id] == null || w[id] === '' ? '' : String(w[id]) }))
        };
    }
    function summarizeSave(save, catalog, trackScore, gunsmith, platform) {
        const counts = {};
        catalogGroups(catalog, platform).forEach(g => {
            counts[g.id] = Object.assign({ id: g.id, label: g.label, skill: g.skill }, groupCount(save, catalog, g.id, platform));
        });
        return {
            overall: overallProgress(save, catalog, trackScore),
            counts,
            groups: catalogGroups(catalog, platform),
            skills: skillProgress(save, catalog),
            provinces: provinceBreakdown(save, catalog, platform),
            missions: missionProgress(save, catalog, platform),
            trophies: trophyProgress(save, catalog),
            weapons: ownedWeapons(save, catalog, gunsmith),
            wallet: walletStats(save),
            campaignRank: save && save.campaignRank != null ? save.campaignRank : null
        };
    }

    function canSeeTracking(opts) {
        opts = opts || {};
        if (opts.isSelf) return true;
        const scope = opts.scope || 'friends';
        if (scope === 'private') return false;
        if (scope === 'public') return true;
        if (scope === 'close') return !!opts.isCloseFriend;
        return !!opts.isFriend;
    }
    function saveForPlatform(docsByPlatform, platform) {
        const plat = normalizePlatformKey(platform);
        if (!plat || !docsByPlatform || typeof docsByPlatform !== 'object') return null;
        return docsByPlatform[plat] || null;
    }
    function playersOnPlatform(players, platform) {
        const plat = normalizePlatformKey(platform);
        if (!plat) return [];
        return (players || []).filter(p => p && normalizePlatformKey(p.platform) === plat);
    }
    function sortSquad(players) {
        const rank = p => p && p.isSelf ? 0 : (p && p.isFriend ? 1 : 2);
        return (players || []).slice().sort((a, b) => rank(a) - rank(b) || String(a.name || '').localeCompare(String(b.name || '')));
    }
    function defaultPlatform(opts) {
        opts = opts || {};
        return normalizePlatformKey(opts.urlPlatform)
            || normalizePlatformKey(opts.primaryPlatform)
            || normalizePlatformKey(opts.storedPlatform)
            || 'ps';
    }
    function matchesQuery(player, q) {
        const s = String(q || '').trim().toLowerCase();
        if (!s) return true;
        const hay = [player.name, player.code, player.gamertag, player.platform, platformLabel(player.platform)]
            .concat(((player.loadoutNames) || []))
            .concat((((player.summary && player.summary.weapons && player.summary.weapons.owned) || [])))
            .join(' ')
            .toLowerCase();
        return hay.indexOf(s) >= 0;
    }

    function pctBar(pct) {
        const n = Math.max(0, Math.min(100, Number(pct) || 0));
        return `<div class="wl-pl-bar"><i style="width:${n}%"></i></div>`;
    }
    function statChip(label, done, total) {
        const txt = total ? `${done}/${total}` : String(done);
        return `<div class="wl-pl-chip"><span>${esc(label)}</span><b>${esc(txt)}</b></div>`;
    }
    function loadoutHtml(save, catalog, gunsmith, collectiblesState) {
        if (!gunsmith) return '<p class="wl-pl-mute">Gunsmith data is unavailable.</p>';
        if (typeof gunsmith.ensureStyles === 'function') gunsmith.ensureStyles();
        const cat = gunsmith.catalog(catalog || {});
        const gs = gunsmith.slimSave((save && save.gunsmith) || {});
        const st = collectiblesState || { collectibles: (save && save.collectibles) || {} };
        const fav = gunsmith.favoriteCardHtml(cat, gs, st, { hideEmpty: true });
        return gunsmith.loadoutCardHtml(cat, gs, st, { hideEmpty: false }) + (fav || '');
    }
    function nameList(title, names, empty) {
        if (!names || !names.length) return `<p class="wl-pl-mute">${esc(empty || ('No ' + title.toLowerCase() + ' yet.'))}</p>`;
        return `<div class="wl-pl-names"><b>${esc(title)}</b><div>${names.map(n => `<span>${esc(n)}</span>`).join('')}</div></div>`;
    }
    function playerCardHtml(player, catalog, gunsmith, opts) {
        opts = opts || {};
        const plat = normalizePlatformKey(player.platform);
        const summary = player.summary || (player.save ? summarizeSave(player.save, catalog, opts.trackScore, gunsmith, plat) : null);
        const avatar = player.avatar
            ? `<img src="${esc(player.avatar)}" alt="" referrerpolicy="no-referrer">`
            : `<span>${esc(String(player.name || '?').trim().slice(0, 2).toUpperCase())}</span>`;
        const profileHref = player.code ? ('../profile.html?u=' + encodeURIComponent(player.code)) : '';
        const compareOn = opts.compareIds && opts.compareIds.indexOf(player.code) >= 0;
        const who = player.isSelf ? 'You' : (player.isFriend ? 'Friend' : 'Player');
        if (player.hidden) {
            return `<article class="wl-pl-card is-hidden" data-code="${esc(player.code || '')}" data-platform="${esc(plat)}" data-self="${player.isSelf ? '1' : '0'}">
                <header class="wl-pl-id">${avatar}<div><b>${esc(player.name || player.code)}</b>
                <span class="wl-pl-badge">${esc(platformLabel(plat))}</span>
                <span class="wl-pl-who">${esc(who)}</span></div></header>
                <p class="wl-pl-mute">🔒 ${player.hidden === 'close' ? 'Shares tracking with close friends only' : 'Keeps game tracking private'}</p>
            </article>`;
        }
        if (!player.save) {
            return `<article class="wl-pl-card" data-code="${esc(player.code || '')}" data-platform="${esc(plat)}" data-self="${player.isSelf ? '1' : '0'}">
                <header class="wl-pl-id">${avatar}<div><b>${esc(player.name || player.code)}</b>
                <span class="wl-pl-badge">${esc(platformLabel(plat))}</span>
                <span class="wl-pl-who">${esc(who)}</span>
                ${profileHref ? `<a href="${esc(profileHref)}">Profile</a>` : ''}</div></header>
                <p class="wl-pl-mute">No Wildlands save on ${esc(platformLabel(plat))} yet.</p>
            </article>`;
        }
        const ov = summary.overall || {};
        const counts = summary.counts || {};
        const skills = summary.skills || {};
        const wallet = summary.wallet || {};
        const weapons = summary.weapons || { done: 0, total: 0, owned: [], missing: [] };
        const loadoutNames = [];
        try {
            const gs = gunsmith && gunsmith.slimSave(player.save.gunsmith || {});
            const cat = gunsmith && gunsmith.catalog(catalog || {});
            const lo = gunsmith && gunsmith.resolveLoadout(gs, cat);
            ['primary1', 'primary2', 'secondary'].forEach(k => {
                const w = lo && cat && cat.weapons.find(x => x.id === lo[k]);
                if (w) loadoutNames.push(w.name);
            });
        } catch (e) {}
        player.loadoutNames = loadoutNames;
        player.summary = summary;
        const groupChips = (summary.groups || []).map(g => {
            if (g.skill) {
                const sk = (skills.groups || []).find(x => x.id === g.id) || {};
                return statChip(g.label, sk.ranks || 0, sk.rankTotal || 0);
            }
            const c = counts[g.id] || { done: 0, total: 0 };
            return c.total ? statChip(g.label, c.done, c.total) : '';
        }).join('');
        return `<article class="wl-pl-card${compareOn ? ' is-compare' : ''}${player.isSelf ? ' is-self' : ''}" data-code="${esc(player.code || '')}" data-platform="${esc(plat)}" data-self="${player.isSelf ? '1' : '0'}">
            <header class="wl-pl-id">${avatar}<div>
                <b>${esc(player.name || player.code)}</b>
                <span class="wl-pl-badge">${esc(platformLabel(plat))}</span>
                <span class="wl-pl-who">${esc(who)}</span>
                ${player.gamertag ? `<span class="wl-pl-mute">${esc(player.gamertag)}</span>` : ''}
                ${profileHref ? `<a href="${esc(profileHref)}">Profile</a>` : ''}
            </div>
            <label class="wl-pl-compare"><input type="checkbox" data-compare="${esc(player.code || '')}" ${compareOn ? 'checked' : ''}> Compare</label>
            </header>
            <div class="wl-pl-overall"><div><span>Overall progress</span><b>${ov.progress == null ? '—' : ov.progress + '%'}</b></div>${pctBar(ov.progress)}<small>${esc(ov.note || '')}</small></div>
            <div class="wl-pl-chips">
                ${statChip('Level', wallet.level || 1, 0)}
                ${wallet.tier && wallet.tier.active ? statChip('Tier One', 'TIER ' + wallet.tier.tier, 0) : ''}
                ${wallet.tier && wallet.tier.active ? statChip('Tier points', wallet.tier.points, wallet.tier.need || 0) : ''}
                ${summary.campaignRank != null ? statChip('Campaign rank', summary.campaignRank, 0) : ''}
                ${statChip('Owned weapons', weapons.done, weapons.total)}
                ${statChip('Weapon cases', (counts.weapons_by_province || {}).done || 0, (counts.weapons_by_province || {}).total || 0)}
                ${statChip('Accessory cases', (counts.accessory_cases || {}).done || 0, (counts.accessory_cases || {}).total || 0)}
                ${statChip('Skill point medals', (counts.skill_points || {}).done || 0, (counts.skill_points || {}).total || 0)}
                ${statChip('Bonus medals', skills.stars || 0, skills.starTotal || 0)}
                ${statChip('Kingslayer Files', (counts.kingslayer_files || {}).done || 0, (counts.kingslayer_files || {}).total || 0)}
                ${statChip('Missions', (summary.missions || {}).done || 0, (summary.missions || {}).total || 0)}
                ${statChip('Trophies', (summary.trophies || {}).done || 0, (summary.trophies || {}).total || 0)}
                ${statChip('Skill ranks', skills.ranks || 0, skills.rankTotal || 0)}
            </div>
            <h3 class="wl-pl-h">Primary 1 · Primary 2 · Secondary</h3>
            ${loadoutHtml(player.save, catalog, gunsmith, { collectibles: player.save.collectibles || {} })}
            <h3 class="wl-pl-h">Every tracked category</h3>
            <div class="wl-pl-chips">${groupChips}</div>
            <div class="wl-pl-wallet">${(wallet.resources || []).map(r => `<div><span>${esc(r.label)}</span><b>${esc(r.value)}</b></div>`).join('')}
                ${(wallet.extra || []).map(r => `<div><span>${esc(r.label)}</span><b>${esc(r.value)}</b></div>`).join('')}</div>
            <h3 class="wl-pl-h">Ghost profile</h3>
            <div class="wl-pl-wallet">${(wallet.profile || []).map(f => `<div><span>${esc(f.label)}</span><b>${f.value ? esc(f.value) : '—'}</b></div>`).join('')}</div>
            <h3 class="wl-pl-h">Skill trees</h3>
            <div class="wl-pl-skills">${(skills.groups || []).map(g => g.rankTotal ? `<div class="wl-pl-skillg"><div><span>${esc(g.label)}</span><b>${g.ranks}/${g.rankTotal} ranks · ★ ${g.stars}/${g.starTotal}</b></div>${pctBar(g.rankTotal ? Math.round(g.ranks / g.rankTotal * 100) : 0)}
                <ul>${(g.rows || []).map(r => `<li><span>${esc(r.name)}</span><b>${r.level}/${r.levels}${r.bonus ? (r.star ? ' ★' : ' ☆') : ''}</b></li>`).join('')}</ul></div>` : '').join('')}</div>
            <h3 class="wl-pl-h">Province breakdown</h3>
            <div class="wl-pl-prov">${(summary.provinces || []).map(p => `<div><span>${esc(p.name)}</span><b>${p.done}/${p.total}</b>${pctBar(p.total ? Math.round(p.done / p.total * 100) : 0)}</div>`).join('')}</div>
            <h3 class="wl-pl-h">Owned / found weapons</h3>
            ${nameList('Owned', weapons.owned, 'No weapons marked found yet.')}
            ${nameList('Still needed', weapons.missing, 'Every listed weapon is marked found.')}
            <h3 class="wl-pl-h">Missions</h3>
            <div class="wl-pl-chips">${((summary.missions && summary.missions.rows) || []).map(r => statChip(r.label, r.done, r.total)).join('')}</div>
            ${((summary.missions && summary.missions.rows) || []).map(r => nameList(r.label + ' done', r.found, 'None ticked yet.')).join('')}
            <details class="wl-pl-more">
                <summary>Found items in every category</summary>
                ${(summary.groups || []).filter(g => !g.skill).map(g => {
                    const c = counts[g.id] || { found: [], done: 0, total: 0 };
                    return nameList(g.label + ' (' + c.done + '/' + c.total + ')', c.found, 'None ticked yet.');
                }).join('')}
                ${nameList('Trophies earned', (summary.trophies && summary.trophies.earned) || [], 'No trophies marked earned yet.')}
            </details>
        </article>`;
    }
    function compareHtml(players, catalog, gunsmith) {
        const list = (players || []).filter(p => p && p.save && !p.hidden);
        if (list.length < 2) return '';
        const rows = [
            ['Overall', p => ((p.summary && p.summary.overall && p.summary.overall.progress) != null ? p.summary.overall.progress + '%' : '—')],
            ['Level', p => String((p.summary && p.summary.wallet && p.summary.wallet.level) || 1)],
            ['Tier One', p => { const t = p.summary && p.summary.wallet && p.summary.wallet.tier; return t && t.active ? ('TIER ' + t.tier) : 'Off'; }],
            ['Owned weapons', p => { const w = p.summary.weapons || {}; return (w.done || 0) + '/' + (w.total || 0); }],
            ['Weapon cases', p => { const c = p.summary.counts.weapons_by_province || {}; return (c.done || 0) + '/' + (c.total || 0); }],
            ['Accessories', p => { const c = p.summary.counts.accessory_cases || {}; return (c.done || 0) + '/' + (c.total || 0); }],
            ['Skill Points', p => { const c = p.summary.counts.skill_points || {}; return (c.done || 0) + '/' + (c.total || 0); }],
            ['Bonus medals', p => { const s = p.summary.skills || {}; return (s.stars || 0) + '/' + (s.starTotal || 0); }],
            ['Kingslayer Files', p => { const c = p.summary.counts.kingslayer_files || {}; return (c.done || 0) + '/' + (c.total || 0); }],
            ['Missions', p => { const m = p.summary.missions || {}; return (m.done || 0) + '/' + (m.total || 0); }],
            ['Skill ranks', p => { const s = p.summary.skills || {}; return (s.ranks || 0) + '/' + (s.rankTotal || 0); }],
            ['Primary 1', p => loadoutName(p, catalog, gunsmith, 'primary1')],
            ['Primary 2', p => loadoutName(p, catalog, gunsmith, 'primary2')],
            ['Sidearm', p => loadoutName(p, catalog, gunsmith, 'secondary')]
        ];
        return `<div class="wl-pl-compare-table"><table><thead><tr><th></th>${list.map(p => `<th>${esc(p.isSelf ? p.name + ' (you)' : p.name)}</th>`).join('')}</tr></thead>
            <tbody>${rows.map(([label, fn]) => `<tr><th>${esc(label)}</th>${list.map(p => `<td>${esc(fn(p))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    }
    function loadoutName(player, catalog, gunsmith, slot) {
        if (!gunsmith || !player.save) return '—';
        const cat = gunsmith.catalog(catalog || {});
        const lo = gunsmith.resolveLoadout(player.save.gunsmith || {}, cat);
        const w = cat.weapons.find(x => x.id === lo[slot]);
        return w ? w.name : '—';
    }
    function gamertagFor(profile, platform) {
        const plat = normalizePlatformKey(platform);
        const p = profile || {};
        if (plat === 'ps') return p.psn_username || '';
        if (plat === 'xbox') return p.xbox_gamertag || '';
        if (plat === 'steam' || plat === 'pc') return p.steam_id || '';
        return '';
    }

    function squadTierHtml(players, tierApi) {
        const api = tierApi || (typeof WWWildlandsTier !== 'undefined' ? WWWildlandsTier : null);
        if (!api) return '';
        const sum = api.squadSummary(players);
        if (!sum.count) return `<div class="wl-pl-squad-tier"><b>Current Squad Tier</b><p class="wl-pl-mute">No squad members on this platform have Tier One Mode active.</p></div>`;
        return `<div class="wl-pl-squad-tier">
            <div><b>Current Squad Tier</b><strong>TIER ${esc(sum.displayTier)}</strong></div>
            <p class="wl-pl-mute">Average Tier of the players on this platform who have Tier One Mode activated: ${esc(sum.average)} across ${sum.count} player${sum.count === 1 ? '' : 's'}.</p>
            <div class="wl-pl-chips">${statChip('Supplies bonus', '+' + sum.supplies + '%', 0)}${statChip('Tier points bonus', '+' + sum.tierPoints + '%', 0)}</div>
            <div class="wl-pl-names"><b>Squad members</b><div>${sum.members.map(m => `<span>${esc(m.name)} · TIER ${m.tier}</span>`).join('')}</div></div>
        </div>`;
    }

    return {
        PLATFORMS, PLATFORM_IDS, SKILL_GROUPS,
        normalizePlatformKey, platformLabel, canSeeTracking, saveForPlatform, playersOnPlatform,
        defaultPlatform, matchesQuery, summarizeSave, groupCount, skillProgress, provinceBreakdown,
        catalogGroups, ownedWeapons, sortSquad, gamertagFor, squadTierHtml,
        playerCardHtml, compareHtml, loadoutHtml, esc
    };
}));
