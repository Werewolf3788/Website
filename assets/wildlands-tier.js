/* Ghost Recon Wildlands Tier One Mode.
 * Unlocks at level 30. Tiers count down from 50 to 1. Saves stay on the
 * platform wallet: tier_one, tier, tier_points. Older saves without those
 * fields stay at normal level display. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.WWWildlandsTier = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // points = tier points needed to reach this tier from the tier above.
    // Screenshot at Tier 49 shows 31 / 1150, which is the Tier 48 requirement.
    const TIERS = {
        50: { points: 0, supplies: 0, tierPoints: 20 },
        49: { points: 1000, supplies: 5, tierPoints: 25 },
        48: { points: 1150, supplies: 10, tierPoints: 30 },
        47: { points: 1400, supplies: 15, tierPoints: 35 },
        46: { points: 1750, supplies: 20, tierPoints: 40 },
        45: { points: 2200, supplies: 25, tierPoints: 44 },
        44: { points: 2750, supplies: 30, tierPoints: 48 },
        43: { points: 3400, supplies: 35, tierPoints: 52 },
        42: { points: 4150, supplies: 40, tierPoints: 56 },
        41: { points: 5000, supplies: 45, tierPoints: 60 },
        40: { points: 5950, supplies: 50, tierPoints: 64 },
        39: { points: 7000, supplies: 55, tierPoints: 68 },
        38: { points: 8150, supplies: 60, tierPoints: 72 },
        37: { points: 9400, supplies: 65, tierPoints: 76 },
        36: { points: 10750, supplies: 70, tierPoints: 80 },
        35: { points: 12200, supplies: 75, tierPoints: 84 },
        34: { points: 13750, supplies: 80, tierPoints: 88 },
        33: { points: 15400, supplies: 85, tierPoints: 92 },
        32: { points: 17150, supplies: 90, tierPoints: 96 },
        31: { points: 19000, supplies: 95, tierPoints: 100 },
        30: { points: 20950, supplies: 100, tierPoints: 104 },
        29: { points: 23000, supplies: 105, tierPoints: 108 },
        28: { points: 25150, supplies: 110, tierPoints: 112 },
        27: { points: 27400, supplies: 115, tierPoints: 116 },
        26: { points: 29750, supplies: 120, tierPoints: 120 },
        25: { points: 32200, supplies: 125, tierPoints: 124 },
        24: { points: 34750, supplies: 130, tierPoints: 128 },
        23: { points: 37400, supplies: 135, tierPoints: 132 },
        22: { points: 40150, supplies: 140, tierPoints: 136 },
        21: { points: 43000, supplies: 146, tierPoints: 140 },
        20: { points: 45950, supplies: 151, tierPoints: 144 },
        19: { points: 49000, supplies: 155, tierPoints: 148 },
        18: { points: 52150, supplies: 160, tierPoints: 152 },
        17: { points: 55400, supplies: 165, tierPoints: 156 },
        16: { points: 58750, supplies: 170, tierPoints: 160 },
        15: { points: 62200, supplies: 175, tierPoints: 164 },
        14: { points: 65750, supplies: 180, tierPoints: 168 },
        13: { points: 69400, supplies: 185, tierPoints: 172 },
        12: { points: 73150, supplies: 190, tierPoints: 176 },
        11: { points: 77000, supplies: 195, tierPoints: 180 },
        10: { points: 80950, supplies: 200, tierPoints: 184 },
        9: { points: 85000, supplies: 205, tierPoints: 188 },
        8: { points: 89150, supplies: 210, tierPoints: 192 },
        7: { points: 93400, supplies: 215, tierPoints: 196 },
        6: { points: 97750, supplies: 220, tierPoints: 200 },
        5: { points: 102200, supplies: 225, tierPoints: 204 },
        4: { points: 106570, supplies: 230, tierPoints: 208 },
        3: { points: 111400, supplies: 235, tierPoints: 212 },
        2: { points: 116150, supplies: 240, tierPoints: 216 },
        1: { points: 121000, supplies: 245, tierPoints: 220 }
    };

    function num(n) { n = Number(n); return isNaN(n) ? 0 : n; }
    function clampTier(n) {
        n = Math.round(num(n) || 50);
        return Math.max(1, Math.min(50, n));
    }
    function isActive(wallet) {
        const w = wallet || {};
        return w.tier_one === true || w.tier_one === 1 || w.tier_one === '1' || w.tier_one === 'true';
    }
    function canActivate(wallet) {
        return (num(wallet && wallet.level) || 1) >= 30;
    }
    function read(wallet) {
        const w = wallet || {};
        const active = isActive(w);
        const tier = clampTier(w.tier == null || w.tier === '' ? 50 : w.tier);
        const points = Math.max(0, Math.floor(num(w.tier_points)));
        const next = tier > 1 ? tier - 1 : null;
        const need = next ? (TIERS[next] && TIERS[next].points) || 0 : 0;
        const row = TIERS[tier] || TIERS[50];
        return {
            active,
            unlocked: canActivate(w),
            level: num(w.level) || 1,
            tier,
            points,
            next,
            need,
            supplies: row.supplies,
            tierPointsBonus: row.tierPoints,
            label: active ? ('TIER ' + tier) : ('LEVEL ' + (num(w.level) || 1))
        };
    }
    function bonusesFor(tier) {
        const t = clampTier(tier);
        const row = TIERS[t] || TIERS[50];
        return { tier: t, supplies: row.supplies, tierPoints: row.tierPoints };
    }
    function squadSummary(players) {
        const active = (players || []).filter(p => p && p.save && !p.hidden && isActive(p.save.wallet));
        if (!active.length) return { count: 0, average: null, supplies: 0, tierPoints: 0, members: [] };
        const members = active.map(p => {
            const info = read(p.save.wallet);
            return { name: p.name || p.code, tier: info.tier, points: info.points, need: info.need };
        });
        const average = members.reduce((n, m) => n + m.tier, 0) / members.length;
        const rounded = clampTier(Math.round(average));
        const bonus = bonusesFor(rounded);
        return {
            count: members.length,
            average: Math.round(average * 10) / 10,
            displayTier: rounded,
            supplies: bonus.supplies,
            tierPoints: bonus.tierPoints,
            members
        };
    }
    function applyWalletField(wallet, field, value) {
        const w = wallet || {};
        if (field === 'tier_one') {
            const on = value === true || value === 1 || value === '1' || value === 'true' || value === 'on';
            if (on && !canActivate(w)) return w;
            w.tier_one = on;
            if (on && (w.tier == null || w.tier === '')) w.tier = 50;
            if (on) w.tier = clampTier(w.tier);
            return w;
        }
        if (field === 'tier') {
            w.tier = clampTier(value);
            return w;
        }
        if (field === 'tier_points') {
            w.tier_points = Math.max(0, Math.floor(num(value)));
            return w;
        }
        return w;
    }

    return { TIERS, isActive, canActivate, read, bonusesFor, squadSummary, applyWalletField, clampTier };
}));
