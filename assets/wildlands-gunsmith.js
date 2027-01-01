/* Wildlands My Weapons / Gunsmith Loadout.
 * Catalog comes from public/games/wildlands.json (weapons + Accessory Cases).
 * Saves favorites, equipped part IDs, and Primary 1 / Primary 2 / Sidearm slots.
 * Never stores the weapon catalog. Older saves without loadout slots still load. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.WWWildlandsGunsmith = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const SLOTS = [
        { id: 'scope', label: 'Scope / Optic', cats: ['Scope'] },
        { id: 'barrel', label: 'Barrel', cats: ['Barrel'] },
        { id: 'stock', label: 'Stock', cats: ['Stock'] },
        { id: 'trigger', label: 'Trigger', cats: ['Trigger'] },
        { id: 'magazine', label: 'Magazine', cats: ['Magazine'] },
        { id: 'underbarrel', label: 'Underbarrel', cats: ['Underbarrel'] },
        { id: 'rail', label: 'Rail', cats: ['Rail'] },
        { id: 'muzzle', label: 'Muzzle', cats: ['Muzzle'] }
    ];
    const CLASSES = [
        { id: 'ar', label: 'Assault Rifles' },
        { id: 'sr', label: 'Sniper Rifles' },
        { id: 'smg', label: 'SMGs' },
        { id: 'lmg', label: 'LMGs' },
        { id: 'sg', label: 'Shotguns' },
        { id: 'hg', label: 'Handguns' }
    ];
    const STATS = [
        { id: 'damage', label: 'Damage' },
        { id: 'accuracy', label: 'Accuracy' },
        { id: 'handling', label: 'Handling' },
        { id: 'range', label: 'Range' },
        { id: 'rof', label: 'Rate of Fire' },
        { id: 'noise', label: 'Noise Reduction' },
        { id: 'pen', label: 'Penetration' }
    ];
    const BASE = {
        ar:  { damage: 55, accuracy: 62, handling: 60, range: 58, rof: 72, noise: 38, pen: 52 },
        sr:  { damage: 86, accuracy: 82, handling: 38, range: 90, rof: 24, noise: 32, pen: 82 },
        smg: { damage: 40, accuracy: 50, handling: 82, range: 34, rof: 86, noise: 52, pen: 30 },
        lmg: { damage: 62, accuracy: 46, handling: 34, range: 62, rof: 76, noise: 28, pen: 58 },
        sg:  { damage: 80, accuracy: 34, handling: 52, range: 18, rof: 28, noise: 22, pen: 42 },
        hg:  { damage: 46, accuracy: 56, handling: 86, range: 24, rof: 48, noise: 58, pen: 34 }
    };
    const SKIP_DLC = /splinter cell pack weapon|fallen ghosts exclusive/i;

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
    function itemsOf(group) {
        if (!group) return [];
        if (Array.isArray(group.items)) return group.items.filter(Boolean);
        if (group.items && typeof group.items === 'object') return Object.values(group.items).filter(Boolean);
        return [];
    }
    function classId(raw) {
        const s = String(raw || '').toLowerCase();
        if (/handgun|pistol/.test(s)) return 'hg';
        if (/shotgun/.test(s)) return 'sg';
        if (/sniper|marksman/.test(s)) return 'sr';
        if (/light machine|\blmg\b/.test(s)) return 'lmg';
        if (/submachine|\bsmg\b|compact machine/.test(s)) return 'smg';
        if (/assault/.test(s)) return 'ar';
        return '';
    }
    function classLabel(id) {
        return (CLASSES.find(c => c.id === id) || {}).label || id;
    }
    function familyKey(name) {
        let s = String(name || '').toLowerCase();
        s = s.replace(/\(lady killer variant\)/g, '');
        s = s.replace(/\bwhisper pistol\b/g, 'whisper');
        s = s.replace(/\bpsg\s*9mm\b/g, 'psg');
        s = s.replace(/\bmk\s*-?\s*/g, 'mk');
        s = s.replace(/[^a-z0-9]+/g, '');
        return s;
    }
    function displayName(name) {
        return String(name || '').replace(/\s*\(Lady Killer variant\)\s*/i, '').replace(/\s*9mm$/i, '').trim() || String(name || '').trim();
    }
    function dlcClass(it) {
        const n = String(it && it.name || '').toLowerCase();
        if (/u100/.test(n)) return 'lmg';
        if (/ump/.test(n)) return 'smg';
        return classId(it && (it.category || it.region));
    }
    function parseFits(it) {
        const text = String((it && (it.guide || it.location)) || '');
        const m = text.match(/Fits:\s*([^.]+)/i);
        const src = m ? m[1] : text;
        const out = [];
        if (/assault/i.test(src)) out.push('ar');
        if (/sniper/i.test(src)) out.push('sr');
        if (/submachine|\bsmg\b/i.test(src)) out.push('smg');
        if (/shotgun/i.test(src)) out.push('sg');
        if (/light machine|\blmg\b/i.test(src)) out.push('lmg');
        if (/handgun|pistol/i.test(src)) out.push('hg');
        if (!out.length && /m203/i.test(it && it.name || '')) out.push('ar');
        return out;
    }
    function partName(it) {
        return String(it && it.name || '').replace(/^(Scope|Barrel|Stock|Magazine|Underbarrel|Rail|Muzzle|Trigger):\s*/i, '').trim();
    }
    function slotOf(cat) {
        const c = String(cat || '');
        const hit = SLOTS.find(s => s.cats.some(x => x.toLowerCase() === c.toLowerCase()));
        return hit ? hit.id : '';
    }
    const LOADOUT_SLOTS = [
        { id: 'primary1', label: 'Primary 1', kinds: ['ar', 'sr', 'smg', 'lmg', 'sg'] },
        { id: 'primary2', label: 'Primary 2', kinds: ['ar', 'sr', 'smg', 'lmg', 'sg'] },
        { id: 'secondary', label: 'Secondary (Sidearm)', kinds: ['hg'] }
    ];
    function emptyLoadout() {
        return { primary1: '', primary2: '', secondary: '' };
    }
    function emptySave() {
        return { favorites: [], equipped: {}, loadout: emptyLoadout() };
    }
    function slimLoadout(raw) {
        const src = raw && typeof raw === 'object' ? raw : {};
        const out = emptyLoadout();
        LOADOUT_SLOTS.forEach(slot => {
            const id = String(src[slot.id] || '').trim();
            if (id) out[slot.id] = id;
        });
        return out;
    }
    function slimSave(raw) {
        const src = raw && typeof raw === 'object' ? raw : {};
        const favorites = [];
        (Array.isArray(src.favorites) ? src.favorites : []).forEach(k => {
            const id = String(k || '').trim();
            if (id && favorites.indexOf(id) < 0) favorites.push(id);
        });
        const equipped = {};
        const eq = src.equipped && typeof src.equipped === 'object' ? src.equipped : {};
        Object.keys(eq).forEach(w => {
            const slots = eq[w];
            if (!slots || typeof slots !== 'object') return;
            const row = {};
            SLOTS.forEach(s => {
                const v = slots[s.id];
                if (v) row[s.id] = String(v);
            });
            if (Object.keys(row).length) equipped[String(w)] = row;
        });
        return { favorites: favorites.slice(0, 8), equipped, loadout: slimLoadout(src.loadout) };
    }
    function hasFavorites(save) {
        const s = slimSave(save);
        return s.favorites.length > 0;
    }
    function hasLoadout(save) {
        const lo = slimSave(save).loadout;
        return !!(lo.primary1 || lo.primary2 || lo.secondary);
    }
    function weaponById(cat, id) {
        if (!id || !cat) return null;
        return (cat.weapons || []).find(w => w.id === id) || null;
    }
    function slotFits(slotId, weapon) {
        const slot = LOADOUT_SLOTS.find(s => s.id === slotId);
        if (!slot || !weapon) return false;
        return slot.kinds.indexOf(weapon.classId) >= 0;
    }
    // Older saves only stored favorites. Map the first two long guns to Primary 1/2
    // and the first handgun to Sidearm so existing loadouts still show on the Players page.
    function resolveLoadout(save, cat) {
        const s = slimSave(save);
        const out = slimLoadout(s.loadout);
        if (out.primary1 || out.primary2 || out.secondary) return out;
        const favs = s.favorites.map(id => weaponById(cat, id)).filter(Boolean);
        const primaries = favs.filter(w => w.classId !== 'hg');
        const sidearms = favs.filter(w => w.classId === 'hg');
        if (primaries[0]) out.primary1 = primaries[0].id;
        if (primaries[1]) out.primary2 = primaries[1].id;
        if (sidearms[0]) out.secondary = sidearms[0].id;
        return out;
    }
    function loadoutSlotOf(save, weaponId) {
        const lo = slimSave(save).loadout;
        return LOADOUT_SLOTS.filter(s => lo[s.id] === weaponId).map(s => s.id);
    }

    function catalog(data) {
        const cols = (data && data.collectibles) || {};
        const weapons = [];
        const byFam = {};
        function addWeapon(it, source, cls) {
            if (!it || !it.id || !it.name) return;
            if (source === 'dlc' && SKIP_DLC.test(it.name)) return;
            const classKey = cls || classId(it.category || it.region);
            if (!classKey) return;
            const fam = familyKey(it.name);
            if (!fam) return;
            let w = byFam[fam];
            if (!w) {
                w = {
                    id: fam,
                    name: displayName(it.name),
                    classId: classKey,
                    classLabel: classLabel(classKey),
                    ids: [],
                    sources: [],
                    location: it.location || '',
                    region: it.region || '',
                    guide: it.guide || ''
                };
                byFam[fam] = w;
                weapons.push(w);
            }
            if (w.ids.indexOf(it.id) < 0) w.ids.push(it.id);
            if (w.sources.indexOf(source) < 0) w.sources.push(source);
            if (!w.location && it.location) w.location = it.location;
            if (source === 'province' && it.region) w.region = it.region;
            if (source === 'recommended' && it.guide) w.guide = it.guide;
            if (w.name.length > displayName(it.name).length) w.name = displayName(it.name);
        }
        itemsOf(cols.weapons_by_province).forEach(it => addWeapon(it, 'province', classId(it.category)));
        itemsOf(cols.recommended_weapons).forEach(it => addWeapon(it, 'recommended', classId(it.region || it.category)));
        itemsOf(cols.dlc_weapons).forEach(it => addWeapon(it, 'dlc', dlcClass(it)));

        const parts = [];
        const partByKey = {};
        itemsOf(cols.accessory_cases).forEach(it => {
            if (!it || !it.id) return;
            const slot = slotOf(it.category);
            if (!slot) return;
            const fits = parseFits(it);
            const name = partName(it);
            const key = slot + '|' + name.toLowerCase() + '|' + fits.slice().sort().join(',');
            let p = partByKey[key];
            if (!p) {
                p = {
                    key,
                    slot,
                    name,
                    fits,
                    ids: [],
                    cases: []
                };
                partByKey[key] = p;
                parts.push(p);
            }
            p.ids.push(it.id);
            p.cases.push({
                id: it.id,
                region: it.region || '',
                location: it.location || '',
                lat: it.lat,
                long: it.long,
                code: it.code || '',
                legacy_ids: Array.isArray(it.legacy_ids) ? it.legacy_ids.slice() : []
            });
        });
        weapons.sort((a, b) => a.classLabel.localeCompare(b.classLabel) || a.name.localeCompare(b.name));
        return { weapons, parts, slots: SLOTS, classes: CLASSES, stats: STATS };
    }

    function savedCollected(st, id) {
        if (!st || !id) return false;
        const cols = st.collectibles || {};
        for (const g of Object.values(cols)) {
            const it = g && g.items && g.items[id];
            if (it && (it.collected || (Number(it.level) || 0) > 0)) return true;
        }
        const kept = st._keptSaved || {};
        for (const items of Object.values(kept)) {
            const it = items && items[id];
            if (it && it.collected) return true;
        }
        return false;
    }
    function itemDone(st, group, id) {
        const it = st && st.collectibles && st.collectibles[group] && st.collectibles[group].items && st.collectibles[group].items[id];
        if (it && it.collected) return true;
        if (it && Array.isArray(it.legacy_ids) && it.legacy_ids.some(lid => savedCollected(st, lid))) return true;
        return savedCollected(st, id);
    }
    function weaponOwned(st, weapon) {
        if (!weapon) return false;
        return (weapon.ids || []).some(id =>
            itemDone(st, 'weapons_by_province', id) ||
            itemDone(st, 'recommended_weapons', id) ||
            itemDone(st, 'dlc_weapons', id)
        );
    }
    function partFound(st, part) {
        if (!part) return false;
        return (part.cases || []).some(c => itemDone(st, 'accessory_cases', c.id) || (c.legacy_ids || []).some(lid => savedCollected(st, lid)));
    }
    function findPart(cat, partId) {
        if (!partId) return null;
        return (cat.parts || []).find(p => p.ids.indexOf(partId) >= 0 || p.key === partId) || null;
    }
    function partsFor(cat, weapon, slot) {
        return (cat.parts || []).filter(p => p.slot === slot && (!p.fits.length || p.fits.indexOf(weapon.classId) >= 0));
    }
    function partMods(part) {
        const n = String(part && part.name || '').toLowerCase();
        const slot = part && part.slot;
        const z = { damage: 0, accuracy: 0, handling: 0, range: 0, rof: 0, noise: 0, pen: 0 };
        if (slot === 'muzzle') {
            if (/suppressor/.test(n)) return { damage: -20, accuracy: -2, handling: -4, range: -18, rof: 0, noise: 36, pen: -40 };
            if (/compensator v2/.test(n)) return { damage: 0, accuracy: 8, handling: 16, range: 0, rof: 0, noise: -2, pen: 0 };
            if (/compensator/.test(n)) return { damage: 0, accuracy: 6, handling: 14, range: 0, rof: 0, noise: -2, pen: 0 };
        }
        if (slot === 'barrel') {
            if (/long/.test(n)) return { damage: 10, accuracy: 8, handling: -12, range: 14, rof: 0, noise: -2, pen: 10 };
            if (/short/.test(n)) return { damage: -10, accuracy: -4, handling: 14, range: -12, rof: 0, noise: 2, pen: -10 };
        }
        if (slot === 'stock') {
            if (/compensat/.test(n)) return { damage: 0, accuracy: 10, handling: -8, range: 2, rof: 0, noise: 0, pen: 0 };
            if (/fold|short/.test(n)) return { damage: 0, accuracy: -8, handling: 12, range: -2, rof: 0, noise: 0, pen: 0 };
        }
        if (slot === 'magazine') {
            if (/large/.test(n)) return { damage: 0, accuracy: -4, handling: -10, range: 0, rof: 0, noise: 0, pen: 0 };
            return { damage: 0, accuracy: -2, handling: -6, range: 0, rof: 0, noise: 0, pen: 0 };
        }
        if (slot === 'underbarrel') {
            if (/m203/.test(n)) return { damage: 8, accuracy: -4, handling: -10, range: 4, rof: -4, noise: -6, pen: 6 };
            if (/vertical/.test(n)) return { damage: 0, accuracy: 8, handling: 6, range: 0, rof: 0, noise: 0, pen: 0 };
            return { damage: 0, accuracy: 4, handling: 10, range: 0, rof: 0, noise: 0, pen: 0 };
        }
        if (slot === 'rail') {
            if (/range finder/.test(n)) return { damage: 0, accuracy: 8, handling: -2, range: 12, rof: 0, noise: 0, pen: 0 };
            return { damage: 0, accuracy: 8, handling: 4, range: 0, rof: 0, noise: -6, pen: 0 };
        }
        if (slot === 'scope') {
            if (/t5xi|tars|g28|posp|pks|digital/.test(n)) return { damage: 0, accuracy: 16, handling: -10, range: 14, rof: 0, noise: 0, pen: 0 };
            if (/g33|ta31/.test(n)) return { damage: 0, accuracy: 14, handling: -8, range: 10, rof: 0, noise: 0, pen: 0 };
            return { damage: 0, accuracy: 12, handling: -4, range: 6, rof: 0, noise: 0, pen: 0 };
        }
        return z;
    }
    function clamp(n) { return Math.max(0, Math.min(100, Math.round(n))); }
    function statsFor(weapon, equippedParts) {
        const base = Object.assign({}, BASE[weapon && weapon.classId] || BASE.ar);
        const delta = { damage: 0, accuracy: 0, handling: 0, range: 0, rof: 0, noise: 0, pen: 0 };
        (equippedParts || []).forEach(p => {
            const m = partMods(p);
            STATS.forEach(s => { delta[s.id] += m[s.id] || 0; });
        });
        const total = {};
        STATS.forEach(s => { total[s.id] = clamp((base[s.id] || 0) + delta[s.id]); });
        return { base, delta, total };
    }
    function hintFor(part, found) {
        if (found) return 'Found';
        const c = (part.cases || [])[0] || {};
        const bits = [c.region, c.location].filter(Boolean);
        return bits.length ? ('Still needed · ' + bits.join(' · ')) : 'Still needed';
    }

    function statBarsHtml(stats, compact) {
        return `<div class="wl-gs-stats${compact ? ' is-compact' : ''}">${STATS.map(s => {
            const v = stats.total[s.id];
            const d = stats.delta[s.id];
            const dTxt = d ? `<span class="wl-gs-delta ${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${d}</span>` : '<span class="wl-gs-delta">0</span>';
            return `<div class="wl-gs-stat"><div class="wl-gs-stat-k"><span>${esc(s.label)}</span>${dTxt}<b>${v}</b></div>
                <div class="wl-gs-bar"><i style="width:${v}%"></i></div></div>`;
        }).join('')}</div>`;
    }
    function equippedList(cat, save, weapon) {
        const row = (slimSave(save).equipped || {})[weapon.id] || {};
        return SLOTS.map(slot => {
            const part = findPart(cat, row[slot.id]);
            return { slot, part };
        });
    }
    function weaponBuildHtml(cat, save, weapon, st, slotLabel) {
        if (!weapon) {
            return `<article class="wl-gs-fav-card is-empty"><header><div><b>${esc(slotLabel || 'Empty slot')}</b></div></header>
                <p class="wl-gs-mute">No weapon assigned.</p></article>`;
        }
        const rows = equippedList(cat, save, weapon);
        const parts = rows.map(r => r.part).filter(Boolean);
        const stats = statsFor(weapon, parts);
        const owned = st ? weaponOwned(st, weapon) : null;
        return `<article class="wl-gs-fav-card">
            <header><div>${slotLabel ? `<span class="wl-gs-slot-k">${esc(slotLabel)}</span> ` : ''}<b>${esc(weapon.name)}</b> <span class="wl-gs-chip">${esc(weapon.classLabel)}</span>
                ${owned == null ? '' : `<span class="wl-gs-chip ${owned ? 'ok' : 'need'}">${owned ? 'Owned' : 'Not found yet'}</span>`}</div></header>
            <ul class="wl-gs-slots">${rows.map(r => `<li><span>${esc(r.slot.label)}</span><b>${r.part ? esc(r.part.name) : '—'}</b></li>`).join('')}</ul>
            ${statBarsHtml(stats, true)}
        </article>`;
    }
    function loadoutCardHtml(cat, save, st, opts) {
        const s = slimSave(save);
        const lo = resolveLoadout(s, cat);
        const filled = !!(lo.primary1 || lo.primary2 || lo.secondary);
        if (!filled) {
            if (opts && opts.hideEmpty) return '';
            return `<div class="wl-gs-fav" id="wlGsLoadout"><div class="wl-gs-fav-h"><i class="fas fa-crosshairs"></i> Squad Loadout</div>
                <p class="wl-gs-mute">Assign Primary 1, Primary 2, and a Sidearm so squadmates can see what you carry. Favorites still pin extra builds below.</p></div>`;
        }
        const cards = LOADOUT_SLOTS.map(slot => weaponBuildHtml(cat, s, weaponById(cat, lo[slot.id]), st, slot.label)).join('');
        return `<div class="wl-gs-fav" id="wlGsLoadout"><div class="wl-gs-fav-h"><i class="fas fa-crosshairs"></i> Squad Loadout</div>
            <div class="wl-gs-fav-grid">${cards}</div></div>`;
    }
    function favoriteCardHtml(cat, save, st, opts) {
        const s = slimSave(save);
        if (!s.favorites.length) {
            if (opts && opts.hideEmpty) return '';
            return `<div class="wl-gs-fav" id="wlGsFav"><div class="wl-gs-fav-h"><i class="fas fa-star"></i> Favorite Weapon(s)</div>
                <p class="wl-gs-mute">Star a weapon to pin extra Gunsmith builds here. Use Squad Loadout above for Primary 1, Primary 2, and Sidearm.</p></div>`;
        }
        const cards = s.favorites.map(fid => {
            const w = cat.weapons.find(x => x.id === fid);
            if (!w) return '';
            return weaponBuildHtml(cat, s, w, st, '');
        }).join('');
        return `<div class="wl-gs-fav" id="wlGsFav"><div class="wl-gs-fav-h"><i class="fas fa-star"></i> Favorite Weapon(s)</div>
            <div class="wl-gs-fav-grid">${cards}</div></div>`;
    }
    function profileCardHtml(save, data) {
        const s = slimSave(save);
        const cat = catalog(data || {});
        const loadoutHtml = loadoutCardHtml(cat, s, null, { hideEmpty: true });
        const favHtml = s.favorites.length ? favoriteCardHtml(cat, s, null, { hideEmpty: true }) : '';
        if (!loadoutHtml && !favHtml) return '';
        ensureStyles();
        return `<div class="wl-gs-profile">${loadoutHtml}${favHtml}</div>`;
    }

    const UI = { filter: 'all', q: '', cls: '', selected: '', slot: 'scope' };

    function currentSave(st) {
        st = st || (typeof appState !== 'undefined' ? appState : null);
        if (!st) return emptySave();
        st.gunsmith = slimSave(st.gunsmith);
        return st.gunsmith;
    }
    function persist(st) {
        if (!st) return;
        st.gunsmith = slimSave(st.gunsmith);
        const favs = st.gunsmith.favorites;
        const cat = catalog(st.gameData || {});
        const names = favs.map(id => (cat.weapons.find(w => w.id === id) || {}).name).filter(Boolean);
        const lo = resolveLoadout(st.gunsmith, cat);
        const p1 = weaponById(cat, lo.primary1);
        const p2 = weaponById(cat, lo.primary2);
        if (st.wallet) {
            if (p1) st.wallet.pf_favweapon = p1.name;
            else if (names[0]) st.wallet.pf_favweapon = names[0];
            else if (st.wallet.pf_favweapon && cat.weapons.some(w => w.name === st.wallet.pf_favweapon)) st.wallet.pf_favweapon = '';
            if (p2) st.wallet.pf_favweapon2 = p2.name;
            else if (names[1]) st.wallet.pf_favweapon2 = names[1];
            else if (st.wallet.pf_favweapon2 && cat.weapons.some(w => w.name === st.wallet.pf_favweapon2)) st.wallet.pf_favweapon2 = '';
        }
        if (typeof st.saveProgress !== 'function') return;
        if (!st.currentUser || !st.getUserKey || !st.getUserKey()) st.saveProgress();
        else st.saveProgress(['gunsmith', 'wallet']);
    }
    function sectionHtml(st) {
        st = st || (typeof appState !== 'undefined' ? appState : null);
        if (!st || !st.gameData) return '';
        const cat = catalog(st.gameData);
        const save = currentSave(st);
        if (!UI.selected && cat.weapons[0]) UI.selected = save.favorites[0] || cat.weapons[0].id;
        return `<section class="category-section section-collapsed" id="wlGunsmithSection">
            <div class="category-header" onclick="this.parentElement.classList.toggle('section-collapsed')"><h2>🔫 My Weapons / Gunsmith Loadout</h2><span class="sec-progress"></span><span>▾</span></div>
            <div class="section-content" id="wlGunsmithRoot">${innerHtml(st, cat, save)}</div>
        </section>`;
    }
    function innerHtml(st, cat, save) {
        const ownedN = cat.weapons.filter(w => weaponOwned(st, w)).length;
        const q = UI.q.trim().toLowerCase();
        const list = cat.weapons.filter(w => {
            if (UI.filter === 'owned' && !weaponOwned(st, w)) return false;
            if (UI.cls && w.classId !== UI.cls) return false;
            if (q && !(w.name.toLowerCase().includes(q) || w.classLabel.toLowerCase().includes(q))) return false;
            return true;
        });
        const selected = cat.weapons.find(w => w.id === UI.selected) || list[0] || cat.weapons[0];
        if (selected) UI.selected = selected.id;
        return `${loadoutCardHtml(cat, save, st)}${favoriteCardHtml(cat, save, st)}
            <div class="wl-gs-toolbar">
                <div class="wl-gs-toggle" role="tablist">
                    <button type="button" class="wl-gs-btn${UI.filter === 'owned' ? ' on' : ''}" data-gs-filter="owned">Owned / Found (${ownedN})</button>
                    <button type="button" class="wl-gs-btn${UI.filter === 'all' ? ' on' : ''}" data-gs-filter="all">All Weapons (${cat.weapons.length})</button>
                </div>
                <input class="wl-gs-search" id="wlGsSearch" type="search" placeholder="Search weapons" value="${esc(UI.q)}" autocomplete="off">
                <div class="wl-gs-classes">${CLASSES.map(c => `<button type="button" class="wl-gs-btn${UI.cls === c.id ? ' on' : ''}" data-gs-class="${c.id}">${esc(c.label)}</button>`).join('')}
                    <button type="button" class="wl-gs-btn${!UI.cls ? ' on' : ''}" data-gs-class="">All classes</button></div>
            </div>
            <div class="wl-gs-layout">
                <div class="wl-gs-list" role="list">${list.length ? list.map(w => weaponRow(st, save, w)).join('') : '<p class="wl-gs-mute">No weapons match that filter.</p>'}</div>
                <div class="wl-gs-detail">${selected ? detailHtml(st, cat, save, selected) : ''}</div>
            </div>`;
    }
    function weaponRow(st, save, w) {
        const owned = weaponOwned(st, w);
        const fav = save.favorites.indexOf(w.id) >= 0;
        const assigned = loadoutSlotOf(save, w.id);
        const slotChip = assigned.length ? `<span class="wl-gs-chip ok">${assigned.map(id => (LOADOUT_SLOTS.find(s => s.id === id) || {}).label || id).join(' · ')}</span>` : '';
        return `<div class="wl-gs-wep${UI.selected === w.id ? ' on' : ''}" data-gs-select="${esc(w.id)}" role="listitem">
            <button type="button" class="wl-gs-star${fav ? ' on' : ''}" data-gs-fav="${esc(w.id)}" aria-label="${fav ? 'Unfavorite' : 'Favorite'} ${esc(w.name)}">${fav ? '★' : '☆'}</button>
            <div class="wl-gs-wep-t"><b>${esc(w.name)}</b><span>${esc(w.classLabel)}${w.region ? ' · ' + esc(w.region) : ''}</span></div>
            ${slotChip}
            <span class="wl-gs-chip ${owned ? 'ok' : 'need'}">${owned ? 'Owned' : 'Need'}</span>
        </div>`;
    }
    function detailHtml(st, cat, save, w) {
        const row = save.equipped[w.id] || {};
        const equippedParts = SLOTS.map(s => findPart(cat, row[s.id])).filter(Boolean);
        const stats = statsFor(w, equippedParts);
        const slot = SLOTS.find(s => s.id === UI.slot) || SLOTS[0];
        const options = partsFor(cat, w, slot.id);
        const fav = save.favorites.indexOf(w.id) >= 0;
        return `<div class="wl-gs-detail-h">
                <div><b>${esc(w.name)}</b> <span class="wl-gs-chip">${esc(w.classLabel)}</span>
                    <span class="wl-gs-chip ${weaponOwned(st, w) ? 'ok' : 'need'}">${weaponOwned(st, w) ? 'Owned / Found' : 'Not found yet'}</span></div>
                <button type="button" class="wl-gs-btn${fav ? ' on' : ''}" data-gs-fav="${esc(w.id)}">${fav ? '★ Favorited' : '☆ Favorite'}</button>
            </div>
            <div class="wl-gs-assign">${LOADOUT_SLOTS.filter(slot => slotFits(slot.id, w)).map(slot => {
                const on = save.loadout[slot.id] === w.id;
                return `<button type="button" class="wl-gs-btn${on ? ' on' : ''}" data-gs-assign="${esc(slot.id)}" data-gs-weapon="${esc(w.id)}">${on ? '✓ ' : ''}${esc(slot.label)}</button>`;
            }).join('')}</div>
            ${w.location ? `<p class="wl-gs-mute">${esc(w.location)}</p>` : ''}
            ${statBarsHtml(stats)}
            <div class="wl-gs-slotbar">${SLOTS.map(s => {
                const p = findPart(cat, row[s.id]);
                return `<button type="button" class="wl-gs-slot${UI.slot === s.id ? ' on' : ''}" data-gs-slot="${s.id}"><span>${esc(s.label)}</span><b>${p ? esc(p.name) : (s.id === 'trigger' ? 'Fixed' : 'None')}</b></button>`;
            }).join('')}</div>
            <div class="wl-gs-parts">${slot.id === 'trigger'
                ? '<p class="wl-gs-mute">Wildlands keeps the trigger fixed on each weapon. Fire mode is part of the gun, so there is no Trigger Accessory Case to collect.</p>'
                : (options.length ? options.map(p => partRow(st, save, w, p, row[slot.id])).join('') : '<p class="wl-gs-mute">No Accessory Case parts in this slot fit this weapon class.</p>')}
            </div>`;
    }
    function partRow(st, save, w, p, equippedId) {
        const found = partFound(st, p);
        const on = p.ids.indexOf(equippedId) >= 0;
        const mods = partMods(p);
        const deltas = STATS.filter(s => mods[s.id]).map(s => `<span class="wl-gs-delta ${mods[s.id] > 0 ? 'up' : 'down'}">${esc(s.label)} ${mods[s.id] > 0 ? '+' : ''}${mods[s.id]}</span>`).join('');
        return `<button type="button" class="wl-gs-part${on ? ' on' : ''}${found ? ' found' : ' missing'}" data-gs-equip="${esc(w.id)}" data-gs-part="${esc(p.ids[0])}" data-gs-slot="${esc(p.slot)}">
            <div class="wl-gs-part-h"><b>${esc(p.name)}</b><span class="wl-gs-chip ${found ? 'ok' : 'need'}">${found ? 'Found' : 'Still needed'}</span></div>
            <div class="wl-gs-mute">${esc(hintFor(p, found))}</div>
            <div class="wl-gs-deltas">${deltas || '<span class="wl-gs-mute">No listed stat tradeoff</span>'}</div>
        </button>`;
    }

    function ensureStyles() {
        if (typeof document === 'undefined' || document.getElementById('wl-gs-styles')) return;
        const style = document.createElement('style');
        style.id = 'wl-gs-styles';
        style.textContent = `
            #wlGunsmithSection { scroll-margin-top: calc(var(--ww-tracker-sticky-top, var(--ww-bar-h, 60px)) + 4.5rem); }
            #wlGunsmithSection .section-content { overflow: hidden; }
            .wl-gs-fav { margin: 0 0 14px; padding: 12px; border-radius: 12px; background: rgba(255,85,0,.08); border: 1px solid rgba(255,85,0,.35); }
            .wl-gs-fav-h { font-weight: 900; letter-spacing: .04em; text-transform: uppercase; font-size: .82rem; color: #fdba74; margin-bottom: 8px; display: flex; gap: 8px; align-items: center; }
            .wl-gs-fav-grid { display: grid; grid-template-columns: 1fr; gap: 10px; }
            @media (min-width: 900px) { .wl-gs-fav-grid { grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); } }
            .wl-gs-fav-card { background: rgba(15,23,42,.55); border: 1px solid rgba(255,255,255,.1); border-radius: 12px; padding: 10px; }
            .wl-gs-slots { list-style: none; margin: 8px 0; padding: 0; display: grid; grid-template-columns: 1fr; gap: 4px; }
            @media (min-width: 640px) { .wl-gs-slots { grid-template-columns: 1fr 1fr; gap: 4px 14px; } }
            @media (max-width: 640px) {
                #wlGunsmithSection .section-content { padding: 0.75rem; }
                .wl-gs-fav { padding: 8px; }
                .wl-gs-slots li { grid-template-columns: 6.2rem 1fr; }
            }
            .wl-gs-slots li { display: grid; grid-template-columns: 7.2rem 1fr; gap: 8px; font-size: .78rem; align-items: baseline; }
            .wl-gs-slots span { color: #94a3b8; }
            .wl-gs-slots b { text-align: right; }
            .wl-gs-toolbar { display: flex; flex-direction: column; gap: 8px; margin-bottom: 10px; }
            .wl-gs-toggle, .wl-gs-classes, .wl-gs-slotbar { display: flex; flex-wrap: wrap; gap: 6px; }
            .wl-gs-btn, .wl-gs-slot, .wl-gs-star, .wl-gs-part, .wl-gs-wep { min-height: 44px; }
            .wl-gs-btn, .wl-gs-slot { border: 1px solid rgba(255,255,255,.14); background: #1e293b; color: #e2e8f0; border-radius: 10px; padding: 8px 12px; font-weight: 800; font-size: .75rem; cursor: pointer; }
            .wl-gs-btn.on, .wl-gs-slot.on { background: #ff5500; border-color: #ff5500; color: #fff; }
            .wl-gs-search { min-height: 44px; width: 100%; border-radius: 10px; border: 1px solid rgba(255,255,255,.15); background: #1e293b; color: #fff; padding: 10px 12px; font-size: 16px; }
            .wl-gs-layout { display: grid; grid-template-columns: 1fr; gap: 12px; }
            @media (min-width: 980px) { .wl-gs-layout { grid-template-columns: minmax(240px, 34%) 1fr; } }
            .wl-gs-list { display: flex; flex-direction: column; gap: 6px; max-height: 62vh; overflow: auto; }
            .wl-gs-wep { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 10px; border: 1px solid rgba(255,255,255,.1); background: #1e293b; cursor: pointer; }
            .wl-gs-wep.on { border-color: #ff5500; }
            .wl-gs-wep-t { flex: 1; min-width: 0; display: flex; flex-direction: column; }
            .wl-gs-wep-t span, .wl-gs-mute { color: #94a3b8; font-size: .75rem; }
            .wl-gs-star { width: 44px; border: 0; background: transparent; color: #fbbf24; font-size: 1.2rem; cursor: pointer; }
            .wl-gs-chip { display: inline-flex; align-items: center; padding: 2px 8px; border-radius: 999px; font-size: .68rem; font-weight: 800; border: 1px solid rgba(255,255,255,.14); }
            .wl-gs-chip.ok { color: #86efac; border-color: rgba(34,197,94,.45); }
            .wl-gs-chip.need { color: #fcd34d; border-color: rgba(245,158,11,.45); }
            .wl-gs-detail-h { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; align-items: center; margin-bottom: 8px; }
            .wl-gs-stats { display: grid; gap: 6px; margin: 8px 0 12px; }
            .wl-gs-stat-k { display: flex; gap: 8px; align-items: baseline; font-size: .75rem; }
            .wl-gs-stat-k span { flex: 1; color: #cbd5e1; }
            .wl-gs-bar { height: 8px; border-radius: 99px; background: rgba(148,163,184,.25); overflow: hidden; }
            .wl-gs-bar > i { display: block; height: 100%; background: linear-gradient(90deg, #f59e0b, #22c55e); }
            .wl-gs-delta { font-variant-numeric: tabular-nums; font-weight: 800; font-size: .72rem; }
            .wl-gs-delta.up { color: #86efac; } .wl-gs-delta.down { color: #fca5a5; }
            .wl-gs-slot { display: flex; flex-direction: column; align-items: flex-start; min-width: 7.5rem; }
            .wl-gs-slot b { font-size: .72rem; font-weight: 700; }
            .wl-gs-parts { display: grid; grid-template-columns: 1fr; gap: 8px; margin-top: 10px; }
            @media (min-width: 720px) { .wl-gs-parts { grid-template-columns: 1fr 1fr; } }
            .wl-gs-part { text-align: left; border-radius: 12px; border: 1px solid rgba(255,255,255,.12); background: #0f172a; color: inherit; padding: 10px; cursor: pointer; }
            .wl-gs-part.on { border-color: #ff5500; box-shadow: 0 0 0 1px #ff5500 inset; }
            .wl-gs-part.missing { opacity: .92; }
            .wl-gs-part-h { display: flex; justify-content: space-between; gap: 8px; align-items: center; }
            .wl-gs-deltas { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
            .wl-gs-profile .wl-gs-fav { background: rgba(127,127,127,.1); border-color: var(--line, rgba(255,255,255,.12)); }
            .wl-gs-profile .wl-gs-fav-h { color: var(--accent, #ff5f1f); }
            .wl-gs-profile .wl-gs-fav-card { background: rgba(127,127,127,.08); }
            .wl-gs-profile .wl-gs-slots span, .wl-gs-profile .wl-gs-mute, .wl-gs-profile .wl-gs-stat-k span { color: var(--mute, #9aa4b2); }
            .wl-gs-slot-k { display: block; font-size: .68rem; letter-spacing: .06em; text-transform: uppercase; color: #fdba74; font-weight: 900; margin-bottom: 2px; }
            .wl-gs-assign { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 10px; }
            .wl-gs-fav-card.is-empty { opacity: .8; }
        `;
        document.head.appendChild(style);
    }

    function bind(rootEl, st) {
        if (!rootEl) return;
        rootEl.onclick = (e) => {
            const t = e.target.closest('[data-gs-filter],[data-gs-class],[data-gs-select],[data-gs-fav],[data-gs-slot],[data-gs-equip],[data-gs-assign]');
            if (!t || !rootEl.contains(t)) return;
            e.preventDefault();
            e.stopPropagation();
            if (t.dataset.gsFilter) UI.filter = t.dataset.gsFilter;
            else if (t.hasAttribute('data-gs-class')) UI.cls = t.getAttribute('data-gs-class') || '';
            else if (t.dataset.gsSelect) UI.selected = t.dataset.gsSelect;
            else if (t.dataset.gsSlot && !t.dataset.gsEquip) UI.slot = t.dataset.gsSlot;
            else if (t.dataset.gsAssign) {
                const save = currentSave(st);
                const slot = t.dataset.gsAssign;
                const wid = t.dataset.gsWeapon;
                const cat = catalog(st.gameData || {});
                const weapon = weaponById(cat, wid);
                if (!slotFits(slot, weapon)) return;
                if (save.loadout[slot] === wid) save.loadout[slot] = '';
                else {
                    save.loadout[slot] = wid;
                    if (save.favorites.indexOf(wid) < 0) save.favorites.push(wid);
                }
                persist(st);
            } else if (t.dataset.gsFav) {
                const save = currentSave(st);
                const id = t.dataset.gsFav;
                const i = save.favorites.indexOf(id);
                if (i >= 0) save.favorites.splice(i, 1);
                else save.favorites.push(id);
                persist(st);
            } else if (t.dataset.gsEquip) {
                const save = currentSave(st);
                const wid = t.dataset.gsEquip, slot = t.dataset.gsSlot, pid = t.dataset.gsPart;
                save.equipped[wid] = save.equipped[wid] || {};
                if (save.equipped[wid][slot] === pid) delete save.equipped[wid][slot];
                else save.equipped[wid][slot] = pid;
                if (!Object.keys(save.equipped[wid]).length) delete save.equipped[wid];
                persist(st);
            }
            refresh(st);
        };
        const search = rootEl.querySelector('#wlGsSearch');
        if (search) {
            search.oninput = () => { UI.q = search.value; refresh(st, true); };
        }
    }
    function refresh(st, keepSearch) {
        if (typeof document === 'undefined') return;
        st = st || (typeof appState !== 'undefined' ? appState : null);
        const rootEl = document.getElementById('wlGunsmithRoot');
        if (!rootEl || !st || !st.gameData) return;
        ensureStyles();
        const searchFocused = document.activeElement && document.activeElement.id === 'wlGsSearch';
        if (searchFocused) keepSearch = true;
        const q = keepSearch ? UI.q : ((rootEl.querySelector('#wlGsSearch') || {}).value || UI.q);
        UI.q = q;
        const cat = catalog(st.gameData);
        rootEl.innerHTML = innerHtml(st, cat, currentSave(st));
        bind(rootEl, st);
        if (keepSearch) {
            const search = rootEl.querySelector('#wlGsSearch');
            if (search) { search.focus(); search.setSelectionRange(search.value.length, search.value.length); }
        }
    }
    function mount(st) {
        ensureStyles();
        refresh(st);
    }

    return {
        SLOTS, CLASSES, STATS, LOADOUT_SLOTS, catalog, familyKey, classId, slimSave, emptySave, hasFavorites, hasLoadout,
        resolveLoadout, slotFits, weaponOwned, partFound, statsFor, partMods, partsFor, findPart,
        sectionHtml, profileCardHtml, favoriteCardHtml, loadoutCardHtml, weaponBuildHtml, ensureStyles, mount, refresh, persist
    };
}));
