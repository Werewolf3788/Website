// Classify tracker cards into Main Game / Free Update / Paid DLC / Store.
// Uses JSON flags and section keys already on the game files; never changes ids.
(function (root) {
    'use strict';

    const TIERS = {
        main: { id: 'main', label: 'Main Game', pill: 'MAIN', color: '#38bdf8' },
        free_update: { id: 'free_update', label: 'Free Update', pill: 'FREE UPDATE', color: '#2dd4bf' },
        paid_dlc: { id: 'paid_dlc', label: 'Paid DLC', pill: 'PAID DLC', color: '#c084fc' },
        store: { id: 'store', label: 'In-Game Store', pill: 'STORE', color: '#f59e0b' }
    };

    function toArr(v) {
        return v ? (Array.isArray(v) ? v : Object.values(v)) : [];
    }

    function textOf() {
        return Array.prototype.slice.call(arguments).filter(Boolean).join(' ').toLowerCase();
    }

    function isStoreText(s) {
        const t = String(s || '').toLowerCase();
        return /(^|[^a-z])store([^a-z]|$)/.test(t) || t.indexOf('in-game store') !== -1 || t.indexOf('store pack') !== -1;
    }

    function isStoreGroup(groupKey, group) {
        const key = String(groupKey || '').toLowerCase();
        if (/^store(_|$)/.test(key) || /_store(_|$)/.test(key)) return true;
        if (!group || typeof group !== 'object') return false;
        return isStoreText(group.quest_name) || isStoreText(group.title) || isStoreText(group.region) || isStoreText(group.id);
    }

    function isStoreItem(item) {
        if (!item || typeof item !== 'object') return false;
        if (item.store === true) return true;
        return isStoreText(item.region) || isStoreText(item.category) || /^store\b/i.test(String(item.location || ''));
    }

    function isPaidDlcKey(key) {
        const k = String(key || '').toLowerCase();
        return /(^|_)dlc(_|$)/.test(k) || /narco_road|fallen_ghosts|year_?2/.test(k);
    }

    function isFreeUpdateKey(key) {
        const k = String(key || '').toLowerCase();
        return /last_rites|the_jungle_moved|jungle_moved/.test(k);
    }

    function namedPaidDlcFromText(s) {
        const t = String(s || '').toLowerCase();
        return /narco road|fallen ghosts|year 2 pass|hours of darkness|lost on mars|dead living zombies/.test(t);
    }

    function paidDlcFromText(s) {
        const t = String(s || '').toLowerCase();
        if (!t) return false;
        if (namedPaidDlcFromText(t)) return true;
        if (/\bdlc\b/.test(t) && !isStoreText(t)) return true;
        return false;
    }

    function freeUpdateFromText(s) {
        const t = String(s || '').toLowerCase();
        return /last rites|the jungle moved|free update|free title update/.test(t);
    }

    function flagTier(obj) {
        if (!obj || typeof obj !== 'object') return '';
        if (obj.paid_dlc === true) return 'paid_dlc';
        if (obj.free_update === true) return 'free_update';
        if (obj.dlc === true) return 'paid_dlc';
        return '';
    }

    function itemTier(item, groupKey, group, mission) {
        const flagged = flagTier(item);
        if (flagged) return flagged;
        if (isStoreItem(item) || isStoreGroup(groupKey, group)) return 'store';
        const groupFlag = flagTier(group) || flagTier(mission);
        if (groupFlag) return groupFlag;
        if (isPaidDlcKey(groupKey) || isPaidDlcKey(mission && (mission.id || mission.key))) return 'paid_dlc';
        if (mission && (mission.dlc === true || mission.dlc_pack)) return 'paid_dlc';
        if (isFreeUpdateKey(groupKey)) return 'free_update';
        const blob = textOf(item && item.region, item && item.category, item && item.name, group && group.quest_name, group && group.region, mission && mission.title, mission && mission.dlc_pack);
        if (namedPaidDlcFromText(blob) && !isStoreText(blob)) return 'paid_dlc';
        if (freeUpdateFromText(blob)) return 'free_update';
        return 'main';
    }

    function trophyTier(trophy) {
        const flagged = flagTier(trophy);
        if (flagged) return flagged;
        const blob = textOf(trophy && trophy.name, trophy && trophy.description, trophy && trophy.detail, trophy && trophy.dlc_pack);
        if (trophy && trophy.store === true) return 'store';
        if (/in-game store|store pack|store collections|store highlights/.test(blob)) return 'store';
        if (paidDlcFromText(blob)) return 'paid_dlc';
        if (freeUpdateFromText(blob)) return 'free_update';
        return 'main';
    }

    function guideTier(guide) {
        const flagged = flagTier(guide);
        if (flagged) return flagged;
        if (isStoreGroup(guide && guide.id, guide) || isStoreText(guide && guide.title)) return 'store';
        if (isPaidDlcKey(guide && guide.id) || paidDlcFromText(textOf(guide && guide.id, guide && guide.title))) return 'paid_dlc';
        if (isFreeUpdateKey(guide && guide.id) || freeUpdateFromText(textOf(guide && guide.id, guide && guide.title))) return 'free_update';
        return 'main';
    }

    function missionTier(missionKey, mission) {
        const flagged = flagTier(mission);
        if (flagged) return flagged;
        if (mission && mission.dlc_pack) return 'paid_dlc';
        if (isPaidDlcKey(missionKey) || isPaidDlcKey(mission && mission.id)) return 'paid_dlc';
        if (isFreeUpdateKey(missionKey)) return 'free_update';
        const blob = textOf(mission && mission.title, mission && mission.region, mission && mission.dlc_pack);
        if (paidDlcFromText(blob)) return 'paid_dlc';
        if (freeUpdateFromText(blob)) return 'free_update';
        return 'main';
    }

    function groupItems(group) {
        if (!group) return [];
        if (Array.isArray(group)) return group.filter(Boolean);
        if (Array.isArray(group.items)) return group.items.filter(Boolean);
        if (group.items && typeof group.items === 'object') return Object.values(group.items).filter(Boolean);
        return [];
    }

    function sectionTierFromItems(tiers) {
        const uniq = Array.from(new Set((tiers || []).filter(Boolean)));
        if (uniq.length === 1 && uniq[0] !== 'main') return uniq[0];
        return '';
    }

    function collectibleSectionTier(groupKey, group) {
        const items = groupItems(group);
        if (!items.length) {
            const t = itemTier(null, groupKey, group, null);
            return t === 'main' ? '' : t;
        }
        return sectionTierFromItems(items.map((it) => itemTier(it, groupKey, group, null)));
    }

    function rawCollectible(data, groupKey, id) {
        const group = data && data.collectibles && data.collectibles[groupKey];
        const items = groupItems(group);
        return items.find((it) => it && String(it.id) === String(id)) || null;
    }

    function tiersPresent(data) {
        const found = new Set(['main']);
        if (!data || typeof data !== 'object') return ['main'];

        const cols = data.collectibles;
        if (cols && typeof cols === 'object') {
            Object.entries(cols).forEach(([key, group]) => {
                const items = groupItems(group);
                if (!items.length) found.add(itemTier(null, key, group, null));
                items.forEach((it) => found.add(itemTier(it, key, group, null)));
            });
        }

        if (data.missions && typeof data.missions === 'object' && !Array.isArray(data.missions)) {
            Object.entries(data.missions).forEach(([key, mission]) => {
                if (!mission || typeof mission !== 'object') return;
                found.add(missionTier(key, mission));
                Object.values(mission.collectibles || {}).forEach((list) => {
                    toArr(list).forEach((it) => found.add(itemTier(it, key, null, mission)));
                });
                toArr(mission.trophies).forEach((t) => found.add(trophyTier(t)));
            });
        }

        toArr(data.walkthrough_missions).forEach((m) => found.add(missionTier(m && m.id, m)));
        toArr(data.trophies).concat(toArr(data.general_trophies)).forEach((t) => found.add(trophyTier(t)));
        toArr(data.guides).forEach((g) => found.add(guideTier(g)));

        return ['main', 'free_update', 'paid_dlc', 'store'].filter((t) => found.has(t));
    }

    const api = {
        TIERS,
        itemTier,
        trophyTier,
        guideTier,
        missionTier,
        collectibleSectionTier,
        sectionTierFromItems,
        rawCollectible,
        groupItems,
        tiersPresent,
        isStoreGroup
    };

    root.WWContentTier = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
