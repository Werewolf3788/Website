/* Ghost Recon Wildlands Tier One Mode progression table (Tier 50 → 1).
 * Values match ghostrecon.fandom.com/wiki/Tier_One_Mode and in-game PS5
 * checkpoints. Points / bonus % come from WWWildlandsTier.TIERS so the
 * tracker, squad summary, and this table stay on one source of truth.
 * The panel starts collapsed and only builds the 50-row table on expand. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.WWWildlandsTierTable = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const GEAR = {
        49: 'Jaws (Mask Accessory)',
        45: 'Wingnut (Headgear)',
        40: 'Desert Tech HTI BDC (Sniper Rifle)',
        35: 'Red Shemagh (Mask Accessory)',
        30: 'Old Glory (Tattoo)',
        25: 'Galea (Face Paint)',
        20: 'Wolf Skin (Weapon Paint)',
        15: 'Operator Mask / Bandana',
        10: '1%er (Tattoo)',
        5: 'LVOA-C Bad News (Assault Rifle)',
        1: 'Grey Python (Weapon Paint)'
    };
    // Supply-pack resource amounts from the wiki table. Gear tiers pay 0 supplies.
    const PACKS = {
        50: 0, 49: 0, 48: 1000, 47: 1000, 46: 1000, 45: 0,
        44: 1250, 43: 1250, 42: 1250, 41: 1250, 40: 0,
        39: 1500, 38: 1500, 37: 1500, 36: 1500, 35: 0,
        34: 1750, 33: 1750, 32: 1750, 31: 1750, 30: 0,
        29: 2000, 28: 2000, 27: 2000, 26: 2000, 25: 0,
        24: 2250, 23: 2250, 22: 2250, 21: 2250, 20: 0,
        19: 2500, 18: 2500, 17: 2500, 16: 2500, 15: 0,
        14: 2750, 13: 2750, 12: 2750, 11: 2750, 10: 0,
        9: 3000, 8: 3000, 7: 3000, 6: 3000, 5: 0,
        4: 3250, 3: 3250, 2: 3250, 1: 0
    };
    const LOCKOUTS = {
        45: { difficulty: 'Regular', note: 'Minimum difficulty locked to Regular' },
        40: { difficulty: 'Advanced', note: 'Minimum difficulty locked to Advanced' },
        35: { difficulty: 'Extreme', note: 'Minimum difficulty locked to Extreme; radar clouds disabled' }
    };

    const UI = { open: false, filter: 'all' };

    function num(n) { n = Number(n); return isNaN(n) ? 0 : n; }
    function fmt(n) { return Math.round(num(n)).toLocaleString('en-US'); }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
    function tierApi() {
        if (typeof module === 'object' && module.exports) {
            try { return require('./wildlands-tier.js'); } catch (e) { return null; }
        }
        return (typeof window !== 'undefined' && window.WWWildlandsTier) || null;
    }
    function bonusRow(tier) {
        const api = tierApi();
        const row = api && api.TIERS && api.TIERS[tier];
        return row || { points: 0, supplies: 0, tierPoints: 0 };
    }
    function prestigeFor(tier) {
        return tier === 50 ? 3000 : 300;
    }
    function difficultyFor(tier) {
        const t = Math.max(1, Math.min(50, Math.round(num(tier) || 50)));
        if (t <= 35) return { id: 'extreme', label: 'Extreme', radarClouds: false, note: 'Radar clouds disabled' };
        if (t <= 40) return { id: 'advanced', label: 'Advanced', radarClouds: true, note: '' };
        if (t <= 45) return { id: 'regular', label: 'Regular', radarClouds: true, note: '' };
        return { id: '', label: 'No lock', radarClouds: true, note: '' };
    }
    function lockoutFor(tier) {
        return LOCKOUTS[tier] || null;
    }
    function isMilestone(tier) {
        return tier === 50 || !!GEAR[tier] || !!LOCKOUTS[tier];
    }
    function rewardText(tier) {
        const pc = prestigeFor(tier);
        const gear = GEAR[tier] || '';
        const pack = PACKS[tier] || 0;
        const bits = [];
        if (tier === 50) bits.push(fmt(pc) + ' Prestige Credits (first unlock)');
        else bits.push(fmt(pc) + ' Prestige Credits');
        if (gear) bits.push(gear);
        else if (pack) bits.push('Supply Pack (+' + fmt(pack) + ' resources)');
        return bits.join(' · ');
    }
    function buildRows() {
        const rows = [];
        let cumulative = 0;
        for (let tier = 50; tier >= 1; tier--) {
            const bonus = bonusRow(tier);
            cumulative += bonus.points || 0;
            const next = tier > 1 ? tier - 1 : null;
            const nextBonus = next ? bonusRow(next) : null;
            const diff = difficultyFor(tier);
            const lock = lockoutFor(tier);
            rows.push({
                tier,
                points: bonus.points || 0,
                cumulative,
                next,
                nextPoints: nextBonus ? nextBonus.points : 0,
                suppliesBonus: bonus.supplies || 0,
                tierPointsBonus: bonus.tierPoints || 0,
                prestige: prestigeFor(tier),
                pack: PACKS[tier] || 0,
                gear: GEAR[tier] || '',
                reward: rewardText(tier),
                difficulty: diff.label,
                difficultyId: diff.id,
                radarClouds: diff.radarClouds,
                lockout: lock ? lock.note : '',
                milestone: isMilestone(tier)
            });
        }
        return rows;
    }
    const ROWS = buildRows();
    function rowFor(tier) {
        return ROWS.find(r => r.tier === Number(tier)) || null;
    }
    function nextMilestone(currentTier) {
        const t = Math.max(1, Math.min(50, Math.round(num(currentTier) || 50)));
        return ROWS.find(r => r.tier < t && r.milestone && r.tier !== 50) || null;
    }
    function nextReward(currentTier) {
        const t = Math.max(1, Math.min(50, Math.round(num(currentTier) || 50)));
        return t > 1 ? rowFor(t - 1) : null;
    }
    function filteredRows(filter, currentTier) {
        if (filter !== 'milestones') return ROWS.slice();
        const keep = {};
        ROWS.forEach(r => { if (r.milestone) keep[r.tier] = true; });
        const cur = Math.round(num(currentTier));
        if (cur >= 1 && cur <= 50) keep[cur] = true;
        return ROWS.filter(r => keep[r.tier]);
    }
    function walletInfo(wallet) {
        const api = tierApi();
        if (api && typeof api.read === 'function') return api.read(wallet || {});
        const w = wallet || {};
        const active = w.tier_one === true || w.tier_one === 1 || w.tier_one === '1';
        const tier = Math.max(1, Math.min(50, Math.round(num(w.tier) || 50)));
        return { active, unlocked: (num(w.level) || 1) >= 30, tier, points: Math.max(0, Math.floor(num(w.tier_points))), need: 0 };
    }
    function rowState(row, info) {
        if (!info || !info.active) return '';
        if (row.tier === info.tier) return 'current';
        if (row.tier > info.tier) return 'cleared';
        return 'upcoming';
    }
    function statusHtml(info) {
        if (!info || !info.active) {
            return '<p class="wl-tier-prog-status">Activate Tier One Mode to highlight your current Tier, cleared ranks, and the next milestone unlock.</p>';
        }
        const current = rowFor(info.tier);
        const upcoming = nextReward(info.tier);
        const mile = nextMilestone(info.tier);
        const bits = [];
        if (current) bits.push('Supplies +' + current.suppliesBonus + '% · Tier Points +' + current.tierPointsBonus + '%');
        if (info.need) bits.push(fmt(info.points) + ' / ' + fmt(info.need) + ' Tier Points toward Tier ' + (info.tier - 1));
        if (upcoming) bits.push('Next reward: ' + upcoming.reward);
        if (mile) bits.push('Next milestone: Tier ' + mile.tier + ' — ' + (mile.gear || mile.lockout || mile.reward));
        else bits.push('All milestone unlocks cleared');
        return '<p class="wl-tier-prog-status"><b>Current Tier ' + info.tier + '</b>' +
            bits.map(x => ' · ' + esc(x)).join('') + '</p>';
    }
    function tableHtml(wallet, filter) {
        const info = walletInfo(wallet);
        const rows = filteredRows(filter || UI.filter, info.active ? info.tier : null);
        const body = rows.map(r => {
            const state = rowState(r, info);
            const cls = ['wl-tier-prog-row', state ? 'is-' + state : '', r.milestone ? 'is-mile' : ''].filter(Boolean).join(' ');
            const mark = state === 'current' ? 'Current' : (state === 'cleared' ? 'Cleared' : '');
            const nextLabel = r.next ? ('Tier ' + r.next + ' needs ' + fmt(r.nextPoints)) : 'Max rank';
            const lock = r.lockout ? r.lockout : (r.difficultyId ? r.difficulty + ' minimum' : '—');
            return '<tr class="' + cls + '" data-tier="' + r.tier + '">' +
                '<td class="wl-tier-prog-tier">' + r.tier + (mark ? ' <span class="wl-tier-prog-mark">' + mark + '</span>' : '') + '</td>' +
                '<td>' + fmt(r.points) + '<span class="wl-tier-prog-sub">Cumulative ' + fmt(r.cumulative) + '</span></td>' +
                '<td>' + esc(nextLabel) + '</td>' +
                '<td>+' + r.suppliesBonus + '%</td>' +
                '<td>+' + r.tierPointsBonus + '%</td>' +
                '<td>' + esc(r.reward) + '</td>' +
                '<td>' + esc(lock) + '</td>' +
                '</tr>';
        }).join('');
        const cards = rows.map(r => {
            const state = rowState(r, info);
            const cls = ['wl-tier-prog-card', state ? 'is-' + state : '', r.milestone ? 'is-mile' : ''].filter(Boolean).join(' ');
            const mark = state === 'current' ? 'Current' : (state === 'cleared' ? 'Cleared' : '');
            const nextLabel = r.next ? ('Next Tier ' + r.next + ' needs ' + fmt(r.nextPoints)) : 'Max rank';
            const lock = r.lockout ? r.lockout : (r.difficultyId ? r.difficulty + ' minimum' : 'No difficulty lock');
            return '<article class="' + cls + '" data-tier="' + r.tier + '">' +
                '<header><b>Tier ' + r.tier + '</b>' + (mark ? ' <span class="wl-tier-prog-mark">' + mark + '</span>' : '') + '</header>' +
                '<p>' + fmt(r.points) + ' Tier Points · Cumulative ' + fmt(r.cumulative) + '</p>' +
                '<p>' + esc(nextLabel) + '</p>' +
                '<p>Supplies +' + r.suppliesBonus + '% · Tier Points +' + r.tierPointsBonus + '%</p>' +
                '<p class="wl-tier-prog-reward">' + esc(r.reward) + '</p>' +
                '<p>' + esc(lock) + '</p>' +
                '</article>';
        }).join('');
        return '<div class="wl-tier-prog-scroll">' +
            '<table class="wl-tier-prog-table">' +
            '<thead><tr>' +
            '<th>Tier</th><th>Tier Points Required</th><th>Next Tier</th>' +
            '<th>Supplies Bonus</th><th>Tier Points Bonus</th><th>Reward</th><th>Minimum Difficulty</th>' +
            '</tr></thead><tbody>' + body + '</tbody></table></div>' +
            '<div class="wl-tier-prog-cards">' + cards + '</div>';
    }
    function panelHtml(wallet, opts) {
        const open = !!(opts && opts.open);
        const filter = (opts && opts.filter) || 'all';
        const info = walletInfo(wallet);
        return '<div class="wl-tier-prog' + (open ? '' : ' section-collapsed') + '" id="wlTierProgress" data-open="' + (open ? '1' : '0') + '">' +
            '<button type="button" class="wl-tier-prog-toggle" aria-expanded="' + (open ? 'true' : 'false') + '" aria-controls="wlTierProgressBody">' +
            '<span>Tier One Progression Table (50 → 1)</span><span class="wl-tier-prog-chevron" aria-hidden="true">▾</span></button>' +
            '<div class="wl-tier-prog-body" id="wlTierProgressBody"' + (open ? '' : ' hidden') + '>' +
            (open ? bodyHtml(wallet, filter, info) : '') +
            '</div></div>';
    }
    function bodyHtml(wallet, filter, info) {
        const f = filter || 'all';
        return statusHtml(info || walletInfo(wallet)) +
            '<div class="wl-tier-prog-filters" role="group" aria-label="Progression table filter">' +
            '<button type="button" class="wl-tier-prog-filter' + (f === 'all' ? ' is-on' : '') + '" data-filter="all">All 50 Tiers</button>' +
            '<button type="button" class="wl-tier-prog-filter' + (f === 'milestones' ? ' is-on' : '') + '" data-filter="milestones">Gear &amp; Difficulty Milestones</button>' +
            '</div>' +
            tableHtml(wallet, f);
    }
    function ensureStyles() {
        if (typeof document === 'undefined' || document.getElementById('wlTierProgStyles')) return;
        const css = document.createElement('style');
        css.id = 'wlTierProgStyles';
        css.textContent = [
            '.wl-tier-prog{margin:10px 0 0;max-width:100%;border-radius:12px;border:1px solid rgba(168,85,247,.45);background:rgba(88,28,135,.12);overflow:hidden;}',
            '.wl-tier-prog-toggle{width:100%;min-height:44px;display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px 12px;border:0;background:transparent;color:#f5f3ff;font-weight:800;cursor:pointer;text-align:left;}',
            '.wl-tier-prog.section-collapsed .wl-tier-prog-body,.wl-tier-prog-body[hidden]{display:none;}',
            '.wl-tier-prog-body{padding:0 10px 10px;}',
            '.wl-tier-prog-status{margin:0 0 8px;color:#e9d5ff;font-size:.78rem;line-height:1.4;}',
            '.wl-tier-prog-filters{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 8px;}',
            '.wl-tier-prog-filter{min-height:40px;border:1px solid #a855f7;background:#1e293b;color:#f5f3ff;border-radius:999px;padding:6px 12px;font-weight:700;cursor:pointer;}',
            '.wl-tier-prog-filter.is-on{background:#6d28d9;}',
            '.wl-tier-prog-scroll{max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch;}',
            '.wl-tier-prog-table{width:100%;min-width:720px;border-collapse:collapse;font-size:.78rem;color:#e2e8f0;}',
            '.wl-tier-prog-table th,.wl-tier-prog-table td{padding:7px 8px;border-top:1px solid rgba(148,163,184,.25);text-align:left;vertical-align:top;}',
            '.wl-tier-prog-table th{color:#c4b5fd;font-size:.7rem;letter-spacing:.02em;white-space:nowrap;}',
            '.wl-tier-prog-tier{font-weight:800;white-space:nowrap;}',
            '.wl-tier-prog-sub{display:block;color:#94a3b8;font-size:.68rem;font-weight:600;}',
            '.wl-tier-prog-mark{display:inline-block;margin-left:4px;padding:1px 6px;border-radius:999px;font-size:.65rem;font-weight:800;}',
            '.wl-tier-prog-row.is-current{background:rgba(250,204,21,.16);outline:1px solid rgba(250,204,21,.55);}',
            '.wl-tier-prog-row.is-current .wl-tier-prog-mark{background:#facc15;color:#1e1b4b;}',
            '.wl-tier-prog-row.is-cleared{background:rgba(34,197,94,.08);}',
            '.wl-tier-prog-row.is-cleared .wl-tier-prog-mark{background:rgba(34,197,94,.25);color:#bbf7d0;}',
            '.wl-tier-prog-row.is-mile td:nth-child(6){color:#fde68a;font-weight:700;}',
            '.wl-tier-prog-cards{display:none;}',
            '.wl-tier-prog-card{padding:10px;border-top:1px solid rgba(148,163,184,.25);color:#e2e8f0;font-size:.78rem;line-height:1.4;}',
            '.wl-tier-prog-card header{display:flex;align-items:center;gap:6px;margin-bottom:4px;color:#f8fafc;}',
            '.wl-tier-prog-card p{margin:0 0 3px;}',
            '.wl-tier-prog-card.is-current{background:rgba(250,204,21,.16);}',
            '.wl-tier-prog-card.is-cleared{background:rgba(34,197,94,.08);}',
            '.wl-tier-prog-card.is-mile .wl-tier-prog-reward{color:#fde68a;font-weight:700;}',
            '@media (max-width:640px){.wl-tier-prog-scroll{display:none;}.wl-tier-prog-cards{display:block;max-width:100%;}.wl-tier-prog-filter{flex:1 1 auto;}}'
        ].join('');
        document.head.appendChild(css);
    }
    function currentWallet() {
        return (typeof window !== 'undefined' && window.appState && window.appState.wallet) || {};
    }
    function isWildlandsPage() {
        if (typeof window === 'undefined') return false;
        const key = String((window.appState && (appState.gameId || (appState.gameData && appState.gameData.gameId))) || '').toLowerCase();
        if (key) return key === 'wildlands';
        try { return /(?:\?|&)game=wildlands(?:&|$)/i.test(window.location.search || ''); } catch (e) { return false; }
    }
    function paint(panel) {
        if (!panel) return;
        const open = UI.open;
        panel.classList.toggle('section-collapsed', !open);
        panel.dataset.open = open ? '1' : '0';
        const btn = panel.querySelector('.wl-tier-prog-toggle');
        if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        const body = panel.querySelector('.wl-tier-prog-body');
        if (!body) return;
        if (!open) {
            body.hidden = true;
            body.innerHTML = '';
            return;
        }
        body.hidden = false;
        body.innerHTML = bodyHtml(currentWallet(), UI.filter);
    }
    function mount() {
        if (typeof document === 'undefined') return null;
        if (!isWildlandsPage()) {
            const stray = document.getElementById('wlTierProgress');
            if (stray) stray.remove();
            return null;
        }
        const hud = document.getElementById('wlTierHudBox');
        const profile = document.getElementById('wlTierProfileBox');
        const anchor = hud || profile;
        let panel = document.getElementById('wlTierProgress');
        if (!anchor) {
            if (panel) panel.remove();
            return null;
        }
        ensureStyles();
        if (!panel) {
            const wrap = document.createElement('div');
            wrap.innerHTML = panelHtml(currentWallet(), { open: false, filter: UI.filter });
            panel = wrap.firstChild;
            UI.open = false;
        }
        if (panel.previousElementSibling !== anchor) anchor.insertAdjacentElement('afterend', panel);
        paint(panel);
        return panel;
    }
    function onClick(e) {
        const t = e.target;
        if (!t || !t.closest) return;
        const panel = t.closest('#wlTierProgress');
        if (!panel) return;
        if (t.closest('.wl-tier-prog-toggle')) {
            UI.open = !UI.open;
            paint(panel);
            return;
        }
        const filterBtn = t.closest('.wl-tier-prog-filter');
        if (filterBtn) {
            UI.filter = filterBtn.getAttribute('data-filter') === 'milestones' ? 'milestones' : 'all';
            paint(panel);
        }
    }
    function scheduleMount() {
        if (scheduleMount.pending) return;
        scheduleMount.pending = true;
        const run = function () { scheduleMount.pending = false; mount(); };
        // ww-state fires before Universal.js inserts the Tier One box, so wait a tick.
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(function () { setTimeout(run, 0); });
        else setTimeout(run, 0);
    }
    function boot() {
        if (typeof window === 'undefined' || typeof document === 'undefined') return;
        if (boot.done) return;
        boot.done = true;
        document.addEventListener('click', onClick);
        window.addEventListener('ww-state', scheduleMount);
        window.addEventListener('ww-game', function () { UI.open = false; scheduleMount(); });
        if (typeof MutationObserver === 'function') {
            const watch = function () {
                const root = document.getElementById('section-container') || document.body;
                if (!root || boot.obs) return;
                boot.obs = new MutationObserver(function (records) {
                    const ours = records.every(function (rec) {
                        const node = rec.target;
                        return node && node.closest && node.closest('#wlTierProgress');
                    });
                    if (!ours) scheduleMount();
                });
                boot.obs.observe(root, { childList: true, subtree: true });
            };
            watch();
            document.addEventListener('DOMContentLoaded', watch);
        }
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scheduleMount);
        else scheduleMount();
    }
    boot();

    return {
        GEAR, PACKS, LOCKOUTS, ROWS, UI,
        prestigeFor, difficultyFor, lockoutFor, isMilestone, rewardText,
        rowFor, nextMilestone, nextReward, filteredRows, rowState,
        tableHtml, panelHtml, bodyHtml, mount, paint
    };
}));
