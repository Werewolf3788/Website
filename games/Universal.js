// ============================================================================
// * Project: Universal Game Companion & Live Telemetry Field Ledger
// * File: games/Universal.js
// * Build Version: v11.7.0-SQUAD-PSN-MISSION-SCHEMA
// * Deployment Timestamp: 2026-10-30 03:46:00 EDT (America/New_York)
// ============================================================================

// Section 1: Authoritative Firebase Credentials (entertainment-71888)
const firebaseConfig = {
    apiKey: "AIzaSyDeuNBGHcwU4rFyOcsfGxLHjmEdpADacmc",
    authDomain: "entertainment-71888.firebaseapp.com",
    databaseURL: "https://entertainment-71888-default-rtdb.firebaseio.com",
    projectId: "entertainment-71888",
    storageBucket: "entertainment-71888.firebasestorage.app",
    messagingSenderId: "660524340277",
    appId: "1:660524340277:web:ef8f4ed04fa985a4f88d7c",
    measurementId: "G-JDNSLD3GFE"
};

const app = (!firebase.apps || !firebase.apps.length) ? firebase.initializeApp(firebaseConfig) : firebase.app();
const auth = firebase.auth(app);
const rtdb = firebase.database(app);
const firestore = firebase.firestore(app);

// PlayStation data lives in its own project (written by Playstation/psn.js).
let psnRtdb = null, psnReady = Promise.resolve();
try {
    const appP = firebase.apps.find(a => a.name === 'psnstats') || firebase.initializeApp({
        apiKey: "AIzaSyBT3RHrZQCcBdcoPpM9hMjuzSB0KBtu5UI", authDomain: "playstation-stats.firebaseapp.com",
        databaseURL: "https://playstation-stats-default-rtdb.firebaseio.com", projectId: "playstation-stats",
        storageBucket: "playstation-stats.firebasestorage.app", messagingSenderId: "748816703249", appId: "1:748816703249:web:3413fac9800148aa42b6b0"
    }, 'psnstats');
    psnRtdb = firebase.database(appP);
    window.__psnFs = firebase.firestore ? firebase.firestore(appP) : null;
    psnReady = firebase.auth(appP).signInAnonymously().catch(() => {});
} catch (e) { console.warn('[PSN project]', e); }
// Read a player's trophy progress for one game; tries the exact name, then any case.
async function readPsnProgress(tag, commId) {
    if (!tag || !commId) return null;
    const dbs = [psnRtdb, rtdb].filter(Boolean);
    await psnReady;
    const tags = [...new Set([String(tag).trim(), String(tag).trim().toLowerCase()])];
    for (const db of dbs) {
        for (const t of tags) {
            try {
                const v = (await db.ref(`/psn/gamertags/${t}/liveTrophyProgress/${commId}`).once('value')).val();
                if (v) return v;
            } catch (e) { console.warn('[PSN read]', e && e.message); }
        }
    }
    return null;
}

try {
    auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);
} catch (e) {
    console.warn("[Auth Persistence Error]:", e);
}

// Section 2: Game Key Resolution
function resolveActiveGameKey() {
    const urlParams = new URLSearchParams(window.location.search);
    const paramKey = urlParams.get('game') || urlParams.get('id');
    if (paramKey) return paramKey.trim().toLowerCase();

    const rootElem = document.getElementById('app-root') || document.getElementById('section-container');
    if (rootElem && rootElem.getAttribute('data-game')) {
        return rootElem.getAttribute('data-game').trim().toLowerCase();
    }

    return "snresistance";
}

let CURRENT_GAME_KEY = resolveActiveGameKey();
let ACTIVE_COMM_ID = null;
let LAST_APPLIED_POSTER = null;

// Canonical Firestore platform keys: user/{friend_code}/platform/{ps|xbox|steam|pc}/game/{name}.
// Unknown values return '' — never fall back to PlayStation.
function normalizePlatformKey(p) {
    const v = String(p || '').toLowerCase().trim();
    if (!v) return '';
    if (v.startsWith('play') || v === 'psn' || v === 'ps5' || v === 'ps4') return 'ps';
    return ['ps', 'xbox', 'steam', 'pc'].includes(v) ? v : '';
}

// Helper functions for schema detection and data walking
function toArr(v) {
    return v ? (Array.isArray(v) ? v : Object.values(v)) : [];
}

function isLeafList(node) {
    if (Array.isArray(node)) return true;
    if (!node || typeof node !== 'object') return false;
    const keys = Object.keys(node);
    return keys.length > 0 && keys.every(k => /^\d+$/.test(k));
}

function isMissionSchema(data) {
    if (!data || !data.missions || typeof data.missions !== 'object' || Array.isArray(data.missions)) return false;
    return Object.values(data.missions).some(m =>
        m && typeof m === 'object' && m.number !== undefined && (m.collectibles || m.medals || m.trophies)
    );
}

function walkLeaves(node, visit) {
    if (!node || typeof node !== 'object') return;
    if (isLeafList(node)) {
        toArr(node).forEach(it => { if (it && typeof it === 'object') visit(it); });
        return;
    }
    Object.values(node).forEach(child => walkLeaves(child, visit));
}

function collectAllTrophies(data) {
    if (!data) return [];
    const list = [...toArr(data.trophies), ...toArr(data.general_trophies)];
    if (data.missions && typeof data.missions === 'object') {
        Object.values(data.missions).forEach(m => { if (m) list.push(...toArr(m.trophies)); });
    }
    return list;
}

function ribbonKeys(data) {
    return Object.keys(data || {}).filter(k => /_ribbons$/.test(k));
}

// A mission can have one or more sibling keys shaped like the original
// "gnomes" collectible-checklist group: { medal_id, items: [...] }. Each item
// is a plain checklist entry (rendered as a type:'mission' card) that, once
// every item in the group is ticked, auto-earns the linked medal. Returns
// [key, group] pairs for every such key on the mission object.
function missionItemGroups(m) {
    if (!m || typeof m !== 'object') return [];
    return Object.entries(m).filter(([k, v]) => v && typeof v === 'object' && !Array.isArray(v) && v.medal_id && Array.isArray(v.items));
}
const GROUP_EMOJI = { gnomes: '🧙', cardboard_pigeons: '🕊️' };

// All ribbons as a tree: supports "campaign_ribbons": [...] keys and a
// nested "ribbons": { campaign: [...], multiplayer: { combat: [...] } } object.
// Lists named *_unverified are skipped.
function ribbonTreeOf(data) {
    const tree = {};
    ribbonKeys(data).forEach(k => { tree[k.replace(/_ribbons$/, '')] = data[k]; });
    if (data && data.ribbons && typeof data.ribbons === 'object' && !Array.isArray(data.ribbons)) {
        Object.entries(data.ribbons).forEach(([k, v]) => { if (!/_unverified$/.test(k)) tree[k] = v; });
    }
    return tree;
}

// Section 3: Authoritative Global State Engine
window.appState = {
    activeUser: 'Guest',
    activeEmail: null,
    platform: 'ps',
    currentUser: null,
    gameData: null,
    psnSkeleton: null,
    myFriendCode: null,
    psnGamertag: null,
    authInitialized: false,

    gameTitle: "Game Companion",
    gameId: CURRENT_GAME_KEY,
    trophies_earned: 0,
    trophies_total: 0,
    trophies_percent: 0,
    collectibles: {},
    stashes: {},
    roster: {},
    missions: {},
    trophies: {},
    medals: {},
    ribbons: {},
    wallet: { credits: 0, level: 1, xp: 0, xpNext: null, gameDay: 1, gameTime: '06:00' },
    harvestLog: [],
    wishlist: [],
    watchlist: [],
    inventory: [],
    loadouts: [],
    activeLoadout: null,
    carrySlots: 6,
    weaponSetups: [],
    carry: { primary: null, secondary: null, pack: [] },
    gunsmith: { favorites: [], equipped: {} },
    campaignRank: null,
    campaignRankSource: null,
    activeMission: null,
    ranks: {},
    // Per-mission "tagged, not killed" tally — a manual counter toward the
    // Marked Mastermind ribbon (20+ tagged enemies alive at mission end).
    // Keyed by mission key; resettable per attempt, separate from the
    // ribbon's own lifetime earned-count.
    taggedTally: {},

    // Firestore game saves live ONLY under the friend code: user/{FRIENDCODE}/platform/{platform}/game/{GameName}.
    // There is no email fallback. Until the friend code has loaded (from RTDB users/{emailKey}/friend_code)
    // this returns null, and saving/loading waits instead of touching any other path.
    getUserKey: function() {
        return (this.currentUser && this.myFriendCode) ? this.myFriendCode : null;
    },

    getCanonicalGameName: function() {
        if (this.gameId === 'farcry5') return 'FarCry5';
        if (this.gameId === 'farcry6') return 'FarCry6';
        if (this.gameId === 'sniperelite5' || this.gameId === 'se5') return 'SniperElite5';
        if (this.gameId === 'snresistance') return 'SniperEliteResistance';
        return this.gameData?.gameId || this.gameId;
    },

    platformDocKey: function() {
        return normalizePlatformKey(this.platform);
    },

    // Wipe every in-memory progress field back to the unmarked catalog defaults.
    // Catalog text is rebuilt afterwards by hydrateFromRawJson; this only clears ticks,
    // ranks, wallet, trophy-sync metadata, and the "save has been read" markers.
    resetProgressState: function() {
        this.collectibles = {};
        this.stashes = {};
        this.roster = {};
        this.missions = {};
        this.trophies = {};
        this.medals = {};
        this.ribbons = {};
        this.wallet = { credits: 0, level: 1, xp: 0, xpNext: null, gameDay: 1, gameTime: '06:00' };
        this.harvestLog = [];
        this.wishlist = [];
        this.watchlist = [];
        this.inventory = [];
        this.loadouts = [];
        this.activeLoadout = null;
        this.carrySlots = 6;
        this.weaponSetups = [];
        this.carry = { primary: null, secondary: null, pack: [] };
        this.gunsmith = { favorites: [], equipped: {} };
        this.campaignRank = null;
        this.campaignRankSource = null;
        this.activeMission = null;
        this.ranks = {};
        this.taggedTally = {};
        this.trophies_earned = 0;
        this.trophies_total = 0;
        this.trophies_percent = 0;
        this.steamAch = null;
        this._foreignDropped = false;
        markAllUndo = null;   // its ticks belong to the platform or game being left
        this._steamAchKey = null;
        this._keptSaved = null;
        this._loadedKey = null;
        this.psnStatus = null;
        this.psnSkeleton = this.psnSkeleton || null;
        if (typeof trophyPhotoCache === 'object' && trophyPhotoCache) {
            Object.keys(trophyPhotoCache).forEach(k => { delete trophyPhotoCache[k]; });
        }
    },

    switchGame: async function(targetGameKey) {
        if (!targetGameKey) return;
        const normalized = targetGameKey.toLowerCase() === 'se5' ? 'sniperelite5' : targetGameKey.toLowerCase();
        if (normalized === this.gameId && this.gameData) return;

        CURRENT_GAME_KEY = normalized;
        this.gameId = CURRENT_GAME_KEY;
        if (window.WWWildlandsCoopSync) WWWildlandsCoopSync.onPlatformOrGameChange().catch(() => {});

        const newUrl = `${window.location.pathname}?game=${CURRENT_GAME_KEY}`;
        window.history.replaceState({ path: newUrl }, '', newUrl);
        window.dispatchEvent(new CustomEvent('ww-game', { detail: CURRENT_GAME_KEY }));   // lets add-ons like cotw-kills.js follow the game switch

        cancelPendingProgressWork(this);
        if (typeof clearFriendSnapshots === 'function') clearFriendSnapshots();
        this.resetProgressState();
        this.friendsProgress = [];

        document.querySelectorAll('.game-pill').forEach(pill => {
            const key = pill.getAttribute('data-game-key');
            if (key === CURRENT_GAME_KEY || (key === 'se5' && CURRENT_GAME_KEY === 'sniperelite5')) {
                pill.classList.add('active');
            } else {
                pill.classList.remove('active');
            }
        });

        await loadAndHydrateGame(CURRENT_GAME_KEY);
        if (this.currentUser) this.syncFriendsProgress();
    },

    switchPlatform: async function(newPlatform, persistPin = true) {
        const normalized = normalizePlatformKey(newPlatform);
        if (!normalized) return;

        // Stop the previous platform's listeners and delayed saves BEFORE this.platform
        // changes, then blank in-memory progress so PlayStation ticks cannot remain on
        // screen (or get written) after a switch to Steam, Xbox, or PC.
        cancelPendingProgressWork(this);
        if (typeof clearFriendSnapshots === 'function') clearFriendSnapshots();
        this._loadedKey = null;
        this.resetProgressState();
        this.friendsProgress = [];
        if (this.gameData) this.hydrateFromRawJson(this.gameData);
        this.applyStateToUI();

        this.platform = normalized;
        if (window.WWWildlandsCoopSync) WWWildlandsCoopSync.onPlatformOrGameChange().catch(() => {});

        const platformSelector = document.getElementById('platformSelector');
        if (platformSelector && platformSelector.value !== this.platform) {
            platformSelector.value = this.platform;
        }

        const nameEl = document.getElementById('resistance-name');
        if (nameEl) {
            const displayName = this.currentUser ? this.activeUser.toUpperCase() : 'GUEST';
            nameEl.innerText = `${displayName} [${this.platform.toUpperCase()}]`;
        }

        if (persistPin && this.currentUser && this.currentUser.email && rtdb) {
            const emailKey = this.currentUser.email.replace(/@/g, '_at_').replace(/\./g, '_');
            try {
                await rtdb.ref(`/users/${emailKey}/primary_platform`).set(this.platform);
                this.updateStatus(`[Platform Pinned] Set primary_platform to ${this.platform.toUpperCase()}`);
            } catch (pinErr) {
                console.warn("[Primary Platform Write Error]:", pinErr);
            }
        }

        await this.loadProgress();
        if (this.currentUser) {
            this.syncFriendsProgress();
            if (window.WWWildlandsCoopSync) WWWildlandsCoopSync.renderPanel();
            if (this.platform === 'ps' && this.psnGamertag) {
                await autoCheckUserPsnTrophies();
            }
        }
    },

    hydrateFromRawJson: function(data) {
        if (!data || typeof data !== 'object') return;
        this._platformLists = false;
        this._loadedKey = null; this._keptSaved = null; // state is blank again until the save is read back in
        this.gameData = data;
        applyGameBackground(data);
        this.gameTitle = data.game || data.title || "Game Companion";
        this.gameId = data.gameId ? data.gameId.toLowerCase() : CURRENT_GAME_KEY;

        ACTIVE_COMM_ID = data.commId || 
                         data.psn_communication_id || 
                         data.platforms?.playstation?.commId || 
                         null;

        const titleHeader = document.getElementById('companionGameTitle');
        if (titleHeader) titleHeader.innerText = this.gameTitle;
        const pageTitle = document.getElementById('pageHeaderTitle');
        if (pageTitle) pageTitle.innerText = `${this.gameTitle} — Field Companion`;

        searchGamePosterArt(ACTIVE_COMM_ID, this.gameTitle);

        // 1. Mission-by-Mission Schema (Sniper Elite Architecture)
        if (isMissionSchema(data)) {
            this.hydrateMissionSchema(data);
        }

        // 2. Legacy / Standard Collectibles & Walkthroughs
        if (data.collectibles && typeof data.collectibles === 'object') {
            for (const cKey in data.collectibles) {
                const group = data.collectibles[cKey];
                // "platforms" on a group or an item (e.g. ["steam","pc"]) means only those platforms have it (Wildlands Store).
                const here = (o) => {
                    if (!o || !Array.isArray(o.platforms)) return true;
                    this._platformLists = true;
                    return o.platforms.includes(this.platform);
                };
                if (!here(group)) continue;
                const rawItems = (group?.items ? (Array.isArray(group.items) ? group.items : Object.values(group.items)) : [])
                    .filter(here);
                if (!this.collectibles[cKey]) this.collectibles[cKey] = { items: {} };
                // Pinned-group-only guidance (wallet label + build/priority guidance), passed
                // through onto the hydrated group so the pinned renderer can read it; harmless
                // no-op for any game whose collectibles JSON doesn't set these fields.
                if (group) {
                    if (group.wallet_label) this.collectibles[cKey].wallet_label = group.wallet_label;
                    if (Array.isArray(group.build_guides)) this.collectibles[cKey].build_guides = group.build_guides;
                    if (Array.isArray(group.priority_order)) this.collectibles[cKey].priority_order = group.priority_order;
                    // Trophies/achievements that mean every item (or every item of some categories) is collected.
                    if (Array.isArray(group.trophy_completes)) this.collectibles[cKey].trophy_completes = group.trophy_completes;
                }

                rawItems.forEach(cItem => {
                    if (!cItem || !cItem.id) return;
                    if (!this.collectibles[cKey].items[cItem.id]) {
                        this.collectibles[cKey].items[cItem.id] = {
                            collected: false,
                            level: 0,
                            name: cItem.name || '',
                            region: cItem.region || group.region || '',
                            location: cItem.location || '',
                            guide: cItem.guide || '',
                            // Geographic coords for proximity search. Prefer JSON lat/long;
                            // otherwise parse a pair out of location/guide text.
                            lat: (window.WWCoordSearch && WWCoordSearch.itemCoords(cItem) || {}).lat ?? null,
                            long: (window.WWCoordSearch && WWCoordSearch.itemCoords(cItem) || {}).long ?? null,
                            image_url: cItem.image_url || '',
                            // Bigger picture shown when the card is opened (e.g. a province map crop).
                            location_image_url: cItem.location_image_url || '',
                            // Optional extra location photos (building exterior + pickup close-up, etc.).
                            location_images: Array.isArray(cItem.location_images) ? cItem.location_images.filter((u) => typeof u === 'string' && u) : null,
                            // Tech-upgrade-style fields (cost in Tech Points, category, upgrade levels,
                            // and a Defiance-style unlock condition); harmless passthrough for any
                            // game that doesn't use them.
                            cost: cItem.cost != null ? cItem.cost : null,
                            category: cItem.category || '',
                            tags: cItem.tags || '',
                            // Short code (e.g. AC-ITA-05) shown on the card and searchable.
                            code: cItem.code || '',
                            // Old checklist ids that still count as this item (e.g. a removed Gunsmith card).
                            legacy_ids: Array.isArray(cItem.legacy_ids) ? cItem.legacy_ids.filter(Boolean) : null,
                            // A location card that is the same thing as a skill's ★ bonus medal: { group, id }.
                            bonus_for: cItem.bonus_for || null,
                            levels: cItem.levels != null ? cItem.levels : null,
                            unlock_requirement: cItem.unlock_requirement || '',
                            level_costs: Array.isArray(cItem.level_costs) ? cItem.level_costs : null,
                            tier_notes: Array.isArray(cItem.tier_notes) ? cItem.tier_notes : null,
                            // Boxes split into tiers (Wildlands Rebel Support: 3 tiers x 3 levels), each
                            // with its own description: [{ levels, text }].
                            tier_groups: Array.isArray(cItem.tier_groups) ? cItem.tier_groups : null,
                            // Per-rank prices in several currencies (Wildlands skills: Skill Points
                            // + Gasoline/Medication/Comms/Food), paid from the resource counters.
                            rank_costs: Array.isArray(cItem.rank_costs) ? cItem.rank_costs : null,
                            unlock_level: cItem.unlock_level != null ? cItem.unlock_level : null,
                            // Bonus medal: a one-off perk independent of the tier/level above
                            // (e.g. a skill's associated bonus medal), toggled by its own star button.
                            bonus: cItem.bonus || null,
                            bonusEarned: false
                        };
                    }
                });
            }
        }

        const rawMissions = data.walkthrough_missions ? (Array.isArray(data.walkthrough_missions) ? data.walkthrough_missions : Object.values(data.walkthrough_missions)) : [];
        rawMissions.forEach(m => {
            if (!m || !m.id) return;
            if (!this.missions[m.id]) {
                this.missions[m.id] = {
                    completed: false,
                    mission_name: m.mission_name || m.title || '',
                    region: m.region || '',
                    guide: m.guide || ''
                };
            }
        });
        if (window.WWWildlandsStoryMissions && typeof isWildlandsTracker === 'function' && isWildlandsTracker()) {
            WWWildlandsStoryMissions.hydrate(this, WWWildlandsStoryMissions.catalogOf(data));
        }

        // 3. Trophies Hydration
        if (data.trophies || data.general_trophies || isMissionSchema(data)) {
            this.hydrateTrophiesFromSkeleton(data);
        }

        this.recalculateMetrics();
    },

    ensureMissionEntry: function(id, info) {
        if (!id) return;
        if (!this.missions[id]) {
            this.missions[id] = {
                completed: false,
                mission_name: info.name || '',
                region: info.region || '',
                guide: info.guide || ''
            };
        } else {
            this.missions[id].mission_name = info.name || this.missions[id].mission_name;
            this.missions[id].region = info.region || this.missions[id].region;
            this.missions[id].guide = info.guide || this.missions[id].guide;
        }
    },

    registerMedal: function(it) {
        if (!it || !it.id) return;
        if (!this.medals[it.id]) {
            this.medals[it.id] = { earned: false, name: it.name || '', description: it.description || '' };
            if (Number(it.goal) > 1 || it.psn_trophy) this.medals[it.id].progress = 0;
        } else {
            this.medals[it.id].name = it.name || this.medals[it.id].name;
            this.medals[it.id].description = it.description || this.medals[it.id].description;
        }
    },

    registerRibbon: function(it) {
        if (!it || !it.id) return;
        if (!this.ribbons[it.id]) {
            this.ribbons[it.id] = { earned: false, count: 0, name: it.name || '', requirement: it.requirement || '' };
        } else {
            this.ribbons[it.id].name = it.name || this.ribbons[it.id].name;
            this.ribbons[it.id].requirement = it.requirement || this.ribbons[it.id].requirement;
        }
    },

    hydrateMissionSchema: function(data) {
        Object.entries(data.missions).forEach(([mKey, m]) => {
            if (!m || typeof m !== 'object') return;
            const mLabel = `Mission ${m.number} — ${m.title || ''}`;
            this.ensureMissionEntry(mKey, { name: m.title || mLabel, region: m.region || '', guide: m.walkthrough || '' });

            Object.entries(m.collectibles || {}).forEach(([cat, list]) => {
                const items = toArr(list).filter(it => it && it.id);
                if (!items.length) return;
                const gKey = `${mKey}__${cat}`;
                if (!this.collectibles[gKey]) {
                    this.collectibles[gKey] = {
                        collected: false,
                        count: 0,
                        total: items.length,
                        quest_name: `${mLabel} — ${cat.replace(/_/g, ' ')}`,
                        region: m.region || 'Game World',
                        items: {}
                    };
                } else {
                    this.collectibles[gKey].total = items.length;
                    if (!this.collectibles[gKey].items) this.collectibles[gKey].items = {};
                }
                items.forEach(it => {
                    if (!this.collectibles[gKey].items[it.id]) {
                        this.collectibles[gKey].items[it.id] = {
                            collected: false,
                            name: it.name || '',
                            region: m.region || '',
                            location: it.location || ''
                        };
                    }
                });
            });

            if (m.kill_challenge && typeof m.kill_challenge === 'object') {
                const kc = m.kill_challenge;
                this.ensureMissionEntry(`kill_${mKey}`, {
                    name: `Kill List: ${kc.target_name || ''}`,
                    region: m.region || '',
                    guide: kc.strategy || ''
                });
            }

            if (m.propaganda_mission && m.propaganda_mission.id) {
                const p = m.propaganda_mission;
                this.ensureMissionEntry(p.id, { name: `Propaganda: ${p.title || ''}`, region: m.region || '', guide: p.briefing || '' });
            }

            walkLeaves(m.medals, it => this.registerMedal(it));
        });

        toArr(data.unassigned_propaganda_missions).forEach(p => {
            if (p && p.id) this.ensureMissionEntry(p.id, { name: `Propaganda: ${p.title || ''}`, region: '', guide: p.briefing || '' });
        });

        walkLeaves(data.medals, it => this.registerMedal(it));
        walkLeaves(ribbonTreeOf(data), r => this.registerRibbon(r));
    },

    hydrateTrophiesFromSkeleton: function(skeleton) {
        if (!skeleton) return;
        this.psnSkeleton = skeleton;

        const rawList = collectAllTrophies(skeleton);
        rawList.forEach((t, idx) => {
            if (!t) return;
            const tId = t.trophyId !== undefined ? t.trophyId : idx;
            const cardKey = `trophy_${this.gameId}_${tId}`;

            if (!this.trophies[cardKey]) {
                this.trophies[cardKey] = {
                    earned: false,
                    name: t.name || t.trophyName || t.title || 'Trophy',
                    rank: (t.rank || t.type || 'Bronze').toUpperCase(),
                    description: t.description || t.detail || '',
                    icon: toSecureUrl(t.icon || t.trophyIconUrl || ''),
                    trophyId: tId,
                    psnSynced: false
                };
            } else {
                this.trophies[cardKey].name = t.name || this.trophies[cardKey].name;
                this.trophies[cardKey].rank = (t.rank || this.trophies[cardKey].rank).toUpperCase();
                this.trophies[cardKey].description = t.description || this.trophies[cardKey].description;
                if (t.icon) this.trophies[cardKey].icon = toSecureUrl(t.icon);
            }
        });

        this.recalculateMetrics();
    },

    recalculateMetrics: function() {
        let totalCollectiblesCount = 0;
        let totalPossibleCollectibles = 0;

        for (const cKey in this.collectibles) {
            const group = this.collectibles[cKey];
            if (group && group.items) {
                let groupCount = 0;
                Object.values(group.items).forEach(item => {
                    totalPossibleCollectibles++;
                    if (item && collectibleIsDone(this, item)) {
                        groupCount++;
                        totalCollectiblesCount++;
                    }
                });
                group.count = groupCount;
                group.collected = (group.total > 0 && groupCount >= group.total);
            }
        }

        const earnedTrophies = Object.values(this.trophies).filter(t => t && t.earned).length;
        const totalTrophies = Object.keys(this.trophies).length || 0;
        this.trophies_earned = earnedTrophies;
        this.trophies_total = totalTrophies;
        this.trophies_percent = totalTrophies > 0 ? Math.round((earnedTrophies / totalTrophies) * 100) : 0;

        this.ranks.collectibles = totalCollectiblesCount;
        this.updateRankDisplay('collectibles', `${totalCollectiblesCount}/${totalPossibleCollectibles}`);
        this.updateRankDisplay('trophies', `${earnedTrophies}/${totalTrophies}`);
    },

    updateRankDisplay: function(rankKey, val) {
        const el = document.getElementById(`rank-val-${rankKey}`);
        if (el) el.innerText = val || 0;
    },

    buildPayload: function() {
        this.recalculateMetrics();
        return {
            gameId: this.getCanonicalGameName(),
            platform: this.platform,
            trophies_earned: this.trophies_earned,
            trophies_total: this.trophies_total,
            trophies_percent: this.trophies_percent,
            updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
            ranks: this.ranks,
            collectibles: slimCollectibles(this.collectibles, this._keptSaved),
            stashes: this.stashes,
            roster: this.roster,
            missions: this.missions,
            medals: this.medals,
            ribbons: this.ribbons,
            wallet: this.wallet,
            harvestLog: this.harvestLog,
            wishlist: this.wishlist,
            watchlist: this.watchlist,
            inventory: this.inventory,
            loadouts: this.loadouts,
            activeLoadout: this.activeLoadout,
            carrySlots: this.carrySlots,
            weaponSetups: this.weaponSetups,
            carry: this.carry,
            gunsmith: (window.WWWildlandsGunsmith && WWWildlandsGunsmith.slimSave) ? WWWildlandsGunsmith.slimSave(this.gunsmith) : (this.gunsmith || { favorites: [], equipped: {} }),
            campaignRank: this.campaignRank,
            campaignRankSource: this.campaignRankSource,
            activeMission: this.activeMission || null,
            taggedTally: this.taggedTally || {},
            trophies: this.trophies
        };
    },

    applyPayload: function(payload) {
        if (!payload || typeof payload !== 'object') return;
        if (payload.wallet && typeof payload.wallet === 'object') this.wallet = Object.assign({ credits: 0, level: 1, xp: 0, xpNext: null, gameDay: 1, gameTime: '06:00' }, payload.wallet);
        if (Array.isArray(payload.harvestLog)) this.harvestLog = payload.harvestLog;
        if (Array.isArray(payload.wishlist)) this.wishlist = payload.wishlist;
        if (Array.isArray(payload.watchlist)) this.watchlist = payload.watchlist;
        if (Array.isArray(payload.inventory)) this.inventory = payload.inventory;
        if (Array.isArray(payload.loadouts)) this.loadouts = payload.loadouts;
        if (payload.activeLoadout !== undefined) this.activeLoadout = payload.activeLoadout;
        if (payload.carrySlots) this.carrySlots = payload.carrySlots;
        if (Array.isArray(payload.weaponSetups)) this.weaponSetups = payload.weaponSetups;
        if (payload.carry && typeof payload.carry === 'object') this.carry = Object.assign({ primary: null, secondary: null, pack: [] }, payload.carry);
        if (payload.gunsmith && typeof payload.gunsmith === 'object') {
            this.gunsmith = (window.WWWildlandsGunsmith && WWWildlandsGunsmith.slimSave) ? WWWildlandsGunsmith.slimSave(payload.gunsmith) : payload.gunsmith;
        }
        migrateLoadouts(this);
        if (payload.activeMission !== undefined) this.activeMission = payload.activeMission;
        if (payload.taggedTally && typeof payload.taggedTally === 'object') this.taggedTally = payload.taggedTally;
        // PlayStation numbers that an older version saved on another platform are not this platform's progress.
        const foreignPsn = (src) => src === 'psn' && this.platform !== 'ps';
        if (foreignPsn(payload.campaignRankSource)) this._foreignDropped = true;
        else if (payload.campaignRank !== undefined && payload.campaignRank !== null && !(this.campaignRankSource === 'psn' && payload.campaignRankSource !== 'psn')) {
            this.campaignRank = payload.campaignRank; this.campaignRankSource = payload.campaignRankSource || 'manual';
        }
        this.trophies_earned = payload.trophies_earned || 0;
        this.trophies_total = payload.trophies_total || this.trophies_total;
        this.trophies_percent = payload.trophies_percent || 0;

        if (payload.collectibles) {
            // Ticks for items the current game data doesn't list are kept as-is, so a save never drops progress.
            this._keptSaved = {};
            for (const cKey in payload.collectibles) {
                Object.entries((payload.collectibles[cKey] && payload.collectibles[cKey].items) || {}).forEach(([id, it]) => {
                    if (this.collectibles[cKey]?.items?.[id] || !it) return;
                    (this._keptSaved[cKey] = this._keptSaved[cKey] || {})[id] = { collected: !!it.collected, level: Number(it.level) || 0, bonusEarned: !!it.bonusEarned };
                });
            }
            for (const cKey in payload.collectibles) {
                if (this.collectibles[cKey]?.items && payload.collectibles[cKey]?.items) {
                    for (const itemId in payload.collectibles[cKey].items) {
                        if (this.collectibles[cKey].items[itemId]) {
                            this.collectibles[cKey].items[itemId].collected = !!payload.collectibles[cKey].items[itemId].collected;
                            // Multi-level items (e.g. Tech Upgrades with Level 1/2/3) store how many
                            // levels are bought so far; restore it alongside the collected flag.
                            const lvl = Number(payload.collectibles[cKey].items[itemId].level);
                            if (Number.isFinite(lvl)) { const cap = Number(this.collectibles[cKey].items[itemId].levels) || 0; this.collectibles[cKey].items[itemId].level = Math.max(0, cap > 0 ? Math.min(lvl, cap) : lvl); }
                            // Bonus medal star, restored independently of the tier/level above.
                            if (payload.collectibles[cKey].items[itemId].bonusEarned !== undefined) {
                                this.collectibles[cKey].items[itemId].bonusEarned = !!payload.collectibles[cKey].items[itemId].bonusEarned;
                            }
                        }
                    }
                }
            }
        }

        if (payload.missions) {
            for (const mId in payload.missions) {
                if (!this.missions[mId]) this.missions[mId] = { completed: false };
                this.missions[mId].completed = !!payload.missions[mId].completed;
            }
        }

        if (payload.trophies) {
            for (const tKey in payload.trophies) {
                if (!this.trophies[tKey]) continue;
                const saved = payload.trophies[tKey] || {};
                this.trophies[tKey].earned = !!saved.earned;
                // which platform's sync ticked it, so dropOtherPlatformTrophies can take it back off
                this.trophies[tKey].psnSynced = !!saved.psnSynced;
                this.trophies[tKey].steamSynced = !!saved.steamSynced;
            }
        }

        if (payload.medals) {
            for (const medId in payload.medals) {
                if (this.medals[medId]) {
                    if (foreignPsn(payload.medals[medId].progressSource)) {
                        Object.assign(this.medals[medId], { earned: false, progress: 0, progressSource: '' });
                        this._foreignDropped = true;
                        continue;
                    }
                    this.medals[medId].earned = !!payload.medals[medId].earned;
                    if (payload.medals[medId].progress !== undefined) this.medals[medId].progress = Number(payload.medals[medId].progress) || 0;
                    if (payload.medals[medId].progressSource) this.medals[medId].progressSource = payload.medals[medId].progressSource;
                }
            }
        }

        if (payload.ribbons) {
            for (const rbId in payload.ribbons) {
                if (this.ribbons[rbId]) {
                    const saved = payload.ribbons[rbId] || {};
                    const n = Number.isFinite(+saved.count) ? Math.max(0, Math.floor(+saved.count)) : (saved.earned ? 1 : 0);
                    this.ribbons[rbId].count = n;
                    this.ribbons[rbId].earned = n > 0;
                }
            }
        }

        reconcileLegacyProgress(this);
        this._steamDue = true;   // Steam's own unlocks are checked against this save once they're read
        this.applyStateToUI();
    }
};

// Section 4: Authoritative Storage Gate
// Only the player's own progress goes into the save; names/guides/locations come from the game data.
// Firestore caps a document at 20,000 fields, and writing the static text for every item (895 in COTW)
// went past it, so the whole save was rejected.
function slimCollectibles(cols, kept) {
    const out = {};
    Object.entries(kept || {}).forEach(([k, items]) => { out[k] = { items: Object.assign({}, items) }; });
    Object.entries(cols || {}).forEach(([k, g]) => {
        const items = {};
        Object.entries((g && g.items) || {}).forEach(([id, it]) => {
            // all three always written: the save uses merge, so a value left out would keep its old one
            items[id] = { collected: !!(it && it.collected), level: Number(it && it.level) || 0, bonusEarned: !!(it && it.bonusEarned) };
        });
        out[k] = { items: Object.assign((out[k] && out[k].items) || {}, items) };
    });
    return out;
}
function legacyIdList(it) {
    return Array.isArray(it && it.legacy_ids) ? it.legacy_ids.filter(Boolean) : [];
}
function savedIdTruthy(st, id) {
    if (!st || !id) return false;
    if (st.missions && st.missions[id] && st.missions[id].completed) return true;
    for (const g of Object.values(st.collectibles || {})) {
        const it = g && g.items && g.items[id];
        if (it && (it.collected || (Number(it.level) || 0) > 0 || it.bonusEarned)) return true;
    }
    for (const items of Object.values(st._keptSaved || {})) {
        const it = items && items[id];
        if (it && (it.collected || (Number(it.level) || 0) > 0 || it.bonusEarned)) return true;
    }
    return false;
}
function collectibleIsDone(st, it) {
    return !!(it && (it.collected || legacyIdList(it).some(id => savedIdTruthy(st, id))));
}
function catalogItems(data) {
    const out = [];
    Object.values((data && data.collectibles) || {}).forEach(g => {
        const items = g && g.items;
        (Array.isArray(items) ? items : Object.values(items || {})).forEach(it => { if (it && it.id) out.push(it); });
    });
    return out;
}
function aliasLegacyDone(done, data) {
    catalogItems(data).forEach(it => { if (legacyIdList(it).some(id => done.has(id))) done.add(it.id); });
    return done;
}
function clearLegacyProgress(st, it) {
    legacyIdList(it).forEach(id => {
        if (st.missions && st.missions[id]) st.missions[id].completed = false;
        Object.values(st.collectibles || {}).forEach(g => {
            const row = g && g.items && g.items[id];
            if (row) { row.collected = false; if (row.level) row.level = 0; }
        });
        Object.values(st._keptSaved || {}).forEach(items => {
            if (items && items[id]) { items[id].collected = false; items[id].level = 0; }
        });
    });
}
function setCollectibleDone(st, it, value) {
    if (!it) return;
    it.collected = !!value;
    if (!value) clearLegacyProgress(st, it);
}
function reconcileLegacyProgress(st) {
    Object.values(st.collectibles || {}).forEach(g => Object.values((g && g.items) || {}).forEach(it => {
        if (it && !it.collected && collectibleIsDone(st, it)) it.collected = true;
    }));
}
function countSavedCollectibles(save, catalog) {
    const skip = new Set(), aliases = [];
    catalogItems(catalog).forEach(it => { const lids = legacyIdList(it); if (lids.length) { aliases.push(it); lids.forEach(id => skip.add(id)); } });
    const seen = new Set();
    let n = 0;
    Object.values((save && save.collectibles) || {}).forEach(g => Object.entries((g && g.items) || {}).forEach(([id, it]) => {
        if (skip.has(id) || !(it && it.collected) || seen.has(id)) return;
        seen.add(id); n++;
    }));
    aliases.forEach(it => {
        if (seen.has(it.id)) return;
        if (legacyIdList(it).some(id => {
            for (const g of Object.values((save && save.collectibles) || {})) if (g && g.items && g.items[id] && g.items[id].collected) return true;
            return !!(save && save.missions && save.missions[id] && save.missions[id].completed);
        })) { seen.add(it.id); n++; }
    });
    return n;
}
window.appState.saveKey = function() { return [this.getUserKey(), this.platformDocKey() || this.platform, this.getCanonicalGameName()].join('|'); };
window.appState.saveProgress = function(onlyFields) {
    this._lastLocalSave = Date.now();
    const label = this._saveLabel; this._saveLabel = null;
    let payload = this.buildPayload();
    const userKey = this.getUserKey();
    const gameName = this.getCanonicalGameName();
    const plat = this.platformDocKey();
    if (!plat) {
        console.warn('[Save blocked] platform key is not a known platform');
        return;
    }
    payload.platform = plat;
    // Signed in but the friend code hasn't loaded yet: save nothing (no email key, no guest storage).
    if (this.currentUser && !userKey) {
        console.warn('[Save blocked] friend code not loaded yet');
        this.updateStatus('Waiting for your account to load before saving…');
        return;
    }
    // Never write until this user's save for this game/platform has been read back in.
    // (Writing earlier would overwrite real progress with a blank checklist.)
    if (this.currentUser && userKey && this._loadedKey !== this.saveKey()) {
        console.warn('[Save blocked] progress not loaded yet for', this.saveKey());
        this.flashNotice('Not saved yet: your progress is still loading. Try again in a moment.', '#ef4444', 6000);
        return;
    }
    if (Array.isArray(onlyFields)) { const p = { updatedAt: payload.updatedAt }; onlyFields.forEach(k => { if (payload[k] !== undefined) p[k] = payload[k]; }); payload = p; }

    if (!this.currentUser || !userKey) {
        const guestKey = `guest_progress_${this.gameId}_${plat}`;
        try {
            localStorage.setItem(guestKey, JSON.stringify(payload));
            this.updateStatus(`[Guest Mode] Saved locally [${plat.toUpperCase()}].`);
        } catch (e) {}
        return;
    }

    if (firestore) {
        const docRef = firestore
            .collection("user")
            .doc(userKey)
            .collection("platform")
            .doc(plat)
            .collection("game")
            .doc(gameName);

        // Everything deep-merges as before, except collectibles, which is replaced whole so the old
        // static item text stored there is dropped (Firestore 20k-fields-per-document cap). One atomic batch.
        const { collectibles, ...rest } = payload;
        const batch = firestore.batch();
        batch.set(docRef, rest, { merge: true });
        if (collectibles !== undefined) batch.set(docRef, { collectibles }, { mergeFields: ['collectibles'] });
        return batch.commit().then(() => {
            this.updateStatus(`[Cloud Saved] user/${userKey}/platform/${plat}/game/${gameName}`);
            this.flashNotice('✓ ' + (label ? label + ' · ' : '') + 'Saved', '#22c55e', label ? 3000 : 1500);
            return true;
        }).catch(err => {
            console.error("[Firestore Save Error]:", err);
            this.flashNotice(`⚠ ${label ? label + ': ' : ''}Not saved: ${err.message}. Your last change is NOT stored, refresh and try again.`, '#ef4444', 10000);
            return false;
        });
    }
};

// Live updates: your save (changed by another device, a sync or a friend action) and your PSN
// trophies show up on the open page by themselves - no refresh. A change that arrives while you
// are clicking waits a few seconds so it never undoes what you just ticked.
let liveSaveUnsub = null, livePsnUnsubs = [], lastUserInput = 0, liveApplyTimer = null, livePsnTimer = null;
['pointerdown', 'keydown', 'touchstart'].forEach(ev => addEventListener(ev, () => { lastUserInput = Date.now(); }, { passive: true, capture: true }));
function stopLiveSync() {
    if (liveSaveUnsub) { try { liveSaveUnsub(); } catch (e) {} liveSaveUnsub = null; }
    livePsnUnsubs.forEach(u => { try { u(); } catch (e) {} }); livePsnUnsubs = [];
}
// Drop delayed writes and live listeners from the platform/game that is leaving,
// so a PlayStation timer cannot fire after the tracker has moved to Steam.
function cancelPendingProgressWork(st) {
    st = st || window.appState;
    ['_platformFixSave', '_trophyAutoSave', '_bonusSaveTimer', '_medalSaveTimer',
     '_taggedSaveTimer', '_techLevelSaveTimer', '_ribbonSaveTimer', '_pfSaveTimer', '_gsSaveTimer'].forEach(k => {
        if (st && st[k]) { clearTimeout(st[k]); st[k] = null; }
    });
    clearTimeout(liveApplyTimer); liveApplyTimer = null;
    clearTimeout(livePsnTimer); livePsnTimer = null;
    stopLiveSync();
}
function startLiveSave(st, docRef, wantKey) {
    let first = true;
    liveSaveUnsub = docRef.onSnapshot(snap => {
        if (first) { first = false; return; }                      // the read we just did
        if (snap.metadata.hasPendingWrites || !snap.exists) return; // our own write on its way out
        const apply = () => {
            if (wantKey !== st.saveKey()) return;
            if (Date.now() - lastUserInput < 3000 || Date.now() - (st._lastLocalSave || 0) < 3000) { clearTimeout(liveApplyTimer); liveApplyTimer = setTimeout(apply, 3000); return; }
            const d = snap.data();
            const at = d.updatedAt && typeof d.updatedAt.toMillis === 'function' ? d.updatedAt.toMillis() : 0;
            if (at && st._lastLocalSave && Math.abs(at - st._lastLocalSave) < 15000) return;   // the echo of our own save
            // Live snapshots are full saves for THIS platform path only. Rebuild from
            // the catalog first so a field missing on this platform cannot keep a tick
            // that belonged to the in-memory copy of another platform.
            st.resetProgressState();
            if (st.gameData) st.hydrateFromRawJson(st.gameData);
            st.applyPayload(d);
            st._loadedKey = wantKey;
            st.updateStatus('[Live] Progress updated.');
        };
        apply();
    }, err => console.warn('[Live save]', err && err.message));
}
function startLivePsn(st) {
    if (!st.psnGamertag || !ACTIVE_COMM_ID || st.platform !== 'ps') return;
    const db = psnRtdb || rtdb; if (!db) return;
    const tags = [...new Set([String(st.psnGamertag).trim(), String(st.psnGamertag).trim().toLowerCase()])];
    tags.forEach(t => {
        const ref = db.ref(`/psn/gamertags/${t}/liveTrophyProgress/${ACTIVE_COMM_ID}`);
        let first = true;
        const cb = () => { if (first) { first = false; return; } if (st.platform !== 'ps') return; clearTimeout(livePsnTimer); livePsnTimer = setTimeout(() => autoCheckUserPsnTrophies(), 800); };
        ref.on('value', cb, () => {});
        livePsnUnsubs.push(() => ref.off('value', cb));
    });
}

// Blank this game on the platform on screen only. For a save an older version filled with another platform's ticks.
window.appState.startPlatformOver = async function() {
    const plat = { ps: 'PlayStation', xbox: 'Xbox', steam: 'Steam', pc: 'PC' }[this.platform];
    if (!this.gameData || (this.currentUser && this._loadedKey !== this.saveKey())) { this.flashNotice('Your progress is still loading. Try again in a moment.'); return; }
    if (!confirm(`Clear your ${plat} progress for ${this.gameTitle}?\n\nEvery tick, count and log saved for this game on ${plat} is erased and can't be brought back. Your other platforms are not touched.`)) return;
    const key = this.saveKey();
    cancelPendingProgressWork(this);
    this.resetProgressState();
    this.hydrateFromRawJson(this.gameData);
    this._loadedKey = key;   // the save was read; it is being replaced on purpose
    if (this.currentUser && firestore) {
        const payload = this.buildPayload();
        this._lastLocalSave = Date.now();
        try {
            // mergeFields replaces each field whole (a plain merge would keep old keys) and leaves the Steam/PSN/Xbox sync's own field alone
            await firestore.collection('user').doc(this.getUserKey()).collection('platform').doc(this.platformDocKey())
                .collection('game').doc(this.getCanonicalGameName()).set(payload, { mergeFields: Object.keys(payload) });
        } catch (e) { this.flashNotice(`Not cleared: ${e.message}`, '#ef4444', 10000); await this.loadProgress(); return; }
    } else this.saveProgress();
    await this.loadProgress();   // synced trophies/achievements come straight back
    if (this.psnGamertag) await autoCheckUserPsnTrophies();
    this.flashNotice(`${plat} progress cleared.`, '#22c55e', 3000);
};

window.appState.loadProgress = async function() {
    const userKey = this.getUserKey();
    const gameName = this.getCanonicalGameName();
    const plat = this.platformDocKey();
    cancelPendingProgressWork(this);
    this._loadGen = (this._loadGen || 0) + 1;
    const loadGen = this._loadGen;

    // Always rebuild from the unmarked catalog first. hydrateFromRawJson only fills
    // in missing items, so leftover PlayStation ticks would otherwise stay on screen
    // when the Steam (or Xbox/PC) doc is empty or only partly filled.
    this.resetProgressState();
    if (this.gameData) this.hydrateFromRawJson(this.gameData);
    // The cards on screen are another platform's list: draw this platform's before its save is read in.
    if (this._platformLists && this._renderedPlatform !== this.platform) renderUniversalCompanion(this.gameData);

    if (!plat) {
        this.applyStateToUI();
        return;
    }

    // Signed in but the friend code hasn't loaded yet: don't read guest storage or any other key.
    // Sign-in calls loadProgress again as soon as the friend code is in.
    if (this.currentUser && !userKey) {
        this._loadedKey = null;
        this.updateStatus('Loading your account…');
        this.applyStateToUI();
        return;
    }

    if (!this.currentUser || !userKey) {
        const guestKey = `guest_progress_${this.gameId}_${plat}`;
        try {
            const raw = localStorage.getItem(guestKey);
            if (raw) {
                this.applyPayload(JSON.parse(raw));
                this.updateStatus(`[Guest Mode] Restored local progress.`);
                return;
            }
        } catch (e) {}
        this.applyStateToUI();
        this.updateStatus(`[Guest Mode] No local progress for ${plat.toUpperCase()}.`);
        return;
    }

    if (firestore) {
        const wantKey = this.saveKey();
        this._loadedKey = null; this._keptSaved = null;
        try {
            const docRef = firestore
                .collection("user")
                .doc(userKey)
                .collection("platform")
                .doc(plat)
                .collection("game")
                .doc(gameName);

            const doc = await docRef.get({ source: 'server' }).catch(() => docRef.get());
            if (loadGen !== this._loadGen || wantKey !== this.saveKey()) return; // user/game/platform changed while loading
            if (doc.exists) {
                this.applyPayload(doc.data());
                this.updateStatus(`[Cloud Synced] Loaded progress data.`);
            } else {
                // No save for this platform yet: keep the clean 0-progress catalog.
                // Do not create a Firestore doc just because the platform was opened.
                this.applyStateToUI();
                this.updateStatus(`[Cloud Synced] No save yet for ${plat.toUpperCase()}.`);
            }
            this._loadedKey = wantKey;
            startLiveSave(this, docRef, wantKey);
            psnReady.then(() => { if (loadGen === this._loadGen && wantKey === this.saveKey()) startLivePsn(this); });
        } catch (err) {
            if (loadGen !== this._loadGen) return;
            console.warn("[Firestore Fetch Warning]:", err);
            this.updateStatus(`Couldn't load your saved progress (${err.message}). Changes won't be saved until it loads — refresh to retry.`);
            this.applyStateToUI();
        }
    }
};

// Section 5: Theming, Profile Picture & Custom Colors from RTDB
function applyUserProfileStyling(uData) {
    if (!uData || typeof uData !== 'object') return;

    if (uData.primary_color) {
        document.documentElement.style.setProperty('--user-theme-accent', uData.primary_color);
        document.documentElement.style.setProperty('--accent-glow', `${uData.primary_color}40`);
    }

    if (uData.secondary_color) {
        document.documentElement.style.setProperty('--border-highlight', uData.secondary_color);
    }

    const avatarUrl = uData.avatar_url;
    if (avatarUrl) {
        const headerAvatar = document.getElementById('headerUserAvatar');
        if (headerAvatar) headerAvatar.src = toSecureUrl(avatarUrl);
    }
}

let ownProfileLive = { ref: null, cb: null };
function stopOwnProfileLive() {
    if (ownProfileLive.ref && ownProfileLive.cb) {
        try { ownProfileLive.ref.off('value', ownProfileLive.cb); } catch (e) {}
    }
    ownProfileLive = { ref: null, cb: null };
}
function watchOwnProfileLive(emailKey, user) {
    stopOwnProfileLive();
    if (!rtdb || !emailKey) return;
    ownProfileLive.ref = rtdb.ref(`/users/${emailKey}`);
    ownProfileLive.cb = (snap) => {
        const uData = snap.val() || {};
        applyUserProfileStyling(uData);
        if (uData.username && String(uData.username).trim()) {
            appState.activeUser = String(uData.username).trim();
            const n2 = document.getElementById('userDisplayName');
            if (n2) n2.innerText = appState.activeUser;
        }
        const av = uData.avatar_url || (user && user.photoURL) || '';
        try {
            const prev = localStorage.getItem('ww_user_avatar') || '';
            if (av !== prev) {
                if (av) localStorage.setItem('ww_user_avatar', av); else localStorage.removeItem('ww_user_avatar');
                window.dispatchEvent(new Event('ww-avatar'));
            }
        } catch (e) {}
    };
    ownProfileLive.ref.on('value', ownProfileLive.cb, err => console.warn('[Live profile]', err && err.message));
    if (!watchOwnProfileLive._friends) {
        watchOwnProfileLive._friends = true;
        window.addEventListener('ww-friend-profile', () => {
            if (!Array.isArray(appState.friendsProgress)) return;
            appState.friendsProgress.forEach(f => {
                const live = window.WW && WW.liveProfiles && f.userKey && WW.liveProfiles[f.userKey];
                if (!live) return;
                if (live.avatar) f.avatar = live.avatar;
                if (live.username || live.name) f.name = live.username || live.name;
            });
            if (typeof appState.applyStateToUI === 'function') appState.applyStateToUI();
        });
    }
}

// Section 6: UI State Toggles & Renderers
// ---------------------------------------------------------------------------
// Trophy -> collectibles: a group can list trophies that mean "you have all of
// these" (e.g. Wildlands "The Whole Story" = every Kingslayer document). Once the
// trophy/achievement is earned - PSN sync, Steam sync, or ticked by hand on its
// trophy card (works for Xbox) - every matching box is ticked. Only ever ticks,
// never unticks. Matched by trophy name, so it works on every platform.
// ---------------------------------------------------------------------------
function earnedTrophyNameSet(st) {
    const s = new Set();
    Object.values(st.trophies || {}).forEach(t => { if (t && t.earned && t.name) s.add(xnorm(t.name)); });
    if (st.steamAch) st.steamAch.got.forEach(n => s.add(n));
    return s;
}
// Platforms are kept apart. Older versions copied PSN trophies (and Steam achievements) into
// whichever platform save was open; take those back off, along with the collectibles they ticked.
function dropOtherPlatformTrophies(st) {
    const dropped = new Set();
    Object.values(st.trophies || {}).forEach(t => {
        if (!t) return;
        ['psnSynced', 'steamSynced'].forEach(flag => {
            if (!t[flag] || st.platform === (flag === 'psnSynced' ? 'ps' : 'steam')) return;
            // set to false, not deleted: the save merges, so a deleted flag would stay in Firestore
            t.earned = false; t[flag] = false; dropped.add(xnorm(t.name));
        });
    });
    if (st.platform === 'steam' && st.steamAch && st._steamDue) {
        st._steamDue = false;
        applySteamAchievements(st.trophies, st.steamAch).forEach(n => dropped.add(n));
    }
    if (!dropped.size && !st._foreignDropped) return;
    st._foreignDropped = false;
    untickTrophySets(st, dropped);
    clearTimeout(st._platformFixSave); st._platformFixSave = setTimeout(() => st.saveProgress(['trophies', 'trophies_earned', 'trophies_total', 'trophies_percent', 'collectibles', 'medals', 'campaignRank', 'campaignRankSource']), 800);
}
// Steam is the truth for its own achievements: tick what's unlocked there, untick what isn't.
// A platinum only exists on PlayStation. Returns the names that were unticked.
function applySteamAchievements(trophies, ach) {
    const off = [];
    Object.values(trophies || {}).forEach(t => {
        if (!t || !t.name) return;
        const n = xnorm(t.name);
        if (ach.got.has(n)) { t.earned = true; t.steamSynced = true; }
        else if (t.earned && (ach.all.has(n) || t.rank === 'PLATINUM')) { t.earned = false; t.steamSynced = false; off.push(n); }
    });
    return off;
}
// A trophy that turned out not to be earned here may have ticked its whole set; take that set back off.
// Only a completely ticked set is touched: a partly ticked one was ticked by hand.
function untickTrophySets(st, dropped) {
    const earned = earnedTrophyNameSet(st);
    Object.values(st.collectibles || {}).forEach(g => (Array.isArray(g.trophy_completes) ? g.trophy_completes : []).forEach(rule => {
        if (!rule || !dropped.has(xnorm(rule.trophy)) || earned.has(xnorm(rule.trophy))) return;
        const cats = Array.isArray(rule.categories) ? rule.categories.map(xnorm) : null;
        const set = Object.values(g.items || {}).filter(it => it && (!cats || cats.includes(xnorm(it.category))));
        if (!set.every(it => it.collected)) return;
        set.forEach(it => { it.collected = false; delete it.autoTrophy; });
        if (rule.bonus_stars) Object.values(st.collectibles).forEach(g2 => Object.values(g2.items || {}).forEach(it => { if (it && it.bonus) it.bonusEarned = false; }));
    }));
}
function applyTrophyCompletions(st) {
    dropOtherPlatformTrophies(st);
    loadSteamAchievementNames(st);
    const groups = Object.entries(st.collectibles || {}).filter(([, g]) => Array.isArray(g.trophy_completes));
    if (!groups.length) return;
    const earned = earnedTrophyNameSet(st);
    if (!earned.size) return;
    let changed = false;
    groups.forEach(([, g]) => g.trophy_completes.forEach(rule => {
        if (!rule || !earned.has(xnorm(rule.trophy))) return;
        const cats = Array.isArray(rule.categories) ? rule.categories.map(xnorm) : null;
        Object.values(g.items || {}).forEach(it => {
            if (cats && !cats.includes(xnorm(it.category))) return;
            if (!it.collected) { it.collected = true; it.autoTrophy = true; changed = true; mirrorStarFromMedal(st, it); }
        });
        if (rule.bonus_stars) Object.values(st.collectibles).forEach(g2 => Object.values(g2.items || {}).forEach(it => {
            if (it.bonus && !it.bonusEarned) { it.bonusEarned = true; changed = true; }
        }));
    }));
    if (changed) { clearTimeout(st._trophyAutoSave); st._trophyAutoSave = setTimeout(() => st.saveProgress(['collectibles']), 800); }
}
// Steam: unlocked achievements come from /steam_users/{id}/ach/{appid}/u (written by
// scripts/steam-sync.js); their display names from /steam_games/{appid}/ach. Read once
// per game per page load (two small reads).
function loadSteamAchievementNames(st) {
    // Platforms are kept apart: Steam achievements only count on the Steam save.
    if (st.platform !== 'steam') return;
    const appid = steamAppId(st.gameData);
    if (!appid || !st.steamId || typeof rtdb === 'undefined') return;
    const key = `${st.steamId}_${appid}`;
    if (st._steamAchKey === key) return;
    st._steamAchKey = key;
    resolveSteamId(st.steamId).then(id => id ? readSteamAch(id, appid) : null).then(ach => {
        if (!ach || st._steamAchKey !== key || st.platform !== 'steam') return;   // game/platform changed while loading
        st.steamAch = ach;
        st._steamDue = true;
        const before = JSON.stringify(Object.values(st.trophies).map(t => !!(t && t.earned)));
        st.applyStateToUI();
        if (st._loadedKey === st.saveKey() && before !== JSON.stringify(Object.values(st.trophies).map(t => !!(t && t.earned)))) st.saveProgress(['trophies', 'trophies_earned', 'trophies_total', 'trophies_percent']);
    }).catch(e => { if (st._steamAchKey === key) st._steamAchKey = null; console.warn('[Steam achievements]', e && e.message); });
}
const steamAppId = (g) => g && g.platforms && g.platforms.steam && g.platforms.steam.appId;
// Settings accepts a SteamID64, a custom name or a profile link; the sync files everything under the SteamID64.
async function resolveSteamId(raw) {
    const id = String(raw || '').trim().replace(/\/+$/, '').split('/').pop();
    if (!id || /^7656119\d{10}$/.test(id)) return id;
    try { const v = (await rtdb.ref('/platforms/steam_vanity/' + id.toLowerCase().replace(/[.$#\[\]\/]/g, '_')).once('value')).val(); return typeof v === 'string' ? v : ''; } catch (e) { return ''; }
}
// One player's achievements in one game, as { got, all } sets of names. null = Steam has nothing to say (never synced, or hidden).
async function readSteamAch(steamId, appid) {
    const [u, nm] = await Promise.all([rtdb.ref(`/platforms/steam_users/${steamId}/ach/${appid}`).once('value'), rtdb.ref(`/platforms/steam_games/${appid}/ach`).once('value')]);
    const mine = u.val(), names = nm.val();
    if (!mine || !mine.total || !names) return null;
    return {
        got: new Set(toArr(mine.u).map(x => Array.isArray(x) ? x[0] : x).filter(Boolean).map(a => xnorm((names[a] && names[a].n) || a))),
        all: new Set(Object.entries(names).map(([a, v]) => xnorm((v && v.n) || a)))
    };
}

// Resources with "from_collectibles" in the game JSON (Wildlands Skill Points) follow the ticks in that group: "(+5)" in the name = 5.
// wallet.counted_* is how much of the number came from ticks, so only what changed since is added or taken off.
function countResourcePickups(st, typedField) {
    toArr(st.gameData && st.gameData.resources).forEach(r => {
        const g = r && r.from_collectibles && st.collectibles[r.from_collectibles]; if (!g) return;
        const have = 'res_' + r.id, counted = 'counted_' + r.id, w = st.wallet;
        const ticked = Object.values(g.items).reduce((n, it) => n + (it.collected ? Number((/\(\+(\d+)\)/.exec(it.name) || [])[1]) || 0 : 0), 0);
        const old = Number(w[have]) || 0;
        // A typed number is the whole total, pickups ticked so far included. Same for one saved before this existed.
        const before = typedField === have || (w[counted] == null && old) ? ticked : Number(w[counted]) || 0;
        w[have] = Math.max(0, old + ticked - before);
        w[counted] = before + w[have] - old;
    });
}

window.appState.applyStateToUI = function() {
    countResourcePickups(this);
    window.dispatchEvent(new Event('ww-state'));   // lets add-ons like cotw-kills.js re-read your save and your squad's
    // Editable resource counters ("resources" in the game JSON): show the saved amounts.
    document.querySelectorAll('.res-input[data-res]').forEach(el => {
        if (document.activeElement === el) return;
        const n = parseCompactNumber((this.wallet && this.wallet['res_' + el.dataset.res]) || 0);
        el.value = formatCompactK(n);
        const label = el.getAttribute('aria-label') || el.dataset.res;
        el.title = label + ': ' + n;
        const box = el.closest('.wl-hud-item');
        if (box) box.title = label + ': ' + n;
    });
    // Ghost profile text boxes (My Wildlands profile): refill from the saved wallet once it loads.
    document.querySelectorAll('input[data-pf]').forEach(el => {
        if (document.activeElement === el) return;
        const v = this.wallet && this.wallet['pf_' + el.dataset.pf];
        el.value = v == null ? '' : v;
    });
    const wn = document.getElementById('wlNext'); if (wn && typeof nextUnlocksHtml === 'function') wn.innerHTML = nextUnlocksHtml();
    const lvl2 = document.getElementById('wildlandsLevelInput2'); if (lvl2 && document.activeElement !== lvl2) lvl2.value = (this.wallet && this.wallet.level) || 1;
    const lvlInput = document.getElementById('wildlandsLevelInput');
    if (lvlInput && document.activeElement !== lvlInput) lvlInput.value = (this.wallet && this.wallet.level) || 1;
    if (typeof syncWildlandsTierUi === 'function') syncWildlandsTierUi(this.wallet);
    // Next-rank price on each skill card, coloured by what you can afford.
    document.querySelectorAll('.rank-cost[data-rc-id]').forEach(el => {
        const it = this.collectibles[el.dataset.rcGroup]?.items?.[el.dataset.rcId];
        if (!it || !Array.isArray(it.rank_costs)) return;
        const lvl = it.level || 0;
        const costs = it.rank_costs;
        if (lvl >= costs.length) { el.innerHTML = '<span class="rc-done">✓ All ranks bought</span>'; return; }
        const next = costs[lvl] || {};
        const parts = rankCostParts(next).map(([k, n]) => {
            const have = resHave(k);
            return `<span class="rc-part ${have >= n ? 'rc-ok' : 'rc-short'}" title="You have ${fmtNum(have)}">${RES_LABELS[k].emoji} ${fmtNum(n)} ${RES_LABELS[k].short}</span>`;
        }).join('');
        const req = (lvl === 0 && it.unlock_level) ? ` <span class="rc-req">needs player level ${escapeHtml(String(it.unlock_level))}</span>` : '';
        el.innerHTML = `<div class="rc-head">Next: Rank ${lvl + 1}${next.effect ? ` (${escapeHtml(next.effect)})` : ''}${req} <span class="rc-hint">— click the box above to mark it</span></div>
            <div class="rc-parts">${parts}</div>`;
    });
    // "Still needed to max everything" line in the resource panel.
    const remEl = document.getElementById('resRemaining');
    if (remEl) {
        const need = {};
        Object.values(this.collectibles || {}).forEach(g => Object.values(g.items || {}).forEach(it => {
            if (!Array.isArray(it.rank_costs)) return;
            it.rank_costs.slice(it.level || 0).forEach(c => rankCostParts(c).forEach(([k, n]) => { need[k] = (need[k] || 0) + n; }));
        }));
        const keys = Object.keys(RES_LABELS).filter(k => need[k]);
        remEl.innerHTML = keys.length
            ? '<b>Still needed to max every skill:</b> ' + keys.map(k => `<span class="rc-part ${resHave(k) >= need[k] ? 'rc-ok' : 'rc-short'}">${RES_LABELS[k].emoji} ${fmtNum(need[k])} ${RES_LABELS[k].short}</span>`).join('')
            : '<span class="rc-done">✓ Every skill is maxed</span>';
    }
    this.recalculateMetrics();
    if (typeof renderWalletUI === 'function') renderWalletUI();
    if (typeof renderRankUI === 'function') renderRankUI();
    if (typeof renderMedalProgress === 'function') setTimeout(renderMedalProgress, 0);
    if (typeof renderActiveMission === 'function') renderActiveMission();
    // PS5 trophy progress (22/150, 25%) on every game's trophy cards
    document.querySelectorAll('.trophy-psn[data-trophy]').forEach(el => {
        const t = this.trophies[el.dataset.trophy];
        if (!t || t.earned || !(t.progressTarget || t.progressRate != null)) { el.hidden = true; return; }
        const max = t.progressTarget || 100, v = t.progressTarget ? (t.progressValue || 0) : Math.round(t.progressRate || 0);
        el.innerHTML = `🎮 PSN progress: ${t.progressTarget ? `${fmtNum(v)}/${fmtNum(max)}` : `${v}%`}` + meterHtml(max - v, max, '').replace(/^<span class="wm-num[^>]*>.*?<\/span>/, '');
        el.hidden = false;
    });
    // trophies that complete a mission (any game) tick that mission
    const tl = this.gameData ? trophyLinks(this.gameData) : {};
    const doneBy = {};
    Object.entries(tl).forEach(([tid, L]) => { if (L.completes) { const t = this.trophies[`trophy_${this.gameId}_${tid}`]; doneBy[L.completes] = doneBy[L.completes] || !!(t && t.earned); } });
    Object.entries(doneBy).forEach(([mk, earned]) => {
        if (earned) { this.missions[mk] = this.missions[mk] || {}; if (!this.missions[mk].completed) { this.missions[mk].completed = true; this.missions[mk].auto = true; } }
        else if (this.missions[mk]?.auto) { this.missions[mk].completed = false; delete this.missions[mk].auto; }
    });
    document.querySelectorAll('.trophy-link[data-trophy]').forEach(el => {
        const id = String(el.dataset.trophy).split('_').pop(); const h = trophyLinkHtml(id);
        if (el.innerHTML !== h) el.innerHTML = h; el.hidden = !h;
    });
    Object.values((this.gameData && this.gameData.missions) || {}).forEach(mm => {
        missionItemGroups(mm).forEach(([, g]) => {
            const all = toArr(g.items).length && toArr(g.items).every(it => this.missions[it.id]?.completed);
            if (!this.medals[g.medal_id]) this.medals[g.medal_id] = { earned: false };
            if (all) { this.medals[g.medal_id].earned = true; this.medals[g.medal_id].auto = true; }
            else if (this.medals[g.medal_id].auto) { this.medals[g.medal_id].earned = false; delete this.medals[g.medal_id].auto; }
        });
    });

    updateWorldMap();
    if (reconcileBonusLinks(this)) { clearTimeout(this._bonusSaveTimer); this._bonusSaveTimer = setTimeout(() => this.saveProgress(), 800); }
    applyTrophyCompletions(this);

    document.querySelectorAll('.game-item-card').forEach(card => {
        const id = card.getAttribute('data-id');
        const type = card.getAttribute('data-type') || 'mission';
        const group = card.getAttribute('data-group') || null;
        let isDone = false;

        if (type === 'collectible') {
            if (group && this.collectibles[group]?.items?.[id]) {
                const it = this.collectibles[group].items[id];
                isDone = collectibleIsDone(this, it);
                // Tier boxes: fill box 1..level, leave the rest unfilled.
                const tierWrap = card.querySelector('.tier-box-wrap');
                if (tierWrap) {
                    const lvl = it.level || 0;
                    tierWrap.querySelectorAll('.tier-box').forEach(btn => {
                        const n = Number(btn.getAttribute('data-tier')) || 0;
                        btn.classList.toggle('filled', n <= lvl);
                        btn.classList.toggle('is-current', n === lvl && lvl > 0);
                    });
                }
                // Tier groups: the line under the name shows the tier you're working toward.
                if (Array.isArray(it.tier_groups) && it.tier_groups.length) {
                    const cur = currentTierGroup(it.tier_groups, it.level || 0);
                    const subEl = card.querySelector('.card-sub');
                    if (cur && subEl) subEl.textContent = `Tier ${cur.i + 1}${cur.maxed ? ' (maxed)' : ''}: ${cur.g.text || ''}`;
                }
                // Bonus star: filled/earned state, independent of the tier boxes above.
                const bonusBtn = card.querySelector('.bonus-star-btn');
                if (bonusBtn) bonusBtn.classList.toggle('earned', !!it.bonusEarned);
                // Once a tier is bought, show what the *next* tier adds (and, for
                // wallet-costed items, what it costs) instead of repeating tier 1's
                // description forever. tier_notes works with or without level_costs.
                if (it.levels > 1 && (Array.isArray(it.tier_notes) || Array.isArray(it.level_costs))) {
                    const lvl = it.level || 0;
                    const maxed = lvl >= it.levels;
                    const bodyEl = card.querySelector(':scope > p');
                    if (bodyEl && Array.isArray(it.tier_notes)) {
                        const note = it.tier_notes[lvl];
                        bodyEl.textContent = maxed
                            ? it.tier_notes[it.levels - 1] || it.guide || 'Fully upgraded.'
                            : (note || it.guide || '');
                    }
                    if (Array.isArray(it.level_costs)) {
                        const priceEl = card.querySelector(':scope > .price-meter');
                        if (priceEl) {
                            if (maxed) { priceEl.dataset.price = '0'; priceEl.innerHTML = 'Fully upgraded'; }
                            else {
                                const target = Number(it.level_costs[lvl]) || 0;
                                priceEl.dataset.price = String(target);
                                const have = (this.wallet && this.wallet.credits) || 0;
                                priceEl.innerHTML = 'Credits needed: ' + meterHtml(target - have, target, '');
                            }
                        }
                    }
                }
            }
        } else if (type === 'trophy') {
            isDone = !!(this.trophies[id]?.earned);
        } else if (type === 'medal') {
            isDone = !!(this.medals[id]?.earned);
        } else if (type === 'ribbon') {
            isDone = (this.ribbons[id]?.count || 0) > 0;
            const inp = card.querySelector('.ribbon-count');
            if (inp && document.activeElement !== inp) inp.value = this.ribbons[id]?.count || 0;
        } else {
            isDone = !!(this.missions[id]?.completed);
        }

        const btn = card.querySelector('.check-btn');
        if (isDone) {
            card.classList.add('completed');
            if (btn) { btn.classList.add('is-done'); btn.innerHTML = '✓'; }
        } else {
            card.classList.remove('completed');
            if (btn) { btn.classList.remove('is-done'); btn.innerHTML = ''; }
        }
    });

    document.querySelectorAll('.category-section').forEach(sec => {
        const header = sec.querySelector(':scope > .category-header');
        if (!header) return;
        let badge = header.querySelector(':scope > .sec-progress');
        if (!badge) {
            badge = document.createElement('span');
            badge.className = 'sec-progress';
            const arrow = header.querySelector(':scope > span:last-child');
            if (arrow && arrow !== header.querySelector('h2')) header.insertBefore(badge, arrow);
            else header.appendChild(badge);
        }
        const cards = cardsForSectionProgress(sec);
        const total = cards.length;
        const onlyRibbons = total && cards.every(c => c.getAttribute('data-type') === 'ribbon');
        if (onlyRibbons) {
            const earned = cards.reduce((n, c) => n + (this.ribbons[c.getAttribute('data-id')]?.count || 0), 0);
            badge.innerText = `${earned} earned`;
            badge.classList.remove('is-complete');
            return;
        }
        const done = cards.filter(c => c.classList.contains('completed')).length;
        badge.innerText = total ? `${done}/${total}` : '';
        badge.classList.toggle('is-complete', total > 0 && done === total);
    });
    document.querySelectorAll('.tagged-tally').forEach(wrap => {
        const mKey = wrap.getAttribute('data-mission');
        const n = (this.taggedTally && this.taggedTally[mKey]) || 0;
        const target = Number(wrap.getAttribute('data-target')) || 20;
        const countEl = wrap.querySelector('.tagged-tally-count');
        if (countEl) countEl.textContent = n;
        const noteEl = wrap.querySelector('.tagged-tally-note');
        if (noteEl) noteEl.textContent = n >= target ? `✓ ${target}+ tagged — Marked Mastermind is in reach, finish the mission without killing them!` : `${Math.max(0, target - n)} more to reach ${target}`;
        wrap.classList.toggle('tally-ready', n >= target);
    });
    applyFriendMarks();
    updateGameMetrics();
    if (window.WWWildlandsGunsmith && typeof isWildlandsTracker === 'function' && isWildlandsTracker()) WWWildlandsGunsmith.refresh(this);
    if (window.WWWildlandsStoryMissions && typeof isWildlandsTracker === 'function' && isWildlandsTracker()) WWWildlandsStoryMissions.paintDone(this);
    if (window.WWWildlandsCoopSync) WWWildlandsCoopSync.renderPanel();
    const wlPlayers = document.getElementById('wildlandsPlayersLink');
    if (wlPlayers) {
        const on = typeof isWildlandsTracker === 'function' && isWildlandsTracker();
        wlPlayers.hidden = !on;
        if (on) wlPlayers.href = 'wildlands-players.html?platform=' + encodeURIComponent(this.platformDocKey() || this.platform || 'ps');
    }
};

// Game poster art as the page wallpaper (cards stay 75% opaque on top).
function applyGameBackground(data) {
    let layer = document.getElementById('gameBgLayer');
    if (!layer) {
        layer = document.createElement('div'); layer.id = 'gameBgLayer'; layer.setAttribute('aria-hidden', 'true');
        document.body.prepend(layer);
    }
    const art = data && data.art || {};
    const wide = window.matchMedia('(min-width: 900px)').matches;
    const candidates = [wide ? art.wallpaper : art.poster, wide ? art.poster : art.wallpaper, data && data.image_url].filter(Boolean).map(toSecureUrl);
    const token = String(Date.now()); layer.dataset.token = token;
    const tryNext = (i) => {
        if (i >= candidates.length) { layer.style.backgroundImage = ''; document.body.classList.remove('has-game-bg'); return; }
        const img = new Image();
        img.onload = () => { if (layer.dataset.token !== token) return; layer.style.backgroundImage = `url("${candidates[i]}")`; document.body.classList.add('has-game-bg'); };
        img.onerror = () => tryNext(i + 1);
        img.src = candidates[i];
    };
    tryNext(0);
}

// The three summary boxes under the game pills: built from whatever the
// selected game actually tracks (Far Cry keeps its original boxes).
function updateGameMetrics() {
    const grid = document.querySelector('.metrics-grid');
    if (!grid) return;
    ensureUniversalStyles();
    if (grid.dataset.original === undefined) grid.dataset.original = grid.innerHTML;
    const st = window.appState, data = st.gameData || {};
    const box = (label, value, sub) => `<div class="metric-card"><span class="metric-label">${escapeHtml(label)}</span><span class="metric-value">${value}</span>${sub ? `<span class="metric-sub">${sub}</span>` : ''}</div>`;
    const boxes = [];

    if (!isMissionSchema(data) && Array.isArray(data.species)) {
        const w = st.wallet || {};
        const species = new Set(toArr(st.harvestLog).map(h => h.species));
        const totalSpecies = toArr(data.species).length;
        const trophies = toArr(st.harvestLog).filter(h => h.taxidermy).length;
        boxes.push(box('Total Kills', fmtNum(toArr(st.harvestLog).length), `🏆 ${trophies} in Trophy Room`));
        boxes.push(box('Species Harvested', `${species.size}/${totalSpecies}`, `${toArr(st.watchlist).length} on watchlist`));
        boxes.push(box(`Level ${w.level || 1}`, `${fmtNum(w.credits)} cr`, (w.xpNext || xpNeededFor(w.level)) ? `${fmtNum(w.xp)}/${fmtNum(w.xpNext || xpNeededFor(w.level))} XP` : `${fmtNum(w.xp)} XP`));
    } else {
        const cards = [...document.querySelectorAll('#section-container .game-item-card')].filter(c => {
            const id = String(c.getAttribute('data-id'));
            if (/^(gnome_|poi_)/.test(id)) return false;
            // Arsenal cards use wpn_ ids; Wildlands weapon collectibles use the same prefix and must still count.
            if (/^wpn_/.test(id) && c.getAttribute('data-type') !== 'collectible') return false;
            return true;
        });
        if (!cards.length) { if (grid.innerHTML !== grid.dataset.original) grid.innerHTML = grid.dataset.original; return; }
        const of = (type) => cards.filter(c => c.getAttribute('data-type') === type);
        const doneOf = (list) => list.filter(c => c.classList.contains('completed')).length;
        const missions = of('mission');
        const crk = data.campaign_rank;
        if (crk) boxes.push(`<div class="metric-card" role="button" tabindex="0" style="cursor:pointer" onclick="openRankPanel()" title="Open Campaign Rank & Arsenal"><span class="metric-label">Campaign Rank</span><span class="metric-value">${st.campaignRank || '—'}/${crk.max}</span><span class="metric-sub">${st.campaignRankSource === 'psn' ? 'Synced from PSN' : (st.campaignRank ? 'Tap to update' : 'Tap to set your rank')}</span></div>`);
        if (missions.length) {
            const mkeys = new Set(Object.keys(data.missions || {}));
            const story = missions.filter(c => mkeys.has(c.getAttribute('data-id')));
            const kills = missions.filter(c => /^kill_/.test(c.getAttribute('data-id')));
            const props = missions.filter(c => /^prop_/.test(c.getAttribute('data-id')));
            if (story.length) boxes.push(box('Missions', `${doneOf(story)}/${story.length}`, [kills.length ? `Kill challenges ${doneOf(kills)}/${kills.length}` : '', props.length ? `Propaganda ${doneOf(props)}/${props.length}` : ''].filter(Boolean).join(' · ')));
            else if (isWildlandsTracker()) boxes.push(`<div class="metric-card" role="button" tabindex="0" style="cursor:pointer" onclick="window.WWWildlandsStoryMissions&&WWWildlandsStoryMissions.openSection?WWWildlandsStoryMissions.openSection():(document.getElementById('wlStoryMissions')&&document.getElementById('wlStoryMissions').scrollIntoView({behavior:'smooth',block:'start'}))" title="Open Story Missions"><span class="metric-label">Story Missions</span><span class="metric-value">${doneOf(missions)}/${missions.length}</span><span class="metric-sub">Tap for approach, fail warnings, and loadouts</span></div>`);
            else boxes.push(box('Missions', `${doneOf(missions)}/${missions.length}`));
        }
        const coll = of('collectible');
        if (coll.length) {
            const rawGroups = {};
            coll.forEach(c => { const g = (c.getAttribute('data-group') || 'other').split('__').pop(); (rawGroups[g] = rawGroups[g] || []).push(c); });
            const rawKeys = Object.keys(rawGroups);
            const regionOf = (k) => data.collectibles && data.collectibles[k] && String(data.collectibles[k].region || '').trim();
            const groups = {};
            // COTW has dozens of reserve folders; roll those up so the summary stays compact.
            // Wildlands has ~21 named categories and must keep each one visible.
            if (rawKeys.length > 24 && rawKeys.every(regionOf)) {
                rawKeys.forEach(k => { const region = regionOf(k); (groups[region] = groups[region] || []).push(...rawGroups[k]); });
            } else {
                Object.assign(groups, rawGroups);
            }
            const chips = Object.entries(groups).map(([g, list]) => {
                const done = doneOf(list), total = list.length;
                const cls = done === total && total > 0 ? ' is-done' : (done > 0 ? ' is-partial' : '');
                return `<span class="metric-chip${cls}">${escapeHtml(collectibleGroupLabel(g, data))} <b>${done}/${total}</b></span>`;
            }).join('');
            const wide = Object.keys(groups).length > 6 ? ' metric-card-collectibles' : '';
            boxes.push(`<div class="metric-card${wide}"><span class="metric-label">Collectibles</span><span class="metric-value">${doneOf(coll)}/${coll.length}</span><span class="metric-sub"><span class="metric-chips">${chips}</span></span></div>`);
        }
        const ribbons = of('ribbon');
        if (ribbons.length) {
            const earned = ribbons.reduce((n, c) => n + (st.ribbons[c.getAttribute('data-id')]?.count || 0), 0);
            boxes.push(box('Ribbons Earned', fmtNum(earned), `${doneOf(ribbons)}/${ribbons.length} types`));
        }
        const trophies = of('trophy');
        if (trophies.length && boxes.length < 4) boxes.push(box('Trophies', `${doneOf(trophies)}/${trophies.length}`));
        const medals = of('medal');
        if (medals.length && boxes.length < 4) boxes.push(box('Medals', `${doneOf(medals)}/${medals.length}`));
        if (!boxes.length) { if (grid.innerHTML !== grid.dataset.original) grid.innerHTML = grid.dataset.original; return; }
    }
    const html = boxes.slice(0, 4).join('');
    if (grid.innerHTML !== html) grid.innerHTML = html;
}

// The mission picked here shows on the stream overlay's tracker panel.
window.appState.setActiveMission = function(key) {
    this.activeMission = this.activeMission === key ? null : key;
    this.applyStateToUI(); this.saveProgress();
    this.updateStatus(this.activeMission ? `Stream overlay now shows ${key.replace(/_/g, ' ')}.` : 'Stream overlay mission cleared.');
};
function renderActiveMission() {
    document.querySelectorAll('.active-mission-btn').forEach(b => {
        const on = b.dataset.mission === appState.activeMission;
        b.classList.toggle('on', on); b.textContent = on ? '📺 On stream now (tap to clear)' : '📺 Show on stream overlay';
    });
}

// Medal progress (counts like 234/350); PSN trophy progress fills it automatically.
function medalDef(id) {
    let found = null;
    const walk = (o) => { if (found || !o || typeof o !== 'object') return; if (Array.isArray(o)) { o.forEach(walk); return; } if (o.id === id && /^med_/.test(id)) { found = o; return; } Object.values(o).forEach(walk); };
    const d = appState.gameData || {}; walk(d.medals); walk(d.missions);
    return found;
}
function medalTiers(def) {
    if (!def) return [];
    const t = def.tier_goals ? Object.entries(def.tier_goals).filter(([, v]) => Number(v)).map(([k, v]) => ({ tier: k, goal: Number(v) })) : [];
    if (t.length) return t.sort((a, b) => a.goal - b.goal);
    return Number(def.goal) > 0 ? [{ tier: '', goal: Number(def.goal) }] : [];
}
function updateMedalFromProgress(id) {
    const m = appState.medals[id]; const def = medalDef(id); if (!m || !def) return;
    const tiers = medalTiers(def); if (!tiers.length) return;
    m.earned = (m.progress || 0) >= tiers[0].goal;
}
window.appState.setMedalProgress = function(id, value, source) {
    if (!this.medals[id]) this.medals[id] = { earned: false };
    this.medals[id].progress = Math.max(0, Math.floor(Number(value) || 0));
    this.medals[id].progressSource = source || 'manual';
    updateMedalFromProgress(id);
    this.applyStateToUI();
    clearTimeout(this._medalSaveTimer); this._medalSaveTimer = setTimeout(() => this.saveProgress(), 600);
};
window.appState.stepMedal = function(id, d) { this.setMedalProgress(id, (this.medals[id]?.progress || 0) + d); };
window.appState.stepRibbon = function(id, d) { this.setRibbonCount(id, (this.ribbons[id]?.count || 0) + d); };
// Per-mission "tagged, not killed" tally - a manual counter the player bumps
// as they tag enemies with binoculars, to track progress toward Marked
// Mastermind (20+ tagged-and-alive at mission completion) without this site
// trying to read live game state. Resets per attempt via resetTagged.
window.appState.stepTagged = function(mKey, d) {
    const n = Math.max(0, (this.taggedTally[mKey] || 0) + d);
    this.taggedTally[mKey] = n;
    this.applyStateToUI();
    clearTimeout(this._taggedSaveTimer);
    this._taggedSaveTimer = setTimeout(() => this.saveProgress(), 600);
};
window.appState.resetTagged = function(mKey) {
    this.taggedTally[mKey] = 0;
    this.applyStateToUI();
    this.saveProgress();
};
// Multi-level collectibles (e.g. Watch Dogs: Legion Tech Upgrades, bought in
// Level 1/2/3 tiers): track how many levels are bought, not just owned/not-owned.
// `collected` flips true once every level is bought, so it keeps counting
// correctly everywhere else (section totals, trophy cross-reference links).
// Buying/undoing a tier also spends/refunds against the top wallet balance
// (the "Tech Points you have" box), using the same level_costs the per-card
// "Credits needed" meter reads from — so the top total always reflects what's
// left after the purchase, not just what the bottom meter still wants.
// Multi-currency rank prices (Wildlands: Skill Points + a resource per rank).
// { sp, gasoline, medication, comms, food } -> resource counters in the top panel.
const RES_LABELS = {
    sp: { res: 'skill_points', emoji: '⬆️', short: 'SP' },
    gasoline: { res: 'gasoline', emoji: '⛽', short: 'Gas' },
    medication: { res: 'medication', emoji: '💊', short: 'Meds' },
    comms: { res: 'comms', emoji: '📡', short: 'Comms' },
    food: { res: 'food', emoji: '🥫', short: 'Food' }
};
// In-game Skills HUD order and icon files. Firestore keys stay res_skill_points,
// res_gasoline, res_medication, res_comms, res_food — never rename those.
const WL_HUD_ORDER = ['skill_points', 'gasoline', 'medication', 'comms', 'food'];
const WL_HUD_META = {
    skill_points: { file: 'skill_points.png', label: 'Skill Points' },
    gasoline: { file: 'gasoline.png', label: 'Gasoline' },
    medication: { file: 'medicine.png', label: 'Medicine' },
    comms: { file: 'comms.png', label: 'Comms' },
    food: { file: 'food.png', label: 'Food' }
};
// Site root from Universal.js so /Images/... works on Firebase (/games/all)
// and GitHub Pages (/Website/games/all).
function wmSiteRoot() {
    const tagged = typeof document !== 'undefined' && document.querySelector && document.querySelector('script[src*="Universal.js"]');
    const src = (tagged && tagged.src) || '';
    try { if (src) return new URL('../', src).href; } catch (e) {}
    try { return new URL('../', (typeof location !== 'undefined' && location.href) || 'https://localhost/games/all.html').href; } catch (e) { return '../'; }
}
function wmHudIconUrl(file) {
    const rel = 'Images/wildlands/hud-icons/' + String(file || '').replace(/^\/+/, '');
    try { return new URL(rel, wmSiteRoot()).href; } catch (e) { return '../' + rel; }
}
// Compact HUD numbers: 9550 stays 9550; 10000 -> 10k; 12500 -> 12.5k.
function formatCompactK(n) {
    const v = Math.max(0, Math.floor(Number(n) || 0));
    if (v < 10000) return String(v);
    let s = (v / 1000).toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
    return s + 'k';
}
// Accept 15k / 15K / 12.5k / 10k / 9550 / 15,000 and return a non-negative integer.
function parseCompactNumber(raw) {
    if (typeof raw === 'number') {
        if (!Number.isFinite(raw) || raw < 0) return 0;
        return Math.min(Number.MAX_SAFE_INTEGER, Math.floor(raw));
    }
    let s = String(raw == null ? '' : raw).trim().replace(/,/g, '').replace(/\s+/g, '');
    if (!s) return 0;
    const m = s.match(/^(\d+(?:\.\d+)?)([kK])?$/);
    if (!m) return 0;
    let n = Number(m[1]);
    if (!Number.isFinite(n) || n < 0) return 0;
    if (m[2]) n *= 1000;
    return Math.min(Number.MAX_SAFE_INTEGER, Math.floor(n));
}
function walletResInt(id) {
    return parseCompactNumber(appState.wallet && appState.wallet['res_' + id]);
}
function rankCostParts(c) {
    return Object.keys(RES_LABELS).filter(k => Number(c && c[k]) > 0).map(k => [k, Number(c[k])]);
}
function resHave(k) {
    return walletResInt(RES_LABELS[k].res);
}

window.appState.setTechLevel = function(id, group, value) {
    const it = this.collectibles[group]?.items?.[id]; if (!it) return;
    const max = Number(it.levels) || 1;
    const target = Math.max(0, Math.min(max, Math.floor(Number(value) || 0)));
    const oldLevel = it.level || 0;
    const costs = Array.isArray(it.level_costs) ? it.level_costs : null;
    const rankCosts = Array.isArray(it.rank_costs) ? it.rank_costs : null;

    if (rankCosts) {
        // Wildlands-style skills: clicking a rank box just marks what you have.
        // No SP/resource or player-level checks and nothing is taken from the
        // resource counters (the costs are still shown on each card for reference).
    } else if (costs && target > oldLevel) {
        let total = 0;
        for (let i = oldLevel; i < target; i++) total += Number(costs[i]) || 0;
        if (total > 0) {
            const have = (this.wallet && this.wallet.credits) || 0;
            if (have < total) {
                this.flashNotice(`Not enough credits: need ${fmtNum(total - have)} more.`);
                return;
            }
            this.wallet.credits = have - total;
        }
    } else if (costs && target < oldLevel) {
        let total = 0;
        for (let i = target; i < oldLevel; i++) total += Number(costs[i]) || 0;
        if (total > 0) this.wallet.credits = ((this.wallet && this.wallet.credits) || 0) + total;
    }
    it.level = target;
    it.collected = it.level >= max;
    this.applyStateToUI();
    clearTimeout(this._techLevelSaveTimer); this._techLevelSaveTimer = setTimeout(() => this.saveProgress(), 600);
};
window.appState.stepTechLevel = function(id, group, d) {
    const it = this.collectibles[group]?.items?.[id];
    this.setTechLevel(id, group, (it?.level || 0) + d);
};
// Tier-box click handler: clicking box N jumps straight to rank N. Clicking the
// box that is already the current top rank deselects back down to N-1, so a
// misclick (or dropping back a rank) doesn't require stepping down one at a time.
window.appState.toggleTechLevel = function(id, group, n) {
    const it = this.collectibles[group]?.items?.[id]; if (!it) return;
    const current = it.level || 0;
    this.setTechLevel(id, group, current === n ? n - 1 : n);
};
// Bonus medal: an independent one-off toggle (rendered as a star), separate from
// the tier-box rank above — e.g. a Drone skill's "Range" bonus medal.
window.appState.toggleBonus = function(id, group) {
    const it = this.collectibles[group]?.items?.[id]; if (!it) return;
    it.bonusEarned = !it.bonusEarned;
    mirrorBonusFromStar(this, group, id, it.bonusEarned);
    this.applyStateToUI();
    clearTimeout(this._bonusSaveTimer); this._bonusSaveTimer = setTimeout(() => this.saveProgress(), 600);
    if (it.bonusEarned) publishWildlandsCoopBonusMedal(this, group, id);
};
function renderMedalProgress() {
    document.querySelectorAll('.medal-meter[data-medal]').forEach(el => {
        const id = el.dataset.medal, m = appState.medals[id] || {}, def = medalDef(id);
        const tiers = medalTiers(def); if (!tiers.length) return;
        const p = Math.max(m.progress || 0, m.earned && tiers.length === 1 ? tiers[0].goal : 0);
        const next = tiers.find(t => p < t.goal) || tiers[tiers.length - 1];
        const done = tiers.filter(t => p >= t.goal).map(t => t.tier).filter(Boolean);
        if (def && def.unit === 'm') {
            const goal = tiers[tiers.length - 1].goal;
            el.innerHTML = (p ? `Your longest shot: <strong>${fmtNum(p)} m</strong> · goal ${fmtNum(goal)} m${p >= goal ? ' · ✓ earned' : ` · ${fmtNum(goal - p)} m to go`}` : `Goal ${fmtNum(goal)} m — no shot logged yet`) + meterHtml(Math.max(0, goal - p), goal, '').replace(/^<span class="wm-num[^>]*>.*?<\/span>/, '');
            const inp = el.closest('.game-item-card')?.querySelector('.medal-count');
            if (inp && document.activeElement !== inp) inp.value = p || '';
            return;
        }
        el.innerHTML = `${fmtNum(p)}/${fmtNum(next.goal)}${next.tier ? ` (${next.tier})` : ''}${done.length ? ` · earned ${done.join(', ')}` : ''}${m.progressSource === 'psn' ? ' · from PSN' : ''}` + meterHtml(next.goal - p, next.goal, '').replace(/^<span class="wm-num[^>]*>.*?<\/span>/, '');
        const inp = el.closest('.game-item-card')?.querySelector('.medal-count');
        if (inp && document.activeElement !== inp) inp.value = p;
    });
}
// Link medals to PSN trophies by name (or "psn_trophy" in the JSON) and copy the trophy's counter.
function applyPsnToMedals(entries) {
    const data = appState.gameData || {};
    const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
    const trophyByName = {};
    [...toArr(data.general_trophies), ...toArr(data.trophies)].forEach(t => { trophyByName[norm(t.name)] = t; });
    const medals = [];
    const walk = (o) => { if (!o || typeof o !== 'object') return; if (Array.isArray(o)) { o.forEach(walk); return; } if (typeof o.id === 'string' && /^med_/.test(o.id)) { medals.push(o); return; } Object.values(o).forEach(walk); };
    walk(data.medals); walk(data.missions);
    let changed = false;
    medals.forEach(md => {
        const t = psnTrophyForMedal(md);
        if (!t) return;
        const e = entries[String(t.trophyId)]; if (!e) return;
        const target = Number(e.targetValue || e.trophyProgressTargetValue) || Number((String(t.description).replace(/,/g, '').match(/\d+/) || [])[0]) || 0;
        let v = Number(e.currentValue ?? e.trophyProgress ?? e.progress);
        if (!v && e.progressRate && target) v = Math.round(parseFloat(e.progressRate) / 100 * target);
        if (e.earned === true || e.isEarned === true) {
            const top = Math.max(0, ...medalTiers(md).map(x => x.goal));
            v = Math.max(v || 0, target || 0, top || 1);
        }
        if (!v) return;
        const cur = appState.medals[md.id] || (appState.medals[md.id] = { earned: false });
        if ((cur.progress || 0) < v || cur.progressSource !== 'psn') { cur.progress = Math.max(cur.progressSource === 'manual' ? (cur.progress || 0) : 0, v); cur.progressSource = 'psn'; updateMedalFromProgress(md.id); changed = true; }
    });
    return changed;
}

// Ribbons can be earned many times: store the number shown in game.
window.appState.setRibbonCount = function(itemId, value) {
    const n = Math.max(0, Math.min(999999, Math.floor(Number(value) || 0)));
    if (!this.ribbons[itemId]) this.ribbons[itemId] = { earned: false, count: 0 };
    this.ribbons[itemId].count = n;
    this.ribbons[itemId].earned = n > 0;
    this.applyStateToUI();
    clearTimeout(this._ribbonSaveTimer);
    this._ribbonSaveTimer = setTimeout(() => this.saveProgress(), 600);
};

// Mark (or clear) every collectible in one mission, with a one-step undo.
let markAllUndo = null;
window.appState.markAllCollectibles = function(missionKey, value) {
    const groups = Object.keys(this.collectibles).filter(g => g.startsWith(missionKey + '__'));
    const before = {};
    groups.forEach(g => Object.entries(this.collectibles[g].items || {}).forEach(([id, it]) => { before[g + '|' + id] = collectibleIsDone(this, it); setCollectibleDone(this, it, value); if (value && !before[g + '|' + id]) publishWildlandsCoopMark({ type: 'collectible', group: g, itemId: id, title: it.name }); }));
    if (!groups.length) return;
    markAllUndo = { missionKey, before };
    document.querySelectorAll('.mark-all-bar .mark-undo').forEach(b => { b.hidden = b.closest('.mark-all-bar').dataset.mission !== missionKey; });
    this.applyStateToUI(); this.saveProgress();
    this.updateStatus(`${value ? 'Marked' : 'Cleared'} all collectibles in ${missionKey.replace(/_/g, ' ')}.`);
};
window.appState.undoMarkAll = function() {
    if (!markAllUndo) return;
    Object.entries(markAllUndo.before).forEach(([k, v]) => { const [g, id] = k.split('|'); const it = this.collectibles[g]?.items?.[id]; if (it) setCollectibleDone(this, it, v); });
    markAllUndo = null;
    document.querySelectorAll('.mark-all-bar .mark-undo').forEach(b => { b.hidden = true; });
    this.applyStateToUI(); this.saveProgress();
    this.updateStatus('Undone.');
};
// Bonus medal location cards <-> the ★ on the matching skill card (bonus_for link).
function mirrorStarFromMedal(st, it) {
    const b = it && it.bonus_for; const sk = b && st.collectibles[b.group]?.items?.[b.id];
    if (sk) sk.bonusEarned = !!it.collected;
}
function mirrorBonusFromStar(st, group, id, earned) {
    Object.values(st.collectibles || {}).forEach(g => Object.values(g.items || {}).forEach(it => {
        if (it.bonus_for && it.bonus_for.group === group && it.bonus_for.id === id) it.collected = !!earned;
    }));
}
// On load: whichever side was ticked counts for both (older saves only had the stars).
function reconcileBonusLinks(st) {
    let changed = false;
    Object.values(st.collectibles || {}).forEach(g => Object.values(g.items || {}).forEach(it => {
        const b = it.bonus_for; const sk = b && st.collectibles[b.group]?.items?.[b.id]; if (!sk) return;
        if (it.collected && !sk.bonusEarned) { sk.bonusEarned = true; changed = true; }
        else if (sk.bonusEarned && !it.collected) { it.collected = true; changed = true; }
    }));
    return changed;
}
function wildlandsCoopContext() {
    const st = window.appState || {};
    return {
        uid: st.currentUser && st.currentUser.uid,
        name: st.activeUser || (st.currentUser && st.currentUser.displayName) || 'Squadmate',
        friendCode: st.myFriendCode || '',
        platform: (typeof st.platformDocKey === 'function' && st.platformDocKey()) || st.platform,
        wildlands: typeof isWildlandsTracker === 'function' && isWildlandsTracker(),
        friends: (st.friendsProgress || []).filter(f => !f.hidden).map(f => ({
            friend_code: f.code, name: f.name, code: f.code, hasSave: !!f.hasSave, platform: f.platform || '',
            nowPlays: f.nowPlays || [],
            playingWildlands: (f.nowPlays || []).some(p => p && !p.last && /wildlands|ghost recon/i.test(String(p.title || '')))
        }))
    };
}
function bindWildlandsCoopSync() {
    if (!window.WWWildlandsCoopSync) return;
    WWWildlandsCoopSync.bind({
        firestore,
        getContext: wildlandsCoopContext,
        isDone: (mark) => WWWildlandsCoopSync.isItemDone(appState, mark),
        applyRemote: applyWildlandsCoopRemote,
        toast: (msg, isErr) => appState.flashNotice(msg, isErr ? '#ef4444' : '#38bdf8', 4000)
    });
}
function publishWildlandsCoopMark(mark) {
    if (!window.WWWildlandsCoopSync || typeof isWildlandsTracker !== 'function' || !isWildlandsTracker()) return;
    WWWildlandsCoopSync.publishMark(mark).catch(err => console.warn('[coop publish]', err && err.message));
}
function publishWildlandsCoopFromToggle(st, itemId, type, group) {
    if (!st) return;
    if (type === 'collectible') {
        const it = group && st.collectibles[group] && st.collectibles[group].items && st.collectibles[group].items[itemId];
        if (it && collectibleIsDone(st, it)) publishWildlandsCoopMark({ type: 'collectible', group, itemId, title: it.name });
        return;
    }
    if ((!type || type === 'mission') && st.missions[itemId] && st.missions[itemId].completed) {
        publishWildlandsCoopMark({ type: 'mission', itemId, title: st.missions[itemId].mission_name || st.missions[itemId].name || itemId });
    }
}
function publishWildlandsCoopBonusMedal(st, group, id) {
    Object.entries((st.collectibles && st.collectibles.bonus_medal_locations && st.collectibles.bonus_medal_locations.items) || {}).forEach(([mid, it]) => {
        if (it && it.bonus_for && it.bonus_for.group === group && it.bonus_for.id === id && it.collected) {
            publishWildlandsCoopMark({ type: 'collectible', group: 'bonus_medal_locations', itemId: mid, title: it.name });
        }
    });
}
function applyWildlandsCoopRemote(event) {
    const st = window.appState;
    if (!st || !event) return false;
    if (st.currentUser && st._loadedKey !== st.saveKey()) return false;
    if (typeof st.platformDocKey === 'function' && event.platform && st.platformDocKey() !== String(event.platform)) return false;
    if (event.type === 'mission') {
        if (!st.missions[event.itemId]) st.missions[event.itemId] = { completed: false };
        if (st.missions[event.itemId].completed) return false;
        st.missions[event.itemId].completed = true;
    } else {
        const it = event.group && st.collectibles[event.group] && st.collectibles[event.group].items && st.collectibles[event.group].items[event.itemId];
        if (!it || collectibleIsDone(st, it)) return false;
        setCollectibleDone(st, it, true);
        mirrorStarFromMedal(st, it);
    }
    st.applyStateToUI();
    st.saveProgress();
    return true;
}

window.appState.toggleItem = function(itemId, type, group) {
    if (type === 'collectible') {
        if (group && this.collectibles[group]?.items?.[itemId]) {
            const it = this.collectibles[group].items[itemId];
            setCollectibleDone(this, it, !collectibleIsDone(this, it));
            mirrorStarFromMedal(this, it);
        }
    } else if (type === 'trophy') {
        if (!this.trophies[itemId]) this.trophies[itemId] = { earned: false };
        this.trophies[itemId].earned = !this.trophies[itemId].earned;
        this.trophies[itemId].psnSynced = this.trophies[itemId].steamSynced = false;
    } else if (type === 'medal') {
        if (!this.medals[itemId]) this.medals[itemId] = { earned: false };
        this.medals[itemId].earned = !this.medals[itemId].earned;
    } else if (type === 'ribbon') {
        if (!this.ribbons[itemId]) this.ribbons[itemId] = { earned: false };
        this.ribbons[itemId].earned = !this.ribbons[itemId].earned;
    } else {
        if (!this.missions[itemId]) this.missions[itemId] = { completed: false };
        this.missions[itemId].completed = !this.missions[itemId].completed;
    }

    this.applyStateToUI();
    this.saveProgress();
    publishWildlandsCoopFromToggle(this, itemId, type, group);
};

window.appState.updateStatus = function(msg) {
    const statLine = document.getElementById('stat-line');
    if (statLine) statLine.innerText = `[${new Date().toLocaleTimeString('en-US', { hour12: false })}] ${msg}`;
};
// Pop-up note at the bottom of the screen, so a refused click says why right where you are
// (the status line is at the top of the page, out of sight when you're down in the skill cards).
window.appState.flashNotice = function(msg, color, ms) {
    this.updateStatus(msg);
    let n = document.getElementById('wwFlashNotice');
    if (!n) {
        n = document.createElement('div'); n.id = 'wwFlashNotice';
        n.style.cssText = 'position:fixed;left:50%;bottom:calc(96px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:99999;max-width:min(560px,92vw);background:#1e293b;color:#fff;border:1px solid #f59e0b;border-left:4px solid #f59e0b;border-radius:12px;padding:12px 16px;font-size:0.9rem;font-weight:600;box-shadow:0 12px 30px rgba(0,0,0,.6);';
        document.body.appendChild(n);
    }
    const c = color || '#f59e0b';
    n.style.borderColor = c; n.style.borderLeftColor = c;
    n.textContent = msg; n.style.display = 'block';
    clearTimeout(this._flashTimer); this._flashTimer = setTimeout(() => { n.style.display = 'none'; }, ms || 5000);
};

// Section 7: Squad Co-Op Ledger with Clean Avatar Cards & Friend Data
// Squad progress: load every friend's save for this game (and their PSN
// trophies), then mark on each card which friends have it done.
const normPlatform = (p) => normalizePlatformKey(p);
window.appState.friendsProgress = [];
let friendSyncToken = 0;
// Live Firestore listeners on each friend's save doc for the game on screen, so their
// progress/trophies update on your squad roster without a page refresh. Replaced every
// time syncFriendsProgress runs (friend list change, game switch, sign-in).
let friendSnapshotUnsubs = [];
function clearFriendSnapshots() {
    friendSnapshotUnsubs.forEach((u) => { try { u(); } catch (e) {} });
    friendSnapshotUnsubs = [];
}
window.addEventListener('beforeunload', clearFriendSnapshots);
function usableAvatarUrl(url) {
    const s = toSecureUrl(String(url || '').trim());
    if (!s) return '';
    if (/^(https:\/\/|data:image\/|\/)/i.test(s)) return s;
    return '';
}
function pickFriendAvatar() {
    for (let i = 0; i < arguments.length; i++) {
        const v = arguments[i];
        if (Array.isArray(v)) {
            const hit = pickFriendAvatar.apply(null, v);
            if (hit) return hit;
        } else {
            const hit = usableAvatarUrl(v);
            if (hit) return hit;
        }
    }
    return '';
}
function friendAvatarHtml(f, cls) {
    const src = pickFriendAvatar(f && f.avatar);
    const ini = escapeHtml(friendInitials(f && f.name));
    if (!src) return cls === 'squad-av' ? `<div class="squad-av squad-ini">${ini}</div>` : `<b>${ini}</b>`;
    if (cls === 'squad-av') return `<img src="${escapeHtml(src)}" class="squad-av" alt="" referrerpolicy="no-referrer" onerror="this.outerHTML='<div class=\\'squad-av squad-ini\\'>${ini}</div>'">`;
    return `<img src="${escapeHtml(src)}" alt="" referrerpolicy="no-referrer" onerror="this.outerHTML='<b>${(friendInitials(f.name).replace(/[^\p{L}\p{N}]/gu, '') || '?')}</b>'">`;
}
async function resolveSquadUserKey(code) {
    const tries = [...new Set([String(code || '').trim(), String(code || '').trim().toUpperCase()].filter(Boolean))];
    for (const c of tries) {
        try {
            const raw = (await rtdb.ref(`/accounts/friend_codes/${c}`).once('value')).val();
            const k = await ownerKeyOfCode(raw, c, async (pth) => (await rtdb.ref('/' + pth).once('value')).val());
            if (k) return k;
        } catch (e) {}
    }
    // Same fallback the profile page uses: find the account that owns this friend code.
    for (const c of tries) {
        try {
            const q = (await rtdb.ref('/users').orderByChild('friend_code').equalTo(c).limitToFirst(1).once('value')).val();
            if (q) return Object.keys(q)[0];
        } catch (e) {}
    }
    return null;
}
async function publicProfileAvatar(code) {
    const tries = [...new Set([String(code || '').trim(), String(code || '').trim().toUpperCase()].filter(Boolean))];
    for (const c of tries) {
        try {
            const snap = (await rtdb.ref('/accounts/public_profiles/' + c.replace(/[.$#\[\]\/]/g, '')).once('value')).val();
            if (snap && snap.avatar) return snap.avatar;
        } catch (e) {}
    }
    return '';
}
async function readFriendSave(keys, platform, gameName) {
    if (!firestore) return null;
    // A friend's progress lives under their friend code, and ONLY on the platform asked for.
    // Never fall back to another platform's doc or keep the newest save across platforms.
    const platKey = normalizePlatformKey(platform);
    if (!platKey) return null;
    const reads = [];
    for (const key of keys) {
        reads.push(firestore.collection('user').doc(key).collection('platform').doc(platKey).collection('game').doc(gameName).get()
            .then(doc => doc.exists ? { data: doc.data(), key, platform: platKey } : null)
            .catch(err => { console.warn('[Squad] could not read', key, platKey, err && err.message); return null; }));
    }
    const found = (await Promise.all(reads)).filter(Boolean);
    if (!found[0]) return null;
    const killLogs = {};
    found.forEach(r => { if (r.data && r.data.harvestLog) killLogs[r.key + "/" + r.platform] = r.data.harvestLog; });
    return Object.assign({ killLogs }, found[0]);
}
function friendDoneSet(save, psnEarned) {
    const done = new Set(), ribbons = {}, medalProg = {}, rankProg = {};
    const d = save || {};
    Object.values(d.collectibles || {}).forEach(g => Object.entries((g && g.items) || {}).forEach(([id, it]) => { const lv = Number(it && it.level) || 0; if (lv > 0 && !(it && it.collected)) rankProg[id] = lv; }));
    Object.entries(d.medals || {}).forEach(([id, m]) => { const v = Number(m && m.progress) || 0; if (v) medalProg[id] = v; });
    Object.values(d.collectibles || {}).forEach(g => Object.entries((g && g.items) || {}).forEach(([id, it]) => { if (it && it.collected) done.add(id); }));
    Object.entries(d.missions || {}).forEach(([id, m]) => { if (m && m.completed) done.add(id); });
    aliasLegacyDone(done, appState.gameData);
    Object.entries(d.trophies || {}).forEach(([id, t]) => { if (t && t.earned) done.add(id); });
    Object.entries(d.medals || {}).forEach(([id, m]) => { if (m && m.earned) done.add(id); });
    // Skill bonus medals (the ★ on skill cards): kept as "bonus:<skill id>".
    Object.values(d.collectibles || {}).forEach(g => Object.entries((g && g.items) || {}).forEach(([id, it]) => { if (it && it.bonusEarned) done.add('bonus:' + id); }));
    Object.entries(d.ribbons || {}).forEach(([id, r]) => { const n = Number(r && r.count) || (r && r.earned ? 1 : 0); if (n) { ribbons[id] = n; done.add(id); } });
    (psnEarned || []).forEach(id => done.add(id));
    return { done, ribbons, medalProg, rankProg };
}
window.appState.syncFriendsProgress = async function() {
    const rosterContainer = document.getElementById('friendsRosterContainer');
    const token = ++friendSyncToken;
    clearFriendSnapshots();
    if (!this.currentUser || !this.currentUser.email || !rtdb) {
        this.friendsProgress = []; this.applyStateToUI();
        if (rosterContainer) rosterContainer.innerHTML = '<div style="font-size:0.8rem; color:#94a3b8;">Sign in to see your squad\'s progress.</div>';
        return;
    }
    const emailKey = this.currentUser.email.replace(/@/g, '_at_').replace(/\./g, '_');
    const gameName = this.getCanonicalGameName();
    try {
        const friendsData = (await rtdb.ref(`/users/${emailKey}/friends`).once('value')).val();
        if (!friendsData || !Object.keys(friendsData).length) {
            this.friendsProgress = []; this.applyStateToUI();
            if (rosterContainer) rosterContainer.innerHTML = '<div style="font-size:0.8rem; color:#94a3b8;">No squad members linked. Add friend codes to share progress.</div>';
            return;
        }
        if (rosterContainer) rosterContainer.innerHTML = '<div style="font-size:0.8rem; color:#94a3b8;">Loading squad progress…</div>';
        const results = await Promise.all(Object.entries(friendsData).map(async ([fKey, fObj]) => {
            fObj = fObj || {};
            const code = fObj.friend_code || fKey;
            let userKey = null, profile = {};
            try { userKey = await resolveSquadUserKey(code); } catch (e) {}
            if (userKey) { try { profile = (await rtdb.ref(`/users/${userKey}`).once('value')).val() || {}; } catch (e) {} }
            const name = profile.username || profile.display_name || fObj.username || code;   // their current username wins over the one saved when added
            // Live profile picture first (same users/{key}/avatar_url the profile page uses).
            // The copy saved on the friends list can be empty or stale, which is why a friend
            // can show a real photo on their profile and initials everywhere else.
            let avatar = pickFriendAvatar(profile.avatar_url, profile.photoURL, profile.photo_url, profile.avatar, fObj.avatar_url);
            if (!avatar) avatar = pickFriendAvatar(await publicProfileAvatar(code));
            // Respect the friend's "Game & trophy tracking" setting (default: friends can see it).
            const scope = profile.tracking_scope || 'friends';
            let allowed = scope !== 'private';
            if (scope === 'close') {
                allowed = false;
                const myCode = this.myFriendCode;
                if (userKey && myCode) { try { allowed = (await rtdb.ref(`/users/${userKey}/friends/${myCode}/close_friend`).once('value')).val() === true; } catch (e) {} }
            }
            if (!allowed) return { code, userKey, name, avatar, hidden: scope, done: new Set(), ribbons: {}, hasSave: false, psnCount: 0 };
            const viewPlat = this.platformDocKey();
            const plats = viewPlat ? [viewPlat] : [];
            // Squad badges follow the platform currently on screen. A Steam save must never
            // light up PlayStation cards, and PlayStation trophies must never fill a Steam view.
            const save = viewPlat ? await readFriendSave([code], viewPlat, gameName) : null;   // friend saves live under the friend code only
            const psnTag = profile.psn_username || fObj.psn_username || '';
            const psnEarned = [], trophyProg = {};
            let psnRank = null;
            // Live PSN trophies follow the PlayStation view (#234), never a Steam/Xbox/PC view.
            // Tracker ticks still come only from this platform's save, so a Steam-only friend
            // does not appear on PlayStation cards.
            const friendPlat = viewPlat;
            if (psnTag && ACTIVE_COMM_ID && (viewPlat === 'ps' || (!viewPlat && friendPlat === 'ps'))) {
                try {
                    const live = await readPsnProgress(psnTag, ACTIVE_COMM_ID);
                    const entries = Array.isArray(live) ? [...live.entries()] : Object.entries(live || {});
                    const crf = this.gameData && this.gameData.campaign_rank;
                    entries.forEach(([tId, t]) => {
                        if (!t) return;
                        const id = t.trophyId !== undefined ? t.trophyId : tId;
                        if (t.earned === true || t.isEarned === true) psnEarned.push(`trophy_${this.gameId}_${id}`);
                        else { const cur = Number(t.currentValue ?? t.trophyProgress ?? 0) || 0, tgt = Number(t.targetValue ?? 0) || 0; if (cur > 0) trophyProg[`trophy_${this.gameId}_${id}`] = tgt ? `${fmtNum(cur)}/${fmtNum(tgt)}` : `${Math.round(Number(t.progressRate) || 0)}%`; }
                        if (crf && String(id) === String(crf.trophyId)) psnRank = (t.earned === true || t.isEarned === true) ? crf.max : Number(t.currentValue ?? t.trophyProgress ?? 0) || null;
                    });
                } catch (e) {}
            }
            // Live "playing now" on every platform (mobile games, PlayStation, Xbox, Steam): the shared reader in assets/now-playing.js
            const nowWho = { code, psn: psnTag, xbox: profile.xbox_gamertag || fObj.xbox_gamertag, steam: profile.steam_id, nowPlaying: profile.now_playing };
            const nowPlays = window.WWNowPlaying ? await window.WWNowPlaying.read(rtdb, nowWho).catch(() => []) : [];
            if (!avatar) avatar = pickFriendAvatar(nowPlays && nowPlays.avatars);
            var sid = String(profile.steam_id || '').trim();
            try {
                if (sid && !/^7656119\d{10}$/.test(sid)) {
                    const vanity = sid.toLowerCase().replace(/[.$#\[\]\/]/g, '_');
                    let vn = (await rtdb.ref(`/platforms/steam_vanity/${vanity}`).once('value')).val();
                    if (typeof vn !== 'string' && /\s/.test(sid)) vn = (await rtdb.ref(`/platforms/steam_vanity/${sid.replace(/\s+/g, '').toLowerCase()}`).once('value')).val();
                    sid = typeof vn === 'string' ? vn : '';
                }
            } catch (e) {}
            // Steam friends: their unlocked achievements count as the matching trophy cards (matched by name).
            // Use the platform currently on screen, not the friend's Game Companion save platform: a friend who
            // plays this game on Steam still has Steam progress even if their last tracker save was PlayStation.
            const appid = this.gameData && this.gameData.platforms && this.gameData.platforms.steam && this.gameData.platforms.steam.appId;
            const steamView = viewPlat === 'steam' || viewPlat === 'pc';
            if (appid && steamView && typeof sid === 'string' && /^7656119\d{10}$/.test(sid)) {
                try {
                    const [u, nm] = await Promise.all([rtdb.ref(`/platforms/steam_users/${sid}/ach/${appid}/u`).once('value'), rtdb.ref(`/platforms/steam_games/${appid}/ach`).once('value')]);
                    const names = nm.val() || {}, got = new Set(toArr(u.val()).map(x => Array.isArray(x) ? x[0] : x).filter(Boolean).map(a => xnorm((names[a] && names[a].n) || a)));
                    Object.entries(this.trophies || {}).forEach(([k, t]) => { if (t && t.name && got.has(xnorm(t.name)) && !psnEarned.includes(k)) psnEarned.push(k); });
                } catch (e) {}
            }
            const { done, ribbons, medalProg, rankProg } = friendDoneSet(save && save.data, psnEarned);
            const rank = psnRank || (save && save.data && save.data.campaignRank) || null;
            return {
                code, userKey, name, avatar, color: /^#[0-9a-fA-F]{6}$/.test(profile.primary_color || '') ? profile.primary_color : '', nowPlays, nowWho, plats, steamId: (typeof sid === 'string' && /^7656119\d{10}$/.test(sid)) ? sid : '',
                platform: viewPlat || '', hasSave: !!save, psnTag, psnCount: psnEarned.length,
                done, ribbons, medalProg, rankProg, trophyProg, rank, save: save && save.data, killLogs: (save && save.killLogs) || {},
                // kept so a live Firestore update can recompute done/ribbons without re-running
                // the whole friend fetch (RTDB lookups + PSN) again
                saveDocKey: save && save.key, psnEarnedList: psnEarned
            };
        }));
        if (token !== friendSyncToken) return;
        this.friendsProgress = results;
        this.applyStateToUI();
        renderSquadRoster();
        if (window.WWWildlandsCoopSync) WWWildlandsCoopSync.refreshFriendSessions(wildlandsCoopContext().friends).catch(() => {});
        watchFriendPresence(results, token);
        if (firestore) {
            results.forEach((entry) => {
                if (!entry.hasSave || !entry.saveDocKey || !entry.platform) return;
                try {
                    const unsub = firestore.collection('user').doc(entry.saveDocKey)
                        .collection('platform').doc(entry.platform).collection('game').doc(gameName)
                        .onSnapshot((snap) => {
                            if (token !== friendSyncToken) return; // a newer sync superseded this one
                            const cur = toArr(appState.friendsProgress).find((x) => x.code === entry.code);
                            if (!cur) return;
                            const data = snap.exists ? snap.data() : null;
                            const live = friendDoneSet(data, cur.psnEarnedList);
                            cur.save = data; cur.hasSave = !!data;
                            cur.killLogs = Object.assign({}, cur.killLogs, { [entry.saveDocKey + "/" + entry.platform]: (data && data.harvestLog) || [] });
                            cur.done = live.done; cur.ribbons = live.ribbons; cur.medalProg = live.medalProg; cur.rankProg = live.rankProg;
                            appState.applyStateToUI();
                            renderSquadRoster();
                        }, (err) => console.warn('[Squad live]', entry.code, err && err.message));
                    friendSnapshotUnsubs.push(unsub);
                } catch (e) { console.warn('[Squad live] could not attach listener for', entry.code, e && e.message); }
            });
        }
    } catch (e) {
        console.warn('[Friends Roster Error]:', e);
        if (rosterContainer) rosterContainer.innerHTML = `<div style="font-size:0.8rem; color:#f87171;">Couldn't load squad progress: ${escapeHtml(e.message || String(e))}</div>`;
    }
};
// Live "Playing now": re-read every friend's status each minute with the shared reader (assets/now-playing.js),
// so mobile games, PlayStation, Xbox and Steam all stay current without reloading.
function watchFriendPresence(results, token) {
    if (!window.WWNowPlaying) return;
    const iv = setInterval(async () => {
        if (token !== friendSyncToken) return clearInterval(iv);
        if (document.hidden) return;
        await Promise.all(toArr(appState.friendsProgress).filter(f => f && !f.hidden && f.nowWho).map(async f => { f.nowPlays = await window.WWNowPlaying.read(rtdb, f.nowWho).catch(() => f.nowPlays); }));
        if (token === friendSyncToken) renderSquadRoster();
    }, 60000);
    friendSnapshotUnsubs.push(() => clearInterval(iv));
}
function friendInitials(n) { return String(n || '?').trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase(); }
function friendBadge(f, extra, notDone) {
    // Pill tinted with the friend's primary colour; avatar only, name stays in the hover tooltip.
    const c = f.color || '#64748b';
    return `<span class="fm-chip${notDone ? ' fm-not' : ''}" data-ww-friend-code="${escapeHtml(f.code || '')}" data-ww-friend-name="${escapeHtml(f.name || '')}" data-ww-friend-avatar="${escapeHtml(f.avatar || '')}" style="border-color:${c};background:${c}33;cursor:pointer;" title="${escapeHtml(f.name)}${extra ? ' — ' + escapeHtml(extra) : (notDone ? ' — not yet' : ' has this')}">${friendAvatarHtml(f)}${notDone ? '' : '✓'}${extra ? ` <i>${escapeHtml(extra)}</i>` : ''}</span>`;
}
function liveBlock(list) {
    const live = list.filter(f => f.nowPlays && f.nowPlays.some(p => !p.last));
    if (!live.length) return '';
    return '<div style="grid-column:1/-1;font-size:0.72rem;font-weight:900;color:#22c55e;margin:2px 0 6px;letter-spacing:.06em;">● PLAYING NOW</div>' + live.map(f => {
        const lines = f.nowPlays.filter(p => !p.last).map(p => `<div style="margin-top:4px;font-size:0.8rem;color:#e2e8f0;">🎮 <b>${escapeHtml(p.title)}</b> <span style="color:#94a3b8;">on ${escapeHtml(p.platform)}${p.status ? ' · ' + escapeHtml(p.status) : ''}</span></div>`).join('');
        return `<div class="squad-card" data-ww-friend-code="${escapeHtml(f.code || '')}" data-ww-friend-name="${escapeHtml(f.name || '')}" data-ww-friend-avatar="${escapeHtml(f.avatar || '')}" style="border-left:3px solid #22c55e;cursor:pointer;">${friendAvatarHtml(f, 'squad-av')}<div style="flex:1;min-width:0;"><div style="font-weight:900;color:#fff;font-size:0.95rem;">${escapeHtml(f.name)}</div>${lines}</div></div>`;
    }).join('');
}
function renderSquadRoster() {
    const el = document.getElementById('friendsRosterContainer'); if (!el) return;
    const list = toArr(appState.friendsProgress);
    addFriendTrophyCompletions(list);
    const cards = [...document.querySelectorAll('#section-container .game-item-card')].filter(c => !String(c.getAttribute('data-id')).startsWith('wpn_'));
    const total = cards.filter(c => c.getAttribute('data-type') !== 'ribbon').length;
    const data = appState.gameData || {};
    const hunting = !isMissionSchema(data) && Array.isArray(data.species);
    // Anyone shown under PLAYING NOW isn't repeated in the main squad list.
    const isLive = f => f.nowPlays && f.nowPlays.some(p => !p.last);
    const rest = list.filter(f => !isLive(f));
    const squadLabel = list.some(isLive) && rest.length ? '<div style="grid-column:1/-1;font-size:0.72rem;font-weight:900;color:#94a3b8;margin:8px 0 6px;letter-spacing:.06em;">SQUAD</div>' : '';
    el.innerHTML = liveBlock(list) + squadLabel + rest.map(f => {
        const doneHere = cards.filter(c => c.getAttribute('data-type') !== 'ribbon' && f.done.has(c.getAttribute('data-id'))).length;
        const trophies = cards.filter(c => c.getAttribute('data-type') === 'trophy');
        const tDone = trophies.filter(c => f.done.has(c.getAttribute('data-id'))).length;
        const ribbonTotal = Object.values(f.ribbons).reduce((a, b) => a + b, 0);
        const sv = f.save || {};
        const stats = hunting
            ? `<span>Level <strong>${escapeHtml(String(sv.wallet?.level || '?'))}</strong></span><span>Kills <strong>${toArr(sv.harvestLog).length}</strong></span><span>🏆 <strong>${toArr(sv.harvestLog).filter(h => h.taxidermy).length}</strong></span>`
            : `${f.rank ? `<span>Rank <strong>${f.rank}</strong></span>` : ''}<span>Checklist <strong>${doneHere}/${total}</strong></span>${trophies.length ? `<span>Trophies <strong>${tDone}/${trophies.length}</strong></span>` : ''}${ribbonTotal ? `<span>Ribbons <strong>${fmtNum(ribbonTotal)}</strong></span>` : ''}`;
        if (f.hidden) return `<div class="squad-card" data-ww-friend-code="${escapeHtml(f.code || '')}" data-ww-friend-name="${escapeHtml(f.name || '')}" data-ww-friend-avatar="${escapeHtml(f.avatar || '')}" style="cursor:pointer">${friendAvatarHtml(f, 'squad-av')}
            <div style="flex:1;"><div style="font-weight:900;color:#fff;font-size:0.95rem;">${escapeHtml(f.name)}</div><div style="font-size:0.72rem;color:#94a3b8;">🔒 ${f.hidden === 'close' ? 'Shares tracking with close friends only' : 'Keeps game tracking private'}</div></div></div>`;
        const platLabel = (f.platform || appState.platformDocKey() || '').toUpperCase();
        const lastPlay = (f.nowPlays || []).find(p => p && p.last);
        const note = !f.hasSave ? `No save on ${platLabel || 'this platform'} yet` : [`Save on ${platLabel}`, f.psnTag && f.platform === 'ps' ? (f.psnCount ? `PSN ${f.psnTag}: ${f.psnCount} trophies` : `PSN ${f.psnTag}`) : ''].filter(Boolean).join(' · ');
        const lastNote = lastPlay ? `Last played: ${lastPlay.title}` : '';
        return `<div class="squad-card">
            <span data-ww-friend-code="${escapeHtml(f.code || '')}" data-ww-friend-name="${escapeHtml(f.name || '')}" data-ww-friend-avatar="${escapeHtml(f.avatar || '')}" style="display:contents;cursor:pointer">${friendAvatarHtml(f, 'squad-av')}</span>
            <div style="flex:1;min-width:0;"><div data-ww-friend-code="${escapeHtml(f.code || '')}" data-ww-friend-name="${escapeHtml(f.name || '')}" data-ww-friend-avatar="${escapeHtml(f.avatar || '')}" style="font-weight:900;color:#fff;font-size:0.95rem;cursor:pointer">${escapeHtml(f.name)}</div>
            <div class="squad-stats">${stats}</div><div style="font-size:0.68rem;color:#64748b;">${escapeHtml(note)}</div>${lastNote ? `<div style="font-size:0.72rem;color:#66c0f4;margin-top:2px;">${escapeHtml(lastNote)}</div>` : ''}
            <button type="button" class="pack-btn" style="margin-top:6px;" onclick="appState.showFriendAllGames('${escapeHtml(f.code)}', this)">📚 All games</button>
            <div class="squad-all" data-for="${escapeHtml(f.code)}"></div></div></div>`;
    }).join('') || (list.length ? '' : '<div style="font-size:0.8rem; color:#94a3b8;">No squad members linked.</div>');
}
function canonicalFor(key, g) {
    const k = String(key).toLowerCase();
    if (k === 'farcry5') return 'FarCry5';
    if (k === 'farcry6') return 'FarCry6';
    if (k === 'sniperelite5' || k === 'se5') return 'SniperElite5';
    if (k === 'snresistance') return 'SniperEliteResistance';
    return (g && g.gameId) || key;
}
window.appState.showFriendAllGames = async function(code, btn) {
    const f = toArr(this.friendsProgress).find(x => x.code === code); if (!f) return;
    const box = document.querySelector(`.squad-all[data-for="${CSS.escape(code)}"]`); if (!box) return;
    if (box.innerHTML) { box.innerHTML = ''; return; }
    box.innerHTML = '<div style="font-size:0.72rem;color:#94a3b8;">Loading every game…</div>';
    const cat = window.__gamesCatalog || {};
    const viewPlat = this.platformDocKey();
    const rows = await Promise.all(Object.entries(cat).map(async ([gKey, g]) => {
        // All-games stays on the platform currently on screen. Steam and PlayStation
        // saves are listed apart; a newer save on another platform is never substituted.
        const save = viewPlat ? await readFriendSave([f.code], viewPlat, canonicalFor(gKey, g)) : null;
        const d = save && save.data;
        const title = (g && (g.game || g.title)) || gKey;
        if (!d) return `<div class="sa-row"><span>${escapeHtml(title)}</span><span style="color:#64748b;">No save on ${(viewPlat || '').toUpperCase() || 'this platform'}</span></div>`;
        const col = countSavedCollectibles(d, cat);
        const missions = Object.values(d.missions || {}).filter(m => m && m.completed).length;
        const ribbons = Object.values(d.ribbons || {}).reduce((a, r) => a + (Number(r && r.count) || 0), 0);
        const parts = Array.isArray(d.harvestLog)
            ? [`Level ${(d.wallet && d.wallet.level) || '?'}`, `${d.harvestLog.length} kills`, `${d.harvestLog.filter(h => h.taxidermy).length} mounts`]
            : [missions ? `${missions} missions` : '', col ? `${col} collectibles` : '', d.trophies_total ? `Trophies ${d.trophies_percent || 0}%` : '', ribbons ? `${fmtNum(ribbons)} ribbons` : ''].filter(Boolean);
        return `<div class="sa-row"><a href="?game=${escapeHtml(gKey)}" onclick="event.preventDefault(); appState.switchGame('${escapeHtml(gKey)}')">${escapeHtml(title)}</a><span>${escapeHtml(parts.join(' · ') || 'Started')} <small>(${escapeHtml(save.platform.toUpperCase())})</small></span></div>`;
    }));
    box.innerHTML = rows.join('') || '<div style="font-size:0.72rem;color:#94a3b8;">No games found.</div>';
};
// A friend's trophies can complete whole sets (e.g. "The Whole Story" = every document),
// same as for you: add those items to what the friend has, so their chips show everywhere.
function addFriendTrophyCompletions(list) {
    const groups = Object.values(appState.collectibles || {}).filter(g => Array.isArray(g.trophy_completes));
    if (!groups.length) return;
    const nameOf = {}; Object.entries(appState.trophies || {}).forEach(([id, t]) => { if (t && t.name) nameOf[id] = xnorm(t.name); });
    list.forEach(f => {
        if (!f.hasSave || !f.done || f._trophyAutoSize === f.done.size) return;
        const earned = new Set(); f.done.forEach(id => { if (nameOf[id]) earned.add(nameOf[id]); });
        groups.forEach(g => g.trophy_completes.forEach(rule => {
            if (!rule || !earned.has(xnorm(rule.trophy))) return;
            const cats = Array.isArray(rule.categories) ? rule.categories.map(xnorm) : null;
            Object.entries(g.items || {}).forEach(([id, it]) => {
                if (cats && !cats.includes(xnorm(it.category))) return;
                f.done.add(id);
                if (rule.bonus_stars && it.bonus_for) f.done.add('bonus:' + it.bonus_for.id);
            });
        }));
        f._trophyAutoSize = f.done.size;
    });
}
function applyFriendMarks() {
    const list = toArr(appState.friendsProgress);
    addFriendTrophyCompletions(list);
    document.querySelectorAll('#section-container .game-item-card').forEach(card => {
        const id = card.getAttribute('data-id');
        const isRibbon = card.getAttribute('data-type') === 'ribbon';
        const shot = card.getAttribute('data-unit') === 'm';
        // Bonus Medal location cards count a friend's matching skill ★ too.
        const bonusFor = card.getAttribute('data-bonus-for') || '';
        let html;
        if (shot) {
            // Long shots: everyone's best distance, longest first, so the squad can compare.
            const goal = Number(card.getAttribute('data-goal')) || 0;
            html = list.filter(f => f.hasSave && f.medalProg && f.medalProg[id]).sort((a, b) => b.medalProg[id] - a.medalProg[id])
                .map(f => friendBadge(f, `${fmtNum(f.medalProg[id])} m`, goal && f.medalProg[id] < goal)).join('');
        } else html = list.filter(f => !f.hidden && f.hasSave).map(f => {
            // Every friend tracking this game gets a pill on every row: ✓ done, a count/rank when part-way, faded when not yet.
            const done = f.done.has(id) || (bonusFor && f.done.has('bonus:' + bonusFor));
            const extras = [];
            if (done && isRibbon) extras.push(`×${f.ribbons[id] || 0}`);
            if (f.done.has('bonus:' + id)) extras.push('★ medal');
            if (!done && f.rankProg && f.rankProg[id]) extras.push(`Rank ${f.rankProg[id]}`);
            if (!done && f.trophyProg && f.trophyProg[id]) extras.push(f.trophyProg[id]);
            return friendBadge(f, extras.join(' · '), !done);
        }).join('');
        let row = card.querySelector(':scope > .friend-marks');
        if (!html) { if (row) row.remove(); return; }
        if (!row) { row = document.createElement('div'); row.className = 'friend-marks'; card.appendChild(row); }
        if (row.innerHTML !== html) row.innerHTML = html;
    });
}

// Section 8: Dynamic Poster Art Lookup via Ray's PSN Firestore catalog (games/{key})
// NOTE: this used to read an RTDB node at /psn/games, but psn.js has never written
// a games catalog to RTDB -- it only ever saves it to Firestore (meta/gameIndex ->
// games/{key}). That RTDB read was silently failing and quietly falling back to a
// stale copy that used to be mirrored into entertainment-71888; once that mirror
// was removed (PSN data now lives only in Ray's project, per design), the fallback
// had nothing left to return. Reading the real Firestore catalog directly fixes it.
async function searchGamePosterArt(commId, gameName) {
    try {
        await psnReady;
        let matchedPoster = null;

        const sk = commId ? await loadPsnTrophySkeleton(commId) : null;
        if (sk && sk.posterArt) {
            matchedPoster = sk.posterArt;
        } else if (gameName && window.__psnFs) {
            const q = await window.__psnFs.collection('games').where('name', '==', gameName).limit(1).get();
            if (!q.empty) matchedPoster = q.docs[0].data().posterArt || null;
        }

        if (matchedPoster && matchedPoster !== LAST_APPLIED_POSTER) {
            LAST_APPLIED_POSTER = matchedPoster;
            const posterUrl = toSecureUrl(matchedPoster);

            const fav1 = document.getElementById('dynamicFavicon');
            const fav2 = document.getElementById('dynamicAppleIcon');
            const navLogo = document.getElementById('navHeaderLogo');

            if (fav1) fav1.href = posterUrl;
            if (fav2) fav2.href = posterUrl;
            if (navLogo) {
                navLogo.src = posterUrl;
                navLogo.style.display = 'inline-block';
            }
        }
    } catch (e) {
        console.warn("[Poster Search Warning]:", e);
    }
}

// Section 9: Programmatic Navbar & Sorting (/utm_links)
async function buildUtmNavigation() {
    const navContainer = document.getElementById('dynamicNavLinks');
    if (!navContainer) return;

    try {
        const data = await window.wwMenuData();   // menu from the published Google Sheet (assets/menu-sheet.js)
        if (!data) return;

        const linksList = [];
        let latestTimestamp = 0;

        function walk(node) {
            if (!node || typeof node !== 'object') return;
            const url = node.url || node.link || node.href;
            if (url && typeof url === 'string') {
                if (node.updatedAt) {
                    const parsedTs = new Date(node.updatedAt).getTime();
                    if (!isNaN(parsedTs) && parsedTs > latestTimestamp) latestTimestamp = parsedTs;
                }
                linksList.push({
                    title: node.title || node.name || 'Link',
                    url: toSecureUrl(url),
                    image: toSecureUrl(node.image || node.thumb || null),
                    group: node.group ? String(node.group).trim() : 'Standalone',
                    rowNumber: Number(node.rowNumber || 999)
                });
                return;
            }
            Object.values(node).forEach(child => walk(child));
        }
        walk(data);

        const cacheBusterParam = latestTimestamp > 0 ? `?v=${latestTimestamp}` : '';
        const standalone = [];
        const groups = {};

        linksList.forEach(item => {
            const grp = item.group;
            if (grp.toLowerCase() === 'standalone' || grp === '') {
                standalone.push(item);
            } else {
                if (!groups[grp]) groups[grp] = [];
                groups[grp].push(item);
            }
        });

        const groupCards = Object.entries(groups).map(([gName, items]) => {
            items.sort((a, b) => a.rowNumber - b.rowNumber);
            return {
                title: gName,
                isGroup: true,
                items: items,
                sortWeight: Math.min(...items.map(i => i.rowNumber))
            };
        });

        const standaloneCards = standalone.map(item => ({
            ...item,
            isGroup: false,
            sortWeight: item.rowNumber
        }));

        const unifiedMenu = [...groupCards, ...standaloneCards].sort((a, b) => a.sortWeight - b.sortWeight);

        let navHtml = '';
        unifiedMenu.forEach(entry => {
            if (entry.isGroup) {
                navHtml += `
                    <div class="nav-folder">
                        <button type="button" class="nav-btn" onclick="this.parentElement.classList.toggle('active')">
                            <i class="fas fa-folder text-yellow-400"></i>
                            <span>${escapeHtml(entry.title)}</span>
                            <span style="font-size:9px;">▾</span>
                        </button>
                        <div class="folder-menu">
                            ${entry.items.map(sub => {
                                const targetUrl = sub.url.includes('?') ? `${sub.url}&cb=${latestTimestamp}` : `${sub.url}${cacheBusterParam}`;
                                const isExternal = sub.url.startsWith('http') && !sub.url.includes(window.location.hostname);
                                return `
                                    <a href="${targetUrl}" class="nav-btn" ${isExternal ? 'target="_blank" rel="noopener noreferrer"' : ''} style="width:100%; justify-content:flex-start;">
                                        ${sub.image ? `<img src="${sub.image}" class="nav-icon" onerror="this.style.display='none'">` : ''}
                                        <span class="truncate">${escapeHtml(sub.title)}</span>
                                    </a>
                                `;
                            }).join('')}
                        </div>
                    </div>
                `;
            } else {
                const targetUrl = entry.url.includes('?') ? `${entry.url}&cb=${latestTimestamp}` : `${entry.url}${cacheBusterParam}`;
                const isExternal = entry.url.startsWith('http') && !entry.url.includes(window.location.hostname);
                navHtml += `
                    <a href="${targetUrl}" class="nav-btn" ${isExternal ? 'target="_blank" rel="noopener noreferrer"' : ''}>
                        ${entry.image ? `<img src="${entry.image}" class="nav-icon" onerror="this.style.display='none'">` : ''}
                        <span>${escapeHtml(entry.title)}</span>
                    </a>
                `;
            }
        });

        navContainer.innerHTML = navHtml;
    } catch (e) {
        console.warn("[UTM Navigation Fetch Error]:", e);
    }
}

// Section 10: Universal PSN Trophy Telemetry Auto-Check (Cross-Platform Visual Sync)
// Full PSN trophy list for a game (every trophy's icon, name, rank, rarity) from the
// playstation-stats skeleton: meta/gameIndex -> games/{key}.trophies. Works for any game.
const psnSkeletonCache = {};
// A tracker JSON with trophy->collectible rules but no trophy list of its own (e.g. FS25):
// borrow the list from the PSN sync's skeleton so trophy cards exist and the rules can fire.
async function attachPsnTrophiesIfMissing(data) {
    if (!data || toArr(data.trophies).length || toArr(data.general_trophies).length) return;
    if (!Object.values(data.collectibles || {}).some(g => g && Array.isArray(g.trophy_completes))) return;
    const commId = data.commId || data.psn_communication_id || (data.platforms && data.platforms.playstation && data.platforms.playstation.commId);
    const sk = commId ? await loadPsnTrophySkeleton(commId) : null;
    const list = sk && (Array.isArray(sk.trophies) ? sk.trophies : Object.values(sk.trophies || {})).filter(Boolean);
    if (list && list.length) data.trophies = list.map(t => ({ trophyId: t.trophyId, name: t.name, rank: t.rank || t.type, description: t.description || t.detail, icon: t.icon }));
}
async function loadPsnTrophySkeleton(commId) {
    if (!commId || !window.__psnFs) return null;
    const id = String(commId).toUpperCase();
    if (psnSkeletonCache[id] !== undefined) return psnSkeletonCache[id];
    psnSkeletonCache[id] = null;
    try {
        await psnReady;
        const idx = await window.__psnFs.collection('meta').doc('gameIndex').get();
        const entry = idx.exists && (idx.data().entries || {})[id];
        if (!entry || !entry.key) return null;
        const doc = await window.__psnFs.collection('games').doc(entry.key).get();
        psnSkeletonCache[id] = doc.exists ? doc.data() : null;
    } catch (e) { console.warn('[PSN skeleton]', e && e.message); }
    return psnSkeletonCache[id];
}
async function applyPsnTrophyIcons() {
    const sk = await loadPsnTrophySkeleton(ACTIVE_COMM_ID);
    const list = sk && (Array.isArray(sk.trophies) ? sk.trophies : Object.values(sk.trophies || {}));
    if (!list || !list.length) return;
    let changed = false;
    list.forEach(t => {
        if (!t || t.trophyId === undefined) return;
        const card = appState.trophies[`trophy_${appState.gameId}_${t.trophyId}`];
        if (!card) return;
        if (t.icon && card.icon !== toSecureUrl(t.icon)) { card.icon = toSecureUrl(t.icon); changed = true; }
        if (t.name && !card.name) { card.name = t.name; changed = true; }
        if (t.rarity && card.rarity !== t.rarity) { card.rarity = t.rarity; changed = true; }
    });
    if (changed) {
        document.querySelectorAll('[data-type="trophy"]').forEach(el => {
            const c = appState.trophies[el.dataset.id]; if (!c || !c.icon) return;
            // only the card's own icon (never a friend's avatar chip or a location photo)
            let img = el.querySelector(':scope > div > div > img');
            if (!img) { const wrap = el.querySelector(':scope > div > div'); if (!wrap) return; img = document.createElement('img'); img.alt = ''; img.loading = 'lazy'; img.style.cssText = 'width:40px; height:40px; object-fit:cover; border-radius:6px; flex:0 0 auto;'; wrap.prepend(img); }
            if (img.src !== c.icon) img.src = c.icon;
        });
    }
}

async function autoCheckUserPsnTrophies() {
    if (!rtdb || !appState.psnGamertag || !ACTIVE_COMM_ID || appState.platform !== 'ps') return;   // PSN only counts on the PlayStation save
    const commId = ACTIVE_COMM_ID;
    const gamertag = appState.psnGamertag;
    const wantKey = appState.saveKey();

    try {
        const liveTrophies = await readPsnProgress(gamertag, commId);
        if (appState.platform !== 'ps' || wantKey !== appState.saveKey()) return;
        appState.psnStatus = liveTrophies ? 'ok' : 'none';

        if (liveTrophies && (Array.isArray(liveTrophies) || typeof liveTrophies === 'object')) {
            let stateModified = false;
            const trophyEntries = Array.isArray(liveTrophies) ? liveTrophies.entries() : Object.entries(liveTrophies);

            for (const [tId, tObj] of trophyEntries) {
                if (!tObj) continue;
                const parsedId = tObj.trophyId !== undefined ? tObj.trophyId : tId;
                const cardKey = `trophy_${appState.gameId}_${parsedId}`;
                const isEarnedInPsn = (tObj.earned === true || tObj.isEarned === true);
                const cr = appState.gameData && appState.gameData.campaign_rank;
                if (cr && cr.trophyIds && cr.trophyIds.map(String).includes(String(parsedId)) && !isEarnedInPsn) {
                    const v = Number(tObj.currentValue ?? tObj.trophyProgress ?? tObj.progress);
                    if (v && v > (appState.campaignRank || 0)) { appState.campaignRank = Math.min(cr.max, v); appState.campaignRankSource = 'psn'; stateModified = true; }
                }
                if (cr && String(parsedId) === String(cr.trophyId)) {
                    const v = isEarnedInPsn ? cr.max : Number(tObj.currentValue ?? tObj.trophyProgress ?? tObj.progress);
                    if (v && v !== appState.campaignRank) { appState.campaignRank = Math.min(cr.max, v); appState.campaignRankSource = 'psn'; stateModified = true; }
                }

                if (appState.trophies[cardKey]) {
                    const card = appState.trophies[cardKey];
                    // PS5 trophy progress (22/150 or 25%) for any game that has it
                    const pv = Number(tObj.currentValue ?? tObj.trophyProgress ?? 0) || 0;
                    const pt = Number(tObj.targetValue ?? tObj.trophyProgressTargetValue ?? 0) || 0;
                    const pr = tObj.progressRate != null ? parseFloat(tObj.progressRate) : null;
                    if ((pt && card.progressTarget !== pt) || card.progressValue !== pv || card.progressRate !== pr) {
                        card.progressValue = pv; card.progressTarget = pt; card.progressRate = (pr === null || isNaN(pr)) ? null : pr; stateModified = true;
                    }
                    // Sync PlayStation visual metadata across all platforms
                    if (tObj.name) card.name = tObj.name;
                    if (tObj.description) card.description = tObj.description;
                    if (tObj.icon) card.icon = toSecureUrl(tObj.icon);
                    if (tObj.rank) card.rank = tObj.rank.toUpperCase();

                    // If earned on PSN, auto-mark earned
                    if (isEarnedInPsn && !card.earned) {
                        card.earned = true;
                        card.psnSynced = true;
                        stateModified = true;
                    }
                }
            }

            const byId = {};
            for (const [tId, tObj] of (Array.isArray(liveTrophies) ? liveTrophies.entries() : Object.entries(liveTrophies))) { if (tObj) byId[String(tObj.trophyId !== undefined ? tObj.trophyId : tId)] = tObj; }
            if (applyPsnToMedals(byId)) stateModified = true;
            if (stateModified) {
                if (appState.platform !== 'ps' || wantKey !== appState.saveKey()) return;
                appState.applyStateToUI();
                appState.saveProgress(['trophies', 'medals', 'trophies_earned', 'trophies_total', 'trophies_percent', 'campaignRank', 'campaignRankSource']);
                appState.updateStatus(`[PSN Telemetry Synced] Visual assets mapped for ${gamertag}`);
            }
        }
    } catch (e) {
        console.warn("[Live Telemetry Error]:", e);
    }
}

// Section 11: Mission-Schema Dynamic Renderer with Folders and Search
function ensureUniversalStyles() {
    if (document.getElementById('universal-extra-styles')) return;
    const style = document.createElement('style');
    style.id = 'universal-extra-styles';
    style.textContent = `
        .metric-card-collectibles { grid-column: 1 / -1; }
        .metric-chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 2px; }
        .metric-chip { display: inline-flex; align-items: baseline; gap: 5px; max-width: 100%; padding: 2px 7px; border-radius: 999px; background: rgba(148,163,184,0.12); border: 1px solid rgba(148,163,184,0.2); color: #cbd5e1; font-size: 0.68rem; font-weight: 700; line-height: 1.35; white-space: nowrap; }
        .metric-chip b { font-weight: 800; color: #e2e8f0; font-variant-numeric: tabular-nums; }
        .metric-chip.is-partial b { color: #fbbf24; }
        .metric-chip.is-done { background: rgba(34,197,94,0.14); border-color: rgba(34,197,94,0.38); color: #86efac; }
        .metric-chip.is-done b { color: #bbf7d0; }
        .search-hidden { display: none !important; }
        .category-section.section-collapsed > .section-content { display: none; }
        .category-section .category-section { margin-top: 10px; margin-left: 4px; }
        .category-section .category-section > .category-header { opacity: 0.95; }
        .category-section .category-section .category-header h2 { font-size: 0.95rem; }
        .category-header { gap: 8px; flex-wrap: nowrap; }
        .category-header h2 { min-width: 0; flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; }
        .category-header > span:last-child { flex: 0 0 auto; }
        .sec-progress { flex: 0 0 auto; margin-left: auto; padding: 2px 8px; border-radius: 999px;
            background: rgba(15,23,42,0.78); border: 1px solid rgba(226,232,240,0.32); color: #f8fafc;
            font-size: 0.82rem; font-weight: 800; font-variant-numeric: tabular-nums; letter-spacing: 0.02em;
            white-space: nowrap; line-height: 1.4; }
        .sec-progress:empty { display: none; }
        .sec-progress.is-complete { background: rgba(34,197,94,0.22); border-color: rgba(34,197,94,0.55); color: #bbf7d0; }
        @media (max-width: 768px) {
            .sec-progress { font-size: 0.78rem; padding: 2px 7px; }
        }
        .category-header .cat-icon {
            flex: 0 0 auto; width: 28px; height: 28px; display: inline-flex; align-items: center; justify-content: center;
            font-size: 1.15rem; line-height: 1;
        }
        .category-header .cat-icon img { width: 28px; height: 28px; object-fit: contain; display: block; }
        .cat-cube-grid {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 10px;
            align-items: stretch;
        }
        .cat-cube-grid > :not(.category-section) { grid-column: 1 / -1; }
        .cat-cube-grid > .category-section { margin-bottom: 0; }
        .cat-cube-grid > .category-section:not(.section-collapsed) { grid-column: 1 / -1; }
        .cat-cube-grid > .category-section.section-collapsed {
            aspect-ratio: 1 / 1;
            min-height: 0;
            display: flex;
            flex-direction: column;
            cursor: pointer;
        }
        .cat-cube-grid > .category-section.section-collapsed > .category-header {
            flex: 1 1 auto;
            height: 100%;
            display: grid;
            grid-template-columns: 1fr;
            grid-template-rows: 68px minmax(2.5em, auto) 1.5em;
            justify-content: center;
            justify-items: center;
            align-content: center;
            align-items: center;
            text-align: center;
            gap: 6px;
            padding: 12px 10px 14px;
        }
        .cat-cube-grid > .category-section.section-collapsed > .category-header .cat-icon {
            width: 64px; height: 64px; font-size: 2.4rem;
        }
        .cat-cube-grid > .category-section.section-collapsed > .category-header .cat-icon img {
            width: 64px; height: 64px;
        }
        .cat-cube-grid > .category-section.section-collapsed > .category-header h2 {
            flex: 0 1 auto;
            width: 100%;
            min-height: 2.5em;
            font-size: 0.86rem;
            line-height: 1.25;
            white-space: normal;
            overflow: hidden;
            display: -webkit-box;
            -webkit-line-clamp: 3;
            -webkit-box-orient: vertical;
            text-overflow: ellipsis;
        }
        .cat-cube-grid > .category-section.section-collapsed > .category-header .sec-progress {
            margin-left: 0;
        }
        .cat-cube-grid > .category-section.section-collapsed > .category-header .sec-progress:empty {
            display: inline-flex; visibility: hidden; min-width: 2.4em; min-height: 1.4em;
        }
        .cat-cube-grid > .category-section.section-collapsed > .category-header > span:last-child {
            display: none !important;
        }
        .cat-cube-grid .category-section .category-section {
            aspect-ratio: auto;
            display: block;
            margin-bottom: 0;
        }
        .cat-cube-grid .category-section .category-section > .category-header {
            display: flex;
            flex-direction: row;
            justify-content: space-between;
            align-items: center;
            text-align: left;
            height: auto;
            padding: 1rem 1.25rem;
        }
        .cat-cube-grid .category-section .category-section > .category-header .cat-icon,
        .cat-cube-grid .category-section .category-section > .category-header .cat-icon img {
            width: 22px; height: 22px; font-size: 1rem;
        }
        .cat-cube-grid .category-section .category-section > .category-header h2 {
            display: block;
            -webkit-line-clamp: unset;
            white-space: nowrap;
            font-size: 0.95rem;
        }
        .cat-cube-grid .category-section .category-section > .category-header .sec-progress { margin-left: auto; }
        .cat-cube-grid .category-section .category-section > .category-header > span:last-child { display: inline; }
        @media (min-width: 700px) {
            .cat-cube-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
        }
        @media (min-width: 980px) {
            .cat-cube-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
        }
        @media (min-width: 1280px) {
            .cat-cube-grid { grid-template-columns: repeat(5, minmax(0, 1fr)); }
        }
        @media (max-width: 640px) {
            .cat-cube-grid { gap: 8px; }
            .cat-cube-grid > .category-section.section-collapsed > .category-header { padding: 10px 8px 12px; gap: 6px; }
            .cat-cube-grid > .category-section.section-collapsed > .category-header .cat-icon,
            .cat-cube-grid > .category-section.section-collapsed > .category-header .cat-icon img {
                width: 52px; height: 52px; font-size: 2rem;
            }
            .cat-cube-grid > .category-section.section-collapsed > .category-header h2 { font-size: 0.78rem; }
            .cat-cube-grid .category-section .category-section > .category-header { padding: 0.7rem 0.75rem; }
        }
        .uni-search-wrap { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 14px;
            position: sticky; top: var(--ww-tracker-sticky-top, var(--ww-bar-h, 60px)); z-index: 500; background: var(--bg-surface, #131d31);
            padding: 10px; border-radius: 12px; box-shadow: 0 6px 14px -8px rgba(0,0,0,0.6); }
        .uni-search-input { flex: 1 1 260px; background: #1e293b; color: #fff; border: 1px solid rgba(255,255,255,0.15);
            border-radius: 10px; padding: 10px 14px; font-size: 0.95rem; outline: none; }
        .uni-search-input:focus { border-color: var(--user-theme-accent, #ff5500); }
        .uni-search-btn { background: #1e293b; color: #cbd5e1; border: 1px solid rgba(255,255,255,0.15);
            border-radius: 10px; padding: 10px 14px; font-size: 0.8rem; font-weight: 800; cursor: pointer; }
        .uni-search-btn:hover { border-color: var(--user-theme-accent, #ff5500); color: #fff; }
        .uni-search-count { flex-basis: 100%; font-size: 0.75rem; color: #94a3b8; min-height: 1em; }
        .uni-search-tools-toggle { display: none; }
        .uni-search-tools { display: contents; }
        .mark-shown-bar { display: contents; }
        .mark-shown-bar[hidden] { display: none !important; }
        @media (max-width: 640px) {
            .uni-search-wrap { gap: 6px; padding: 6px; margin-bottom: 8px; border-radius: 10px; }
            .uni-search-input { flex: 1 1 auto; min-width: 0; width: auto; padding: 8px 10px; font-size: 16px; min-height: 40px; }
            .uni-search-tools-toggle {
                display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto;
                min-height: 40px; padding: 0 12px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.16);
                background: #1e293b; color: #f8fafc; font-size: 0.75rem; font-weight: 800; cursor: pointer;
            }
            .uni-search-wrap.is-tools-open .uni-search-tools-toggle { border-color: var(--user-theme-accent, #ff5500); color: #fff; }
            .uni-search-tools {
                display: none; flex: 1 1 100%; align-items: center; gap: 6px; overflow-x: auto; overflow-y: hidden;
                -webkit-overflow-scrolling: touch; scrollbar-width: thin; padding-bottom: 2px;
            }
            .uni-search-wrap.is-tools-open .uni-search-tools { display: flex; flex-wrap: nowrap; }
            .uni-search-tools .uni-search-btn, .uni-search-tools .wl-sm-jump a {
                flex: 0 0 auto; min-height: 36px; padding: 6px 10px; white-space: nowrap; font-size: 0.74rem;
            }
            .uni-search-tools .wl-sm-jump { display: contents; }
            .uni-search-count { min-height: 0; font-size: 0.7rem; }
            .uni-search-count:empty { display: none; }
            body.ww-search-focus .uni-search-wrap { padding: 5px; }
            body.ww-search-focus .uni-search-tools { display: none !important; }
            .trophy-grid { grid-template-columns: 1fr; gap: 8px; }
            .trophy-card, .game-item-card { padding: 10px; }
        }
        .coord-near { display: inline-block; margin-left: 6px; padding: 1px 7px; border-radius: 999px;
            background: rgba(56,189,248,0.16); color: #7dd3fc; font-size: 0.68rem; font-weight: 800; letter-spacing: 0.02em; }
        .coord-cat { display: inline-flex; align-items: center; gap: 4px; margin-left: 6px; padding: 1px 7px; border-radius: 999px;
            background: rgba(251,191,36,0.14); color: #fde68a; font-size: 0.68rem; font-weight: 800; letter-spacing: 0.02em; vertical-align: middle; }
        .coord-cat img { width: 14px; height: 14px; object-fit: contain; }
        #coordNearbySection .trophy-grid { grid-template-columns: 1fr; }
        .card-more { display: none; margin-top: 2px; }
        .game-item-card.more-open .card-more { display: block; }
        .card-more-toggle h3 { display: flex; align-items: center; gap: 6px; }
        .card-chevron { font-size: 0.7rem; color: #94a3b8; display: inline-block; transition: transform 0.15s ease; }
        .game-item-card.more-open .card-chevron { transform: rotate(180deg); }
        .mission-region { font-size: 0.7rem; font-weight: 700; color: #94a3b8; margin-left: 8px; }
        .tier-box-wrap { display: inline-flex; gap: 4px; flex: 0 0 auto; flex-wrap: wrap; }
        .tier-gap { width: 8px; flex: 0 0 auto; }
        .wm-legend { position: absolute; left: 10px; top: 10px; z-index: 3; background: rgba(15,23,42,.88); border: 1px solid #334155; border-radius: 10px; padding: 8px 10px; font-size: .72rem; font-weight: 800; color: #e2e8f0; line-height: 1.7; pointer-events: auto; }
        .wm-legend div { display: flex; align-items: center; gap: 7px; cursor: pointer; }
        .wm-legend div.off { opacity: .35; text-decoration: line-through; }
        .wm-legend i { width: 11px; height: 11px; border-radius: 50%; border: 2px solid #0f172a; box-shadow: 0 0 0 1px rgba(255,255,255,.35); display: inline-block; }
        .wm-legend img, .wm-chip img { width: 16px; height: 16px; display: inline-block; object-fit: contain; filter: drop-shadow(0 1px 1px rgba(0,0,0,.85)); }
        .wm-legend small { color: #94a3b8; font-weight: 700; margin-left: auto; padding-left: 8px; }
        #worldMapSection, #wmWrap { scroll-margin-top: calc(var(--ww-bar-h, 60px) + 7.5rem); scroll-margin-bottom: calc(var(--ww-bn-h, 0px) + 12px); }
        #wmScrollPad { height: 0; pointer-events: none; }
        .wm-wrap { position: relative; isolation: isolate; margin: 4px auto 0; width: min(100%, 80vh); aspect-ratio: 1 / 1; max-height: 80vh; overflow: hidden; border-radius: 12px; background: #0b1220; touch-action: none; cursor: grab; }
        .wm-wrap.dragging { cursor: grabbing; }
        .wm-inner { position: absolute; left: 0; top: 0; width: 100%; height: 100%; transform-origin: 0 0; }
        .wm-inner > img { position: relative; z-index: 0; width: 100%; height: 100%; display: block; user-select: none; -webkit-user-drag: none; pointer-events: none; }
        .wm-tiles { position: absolute; inset: 0; z-index: 1; pointer-events: none; overflow: hidden; }
        .wm-tiles .wm-tile { position: absolute; pointer-events: none; background-repeat: no-repeat; background-size: 100% 100%; }
        .wm-pin { position: absolute; z-index: 2; width: 22px; height: 22px; margin: -11px 0 0 -11px; border: 0; border-radius: 0; background: transparent; box-shadow: none; transform: scale(calc(1 / var(--wm-s, 1))); cursor: pointer; padding: 0; filter: drop-shadow(0 1px 1px rgba(0,0,0,.95)) drop-shadow(0 0 2px rgba(0,0,0,.75)); }
        .wm-pin img { width: 100%; height: 100%; display: block; object-fit: contain; pointer-events: none; user-select: none; -webkit-user-drag: none; }
        .wm-pin.wm-pin-fallback { width: 12px; height: 12px; margin: -6px 0 0 -6px; border-radius: 50%; border: 2px solid #0f172a; box-shadow: 0 0 0 1px rgba(255,255,255,.35); }
        .wm-pin.got { opacity: .5; filter: grayscale(.8) drop-shadow(0 1px 1px rgba(0,0,0,.85)); }
        .wm-pin.got::after { content: ''; position: absolute; right: -4px; bottom: -3px; width: 10px; height: 10px; border-radius: 50%; background: #22c55e; box-shadow: 0 0 0 1px #052e16; }
        .wm-pin.got::before { content: ''; position: absolute; right: -1px; bottom: 0; width: 3px; height: 6px; border: solid #052e16; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); z-index: 1; }
        .wm-wrap.hide-got .wm-pin.got { display: none; }
        .wm-pin.off, .wm-pin.miss { display: none; }
        .wm-pin.sel { outline: 2px solid #fff; outline-offset: 1px; z-index: 2; }
        .wm-pin.unidad { box-shadow: 0 0 0 2px #a855f7, 0 0 8px rgba(168,85,247,.9); border-radius: 50%; }
        .wm-pin.unidad.got { box-shadow: 0 0 0 2px #c084fc; }
        .game-item-card.unidad { border-color: #a855f7; box-shadow: 0 0 0 1px rgba(168,85,247,.45); }
        .unidad-badge { display: inline-flex; align-items: center; margin-left: 6px; padding: 1px 7px; border-radius: 999px; background: #6d28d9; color: #f5f3ff; font-size: 0.68rem; font-weight: 800; letter-spacing: 0.04em; vertical-align: middle; }
        .wm-pop.unidad { border-color: #a855f7; }
        .wm-legend .unidad-key i { background: #a855f7; }
        .wm-pin.hit, .wm-pin.focus { opacity: 1; filter: drop-shadow(0 1px 1px rgba(0,0,0,.95)) drop-shadow(0 0 2px rgba(0,0,0,.75)); z-index: 2; }
        .wm-wrap.hide-got .wm-pin.got.hit, .wm-wrap.hide-got .wm-pin.got.focus, .wm-pin.off.focus { display: block; }
        .wm-pin.focus { animation: wmPulse 1.2s ease-out 3; }
        @keyframes wmPulse { 0% { outline: 2px solid #fff; box-shadow: 0 0 0 0 rgba(250,204,21,.9); } 100% { outline: 2px solid #fff; box-shadow: 0 0 0 22px rgba(250,204,21,0); } }
        .item-code { display: inline-block; margin-left: 4px; padding: 1px 7px; border-radius: 6px; background: #0f172a; border: 1px solid #334155; color: #fbbf24; font: 800 .72rem/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: .04em; vertical-align: middle; user-select: all; }
        .wm-view-btn { margin-top: 8px; padding: 5px 10px; border-radius: 999px; border: 1px solid #334155; background: #0f172a; color: #93c5fd; font-size: .78rem; font-weight: 800; cursor: pointer; }
        .wm-view-btn:hover { background: #1e293b; color: #fff; }
        .wm-bar { position: relative; z-index: 6; min-height: 32px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 10px; overflow: visible; }
        .wm-chip { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 999px; border: 1px solid #334155; background: #0f172a; color: #e2e8f0; font-size: .75rem; font-weight: 800; cursor: pointer; }
        .wm-chip.unidad-key { cursor: default; border-color: #a855f7; color: #e9d5ff; }
        .wm-chip.off { opacity: .4; }
        .wm-chip i { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
        .wm-chip img { width: 14px; height: 14px; }
        .wm-zoom { position: absolute; right: 10px; top: 10px; display: flex; flex-direction: column; gap: 6px; z-index: 3; }
        .wm-zoom button { width: 34px; height: 34px; border-radius: 8px; border: 1px solid #334155; background: rgba(15,23,42,.9); color: #fff; font-weight: 900; font-size: 1rem; cursor: pointer; }
        .wm-pop { position: absolute; left: 10px; bottom: 10px; right: 10px; max-width: 420px; background: rgba(15,23,42,.96); border: 1px solid #334155; border-radius: 10px; padding: 10px 12px; color: #e2e8f0; font-size: .8rem; z-index: 4; }
        .wm-pop b { color: #fff; font-size: .9rem; }
        .wm-pop .wm-pop-x { position: absolute; right: 8px; top: 6px; background: none; border: 0; color: #94a3b8; font-size: 1rem; cursor: pointer; }
        @media (max-width: 700px) {
            .wm-legend { max-height: 38%; overflow: auto; }
            .wm-pop { max-height: 42%; overflow: auto; font-size: .74rem; padding: 8px 10px; }
        }
        .wm-count { margin-left: auto; flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center;
            padding: 5px 14px; border-radius: 999px; border: 1px solid #475569; background: #0b1220; color: #f8fafc;
            font-size: .75rem; font-weight: 800; letter-spacing: .01em; line-height: 1.35; white-space: nowrap;
            box-shadow: 0 1px 0 rgba(0,0,0,.45), inset 0 0 0 1px rgba(255,255,255,.04);
            text-shadow: 0 1px 1px rgba(0,0,0,.85); }
        .tier-row { margin-top: 10px; }
        .tier-box { width: 28px; height: 28px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.22);
            background: #0f172a; color: #94a3b8; font-size: 0.8rem; font-weight: 800; cursor: pointer;
            display: flex; align-items: center; justify-content: center; transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease; }
        .tier-box:hover { border-color: var(--user-theme-accent, #ff5500); }
        .tier-box.filled { background: var(--user-theme-accent, #ff5500); border-color: var(--user-theme-accent, #ff5500); color: #fff; }
        .tier-box.filled.is-current { box-shadow: 0 0 0 2px rgba(255,255,255,0.35) inset; }
        .bonus-star-btn { width: 30px; height: 30px; border-radius: 50%; border: 1px solid rgba(255,255,255,0.22);
            background: #0f172a; color: #475569; font-size: 1.05rem; line-height: 1; cursor: pointer;
            display: flex; align-items: center; justify-content: center; transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease; }
        .bonus-star-btn:hover { border-color: #facc15; color: #facc15; }
        .bonus-star-btn.earned { background: #facc15; border-color: #facc15; color: #1f2937; }
        .ribbon-count-wrap { display: inline-flex; align-items: center; gap: 4px; flex: 0 0 auto; color: #94a3b8; font-weight: 800; }
        .ribbon-count { width: 68px; min-height: 40px; padding: 4px 8px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.18);
            background: #0f172a; color: #fff; font-size: 1rem; font-weight: 800; text-align: center; }
        .ribbon-count:focus { outline: none; border-color: var(--user-theme-accent, #ff5500); }
        .tagged-tally { grid-column: 1 / -1; margin-top: 6px; padding: 10px 12px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.14); background: rgba(15,23,42,0.5); }
        .tagged-tally.tally-ready { border-color: #facc15; background: rgba(250,204,21,0.08); }
        .tagged-tally-head { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.5px; color: #94a3b8; margin-bottom: 6px; }
        .tally-hint { text-transform: none; letter-spacing: normal; display: block; font-size: 0.72rem; color: #64748b; margin-top: 2px; }
        .tagged-tally .ribbon-count-wrap { margin: 4px 0; }
        .tagged-tally-count { min-width: 28px; text-align: center; font-size: 1.1rem; color: #fff; }
        .tally-reset-btn { margin-left: 8px; font-size: 0.72rem; padding: 4px 10px; }
        .tagged-tally-note { font-size: 0.78rem; color: #cbd5e1; margin-top: 4px; }
        .tagged-tally.tally-ready .tagged-tally-note { color: #facc15; font-weight: 700; }
        .mission-detail { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr)); margin-top: 10px; }
        .mission-detail h4 { margin: 0 0 4px; font-size: 0.7rem; letter-spacing: 1px; text-transform: uppercase; color: #94a3b8; }
        .mission-detail p, .mission-detail li { margin: 0; font-size: 0.82rem; line-height: 1.45; color: #e2e8f0; }
        .mission-detail ul { margin: 0; padding-left: 18px; }
        .mission-hero { width: 100%; max-width: 560px; display: block; max-height: 220px; object-fit: cover; border-radius: 10px; margin-bottom: 10px; }
        .game-overview { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
        .game-chip { padding: 6px 12px; border-radius: 999px; background: #1e293b; border: 1px solid rgba(255,255,255,0.12); color: #e2e8f0; font-size: 0.78rem; font-weight: 700; }
        .game-chip.on { border-color: #22c55e; color: #86efac; }
        .res-remaining { font-size: 0.78rem; color: #cbd5e1; margin-bottom: 10px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
        .rank-cost { margin-top: 8px; padding: 8px 10px; border-radius: 8px; background: rgba(15,23,42,0.55); border: 1px solid rgba(255,255,255,0.1); font-size: 0.75rem; }
        .rc-head { color: #cbd5e1; margin-bottom: 5px; }
        .rc-req { color: #fbbf24; }
        .rc-parts { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 6px; }
        .rc-part { padding: 2px 7px; border-radius: 999px; font-weight: 700; }
        .rc-ok { background: rgba(34,197,94,0.15); color: #86efac; }
        .rc-short { background: rgba(239,68,68,0.15); color: #fca5a5; }
        .rc-done { color: #86efac; font-weight: 700; }
        .rc-hint { color: #64748b; font-weight: 400; font-size: 0.7rem; }
        .res-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; }
        .res-box { display: flex; flex-direction: column; gap: 5px; padding: 10px 12px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.14); background: rgba(15,23,42,0.5); }
        .res-name { font-size: 0.78rem; font-weight: 700; color: #fff; }
        .res-input { width: 100%; flex: 0 0 auto; height: auto; min-height: 0; padding: 8px 10px; font-size: 1.05rem; font-weight: 700; text-align: center; }   /* flex: 0 stops the search box's 260px flex size turning into a 260px-tall box inside these columns */
        .res-hint { font-size: 0.68rem; color: #94a3b8; line-height: 1.3; }
        .wl-tier { margin: 10px 0; padding: 10px; border-radius: 12px; border: 1px solid rgba(168,85,247,.45); background: rgba(88,28,135,.18); }
        .wl-tier-h { display: flex; justify-content: space-between; gap: 8px; align-items: baseline; margin-bottom: 8px; }
        .wl-tier-h span { color: #e9d5ff; font-weight: 800; }
        .wl-tier-btn { min-height: 44px; border: 1px solid #a855f7; background: #1e293b; color: #f5f3ff; border-radius: 10px; padding: 8px 12px; font-weight: 800; cursor: pointer; }
        .wl-tier-btn.on { background: #6d28d9; }
        .wl-tier-note { color: #c4b5fd; font-size: .75rem; margin: 8px 0 0; }
        .wl-hud { display: flex; flex-wrap: wrap; gap: 8px; align-items: stretch; }
        .wl-hud-item { flex: 1 1 96px; min-width: 72px; max-width: 160px; display: flex; flex-direction: column; align-items: center; gap: 4px;
            padding: 8px 6px 7px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.14); background: rgba(15,23,42,0.72); }
        .wl-hud-item img { width: 32px; height: 32px; object-fit: contain; display: block; image-rendering: auto; }
        .wl-hud-item .res-input { padding: 6px 4px; font-size: 1rem; background: #0b1220; min-height: 40px; }
        .wl-hud-name { font-size: 0.68rem; font-weight: 700; color: #e2e8f0; text-align: center; line-height: 1.2; }
        .wl-hud-level { margin-bottom: 10px; max-width: 180px; }
        @media (max-width: 900px) {
            .wl-hud-item { flex: 1 1 84px; min-width: 68px; max-width: none; }
            .wl-hud-item img { width: 28px; height: 28px; }
        }
        @media (max-width: 520px) {
            .wl-hud { gap: 6px; }
            .wl-hud-item { flex: 1 1 calc(33.33% - 6px); min-width: 0; padding: 7px 4px 6px; }
            .wl-hud-item .res-input { font-size: 0.92rem; padding: 5px 3px; }
            .wl-hud-name { font-size: 0.62rem; }
        }
        .wallet-meter { font-size: 0.78rem; color: #cbd5e1; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 6px; }
        .wm-num { font-weight: 800; color: #fbbf24; }
        .wm-num.ok { color: #86efac; }
        .wm-meter { flex: 1 1 120px; height: 6px; border-radius: 999px; background: #0f172a; overflow: hidden; min-width: 80px; }
        .wm-meter > span { display: block; height: 100%; background: linear-gradient(90deg, #f59e0b, #22c55e); }
        .harvest-form { display: flex; flex-wrap: wrap; gap: 8px; }
        .hunt-input { flex: 1 1 140px; padding: 8px 10px; min-width: 0; max-width: 100%; box-sizing: border-box; }
        select.hunt-input { text-overflow: ellipsis; }
        .ctl-wrap { overflow-x: auto; }
        .wpn-status { font-size: 0.72rem; color: #f59e0b; margin-top: 2px; }
        .wpn-status.ok { color: #10b981; }
        .col-group-title { color: #fff; font-size: 0.9rem; margin: 14px 0 8px; padding-bottom: 4px; border-bottom: 1px solid rgba(255,255,255,0.08); }
        .step-btn { width: 26px; height: 26px; border-radius: 6px; border: 1px solid #334155; background: #1e293b; color: #fff; font-weight: 900; cursor: pointer; line-height: 1; }
        .step-btn:active { transform: scale(0.94); }
        .unit-lbl { font-size: 0.75rem; color: #94a3b8; font-weight: 800; }
        .medal-count { width: 74px; text-align: center; background: #0f172a; color: #fff; border: 1px solid #334155; border-radius: 6px; padding: 3px 4px; }
        .active-mission-bar { margin-bottom: 10px; }
        .active-mission-btn.on { background: #7c3aed; border-color: #a78bfa; color: #fff; }
        .trophy-link { font-size: 0.75rem; color: #c4b5fd; line-height: 1.5; margin-top: 4px; }
        .mark-all-bar { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
        .loc-photo { width: 100%; max-height: 180px; object-fit: cover; border-radius: 8px; margin-top: 4px; display: block; }
        .friend-marks { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 8px; padding-top: 6px; border-top: 1px dashed rgba(255,255,255,0.1); width: 100%; }
        .fm-chip { display: inline-flex; align-items: center; gap: 3px; border: 2px solid; border-radius: 999px; padding: 1px 6px 1px 1px; font-size: 0.65rem; color: #fff; }
        .fm-chip.fm-not { opacity: 0.45; padding-right: 1px; }
        .fm-chip.fm-not:has(i) { opacity: 0.8; padding-right: 6px; }
        .fm-chip img, .fm-chip b { width: 18px; height: 18px; border-radius: 50%; object-fit: cover; display: inline-flex; align-items: center; justify-content: center; background: #065f46; color: #fff; font-size: 0.55rem; }
        .fm-chip i { font-style: normal; font-weight: 700; }
        .squad-all { margin-top: 6px; }
        .sa-row { display: flex; justify-content: space-between; gap: 8px; font-size: 0.72rem; color: #cbd5e1; padding: 3px 0; border-bottom: 1px solid rgba(255,255,255,0.05); }
        .sa-row a { color: #fff; font-weight: 700; text-decoration: none; }
        .sa-row small { color: #64748b; }
        .squad-card { background: var(--bg-card, #1e293b); border: 1px solid rgba(255,255,255,0.1); border-radius: 10px; padding: 12px; display: flex; align-items: center; gap: 12px; }
        .squad-av { width: 40px; height: 40px; border-radius: 50%; object-fit: cover; flex-shrink: 0; }
        .squad-ini { background: #334155; display: flex; align-items: center; justify-content: center; color: #fff; font-weight: 800; }
        .squad-stats { font-size: 0.75rem; color: #cbd5e1; display: flex; flex-wrap: wrap; gap: 10px; }
        .form-title { color: #fff; font-size: 0.85rem; margin: 12px 0 6px; }
        .form-title:first-child { margin-top: 0; }
        .carry-panel { background: rgba(2,6,23,0.35); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 12px; }
        .carry-head { font-size: 0.85rem; color: #e2e8f0; margin-bottom: 8px; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
        .carry-slots { display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 6px; }
        .carry-slot { min-height: 54px; border: 1px dashed #334155; border-radius: 8px; padding: 6px; font-size: 0.75rem; color: #64748b; display: flex; flex-direction: column; justify-content: center; }
        .carry-slot.filled { border-style: solid; border-color: var(--user-theme-accent, #f97316); color: #fff; background: rgba(249,115,22,0.08); }
        .cs-cat { font-size: 0.62rem; text-transform: uppercase; color: #94a3b8; letter-spacing: 0.04em; }
        .lo-active { outline: 2px solid #10b981; }
        .wslots { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 8px; }
        .wslot { border: 1px solid var(--user-theme-accent, #f97316); background: rgba(249,115,22,0.08); border-radius: 10px; padding: 8px 10px; font-size: 0.8rem; color: #fff; display: flex; flex-direction: column; gap: 2px; }
        .wslot.empty { border-style: dashed; border-color: #334155; background: none; color: #64748b; }
        .wslot small, .ws-sub { color: #94a3b8; font-size: 0.74rem; }
        .pack-btn { background: #1e293b; border: 1px solid #334155; color: #cbd5e1; border-radius: 6px; font-size: 0.7rem; padding: 2px 6px; cursor: pointer; white-space: nowrap; }
        .pack-btn.on { border-color: #10b981; color: #10b981; }
        .carry-slot.filled { cursor: pointer; }
        .lo-slots.over, .game-chip.over { background: #7f1d1d; }
        .storage-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; }
        .stor-group { background: var(--bg-card, #1e293b); border-radius: 10px; padding: 10px; }
        .stor-group h4 { color: #94a3b8; font-size: 0.72rem; text-transform: uppercase; margin-bottom: 6px; }
        .stor-item { display: flex; justify-content: space-between; gap: 6px; font-size: 0.82rem; color: #e2e8f0; padding: 3px 0; }
        .stor-item small { color: #94a3b8; }
        .stor-x { background: none; border: none; color: #64748b; cursor: pointer; }
        .kill-tally { grid-column: 1 / -1; margin-bottom: 10px; font-size: 0.85rem; color: #cbd5e1; }
        .kt-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
        .ts-frame { position: relative; aspect-ratio: 16 / 9; max-height: 420px; width: 100%; border-radius: 12px; overflow: hidden; background: #020617; margin-bottom: 8px; }
        .ts-slide { position: absolute; inset: 0; opacity: 0; transition: opacity 0.6s ease; cursor: pointer; }
        .ts-slide.active { opacity: 1; z-index: 1; }
        .ts-slide img { width: 100%; height: 100%; object-fit: cover; }
        .ts-cap { position: absolute; left: 0; right: 0; bottom: 0; padding: 10px 14px; background: linear-gradient(transparent, rgba(2,6,23,0.9)); color: #fff; font-size: 0.9rem; }
        .ts-cap span { color: #facc15; }
        .ts-nav { position: absolute; top: 50%; transform: translateY(-50%); z-index: 2; background: rgba(2,6,23,0.6); color: #fff; border: none; width: 36px; height: 36px; border-radius: 50%; font-size: 1.4rem; cursor: pointer; }
        .ts-prev { left: 8px; } .ts-next { right: 8px; }
        .ts-dots { display: flex; justify-content: center; gap: 6px; margin-bottom: 12px; }
        .ts-dot { width: 8px; height: 8px; border-radius: 50%; border: none; background: #475569; cursor: pointer; padding: 0; }
        .ts-dot.active { background: var(--user-theme-accent, #f97316); }
        .ts-empty { color: #94a3b8; font-size: 0.85rem; margin-bottom: 10px; }
        .trophy-room-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 10px; }
        .trophy-tile { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 8px; border-radius: 10px; background: var(--bg-card, #1e293b); border: 1px solid rgba(255,255,255,0.08); color: #fff; cursor: pointer; text-align: center; }
        .trophy-tile img, .tt-nophoto { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 8px; background: #0f172a; display: flex; align-items: center; justify-content: center; font-size: 2rem; }
        .tt-name { font-size: 0.82rem; font-weight: 700; } .tt-stars { color: #facc15; font-size: 0.8rem; } .tt-score { font-size: 0.72rem; color: #94a3b8; }
        .tm-overlay { position: fixed; inset: 0; z-index: 9999; background: rgba(2,6,23,0.8); display: flex; align-items: center; justify-content: center; padding: 16px; }
        .tm-card { position: relative; width: min(560px, 100%); max-height: 92vh; overflow-y: auto; background: #131d31; border: 1px solid rgba(255,255,255,0.12); border-radius: 14px; padding: 16px; color: #e2e8f0; }
        .tm-close { position: absolute; top: 10px; right: 10px; z-index: 2; background: rgba(2,6,23,0.7); color: #fff; border: none; width: 32px; height: 32px; border-radius: 50%; cursor: pointer; }
        .tm-photo { width: 100%; max-height: 340px; object-fit: cover; border-radius: 10px; background: #0f172a; }
        .tm-nophoto { height: 140px; display: flex; align-items: center; justify-content: center; color: #64748b; }
        .tm-card h3 { color: #fff; margin: 10px 0 2px; }
        .tm-stars { color: #facc15; font-size: 1.1rem; margin-bottom: 8px; }
        .tm-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px 12px; font-size: 0.82rem; }
        .tm-grid div { display: flex; justify-content: space-between; gap: 8px; border-bottom: 1px solid rgba(255,255,255,0.06); padding: 4px 0; }
        .tm-grid span { color: #94a3b8; }
        .tm-notes { margin-top: 8px; font-size: 0.82rem; color: #cbd5e1; }
        .tm-upload { display: inline-block; margin-top: 12px; cursor: pointer; }
        .guide-sec { padding: 12px 0; border-bottom: 1px solid rgba(255,255,255,0.06); color: #cbd5e1; font-size: 0.85rem; line-height: 1.5; }
        .guide-sec h3 { color: #fff; font-size: 1rem; margin-bottom: 6px; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
        .guide-sec ul { margin: 6px 0 8px 18px; } .guide-sec li { margin: 3px 0; }
        .guide-src { font-size: 0.7rem; color: #64748b; margin-top: 6px; }
        .ctl-table { width: 100%; border-collapse: collapse; font-size: 0.82rem; color: #e2e8f0; }
        .ctl-table th { text-align: left; color: #94a3b8; font-weight: 600; padding: 8px; border-bottom: 1px solid rgba(255,255,255,0.12); }
        .ctl-table td { padding: 8px; border-bottom: 1px solid rgba(255,255,255,0.06); vertical-align: top; }
        .ctl-table kbd { display: inline-block; background: #1e293b; border: 1px solid #334155; border-radius: 6px; padding: 2px 7px; font-family: inherit; font-size: 0.78rem; color: #fff; }
        .ctl-how { display: block; font-size: 0.7rem; color: #64748b; margin-top: 2px; }
        .hunt-2col { display: grid; grid-template-columns: minmax(280px, 420px) 1fr; gap: 16px; align-items: start; }
        @media (max-width: 900px) { .hunt-2col { grid-template-columns: 1fr; } }
        .hunt-form-col { background: rgba(2,6,23,0.35); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 12px; }
        .hunt-card-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; max-height: 760px; overflow-y: auto; }
        .hunt-card { display: flex; flex-direction: column; gap: 6px; }
        .hunt-photo { width: 100%; max-height: 200px; object-fit: cover; border-radius: 8px; background: #0f172a; }
        .hunt-photo-empty { height: 80px; display: flex; align-items: center; justify-content: center; color: #64748b; font-size: 0.75rem; }
        .hunt-check, .hunt-file { display: inline-flex; align-items: center; gap: 6px; font-size: 0.8rem; color: #cbd5e1; flex: 1 1 140px; }
        .hunt-file input { max-width: 100%; color: #cbd5e1; font-size: 0.75rem; }
    `;
    document.head.appendChild(style);
}

function humanize(key) {
    return String(key || '')
        .replace(/_/g, ' ')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/\b\w/g, c => c.toUpperCase())
        .trim();
}

const COLLECTIBLE_LABELS = {
    personal_letters: '✉️ Personal Letter',
    classified_documents: '📜 Classified Document',
    hidden_items: '🏷️ Hidden Item',
    stone_eagles: '🦅 Stone Eagle',
    workbenches: '⚙️ Workbench',
    letters_to_home: '✉️ Letter to Home',
    letters_from_home: '📬 Letter from Home',
    last_letters: '🕯️ Last Letter',
    misc_documents: '📜 Document',
    sniper_reports: '🎯 Sniper Report',
    duty_rosters: '📋 Duty Roster'
};

const COLLECTIBLE_PLURALS = { letters_to_home: '✉️ Letters to Home', letters_from_home: '📬 Letters from Home' };

function stripCollectibleEmoji(label) {
    return String(label || '').replace(/^[^\p{L}\p{N}]+/u, '').trim();
}
// Full category name for the Collectibles summary card. Prefer the game's own
// title/quest_name when it matches the group; never chop to the first word.
function collectibleGroupLabel(g, data) {
    const key = String(g || 'other');
    if (key === 'workbenches') return 'Workbenches';
    if (COLLECTIBLE_PLURALS[key]) return stripCollectibleEmoji(COLLECTIBLE_PLURALS[key]) || COLLECTIBLE_PLURALS[key];
    if (COLLECTIBLE_LABELS[key]) {
        const base = stripCollectibleEmoji(COLLECTIBLE_LABELS[key]) || String(COLLECTIBLE_LABELS[key]);
        return /s$/i.test(base) ? base : `${base}s`;
    }
    const meta = (data && data.collectibles && typeof data.collectibles === 'object' && data.collectibles[key]) || {};
    if (!meta.title && !meta.quest_name && /\s/.test(key)) return key;
    const title = String(meta.title || '').trim();
    if (title) return title;
    const human = humanize(key);
    const quest = String(meta.quest_name || '').trim();
    if (quest) {
        const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '');
        const qn = norm(quest), hn = norm(human), kn = norm(key);
        const smashed = !/[_ ]/.test(key) && /\s/.test(quest);
        const subseq = (needle, hay) => { let i = 0; for (const ch of hay) if (ch === needle[i]) i++; return i === needle.length; };
        if (qn && (qn === hn || qn === kn || (hn && qn.includes(hn)) || (kn && qn.includes(kn)) || (smashed && kn && subseq(kn, qn)))) return quest;
    }
    return human || 'Other';
}
// Timestamp of an item in its guide video as m:ss ('' when it has none).
function vidAt(it) {
    if (!it || !it.video_url || it.video_time === undefined || it.video_time === null || it.video_time === '') return '';
    if (typeof it.video_time === 'string') return it.video_time;
    const n = Math.max(0, Math.floor(Number(it.video_time) || 0));
    return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
}

function categoryHeaderHtml(titleHtml) {
    return `<div class="category-header" onclick="this.parentElement.classList.toggle('section-collapsed')"><h2>${titleHtml}</h2><span class="sec-progress"></span><span>▾</span></div>`;
}

function buildFolder(titleHtml, innerHtml) {
    return `
    <section class="category-section section-collapsed">
        ${categoryHeaderHtml(titleHtml)}
        <div class="section-content">${innerHtml}</div>
    </section>`;
}

const WL_CATEGORY_ICONS = {
    kingslayer_files: 'Images/wildlands/icons/kingslayer_file.png',
    weapons_by_province: 'Images/wildlands/icons/weapon_case.png',
    recommended_weapons: 'Images/wildlands/icons/weapon_case.png',
    dlc_weapons: 'Images/wildlands/icons/weapon_case.png',
    accessory_cases: 'Images/wildlands/icons/accessory_case.png',
    bonus_medal_locations: 'Images/wildlands/icons/bonus_medal.png',
    skill_points: 'Images/wildlands/icons/skill_point.png',
    intel: 'Images/wildlands/icons/intel_minor.png',
    major_intel: 'Images/wildlands/icons/intel_major.png',
    collectible_types: 'Images/wildlands/icons/kingslayer_file.png',
    weapon_skills: 'Images/wildlands/icons/skill_weapon.svg',
    drone_skills: 'Images/wildlands/icons/skill_drone.svg',
    item_skills: 'Images/wildlands/icons/skill_item.svg',
    physical_skills: 'Images/wildlands/icons/skill_physical.svg',
    squad_skills: 'Images/wildlands/icons/skill_squad.svg',
    rebel_support_skills: 'Images/wildlands/icons/skill_rebel.svg',
    last_rites: 'Images/wildlands/icons/rally_point.png',
    the_jungle_moved: 'Images/wildlands/icons/rally_point.png',
    store_highlights: 'Images/wildlands/icons/resources.png',
    store_collections: 'Images/wildlands/icons/resources.png',
    store_weapon_packs: 'Images/wildlands/icons/weapon_case.png',
    store_boosters: 'Images/wildlands/icons/resources.png',
    gunsmith: 'Images/wildlands/icons/weapon_case.png',
    story_missions: 'Images/wildlands/icons/rally_point.png',
    world_map: 'Images/wildlands/icons/map.svg',
    resources: 'Images/wildlands/icons/resources.png',
    trophies: 'Images/wildlands/icons/trophy.svg',
    controls: 'Images/wildlands/icons/controls.svg',
    guides: 'Images/wildlands/icons/guide.svg',
    profile: 'Images/wildlands/icons/profile.svg',
    play_better: 'Images/wildlands/icons/skill_weapon.svg'
};
const CATEGORY_FALLBACK_EMOJI = {
    kingslayer_files: '📄', weapons_by_province: '🔫', recommended_weapons: '🔫', dlc_weapons: '🔫',
    accessory_cases: '🧰', bonus_medal_locations: '🏅', skill_points: '⬆️', intel: 'ℹ️', major_intel: '📁',
    collectible_types: '📦', weapon_skills: '🎯', drone_skills: '🛸', item_skills: '🎒', physical_skills: '💪',
    squad_skills: '🤝', rebel_support_skills: '📻', last_rites: '🕯️', the_jungle_moved: '🐆',
    store_highlights: '🛒', store_collections: '🛒', store_weapon_packs: '🛒', store_boosters: '🛒', region: '🗺️',
    trophies: '🏆', controls: '🎮', story_missions: '📖', gunsmith: '🔫', world_map: '🗺️',
    nearby: '📍', resources: '🎒', profile: '🪪', guides: '📘', missions: '📖'
};
function categoryAssetUrl(path) {
    const raw = String(path || '').trim();
    if (!raw) return '';
    if (/^https?:\/\//i.test(raw) || raw.startsWith('data:')) return raw;
    const rel = raw.replace(/^\/+/, '');
    try { return new URL(rel, typeof wmSiteRoot === 'function' ? wmSiteRoot() : '../').href; } catch (e) { return raw.startsWith('/') ? raw : '../' + rel; }
}
function looksLikeCategoryIconUrl(url) {
    const u = String(url || '');
    if (!u) return false;
    if (/\/icons\//i.test(u) || /\/hud-icons\//i.test(u) || /\/map-icons\//i.test(u) || /\/skills\//i.test(u)) return true;
    return /\.(png|webp|svg)(\?|$)/i.test(u) && !/\/provinces\//i.test(u) && !/\/spots\//i.test(u);
}
function firstGroupIconUrl(grp) {
    const items = grp && grp.items ? (Array.isArray(grp.items) ? grp.items : Object.values(grp.items)) : [];
    for (const it of items) {
        if (it && looksLikeCategoryIconUrl(it.image_url)) return it.image_url;
    }
    return '';
}
function inferCategoryKey(sec) {
    if (!sec) return '';
    if (sec.dataset && sec.dataset.catKey) return sec.dataset.catKey;
    if (sec.id === 'wlStoryMissions') return 'story_missions';
    if (sec.id === 'wlGunsmithSection') return 'gunsmith';
    if (sec.id === 'worldMapSection') return 'world_map';
    if (sec.id === 'coordNearbySection') return 'nearby';
    const title = String((sec.querySelector(':scope > .category-header h2') || {}).textContent || '').toLowerCase();
    if (/troph/.test(title)) return 'trophies';
    if (/control/.test(title)) return 'controls';
    if (/story mission|story operation/.test(title)) return 'story_missions';
    if (/gunsmith|my weapons/.test(title)) return 'gunsmith';
    if (/interactive map/.test(title)) return 'world_map';
    if (/resource/.test(title)) return 'resources';
    if (/profile/.test(title)) return 'profile';
    if (/unlock next|play better/.test(title)) return 'play_better';
    if (/guide|how to get|in-game store/.test(title)) return 'guides';
    if (/kingslayer/.test(title)) return 'kingslayer_files';
    if (/accessor/.test(title)) return 'accessory_cases';
    if (/bonus medal/.test(title)) return 'bonus_medal_locations';
    if (/skill point/.test(title) && !/skill$/.test(title)) return 'skill_points';
    if (/drone skill/.test(title)) return 'drone_skills';
    if (/item skill/.test(title)) return 'item_skills';
    if (/physical skill/.test(title)) return 'physical_skills';
    if (/squad skill/.test(title)) return 'squad_skills';
    if (/rebel support/.test(title)) return 'rebel_support_skills';
    if (/weapon skill/.test(title)) return 'weapon_skills';
    if (/dlc weapon/.test(title)) return 'dlc_weapons';
    if (/weapon/.test(title) && !/skill/.test(title)) return 'weapons_by_province';
    if (/major intel/.test(title)) return 'major_intel';
    if (/\bintel\b/.test(title)) return 'intel';
    if (/collectible type/.test(title)) return 'collectible_types';
    if (/last rites/.test(title)) return 'last_rites';
    if (/jungle moved/.test(title)) return 'the_jungle_moved';
    return '';
}
function categoryIconSrc(key, data) {
    const k = String(key || '');
    const wildlands = typeof isWildlandsTracker === 'function' ? isWildlandsTracker() : /wildlands/i.test(String((data && data.gameId) || ''));
    if (wildlands && WL_CATEGORY_ICONS[k]) return categoryAssetUrl(WL_CATEGORY_ICONS[k]);
    const grp = data && data.collectibles && data.collectibles[k];
    if (grp) {
        if (looksLikeCategoryIconUrl(grp.icon || grp.image_url)) return categoryAssetUrl(grp.icon || grp.image_url);
        const fromItem = firstGroupIconUrl(grp);
        if (fromItem) return categoryAssetUrl(fromItem);
    }
    if (k === 'trophies') {
        const trophies = data && data.trophies;
        const list = Array.isArray(trophies) ? trophies : (trophies && typeof trophies === 'object' ? Object.values(trophies) : []);
        const hit = list.find(t => t && looksLikeCategoryIconUrl(t.icon || t.iconUrl));
        if (hit) return categoryAssetUrl(hit.icon || hit.iconUrl);
    }
    return '';
}
function categoryFallbackEmoji(key, title) {
    if (CATEGORY_FALLBACK_EMOJI[key]) return CATEGORY_FALLBACK_EMOJI[key];
    const t = String(title || '').toLowerCase();
    if (/troph/.test(t)) return '🏆';
    if (/control/.test(t)) return '🎮';
    if (/skill/.test(t)) return '⭐';
    if (/weapon/.test(t)) return '🔫';
    if (/intel/.test(t)) return 'ℹ️';
    if (/medal/.test(t)) return '🏅';
    if (/map/.test(t)) return '🗺️';
    return '📦';
}
function categoryIconMarkup(icon) {
    if (icon && icon.src) return `<span class="cat-icon" aria-hidden="true"><img src="${escapeHtml(icon.src)}" alt=""></span>`;
    return `<span class="cat-icon" aria-hidden="true">${escapeHtml((icon && icon.emoji) || '📦')}</span>`;
}
function decorateCategoryIcons(root) {
    const scope = root || document;
    scope.querySelectorAll('.category-section').forEach(sec => {
        if (sec.classList.contains('wl-sm-group')) return;
        const header = sec.querySelector(':scope > .category-header');
        if (!header || header.querySelector(':scope > img')) return;
        const h2 = header.querySelector('h2');
        const rawTitle = String((h2 && (h2.innerText || h2.textContent)) || '');
        const cleaned = typeof stripCollectibleEmoji === 'function' ? (stripCollectibleEmoji(rawTitle) || rawTitle) : rawTitle;
        if (h2 && cleaned && cleaned !== rawTitle) h2.textContent = cleaned;
        if (cleaned) sec.dataset.catTitle = cleaned;
        const key = inferCategoryKey(sec);
        if (key) sec.dataset.catKey = key;
        if (header.querySelector(':scope > .cat-icon')) return;
        const data = (typeof appState !== 'undefined' && appState && appState.gameData) || {};
        const src = categoryIconSrc(key, data);
        header.insertAdjacentHTML('afterbegin', categoryIconMarkup(src ? { src } : { emoji: categoryFallbackEmoji(key, cleaned) }));
    });
}
function wrapCategoryCubeGrid(container) {
    if (!container) return;
    [...container.querySelectorAll(':scope > .cat-cube-grid')].forEach(grid => {
        while (grid.firstChild) container.insertBefore(grid.firstChild, grid);
        grid.remove();
    });
    const grid = document.createElement('div');
    grid.className = 'cat-cube-grid';
    [...container.children].forEach(ch => {
        if (ch.classList && ch.classList.contains('uni-search-wrap')) return;
        grid.appendChild(ch);
    });
    container.appendChild(grid);
    decorateCategoryIcons(grid);
}

function gridOf(cards) {
    return cards.length ? `<div class="trophy-grid">${cards.join('')}</div>` : '';
}

// Tier groups: a small gap goes before the first box of each tier after the first.
function tierGapBefore(groups, n) {
    if (!Array.isArray(groups)) return false;
    let edge = 0;
    for (const g of groups.slice(0, -1)) { edge += Number(g.levels) || 0; if (n === edge + 1) return true; }
    return false;
}
// Which tier you are working toward at a given level: before box 3 is ticked it's
// tier 1, from box 3 it's tier 2, from box 6 tier 3 (with 3 levels per tier).
function currentTierGroup(groups, level) {
    let edge = 0;
    for (let i = 0; i < groups.length; i++) { edge += Number(groups[i].levels) || 0; if (level < edge || i === groups.length - 1) return { i, g: groups[i], maxed: level >= edge }; }
    return null;
}
// ---------------------------------------------------------------------------
// World map: a pin for every collectible that has map_x/map_y (0-1 across the map
// picture). Collected pins dim (or hide); tap a pin for details and a tick button.
// ---------------------------------------------------------------------------
const wmState = { s: 1, x: 0, y: 0, hideGot: false, layersOn: null, sel: null, lastQ: '' };
const WM_MAX_ZOOM = 16;
const WM_MAP_ICON_DIR = '/Images/wildlands/map-icons/';
const WM_TILE_DIR = '/Images/wildlands/map-tiles/';
const WM_TILE_SIZE = 480;
const WM_TILE_MAX_Z = 4;
const WM_MAP_CACHE = '20270101d';
function wmIsWildlandsMap(url) {
    return /bolivia_world\.jpg/i.test(String(url || ''));
}
function wmMapImageSrc(url) {
    const src = String(url || '');
    if (!wmIsWildlandsMap(src)) return src;
    return src + (src.includes('?') ? '&' : '?') + 'v=' + WM_MAP_CACHE;
}
function wmTileZoom(renderedMapWidthPx) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const raw = (Number(renderedMapWidthPx) * dpr) / WM_TILE_SIZE;
    if (!(raw > 0)) return 0;
    return Math.min(WM_TILE_MAX_Z, Math.max(0, Math.ceil(Math.log2(raw))));
}
function wmUpdateTiles() {
    const inner = document.getElementById('wmInner');
    const wrap = document.getElementById('wmWrap');
    const box = document.getElementById('wmTiles');
    if (!inner || !wrap || !box) return;
    const W = wrap.clientWidth, H = wrap.clientHeight, s = wmState.s || 1;
    if (!(W > 0) || !(H > 0) || !(s > 0)) return;
    const z = wmTileZoom(W * s);
    const n = 1 << z;
    const innerW = inner.clientWidth || W, innerH = inner.clientHeight || H;
    const visL = -wmState.x / s, visT = -wmState.y / s;
    const visR = (W - wmState.x) / s, visB = (H - wmState.y) / s;
    const tileW = innerW / n, tileH = innerH / n;
    let x0 = Math.floor(visL / tileW) - 1, y0 = Math.floor(visT / tileH) - 1;
    let x1 = Math.floor((visR - 1e-6) / tileW) + 1, y1 = Math.floor((visB - 1e-6) / tileH) + 1;
    x0 = Math.max(0, x0); y0 = Math.max(0, y0);
    x1 = Math.min(n - 1, x1); y1 = Math.min(n - 1, y1);
    const keep = new Set();
    for (let x = x0; x <= x1; x++) {
        for (let y = y0; y <= y1; y++) {
            const key = z + '/' + x + '/' + y;
            keep.add(key);
            let tile = box.querySelector('.wm-tile[data-tile="' + key + '"]');
            if (!tile) {
                tile = document.createElement('div');
                tile.className = 'wm-tile';
                tile.dataset.tile = key;
                tile.style.backgroundImage = 'url("' + WM_TILE_DIR + z + '/' + x + '/' + y + '.webp")';
                box.appendChild(tile);
            }
            // Bleed one screen pixel so tile edges stay covered after the map transform.
            // A raw +1px here would scale with zoom (16px at 16×) and stretch every tile.
            const bleed = 1 / s;
            tile.style.left = (x * tileW) + 'px';
            tile.style.top = (y * tileH) + 'px';
            tile.style.width = (tileW + bleed) + 'px';
            tile.style.height = (tileH + bleed) + 'px';
        }
    }
    box.querySelectorAll('.wm-tile[data-tile]').forEach((tile) => { if (!keep.has(tile.dataset.tile)) tile.remove(); });
}
const WM_MAP_ICONS = {
    bonus_medal_locations: 'bonus-medal.png',
    accessory_cases: 'accessory-case.png',
    gunsmith_scopes: 'accessory-case.png',
    weapons_by_province: 'weapon-case.png',
    skill_points: 'skill-point.png',
    kingslayer_files: 'kingslayer-file.png',
    major_intel: 'major-intel.png',
    intel: 'intel.png'
};
// Unidad camps in Wildlands are purple. F.O.B.s, M.O.B.s, and Observation Posts
// are Unidad even when the card text omits the faction name. Store packs that
// merely mention Unidad vehicles stay unmarked.
function isUnidadSite(it, group) {
    if (!it) return false;
    const g = String(group || '');
    if (/^store_/.test(g)) return false;
    const loc = String(it.location || it.sub || '');
    if (/^in-game store/i.test(loc)) return false;
    // Location is the place. A Kingslayer file named after a Unidad MOB is not
    // itself a Unidad camp unless the pickup sits at that camp.
    const place = [it.location, it.sub].map(x => String(x || '')).join(' \n ');
    const name = [it.name, it.title].map(x => String(x || '')).join(' ');
    const guide = String(it.guide || it.body || '');
    const camp = (s) => /\bunidad\b/i.test(s) || /\bF\.?\s*O\.?\s*B\.?\b/i.test(s) || /\bM\.?\s*O\.?\s*B\.?\b/i.test(s) || /observation\s+post/i.test(s);
    if (camp(place)) return true;
    if (/\bunidad\b.{0,24}(base|camp|outpost|f\.?o\.?b|m\.?o\.?b|observation|hospital|clinic)/i.test(name)) return true;
    if (/unidad.{0,40}(base|camp|outpost|f\.?o\.?b|m\.?o\.?b|observation|hospital|clinic|blacksite|checkpoint)|(base|camp|outpost|f\.?o\.?b|observation\s+post).{0,20}unidad/i.test(guide)) return true;
    return false;
}
function wmMapIconFile(group, label) {
    const key = String(group || '');
    if (WM_MAP_ICONS[key]) return WM_MAP_ICONS[key];
    const s = `${key} ${label || ''}`.toLowerCase();
    if (/bonus[_\s-]*medal/.test(s)) return 'bonus-medal.png';
    if (/accessor|gunsmith|attachment/.test(s)) return 'accessory-case.png';
    if (/weapon/.test(s) && !/skill/.test(s)) return 'weapon-case.png';
    if (/skill[_\s-]*point/.test(s)) return 'skill-point.png';
    if (/kingslayer/.test(s)) return 'kingslayer-file.png';
    if (/major[_\s-]*intel/.test(s)) return 'major-intel.png';
    if (/intel/.test(s)) return 'intel.png';
    return '';
}
function wmLayerMarkHtml(layer) {
    const file = wmMapIconFile(layer && layer.group, layer && layer.label);
    if (file) return `<img src="${WM_MAP_ICON_DIR}${file}" alt="">`;
    return `<i style="background:${escapeHtml((layer && layer.color) || '#fff')}"></i>`;
}
function worldMapHtml(data) {
    const wm = data && data.world_map; if (!wm || !wm.image_url) return '';
    const layers = wm.layers || [];
    if (!wmState.layersOn) { try { wmState.layersOn = JSON.parse(localStorage.getItem('wmLayers') || 'null'); } catch (e) {} }
    if (!wmState.layersOn) wmState.layersOn = Object.fromEntries(layers.map(l => [l.group, true]));
    try { wmState.hideGot = localStorage.getItem('wmHideGot') === '1'; } catch (e) {}
    const pins = [];
    layers.forEach(l => {
        const g = data.collectibles && data.collectibles[l.group]; if (!g) return;
        const file = wmMapIconFile(l.group, l.label);
        toArr(g.items).forEach(it => {
            if (!it || it.map_x == null || it.map_y == null) return;
            const title = escapeHtml((it.region ? it.region + ' · ' : '') + (it.name || ''));
            const pos = `left:${it.map_x * 100}%;top:${it.map_y * 100}%;`;
            const unidad = isUnidadSite(it, l.group) ? ' unidad' : '';
            if (file) {
                pins.push(`<button type="button" class="wm-pin${unidad}" data-g="${escapeHtml(l.group)}" data-id="${escapeHtml(it.id)}" style="${pos}" title="${title}" aria-label="${title}"><img src="${WM_MAP_ICON_DIR}${file}" alt=""></button>`);
            } else {
                pins.push(`<button type="button" class="wm-pin wm-pin-fallback${unidad}" data-g="${escapeHtml(l.group)}" data-id="${escapeHtml(it.id)}" style="${pos}background:${escapeHtml(l.color || '#fff')}" title="${title}" aria-label="${title}"></button>`);
            }
        });
    });
    return `<div class="category-section" id="worldMapSection">
        ${categoryHeaderHtml('🗺️ Interactive Map')}
        <div class="section-content">
            <div class="wm-bar">
                ${layers.map(l => `<button type="button" class="wm-chip${wmState.layersOn[l.group] === false ? ' off' : ''}" data-layer="${escapeHtml(l.group)}">${wmLayerMarkHtml(l)}${escapeHtml(l.label)}</button>`).join('')}
                <span class="wm-chip unidad-key" title="Purple ring marks a Unidad F.O.B., M.O.B., Observation Post, or other Unidad site"><i style="background:#a855f7"></i>Unidad</span>
                <button type="button" class="wm-chip" id="wmGotBtn">${wmState.hideGot ? '👁 Show collected' : '🙈 Hide collected'}</button>
                <span class="wm-count" id="wmCount"></span>
            </div>
            <div class="wm-wrap${wmState.hideGot ? ' hide-got' : ''}" id="wmWrap">
                <div class="wm-inner" id="wmInner"><img src="${escapeHtml(wmMapImageSrc(wm.image_url))}" alt="Map">${wmIsWildlandsMap(wm.image_url) ? '<div class="wm-tiles" id="wmTiles" aria-hidden="true"></div>' : ''}${pins.join('')}</div>
                <div class="wm-legend" id="wmLegend">${layers.map(l => `<div data-layer="${escapeHtml(l.group)}"${wmState.layersOn[l.group] === false ? ' class="off"' : ''}>${wmLayerMarkHtml(l)}${escapeHtml(l.label)}<small data-count="${escapeHtml(l.group)}"></small></div>`).join('')}<div class="unidad-key" style="cursor:default;"><i style="background:#a855f7"></i>Unidad site</div><div style="cursor:default;opacity:.7;"><i style="background:#64748b;opacity:.4"></i>Collected (dimmed)</div></div>
                <div class="wm-zoom"><button type="button" data-z="in">+</button><button type="button" data-z="out">−</button><button type="button" data-z="reset">⟲</button></div>
                <div class="wm-pop" id="wmPop" hidden></div>
            </div>
            <div style="font-size:.7rem;color:#64748b;margin-top:6px;">Drag to move, scroll or pinch to zoom. Bright pins are what you still need; tap one for details. Searching above zooms the map to what matches, and every item has a 📍 View on map button.</div>
        </div></div>`;
}
function wmApply() {
    const inner = document.getElementById('wmInner'), wrap = document.getElementById('wmWrap'); if (!inner || !wrap) return;
    const W = wrap.clientWidth, H = wrap.clientHeight;
    wmState.s = Math.min(WM_MAX_ZOOM, Math.max(1, wmState.s));
    wmState.x = Math.min(0, Math.max(W - W * wmState.s, wmState.x));
    wmState.y = Math.min(0, Math.max(H - H * wmState.s, wmState.y));
    inner.style.transform = `translate(${wmState.x}px,${wmState.y}px) scale(${wmState.s})`;
    inner.style.setProperty('--wm-s', wmState.s);
    wmUpdateTiles();
}
function wmZoomAt(f, cx, cy) {
    const s0 = wmState.s, s1 = Math.min(WM_MAX_ZOOM, Math.max(1, s0 * f));
    wmState.x = cx - (cx - wmState.x) * (s1 / s0); wmState.y = cy - (cy - wmState.y) * (s1 / s0); wmState.s = s1; wmApply();
}
function setupWorldMap(data) {
    const wrap = document.getElementById('wmWrap'); if (!wrap) return;
    const save = () => { try { localStorage.setItem('wmLayers', JSON.stringify(wmState.layersOn)); localStorage.setItem('wmHideGot', wmState.hideGot ? '1' : '0'); } catch (e) {} };
    document.querySelectorAll('.wm-chip[data-layer], #wmLegend [data-layer]').forEach(b => b.onclick = (e) => {
        e.stopPropagation(); const g = b.dataset.layer; wmState.layersOn[g] = wmState.layersOn[g] === false;
        document.querySelectorAll(`.wm-chip[data-layer="${g}"], #wmLegend [data-layer="${g}"]`).forEach(x => x.classList.toggle('off', !wmState.layersOn[g])); save(); updateWorldMap();
    });
    const gotBtn = document.getElementById('wmGotBtn');
    if (gotBtn) gotBtn.onclick = () => { wmState.hideGot = !wmState.hideGot; wrap.classList.toggle('hide-got', wmState.hideGot); gotBtn.textContent = wmState.hideGot ? '👁 Show collected' : '🙈 Hide collected'; save(); updateWorldMap(); };
    wrap.querySelectorAll('.wm-zoom button').forEach(b => b.onclick = (e) => {
        e.stopPropagation(); const r = wrap.getBoundingClientRect();
        if (b.dataset.z === 'reset') { wmState.s = 1; wmState.x = 0; wmState.y = 0; wmApply(); return; }
        wmZoomAt(b.dataset.z === 'in' ? 1.6 : 1 / 1.6, r.width / 2, r.height / 2);
    });
    wrap.addEventListener('wheel', e => { e.preventDefault(); const r = wrap.getBoundingClientRect(); wmZoomAt(e.deltaY < 0 ? 1.25 : 0.8, e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    const pts = new Map(); let moved = 0, pinchD = 0;
    wrap.addEventListener('pointerdown', e => {
        if (e.target.closest('.wm-zoom, .wm-pop, .wm-legend')) return;
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = 0; wrap.classList.add('dragging');
        if (pts.size === 2) { const [a, b] = [...pts.values()]; pinchD = Math.hypot(a.x - b.x, a.y - b.y); }
    });
    wrap.addEventListener('pointermove', e => {
        const p = pts.get(e.pointerId); if (!p) return;
        if (pts.size === 2) {
            pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
            const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y), r = wrap.getBoundingClientRect();
            if (pinchD) wmZoomAt(d / pinchD, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top); pinchD = d; moved += 10; return;
        }
        const dx = e.clientX - p.x, dy = e.clientY - p.y; moved += Math.abs(dx) + Math.abs(dy);
        if (moved > 4 && !wrap.hasPointerCapture(e.pointerId)) { try { wrap.setPointerCapture(e.pointerId); } catch (_) {} }
        wmState.x += dx; wmState.y += dy; pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); wmApply();
    });
    const up = e => { pts.delete(e.pointerId); if (pts.size < 2) pinchD = 0; if (!pts.size) wrap.classList.remove('dragging'); };
    wrap.addEventListener('pointerup', up); wrap.addEventListener('pointercancel', up);
    wrap.addEventListener('click', e => {
        const pin = e.target.closest('.wm-pin'); if (!pin || moved > 6) return;
        wmState.sel = { g: pin.dataset.g, id: pin.dataset.id }; wmShowPop();
    });
    window.addEventListener('resize', wmApply);
    wmApply(); wmAddCardButtons(); updateWorldMap();
}
function wmShowPop() {
    const pop = document.getElementById('wmPop'); if (!pop) return;
    document.querySelectorAll('.wm-pin.sel').forEach(p => p.classList.remove('sel'));
    if (!wmState.sel) { pop.hidden = true; return; }
    const { g, id } = wmState.sel;
    const it = appState.collectibles[g]?.items?.[id]; if (!it) { pop.hidden = true; return; }
    const pin = document.querySelector(`.wm-pin[data-g="${CSS.escape(g)}"][data-id="${CSS.escape(id)}"]`); if (pin) pin.classList.add('sel');
    const friends = toArr(appState.friendsProgress).filter(f => f.hasSave && f.done && (f.done.has(id) || (it.bonus_for && f.done.has('bonus:' + it.bonus_for.id)))).map(f => friendBadge(f, '')).join('');
    const unidad = isUnidadSite(it, g);
    pop.classList.toggle('unidad', unidad);
    pop.innerHTML = `<button type="button" class="wm-pop-x" onclick="wmState.sel=null;wmShowPop()">✕</button>
        <div style="font-size:.68rem;color:#94a3b8;font-weight:800;text-transform:uppercase;">${escapeHtml(it.region || '')}${unidad ? ' <span class="unidad-badge">UNIDAD</span>' : ''}</div>
        <b>${escapeHtml(it.name || id)}</b>
        <div style="margin:3px 0 6px;color:#cbd5e1;">${escapeHtml(it.location || '')}</div>
        ${it.guide ? `<div class="wm-pop-guide" style="color:#94a3b8;max-height:5.5em;overflow:auto;">${escapeHtml(it.guide)}</div>` : ''}
        ${friends ? `<div style="margin-top:6px;">${friends}</div>` : ''}
        <button type="button" class="uni-search-btn" style="margin-top:8px;" onclick="appState.toggleItem('${escapeHtml(id)}','collectible','${escapeHtml(g)}'); wmShowPop();">${collectibleIsDone(appState, it) ? '✓ Collected — untick' : '☐ Mark collected'}</button>`;
    pop.hidden = false;
}
window.wmState = wmState; window.wmShowPop = wmShowPop;
// Centre the map on pins (inner coords at scale 1) at zoom s.
function wmCenterOn(px, py, s) {
    const wrap = document.getElementById('wmWrap'); if (!wrap) return;
    wmState.s = s; wmState.x = wrap.clientWidth / 2 - px * s; wmState.y = wrap.clientHeight / 2 - py * s; wmApply();
}
// Height of the sticky site header + search bar, so the map can sit fully below them.
function wmStickyClearance() {
    let bottom = 0;
    [document.querySelector('.site-header'), document.getElementById('ww-topbar'), document.querySelector('.uni-search-wrap')].forEach(el => {
        if (!el) return;
        const cs = window.getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return;
        if (cs.position !== 'sticky' && cs.position !== 'fixed') return;
        const top = parseFloat(cs.top);
        bottom = Math.max(bottom, (Number.isFinite(top) ? top : 0) + el.offsetHeight);
    });
    if (!bottom) bottom = (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ww-bar-h')) || 60) + 72;
    return Math.ceil(bottom + 8);
}
function wmBottomClearance() {
    let extra = 12;
    const bn = document.getElementById('ww-bottom-nav');
    if (bn) {
        const cs = window.getComputedStyle(bn);
        if (cs.display !== 'none' && cs.visibility !== 'hidden' && (cs.position === 'fixed' || cs.position === 'sticky')) {
            extra = Math.max(extra, bn.offsetHeight + 8);
        }
    }
    return extra;
}
// Extra room under a bottom-of-page map so it can sit fully below the sticky search bar.
function wmEnsureMapScrollRoom() {
    const container = document.getElementById('section-container');
    const wrap = document.getElementById('wmWrap');
    if (!container || !wrap) return;
    let pad = document.getElementById('wmScrollPad');
    if (!pad) {
        pad = document.createElement('div');
        pad.id = 'wmScrollPad';
        pad.setAttribute('aria-hidden', 'true');
    }
    if (pad.parentNode !== container || pad !== container.lastElementChild) container.appendChild(pad);
    const need = Math.max(0, Math.ceil(window.innerHeight - wmStickyClearance() - wrap.offsetHeight - wmBottomClearance()));
    pad.style.height = need + 'px';
}
function wmWhenScrollSettled(cb) {
    const start = window.scrollY;
    let last = start, stable = 0, n = 0, moved = false;
    const tick = () => {
        n++;
        const y = window.scrollY;
        if (Math.abs(y - start) > 2) moved = true;
        if (Math.abs(y - last) < 1) stable++;
        else { stable = 0; last = y; }
        if ((moved && stable >= 3) || (!moved && n > 12 && stable >= 3) || n > 60) cb();
        else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
}
function wmRevealFocusedPin(pin) {
    const wrap = document.getElementById('wmWrap'); if (!wrap) return;
    const clearance = wmStickyClearance();
    const wr = wrap.getBoundingClientRect();
    if (wr.top < clearance - 1) window.scrollBy(0, wr.top - clearance);
    if (pin) wmKeepPinClear(pin);
}
// Keep the world map canvas on screen under the sticky search bar (not the nearby card below it).
function wmScrollMapIntoView() {
    const sec = document.getElementById('worldMapSection'), wrap = document.getElementById('wmWrap');
    if (sec) sec.classList.remove('section-collapsed');
    const target = wrap || sec; if (!target) return;
    wmEnsureMapScrollRoom();
    const clearance = wmStickyClearance();
    target.style.scrollMarginTop = clearance + 'px';
    if (sec) sec.style.scrollMarginTop = clearance + 'px';
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
window.wmScrollMapIntoView = wmScrollMapIntoView;
// Pan so the focused pin sits in the open map area, clear of the legend, info popup, and sticky search bar.
function wmKeepPinClear(pin) {
    const wrap = document.getElementById('wmWrap'); if (!wrap || !pin) return;
    const wr = wrap.getBoundingClientRect();
    const pr = pin.getBoundingClientRect();
    if (!pr.width || !pr.height) return;
    let topLimit = Math.max(wr.top + 14, wmStickyClearance() + 8), botLimit = wr.bottom - 14, leftLimit = wr.left + 14, rightLimit = wr.right - 14;
    const bn = document.getElementById('ww-bottom-nav');
    if (bn) {
        const br = bn.getBoundingClientRect();
        if (br.height && br.top < window.innerHeight) botLimit = Math.min(botLimit, br.top - 12);
    }
    const legend = document.getElementById('wmLegend');
    if (legend) {
        const lr = legend.getBoundingClientRect();
        if (pr.left < lr.right + 8 && pr.right > lr.left - 8) topLimit = Math.max(topLimit, lr.bottom + 12);
        if (pr.top < lr.bottom + 8 && pr.bottom > lr.top - 8) leftLimit = Math.max(leftLimit, lr.right + 12);
    }
    const pop = document.getElementById('wmPop');
    if (pop && !pop.hidden) {
        const por = pop.getBoundingClientRect();
        if (pr.left < por.right + 8 && pr.right > por.left - 8) botLimit = Math.min(botLimit, por.top - 12);
        // A full-width phone popup can only be cleared by panning the pin above it.
        if (por.width < wr.width * 0.7 && pr.top < por.bottom + 8 && pr.bottom > por.top - 8) rightLimit = Math.min(rightLimit, por.left - 12);
    }
    let dx = 0, dy = 0;
    if (pr.bottom > botLimit) dy = botLimit - pr.bottom;
    else if (pr.top < topLimit) dy = topLimit - pr.top;
    if (pr.left < leftLimit) dx = leftLimit - pr.left;
    else if (pr.right > rightLimit) dx = rightLimit - pr.right;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) { wmState.x += dx; wmState.y += dy; wmApply(); }
}
// "📍 View on map" on an item: open the map, zoom in on that pin, select it and make it pulse.
function wmFocus(g, id) {
    const sec = document.getElementById('worldMapSection'), wrap = document.getElementById('wmWrap'); if (!sec || !wrap) return;
    sec.classList.remove('section-collapsed');
    const pin = document.querySelector(`.wm-pin[data-g="${CSS.escape(g)}"][data-id="${CSS.escape(id)}"]`); if (!pin) return;
    document.querySelectorAll('.wm-pin.focus').forEach(p => p.classList.remove('focus'));
    pin.classList.remove('miss'); void pin.offsetWidth; pin.classList.add('focus');
    wmScrollMapIntoView();
    requestAnimationFrame(() => {
        wmCenterOn(pin.offsetLeft, pin.offsetTop, Math.max(wmState.s, 6));
        wmState.sel = { g, id }; wmShowPop();
        requestAnimationFrame(() => wmKeepPinClear(pin));
        wmWhenScrollSettled(() => wmRevealFocusedPin(pin));
    });
}
window.wmFocus = wmFocus;
// Add a "View on map" button to every item card that has a pin.
function wmAddCardButtons() {
    const have = new Set([...document.querySelectorAll('#wmInner .wm-pin')].map(p => p.dataset.g + '|' + p.dataset.id));
    document.querySelectorAll('#section-container .game-item-card[data-group][data-id]').forEach(card => {
        const g = card.getAttribute('data-group'), id = card.getAttribute('data-id');
        if (!have.has(g + '|' + id) || card.querySelector('.wm-view-btn')) return;
        const b = document.createElement('button'); b.type = 'button'; b.className = 'wm-view-btn'; b.textContent = '📍 View on map';
        b.onclick = (e) => { e.stopPropagation(); wmFocus(g, id); };
        card.appendChild(b);
    });
}
// After a search, zoom the map to fit what matched (only when the search text changes).
function wmFitPins(pins) {
    const wrap = document.getElementById('wmWrap'); if (!wrap || !pins.length) return;
    const xs = pins.map(p => p.offsetLeft), ys = pins.map(p => p.offsetTop);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const W = wrap.clientWidth, H = wrap.clientHeight, pad = 0.15;
    const s = Math.min(6, Math.max(1, Math.min(W / Math.max(maxX - minX + W * pad, 1), H / Math.max(maxY - minY + H * pad, 1))));
    wmCenterOn((minX + maxX) / 2, (minY + maxY) / 2, s);
}
function updateWorldMap() {
    const inner = document.getElementById('wmInner'); if (!inner) return;
    const q = ((document.getElementById('universalSearchInput') || {}).value || '').trim().toLowerCase();
    const shown = q ? new Set([...document.querySelectorAll('#section-container .game-item-card:not(.search-hidden)')].map(c => (c.getAttribute('data-group') || '') + '|' + c.getAttribute('data-id'))) : null;
    let need = 0, got = 0; const per = {};
    inner.querySelectorAll('.wm-pin').forEach(p => {
        const g = p.dataset.g, id = p.dataset.id, it = appState.collectibles[g]?.items?.[id];
        const has = collectibleIsDone(appState, it);
        p.classList.toggle('got', has);
        p.classList.toggle('off', wmState.layersOn && wmState.layersOn[g] === false);
        p.classList.toggle('miss', !!shown && !shown.has(g + '|' + id));
        p.classList.toggle('hit', !!shown && shown.has(g + '|' + id));
        if (!p.classList.contains('off') && !p.classList.contains('miss')) { if (has) got++; else need++; }
        const pc = per[g] || (per[g] = [0, 0]); pc[1]++; if (has) pc[0]++;
    });
    document.querySelectorAll('#wmLegend [data-count]').forEach(el => { const c = per[el.dataset.count] || [0, 0]; el.textContent = `${c[0]}/${c[1]}`; });
    const cnt = document.getElementById('wmCount'); if (cnt) cnt.textContent = `${need} still to find · ${got} collected`;
    if (q !== wmState.lastQ) {
        wmState.lastQ = q;
        const hits = [...inner.querySelectorAll('.wm-pin.hit:not(.off)')];
        if (q && hits.length && hits.length <= 40) wmFitPins(hits);
        else if (!q) { wmState.s = 1; wmState.x = 0; wmState.y = 0; wmApply(); }
    }
    wmAddCardButtons();
    if (wmState.sel) wmShowPop();
}
function buildItemCard(o) {
    const coordBits = (o.lat != null && o.long != null) ? `${o.lat} ${o.long}` : '';
    const search = [o.code, o.code ? String(o.code).replace(/-/g, '') : '', o.title, o.sub, o.body, o.badge, o.ctx, o.type, coordBits].filter(Boolean).join(' ').toLowerCase();
    const img = o.img ? toSecureUrl(o.img) : '';
    const groupAttr = (o.group ? ` data-group="${escapeHtml(o.group)}"` : '') + (o.bonusFor ? ` data-bonus-for="${escapeHtml(o.bonusFor)}"` : '');
    const coordAttr = (o.lat != null && o.long != null && Number.isFinite(Number(o.lat)) && Number.isFinite(Number(o.long)))
        ? ` data-lat="${Number(o.lat)}" data-long="${Number(o.long)}"` : '';
    const groupArg = o.group ? `, '${escapeHtml(o.group)}'` : '';
    const locPhotos = locPhotoUrls(o);
    const hasMore = !!(o.body || locPhotos.length || o.link);
    // Tier boxes: a row of N clickable boxes (skills with 2-3 ranks, tech upgrades
    // with multiple levels, etc.) — click box N to set your current rank directly,
    // rather than stepping one at a time. Boxes start unfilled; applyStateToUI's
    // sync loop fills in boxes <= the saved level once progress loads.
    // More than 4 boxes don't fit beside the title, so they get their own row.
    const wideTiers = Number(o.levelGoal) > 4;
    const tierBoxesHtml = o.levelGoal
        ? `<div class="tier-box-wrap" data-tier-id="${escapeHtml(o.id)}" data-tier-group="${escapeHtml(o.group || '')}" title="Click a box to set your current rank">
            ${Array.from({ length: Number(o.levelGoal) || 0 }, (_, i) => i + 1).map(n =>
                `${tierGapBefore(o.tierGroups, n) ? '<span class="tier-gap"></span>' : ''}<button type="button" class="tier-box" data-tier="${n}" aria-label="Set rank ${n}" onclick="appState.toggleTechLevel('${escapeHtml(o.id)}', '${escapeHtml(o.group || '')}', ${n})">${n}</button>`
                // Clicking the already-active top box deselects down one rank; clicking any
                // other box jumps straight to that rank. See appState.toggleTechLevel below.
            ).join('')}
           </div>`
        : '';
    // Bonus medal: a separate star toggle for a one-off perk tied to this skill
    // (e.g. the Drone's range bonus medal) — independent of the rank boxes above.
    const bonusHtml = o.bonus
        ? `<button type="button" class="bonus-star-btn" data-bonus-id="${escapeHtml(o.id)}" data-bonus-group="${escapeHtml(o.group || '')}" title="${escapeHtml(o.bonus.name || 'Bonus Medal')}: ${escapeHtml(o.bonus.desc || '')}" onclick="appState.toggleBonus('${escapeHtml(o.id)}', '${escapeHtml(o.group || '')}')">★</button>`
        : '';
    const unidad = isUnidadSite(o, o.group);
    return `
    <div class="trophy-card game-item-card${o.type === 'trophy' && hasMore ? ' more-open' : ''}${unidad ? ' unidad' : ''}" data-id="${escapeHtml(o.id)}" data-type="${o.type}"${groupAttr}${coordAttr}${unidad ? ' data-unidad="1"' : ''}${o.unit ? ` data-unit="${escapeHtml(o.unit)}" data-goal="${Number(o.progressGoal) || 0}"` : ''} data-search="${escapeHtml(search)}">
        <div style="display:flex; justify-content:space-between; align-items:flex-start;">
            <div class="${hasMore ? 'card-more-toggle' : ''}" style="display:flex; gap:10px; align-items:center; min-width:0; flex:1 1 auto; ${hasMore ? 'cursor:pointer;' : ''}"${hasMore ? ` onclick="this.closest('.game-item-card').classList.toggle('more-open')"` : ''}>
                ${img ? `<img src="${img}" alt="" loading="lazy" style="${o.wideImg ? 'width:96px; height:40px; object-fit:contain; background:#0f172a;' : 'width:40px; height:40px; object-fit:cover;'} border-radius:6px; flex:0 0 auto;" onerror="this.style.display='none'">` : ''}
                <div style="min-width:0;">
                    <span class="trophy-rank ${o.badgeClass || 'rank-bronze'}">${escapeHtml(o.badge || '')}</span>${o.code ? ` <span class="item-code" title="Type this code in search to jump to it">${escapeHtml(o.code)}</span>` : ''}
                    <h3 style="color:#fff; font-size:0.95rem; margin-top:4px;">${escapeHtml(o.title || '')}${unidad ? ' <span class="unidad-badge">UNIDAD</span>' : ''}${hasMore ? ' <span class="card-chevron">▾</span>' : ''}<span class="coord-near" hidden></span></h3>
                    ${o.sub ? `<div class="card-sub" style="font-size:0.75rem; color:#94a3b8;">${escapeHtml(o.sub)}</div>` : ''}
                </div>
            </div>
            <div style="display:flex; gap:8px; align-items:center; flex:0 0 auto;">
            ${o.counter
                ? `<div class="ribbon-count-wrap" title="Times earned"><button type="button" class="step-btn" aria-label="Take one away" onclick="appState.stepRibbon('${escapeHtml(o.id)}', -1)">−</button><span>×</span><input type="number" min="0" step="1" inputmode="numeric" class="ribbon-count" value="0" aria-label="Times earned: ${escapeHtml(o.title || '')}" onchange="appState.setRibbonCount('${escapeHtml(o.id)}', this.value)"><button type="button" class="step-btn" aria-label="Add one" onclick="appState.stepRibbon('${escapeHtml(o.id)}', 1)">+</button></div>`
                : o.levelGoal && !wideTiers
                ? tierBoxesHtml
                : o.levelGoal
                ? ''
                : o.progressGoal
                ? `<div class="ribbon-count-wrap medal-progress-wrap" title="Progress"><button type="button" class="step-btn" aria-label="Take one away" onclick="appState.stepMedal('${escapeHtml(o.id)}', -1)">−</button><input type="number" min="0" step="1" inputmode="numeric" class="medal-count" value="0" ${o.unit ? `placeholder="${escapeHtml(o.unit)}" title="Type your longest shot in meters"` : ''} aria-label="${o.unit ? 'Your longest shot (meters)' : 'Progress'}: ${escapeHtml(o.title || '')}" onchange="appState.setMedalProgress('${escapeHtml(o.id)}', this.value)">${o.unit ? `<span class="unit-lbl">${escapeHtml(o.unit)}</span>` : ''}<button type="button" class="step-btn" aria-label="Add one" onclick="appState.stepMedal('${escapeHtml(o.id)}', 1)">+</button></div>`
                : `<button type="button" class="check-btn" onclick="appState.toggleItem('${escapeHtml(o.id)}', '${o.type}'${groupArg})" aria-label="Toggle"></button>`}
            ${bonusHtml}
            </div>
        </div>
        ${o.levelGoal && wideTiers ? `<div class="tier-row">${tierBoxesHtml}</div>` : ''}
        ${hasMore ? `<div class="card-more">
        ${o.body ? `<p style="color:var(--text-muted); font-size:0.8rem; line-height:1.4; white-space:pre-line;">${escapeHtml(o.body)}</p>` : ''}
        ${locPhotos.map((src) => `<img src="${escapeHtml(toSecureUrl(src))}" alt="Where to find ${escapeHtml(o.title || '')}" loading="lazy" class="loc-photo" title="Tap to enlarge" onerror="this.remove()">`).join('')}
        ${o.link ? `<a href="${escapeHtml(o.link)}" target="_blank" rel="noopener" style="font-size:0.75rem; font-weight:800; color:var(--user-theme-accent, #ff5500); text-decoration:none;">▶ ${escapeHtml(o.linkLabel || 'Watch')}</a>` : ''}
        </div>` : ''}
        ${o.progressGoal ? `<div class="medal-meter wallet-meter" data-medal="${escapeHtml(o.id)}"></div>` : ''}
        ${o.type === 'trophy' ? `<div class="wallet-meter trophy-psn" data-trophy="${escapeHtml(o.id)}" hidden></div><div class="trophy-link" data-trophy="${escapeHtml(o.id)}" hidden></div>` : ''}
        ${o.price ? `<div class="price-meter wallet-meter" data-price="${Number(o.price) || 0}"></div>` : ''}
        ${o.rankCosts ? `<div class="rank-cost" data-rc-id="${escapeHtml(o.id)}" data-rc-group="${escapeHtml(o.group || '')}"></div>` : ''}
    </div>`;
}

// ---------------------------------------------------------------------------
// Cross-reference engine (every game): reads each PSN trophy's description and
// links it to what the tracker knows — the mission it completes, the mission it
// happens in, the collectible type it counts, the campaign rank, or (hunting
// games) the species/harvest count. Built from the game JSON, no per-game code.
// ---------------------------------------------------------------------------
const COLLECT_WORDS = [
    [/personal letters?/i, 'personal_letters'], [/classified documents?/i, 'classified_documents'],
    [/hidden items?/i, 'hidden_items'], [/dead-?eye targets?|stone eagles?/i, 'stone_eagles'], [/workbench(es)?/i, 'workbenches'],
    [/darts? location/i, 'darts'], [/drink location/i, 'pubs'], [/paste.?up/i, 'paste_ups'],
    [/audio logs?/i, 'audio_logs'], [/\brelics?\b/i, 'relics'], [/tech points?/i, 'tech_points'],
    [/mask box(es)?/i, 'mask_boxes'], [/text files?|data points?/i, 'text_files'],
    [/finding bagley/i, 'bagley_memories'], [/royal treatment/i, 'royal_treatment_mansions'],
    [/unlock all upgrades|all tech upgrades/i, 'tech_upgrades']
];
const xnorm = (t) => String(t || '').replace(/&/g, ' and ').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
let trophyLinkCache = { data: null, links: {} };
function allGameTrophies(data) {
    const out = [...toArr(data.trophies), ...toArr(data.general_trophies), ...Object.values(data.missions || {}).flatMap(m => toArr(m && m.trophies))];
    const seen = new Set(); return out.filter(t => t && t.trophyId !== undefined && !seen.has(String(t.trophyId)) && seen.add(String(t.trophyId)));
}
function trophyLinks(data) {
    if (trophyLinkCache.data === data) return trophyLinkCache.links;
    const links = {};
    const missions = Object.entries(data.missions || {}).filter(([, m]) => m && m.title).map(([k, m]) => [k, m, xnorm(m.title)]).sort((a, b) => b[2].length - a[2].length);
    allGameTrophies(data).forEach(t => {
        const d = xnorm(t.description || t.detail);
        const L = {};
        for (const [k, m, title] of missions) {
            if (!title || title.length < 4) continue;
            if (d === `complete ${title}` || d === `complete mission ${m.number} ${title}` || (m.completion_trophy !== undefined && String(m.completion_trophy) === String(t.trophyId))) { L.completes = k; break; }
            if (d.replace(/\bexcluding\b.*$/, '').includes(title)) { L.mission = k; break; }
        }
        if (!L.completes) {
            const mm = d.match(/^complete mission (\d+)$/); if (mm) { const hit = missions.find(([, m]) => String(m.number) === mm[1]); if (hit) L.completes = hit[0]; }
        }
        if (!L.completes && !L.mission) {
            const dx = d.replace(/\bexcluding\b.*$/, '');   // "excluding Mission 1 and Mission 9" is not a location
            const mn = dx.match(/\bmission (\d+)\b/); const byNum = mn && missions.find(([, m]) => String(m.number) === mn[1]);
            const byRegion = !byNum && missions.find(([, m]) => m.region && xnorm(m.region).length > 4 && dx.includes(xnorm(m.region)));
            if (byNum) L.mission = byNum[0]; else if (byRegion) L.mission = byRegion[0];
        }
        if (!L.completes && !L.mission) { const own = missions.find(([, m]) => toArr(m.trophies).some(x => x && String(x.trophyId) === String(t.trophyId))); if (own) L.mission = own[0]; }
        for (const [k, m] of missions) {
            const ob = toArr(m.primary_objectives).find(o => o && typeof o === 'object' && [].concat(o.trophy !== undefined ? o.trophy : []).map(String).includes(String(t.trophyId)));
            if (ob) { L.objective = ob.text; L.mission = L.mission || k; break; }
        }
        const raw = String(t.description || '');
        for (const [re, cat] of COLLECT_WORDS) { if (re.test(raw) && /collect|destroy|interact|find|complete|drink|play|unlock/i.test(raw)) { L.collect = cat; const n = raw.replace(/,/g, '').match(/\d+/); if (n) L.collectTarget = Number(n[0]); break; } }
        const rk = raw.match(/reach rank (\d+)/i); if (rk) L.rank = Number(rk[1]);
        if (Array.isArray(data.species)) {
            const sp = data.species.find(x => x && x.name && d.includes(xnorm(x.name)));
            if (sp) L.species = sp.name;
            if (/harvest|hunt|kill/i.test(raw) && /\d/.test(raw)) { const n = raw.replace(/,/g, '').match(/\d+/); L.harvestTarget = Number(n[0]); }
        }
        if (Object.keys(L).length) links[String(t.trophyId)] = L;
    });
    trophyLinkCache = { data, links };
    return links;
}
function collectibleCount(cat) {
    let got = 0, total = 0;
    Object.entries(appState.collectibles || {}).forEach(([g, grp]) => {
        if (g !== cat && !g.endsWith('__' + cat)) return;
        Object.values((grp && grp.items) || {}).forEach(it => { total++; if (collectibleIsDone(appState, it)) got++; });
    });
    return { got, total };
}
// Objectives can be plain text or { text, trophy, medal, tip }: linked ones show the trophy/medal and whether it's earned.
function objectiveHtml(o) {
    if (!o || typeof o !== 'object') return escapeHtml(o);
    const data = appState.gameData || {};
    const chips = [];
    [].concat(o.trophy !== undefined ? o.trophy : []).forEach(tid => {
        const t = allGameTrophies(data).find(x => String(x.trophyId) === String(tid));
        const st = appState.trophies[`trophy_${appState.gameId}_${tid}`];
        if (t) chips.push(`🏆 ${escapeHtml(t.name)}${st && st.earned ? ' ✓' : ''}`);
    });
    [].concat(o.medal !== undefined ? o.medal : []).forEach(mid => {
        const md = medalDef(mid); const st = appState.medals[mid];
        if (md) chips.push(`🏅 ${escapeHtml(md.name)}${st && st.earned ? ' ✓' : ''}`);
    });
    return `${escapeHtml(o.text || '')}${o.tip ? `<br><small style="color:#94a3b8;">${escapeHtml(o.tip)}</small>` : ''}${chips.length ? `<br><small class="obj-links">${chips.join(' · ')}</small>` : ''}${o.location_image_url ? `<br><img src="${escapeHtml(toSecureUrl(o.location_image_url))}" class="loc-photo" style="max-width:420px" loading="lazy" alt="">` : ''}`;
}
function trophyLinkHtml(id) {
    const data = appState.gameData || {}; const L = trophyLinks(data)[String(id)]; if (!L) return '';
    const parts = [];
    const mt = (k) => { const m = data.missions && data.missions[k]; return m ? `Mission ${m.number || ''} ${m.title || ''}`.replace(/\s+/g, ' ').trim() : k; };
    if (L.completes) parts.push(`🔗 Completes ${escapeHtml(mt(L.completes))}${appState.missions[L.completes]?.completed ? ' ✓' : ''}`);
    if (L.mission) parts.push(`📍 Happens in ${escapeHtml(mt(L.mission))}`);
    if (L.objective) parts.push(`🎯 Main objective: ${escapeHtml(String(L.objective).split(' — ')[0])}`);
    { const t = allGameTrophies(data).find(x => String(x.trophyId) === String(id)); const md = t && sameNameMedal(t); if (md) parts.push(`🏅 Same as medal ${escapeHtml(md.name)}${appState.medals[md.id]?.earned ? ' ✓' : ''}`); }
    if (L.collect) { const c = collectibleCount(L.collect); parts.push(`🗂️ Tracker: ${c.got}/${L.collectTarget || c.total} ${escapeHtml(humanize(L.collect).toLowerCase())}${c.total && L.collectTarget && c.total !== L.collectTarget ? ` (${c.total} listed)` : ''}`); }
    if (L.rank && appState.campaignRank) parts.push(`🎖️ Your rank: ${appState.campaignRank}/${L.rank}`);
    if (L.species) { const n = toArr(appState.harvestLog).filter(h => xnorm(h.species) === xnorm(L.species)).length; parts.push(`🦌 ${escapeHtml(L.species)} harvested: ${n}`); }
    else if (L.harvestTarget && Array.isArray(data.species)) parts.push(`🦌 Kills logged: ${toArr(appState.harvestLog).length}/${L.harvestTarget}`);
    return parts.join('<br>');
}

// Medals and PSN trophies with the same name (or "psn_trophy" in the JSON) are the same goal.
function psnTrophyForMedal(md) {
    const data = appState.gameData || {};
    const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
    const all = [...toArr(data.general_trophies), ...toArr(data.trophies), ...Object.values(data.missions || {}).flatMap(x => toArr(x && x.trophies))];
    if (md.psn_trophy !== undefined) return all.find(x => String(x.trophyId) === String(md.psn_trophy)) || null;
    return all.find(x => norm(x.name) === norm(md.name)) || null;
}
function sameNameMedal(t) {
    const want = String(t.trophyId);
    let hit = null;
    const walk = (o) => { if (hit || !o || typeof o !== 'object') return; if (Array.isArray(o)) { o.forEach(walk); return; } if (typeof o.id === 'string' && /^med_/.test(o.id)) { const lt = psnTrophyForMedal(o); if (lt && String(lt.trophyId) === want) hit = o; return; } Object.values(o).forEach(walk); };
    const d = appState.gameData || {}; walk(d.missions); walk(d.medals);
    return hit;
}
function medalCard(m, ctx) {
    const tierClass = { bronze: 'rank-bronze', silver: 'rank-silver', gold: 'rank-gold' }[m.goal_tier] || 'rank-silver';
    const parts = [];
    if (m.unit === 'm') parts.push(`Goal: ${m.goal} m — type your longest shot from the mission screen (it can be more than the goal)`);
    else { if (m.goal !== undefined && m.goal !== null) parts.push(`Goal: ${m.goal}`); if (m.distance_m) parts.push(`Distance: ${m.distance_m} m`); }
    const tiers = m.tier_goals ? Object.values(m.tier_goals).filter(Number) : [];
    const linkedTrophy = psnTrophyForMedal(m);
    const progressGoal = Number(m.goal) > 1 || tiers.length || m.psn_trophy ? (tiers.length ? Math.max(...tiers) : Number(m.goal) || 1) : 0;
    return buildItemCard({
        progressGoal, unit: m.unit,
        id: m.id, type: 'medal', badge: (m.goal_tier || 'Medal'), badgeClass: tierClass,
        title: m.name, sub: m.description, body: [linkedTrophy ? `🔗 Synced with PSN trophy "${linkedTrophy.name}"` : '', m.objective ? `🎯 Main objective: ${m.objective}` : '', parts.join(' | '), m.tip ? `Tip: ${m.tip}` : ''].filter(Boolean).join(' — '), img: m.image_url, ctx: `medal ${ctx || ''}`,
        locImg: m.location_image_url, link: m.map_url || m.video_url, linkLabel: m.map_url ? 'Open on map' : (m.video_url ? 'Watch guide' : '')
    });
}

function ribbonCard(r, ctx) {
    return buildItemCard({
        id: r.id, type: 'ribbon', badge: 'Ribbon', badgeClass: 'rank-silver',
        title: r.name, sub: r.requirement, img: r.image_url, ctx: `ribbon ${ctx || ''}`, counter: true, wideImg: true
    });
}

function trophyCardFor(tKey, ctx) {
    const t = appState.trophies[tKey];
    if (!t) return '';
    const tType = (t.rank || 'Bronze').toUpperCase();
    let badgeClass = 'rank-bronze';
    if (tType.includes('PLATINUM')) badgeClass = 'rank-platinum';
    else if (tType.includes('GOLD')) badgeClass = 'rank-gold';
    else if (tType.includes('SILVER')) badgeClass = 'rank-silver';
    // Pull guide extras (video link, tip) from the game JSON for this trophy.
    const tid = String(t.trophyId ?? tKey.split('_').pop());
    const data = appState.gameData || {};
    const raw = [...toArr(data.trophies), ...toArr(data.general_trophies), ...Object.values(data.missions || {}).flatMap(m => toArr(m && m.trophies))]
        .find(x => x && String(x.trophyId) === tid) || {};
    const bestM = raw.best_mission && data.missions && data.missions[raw.best_mission];
    return buildItemCard({
        id: tKey, type: 'trophy', badge: tType, badgeClass,
        title: t.name, sub: bestM ? `Best done in Mission ${bestM.number}: ${bestM.title}` : '',
        body: [t.description, raw.tip ? `Tip: ${raw.tip}` : ''].filter(Boolean).join(' '), img: t.icon, ctx: `trophy ${ctx || ''}`,
        link: raw.video_url, linkLabel: raw.video_url ? 'Watch guide' : ''
    });
}

function renderTree(node, cardFn, path) {
    if (isLeafList(node)) {
        return gridOf(toArr(node).filter(Boolean).map(it => cardFn(it, path.map(humanize).join(' '))));
    }
    let out = '';
    Object.entries(node || {}).forEach(([k, v]) => {
        const inner = renderTree(v, cardFn, path.concat(k));
        if (inner) out += buildFolder(escapeHtml(humanize(k)), inner);
    });
    return out;
}

function renderMissionBlock(mKey, m, placedTrophyKeys) {
    const mLabel = `Mission ${m.number} ${m.title || ''}`;
    const ctx = `${mLabel} ${m.region || ''}`;

    let inner = `<div class="active-mission-bar"><button type="button" class="uni-search-btn active-mission-btn" data-mission="${escapeHtml(mKey)}" onclick="appState.setActiveMission('${escapeHtml(mKey)}')">📺 Show on stream overlay</button></div>` + gridOf([buildItemCard({
        id: mKey, type: 'mission', badge: m.region || 'Campaign', badgeClass: 'rank-gold',
        title: m.title || mLabel, sub: [`Mission ${m.number}`, m.date].filter(Boolean).join(' · '),
        body: m.walkthrough || '', img: m.image_url, ctx,
        link: m.guide_video && m.guide_video.url, linkLabel: m.guide_video ? `Full guide video (${m.guide_video.creator || 'YouTube'})` : ''
    })]);

    const colCards = [];
    const colGroups = [];
    const COL_ORDER = ['personal_letters', 'classified_documents', 'hidden_items', 'stone_eagles', 'workbenches'];
    Object.entries(m.collectibles || {})
        .sort((a, b) => { const ia = COL_ORDER.indexOf(a[0]), ib = COL_ORDER.indexOf(b[0]); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib); })
        .forEach(([cat, list]) => {
        const groupCards = [];
        toArr(list).forEach(it => {
            if (!it || !it.id) return;
            colCards.push(buildItemCard({
                id: it.id, type: 'collectible', group: `${mKey}__${cat}`,
                badge: COLLECTIBLE_LABELS[cat] || humanize(cat), badgeClass: 'rank-bronze',
                title: it.name, sub: [vidAt(it) ? `🎬 Guide video ${vidAt(it)}` : '', it.location].filter(Boolean).join(' · '),
                body: [it.headline, it.author ? `— ${it.author}` : '', it.summary, it.unlocks ? `Unlocks: ${it.unlocks}` : ''].filter(Boolean).join(' '),
                img: it.image_url, ctx, locImg: it.location_image_url,
                link: it.video_url, linkLabel: vidAt(it) ? `Watch at ${vidAt(it)}` : 'Watch guide'
            }));
            groupCards.push(colCards[colCards.length - 1]);
        });
        if (groupCards.length) colGroups.push(`<h4 class="col-group-title">${escapeHtml(({ workbenches: "⚙️ Workbenches" })[cat] || COLLECTIBLE_PLURALS[cat] || (COLLECTIBLE_LABELS[cat] || humanize(cat)) + "s")} (${groupCards.length})</h4>` + gridOf(groupCards));
    });
    const detail = [];
    if (m.description) detail.push(`<div><h4>Description</h4><p>${escapeHtml(m.description)}</p></div>`);
    if (m.map_image_url) detail.push(`<div><h4>🗺️ Mission Map</h4><img src="${escapeHtml(toSecureUrl(m.map_image_url))}" class="loc-photo" style="max-width:520px" loading="lazy" alt="Mission map" title="Tap to enlarge">${m.map_legend ? `<p style="font-size:0.75rem;color:#94a3b8;">${escapeHtml(m.map_legend)}</p>` : ''}</div>`);
    if (m.interactive_map && m.interactive_map.url) {
        const mc = m.interactive_map.marker_counts || {};
        const tools = [['bolt_cutters', 'Bolt cutters'], ['crowbar', 'Crowbars'], ['satchel_charges', 'Satchel charges'], ['coal_torpedoes', 'Coal torpedoes'], ['keys', 'Keys']].filter(([k]) => mc[k]).map(([k, l]) => `${l} ${mc[k]}`).join(' · ');
        detail.push(`<div><h4>🗺️ Collectible Map</h4><p><a href="${escapeHtml(m.interactive_map.url)}" target="_blank" rel="noopener" class="uni-search-btn" style="display:inline-block;">Open interactive map (${escapeHtml(m.interactive_map.source || 'map')})</a></p>${mc.starting_points ? `<p style="font-size:0.78rem;color:#94a3b8;">Starting points ${mc.starting_points} · Exfil ${mc.exfiltration_points || '?'}${tools ? ` · ${tools}` : ''}</p>` : ''}</div>`);
    }
    if (toArr(m.primary_objectives).length) detail.push(`<div><h4>Main Objectives</h4><ul>${toArr(m.primary_objectives).map(o => `<li>${objectiveHtml(o)}</li>`).join('')}</ul></div>`);
    if (toArr(m.optional_objectives).length) detail.push(`<div><h4>Optional Objectives (${toArr(m.optional_objectives).length})</h4><ul>${toArr(m.optional_objectives).map(o => `<li>${escapeHtml(o)}</li>`).join('')}</ul></div>`);
    if (m.kill_target || (typeof m.kill_challenge === 'string' && m.kill_challenge)) {
        detail.push(`<div><h4>Kill List</h4>${m.kill_target ? `<p><strong>${escapeHtml(m.kill_target)}</strong></p>` : ''}${typeof m.kill_challenge === 'string' && m.kill_challenge ? `<p>Kill challenge: ${escapeHtml(m.kill_challenge)}</p>` : ''}</div>`);
    }
    if (m.enemy_count && typeof m.enemy_count === 'object') {
        const ec = m.enemy_count;
        const target = ec.marked_mastermind_target || 20;
        const n = (appState.taggedTally && appState.taggedTally[mKey]) || 0;
        detail.push(`<div><h4>🎯 Enemy Count</h4>
            <p><strong>${ec.approximate ? '~' : ''}${escapeHtml(ec.base)}</strong> enemies${ec.alarm_bonus ? ` (+${escapeHtml(ec.alarm_bonus)} if an alarm triggers)` : ''}.${ec.notes ? ` ${escapeHtml(ec.notes)}` : ''}</p>
            <div class="tagged-tally${n >= target ? ' tally-ready' : ''}" data-mission="${escapeHtml(mKey)}" data-target="${escapeHtml(target)}">
                <div class="tagged-tally-head">Tagged, not killed <span class="tally-hint">(tracks ${escapeHtml(target)} for Marked Mastermind — repeatable, no limit on times earned)</span></div>
                <div class="ribbon-count-wrap" title="Tagged this attempt">
                    <button type="button" class="step-btn" aria-label="One fewer tagged" onclick="appState.stepTagged('${escapeHtml(mKey)}', -1)">−</button>
                    <span class="tagged-tally-count">${n}</span>
                    <button type="button" class="step-btn" aria-label="One more tagged" onclick="appState.stepTagged('${escapeHtml(mKey)}', 1)">+</button>
                    <button type="button" class="uni-search-btn tally-reset-btn" onclick="appState.resetTagged('${escapeHtml(mKey)}')">Reset for new attempt</button>
                </div>
                <div class="tagged-tally-note">${n >= target ? `✓ ${escapeHtml(target)}+ tagged — Marked Mastermind is in reach, finish the mission without killing them!` : `${target - n} more to reach ${escapeHtml(target)}`}</div>
            </div></div>`);
    }
    const tot = m.collectible_totals;
    if (tot || m.starting_locations) {
        const rows = tot ? Object.entries(tot).filter(([k]) => k !== 'total').map(([k, v]) => `<li>${escapeHtml(COLLECTIBLE_LABELS[k] || humanize(k))}: ${v}</li>`).join('') : '';
        detail.push(`<div><h4>Collectibles${tot && tot.total ? ` (${tot.total})` : ''}</h4>${rows ? `<ul>${rows}</ul>` : ''}${m.starting_locations ? (toArr(m.starting_locations).some(sl => sl && sl.description) ? `<h4 style="margin-top:8px;">Starting Locations</h4><ul>${toArr(m.starting_locations).map(sl => { const v = m.guide_video && m.guide_video.video_id && sl.video_time !== undefined ? `https://www.youtube.com/watch?v=${m.guide_video.video_id}&t=${sl.video_time}s` : ''; return `<li><strong>${v ? `<a href="${escapeHtml(v)}" target="_blank" rel="noopener">${escapeHtml(sl.name)}</a>` : escapeHtml(sl.name)}</strong>${sl.default ? ' (default)' : ''}${sl.description ? ` — ${escapeHtml(sl.description)}` : ''}${sl.location_image_url ? `<br><img src="${escapeHtml(toSecureUrl(sl.location_image_url))}" class="loc-photo" style="max-width:420px" loading="lazy" alt="">` : ''}</li>`; }).join('')}</ul>` : `<p>Starting locations: ${typeof m.starting_locations === 'string' || typeof m.starting_locations === 'number' ? escapeHtml(String(m.starting_locations)) : toArr(m.starting_locations).map(sl => { const n = escapeHtml(sl.name || String(sl)); const v = m.guide_video && m.guide_video.video_id && sl.video_time !== undefined ? `https://www.youtube.com/watch?v=${m.guide_video.video_id}&t=${sl.video_time}s` : ''; return v ? `<a href="${escapeHtml(v)}" target="_blank" rel="noopener">${n}</a>` : n; }).join(', ')}</p>`) : ''}</div>`);
    }
    if (detail.length) inner = (m.image_url ? `<img class="mission-hero" src="${toSecureUrl(m.image_url)}" alt="" loading="lazy" onerror="this.remove()">` : '') + `<div class="mission-detail">${detail.join('')}</div>` + inner;

    missionItemGroups(m).forEach(([gk, g]) => {
        if (!toArr(g.items).length) return;
        const emoji = GROUP_EMOJI[gk] || '📍';
        const label = g.group_label || humanize(gk);
        const groupLink = g.guide_video
            ? `<a href="${escapeHtml(g.guide_video.url)}" target="_blank" rel="noopener" style="color:var(--user-theme-accent,#ff5500);font-weight:800;">▶ Full video (${escapeHtml(g.guide_video.creator || 'YouTube')})</a>`
            : g.map_url
            ? `<a href="${escapeHtml(g.map_url)}" target="_blank" rel="noopener" style="color:var(--user-theme-accent,#ff5500);font-weight:800;">🗺️ Open interactive map</a>`
            : '';
        inner += buildFolder(`${emoji} ${escapeHtml(label)} — ${escapeHtml(g.medal_name || 'medal')}`, `<p style="font-size:0.8rem;color:#cbd5e1;margin-bottom:8px;">${escapeHtml(g.description || '')} Ticking all ${toArr(g.items).length} earns the medal. ${g.numbering_note ? escapeHtml(g.numbering_note) + ' ' : ''}${groupLink}</p>`
            + gridOf(toArr(g.items).map(it => buildItemCard({
                id: it.id, type: 'mission', badge: `${emoji} ${label}`, badgeClass: 'rank-bronze',
                title: it.name, sub: it.location || '', body: it.description || '', ctx: `${ctx} ${gk}`,
                link: it.video_url || it.map_url || g.map_url,
                linkLabel: it.video_url ? 'Watch guide' : ((it.map_url || g.map_url) ? 'Open on map' : ''),
                locImg: it.location_image_url
            }))));
    });
    if (colCards.length) inner += buildFolder('🗂️ Collectibles', `<div class="mark-all-bar" data-mission="${escapeHtml(mKey)}">
        <button type="button" class="uni-search-btn" onclick="appState.markAllCollectibles('${escapeHtml(mKey)}', true)">✓ Mark all collected</button>
        <button type="button" class="uni-search-btn" onclick="appState.markAllCollectibles('${escapeHtml(mKey)}', false)">Clear all</button>
        <button type="button" class="uni-search-btn mark-undo" hidden onclick="appState.undoMarkAll()">↶ Undo</button>
    </div>` + colGroups.join(''));

    const chCards = [];
    const kc = m.kill_challenge;
    if (kc && typeof kc === 'object') {
        const body = [kc.location, kc.strategy, kc.reward ? `Reward: ${kc.reward}` : ''].filter(Boolean).join(' ');
        chCards.push(buildItemCard({
            id: `kill_${mKey}`, type: 'mission', badge: 'Kill List', badgeClass: 'rank-silver',
            title: kc.target_name, sub: kc.challenge, body: [kc.description, body].filter(Boolean).join(' '), locImg: kc.image_url, ctx
        }));
    }
    const pm = m.propaganda_mission;
    if (pm && pm.id) {
        chCards.push(buildItemCard({
            id: pm.id, type: 'mission', badge: 'Propaganda', badgeClass: 'rank-gold',
            title: pm.title, sub: pm.target_score ? `Target: ${pm.target_score}` : '', body: pm.briefing || '', img: pm.image_url, ctx
        }));
    }
    if (chCards.length) inner += buildFolder('🎯 Challenges', gridOf(chCards));
    if (toArr(m.points_of_interest).length) inner += buildFolder('📍 Other Spots (snipers, keys, tools)', gridOf(toArr(m.points_of_interest).map(pt => buildItemCard({
        id: pt.id, type: 'mission', badge: pt.type || 'Spot', badgeClass: 'rank-silver', title: pt.name, sub: pt.location || '', ctx: `${ctx} spot`, locImg: pt.location_image_url
    }))));
    if (m.medals && typeof m.medals === 'object') {
        const mh = renderTree(m.medals, medalCard, []);
        if (mh) inner += buildFolder('🏅 Medals', mh);
    }

    const trophyCards = [];
    toArr(m.trophies).forEach(t => {
        if (!t) return;
        const tKey = `trophy_${appState.gameId}_${t.trophyId}`;
        placedTrophyKeys.add(tKey);
        const card = trophyCardFor(tKey, ctx);
        if (card) trophyCards.push(card);
    });
    if (trophyCards.length) inner += buildFolder('🏆 Trophies', gridOf(trophyCards));

    const title = `🎖️ Mission ${escapeHtml(m.number)} — ${escapeHtml(m.title || '')}` +
        (m.region ? `<span class="mission-region">${escapeHtml(m.region)}</span>` : '');
    return buildFolder(title, inner);
}

function renderMissionSchema(data) {
    const placedTrophyKeys = new Set();
    let html = `
        <div class="uni-search-wrap">
            <input type="search" id="universalSearchInput" class="uni-search-input" autocomplete="off"
                   placeholder="Search missions, medals, ribbons, collectibles, trophies...">
            <button type="button" class="uni-search-tools-toggle" id="uniSearchToolsToggle" aria-expanded="false" aria-controls="uniSearchTools">Tools</button>
            <div class="uni-search-tools" id="uniSearchTools">
            <button type="button" class="uni-search-btn" id="uniExpandAll">Expand all</button>
            <button type="button" class="uni-search-btn" id="uniCollapseAll">Collapse all</button>
            </div>
            <div class="uni-search-count" id="universalSearchCount"></div>
        </div>`;

    const chips = [];
    if (data.crossplay && data.crossplay.supported) chips.push(`<span class="game-chip on" title="${escapeHtml(data.crossplay.toggle || '')}">✔ Cross-play</span>`);
    toArr(data.play_modes).forEach(pm => chips.push(`<span class="game-chip">${escapeHtml(pm)}</span>`));
    if (chips.length) html += `<div class="game-overview">${chips.join('')}</div>`;
    if (data.campaign_rank) html += rankPanelHtml(data);

    Object.entries(data.missions)
        .filter(([, m]) => m && typeof m === 'object')
        .sort((a, b) => (a[1].number || 0) - (b[1].number || 0))
        .forEach(([mKey, m]) => { html += renderMissionBlock(mKey, m, placedTrophyKeys); });

    const ribbonTree = ribbonTreeOf(data);
    const ribbonHtml = renderTree(ribbonTree, ribbonCard, []);
    if (ribbonHtml) html += buildFolder('🎗️ Ribbons', ribbonHtml);

    if (data.medals && typeof data.medals === 'object') {
        const medalHtml = renderTree(data.medals, medalCard, []);
        if (medalHtml) html += buildFolder('🏅 Medals', medalHtml);
    }

    const generalTrophies = Object.keys(appState.trophies)
        .filter(k => !placedTrophyKeys.has(k))
        .map(k => trophyCardFor(k, 'general'))
        .filter(Boolean);
    if (generalTrophies.length) html += buildFolder('🏆 General Trophies', gridOf(generalTrophies));

    return html;
}

function isWildlandsTracker() {
    const key = String((window.appState && (appState.gameId || (appState.gameData && appState.gameData.gameId))) || CURRENT_GAME_KEY || '').toLowerCase();
    return key === 'wildlands';
}
function applyWildlandsCoordFormat(input, e, prevValue) {
    if (!input || !isWildlandsTracker() || !window.WWCoordSearch || !WWCoordSearch.formatWildlandsSearchInput) return;
    const raw = input.value;
    const next = WWCoordSearch.formatWildlandsSearchInput(raw, {
        inputType: e && e.inputType,
        prevValue
    });
    if (next === raw) return;
    const start = input.selectionStart;
    input.value = next;
    try {
        const pos = WWCoordSearch.coordCaretAfterFormat
            ? WWCoordSearch.coordCaretAfterFormat(raw, next, start)
            : next.length;
        input.setSelectionRange(pos, pos);
    } catch (err) {}
}
function syncTrackerStickyTop() {
    const header = document.querySelector('.site-header');
    const height = header ? Math.ceil(header.getBoundingClientRect().height) : 60;
    document.documentElement.style.setProperty('--ww-tracker-sticky-top', height + 'px');
    document.documentElement.style.setProperty('--ww-bar-h', height + 'px');
}
function isPhoneTracker() {
    return window.matchMedia && window.matchMedia('(max-width: 640px)').matches;
}
function setSearchToolsOpen(open) {
    const wrap = document.querySelector('.uni-search-wrap');
    const toggle = document.getElementById('uniSearchToolsToggle');
    if (!wrap) return;
    wrap.classList.toggle('is-tools-open', !!open);
    if (toggle) toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
}
function setupUniversalSearch() {
    const input = document.getElementById('universalSearchInput');
    const container = document.getElementById('section-container');
    if (!input || !container) return;

    syncTrackerStickyTop();
    const header = document.querySelector('.site-header');
    if (header && window.ResizeObserver && !header._wwStickyObserved) {
        header._wwStickyObserved = true;
        new ResizeObserver(syncTrackerStickyTop).observe(header);
    }
    window.addEventListener('resize', syncTrackerStickyTop);

    const toolsToggle = document.getElementById('uniSearchToolsToggle');
    if (toolsToggle && !toolsToggle._wwBound) {
        toolsToggle._wwBound = true;
        toolsToggle.addEventListener('click', () => {
            const wrap = document.querySelector('.uni-search-wrap');
            setSearchToolsOpen(!(wrap && wrap.classList.contains('is-tools-open')));
            syncTrackerStickyTop();
        });
    }
    if (isPhoneTracker() && !input.dataset.phonePlaceholder) {
        input.dataset.phonePlaceholder = '1';
        input.placeholder = 'Search coords, name, or code';
    }
    input.addEventListener('focus', () => {
        if (!isPhoneTracker()) return;
        document.body.classList.add('ww-search-focus');
        setSearchToolsOpen(false);
        syncTrackerStickyTop();
    });
    input.addEventListener('blur', () => {
        document.body.classList.remove('ww-search-focus');
        syncTrackerStickyTop();
    });

    let timer = null;
    let lastSearchVal = input.value;
    input.addEventListener('input', (e) => {
        applyWildlandsCoordFormat(input, e, lastSearchVal);
        lastSearchVal = input.value;
        if (isPhoneTracker() && input.value.trim()) setSearchToolsOpen(false);
        clearTimeout(timer);
        timer = setTimeout(() => runUniversalSearch(input.value), 120);
    });
    input.addEventListener('paste', () => {
        setTimeout(() => {
            applyWildlandsCoordFormat(input, { inputType: 'insertFromPaste' }, lastSearchVal);
            lastSearchVal = input.value;
            runUniversalSearch(input.value);
        }, 0);
    });
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { input.value = ''; lastSearchVal = ''; runUniversalSearch(''); }
    });

    const expandBtn = document.getElementById('uniExpandAll');
    const collapseBtn = document.getElementById('uniCollapseAll');
    if (expandBtn) expandBtn.addEventListener('click', () => {
        container.querySelectorAll('.category-section').forEach(s => s.classList.remove('section-collapsed'));
    });
    if (collapseBtn) collapseBtn.addEventListener('click', () => {
        container.querySelectorAll('.category-section').forEach(s => s.classList.add('section-collapsed'));
    });
}

// Typo-tolerant word match: same word, or 1 letter off (2 for longer words).
function searchNear(t, w) {
    if (!w || Math.abs(t.length - w.length) > 2 || t.length < 4) return false;
    if (w.startsWith(t) || t.startsWith(w) && w.length >= 4) return true;
    const max = t.length >= 7 ? 2 : 1;
    let prev = Array.from({ length: w.length + 1 }, (_, j) => j);
    for (let i = 1; i <= t.length; i++) {
        const cur = [i]; let rowMin = i;
        for (let j = 1; j <= w.length; j++) {
            cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (t[i - 1] === w[j - 1] ? 0 : 1));
            if (cur[j] < rowMin) rowMin = cur[j];
        }
        if (rowMin > max) return false;
        prev = cur;
    }
    return prev[w.length] <= max;
}
function cardCoordPair(card) {
    if (!window.WWCoordSearch) return null;
    if (card.hasAttribute('data-lat') && card.hasAttribute('data-long')) {
        const lat = Number(card.getAttribute('data-lat')), lng = Number(card.getAttribute('data-long'));
        if (WWCoordSearch.isGeo(lat, lng)) return { lat, long: lng };
    }
    return WWCoordSearch.parsePairFromText(card.getAttribute('data-search') || '');
}
function rememberCardOrder(container) {
    let n = 0;
    container.querySelectorAll('.trophy-grid').forEach(grid => {
        if (grid.closest('#coordNearbySection')) return;
        if (!grid.dataset.gridId) grid.dataset.gridId = 'g' + (++n);
        [...grid.children].forEach((c, i) => {
            if (!c.classList || !c.classList.contains('game-item-card')) return;
            if (c.dataset.homeGrid == null) c.dataset.homeGrid = grid.dataset.gridId;
            if (c.dataset.ord == null) c.dataset.ord = String(i);
        });
    });
}
function restoreCardOrder(container) {
    rememberCardOrder(container);
    const grids = {};
    container.querySelectorAll('.trophy-grid[data-grid-id]').forEach(g => { grids[g.dataset.gridId] = g; });
    const byGrid = {};
    container.querySelectorAll('.game-item-card[data-home-grid]').forEach(c => {
        const id = c.dataset.homeGrid;
        if (!grids[id]) return;
        (byGrid[id] = byGrid[id] || []).push(c);
    });
    Object.keys(byGrid).forEach(id => {
        byGrid[id].sort((a, b) => Number(a.dataset.ord || 0) - Number(b.dataset.ord || 0));
        byGrid[id].forEach(c => grids[id].appendChild(c));
    });
    container.querySelectorAll('.coord-cat').forEach(el => el.remove());
    const nearby = container.querySelector('#coordNearbySection');
    if (nearby) nearby.remove();
}
function cardsForSectionProgress(sec) {
    const cards = [...sec.querySelectorAll('.game-item-card')];
    if (!sec || sec.id === 'coordNearbySection') return cards;
    const homeIds = new Set([...sec.querySelectorAll('.trophy-grid[data-grid-id]')].map(g => g.dataset.gridId));
    if (!homeIds.size) return cards;
    document.querySelectorAll('#coordNearbySection .game-item-card[data-home-grid]').forEach(c => {
        if (homeIds.has(c.dataset.homeGrid) && !cards.includes(c)) cards.push(c);
    });
    return cards;
}
function nearbyCategoryLabel(card) {
    const g = String((card && card.getAttribute('data-group')) || '').split('__').pop();
    const data = (window.appState && appState.gameData) || {};
    let label = collectibleGroupLabel(g, data);
    if (/files$/i.test(label)) label = label.replace(/files$/i, 'File');
    else if (/cases$/i.test(label)) label = label.replace(/cases$/i, 'Case');
    else if (/points$/i.test(label)) label = label.replace(/points$/i, 'Point');
    else if (/locations$/i.test(label)) label = label.replace(/locations$/i, 'Location');
    return { group: g, label };
}
function nearbyCategoryChipHtml(card) {
    const { group, label } = nearbyCategoryLabel(card);
    const file = typeof wmMapIconFile === 'function' ? wmMapIconFile(group, label) : '';
    const icon = file ? `<img src="${WM_MAP_ICON_DIR}${file}" alt="">` : '';
    return `<span class="coord-cat">${icon}${escapeHtml(label)}</span>`;
}
function nearbyDistanceLabel(CS, km, pair, query) {
    const dir = CS.compass8 && CS.bearingDeg ? CS.compass8(CS.bearingDeg(query, pair)) : '';
    return CS.formatNearby ? CS.formatNearby(km, dir) : `${CS.formatKm(km)}${dir ? ' ' + dir : ''}`;
}
function ensureNearbySection(container) {
    let sec = container.querySelector('#coordNearbySection');
    if (sec) return sec;
    sec = document.createElement('section');
    sec.className = 'category-section';
    sec.id = 'coordNearbySection';
    sec.innerHTML = `${categoryHeaderHtml('📍 Nearby · closest first')}
        <div class="section-content"><div class="trophy-grid"></div></div>`;
    const map = container.querySelector('#worldMapSection');
    const parent = (map && map.parentElement) || container.querySelector('.cat-cube-grid') || container;
    const pad = container.querySelector('#wmScrollPad');
    if (pad && pad.parentElement === parent) parent.insertBefore(sec, pad);
    else if (map && map.nextSibling) parent.insertBefore(sec, map.nextSibling);
    else parent.appendChild(sec);
    decorateCategoryIcons(sec);
    return sec;
}
function clearCoordBadges(container) {
    container.querySelectorAll('.coord-near').forEach(el => { el.hidden = true; el.textContent = ''; });
}
function applyCoordSearch(container, cards, sections, countEl, query) {
    const CS = window.WWCoordSearch;
    rememberCardOrder(container);
    clearCoordBadges(container);
    const scored = [];
    cards.forEach(c => {
        const pair = cardCoordPair(c);
        if (!pair) { c.classList.add('search-hidden'); return; }
        const km = CS.haversineKm(query, pair);
        if (km <= CS.RADIUS_KM) scored.push({ c, km, pair });
        else c.classList.add('search-hidden');
    });
    scored.sort((a, b) => a.km - b.km);
    scored.forEach((row, i) => {
        row.c.classList.remove('search-hidden');
        const badge = row.c.querySelector('.coord-near');
        const dist = nearbyDistanceLabel(CS, row.km, row.pair, query);
        if (badge) { badge.hidden = false; badge.textContent = `#${i + 1} · ${dist}`; }
        const rank = row.c.querySelector('.trophy-rank');
        if (rank && !row.c.querySelector('.coord-cat')) rank.insertAdjacentHTML('afterend', nearbyCategoryChipHtml(row.c));
    });
    if (scored.length) {
        const nearby = ensureNearbySection(container);
        const grid = nearby.querySelector('.trophy-grid');
        scored.forEach(row => grid.appendChild(row.c));
        nearby.classList.remove('search-hidden', 'section-collapsed');
        if (window.appState && typeof appState.applyStateToUI === 'function') appState.applyStateToUI();
    }
    sections.slice().reverse().forEach(s => {
        if (s.id === 'coordNearbySection') return;
        if (s.dataset.prevCollapsed === undefined) s.dataset.prevCollapsed = s.classList.contains('section-collapsed') ? '1' : '0';
        const has = !!s.querySelector('.game-item-card:not(.search-hidden)');
        s.classList.toggle('search-hidden', !has);
        if (has) s.classList.remove('section-collapsed');
    });
    const mapSec = container.querySelector('#worldMapSection');
    if (mapSec) {
        if (mapSec.dataset.prevCollapsed === undefined) mapSec.dataset.prevCollapsed = mapSec.classList.contains('section-collapsed') ? '1' : '0';
        mapSec.classList.toggle('search-hidden', !scored.length);
        if (scored.length) mapSec.classList.remove('section-collapsed');
    }
    const closest = scored[0];
    const closestCode = closest && (closest.c.querySelector('.item-code') || {}).textContent;
    const closestDist = closest ? nearbyDistanceLabel(CS, closest.km, closest.pair, query) : '';
    if (countEl) {
        countEl.innerText = scored.length
            ? `${scored.length} nearby · closest ${closestCode || 'match'} (${closestDist})`
            : 'No nearby items';
    }
    document.querySelectorAll('.mark-shown-bar').forEach(b => { b.hidden = !scored.length; });
    updateWorldMap();
    if (closest) {
        const g = closest.c.getAttribute('data-group'), id = closest.c.getAttribute('data-id');
        if (g && id && document.getElementById('wmWrap')) wmFocus(g, id);
        else if (document.getElementById('wmWrap')) wmScrollMapIntoView();
        else closest.c.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
}

function runUniversalSearch(raw) {
    const container = document.getElementById('section-container');
    const countEl = document.getElementById('universalSearchCount');
    if (!container) return;

    const q = String(raw || '').trim().toLowerCase();
    restoreCardOrder(container);
    clearCoordBadges(container);
    const cards = container.querySelectorAll('.game-item-card');
    const sections = Array.from(container.querySelectorAll('.category-section')).filter(s => s.id !== 'worldMapSection');
    const mapSec = container.querySelector('#worldMapSection');

    if (!q) {
        cards.forEach(c => c.classList.remove('search-hidden'));
        sections.forEach(s => {
            s.classList.remove('search-hidden');
            if (s.dataset.prevCollapsed !== undefined) {
                s.classList.toggle('section-collapsed', s.dataset.prevCollapsed === '1');
                delete s.dataset.prevCollapsed;
            }
        });
        if (mapSec) {
            mapSec.classList.remove('search-hidden');
            if (mapSec.dataset.prevCollapsed !== undefined) {
                mapSec.classList.toggle('section-collapsed', mapSec.dataset.prevCollapsed === '1');
                delete mapSec.dataset.prevCollapsed;
            }
        }
        if (countEl) countEl.innerText = '';
        document.querySelectorAll('.mark-shown-bar').forEach(b => { b.hidden = true; }); updateWorldMap();
        if (window.appState && typeof appState.applyStateToUI === 'function') appState.applyStateToUI();
        return;
    }

    if (window.WWCoordSearch) {
        const items = [...cards].map(c => cardCoordPair(c)).filter(Boolean);
        const coordQ = WWCoordSearch.parseSearchQuery(raw, WWCoordSearch.boundsOf(items));
        if (coordQ) {
            applyCoordSearch(container, cards, sections, countEl, coordQ);
            if (window.appState && typeof appState.applyStateToUI === 'function') appState.applyStateToUI();
            return;
        }
    }

    // A code like "ac-ita-05" / "acita05" / "AC ITA 05" jumps straight to that one item.
    const codeQ = q.replace(/[\s-]+/g, '');
    if (/^[a-z]{2}[a-z]{3}\d{1,3}$/.test(codeQ)) {
        const want = codeQ.replace(/^([a-z]{5})(\d)$/, '$10$2');
        const exact = [...cards].filter(c => (c.getAttribute('data-search') || '').split(' ').includes(want));
        if (exact.length) {
            cards.forEach(c => c.classList.toggle('search-hidden', !exact.includes(c)));
            sections.slice().reverse().forEach(s => {
                if (s.dataset.prevCollapsed === undefined) s.dataset.prevCollapsed = s.classList.contains('section-collapsed') ? '1' : '0';
                const has = !!s.querySelector('.game-item-card:not(.search-hidden)');
                s.classList.toggle('search-hidden', !has); if (has) s.classList.remove('section-collapsed');
            });
            if (mapSec) {
                if (mapSec.dataset.prevCollapsed === undefined) mapSec.dataset.prevCollapsed = mapSec.classList.contains('section-collapsed') ? '1' : '0';
                mapSec.classList.remove('search-hidden', 'section-collapsed');
            }
            if (countEl) countEl.innerText = `${exact.length} result${exact.length === 1 ? '' : 's'}`;
            document.querySelectorAll('.mark-shown-bar').forEach(b => { b.hidden = false; }); updateWorldMap();
            if (window.appState && typeof appState.applyStateToUI === 'function') appState.applyStateToUI();
            exact[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
            return;
        }
    }
    const terms = q.split(/\s+/);
    // "#4" means number 4 exactly, not #40-#49. "4" on its own after "#"-less words still matches anywhere.
    const termTest = terms.map(t => /^#\d+$/.test(t) ? (h) => new RegExp(t + '(?!\\d)').test(h) : (h) => h.includes(t));
    let matches = 0, closest = false;
    cards.forEach(c => {
        const hay = c.getAttribute('data-search') || '';
        const hit = termTest.every(f => f(hay));
        c.classList.toggle('search-hidden', !hit);
        if (hit) matches++;
    });
    // Nothing has every word (a typo, or voice typing "local fire" for "local feud"):
    // show every card that has any of the words instead, allowing small typos.
    if (!matches) {
        const words = terms.filter(t => t.length >= 3 && !/^#\d+$/.test(t));
        if (words.length) {
            const scored = [];
            cards.forEach(c => {
                const hay = c.getAttribute('data-search') || '';
                const hayWords = hay.split(/[^a-z0-9áéíóúñü#]+/);
                const n = words.filter(t => hay.includes(t) || hayWords.some(w => searchNear(t, w))).length;
                if (n) scored.push([c, n]);
            });
            scored.forEach(([c]) => { c.classList.remove('search-hidden'); matches++; });
            closest = matches > 0;
        }
    }

    sections.slice().reverse().forEach(s => {
        if (s.dataset.prevCollapsed === undefined) {
            s.dataset.prevCollapsed = s.classList.contains('section-collapsed') ? '1' : '0';
        }
        const hasMatch = !!s.querySelector('.game-item-card:not(.search-hidden)');
        s.classList.toggle('search-hidden', !hasMatch);
        if (hasMatch) s.classList.remove('section-collapsed');
    });
    if (mapSec) {
        if (mapSec.dataset.prevCollapsed === undefined) {
            mapSec.dataset.prevCollapsed = mapSec.classList.contains('section-collapsed') ? '1' : '0';
        }
        mapSec.classList.toggle('search-hidden', !matches);
        if (matches) mapSec.classList.remove('section-collapsed');
    }

    if (countEl) countEl.innerText = matches ? `${closest ? 'No exact match - showing any word: ' : ''}${matches} result${matches === 1 ? '' : 's'}` : 'No results';
    document.querySelectorAll('.mark-shown-bar').forEach(b => { b.hidden = !matches; }); updateWorldMap();
    if (window.appState && typeof appState.applyStateToUI === 'function') appState.applyStateToUI();
}
// Bulk marking: with a search active, tick (or clear) every checkbox card still showing,
// e.g. search "koani skill point" then "Mark all shown". Cards with rank boxes are skipped.
let markShownUndo = null;
window.appState.markShown = function(value) {
    const container = document.getElementById('section-container'); if (!container) return;
    const before = {}; let n = 0;
    container.querySelectorAll('.game-item-card[data-type="collectible"]:not(.search-hidden)').forEach(card => {
        if (card.querySelector('.tier-box-wrap')) return;
        const g = card.getAttribute('data-group'), id = card.getAttribute('data-id');
        const it = g && this.collectibles[g]?.items?.[id]; if (!it) return;
        before[g + '|' + id] = collectibleIsDone(this, it);
        if (collectibleIsDone(this, it) !== value) { setCollectibleDone(this, it, value); n++; }
        mirrorStarFromMedal(this, it);
        if (value && collectibleIsDone(this, it) && !before[g + '|' + id]) publishWildlandsCoopMark({ type: 'collectible', group: g, itemId: id, title: it.name });
    });
    markShownUndo = before;
    document.querySelectorAll('.mark-shown-undo').forEach(b => { b.hidden = false; });
    this.applyStateToUI(); this.saveProgress();
    this.updateStatus(`${value ? 'Marked' : 'Cleared'} ${n} item${n === 1 ? '' : 's'}.`);
};
window.appState.undoMarkShown = function() {
    if (!markShownUndo) return;
    Object.entries(markShownUndo).forEach(([k, v]) => { const i = k.indexOf('|'); const it = this.collectibles[k.slice(0, i)]?.items?.[k.slice(i + 1)]; if (it) { setCollectibleDone(this, it, v); mirrorStarFromMedal(this, it); } });
    markShownUndo = null;
    document.querySelectorAll('.mark-shown-undo').forEach(b => { b.hidden = true; });
    this.applyStateToUI(); this.saveProgress(); this.updateStatus('Undone.');
};

// ---------------------------------------------------------------------------
// Hunter tools (hunting games): wallet (credits, level/XP, level rewards),
// in-game clock, harvest log with trophy photos, watchlist countdowns,
// wishlist, and "credits needed/total" meters on anything with a price.
// ---------------------------------------------------------------------------
const fmtNum = (n) => Number(n || 0).toLocaleString('en-US');
const levelsData = () => appState.gameData?.player_levels || {};
function xpNeededFor(level) { const v = (levelsData().xp_to_next_level || {})[String(level)]; return v ? Number(v) : null; }
function levelReward(level) { return (levelsData().rewards || {})[String(level)] || null; }
function meterHtml(needed, total, unit) {
    const pct = total ? Math.min(100, Math.round(((total - needed) / total) * 100)) : 0;
    return `<span class="wm-num${needed <= 0 ? ' ok' : ''}">${needed <= 0 ? '✔ ' : ''}${fmtNum(Math.max(0, needed))}/${fmtNum(total)}${unit ? ' ' + unit : ''}</span><span class="wm-meter"><span style="width:${pct}%"></span></span>`;
}
const setVal = (id, v) => { const el = document.getElementById(id); if (el && document.activeElement !== el) el.value = v; };

// ---- in-game clock & lifecycles
function gameNowDays() {
    const w = appState.wallet || {};
    const [h, m] = String(w.gameTime || '00:00').split(':').map(Number);
    return (Number(w.gameDay) || 1) + ((h || 0) + (m || 0) / 60) / 24;
}
function lifecycleFor(species) {
    const key = String(species || '').toLowerCase().replace(/[^a-z]/g, '');
    const list = toArr(appState.gameData?.lifecycles?.species);
    const e = list.find(x => String(x.species).toLowerCase().replace(/[^a-z]/g, '') === key);
    if (!e) return null;
    if (e.max_age_years) return { max: e.max_age_years, young: e.young_years, adult: e.adult_years, mature: e.mature_years, conflict: false };
    const opts = toArr(e.stages_by_source);
    const pick = opts.slice().sort((x, y) => x.max - y.max)[0];
    return pick ? { max: pick.max, young: pick.young, adult: pick.adult, mature: pick.mature, conflict: true, reported: toArr(e.max_age_years_reported) } : null;
}
function stageForAge(lc, age) {
    if (!lc) return '';
    const inRange = (r) => { const [a, b] = String(r || '').split('-').map(Number); return age >= a && age <= (b || a); };
    if (inRange(lc.young)) return 'Young'; if (inRange(lc.adult)) return 'Adult'; if (inRange(lc.mature)) return 'Mature';
    return age > lc.max ? 'Past max age' : '';
}
function watchStatus(w) {
    const elapsed = Math.max(0, gameNowDays() - (Number(w.sightedDay) + (Number(String(w.sightedTime || '0:0').split(':')[0]) || 0) / 24));
    const ageNow = Number(w.age) + Math.floor(elapsed / 3);
    const daysLeft = (Number(w.maxAge) - Number(w.age)) * 3 - elapsed;
    const fit = parseFloat(w.fitness);
    let urgency = 'MONITOR', color = '#38bdf8', msg = 'Average genetics. Watch how its trophy develops.';
    if (daysLeft <= 0) { urgency = 'GONE?'; color = '#64748b'; msg = 'Past its max age; it has probably died of old age.'; }
    else if (daysLeft <= 3) { urgency = 'CRITICAL'; color = '#ef4444'; msg = 'Final year: harvest it before it dies of old age.'; }
    else if (fit >= 85) { urgency = 'PROTECT / GROW'; color = '#f59e0b'; msg = '5-star potential. Let it age further.'; }
    else if (fit < 55) { urgency = 'CULL'; color = '#ef4444'; msg = 'Low fitness. Remove before the year rolls over.'; }
    return { elapsed, ageNow, daysLeft, urgency, color, msg, dieDay: Number(w.sightedDay) + (Number(w.maxAge) - Number(w.age)) * 3 };
}
function fmtGameSpan(days) {
    if (days <= 0) return '0 days';
    const d = Math.floor(days), h = Math.round((days - d) * 24);
    return `${d} day${d === 1 ? '' : 's'}${h ? ` ${h} h` : ''}`;
}

// ---- trophy photos (compressed and stored in Firestore, one doc per photo)
const trophyPhotoCache = {};
function photoDocRef(id) {
    const key = appState.getUserKey(); if (!key || !firestore) return null;
    const plat = appState.platformDocKey(); if (!plat) return null;
    return firestore.collection('user').doc(key).collection('platform').doc(plat)
        .collection('game').doc(appState.getCanonicalGameName()).collection('trophy_photos').doc(id);
}
function compressImage(file, maxSide = 1024, quality = 0.72) {
    return new Promise((resolve, reject) => {
        const img = new Image(); const url = URL.createObjectURL(file);
        img.onload = () => {
            const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
            const c = document.createElement('canvas'); c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
            c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
            let q = quality, data = c.toDataURL('image/jpeg', q);
            while (data.length > 700000 && q > 0.35) { q -= 0.1; data = c.toDataURL('image/jpeg', q); }
            resolve(data);
        };
        img.onerror = () => reject(new Error('Could not read that image'));
        img.src = url;
    });
}
async function loadTrophyPhoto(id) {
    if (trophyPhotoCache[id] !== undefined) return;
    trophyPhotoCache[id] = null;
    try { const ref = photoDocRef(id); if (!ref) return; const doc = await ref.get(); if (doc.exists) { trophyPhotoCache[id] = doc.data().data; renderWalletUI(); } }
    catch (e) { console.warn('[Trophy photo]', e); }
}

// ---- trophy room: slideshow + bookmarked mounts + detail card
const starStr = (n) => n ? '★'.repeat(n) + '☆'.repeat(Math.max(0, 5 - n)) : 'Not rated';
let trophySlideIdx = 0, trophySlideTimer = null, trophyRoomSig = '';
function trophyMounts() { return toArr(appState.harvestLog).filter(h => h.taxidermy).slice().reverse(); }
function trophyDetailHtml(h) {
    const photo = h.photoId && trophyPhotoCache[h.photoId];
    const row = (k, v) => (v || v === 0) && v !== '' ? `<div><span>${k}</span><b>${escapeHtml(String(v))}</b></div>` : '';
    return `${photo ? `<img class="tm-photo" src="${photo}" alt="${escapeHtml(h.species)} trophy">` : '<div class="tm-photo tm-nophoto">No photo yet</div>'}
        <h3>${escapeHtml(h.species)}${h.sex ? ` (${escapeHtml(h.sex)})` : ''}</h3>
        <div class="tm-stars">${starStr(h.stars)}</div>
        <div class="tm-grid">
            ${row('Trophy score', h.score)}${row('Hunt rating', h.huntRating)}${row('Fitness', h.fitness ? h.fitness + '%' : '')}
            ${row('Age', h.age ? h.age + ' yrs' : '')}${row('Weight', h.weight ? h.weight + ' lb' : '')}${row('Shot placement', h.hitOrgan)}
            ${row('Shot distance', h.shotDistance ? h.shotDistance + ' yd' : '')}${row('Credits', h.credits ? fmtNum(h.credits) : '')}${row('XP', h.xp ? fmtNum(h.xp) : '')}
            ${row('In-game day', h.gameDay ? `Day ${h.gameDay} ${h.gameTime || ''}` : '')}${row('Logged', h.date)}
        </div>
        ${h.notes ? `<p class="tm-notes">${escapeHtml(h.notes)}</p>` : ''}
        <label class="uni-search-btn tm-upload">📷 ${photo ? 'Replace photo' : 'Add photo'}<input type="file" accept="image/*" hidden onchange="appState.setTrophyPhoto('${escapeHtml(h.id)}', this)"></label>`;
}
function openTrophy(id) {
    const h = toArr(appState.harvestLog).find(x => x.id === id); if (!h) return;
    if (h.photoId) loadTrophyPhoto(h.photoId);
    let m = document.getElementById('trophyModal');
    if (!m) {
        m = document.createElement('div'); m.id = 'trophyModal'; m.className = 'tm-overlay';
        m.addEventListener('click', (e) => { if (e.target === m) closeTrophy(); });
        document.body.appendChild(m);
    }
    m.dataset.id = id;
    m.innerHTML = `<div class="tm-card" role="dialog" aria-label="Trophy details"><button type="button" class="tm-close" onclick="closeTrophy()" aria-label="Close">✕</button>${trophyDetailHtml(h)}</div>`;
}
function closeTrophy() { const m = document.getElementById('trophyModal'); if (m) m.remove(); }
window.openTrophy = openTrophy; window.closeTrophy = closeTrophy;
function showTrophySlide(i) {
    const slides = document.querySelectorAll('#trophySlideshow .ts-slide'); if (!slides.length) return;
    trophySlideIdx = (i + slides.length) % slides.length;
    slides.forEach((el, k) => el.classList.toggle('active', k === trophySlideIdx));
    document.querySelectorAll('#trophySlideshow .ts-dot').forEach((el, k) => el.classList.toggle('active', k === trophySlideIdx));
}
window.showTrophySlide = showTrophySlide;
function renderTrophyRoom() {
    const show = document.getElementById('trophySlideshow'), grid = document.getElementById('trophyGrid');
    if (!show || !grid) return;
    const mounts = trophyMounts();
    mounts.forEach(h => { if (h.photoId) loadTrophyPhoto(h.photoId); });
    const sig = mounts.map(h => `${h.id}:${h.photoId && trophyPhotoCache[h.photoId] ? 1 : 0}:${h.stars}:${h.score}`).join('|');
    if (sig === trophyRoomSig) return;
    trophyRoomSig = sig;
    const withPhoto = mounts.filter(h => h.photoId && trophyPhotoCache[h.photoId]);
    show.innerHTML = withPhoto.length ? `<div class="ts-frame">
        ${withPhoto.map((h, k) => `<div class="ts-slide${k === 0 ? ' active' : ''}" onclick="openTrophy('${escapeHtml(h.id)}')"><img src="${trophyPhotoCache[h.photoId]}" alt="${escapeHtml(h.species)}"><div class="ts-cap"><b>${escapeHtml(h.species)}</b> <span>${starStr(h.stars)}</span>${h.score ? ` · ${escapeHtml(String(h.score))}` : ''}</div></div>`).join('')}
        ${withPhoto.length > 1 ? `<button type="button" class="ts-nav ts-prev" onclick="showTrophySlide(trophySlideIdxGet()-1)" aria-label="Previous">‹</button><button type="button" class="ts-nav ts-next" onclick="showTrophySlide(trophySlideIdxGet()+1)" aria-label="Next">›</button>` : ''}
        </div>${withPhoto.length > 1 ? `<div class="ts-dots">${withPhoto.map((_, k) => `<button type="button" class="ts-dot${k === 0 ? ' active' : ''}" onclick="showTrophySlide(${k})" aria-label="Slide ${k + 1}"></button>`).join('')}</div>` : ''}`
        : (mounts.length ? '<p class="ts-empty">Add a photo to a mount below and it will show up in the slideshow.</p>' : '');
    trophySlideIdx = 0;
    clearInterval(trophySlideTimer);
    if (withPhoto.length > 1) trophySlideTimer = setInterval(() => { if (!document.getElementById('trophyModal')) showTrophySlide(trophySlideIdx + 1); }, 5000);
    grid.innerHTML = mounts.length ? mounts.map(h => {
        const photo = h.photoId && trophyPhotoCache[h.photoId];
        return `<button type="button" class="trophy-tile" onclick="openTrophy('${escapeHtml(h.id)}')">
            ${photo ? `<img src="${photo}" alt="">` : '<span class="tt-nophoto">🏆</span>'}
            <span class="tt-name">${escapeHtml(h.species)}</span><span class="tt-stars">${starStr(h.stars)}</span>
            ${h.score ? `<span class="tt-score">Score ${escapeHtml(String(h.score))}</span>` : ''}</button>`;
    }).join('') : '<p style="color:#94a3b8;font-size:0.85rem;">No mounts yet. Tick "Taxidermy" when you log a harvest, or press "Mount" on a harvest card.</p>';
}
window.trophySlideIdxGet = () => trophySlideIdx;

// ---- Hunter Locker: storage (everything owned), two weapon slots (primary /
// secondary: weapon + attachments + ammo) and a 6-slot gear pack, plus the shop.
const WEAPON_CATS = ['Rifle', 'Shotgun', 'Bow', 'Crossbow', 'Handgun', 'Weapon'];
const AMMO_CATS = ['Ammo', 'Arrow', 'Bolt', 'Shell'];
const ATTACH_CATS = ['Optic', 'Scope', 'Sight', 'Suppressor', 'Bipod', 'Sling', 'Attachment'];
const ITEM_CATS = ['Rifle', 'Shotgun', 'Bow', 'Crossbow', 'Handgun', 'Ammo', 'Arrow', 'Bolt', 'Optic', 'Suppressor', 'Bipod', 'Sling', 'Attachment', 'Binoculars', 'Rangefinder', 'Caller', 'Scent', 'Spray', 'Decoy', 'Tent / Blind', 'Gear', 'Other'];
const isWeapon = (it) => it && WEAPON_CATS.includes(it.category);
const isAmmo = (it) => it && AMMO_CATS.includes(it.category);
const isAttachment = (it) => it && ATTACH_CATS.includes(it.category);
const isPackItem = (it) => it && !isWeapon(it) && !isAmmo(it) && !isAttachment(it);
function migrateLoadouts(st) {
    if (!toArr(st.loadouts).length || toArr(st.weaponSetups).length) return;
    st.weaponSetups = st.loadouts.filter(lo => lo.weapon).map(lo => ({ id: lo.id, name: lo.name, weapon: lo.weapon, ammo: lo.ammo || '', attachments: toArr(lo.gear).filter(u => isAttachment(toArr(st.inventory).find(i => i.uid === u))) }));
    const act = st.loadouts.find(lo => lo.id === st.activeLoadout) || st.loadouts[0];
    st.carry = { primary: st.weaponSetups[0]?.id || null, secondary: st.weaponSetups[1]?.id || null, pack: act ? toArr(act.gear).filter(u => isPackItem(toArr(st.inventory).find(i => i.uid === u))) : [] };
    st.loadouts = []; st.activeLoadout = null;
}
function catalogItems() {
    const d = appState.gameData || {};
    if (toArr(d.shop?.items).length) return toArr(d.shop.items);
    const g = d.gear || {}, out = [];
    toArr(g.firearms).forEach(f => {
        out.push({ id: f.id, name: f.name, category: 'Rifle', caliber: f.caliber || '', price: f.price, level: f.required_level });
        if (f.ammo_brand) out.push({ id: `${f.id}_ammo`, name: `${f.ammo_brand}${f.recommended_ammo_type ? ` (${f.recommended_ammo_type})` : ''}`, category: 'Ammo', caliber: f.caliber || '' });
    });
    toArr(g.optics).forEach(o => out.push({ id: o.id, name: o.name, category: 'Optic', desc: o.description }));
    toArr(g.scents).forEach(sc => out.push({ id: sc.id || sc.name, name: sc.name, category: 'Scent', price: sc.price, level: sc.required_level, desc: toArr(sc.target_animals).join(', ') }));
    return out;
}
const invItem = (uid) => toArr(appState.inventory).find(i => i.uid === uid);
const ownedCount = (id) => toArr(appState.inventory).filter(i => i.id === id).length;
const setupById = (id) => toArr(appState.weaponSetups).find(x => x.id === id);
function setupLabel(su) {
    if (!su) return 'Empty';
    const w = invItem(su.weapon), a = invItem(su.ammo);
    return [w && w.name, a && a.name].filter(Boolean).join(' + ') || 'No weapon';
}
function addToInventory(src) {
    const item = { uid: 'i' + Date.now() + Math.floor(Math.random() * 1000), id: src.id || ('custom_' + Date.now()), name: src.name, category: src.category || 'Other', caliber: src.caliber || '', price: Number(src.price) || 0, level: src.level || '', notes: src.notes || '' };
    appState.inventory.push(item);
    return item;
}
function spendCredits(price) {
    if (!price) return true;
    if ((appState.wallet.credits || 0) < price) { appState.updateStatus(`Not enough credits: need ${fmtNum(price - (appState.wallet.credits || 0))} more.`); return false; }
    appState.wallet.credits -= price; return true;
}
window.appState.buyItem = function(id, pay) {
    const it = catalogItems().find(c => c.id === id); if (!it) return;
    if (pay && !spendCredits(Number(it.price) || 0)) return;
    addToInventory(it);
    this.applyStateToUI(); this.saveProgress();
    this.updateStatus(`${it.name} added to your storage${pay && it.price ? ` (-${fmtNum(it.price)} credits)` : ''}.`);
};
window.appState.addStorageItem = function(form) {
    const f = new FormData(form);
    const pick = f.get('catalog');
    const src = (pick && pick !== '__custom') ? catalogItems().find(c => c.id === pick)
        : { name: (f.get('name') || '').trim(), category: f.get('category'), caliber: (f.get('caliber') || '').trim(), price: f.get('price') };
    if (!src || !src.name) { this.updateStatus('Pick an item or type its name.'); return; }
    if (f.get('pay') && !spendCredits(Number(src.price) || 0)) return;
    addToInventory(src); form.reset(); toggleCustomItem(form);
    this.applyStateToUI(); this.saveProgress();
};
window.appState.removeStorageItem = function(uid) {
    this.inventory = this.inventory.filter(i => i.uid !== uid);
    this.weaponSetups.forEach(su => { if (su.weapon === uid) su.weapon = ''; if (su.ammo === uid) su.ammo = ''; su.attachments = toArr(su.attachments).filter(x => x !== uid); });
    this.carry.pack = toArr(this.carry.pack).filter(x => x !== uid);
    this.applyStateToUI(); this.saveProgress();
};
window.appState.setCarrySlots = function(v) { this.carrySlots = Math.max(1, Math.min(30, Math.floor(Number(v) || 6))); this.applyStateToUI(); this.saveProgress(); };
window.appState.togglePack = function(uid) {
    const pack = toArr(this.carry.pack);
    if (pack.includes(uid)) this.carry.pack = pack.filter(x => x !== uid);
    else {
        if (pack.length >= this.carrySlots) { this.updateStatus(`Gear pack is full (${this.carrySlots}/${this.carrySlots}). Take something out first.`); return; }
        this.carry.pack = [...pack, uid];
    }
    this.applyStateToUI(); this.saveProgress();
};
window.appState.saveSetup = function(form) {
    const f = new FormData(form);
    if (!f.get('weapon')) { this.updateStatus('Pick a weapon for this setup.'); return; }
    const su = { id: f.get('id') || ('s' + Date.now()), name: (f.get('name') || '').trim() || (invItem(f.get('weapon')) || {}).name || 'Weapon setup', weapon: f.get('weapon'), ammo: f.get('ammo') || '', attachments: f.getAll('attachments') };
    const i = this.weaponSetups.findIndex(x => x.id === su.id);
    if (i >= 0) this.weaponSetups[i] = su; else this.weaponSetups.push(su);
    const slot = f.get('slot');
    if (slot === 'primary' || slot === 'secondary') { this.carry[slot] = su.id; if (this.carry[slot === 'primary' ? 'secondary' : 'primary'] === su.id) this.carry[slot === 'primary' ? 'secondary' : 'primary'] = null; }
    else if (!this.carry.primary) this.carry.primary = su.id;
    form.reset(); form.id.value = ''; form.querySelector('[type=submit]').textContent = 'Save weapon setup';
    this.applyStateToUI(); this.saveProgress();
};
window.appState.editSetup = function(id) {
    const su = setupById(id); const form = document.getElementById('setupForm'); if (!su || !form) return;
    renderLockerSelects();
    form.id.value = su.id; form.name.value = su.name; form.weapon.value = su.weapon || '';
    fillAmmoSelect(form.ammo, su.weapon, su.ammo || ''); fillAttachments(form, su.weapon, su.attachments);
    form.slot.value = this.carry.primary === id ? 'primary' : this.carry.secondary === id ? 'secondary' : '';
    form.querySelector('[type=submit]').textContent = 'Save changes';
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
};
window.appState.deleteSetup = function(id) {
    this.weaponSetups = this.weaponSetups.filter(x => x.id !== id);
    ['primary', 'secondary'].forEach(k => { if (this.carry[k] === id) this.carry[k] = null; });
    this.applyStateToUI(); this.saveProgress();
};
window.appState.equipSetup = function(id, slot) {
    const other = slot === 'primary' ? 'secondary' : 'primary';
    if (this.carry[other] === id) this.carry[other] = this.carry[slot] || null;
    this.carry[slot] = id;
    this.applyStateToUI(); this.saveProgress();
};
function fillAmmoSelect(sel, weaponUid, value) {
    if (!sel) return;
    const w = invItem(weaponUid);
    const ammo = toArr(appState.inventory).filter(isAmmo);
    const match = w && w.caliber ? ammo.filter(a => !a.caliber || a.caliber === w.caliber) : ammo;
    const list = match.length ? match : ammo;
    sel.innerHTML = '<option value="">Ammo</option>' + list.map(a => `<option value="${escapeHtml(a.uid)}">${escapeHtml(a.name)}${a.caliber ? ` (${escapeHtml(a.caliber)})` : ''}</option>`).join('');
    if (value !== undefined) sel.value = value;
    else if (list.length === 1) sel.value = list[0].uid;
}
window.fillAmmoSelect = fillAmmoSelect;
function fillAttachments(form, weaponUid, checked) {
    const box = form.querySelector('.su-attach'); if (!box) return;
    const keep = new Set(checked || [...box.querySelectorAll('input:checked')].map(c => c.value));
    const list = toArr(appState.inventory).filter(isAttachment);
    box.innerHTML = list.length ? list.map(o => `<label class="hunt-check"><input type="checkbox" name="attachments" value="${escapeHtml(o.uid)}"${keep.has(o.uid) ? ' checked' : ''}> ${escapeHtml(o.name)} <small>${escapeHtml(o.category)}</small></label>`).join('')
        : '<span style="font-size:0.75rem;color:#64748b;">Scopes, suppressors and other attachments you own show up here.</span>';
    box.dataset.sig = list.map(o => o.uid).join(',');
}
window.fillAttachments = fillAttachments;
function toggleCustomItem(form) { const custom = form.catalog.value === '__custom' || form.catalog.options.length <= 2; form.querySelectorAll('.custom-item').forEach(el => { el.hidden = !custom; }); }
window.toggleCustomItem = toggleCustomItem;
function applyLoadoutToHarvest(form, key) {
    const id = key === 'primary' || key === 'secondary' ? appState.carry[key] : key;
    const su = setupById(id);
    if (form.loadout) form.loadout.value = su ? key : '';
    if (!su) return;
    form.weapon.value = su.weapon || '';
    fillAmmoSelect(form.ammo, su.weapon, su.ammo || '');
}
window.applyLoadoutToHarvest = applyLoadoutToHarvest;
function setOptions(sel, html) { if (!sel) return; const v = sel.value; if (sel.innerHTML !== html) { sel.innerHTML = html; sel.value = v; } }
function renderLockerSelects() {
    const inv = toArr(appState.inventory), st = appState;
    const weaponOpts = '<option value="">Weapon</option>' + inv.filter(isWeapon).map(w => `<option value="${escapeHtml(w.uid)}">${escapeHtml(w.name)}${w.caliber ? ` (${escapeHtml(w.caliber)})` : ''}</option>`).join('');
    const ammoSig = (f) => inv.filter(isAmmo).map(a => a.uid).join(',') + '|' + f.weapon.value;
    const sf = document.getElementById('setupForm');
    if (sf) {
        setOptions(sf.weapon, weaponOpts);
        if (sf.ammo.dataset.sig !== ammoSig(sf)) { sf.ammo.dataset.sig = ammoSig(sf); fillAmmoSelect(sf.ammo, sf.weapon.value, sf.ammo.value); }
        const box = sf.querySelector('.su-attach');
        if (box && box.dataset.sig !== inv.filter(isAttachment).map(o => o.uid).join(',')) fillAttachments(sf, sf.weapon.value);
    }
    const hf = document.getElementById('harvestForm');
    if (hf && hf.weapon) {
        const p = setupById(st.carry.primary), s2 = setupById(st.carry.secondary);
        const others = toArr(st.weaponSetups).filter(x => x.id !== st.carry.primary && x.id !== st.carry.secondary);
        setOptions(hf.loadout, '<option value="">Weapon slot used</option>'
            + (p ? `<option value="primary">Primary: ${escapeHtml(p.name)}</option>` : '')
            + (s2 ? `<option value="secondary">Secondary: ${escapeHtml(s2.name)}</option>` : '')
            + others.map(o => `<option value="${escapeHtml(o.id)}">${escapeHtml(o.name)}</option>`).join(''));
        setOptions(hf.weapon, weaponOpts);
        if (!hf.dataset.touched && p && hf.loadout.value !== 'primary') applyLoadoutToHarvest(hf, 'primary');
        else if (hf.ammo.dataset.sig !== ammoSig(hf)) { hf.ammo.dataset.sig = ammoSig(hf); fillAmmoSelect(hf.ammo, hf.weapon.value, hf.ammo.value); }
    }
}
function renderLocker() {
    renderLockerSelects();
    const st = appState, inv = toArr(st.inventory);
    setVal('carrySlots', st.carrySlots);
    const pack = toArr(st.carry.pack).map(invItem).filter(Boolean);
    const weaponSlot = (key, label) => {
        const su = setupById(st.carry[key]);
        if (!su) return `<div class="wslot empty"><span class="cs-cat">${label}</span>Empty — pick a setup below</div>`;
        const att = toArr(su.attachments).map(invItem).filter(Boolean).map(x => x.name);
        const w = invItem(su.weapon), a = invItem(su.ammo);
        return `<div class="wslot"><span class="cs-cat">${label}</span><b>${escapeHtml(su.name)}</b>
            <div>${escapeHtml(w ? w.name : 'No weapon')}${w && w.caliber ? ` <small>${escapeHtml(w.caliber)}</small>` : ''}</div>
            <div class="ws-sub">🎯 ${escapeHtml(a ? a.name : 'No ammo')}</div>
            ${att.length ? `<div class="ws-sub">🔧 ${att.map(escapeHtml).join(' · ')}</div>` : ''}</div>`;
    };
    const carry = document.getElementById('carryPanel');
    if (carry) carry.innerHTML = `<div class="carry-head"><b>On your person</b></div>
        <div class="wslots">${weaponSlot('primary', 'Primary')}${weaponSlot('secondary', 'Secondary')}</div>
        <div class="carry-head" style="margin-top:10px;"><b>Gear pack</b> <span class="game-chip${pack.length > st.carrySlots ? ' over' : ''}">${pack.length}/${st.carrySlots} slots</span></div>
        <div class="carry-slots">${Array.from({ length: st.carrySlots }, (_, k) => pack[k] ? `<div class="carry-slot filled" onclick="appState.togglePack('${escapeHtml(pack[k].uid)}')" title="Take out of pack"><span class="cs-cat">${escapeHtml(pack[k].category)}</span>${escapeHtml(pack[k].name)}</div>` : '<div class="carry-slot">Empty</div>').join('')}</div>`;
    const los = document.getElementById('setupList');
    if (los) los.innerHTML = toArr(st.weaponSetups).map(su => {
        const tag = st.carry.primary === su.id ? 'Primary' : st.carry.secondary === su.id ? 'Secondary' : '';
        const att = toArr(su.attachments).map(invItem).filter(Boolean).map(x => x.name);
        return `<div class="trophy-card hunt-card${tag ? ' lo-active' : ''}"><div style="display:flex;justify-content:space-between;gap:8px;"><div style="flex:1">
            ${tag ? `<span class="trophy-rank rank-gold">${tag}</span>` : ''}<h3 style="color:#fff;font-size:0.95rem;">${escapeHtml(su.name)}</h3>
            <div style="font-size:0.78rem;color:#cbd5e1;">${escapeHtml(setupLabel(su))}</div>
            ${att.length ? `<div style="font-size:0.72rem;color:#94a3b8;">🔧 ${att.map(escapeHtml).join(' · ')}</div>` : ''}</div>
            <div style="display:flex;flex-direction:column;gap:6px;">
            ${tag !== 'Primary' ? `<button type="button" class="uni-search-btn" onclick="appState.equipSetup('${escapeHtml(su.id)}','primary')">Primary</button>` : ''}
            ${tag !== 'Secondary' ? `<button type="button" class="uni-search-btn" onclick="appState.equipSetup('${escapeHtml(su.id)}','secondary')">Secondary</button>` : ''}
            <button type="button" class="uni-search-btn" onclick="appState.editSetup('${escapeHtml(su.id)}')">Edit</button>
            <button type="button" class="uni-search-btn" onclick="appState.deleteSetup('${escapeHtml(su.id)}')">Delete</button></div></div></div>`;
    }).join('');
    const stor = document.getElementById('storageList');
    if (stor) {
        const groups = {};
        inv.forEach(i => { (groups[i.category] = groups[i.category] || []).push(i); });
        const inPack = new Set(toArr(st.carry.pack));
        stor.innerHTML = inv.length ? Object.keys(groups).sort((a, b) => ITEM_CATS.indexOf(a) - ITEM_CATS.indexOf(b)).map(cat => `<div class="stor-group"><h4>${escapeHtml(cat)} (${groups[cat].length})</h4>${groups[cat].map(i => `<div class="stor-item"><span>${escapeHtml(i.name)}${i.caliber ? ` <small>${escapeHtml(i.caliber)}</small>` : ''}</span><span style="display:flex;gap:4px;align-items:center;">${isPackItem(i) ? `<button type="button" class="pack-btn${inPack.has(i.uid) ? ' on' : ''}" onclick="appState.togglePack('${escapeHtml(i.uid)}')">${inPack.has(i.uid) ? '🎒 In pack' : '+ Pack'}</button>` : ''}<button type="button" class="stor-x" title="Remove from storage" onclick="appState.removeStorageItem('${escapeHtml(i.uid)}')">✕</button></span></div>`).join('')}</div>`).join('')
            : '<p style="color:#94a3b8;font-size:0.85rem;">Storage is empty. Add what you own, or buy it from the Shop.</p>';
    }
    document.querySelectorAll('[data-owned-for]').forEach(el => { const n = ownedCount(el.dataset.ownedFor); el.textContent = n ? `Owned ×${n}` : ''; });
}
function lockerPanelHtml(data) {
    const inp = 'class="uni-search-input hunt-input"';
    const cat = catalogItems();
    const byCat = {}; cat.forEach(c => { (byCat[c.category] = byCat[c.category] || []).push(c); });
    const catOpts = Object.keys(byCat).map(k => `<optgroup label="${escapeHtml(k)}">${byCat[k].map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}${c.price ? ` — ${fmtNum(c.price)} cr` : ''}</option>`).join('')}</optgroup>`).join('');
    const hid = cat.length ? ' hidden' : '';
    const two = (a, b) => `<div class="hunt-2col"><div class="hunt-form-col">${a}</div><div class="hunt-cards-col">${b}</div></div>`;
    const left = `
        <h4 class="form-title">Add to storage</h4>
        <form class="harvest-form" onsubmit="event.preventDefault(); appState.addStorageItem(this);">
            <select name="catalog" ${inp} onchange="toggleCustomItem(this.form)"><option value="">Pick an item…</option>${catOpts}<option value="__custom">Other (type it in)</option></select>
            <input name="name" placeholder="Item name" class="uni-search-input hunt-input custom-item"${hid}>
            <select name="category" class="uni-search-input hunt-input custom-item"${hid}>${ITEM_CATS.map(c => `<option>${c}</option>`).join('')}</select>
            <input name="caliber" placeholder="Caliber / gauge (weapons & ammo)" class="uni-search-input hunt-input custom-item"${hid}>
            <input name="price" type="number" min="0" placeholder="Price (credits)" class="uni-search-input hunt-input custom-item"${hid}>
            <label class="hunt-check"><input type="checkbox" name="pay"> Bought it now (take credits off)</label>
            <button type="submit" class="uni-search-btn">Add to storage</button>
        </form>
        <h4 class="form-title">Weapon setup (gun + attachments + ammo)</h4>
        <form id="setupForm" class="harvest-form" onsubmit="event.preventDefault(); appState.saveSetup(this);">
            <input type="hidden" name="id">
            <input name="name" placeholder="Setup name (e.g. Big game .308)" ${inp}>
            <select name="weapon" ${inp} onchange="fillAmmoSelect(this.form.ammo, this.value)"></select>
            <select name="ammo" ${inp}></select>
            <div class="su-attach" style="flex-basis:100%;display:flex;flex-wrap:wrap;gap:6px;"></div>
            <select name="slot" ${inp}><option value="">Don't equip yet</option><option value="primary">Put in Primary slot</option><option value="secondary">Put in Secondary slot</option></select>
            <button type="submit" class="uni-search-btn">Save weapon setup</button>
        </form>
        <h4 class="form-title">Gear pack slots</h4>
        <div class="harvest-form"><input id="carrySlots" type="number" min="1" max="30" ${inp} onchange="appState.setCarrySlots(this.value)"><span style="font-size:0.75rem;color:#94a3b8;flex-basis:100%;">6 without a backpack. Sprays, scents, callers and other gear go in the pack with "+ Pack" in Storage; they stay there whatever gun you swap to.</span></div>`;
    const right = `<div id="carryPanel" class="carry-panel"></div><h4 class="form-title">Weapon setups</h4><div id="setupList" class="hunt-card-list" style="margin-bottom:10px;"></div><h4 class="form-title">Storage</h4><div id="storageList" class="storage-list"></div>`;
    let html = buildFolder('🎒 Hunter Locker (Storage & Loadout)', two(left, right));
    if (cat.length) {
        html += buildFolder('🏪 Shop' + (data.shop && data.shop.verified === false ? ' <span class="game-chip">Not confirmed yet</span>' : ''), gridOf(cat.map(c => `
            <div class="trophy-card hunt-card"><span class="trophy-rank rank-silver">${escapeHtml(c.category)}</span>
            <h3 style="color:#fff;font-size:0.95rem;">${escapeHtml(c.name)}</h3>
            <div style="font-size:0.75rem;color:#94a3b8;">${[c.caliber, c.level ? `Level ${c.level}` : '', c.price ? `${fmtNum(c.price)} credits` : 'Price not recorded yet'].filter(Boolean).map(escapeHtml).join(' · ')}</div>
            ${c.desc ? `<div style="font-size:0.75rem;color:#cbd5e1;">${escapeHtml(c.desc)}</div>` : ''}
            ${c.price ? `<div class="price-meter wallet-meter" data-price="${Number(c.price)}"></div>` : ''}
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">${c.price ? `<button type="button" class="uni-search-btn" onclick="appState.buyItem('${escapeHtml(c.id)}', true)">Buy</button>` : ''}
            <button type="button" class="uni-search-btn" onclick="appState.buyItem('${escapeHtml(c.id)}', false)">I own this</button>
            <span class="game-chip" data-owned-for="${escapeHtml(c.id)}"></span></div></div>`)));
    }
    return html;
}

// ---- Campaign rank (from the "Climbing the Ranks" PSN trophy or typed in) + arsenal unlocks
const slugify = (t) => String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
function arsenalList(data) {
    const w = data.weapons || {}, roster = data.weapon_roster || {};
    const out = [], seen = new Set();
    const add = (cat, x) => { const name = typeof x === 'string' ? x : x.name; const k = slugify(name).replace(/_/g, ''); if (seen.has(k)) return; seen.add(k); out.push({ cat, name, ...(typeof x === 'object' ? x : {}) }); };
    toArr(w.rifles).forEach(x => add('Rifle', x));
    toArr(w.pistols).forEach(x => add('Pistol', x));
    toArr(w.secondaries).forEach(x => add('Secondary', x));
    toArr(roster.rifles).forEach(x => add('Rifle', x));
    toArr(roster.secondaries).forEach(x => add('Secondary', x));
    toArr(roster.pistols).forEach(x => add('Pistol', x));
    return out;
}
function weaponUnlockStatus(wp) {
    const st = appState, data = st.gameData || {};
    if (wp.unlocked_by_default) return { ok: true, text: 'Available from the start' };
    const req = String(wp.unlockRequirement || '');
    if (!req) return { ok: null, text: 'Unlock requirement not recorded yet' };
    const missionKey = (n) => Object.keys(data.missions || {}).find(k => data.missions[k] && Number(data.missions[k].number) === Number(n));
    let m;
    if ((m = req.match(/rank\s*(\d+)/i))) { const n = +m[1]; return { ok: (st.campaignRank || 0) >= n, text: `Rank ${st.campaignRank || 0}/${n}` }; }
    if ((m = req.match(/Kill Challenge in Mission\s*(\d+)/i))) { const k = missionKey(m[1]); const done = !!(k && st.missions[`kill_${k}`]?.completed); return { ok: done, text: done ? 'Kill challenge done' : 'Kill challenge not done yet' }; }
    if ((m = req.match(/Complete Mission\s*(\d+)/i))) { const k = missionKey(m[1]); const done = !!(k && st.missions[k]?.completed); return { ok: done, text: done ? 'Mission complete' : 'Mission not complete yet' }; }
    if (/propaganda/i.test(req)) {
        const ids = Object.values(data.missions || {}).map(x => x && x.propaganda_mission && x.propaganda_mission.id).filter(Boolean);
        const done = ids.filter(id => st.missions[id]?.completed).length;
        // The data doesn't say which propaganda missions are which type, so this is a guide; tick it when the game unlocks it.
        return { ok: null, text: `${done} propaganda mission${done === 1 ? '' : 's'} ticked so far · tick the weapon when it unlocks` };
    }
    return { ok: null, text: 'Tick it when you have it' };
}
function openRankPanel() {
    const h = [...document.querySelectorAll('#section-container .category-section > .category-header h2')].find(x => /Campaign Rank/.test(x.innerText));
    if (!h) return;
    const sec = h.closest('.category-section'); sec.classList.remove('section-collapsed');
    sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => { const i = document.getElementById('campaignRankInput'); if (i) i.focus({ preventScroll: true }); }, 500);
}
window.openRankPanel = openRankPanel;
function rankPanelHtml(data) {
    const cr = data.campaign_rank;
    const groups = {};
    arsenalList(data).forEach(wp => { (groups[wp.cat] = groups[wp.cat] || []).push(wp); });
    const cards = Object.entries(groups).map(([cat, list]) => `<h4 class="form-title">${escapeHtml(cat)}s</h4>` + gridOf(list.map(wp => buildItemCard({
        id: `wpn_${slugify(wp.name)}`, type: 'mission', badge: cat, badgeClass: 'rank-silver', title: wp.name,
        sub: wp.unlockRequirement || (wp.unlocked_by_default ? 'Available from the start' : ''),
        body: [wp.description, wp.audibleRange ? `Audible ${wp.audibleRange}` : '', wp.magazineSize ? `Mag ${wp.magazineSize}` : '', toArr(wp.pros).length ? `Pros: ${toArr(wp.pros).join(', ')}` : '', toArr(wp.cons).length ? `Cons: ${toArr(wp.cons).join(', ')}` : ''].filter(Boolean).join(' · '),
        ctx: 'weapon arsenal'
    }).replace("</h3>", `</h3><div class="wpn-status" data-wpn="${escapeHtml(slugify(wp.name))}"></div>`)))).join('');
    return buildFolder(`🎖️ Campaign Rank & Arsenal`, `
        <div class="rank-panel">
            <div><h4 class="form-title">Campaign rank</h4>
            <div class="harvest-form"><input id="campaignRankInput" type="number" min="1" max="${cr.max}" class="uni-search-input hunt-input" placeholder="Rank" onchange="appState.setCampaignRank(this.value)"></div>
            <div id="campaignRankMeter" class="wallet-meter"></div>
            <p id="campaignRankSource" style="font-size:0.72rem;color:#94a3b8;"></p>
            <p style="font-size:0.72rem;color:#64748b;">${escapeHtml(cr.note || '')}</p></div>
        </div>
        <p style="font-size:0.78rem;color:#cbd5e1;margin:8px 0;">Weapons unlock automatically here as you tick missions, kill challenges and propaganda missions, or as your rank goes up. Tick any weapon you already have.</p>
        ${cards}`);
}
window.appState.setCampaignRank = function(v) {
    const max = (this.gameData && this.gameData.campaign_rank && this.gameData.campaign_rank.max) || 40;
    const n = Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
    this.campaignRank = n || null; this.campaignRankSource = 'manual';
    this.applyStateToUI(); this.saveProgress();
};
function renderRankUI() {
    const data = appState.gameData || {}, cr = data.campaign_rank;
    if (!cr) return;
    const r = appState.campaignRank || 0;
    setVal('campaignRankInput', r || '');
    const meter = document.getElementById('campaignRankMeter');
    if (meter) meter.innerHTML = `Rank ${r}/${cr.max} ` + meterHtml(cr.max - r, cr.max, '').replace(/^<span class="wm-num[^>]*>.*?<\/span>/, '');
    const src = document.getElementById('campaignRankSource');
    if (src) src.textContent = appState.campaignRankSource === 'psn' ? 'Synced from your PlayStation trophy "Climbing the Ranks".' : (appState.psnStatus === 'none' ? `No PlayStation progress found for this game yet${appState.psnGamertag ? ` (${appState.psnGamertag})` : ''}. It appears after the PSN sync sees you play it.` : (r ? 'Entered by hand. Link your PSN in Settings to sync it.' : 'Type your rank or link your PSN in Settings.'));
    // Climbing the Ranks medal follows the rank
    if (cr.medal_id && appState.medals) {
        if (!appState.medals[cr.medal_id]) appState.medals[cr.medal_id] = { earned: false };
        appState.medals[cr.medal_id].earned = r >= cr.max;
        const mc = document.querySelector(`[data-id="${cr.medal_id}"]`);
        if (mc) { let el = mc.querySelector('.rank-progress'); if (!el) { el = document.createElement('div'); el.className = 'rank-progress wallet-meter'; mc.appendChild(el); } el.innerHTML = `Rank ${r}/${cr.max}`; }
    }
    // weapons: derived unlocks + manual ticks
    arsenalList(data).forEach(wp => {
        const id = `wpn_${slugify(wp.name)}`; const stt = weaponUnlockStatus(wp);
        if (stt.ok === true) { appState.missions[id] = appState.missions[id] || {}; appState.missions[id].completed = true; appState.missions[id].auto = true; }
        else if (appState.missions[id]?.auto) { appState.missions[id].completed = false; delete appState.missions[id].auto; }
        const el = document.querySelector(`.wpn-status[data-wpn="${slugify(wp.name)}"]`);
        if (el) { el.textContent = (stt.ok ? '🔓 ' : stt.ok === false ? '🔒 ' : '') + stt.text; el.className = 'wpn-status' + (stt.ok ? ' ok' : ''); }
    });
}

// ---- rendering
function renderWalletUI() {
    const w = appState.wallet || {};
    if (!document.getElementById('walletCredits')) return;
    setVal('walletCredits', w.credits || 0); setVal('walletLevel', w.level || 1); setVal('walletXp', w.xp || 0);
    const next = w.xpNext || xpNeededFor(w.level); setVal('walletXpNext', next || '');
    setVal('gameDay', w.gameDay || 1); setVal('gameTime', w.gameTime || '06:00');
    const reward = levelReward((w.level || 1) + 1);
    const lvMeter = document.getElementById('walletLevelMeter');
    if (lvMeter) lvMeter.innerHTML = (next ? `XP needed for level ${(w.level || 1) + 1}: ` + meterHtml(next - (w.xp || 0), next, 'XP') : 'Enter the XP needed for the next level (from the pause menu).')
        + (levelsData().max_level ? `<span class="game-chip">Max level ${levelsData().max_level}${levelsData().max_level_verified === false ? ' (unconfirmed)' : ''}</span>` : '')
        + (reward ? `<span class="game-chip">Level ${(w.level || 1) + 1} reward: ${fmtNum(reward.credits)} credits${reward.skill_points ? ` + ${reward.skill_points} skill point` : ''}${reward.unlocks ? ` + ${escapeHtml(reward.unlocks)}` : ''}${reward.inferred ? ' (estimated)' : ''}</span>` : '');
    document.querySelectorAll('.price-meter').forEach(el => { const p = Number(el.dataset.price || 0); el.innerHTML = 'Credits needed: ' + meterHtml(p - (w.credits || 0), p, ''); });

    const tally = document.getElementById('killTally');
    if (tally) {
        const counts = {};
        toArr(appState.harvestLog).forEach(h => { counts[h.species] = (counts[h.species] || 0) + 1; });
        const list = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
        tally.innerHTML = list.length ? `<div class="kt-head">Total kills: <b>${fmtNum(appState.harvestLog.length)}</b> · ${list.length} species</div><div class="kt-chips">${list.map(([sp, n]) => `<span class="game-chip">${escapeHtml(sp)} × ${n}</span>`).join('')}</div>` : '';
    }
    renderTrophyRoom();
    renderLocker();
    const log = document.getElementById('harvestLogList');
    if (log) {
        log.innerHTML = appState.harvestLog.length ? appState.harvestLog.slice().reverse().map(h => {
            if (h.photoId) loadTrophyPhoto(h.photoId);
            const photo = h.photoId && trophyPhotoCache[h.photoId];
            return `<div class="trophy-card hunt-card">
                ${photo ? `<img class="hunt-photo" src="${photo}" alt="Trophy photo">` : (h.photoId ? '<div class="hunt-photo hunt-photo-empty">Loading photo…</div>' : '')}
                <div style="display:flex;justify-content:space-between;gap:8px;"><div>
                <span class="trophy-rank rank-gold">${escapeHtml(h.huntRating || 'Harvest')}</span> ${h.taxidermy ? '<span class="trophy-rank rank-silver">Taxidermy</span>' : ''}
                <h3 style="color:#fff;font-size:0.95rem;margin-top:4px;">${escapeHtml(h.species)}${h.sex ? ` (${escapeHtml(h.sex)})` : ''}</h3>
                <div style="font-size:0.75rem;color:#94a3b8;">${'★'.repeat(h.stars || 0)} ${h.score ? `· Score ${escapeHtml(String(h.score))}` : ''} ${h.fitness ? `· Fitness ${escapeHtml(String(h.fitness))}%` : ''} ${h.age ? `· ${escapeHtml(String(h.age))} yrs` : ''} ${h.weight ? `· ${escapeHtml(String(h.weight))} lb` : ''}</div>
                <div style="font-size:0.8rem;color:#e2e8f0;">+${fmtNum(h.credits)} credits · +${fmtNum(h.xp)} XP ${h.weapon ? `· ${escapeHtml(h.weapon)}${h.ammo ? ` / ${escapeHtml(h.ammo)}` : ''}${toArr(h.attachments).length ? ` (${toArr(h.attachments).map(escapeHtml).join(', ')})` : ''}` : ''} ${h.hitOrgan ? `· ${escapeHtml(h.hitOrgan)}` : ''} ${h.shotDistance ? `· ${escapeHtml(String(h.shotDistance))} yd` : ''} ${h.notes ? `· ${escapeHtml(h.notes)}` : ''}</div>
                <div style="font-size:0.7rem;color:#64748b;">${h.gameDay ? `Game day ${escapeHtml(String(h.gameDay))} ${escapeHtml(h.gameTime || '')} · ` : ''}${escapeHtml(h.date || '')}</div></div>
                <div style="display:flex;flex-direction:column;gap:6px;">
                <button type="button" class="uni-search-btn" onclick="appState.toggleTaxidermy('${escapeHtml(h.id)}')" title="${h.taxidermy ? 'Remove from Trophy Room' : 'Add to Trophy Room'}">${h.taxidermy ? 'Unmount' : '🏆 Mount'}</button>
                <button type="button" class="uni-search-btn" onclick="appState.deleteHarvest('${escapeHtml(h.id)}')" title="Remove and take the credits/XP back off">Remove</button></div>
            </div></div>`; }).join('') : '<p style="color:#94a3b8;font-size:0.85rem;">No harvests logged yet.</p>';
    }

    const wl = document.getElementById('watchlistList');
    if (wl) {
        wl.innerHTML = appState.watchlist.length ? appState.watchlist.map(x => {
            const st = watchStatus(x); const lc = lifecycleFor(x.species); const stage = stageForAge(lc, st.ageNow);
            const pct = Math.max(0, Math.min(100, Math.round((st.daysLeft / Math.max(1, (x.maxAge - x.age) * 3)) * 100)));
            return `<div class="trophy-card hunt-card" style="border-left:4px solid ${st.color}">
                <div style="display:flex;justify-content:space-between;gap:8px;"><div style="flex:1">
                <span class="trophy-rank" style="background:${st.color};color:#020617">${st.urgency}</span>
                <h3 style="color:#fff;font-size:0.95rem;margin-top:4px;">${escapeHtml(x.name || 'Tracked animal')} — ${escapeHtml(x.species)}${x.sex ? ` (${escapeHtml(x.sex)})` : ''}</h3>
                <div style="font-size:0.78rem;color:#cbd5e1;">Age now ~${st.ageNow}/${escapeHtml(String(x.maxAge))} yrs${stage ? ` · ${stage}` : ''} · Fitness ${escapeHtml(String(x.fitness || '?'))}%${x.location ? ` · ${escapeHtml(x.location)}` : ''}</div>
                <div class="wallet-meter"><span class="wm-num">${st.daysLeft > 0 ? `${fmtGameSpan(st.daysLeft)} left` : 'Time is up'}</span><span class="wm-meter"><span style="width:${pct}%;background:${st.color}"></span></span></div>
                <div style="font-size:0.72rem;color:#94a3b8;">Seen game day ${escapeHtml(String(x.sightedDay))} ${escapeHtml(x.sightedTime || '')} · Dies around game day ${Math.floor(st.dieDay)}${lc && lc.conflict ? ' · lifecycle notes disagree, using the shorter max age' : ''}</div>
                <div style="font-size:0.78rem;color:#e2e8f0;margin-top:4px;">${st.msg}${x.notes ? ` · ${escapeHtml(x.notes)}` : ''}</div></div>
                <div style="display:flex;flex-direction:column;gap:6px;">
                    <button type="button" class="uni-search-btn" onclick="appState.editWatch('${escapeHtml(x.id)}')">Edit</button>
                    <button type="button" class="uni-search-btn" onclick="appState.harvestWatch('${escapeHtml(x.id)}')">Harvested</button>
                    <button type="button" class="uni-search-btn" onclick="appState.removeWatch('${escapeHtml(x.id)}')">Remove</button>
                </div></div></div>`; }).join('') : '<p style="color:#94a3b8;font-size:0.85rem;">No animals on your watchlist.</p>';
    }

    const wish = document.getElementById('wishlistList');
    if (wish) {
        wish.innerHTML = appState.wishlist.map(it => `<div class="trophy-card hunt-card"><div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;">
            <div style="flex:1"><h3 style="color:#fff;font-size:0.95rem;">${escapeHtml(it.name)}</h3><div class="wallet-meter">Credits needed: ${meterHtml(Number(it.price) - (w.credits || 0), Number(it.price), '')}</div></div>
            <button type="button" class="uni-search-btn" onclick="appState.removeWish('${escapeHtml(it.id)}')">Remove</button></div></div>`).join('') || '<p style="color:#94a3b8;font-size:0.85rem;">Nothing on your wishlist.</p>';
    }
}

// ---- actions
window.appState.applyLevelUps = function() {
    const w = this.wallet;
    let next = w.xpNext || xpNeededFor(w.level);
    while (next && w.xp >= next) {
        w.xp -= next; w.level += 1; w.xpNext = null;
        const r = levelReward(w.level);
        if (r && r.credits) w.credits = (w.credits || 0) + Number(r.credits);
        this.updateStatus(`Level up! Now level ${w.level}${r && r.credits ? ` (+${fmtNum(r.credits)} credits${r.inferred ? ', estimated' : ''})` : ''}.`);
        next = xpNeededFor(w.level);
    }
};
window.appState.setWalletText = function(field, value) {
    if (!/^pf_[a-z0-9_]+$/.test(field)) return;
    this.wallet[field] = String(value || '').trim().slice(0, 40);
    // Saves while typing (debounced) so nothing is lost if the page reloads mid-entry.
    clearTimeout(this._pfSaveTimer);
    this._pfSaveTimer = setTimeout(() => this.saveProgress(), 700);
};
window.appState.setWalletHours = function(field, value) {
    if (!/^pfh_[a-z0-9_]+$/.test(field)) return;
    this.wallet[field] = Math.max(0, Math.round((Number(value) || 0) * 10) / 10); this.saveProgress();
};
window.appState.setWallet = function(field, value) {
    if (field === 'gameTime') this.wallet.gameTime = value || '00:00';
    else {
        const n = String(field).startsWith('res_') ? parseCompactNumber(value) : Math.max(0, Math.floor(Number(value) || 0));
        if (field === 'level') { this.wallet.level = Math.max(1, n); this.wallet.xpNext = null; }
        else if (field === 'tier_one' || field === 'tier' || field === 'tier_points') {
            if (window.WWWildlandsTier) WWWildlandsTier.applyWalletField(this.wallet, field, value);
        }
        else if (field === 'xpNext') this.wallet.xpNext = n || null;
        else if (field === 'gameDay') this.wallet.gameDay = Math.max(1, n);
        else { this.wallet[field] = n; countResourcePickups(this, field); }
        if (field === 'xp') this.applyLevelUps();
    }
    this.applyStateToUI(); this.saveProgress();
};
window.appState.addHarvest = async function(form) {
    const f = new FormData(form);
    const h = {
        id: 'h' + Date.now(), species: f.get('species') || 'Unknown', sex: f.get('sex') || '',
        credits: Math.max(0, Math.floor(Number(f.get('credits')) || 0)), xp: Math.max(0, Math.floor(Number(f.get('xp')) || 0)),
        fitness: f.get('fitness') || '', score: f.get('score') || '', stars: Number(f.get('stars')) || 0, age: f.get('age') || '', weight: f.get('weight') || '',
        huntRating: f.get('huntRating') || '', notes: f.get('notes') || '', taxidermy: !!f.get('taxidermy'),
        hitOrgan: f.get('hitOrgan') || '', shotDistance: f.get('shotDistance') || '',
        loadout: (() => { const k = f.get('loadout'); const su = setupById(k === 'primary' || k === 'secondary' ? appState.carry[k] : k); return su ? `${k === 'primary' ? 'Primary: ' : k === 'secondary' ? 'Secondary: ' : ''}${su.name}` : ''; })(),
        attachments: (() => { const k = f.get('loadout'); const su = setupById(k === 'primary' || k === 'secondary' ? appState.carry[k] : k); return su ? toArr(su.attachments).map(invItem).filter(Boolean).map(x => x.name) : []; })(),
        weapon: (invItem(f.get('weapon')) || {}).name || '', ammo: (invItem(f.get('ammo')) || {}).name || '',
        gameDay: this.wallet.gameDay, gameTime: this.wallet.gameTime, date: new Date().toLocaleString()
    };
    const file = f.get('photo');
    if (h.taxidermy && file && file.size) await uploadTrophyPhoto(h, file);
    this.harvestLog.push(h);
    this.wallet.credits = (this.wallet.credits || 0) + h.credits;
    this.wallet.xp = (this.wallet.xp || 0) + h.xp;
    this.applyLevelUps();
    form.reset();
    const pf = form.querySelector('.harvest-photo-field'); if (pf) pf.hidden = true;
    delete form.dataset.touched; if (this.carry.primary) applyLoadoutToHarvest(form, 'primary');
    this.applyStateToUI(); this.saveProgress();
    this.updateStatus(`Harvest saved: +${fmtNum(h.credits)} credits, +${fmtNum(h.xp)} XP.`);
};
window.appState.deleteHarvest = function(id) {
    const i = this.harvestLog.findIndex(h => h.id === id); if (i < 0) return;
    const h = this.harvestLog.splice(i, 1)[0];
    this.wallet.credits = Math.max(0, (this.wallet.credits || 0) - (h.credits || 0));
    this.wallet.xp = Math.max(0, (this.wallet.xp || 0) - (h.xp || 0));
    if (h.photoId) { const ref = photoDocRef(h.photoId); if (ref) ref.delete().catch(() => {}); delete trophyPhotoCache[h.photoId]; }
    this.applyStateToUI(); this.saveProgress();
};
async function uploadTrophyPhoto(h, file) {
    const ref = photoDocRef(h.id);
    if (!ref) { appState.updateStatus('Sign in to save trophy photos (they are stored with your account).'); return false; }
    try {
        const data = await compressImage(file);
        await ref.set({ data, species: h.species, harvestId: h.id, createdAt: new Date().toISOString() });
        h.photoId = h.id; trophyPhotoCache[h.id] = data;
        return true;
    } catch (e) { console.warn('[Trophy photo]', e); appState.updateStatus(`Photo not saved: ${e.message}`); return false; }
}
window.appState.toggleTaxidermy = function(id) {
    const h = this.harvestLog.find(x => x.id === id); if (!h) return;
    h.taxidermy = !h.taxidermy;
    if (!h.taxidermy && h.photoId) { const ref = photoDocRef(h.photoId); if (ref) ref.delete().catch(() => {}); delete trophyPhotoCache[h.photoId]; delete h.photoId; }
    this.applyStateToUI(); this.saveProgress();
};
window.appState.setTrophyPhoto = async function(id, input) {
    const h = this.harvestLog.find(x => x.id === id); const file = input.files && input.files[0];
    if (!h || !h.taxidermy || !file) return;
    this.updateStatus('Uploading trophy photo...');
    if (await uploadTrophyPhoto(h, file)) { this.updateStatus('Trophy photo saved.'); this.saveProgress(); }
    this.applyStateToUI();
    if (document.getElementById('trophyModal')) openTrophy(id);
};
window.appState.saveWatch = function(form) {
    const f = new FormData(form);
    const id = f.get('id') || ('w' + Date.now());
    const entry = {
        id, name: f.get('name') || '', species: f.get('species') || '', sex: f.get('sex') || '',
        fitness: f.get('fitness') || '', age: Math.max(1, Math.floor(Number(f.get('age')) || 1)),
        maxAge: Math.max(1, Math.floor(Number(f.get('maxAge')) || 1)), location: f.get('location') || '', notes: f.get('notes') || '',
        sightedDay: Math.max(1, Math.floor(Number(f.get('sightedDay')) || this.wallet.gameDay || 1)), sightedTime: f.get('sightedTime') || this.wallet.gameTime || '06:00'
    };
    const i = this.watchlist.findIndex(x => x.id === id);
    if (i >= 0) this.watchlist[i] = entry; else this.watchlist.push(entry);
    form.reset(); form.id.value = ''; form.querySelector('[type=submit]').textContent = 'Add to watchlist';
    fillWatchDefaults(form);
    this.applyStateToUI(); this.saveProgress();
};
window.appState.editWatch = function(id) {
    const x = this.watchlist.find(w => w.id === id); const form = document.getElementById('watchForm'); if (!x || !form) return;
    ['id', 'name', 'species', 'sex', 'fitness', 'age', 'maxAge', 'location', 'notes', 'sightedDay', 'sightedTime'].forEach(k => { if (form[k]) form[k].value = x[k] ?? ''; });
    form.querySelector('[type=submit]').textContent = 'Save changes';
    form.closest('.category-section')?.classList.remove('section-collapsed');
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
};
window.appState.harvestWatch = function(id) {
    const x = this.watchlist.find(w => w.id === id); const form = document.getElementById('harvestForm'); if (!x || !form) return;
    form.species.value = x.species; form.sex.value = x.sex || ''; form.fitness.value = x.fitness || ''; form.age.value = watchStatus(x).ageNow;
    form.notes.value = x.name ? `Watchlist: ${x.name}` : '';
    this.watchlist = this.watchlist.filter(w => w.id !== id);
    this.applyStateToUI(); this.saveProgress();
    form.closest('.category-section')?.classList.remove('section-collapsed');
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    this.updateStatus('Fill in the credits and XP from the harvest screen, then save.');
};
window.appState.removeWatch = function(id) { this.watchlist = this.watchlist.filter(w => w.id !== id); this.applyStateToUI(); this.saveProgress(); };
window.appState.addWish = function(form) {
    const f = new FormData(form); const price = Math.max(0, Math.floor(Number(f.get('price')) || 0));
    if (!f.get('name') || !price) return;
    this.wishlist.push({ id: 'w' + Date.now(), name: f.get('name'), price }); form.reset(); this.applyStateToUI(); this.saveProgress();
};
window.appState.removeWish = function(id) { this.wishlist = this.wishlist.filter(w => w.id !== id); this.applyStateToUI(); this.saveProgress(); };
function fillWatchDefaults(form) {
    const lc = lifecycleFor(form.species.value);
    if (lc && !form.maxAge.value) form.maxAge.value = lc.max;
    const hint = document.getElementById('watchLifeHint');
    if (hint) hint.textContent = lc ? `Lifecycle: max ${lc.max} yrs · Young ${lc.young} · Adult ${lc.adult} · Mature ${lc.mature}${lc.conflict ? ` (notes disagree: ${lc.reported.join(' or ')} yrs)` : ''}` : 'No lifecycle data for this species yet; enter its max age.';
}
window.fillWatchDefaults = fillWatchDefaults;

// Editable "what I have" counters (skill points, gasoline, ...). Listed in the
// game JSON as resources: [{ id, name, emoji, hint }]. Saved with the wallet.
// "What can I unlock next?": every skill's next rank, checked against the numbers typed into the resource counters.
function nextUnlocksList() {
    const out = [], have = {};
    Object.keys(RES_LABELS).forEach(k => { have[k] = resHave(k); });
    Object.entries(appState.collectibles || {}).forEach(([gk, grp]) => {
        Object.values((grp && grp.items) || {}).forEach(it => {
            if (!it || !Array.isArray(it.rank_costs)) return;
            const lvl = Number(it.level) || 0; if (lvl >= it.rank_costs.length) return;
            const c = it.rank_costs[lvl], parts = rankCostParts(c); if (!parts.length) return;
            const lock = it.unlock_level && (Number(appState.wallet && appState.wallet.level) || 1) < Number(it.unlock_level) ? Number(it.unlock_level) : 0;
            const missing = parts.filter(([k, n]) => have[k] < n).map(([k, n]) => [k, n - have[k]]);
            out.push({ name: it.name, rank: lvl + 1, effect: c.effect || '', parts, missing, lock, total: parts.reduce((a, [, n]) => a + n, 0) });
        });
    });
    out.sort((a, b) => ((a.lock ? 1 : 0) - (b.lock ? 1 : 0)) || (a.missing.length - b.missing.length) || (a.total - b.total));
    return out;
}
function nextUnlocksHtml() {
    const list = nextUnlocksList();
    if (!list.length) return '<div class="muted">Nothing left to unlock, or the skill list is still loading.</div>';
    const fmt = (parts) => parts.map(([k, n]) => `${RES_LABELS[k].emoji} ${Number(n).toLocaleString()}`).join(' ');
    const row = (r) => `<div style="padding:6px 0;border-top:1px solid #334155;font-size:0.82rem;color:#e2e8f0"><b>${escapeHtml(r.name)}</b> rank ${r.rank}${r.effect ? ' (' + escapeHtml(r.effect) + ')' : ''} <span style="color:#94a3b8">costs ${fmt(r.parts)}</span>${r.lock ? ` <span style="color:#fbbf24">needs level ${r.lock}</span>` : (r.missing.length ? ` <span style="color:#f87171">short ${fmt(r.missing)}</span>` : ' <span style="color:#22c55e;font-weight:700">you can buy this now</span>')}</div>`;
    const now = list.filter(r => !r.lock && !r.missing.length), soon = list.filter(r => !(!r.lock && !r.missing.length));
    return (now.length ? `<div style="font-weight:700;color:#22c55e;margin-bottom:2px">Affordable now (${now.length})</div>` + now.slice(0, 8).map(row).join('') : '<div class="muted">Nothing affordable with the numbers you entered.</div>')
        + (soon.length ? `<div style="font-weight:700;color:#94a3b8;margin:10px 0 2px">Closest next</div>` + soon.slice(0, 6).map(row).join('') : '');
}
function playBetterHtml(data) {
    const pb = data && data.play_better; const tips = pb ? toArr(pb.tips) : [];
    return `
    <section class="category-section">
        ${categoryHeaderHtml(`🧭 ${escapeHtml((pb && pb.title) || 'What to unlock next')}`)}
        <div class="section-content">
            <div id="wlNext">${nextUnlocksHtml()}</div>
            ${tips.length ? `<div style="font-weight:700;color:#e2e8f0;margin:12px 0 4px">Tips</div><ul style="margin:0;padding-left:18px;color:#cbd5e1;font-size:0.82rem;line-height:1.5">${tips.map(t => `<li>${escapeHtml(t)}</li>`).join('')}</ul>` : ''}
        </div>
    </section>`;
}

// Generic "Controls" panel: any game JSON with a `controls` key
// ({ title, note, layouts:[{platform,name,sections:[{title,rows:[{button,action}]}]}], sources })
// gets a collapsible button-reference card with one tab per platform.
function controlsHtml(data) {
    const c = data && data.controls; if (!c) return '';
    const layouts = toArr(c.layouts).filter(l => l && toArr(l.sections).length);
    if (!layouts.length) return '';
    const tabBtn = (l, i) => `<button type="button" data-ctl-tab="${i}" onclick="(function(b){var s=b.closest('section');s.querySelectorAll('[data-ctl-tab]').forEach(function(x){var on=x===b;x.style.background=on?'#2563eb':'#1e293b';x.style.color=on?'#fff':'#cbd5e1';});s.querySelectorAll('[data-ctl-pane]').forEach(function(p){p.style.display=p.getAttribute('data-ctl-pane')===b.getAttribute('data-ctl-tab')?'':'none';});})(this)" style="border:1px solid #334155;border-radius:999px;padding:4px 12px;font-size:0.85rem;cursor:pointer;background:${i ? '#1e293b' : '#2563eb'};color:${i ? '#cbd5e1' : '#fff'}">${escapeHtml(l.name || l.platform || ('Layout ' + (i + 1)))}</button>`;
    const sec = (s) => `<div style="break-inside:avoid;margin-bottom:12px"><div style="font-weight:700;color:#e2e8f0;margin-bottom:4px">${escapeHtml(s.title || '')}</div><table style="width:100%;border-collapse:collapse;font-size:0.88rem">${toArr(s.rows).map(r => `<tr style="border-top:1px solid #334155"><td style="padding:4px 8px 4px 0;color:#93c5fd;white-space:nowrap;vertical-align:top;font-weight:600">${escapeHtml(r.button || '')}</td><td style="padding:4px 0;color:#cbd5e1">${escapeHtml(r.action || '')}</td></tr>`).join('')}</table></div>`;
    return `
    <section class="category-section section-collapsed" data-cat-key="controls">
        ${categoryHeaderHtml(`🎮 ${escapeHtml(c.title || 'Controls')}`)}
        <div class="section-content">
            ${c.note ? `<p style="color:#94a3b8;font-size:0.82rem;margin:0 0 10px">${escapeHtml(c.note)}</p>` : ''}
            ${layouts.length > 1 ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${layouts.map(tabBtn).join('')}</div>` : ''}
            ${layouts.map((l, i) => `<div data-ctl-pane="${i}" style="${i ? 'display:none;' : ''}columns:2 320px;column-gap:24px">${toArr(l.sections).map(sec).join('')}</div>`).join('')}
            ${sourcesLineHtml(c.sources)}
        </div>
    </section>`;
}
function sourcesLineHtml(list) {
    const srcs = toArr(list).filter(s => s && /^https?:\/\//.test(s.url || ''));
    return srcs.length ? `<div style="font-size:0.75rem;color:#64748b;margin-top:6px">Sources: ${srcs.map(s => `<a href="${escapeHtml(s.url)}" target="_blank" rel="noopener" style="color:#64748b">${escapeHtml(s.title || s.url)}</a>`).join(' · ')}</div>` : '';
}
// Generic "Guides" panel: any game JSON with a `guides` list
// ([{ id, title, summary, sections:[{title, ordered, points:[]}], sources }])
// gets one collapsible how-to card per guide.
function guidesHtml(data) {
    const guides = toArr(data && data.guides).filter(g => g && g.title);
    if (!guides.length) return '';
    const sec = (s) => { const tag = s.ordered ? 'ol' : 'ul'; return `<div style="break-inside:avoid;margin-bottom:10px"><div style="font-weight:700;color:#e2e8f0;margin-bottom:4px">${escapeHtml(s.title || '')}</div><${tag} style="margin:0;padding-left:20px;color:#cbd5e1;font-size:0.88rem;line-height:1.5">${toArr(s.points).map(p => `<li>${escapeHtml(p)}</li>`).join('')}</${tag}></div>`; };
    return guides.map(g => `
    <section class="category-section section-collapsed" id="guide-${escapeHtml(g.id || '')}" data-cat-key="guides">
        ${categoryHeaderHtml(`📘 ${escapeHtml(g.title)}`)}
        <div class="section-content">
            ${g.summary ? `<p style="color:#cbd5e1;font-size:0.9rem;margin:0 0 10px">${escapeHtml(g.summary)}</p>` : ''}
            <div style="columns:2 320px;column-gap:24px">${toArr(g.sections).map(sec).join('')}</div>
            ${sourcesLineHtml(g.sources)}
        </div>
    </section>`).join('');
}

function wildlandsTierControlsHtml(wallet, idPrefix) {
    const w = wallet || {};
    const tierApi = window.WWWildlandsTier;
    if (!tierApi) return '';
    const info = tierApi.read(w);
    if (!info.unlocked && !info.active) return '';
    const prefix = idPrefix || 'wlTier';
    return `<div class="wl-tier" id="${prefix}Box">
        <div class="wl-tier-h"><b>${info.active ? 'TIER ONE MODE' : 'Tier One Mode'}</b>
            <span>${info.active ? escapeHtml(info.label) : 'Available at level 30'}</span></div>
        <button type="button" class="wl-tier-btn${info.active ? ' on' : ''}" id="${prefix}Toggle"
            onclick="appState.setWallet('tier_one', ${info.active ? '0' : '1'})">${info.active ? 'Deactivate Tier One Mode' : 'Activate Tier One Mode'}</button>
        ${info.active ? `<div class="res-grid">
            <label class="res-box"><span class="res-name">Tier (50 → 1)</span>
                <input class="uni-search-input res-input" id="${prefix}Level" type="number" min="1" max="50" inputmode="numeric" value="${info.tier}" onchange="appState.setWallet('tier', this.value)"></label>
            <label class="res-box"><span class="res-name">Tier points${info.need ? ' / ' + info.need : ''}</span>
                <input class="uni-search-input res-input" id="${prefix}Points" type="number" min="0" inputmode="numeric" value="${info.points}" onchange="appState.setWallet('tier_points', this.value)"></label>
        </div>
        <p class="wl-tier-note">Tier points are optional. Next tier needs ${info.need || 0}. Supplies bonus +${info.supplies}% · Tier points bonus +${info.tierPointsBonus}%.</p>` : ''}
    </div>`;
}
function syncWildlandsTierUi(wallet) {
    if (typeof document === 'undefined') return;
    [['wildlandsLevelInput2', 'wlTierProfile'], ['wildlandsLevelInput', 'wlTierHud']].forEach(([inputId, prefix]) => {
        const box = document.getElementById(prefix + 'Box');
        const html = wildlandsTierControlsHtml(wallet, prefix);
        if (box) {
            if (!html) { box.remove(); return; }
            const wrap = document.createElement('div');
            wrap.innerHTML = html;
            if (wrap.firstChild) box.replaceWith(wrap.firstChild);
            return;
        }
        if (!html) return;
        const input = document.getElementById(inputId);
        const anchor = input && (input.closest('label') || input.parentElement);
        if (anchor) anchor.insertAdjacentHTML('afterend', html);
    });
}
function profilePanelHtml(data) {
    const pp = data && data.player_profile; if (!pp) return '';
    const w = (appState.wallet) || {};
    const groups = toArr(pp.groups).filter(g => g && toArr(g.fields).length);
    return `
    <section class="category-section">
        ${categoryHeaderHtml(`🪪 ${escapeHtml(pp.title || 'My profile')}`)}
        <div class="section-content">
            <p style="color:var(--text-muted); font-size:0.8rem; margin-bottom:10px;">${escapeHtml(pp.note || '')}</p>
            <div class="res-grid" style="margin-bottom:8px">
                <label class="res-box"><span class="res-name">🎖️ Player Level</span>
                    <input class="uni-search-input res-input" id="wildlandsLevelInput2" type="number" min="1" inputmode="numeric" value="${Number(w.level) || 1}" onchange="appState.setWallet('level', this.value)"></label>
            </div>
            ${wildlandsTierControlsHtml(w, 'wlTierProfile')}
            ${groups.map(g => `<div style="font-weight:700;color:#e2e8f0;margin:10px 0 4px">${escapeHtml(g.name)}</div><div class="res-grid">${toArr(g.fields).filter(f => f && f.id).map(f => `
                <label class="res-box"><span class="res-name">${escapeHtml(f.emoji || '')} ${escapeHtml(f.name)}${f.unit ? ' <span style="color:#94a3b8">(' + escapeHtml(f.unit.trim()) + ')</span>' : ''}</span>
                    <input class="uni-search-input res-input" data-pf="${escapeHtml(f.id)}" type="text" maxlength="40" placeholder="${escapeHtml(f.hint || '')}" value="${escapeHtml(w['pf_' + f.id] || '')}" oninput="appState.setWalletText('pf_${escapeHtml(f.id)}', this.value)"></label>`).join('')}</div>`).join('')}
        </div>
    </section>`;
}

function resourcePanelHtml(data) {
    const raw = toArr(data && data.resources).filter(r => r && r.id && r.name);
    if (!raw.length) return '';
    const byId = {};
    raw.forEach(r => { byId[r.id] = r; });
    const list = WL_HUD_ORDER.map(id => byId[id]).filter(Boolean).concat(raw.filter(r => !WL_HUD_META[r.id]));
    const hudItem = (r) => {
        const meta = WL_HUD_META[r.id] || { file: '', label: r.name };
        const label = meta.label || r.name;
        const n = parseCompactNumber(appState.wallet && appState.wallet['res_' + r.id]);
        const hint = r.hint || label;
        const icon = meta.file
            ? `<img src="${escapeHtml(wmHudIconUrl(meta.file))}" alt="${escapeHtml(label)}" width="32" height="32">`
            : `<span class="res-name">${escapeHtml(r.emoji || '')}</span>`;
        return `
                <label class="wl-hud-item" title="${escapeHtml(label)}: ${n}. ${escapeHtml(hint)}">
                    ${icon}
                    <input class="uni-search-input res-input" data-res="${escapeHtml(r.id)}" type="text" inputmode="text" autocomplete="off" spellcheck="false" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}: ${n}" value="${escapeHtml(formatCompactK(n))}" onblur="appState.setWallet('res_${escapeHtml(r.id)}', this.value)" onkeydown="if(event.key==='Enter'){event.preventDefault();this.blur();}">
                    <span class="wl-hud-name">${escapeHtml(label)}</span>
                </label>`;
    };
    return `
    <section class="category-section">
        ${categoryHeaderHtml(`🎒 ${escapeHtml(data.resources_title || 'Resources I have')}`)}
        <div class="section-content">
            <p style="color:var(--text-muted); font-size:0.8rem; margin-bottom:10px;">${escapeHtml(data.resources_note || 'Type in what your game shows. It saves automatically.')}</p>
            ${data.resources_cost_note ? `<p style="color:#94a3b8; font-size:0.72rem; margin:-4px 0 10px;">${escapeHtml(data.resources_cost_note)}</p>` : ''}
            <div id="resRemaining" class="res-remaining"></div>
            <label class="res-box wl-hud-level" title="Your in-game player level. Skills locked behind a level show it here once you're high enough.">
                <span class="res-name">🎖️ Player Level</span>
                <input class="uni-search-input res-input" id="wildlandsLevelInput" type="number" min="1" inputmode="numeric" value="${Number(appState.wallet && appState.wallet.level) || 1}" onchange="appState.setWallet('level', this.value)">
            </label>
            ${wildlandsTierControlsHtml(appState.wallet, 'wlTierHud')}
            <div class="wl-hud" role="group" aria-label="Wildlands skill points and resources">
                ${list.map(hudItem).join('')}
            </div>
        </div>
    </section>`;
}

function walletPanelHtml(data) {
    const speciesOpts = toArr(data.species).map(s => s && s.name).filter(Boolean).sort().map(n => `<option>${escapeHtml(n)}</option>`).join('');
    const inp = 'class="uni-search-input hunt-input"';
    const two = (formHtml, cardsHtml) => `<div class="hunt-2col"><div class="hunt-form-col">${formHtml}</div><div class="hunt-cards-col">${cardsHtml}</div></div>`;
    return `
    <section class="category-section section-collapsed">
        ${categoryHeaderHtml('💰 Hunter Wallet & Clock')}
        <div class="section-content">
            <div class="mission-detail">
                <div><h4>Credits</h4><input id="walletCredits" type="number" min="0" ${inp} onchange="appState.setWallet('credits', this.value)"></div>
                <div><h4>Level</h4><input id="walletLevel" type="number" min="1" ${inp} onchange="appState.setWallet('level', this.value)"></div>
                <div><h4>Current XP</h4><input id="walletXp" type="number" min="0" ${inp} onchange="appState.setWallet('xp', this.value)"></div>
                <div><h4>XP needed for next level</h4><input id="walletXpNext" type="number" min="0" ${inp} onchange="appState.setWallet('xpNext', this.value)"></div>
                <div><h4>In-game day</h4><input id="gameDay" type="number" min="1" ${inp} onchange="appState.setWallet('gameDay', this.value)"></div>
                <div><h4>In-game time</h4><input id="gameTime" type="time" ${inp} onchange="appState.setWallet('gameTime', this.value)"></div>
            </div>
            <div id="walletLevelMeter" class="wallet-meter" style="margin:10px 0;"></div>
            <p style="font-size:0.75rem;color:#94a3b8;">Update the in-game day and time when you play; watchlist countdowns use it (3 in-game days = 1 year).</p>
        </div>
    </section>
    ${buildFolder('🎯 Watchlist (countdown to old age)', two(`
        <form id="watchForm" class="harvest-form" onsubmit="event.preventDefault(); appState.saveWatch(this);">
            <input type="hidden" name="id">
            <input name="name" placeholder="Name / label (e.g. Big 10-point)" ${inp}>
            <select name="species" ${inp} onchange="this.form.maxAge.value=''; fillWatchDefaults(this.form)">${speciesOpts}</select>
            <select name="sex" ${inp}><option value="">Sex</option><option>Male</option><option>Female</option></select>
            <input name="fitness" type="number" step="0.1" min="0" max="100" placeholder="Fitness %" ${inp}>
            <input name="age" type="number" min="1" placeholder="Age now (yrs)" required ${inp}>
            <input name="maxAge" type="number" min="1" placeholder="Max age (yrs)" required ${inp}>
            <input name="sightedDay" type="number" min="1" placeholder="Seen on game day (blank = now)" title="Leave blank to use the current in-game day/time" ${inp}>
            <input name="sightedTime" type="time" ${inp}>
            <input name="location" placeholder="Where (region / need zone)" ${inp}>
            <input name="notes" placeholder="Notes" ${inp}>
            <div id="watchLifeHint" style="font-size:0.72rem;color:#94a3b8;flex-basis:100%;"></div>
            <button type="submit" class="uni-search-btn">Add to watchlist</button>
        </form>`, '<div id="watchlistList" class="hunt-card-list"></div>'))}
    ${buildFolder('📒 Harvest Log & Kill Tally', two(`
        <form id="harvestForm" class="harvest-form" onsubmit="event.preventDefault(); appState.addHarvest(this);">
            <select name="loadout" ${inp} onchange="this.form.dataset.touched='1'; applyLoadoutToHarvest(this.form, this.value)"></select>
            <select name="weapon" ${inp} onchange="this.form.dataset.touched='1'; fillAmmoSelect(this.form.ammo, this.value)"></select>
            <select name="ammo" ${inp} onchange="this.form.dataset.touched='1'"></select>
            <select name="species" ${inp}>${speciesOpts}</select>
            <select name="sex" ${inp}><option value="">Sex</option><option>Male</option><option>Female</option></select>
            <input name="credits" type="number" min="0" placeholder="Credits earned (sell price)" required ${inp}>
            <input name="xp" type="number" min="0" placeholder="XP earned" ${inp}>
            <input name="fitness" type="number" step="0.1" min="0" max="100" placeholder="Fitness %" ${inp}>
            <input name="age" type="number" min="1" placeholder="Age (yrs)" ${inp}>
            <input name="weight" type="number" step="0.1" placeholder="Weight (lb)" ${inp}>
            <input name="score" type="number" step="0.1" placeholder="Total trophy score" ${inp}>
            <select name="stars" ${inp}><option value="0">Trophy stars</option><option value="1">★</option><option value="2">★★</option><option value="3">★★★</option><option value="4">★★★★</option><option value="5">★★★★★</option></select>
            <input name="huntRating" placeholder="Hunt rating (e.g. S++)" ${inp}>
            <select name="hitOrgan" ${inp}><option value="">Shot placement</option><option>Heart</option><option>Lungs</option><option>Heart & lungs</option><option>Liver</option><option>Neck / spine</option><option>Head</option><option>Other</option></select>
            <input name="shotDistance" type="number" min="0" placeholder="Shot distance (yd)" ${inp}>
            <input name="notes" placeholder="Notes" ${inp}>
            <label class="hunt-check"><input type="checkbox" name="taxidermy" onchange="this.form.querySelector('.harvest-photo-field').hidden = !this.checked"> 🏆 Taxidermy (adds to Trophy Room)</label>
            <label class="hunt-file harvest-photo-field" hidden>📷 Trophy photo <input type="file" name="photo" accept="image/*"></label>
            <button type="submit" class="uni-search-btn">Save harvest</button>
        </form>`, '<div id="killTally" class="kill-tally"></div><div id="harvestLogList" class="hunt-card-list"></div>'))}
    ${buildFolder('🏆 Trophy Room (Taxidermy)', '<div id="trophySlideshow"></div><div id="trophyGrid" class="trophy-room-grid"></div>')}
    ${buildFolder('🛒 Wishlist (weapons, gear...)', two(`
        <form class="harvest-form" onsubmit="event.preventDefault(); appState.addWish(this);">
            <input name="name" placeholder="Item (e.g. Primacy Superior 7700)" required ${inp}>
            <input name="price" type="number" min="1" placeholder="Price in credits" required ${inp}>
            <button type="submit" class="uni-search-btn">Add</button>
        </form>`, '<div id="wishlistList" class="hunt-card-list"></div>'))}`;
}

// Hunting games keep no trophy list in their JSON: build it from the PSN skeleton,
// with live progress and cross-references (species / harvest counts).
async function renderPsnTrophyList(data) {
    const box = document.getElementById('psnTrophyList'); if (!box) return;
    const sk = await loadPsnTrophySkeleton(ACTIVE_COMM_ID);
    let list = sk && (Array.isArray(sk.trophies) ? sk.trophies : Object.values(sk.trophies || {})).filter(Boolean);
    if (!list || !list.length) list = toArr(data.trophies);   // the game file's own list (Steam/PC/Xbox players, or before the PSN sync has it)
    if (!list.length) { box.innerHTML = '<p style="color:#94a3b8;font-size:0.85rem;">The PlayStation sync has not saved this game\'s trophy list yet. It appears after you play it with PSN linked.</p>'; return; }
    // make them real trophy cards so progress, friends and search all work
    data.trophies = list.map(t => ({ trophyId: t.trophyId, name: t.name, rank: t.rank || t.type, description: t.description || t.detail, icon: t.icon }));
    trophyLinkCache = { data: null, links: {} };
    list.forEach(t => {
        const key = `trophy_${appState.gameId}_${t.trophyId}`;
        if (!appState.trophies[key]) appState.trophies[key] = { earned: false };
        Object.assign(appState.trophies[key], { name: t.name, rank: String(t.rank || t.type || 'BRONZE').toUpperCase(), description: t.description || t.detail || '', icon: toSecureUrl(t.icon || ''), trophyId: t.trophyId });
    });
    const live = appState.psnGamertag && appState.platform === 'ps' ? await readPsnProgress(appState.psnGamertag, ACTIVE_COMM_ID) : null;
    if (live && appState.platform === 'ps') Object.entries(Array.isArray(live) ? { ...live } : live).forEach(([tid, t]) => {
        if (!t) return; const key = `trophy_${appState.gameId}_${t.trophyId !== undefined ? t.trophyId : tid}`; const c = appState.trophies[key]; if (!c) return;
        if (t.earned || t.isEarned) c.earned = true;
        c.progressValue = Number(t.currentValue ?? t.trophyProgress ?? 0) || 0; c.progressTarget = Number(t.targetValue ?? 0) || 0;
        c.progressRate = t.progressRate != null ? parseFloat(t.progressRate) : null;
    });
    box.innerHTML = gridOf(list.map(t => trophyCardFor(`trophy_${appState.gameId}_${t.trophyId}`, 'psn trophy')).filter(Boolean));
    appState.applyStateToUI();
}

// Hunting games (e.g. Way of the Hunter 2): reserves, species, quests, challenges
function newPlayerGuideHtml(data) {
    const g = data.new_player_guide; if (!g) return '';
    const badge = (sec) => sec.verified ? '<span class="game-chip" style="background:#14532d;">Confirmed</span>' : '<span class="game-chip" style="background:#713f12;">Not confirmed yet</span>';
    const energyTable = () => {
        const rows = toArr(data.species).filter(sp => sp && sp.class).sort((a, b) => a.class - b.class || a.name.localeCompare(b.name)).map(sp => {
            const h = sp.recommended_hit || {};
            return `<tr><td>${escapeHtml(sp.name)}</td><td>${sp.class}</td><td>${escapeHtml(h.bullet || '—')}</td><td>${escapeHtml(h.buckshot || '—')}</td><td>${escapeHtml(h.slug || '—')}</td></tr>`;
        }).join('');
        return `<div class="ctl-wrap"><table class="ctl-table"><thead><tr><th>Animal</th><th>Class</th><th>Bullet energy</th><th>Buckshot</th><th>Slug</th></tr></thead><tbody>${rows}</tbody></table></div><p style="font-size:0.72rem;color:#64748b;">"—" = not in your encyclopedia screenshots yet.</p>`;
    };
    const body = toArr(g.sections).map(sec => `
        <div class="guide-sec">
            <h3>${escapeHtml(sec.title)} ${badge(sec)}</h3>
            ${sec.body ? `<p>${escapeHtml(sec.body)}</p>` : ''}
            ${toArr(sec.bullets).length ? `<ul>${toArr(sec.bullets).map(b => `<li>${escapeHtml(b)}</li>`).join('')}</ul>` : ''}
            ${sec.auto_table === 'species_energy' ? energyTable() : ''}
            ${toArr(sec.weapons).length ? `<div class="ctl-wrap"><table class="ctl-table"><thead><tr><th>Weapon</th><th>Type</th><th>Caliber</th><th>In WOTH2?</th><th>Notes</th></tr></thead><tbody>${toArr(sec.weapons).map(w => `<tr><td>${escapeHtml(w.name)}</td><td>${escapeHtml(w.type || '')}</td><td>${escapeHtml(w.caliber || '')}</td><td>${w.seen_in_woth2 ? '✔ Seen' : 'Unconfirmed'}</td><td>${escapeHtml(w.note || '')}</td></tr>`).join('')}</tbody></table></div>` : ''}
            ${toArr(sec.first_game_only_likely).length ? `<p style="font-size:0.75rem;color:#94a3b8;">Probably first game only: ${toArr(sec.first_game_only_likely).map(escapeHtml).join(', ')}</p>` : ''}
            ${sec.source ? `<p class="guide-src">Source: ${escapeHtml(sec.source)}</p>` : ''}
        </div>`).join('');
    return buildFolder('📘 ' + escapeHtml(g.title || 'New Player Guide'), `<div class="guide">${body}</div>`);
}
function renderHuntingSchema(data) {
    const byName = {};
    toArr(data.species).forEach(sp => { if (sp && sp.name) byName[sp.name.toLowerCase()] = sp; });
    const speciesCard = (sp, ctx) => {
        const parts = [];
        if (sp.class) parts.push(`Class ${sp.class}`);
        if (sp.trophy && sp.trophy.type) parts.push(`Trophy: ${sp.trophy.type}${sp.trophy.estimated_range ? ` (${sp.trophy.estimated_range})` : ''}`);
        if (sp.daily_routine) parts.push(`${sp.daily_routine.type}: ${sp.daily_routine.detail || ''}`);
        if (sp.senses) parts.push(`Vision ${sp.senses.vision} · Smell ${sp.senses.smell} · Hearing ${sp.senses.hearing}`);
        const rh = sp.recommended_hit;
        if (rh) parts.push(`Bullet ${rh.bullet} · Slug ${rh.slug} · Arrow ${rh.arrow_bolt}`);
        if (toArr(sp.recommended_equipment).length) parts.push(`Calls: ${toArr(sp.recommended_equipment).join(', ')}`);
        return buildItemCard({
            id: `species_${sp.id}`, type: 'mission', badge: sp.class ? `Class ${sp.class}` : 'Species', badgeClass: 'rank-silver',
            title: sp.name, sub: sp.scientific_name || '', body: parts.join(' | '), img: sp.image_url, ctx: `species ${ctx || ''} ${sp.preferred_biomes || ''}`
        });
    };
    let html = `
        <div class="uni-search-wrap">
            <input type="search" id="universalSearchInput" class="uni-search-input" autocomplete="off" placeholder="Search animals, quests, challenges...">
            <button type="button" class="uni-search-tools-toggle" id="uniSearchToolsToggle" aria-expanded="false" aria-controls="uniSearchTools">Tools</button>
            <div class="uni-search-tools" id="uniSearchTools">
            <button type="button" class="uni-search-btn" id="uniExpandAll">Expand all</button>
            <button type="button" class="uni-search-btn" id="uniCollapseAll">Collapse all</button>
            </div>
            <div class="uni-search-count" id="universalSearchCount"></div>
        </div>`;
    const chips = [];
    if (data.crossplay) chips.push(`<span class="game-chip${data.crossplay.supported ? ' on' : ''}" title="${escapeHtml(data.crossplay.note || '')}">${data.crossplay.supported ? '✔ Cross-play' : '✖ No cross-play'}</span>`);
    if (data.multiplayer) chips.push(`<span class="game-chip">${escapeHtml(data.multiplayer)}</span>`);
    if (chips.length) html += `<div class="game-overview">${chips.join('')}</div>`;
    html += newPlayerGuideHtml(data);
    html += buildFolder('🏆 PlayStation Trophies', '<div id="psnTrophyList"><p style="color:#94a3b8;font-size:0.85rem;">Loading the trophy list from PlayStation…</p></div>');
    html += walletPanelHtml(data);
    html += lockerPanelHtml(data);

    const listed = new Set();
    toArr(data.reserves).forEach(r => {
        if (!r) return;
        let inner = r.map_image_url ? `<img class="mission-hero" src="${toSecureUrl(r.map_image_url)}" alt="" loading="lazy" onerror="this.remove()">` : '';
        if (toArr(r.areas).length) inner += `<div class="mission-detail"><div><h4>Areas</h4><p>${toArr(r.areas).map(escapeHtml).join(', ')}</p></div></div>`;
        const cards = toArr(r.species).map(n => { const sp = byName[String(n).toLowerCase()]; if (sp) { listed.add(sp.id); return speciesCard(sp, r.name); }
            return buildItemCard({ id: `species_${String(n).toLowerCase().replace(/\W+/g, '_')}`, type: 'mission', badge: 'Species', badgeClass: 'rank-bronze', title: n, sub: 'Details not captured yet', ctx: r.name }); });
        if (cards.length) inner += buildFolder('🦌 Species', gridOf(cards));
        html += buildFolder(`🗺️ ${escapeHtml(r.name)}${r.region ? `<span class="mission-region">${escapeHtml(r.region)}</span>` : ''}`, inner);
    });
    const rest = toArr(data.species).filter(sp => sp && !listed.has(sp.id));
    if (rest.length) html += buildFolder('🦌 Other Species', gridOf(rest.map(sp => speciesCard(sp, ''))));

    const hr = data.harvest_ranking;
    if (hr) {
        const ex = toArr(hr.examples).map((e, i) => buildItemCard({
            id: `harvest_ex_${i}`, type: 'mission', badge: e.hunt_rating || 'Harvest', badgeClass: 'rank-gold',
            title: `${e.species} (${e.sex})`, sub: `${'★'.repeat(e.trophy_rating_stars || 0)} · Score ${e.total_trophy_score} · $${e.sell_price}`,
            body: toArr(e.measurements).map(m => `${m.name}: ${m.value} (${m.points} pts)`).join(' | '), ctx: 'harvest ranking'
        }));
        html += buildFolder('🏆 How Harvests Are Ranked', `<div class="mission-detail"><div><p>${escapeHtml(hr.explanation || '')}</p></div></div>` + gridOf(ex));
    }
    if (toArr(data.quests).length) {
        html += buildFolder('📜 Quests', gridOf(toArr(data.quests).map((q, i) => buildItemCard({
            id: `quest_${i}`, type: 'mission', badge: q.type || 'Quest', badgeClass: 'rank-gold', title: q.name,
            sub: [q.giver, q.reserve].filter(Boolean).join(' · '), body: [q.summary, ...toArr(q.objectives).map(o => `• ${o}`), q.rewards ? `Rewards: $${q.rewards.money}${q.rewards.xp != null ? ` · ${q.rewards.xp} XP` : ''}` : '', q.verified === false ? '(unverified)' : ''].filter(Boolean).join(' '), ctx: 'quest'
        }))));
    }
    if (data.challenges) {
        let ch = '';
        const trees = Array.isArray(data.challenges.trees) ? data.challenges.trees.map(t => [t.name, t.items || [], t])
            : Object.entries(data.challenges).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v, null]);
        trees.forEach(([cat, list, tree]) => {
            const head = tree ? `${escapeHtml(cat)} <span class="mission-region">${tree.total} challenges${list.length ? `, ${list.length} recorded` : ''}</span>` : escapeHtml(humanize(cat));
            ch += buildFolder(head, (tree && tree.description ? `<div class="mission-detail"><div><p>${escapeHtml(tree.description)}</p></div></div>` : '') + gridOf(list.map((c, i) => buildItemCard({
                id: `challenge_${cat}_${i}`, type: 'mission', badge: humanize(cat), badgeClass: 'rank-bronze', title: c.name,
                sub: toArr(c.tier_xp).filter(x => x).length ? `Tier XP: ${toArr(c.tier_xp).filter(x => x).join(' / ')}` : '', ctx: 'challenge'
            }))));
        });
        if (ch) html += buildFolder('🎯 Challenges', ch);
    }
    const unv = (sec) => sec && sec.verified === false ? ' <span class="mission-region">⚠ unverified notes</span>' : '';
    const textCard = (id, badge, title, sub, body) => buildItemCard({ id, type: 'mission', badge, badgeClass: 'rank-silver', title, sub, body, ctx: badge });
    if (data.lifecycles && toArr(data.lifecycles.species).length) {
        const lc = data.lifecycles;
        html += buildFolder('⏳ Life Cycles' + unv(lc), `<div class="mission-detail"><div><p>${escapeHtml(lc.rule || '')}</p></div></div>` + gridOf(toArr(lc.species).map((e, i) => textCard(
            `life_${i}`, e.conflict ? 'Sources disagree' : `Max ${e.max_age_years} yrs`, e.species,
            e.conflict ? `Reported max age: ${toArr(e.max_age_years_reported).join(' or ')} yrs` : `Young ${e.young_years} · Adult ${e.adult_years} · Mature ${e.mature_years} · ${e.total_lifespan_days} days`,
            toArr(e.advice).join(' ')))));
    }
    if (data.herd_management) {
        const hm = data.herd_management;
        const lv = toArr(hm.stewardship_levels).map((l, i) => textCard(`stew_${i}`, l.avg_fitness_range, l.level, '', l.status_desc));
        const fa = toArr(hm.fitness_advisor).map((f, i) => textCard(`fit_${i}`, f.range, f.label, f.status, f.action));
        const iv = Object.entries(hm.interventions || {}).map(([k, v], i) => textCard(`int_${i}`, 'Intervention', humanize(k), '', v));
        html += buildFolder('🧬 Herd Management' + unv(hm), buildFolder('Fitness Advisor', gridOf(fa)) + buildFolder('Stewardship Levels', gridOf(lv)) + buildFolder('Interventions', gridOf(iv)));
    }
    if (data.need_zone_clusters) {
        const nz = data.need_zone_clusters;
        html += buildFolder('💧 Need Zone Clusters' + unv(nz), gridOf(toArr(nz.clusters).map((c, i) => textCard(`nz_${i}`, c.region, c.species, c.cluster_notes,
            toArr(c.zones).map(z => `${z.type} ${z.schedule}: ${z.landmark}`).join(' | ')))));
    }
    if (data.tracking) {
        const t = data.tracking;
        html += buildFolder('🐾 Tracking & Corridors' + unv(t), `<div class="mission-detail"><div><p>${escapeHtml(t.rule || '')}</p></div></div>` + gridOf(toArr(t.seasonal_corridors).map((c, i) => textCard(
            `trail_${i}`, c.region, c.species, '', `Summer: ${c.summer_trail} Winter: ${c.winter_trail} Grazing: ${c.grazing_area}`))));
    }
    if (data.blood_diagnostics) {
        html += buildFolder('🩸 Blood Diagnostics' + unv(data.blood_diagnostics), gridOf(toArr(data.blood_diagnostics.types).map((b, i) => textCard(`blood_${i}`, b.lethality, b.label, b.organ, ''))));
    }
    if (data.hunting_dog) {
        html += buildFolder('🐕 Hunting Dog', gridOf(toArr(data.hunting_dog.skills).map((k, i) => textCard(`dog_${i}`, k.max ? `Max ${k.max}` : 'Skill', k.name, '', k.description))));
    }
    if (data.gear) {
        const g = data.gear;
        const cards = [...toArr(g.firearms).map((f, i) => textCard(`fa_${i}`, 'Firearm', f.name, f.caliber, `Ammo: ${f.ammo_brand || ''} ${f.recommended_ammo_type || ''}`)),
            ...toArr(g.optics).map((o, i) => textCard(`op_${i}`, 'Optic', o.name, o.magnification, o.description)),
            ...toArr(g.scents).map((sc, i) => buildItemCard({ id: `sc_${i}`, type: 'mission', badge: 'Scent', badgeClass: 'rank-silver', title: sc.name, sub: [sc.required_level ? `Level ${sc.required_level}` : '', sc.price ? `${sc.price} credits` : ''].filter(Boolean).join(' · '), body: toArr(sc.target_animals).join(', '), ctx: 'gear', price: sc.price }))];
        html += buildFolder('🎒 Gear' + unv(g), gridOf(cards));
    }
    if (data.controls) {
        // Reference only: what each button/key does (nothing to tick off).
        const binds = toArr(data.controls.bindings);
        const kb = (b) => b.keyboard_input || b.pc_input || '';
        const hasKb = binds.some(kb);
        const how = (t) => t ? `<span class="ctl-how">${escapeHtml(t)}</span>` : '';
        const rows = binds.map(b => `<tr><td>${escapeHtml(b.action)}</td><td><kbd>${escapeHtml(b.ps5_input || '')}</kbd>${how(b.ps5_trigger_type)}</td><td><kbd>${escapeHtml(b.xbox_input || '')}</kbd>${how(b.xbox_trigger_type)}</td>${hasKb ? `<td>${kb(b) ? `<kbd>${escapeHtml(kb(b))}</kbd>${how(b.keyboard_trigger_type)}` : '—'}</td>` : ''}</tr>`).join('');
        html += buildFolder('🎮 Controls' + unv(data.controls), `<div class="ctl-wrap"><table class="ctl-table"><thead><tr><th>What it does</th><th>PlayStation</th><th>Xbox</th>${hasKb ? '<th>Keyboard / Mouse</th>' : ''}</tr></thead><tbody>${rows}</tbody></table></div>${data.controls.source ? `<p style="font-size:0.72rem;color:#64748b;margin-top:6px;">Source: ${escapeHtml(data.controls.source)}</p>` : ''}`);
    }
    if (toArr(data.land_management).length) {
        html += buildFolder('🌿 Land Management', gridOf(toArr(data.land_management).map((l, i) => buildItemCard({
            id: `land_${i}`, type: 'mission', badge: [l.type, l.impact, l.verified === false ? '⚠' : ''].filter(Boolean).join(' · '), badgeClass: 'rank-silver', title: `${l.name} — ${l.area}`,
            sub: `${l.reserve} · Cost ${l.cost}`, body: [l.description, toArr(l.affects).length ? `Affects: ${toArr(l.affects).join(', ')}.` : ''].filter(Boolean).join(' '), img: l.image_url, ctx: 'land', price: l.cost
        }))));
    }
    return html;
}

function renderUniversalCompanion(data) {
    const container = document.getElementById('section-container');
    if (!container || !data) return;
    appState._renderedPlatform = appState.platform;

    ensureUniversalStyles();

    if (!isMissionSchema(data) && Array.isArray(data.species)) {
        container.innerHTML = renderHuntingSchema(data);
        wrapCategoryCubeGrid(container);
        const wf = document.getElementById('watchForm'); if (wf) fillWatchDefaults(wf);
        renderPsnTrophyList(data);
        decorateCategoryIcons(container);
        appState.applyStateToUI();
        setupUniversalSearch();
        return;
    }

    if (isMissionSchema(data)) {
        container.innerHTML = renderMissionSchema(data);
        wrapCategoryCubeGrid(container);
        appState.applyStateToUI();
        setupUniversalSearch();
        return;
    }

    // Legacy fallback renderer
    let html = '';
    let pinnedHtml = '';
    const openPanelsHtml = profilePanelHtml(appState.gameData) + resourcePanelHtml(appState.gameData) + (appState.gameData && appState.gameData.play_better ? playBetterHtml(appState.gameData) : '');
    const cubeLeadHtml = ((window.WWWildlandsGunsmith && isWildlandsTracker()) ? WWWildlandsGunsmith.sectionHtml(appState) : '') + guidesHtml(appState.gameData) + controlsHtml(appState.gameData);
    // Pinned groups (e.g. tech_upgrades) render first, above missions, trophies,
    // and every other collectible category, so progress toward them — and what
    // each one costs — is always visible at the top of the page.
    const PINNED_COLLECTIBLE_GROUPS = ['tech_upgrades'];
    {
        const pinnedGroups = PINNED_COLLECTIBLE_GROUPS
            .map(k => [k, (appState.collectibles || {})[k]])
            .filter(([, grp]) => grp && grp.items && Object.keys(grp.items).length);
        pinnedGroups.forEach(([cKey, grp]) => {
            const items = Object.entries(grp.items || {});
            // Optional wallet box: lets you log how many currency points (Tech Points,
            // etc.) you currently have, so every item's cost badge below can show
            // "Credits needed: X more" via the generic price-meter. Reuses the same
            // #walletCredits id/appState.setWallet('credits', …) wiring the hunting
            // schema's wallet panel uses, so no new JS state is needed — renderWalletUI()
            // already keeps it and every .price-meter in sync on every update.
            const walletBox = grp.wallet_label ? `
                <div class="mission-detail" style="margin-bottom:10px;">
                    <div><h4>${escapeHtml(grp.wallet_label)} you have</h4>
                        <input id="walletCredits" type="number" min="0" class="uni-search-input hunt-input" onchange="appState.setWallet('credits', this.value)">
                    </div>
                </div>` : '';
            // Optional "what works well together" guidance, driven entirely from JSON
            // (grp.build_guides / grp.priority_order) so it stays data-only — no new
            // interactive state, just reference text above the grid.
            const buildGuides = Array.isArray(grp.build_guides) && grp.build_guides.length ? `
                <div class="guide" style="margin-bottom:10px;">
                    ${grp.build_guides.map(b => `
                        <div class="guide-sec">
                            <h3>${escapeHtml(b.name || '')}</h3>
                            ${b.focus ? `<p>${escapeHtml(b.focus)}</p>` : ''}
                            ${Array.isArray(b.items) && b.items.length ? `<p style="color:#94a3b8;font-size:0.8rem;"><strong>Pair:</strong> ${b.items.map(escapeHtml).join(' + ')}</p>` : ''}
                            ${b.note ? `<p style="font-size:0.8rem;">${escapeHtml(b.note)}</p>` : ''}
                        </div>`).join('')}
                </div>` : '';
            const priorityOrder = Array.isArray(grp.priority_order) && grp.priority_order.length ? `
                <div class="guide-sec" style="margin-bottom:10px;">
                    <h3>What to get first</h3>
                    <ul>${grp.priority_order.map(p => `<li>${escapeHtml(p)}</li>`).join('')}</ul>
                </div>` : '';
            pinnedHtml += `
            <section class="category-section section-collapsed" data-pinned="true" data-cat-key="${escapeHtml(cKey)}">
                ${categoryHeaderHtml(escapeHtml(collectibleGroupLabel(cKey, data)))}
                <div class="section-content">
                    ${walletBox}${buildGuides}${priorityOrder}
                    <div class="trophy-grid">
                        ${items.map(([id, it]) => {
                            // Tech upgrades show their Tech Point cost as the badge, so you can
                            // see at a glance what each one costs toward the Fully Kitted trophy.
                            // Items with more than one upgrade level get a 0/N stepper instead of
                            // a single checkbox, so partial progress (e.g. Level 1 of 2) is tracked.
                            // Items with an unlock_requirement (e.g. "turn N boroughs Defiant")
                            // show that instead of/alongside the cost, since no amount of Tech
                            // Points unlocks them until the condition is met.
                            const costBadge = it.cost != null ? `${it.cost} TP` : (it.unlock_requirement ? 'Unlocks' : 'No cost');
                            // When the JSON gives a cost for each individual level (e.g. a gadget
                            // that's 10 TP at level 1, 20 at level 2, 25 at level 3), show the full
                            // per-level breakdown instead of just "3 level(s)" so you know what the
                            // next purchase actually costs, not just the first one.
                            const levelsText = Array.isArray(it.level_costs) && it.level_costs.length
                                ? `${it.level_costs.length} levels (${it.level_costs.join(' → ')} TP)`
                                : (it.levels ? `${it.levels} level(s)` : '');
                            return buildItemCard({
                                id, type: 'collectible', group: cKey,
                                badge: costBadge, badgeClass: 'rank-silver',
                                title: it.name || id,
                                sub: [it.category, levelsText, it.unlock_requirement || ''].filter(Boolean).join(' · '),
                                body: it.guide || '', img: it.image_url, locImg: it.location_image_url, locImgs: it.location_images,
                                levelGoal: it.levels > 1 ? it.levels : 0, tierGroups: it.tier_groups || null,
                                price: grp.wallet_label && it.cost != null ? it.cost : 0
                            });
                        }).join('')}
                    </div>
                </div>
            </section>`;
        });
    }
    const rawMissions = data.walkthrough_missions ? (Array.isArray(data.walkthrough_missions) ? data.walkthrough_missions : Object.values(data.walkthrough_missions)) : [];
    if (rawMissions.length > 0) {
        html += `
        <section class="category-section section-collapsed">
            ${categoryHeaderHtml('📖 Story Operations & Quests')}
            <div class="section-content">
                <div class="trophy-grid">
                    ${rawMissions.map(m => `
                        <div class="trophy-card game-item-card" data-id="${m.id}" data-type="mission">
                            <div style="display:flex; justify-content:space-between; align-items:flex-start;">
                                <div>
                                    <span class="trophy-rank rank-gold">${escapeHtml(m.region || 'Campaign')}</span>
                                    <h3 style="color:#fff; font-size:1rem; margin-top:4px;">${escapeHtml(m.mission_name || m.title)}</h3>
                                </div>
                                <button type="button" class="check-btn" onclick="appState.toggleItem('${m.id}', 'mission')" aria-label="Toggle Mission"></button>
                            </div>
                            <p style="color:var(--text-muted); font-size:0.8rem; line-height:1.4;">${escapeHtml(m.guide || '')}</p>
                        </div>
                    `).join('')}
                </div>
            </div>
        </section>`;
    }

    const trophyEntries = Object.entries(appState.trophies);
    if (trophyEntries.length > 0) {
        html += `
        <section class="category-section section-collapsed" data-cat-key="trophies">
            ${categoryHeaderHtml('🏆 Trophies & Achievements')}
            <div class="section-content">
                <div class="trophy-grid">
                    ${trophyEntries.map(([tKey]) => trophyCardFor(tKey)).join('')}
                </div>
            </div>
        </section>`;
    }

    // Legacy top-level `collectibles` schema (Far Cry 5, Watch Dogs: Legion, etc.):
    // data.collectibles[cKey] -> { items: [...] } was hydrated into appState.collectibles[cKey].items
    // but never actually rendered as cards until now — this is what was missing.
    // Pinned groups are rendered separately above (pinnedHtml), so skip them here.
    const collectibleGroups = Object.entries(appState.collectibles || {}).filter(([k, grp]) => grp && grp.items && Object.keys(grp.items).length && !PINNED_COLLECTIBLE_GROUPS.includes(k));
    const collectibleCards = (cKey, grp) => Object.entries(grp.items || {}).map(([id, it]) => buildItemCard({
        id, type: 'collectible', group: cKey,
        badge: it.region || humanize(cKey), badgeClass: 'rank-silver',
        // Section name + item type are searchable too ("koani kingslayer", "barvechos weapon case").
        ctx: [humanize(cKey), data.collectibles && data.collectibles[cKey] && data.collectibles[cKey].quest_name, it.category, it.tags].filter(Boolean).join(' '),
        title: it.name || id, sub: it.location || '', code: it.code || '',
        lat: it.lat, long: it.long,
        bonusFor: it.bonus_for && it.bonus_for.id,
        body: it.guide || '', img: it.image_url, locImg: it.location_image_url, locImgs: it.location_images,
        levelGoal: it.levels > 1 ? it.levels : 0, bonus: it.bonus || null,
        rankCosts: !!(it.rank_costs && it.rank_costs.length),
        tierGroups: it.tier_groups || null
    }));
    if (data.group_collectibles_by_region) {
        // One folder per map/region, with a sub-folder per type (Outposts, Lookout Points, ...).
        const byRegion = new Map();
        collectibleGroups.forEach(([cKey, grp]) => {
            const r = (data.collectibles[cKey] && data.collectibles[cKey].region) || 'Other';
            if (!byRegion.has(r)) byRegion.set(r, []);
            byRegion.get(r).push([cKey, grp]);
        });
        byRegion.forEach((groups, region) => {
            // Drop the shared key prefix ("layton_lake_") so sub-folders read "Outposts", not "Layton Lake Outposts".
            const parts = groups.map(([k]) => k.split('_'));
            let n = 0;
            while (groups.length > 1 && parts.every(p => p.length > n + 1 && p[n] === parts[0][n])) n++;
            const folderOf = ([cKey, grp]) => {
                const meta = data.collectibles[cKey] || {};
                const label = meta.title || humanize(cKey.split('_').slice(n).join('_'));
                return buildFolder(`${escapeHtml(label)}`, gridOf(collectibleCards(cKey, grp)));
            };
            // Groups with the same "subfolder" (e.g. Missions: main + each side-mission giver) share one folder, after the rest.
            let inner = groups.filter(g => !(data.collectibles[g[0]] || {}).subfolder).map(folderOf).join('');
            const subs = new Map();
            groups.forEach(g => { const sf = (data.collectibles[g[0]] || {}).subfolder; if (sf) subs.set(sf, (subs.get(sf) || []).concat([g])); });
            subs.forEach((list, sf) => {
                const credit = (data.collectibles[list[0][0]] || {}).credit;
                inner += buildFolder(`${escapeHtml(sf)}`,
                    (credit ? `<p class="mission-region" style="margin:0 0 8px;">${escapeHtml(credit)}</p>` : '') + list.map(folderOf).join(''));
            });
            html += `<section class="category-section section-collapsed" data-cat-key="region">${categoryHeaderHtml(`🗺️ ${escapeHtml(region)}`)}<div class="section-content">${inner}</div></section>`;
        });
    } else if (collectibleGroups.length > 0) {
        collectibleGroups.forEach(([cKey, grp]) => {
            html += `
            <section class="category-section section-collapsed" data-cat-key="${escapeHtml(cKey)}">
                ${categoryHeaderHtml(escapeHtml(collectibleGroupLabel(cKey, data)))}
                <div class="section-content">
                    <div class="trophy-grid">
                        ${collectibleCards(cKey, grp).join('')}
                    </div>
                </div>
            </section>`;
        });
    }

    // Search bar (sticky at the top): find a card by name, number, province or place,
    // e.g. "libertad #4", "skill point #3", "interview", "ak-47".
    const searchBar = `<div class="uni-search-wrap">
            <input type="search" id="universalSearchInput" class="uni-search-input" autocomplete="off"
                   placeholder="Search: name, code (AC-ITA-05), coords (-14.4811 -61.9255), province or place">
            <button type="button" class="uni-search-tools-toggle" id="uniSearchToolsToggle" aria-expanded="false" aria-controls="uniSearchTools">Tools</button>
            <div class="uni-search-tools" id="uniSearchTools">
            <span class="mark-shown-bar" hidden>
                <button type="button" class="uni-search-btn" onclick="appState.markShown(true)">✓ Mark all shown</button>
                <button type="button" class="uni-search-btn" onclick="appState.markShown(false)">Clear shown</button>
                <button type="button" class="uni-search-btn mark-shown-undo" onclick="appState.undoMarkShown()" hidden>↶ Undo</button>
            </span>
            <button type="button" class="uni-search-btn" id="uniExpandAll">Expand all</button>
            <button type="button" class="uni-search-btn" id="uniCollapseAll">Collapse all</button>
            ${(window.WWWildlandsStoryMissions && isWildlandsTracker()) ? WWWildlandsStoryMissions.jumpHtml() : ''}
            </div>
            <div class="uni-search-count" id="universalSearchCount"></div>
        </div>`;
    const storySection = (window.WWWildlandsStoryMissions && isWildlandsTracker()) ? WWWildlandsStoryMissions.sectionHtml(appState) : '';
    container.innerHTML = searchBar + storySection + cubeLeadHtml + pinnedHtml + html + openPanelsHtml + worldMapHtml(data);
    wrapCategoryCubeGrid(container);
    setupWorldMap(data);
    if (document.getElementById('wmWrap')) wmEnsureMapScrollRoom();
    appState.applyStateToUI();
    if (window.WWWildlandsGunsmith && isWildlandsTracker()) WWWildlandsGunsmith.mount(appState);
    if (window.WWWildlandsStoryMissions && isWildlandsTracker()) WWWildlandsStoryMissions.mount(appState);
    decorateCategoryIcons(container);
    setupUniversalSearch();
}

function locPhotoUrls(o) {
    const extra = Array.isArray(o && o.locImgs) ? o.locImgs.filter((u) => typeof u === 'string' && u) : [];
    if (extra.length) return extra;
    return (o && typeof o.locImg === 'string' && o.locImg) ? [o.locImg] : [];
}

function toSecureUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (trimmed.startsWith('/')) return trimmed;
    if (trimmed.startsWith('http://static-resource.np.community.playstation.net/')) {
        return trimmed.replace('http://static-resource.np.community.playstation.net/', 'https://static-resource.np.community.playstation.net/');
    }
    if (trimmed.startsWith('http://')) return trimmed.replace(/^http:\/\//i, 'https://');
    return trimmed;
}

function escapeHtml(str) {
    if (str === undefined || str === null || str === '') return '';
    return String(str)
        .replace(/&/g, '&' + 'amp;')
        .replace(/</g, '&' + 'lt;')
        .replace(/>/g, '&' + 'gt;')
        .replace(/"/g, '&' + 'quot;')
        .replace(/'/g, '&#039;');
}

// friend_codes/{CODE} is the owner's user key (plain text) in newer records, but a profile-style object in older ones.
// Returns the owner's user key when it can be worked out, otherwise null.
async function ownerKeyOfCode(v, code, readVal) {
  if (typeof v === 'string') return v || null;
  if (!v || typeof v !== 'object') return null;
  const cands = [];
  const add = (x) => { if (typeof x !== 'string') return; x = x.trim(); if (!x || x.length > 120) return; cands.push(x.indexOf('@') > -1 ? x.toLowerCase().replace(/\./g, '_').replace('@', '_at_') : x); };
  ['user_key', 'userKey', 'email_key', 'emailKey', 'key', 'owner', 'uid', 'email', 'user'].forEach((f) => add(v[f]));
  Object.keys(v).forEach((f) => add(v[f]));
  for (const c of new Set(cands)) {
    if (/[.$#\[\]\/]/.test(c)) continue;
    try { const fc = await readVal('users/' + c + '/friend_code'); if (String(fc || '').toUpperCase() === String(code).toUpperCase()) return c; } catch (e) {}
  }
  return null;
}

// Section 12: Game Pills Bar
async function buildGamePillsBar() {
    const container = document.getElementById('gamePillsContainer');
    if (!container || !rtdb) return;

    try {
        const snap = await rtdb.ref('/platforms/games').once('value');
        const gamesCatalog = snap.val();
        if (!gamesCatalog) return;
        window.__gamesCatalog = gamesCatalog;

        let pillsHtml = '';
        Object.keys(gamesCatalog).forEach(gKey => {
            const gData = gamesCatalog[gKey];
            const gTitle = gData?.game || gData?.title || gKey.toUpperCase();
            const isActive = (gKey.toLowerCase() === CURRENT_GAME_KEY);

            pillsHtml += `
                <button type="button" 
                        class="game-pill ${isActive ? 'active' : ''}" 
                        data-game-key="${escapeHtml(gKey)}"
                        onclick="appState.switchGame('${escapeHtml(gKey)}')">
                    <i class="fas fa-gamepad game-pill-icon"></i>
                    <span>${escapeHtml(gTitle)}</span>
                </button>
            `;
        });

        container.innerHTML = pillsHtml;
    } catch (err) {
        console.warn("[Game Pills Build Error]:", err);
    }
}

// ---------------------------------------------------------------------------
// Section 12b: Follow the game the signed-in player is playing.
// Works for ANY user: it listens to the PSN card of whichever gamertag is saved
// on the signed-in profile (/psn/gamertags/{tag}/online, commId, currentGame,
// activeHunt/commId ...) and moves the pill to the matching game. Nothing here
// is tied to one person.
// ---------------------------------------------------------------------------
const LIVE_FOLLOW_PREF = 'ww_live_follow';
let initialGameLoadDone = false;
let liveFollow = { tag: null, refs: [], timer: null, lastKey: null, first: true, state: {}, pending: false, scrolledKey: null };
// Steam side of the same follow: /steam_users/{steamId64}/profile { state, currentGame, currentGameId } (written by scripts/steam-sync.js)
let steamFollow = { id: null, ref: null, cb: null, state: null, timer: null };

function liveFollowEnabled() {
    try { return localStorage.getItem(LIVE_FOLLOW_PREF) !== '0'; } catch (e) { return true; }
}

function refreshLiveFollowButton() {
    const btn = document.getElementById('liveFollowBtn');
    if (!btn) return;
    const on = liveFollowEnabled();
    btn.classList.toggle('hidden', !liveFollow.tag && !steamFollow.id);
    btn.classList.toggle('is-on', on);
    const label = btn.querySelector('span');
    if (label) label.textContent = on ? 'AUTO-SWITCH: ON' : 'AUTO-SWITCH: OFF';
}

function normGameTitle(s) {
    return String(s || '').toLowerCase().replace(/[®™©]/g, '').replace(/&/g, ' and ')
        .replace(/[^a-z0-9]+/g, ' ').trim();
}

// Every PlayStation id a catalog game is known by. Reads commId, the PS4/PS5
// variants and any id mentioned in the platform notes (e.g. a base-game trophy
// list noted next to the Director's Cut one), so either edition lands on the pill.
function psnIdsOfCatalogGame(g) {
    const commIds = new Set(), titleIds = new Set();
    const walk = (v, depth) => {
        if (v == null || depth > 5) return;
        if (typeof v === 'string') {
            (v.match(/NPWR\d+_\d+/gi) || []).forEach(m => commIds.add(m.toUpperCase()));
            (v.match(/(?:CUSA|PPSA)\d+/gi) || []).forEach(m => titleIds.add(m.toUpperCase()));
        } else if (typeof v === 'object') {
            Object.values(v).forEach(x => walk(x, depth + 1));
        }
    };
    if (g) [g.commId, g.psn_communication_id, g.platforms && g.platforms.playstation].forEach(x => walk(x, 0));
    return { commIds, titleIds };
}

// Resolve what the player is on to a key in the /games catalog (the pill keys).
// Order: explicit gameKey, trophy-list id, console title id, exact title, then a
// unique "starts with" title match (so "Far Cry 5 Gold Edition" finds "Far Cry 5").
function matchLiveGameKey(catalog, hint) {
    if (!catalog) return null;
    const keys = Object.keys(catalog);
    const byLower = {};
    keys.forEach(k => { byLower[k.toLowerCase()] = k; });

    const gk = String(hint.gameKey || '').toLowerCase();
    if (gk && byLower[gk]) return byLower[gk];

    const ids = keys.map(k => ({ k, ...psnIdsOfCatalogGame(catalog[k]) }));
    for (const raw of hint.commIds || []) {
        const c = String(raw || '').toUpperCase().trim();
        if (!c) continue;
        const hit = ids.find(x => x.commIds.has(c));
        if (hit) return hit.k;
    }
    const tid = (String(hint.titleId || '').toUpperCase().match(/(?:CUSA|PPSA)\d+/) || [])[0];
    if (tid) {
        const hit = ids.find(x => x.titleIds.has(tid));
        if (hit) return hit.k;
    }
    for (const raw of hint.titles || []) {
        const t = normGameTitle(raw);
        if (!t) continue;
        const named = keys.map(k => ({ k, t: normGameTitle(catalog[k] && (catalog[k].game || catalog[k].title)) })).filter(x => x.t);
        const exact = named.filter(x => x.t === t);
        if (exact.length === 1) return exact[0].k;
        if (t.length >= 8) {
            const part = named.filter(x => x.t.length >= 8 && (t.startsWith(x.t + ' ') || x.t.startsWith(t + ' ')));
            if (part.length === 1) return part[0].k;
        }
    }
    return null;
}

function paintLivePills(liveKey) {
    let livePill = null;
    document.querySelectorAll('.game-pill').forEach(pill => {
        const isLive = !!liveKey && String(pill.getAttribute('data-game-key') || '').toLowerCase() === String(liveKey).toLowerCase();
        pill.classList.toggle('is-live', isLive);
        if (isLive) livePill = pill;
    });
    if (livePill && liveFollow.scrolledKey !== liveKey) {
        liveFollow.scrolledKey = liveKey;
        try { livePill.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); } catch (e) {}
    }
    if (!liveKey) liveFollow.scrolledKey = null;
}

function evaluateLiveGame(force) {
    const lf = liveFollow;
    if (!lf.tag && !steamFollow.id) return;
    if (!initialGameLoadDone) { lf.pending = true; return; }   // never race the first game load
    const catalog = window.__gamesCatalog;
    if (!catalog) return;

    const s = lf.tag ? lf.state : {};
    const online = s.online === true || s.online === 'true';
    const psnCur = String(s.currentGame || '').trim();
    const psnPlaying = !!lf.tag && online && !!psnCur && !/^(dashboard|idle)$/i.test(psnCur);
    const huntId = s['activeHunt/commId'], huntTitle = s['activeHunt/title'];
    const sp = steamFollow.state || {};
    const steamCur = String(sp.currentGame || '').trim();
    const steamPlaying = !!steamFollow.id && !!steamCur && sp.state !== 'offline';

    // Playing on PlayStation: the live commId wins (platform PS). Else playing on Steam: match the
    // Steam title (platform Steam). Else: fall back to the PSN hunt so the pill still lands on their game
    // (platform left as it is).
    let key = null, plat = null, cur = '', who = lf.tag || 'You';
    if (psnPlaying) {
        key = matchLiveGameKey(catalog, { gameKey: s.gameKey, commIds: [s.commId, huntId], titleId: s.currentGameId, titles: [psnCur, huntTitle] });
        plat = 'ps'; cur = psnCur;
    }
    if (!key && steamPlaying) {
        const k = matchLiveGameKey(catalog, { titles: [steamCur] });
        if (k || !psnPlaying) { key = k; plat = 'steam'; cur = steamCur; }
    }
    if (!key && !psnPlaying && !steamPlaying && lf.tag) {
        key = matchLiveGameKey(catalog, { gameKey: s.gameKey, commIds: [huntId, s.commId], titleId: s.currentGameId, titles: [huntTitle, psnCur] });
    }
    const playing = psnPlaying || steamPlaying;

    paintLivePills(playing ? key : null);

    const ident = key ? key + '|' + (plat || '') : null;
    const first = lf.first, changed = ident !== lf.lastKey;
    lf.first = false;
    lf.lastKey = ident;
    if (!key) {
        if (playing && (first || changed)) appState.updateStatus(`[Live] ${who} is playing "${cur}", which isn't in the game library yet.`);
        return;
    }
    if (!liveFollowEnabled() && !force) return;
    const sameGame = String(key).toLowerCase() === CURRENT_GAME_KEY;
    const samePlat = !plat || plat === appState.platform;
    if (sameGame && samePlat) return;

    const q = new URLSearchParams(window.location.search);
    const explicit = q.has('game') || q.has('id');
    // First look: live game beats a stale link; a quiet player doesn't override an explicit link.
    // After that: only move when their game actually changes, so a manual pill pick sticks.
    const shouldSwitch = force || (first ? (playing || !explicit) : changed);
    if (!shouldSwitch) return;

    const platName = { ps: 'PlayStation', steam: 'Steam' }[plat] || '';
    appState.updateStatus(playing ? `[Live] ${who} is playing ${cur}${platName ? ' on ' + platName : ''}. Switching to it.` : `[Live] Switching to ${who}'s active game.`);
    if (sameGame) { appState.switchPlatform(plat, false); return; }   // same game, other platform: just reload that platform's save
    if (plat && normalizePlatformKey(plat) && normalizePlatformKey(plat) !== appState.platform) {
        // Tear down the previous platform before the game reload so its save cannot
        // be written under the platform Auto-Switch just moved to.
        cancelPendingProgressWork(appState);
        if (typeof clearFriendSnapshots === 'function') clearFriendSnapshots();
        appState.resetProgressState();
        appState.friendsProgress = [];
        appState.platform = normalizePlatformKey(plat);
        const sel = document.getElementById('platformSelector'); if (sel) sel.value = appState.platform;
        const nameEl = document.getElementById('resistance-name');
        if (nameEl) nameEl.innerText = `${appState.currentUser ? appState.activeUser.toUpperCase() : 'GUEST'} [${appState.platform.toUpperCase()}]`;
    }
    appState.switchGame(key);
}

function stopSteamFollow() {
    if (steamFollow.ref && steamFollow.cb) { try { steamFollow.ref.off('value', steamFollow.cb); } catch (e) {} }
    if (steamFollow.timer) clearTimeout(steamFollow.timer);
    steamFollow = { id: null, ref: null, cb: null, state: null, timer: null };
    refreshLiveFollowButton();
}

// raw = the Steam ID / vanity name / profile link saved in Settings (users/{key}/steam_id)
async function startSteamFollow(raw) {
    if (!rtdb) return;
    const id = await resolveSteamId(raw);
    if (!id) { stopSteamFollow(); return; }
    if (steamFollow.id === id) return;
    stopSteamFollow();
    const mine = steamFollow = { id, ref: rtdb.ref(`/platforms/steam_users/${id}/profile`), cb: null, state: null, timer: null };
    mine.cb = snap => {
        mine.state = snap.val() || {};
        if (mine.timer) clearTimeout(mine.timer);
        mine.timer = setTimeout(() => { if (steamFollow === mine) evaluateLiveGame(); }, 150);
    };
    mine.ref.on('value', mine.cb, err => console.warn('[Live game follow] steam', err && err.message));
    refreshLiveFollowButton();
}

function stopLiveGameFollow() {
    liveFollow.refs.forEach(({ ref, cb }) => { try { ref.off('value', cb); } catch (e) {} });
    if (liveFollow.timer) clearTimeout(liveFollow.timer);
    liveFollow = { tag: null, refs: [], timer: null, lastKey: null, first: true, state: {}, pending: false, scrolledKey: null };
    paintLivePills(null);
    refreshLiveFollowButton();
}

async function startLiveGameFollow(tag) {
    if (!tag || !psnRtdb) { stopLiveGameFollow(); return; }
    if (liveFollow.tag === tag) return;
    stopLiveGameFollow();
    const mine = liveFollow = { tag, refs: [], timer: null, lastKey: null, first: true, state: {}, pending: false, scrolledKey: null };
    refreshLiveFollowButton();
    await psnReady;                                    // anonymous sign-in to the PSN project
    if (liveFollow !== mine) return;                   // signed out / changed while waiting
    const base = `/psn/gamertags/${String(tag).replace(/[.$#\[\]\/]/g, '_')}`;
    ['online', 'commId', 'currentGame', 'currentGameId', 'gameKey', 'activeHunt/commId', 'activeHunt/title'].forEach(field => {
        const ref = psnRtdb.ref(`${base}/${field}`);
        const cb = snap => {
            mine.state[field] = snap.val();
            if (mine.timer) clearTimeout(mine.timer);
            mine.timer = setTimeout(() => { if (liveFollow === mine) evaluateLiveGame(); }, 150);  // fields land together
        };
        ref.on('value', cb, err => console.warn('[Live game follow]', field, err && err.message));
        mine.refs.push({ ref, cb });
    });
}

// Live game data: when THIS game's file actually changes, re-render in place
// (keeping progress, open sections, search, map zoom and scroll position).
// The RTDB sync rewrites _meta.synced_at for every game on every run, even when
// that game's JSON did not change, so watching synced_at rebuilt the tracker
// (and the Wildlands map) under the user. Watch updated_at instead.
let gameWatch = null;
function gameDataStamp(meta) {
    if (!meta || typeof meta !== 'object') return null;
    return meta.updated_at || meta.commit || null;
}
function watchGameData(gameKey, loadedMeta) {
    if (!rtdb) return;
    if (gameWatch) { gameWatch.ref.off('value', gameWatch.cb); gameWatch = null; }
    const ref = rtdb.ref(`/platforms/games/${gameKey}/_meta`);
    let current = gameDataStamp(loadedMeta);
    const cb = async (snap) => {
        const meta = snap.val() || {};
        const v = gameDataStamp(meta);
        if (!v || v === current) return;
        if (!current) { current = v; return; }
        current = v;
        if (CURRENT_GAME_KEY !== gameKey) return;
        try {
            const data = (await rtdb.ref(`/platforms/games/${gameKey}`).once('value')).val();
            if (!data) return;
            await attachPsnTrophiesIfMissing(data);
            if (window.WWWildlandsStoryMissions && String(gameKey).toLowerCase() === 'wildlands') await WWWildlandsStoryMissions.attach(data);
            const open = new Set([...document.querySelectorAll('#section-container .category-section:not(.section-collapsed) > .category-header h2')].map(h => h.innerText));
            const y = window.scrollY;
            const q = ((document.getElementById('universalSearchInput') || {}).value || '');
            const mapView = { s: wmState.s, x: wmState.x, y: wmState.y, sel: wmState.sel };
            const keep = appState.buildPayload();
            const wasLoaded = appState._loadedKey;
            const friends = appState.friendsProgress;
            appState.hydrateFromRawJson(data);
            renderUniversalCompanion(data);
            appState.applyPayload(keep);
            appState._loadedKey = wasLoaded;
            appState.friendsProgress = friends;
            document.querySelectorAll('#section-container .category-section > .category-header h2').forEach(h => { if (open.has(h.innerText)) h.closest('.category-section').classList.remove('section-collapsed'); });
            appState.applyStateToUI();
            applyPsnTrophyIcons();
            if (q) {
                const input = document.getElementById('universalSearchInput');
                if (input) { input.value = q; runUniversalSearch(q); }
            }
            wmState.s = mapView.s; wmState.x = mapView.x; wmState.y = mapView.y; wmState.sel = mapView.sel;
            wmApply();
            if (wmState.sel) wmShowPop();
            window.scrollTo(0, y);
            appState.updateStatus(`[Live update] New game data synced ${new Date(meta.synced_at || v).toLocaleTimeString()}`);
        } catch (e) { console.warn('[Live game update]', e); }
    };
    ref.on('value', cb);
    gameWatch = { ref, cb };
}

async function loadAndHydrateGame(gameKey) {
    appState.updateStatus(`Loading game data from RTDB: /games/${gameKey}...`);
    if (rtdb) {
        try {
            const snap = await rtdb.ref(`/platforms/games/${gameKey}`).once('value');
            const data = snap.val();
            if (data) {
                await attachPsnTrophiesIfMissing(data);
                if (window.WWWildlandsStoryMissions && String(gameKey).toLowerCase() === 'wildlands') await WWWildlandsStoryMissions.attach(data);
                appState.hydrateFromRawJson(data);
                appState.updateStatus(`[Connected] Authoritative ledger active for /games/${gameKey}`);
                renderUniversalCompanion(data);
                await appState.loadProgress();
                watchGameData(gameKey, data && data._meta);
                applyPsnTrophyIcons();
                if (window.WWWildlandsCoopSync) {
                    WWWildlandsCoopSync.renderPanel();
                    if (appState.currentUser) WWWildlandsCoopSync.restoreIfNeeded().catch(() => {});
                }

                if (appState.platform === 'ps' && appState.psnGamertag) {
                    await autoCheckUserPsnTrophies();
                }
                return true;
            }
        } catch (err) {
            console.warn("[RTDB Load Error]:", err);
        }
    }
    appState.updateStatus(`[Error] Game '/platforms/games/${gameKey}' not found in RTDB.`);
    return false;
}

// Section 13: Universal Bootstrapper
async function initUniversalEngine() {
    await buildUtmNavigation();
    await buildGamePillsBar();

    const platformSelector = document.getElementById('platformSelector');
    if (platformSelector) {
        platformSelector.addEventListener('change', (e) => {
            appState.switchPlatform(e.target.value, true);
        });
    }

    const liveBtn = document.getElementById('liveFollowBtn');
    if (liveBtn) {
        liveBtn.addEventListener('click', () => {
            const turnOn = !liveFollowEnabled();
            try { localStorage.setItem(LIVE_FOLLOW_PREF, turnOn ? '1' : '0'); } catch (e) {}
            refreshLiveFollowButton();
            if (turnOn) evaluateLiveGame(true);   // jump straight to the game they're on
        });
    }

    const menuBtn = document.getElementById('mobileMenuBtn');
    const navLinks = document.getElementById('dynamicNavLinks');
    if (menuBtn && navLinks) {
        menuBtn.addEventListener('click', () => {
            navLinks.classList.toggle('is-open');
        });
    }

    const authBtn = document.getElementById('authModalBtn');
    const authModal = document.getElementById('authModal');
    const authClose = document.getElementById('authModalClose');
    const googleBtn = document.getElementById('googleSignInBtn');

    if (authBtn && authModal) authBtn.addEventListener('click', () => authModal.classList.remove('hidden'));
    if (authClose && authModal) authClose.addEventListener('click', () => authModal.classList.add('hidden'));

    if (googleBtn && auth) {
        googleBtn.addEventListener('click', () => {
            const provider = new firebase.auth.GoogleAuthProvider();
            auth.signInWithPopup(provider).catch(err => {
                console.error("[Auth Popup Error]:", err);
                alert(`Sign-in error: ${err.message}`);
            });
        });
    }

    if (auth) {
        auth.onAuthStateChanged(async (user) => {
            if (user) {
                appState.myFriendCode = null;   // never reuse the last account's friend code; wait for this user's
                appState._loadedKey = null;
                appState.currentUser = user;
                appState.activeEmail = user.email;
                appState.activeUser = user.displayName || 'Member';

                const nameEl = document.getElementById('resistance-name');
                if (nameEl) nameEl.innerText = `${appState.activeUser.toUpperCase()} [${appState.platform.toUpperCase()}]`;

                if (authBtn) authBtn.classList.add('hidden');
                const badge = document.getElementById('userProfileBadge');
                const avatar = document.getElementById('headerUserAvatar');
                const nameBadge = document.getElementById('userDisplayName');
                if (badge) badge.classList.remove('hidden');
                if (avatar && user.photoURL) avatar.src = user.photoURL;
                if (nameBadge) nameBadge.innerText = appState.activeUser;
                if (authModal) authModal.classList.add('hidden');

                const emailKey = user.email.replace(/@/g, '_at_').replace(/\./g, '_');
                try {
                    const snap = await rtdb.ref(`/users/${emailKey}`).once('value');
                    const uData = snap.val() || {};
                    appState.myFriendCode = uData.friend_code || null;
                    appState.psnGamertag = uData.psn_username || null;
                    appState.steamId = uData.steam_id || null;

                    // Show the username they chose in Settings, not their Google/email name.
                    if (uData.username && String(uData.username).trim()) {
                        appState.activeUser = String(uData.username).trim();
                        const n1 = document.getElementById('resistance-name');
                        if (n1) n1.innerText = `${appState.activeUser.toUpperCase()} [${appState.platform.toUpperCase()}]`;
                        const n2 = document.getElementById('userDisplayName');
                        if (n2) n2.innerText = appState.activeUser;
                    }
                    // Older accounts have a friend code but no /friend_codes lookup entry, so friends cannot add them. Repair it.
                    if (appState.myFriendCode) {
                        try {
                            const fcRef = rtdb.ref(`/accounts/friend_codes/${appState.myFriendCode}`);
                            if (!(await fcRef.once('value')).exists()) await fcRef.set(emailKey);
                        } catch (e) { console.warn('[friend code repair]', e && e.message); }
                    }

                    const codeDisplay = document.getElementById('myFriendCodeDisplay');
                    if (codeDisplay && appState.myFriendCode) codeDisplay.innerText = appState.myFriendCode;

                    applyUserProfileStyling(uData);
                    { const av = uData.avatar_url || user.photoURL || ''; try{if(av){localStorage.setItem('ww_user_avatar',av)}else{localStorage.removeItem('ww_user_avatar')}window.dispatchEvent(new Event('ww-avatar'))}catch(e){} }
                    watchOwnProfileLive(emailKey, user);

                    if (uData.primary_platform) {
                        await appState.switchPlatform(uData.primary_platform, false);
                    }
                } catch (e) { console.warn('[Profile load]', e && e.message); }
                if (!appState.myFriendCode) appState.updateStatus("Couldn't load your friend code, so progress can't load or save yet. Refresh to retry.");

                // Follow whatever game (and platform) this player is on: PSN card and/or Steam profile.
                startLiveGameFollow(appState.psnGamertag).catch(e => console.warn('[Live game follow]', e));
                startSteamFollow(appState.steamId).catch(e => console.warn('[Live game follow] steam', e));

                if (appState.gameData) {
                    await appState.loadProgress();
                    await appState.syncFriendsProgress();
                    if (window.WWWildlandsCoopSync) {
                        bindWildlandsCoopSync();
                        await WWWildlandsCoopSync.refreshFriendSessions(wildlandsCoopContext().friends);
                        await WWWildlandsCoopSync.restoreIfNeeded();
                    }
                    if (appState.platform === 'ps' && appState.psnGamertag) {
                        await autoCheckUserPsnTrophies();
                    }
                }
            } else {
                appState.currentUser = null;
                appState.myFriendCode = null;
                try { localStorage.removeItem('ww_user_avatar'); window.dispatchEvent(new Event('ww-avatar')); } catch (e) {}
                appState.psnGamertag = null;
                appState.steamId = null;
                stopLiveGameFollow();
                stopSteamFollow();
                stopOwnProfileLive();

                const nameEl = document.getElementById('resistance-name');
                if (nameEl) nameEl.innerText = `GUEST [${appState.platform.toUpperCase()}]`;

                if (authBtn) authBtn.classList.remove('hidden');
                const badge = document.getElementById('userProfileBadge');
                if (badge) badge.classList.add('hidden');

                if (window.WWWildlandsCoopSync) {
                    WWWildlandsCoopSync.leaveSession().catch(() => {});
                    WWWildlandsCoopSync.renderPanel();
                }
                if (appState.gameData) await appState.loadProgress();
            }
        });
    }

    bindWildlandsCoopSync();
    await loadAndHydrateGame(CURRENT_GAME_KEY);
    initialGameLoadDone = true;
    if (liveFollow.pending) { liveFollow.pending = false; evaluateLiveGame(); }
}

// Universal Self-Starting Execution Gate
if (document.readyState === 'link' || document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initUniversalEngine);
} else {
    initUniversalEngine();
}

// ---------------------------------------------------------------------------
// Lightbox: tap any picture on the page to see it full size, with the card's
// details beside it (where it is, what to do). Arrows/swipe move through the
// pictures in the same section.
// ---------------------------------------------------------------------------
(function setupLightbox() {
    if (window.__wwLightbox) return; window.__wwLightbox = true;
    let list = [], idx = 0, box = null, touchX = null;
    const usable = (img) => img && img.naturalWidth !== 0 && (img.classList.contains('loc-photo') || img.classList.contains('mission-hero') || img.clientWidth >= 90) && !img.closest('.trophy-tile, .ts-slide, .tm-card, .user-badge, header, .squad-card, .fm-chip, #ww-drawer, #ww-bottom-nav');
    function infoFor(img) {
        const card = img.closest('.game-item-card, .trophy-card');
        const parts = [];
        if (card) {
            const badge = card.querySelector('.trophy-rank'); const h = card.querySelector('h3');
            if (badge) parts.push(`<span class="trophy-rank ${badge.className.replace('trophy-rank', '')}">${badge.innerHTML}</span>`);
            if (h) parts.push(`<h3>${escapeHtml(h.innerText)}</h3>`);
            card.querySelectorAll(':scope > div > div > div > div, :scope > div > div > div[style*="font-size:0.75rem"], .wpn-status').forEach(el => { if (el.innerText.trim()) parts.push(`<p class="lb-sub">${escapeHtml(el.innerText.trim())}</p>`); });
            card.querySelectorAll(':scope > p, :scope > div > p').forEach(el => { if (el.innerText.trim()) parts.push(`<p>${escapeHtml(el.innerText.trim())}</p>`); });
            const link = card.querySelector('a[href]');
            if (link) parts.push(`<a class="lb-link" href="${escapeHtml(link.href)}" target="_blank" rel="noopener">${escapeHtml(link.innerText.trim() || 'Open')}</a>`);
        } else {
            const li = img.closest('li');
            const sec = img.closest('.category-section');
            const head = sec && sec.querySelector(':scope > .category-header h2');
            if (head) parts.push(`<h3>${escapeHtml(head.innerText.trim())}</h3>`);
            if (li) parts.push(`<p>${escapeHtml(li.innerText.trim())}</p>`);
            else if (img.alt) parts.push(`<p>${escapeHtml(img.alt)}</p>`);
        }
        return parts.join('') || `<p>${escapeHtml(img.alt || '')}</p>`;
    }
    function show(i) {
        if (!list.length) return;
        idx = (i + list.length) % list.length;
        const img = list[idx];
        box.querySelector('.lb-img').src = img.currentSrc || img.src;
        box.querySelector('.lb-info').innerHTML = infoFor(img) + (list.length > 1 ? `<p class="lb-count">${idx + 1} / ${list.length}</p>` : '');
        box.querySelectorAll('.lb-nav').forEach(b => { b.hidden = list.length < 2; });
    }
    function open(img) {
        const scope = img.closest('.category-section') || document.getElementById('section-container') || document.body;
        list = [...scope.querySelectorAll('img')].filter(usable);
        if (!list.includes(img)) list = [img];
        if (!box) {
            box = document.createElement('div'); box.id = 'wwLightbox'; box.className = 'lb-overlay'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
            box.innerHTML = `<div class="lb-wrap"><button type="button" class="lb-close" aria-label="Close">✕</button>
                <div class="lb-media"><button type="button" class="lb-nav lb-prev" aria-label="Previous picture">‹</button><img class="lb-img" alt=""><button type="button" class="lb-nav lb-next" aria-label="Next picture">›</button></div>
                <div class="lb-info"></div></div>`;
            box.addEventListener('click', (e) => {
                if (e.target === box || e.target.closest('.lb-close')) close();
                else if (e.target.closest('.lb-prev')) show(idx - 1);
                else if (e.target.closest('.lb-next')) show(idx + 1);
            });
            box.addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
            box.addEventListener('touchend', (e) => { if (touchX === null) return; const dx = e.changedTouches[0].clientX - touchX; touchX = null; if (Math.abs(dx) > 50) show(idx + (dx < 0 ? 1 : -1)); });
            document.body.appendChild(box);
        }
        box.hidden = false; document.documentElement.classList.add('lb-open');
        show(list.indexOf(img));
    }
    function close() { if (box) box.hidden = true; document.documentElement.classList.remove('lb-open'); }
    document.addEventListener('click', (e) => {
        const img = e.target.closest && e.target.closest('#section-container img');
        if (!img || !usable(img)) return;
        e.preventDefault(); e.stopPropagation(); open(img);
    }, true);
    document.addEventListener('keydown', (e) => {
        if (!box || box.hidden) return;
        if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight') show(idx + 1); else if (e.key === 'ArrowLeft') show(idx - 1);
    });
    const css = document.createElement('style');
    css.textContent = `#section-container .loc-photo,#section-container .mission-hero{cursor:zoom-in}
        .lb-overlay{position:fixed;inset:0;z-index:10000;background:rgba(2,6,23,.92);display:flex;align-items:center;justify-content:center;padding:12px}
        .lb-overlay[hidden]{display:none}
        html.lb-open{overflow:hidden}
        .lb-wrap{position:relative;display:flex;gap:16px;width:min(1400px,100%);max-height:100%;align-items:stretch}
        .lb-media{position:relative;flex:1 1 auto;display:flex;align-items:center;justify-content:center;min-width:0}
        .lb-img{max-width:100%;max-height:calc(100vh - 40px);object-fit:contain;border-radius:10px;background:#000}
        .lb-info{flex:0 0 340px;max-height:calc(100vh - 40px);overflow:auto;background:#131d31;border:1px solid rgba(255,255,255,.1);border-radius:12px;padding:16px;color:#e2e8f0;font-size:.9rem;line-height:1.5}
        .lb-info h3{color:#fff;font-size:1.1rem;margin:6px 0}
        .lb-info p{margin:6px 0}.lb-sub{color:#94a3b8;font-size:.82rem}.lb-count{color:#64748b;font-size:.75rem}
        .lb-link{display:inline-block;margin-top:8px;color:var(--user-theme-accent,#ff5500);font-weight:800;text-decoration:none}
        .lb-close{position:absolute;top:-4px;right:-4px;z-index:3;width:38px;height:38px;border-radius:50%;border:none;background:#0f172a;color:#fff;font-size:1.1rem;cursor:pointer}
        .lb-nav{position:absolute;top:50%;transform:translateY(-50%);z-index:2;width:44px;height:44px;border-radius:50%;border:none;background:rgba(15,23,42,.75);color:#fff;font-size:1.6rem;cursor:pointer}
        .lb-prev{left:8px}.lb-next{right:8px}
        @media (max-width:900px){.lb-wrap{flex-direction:column}.lb-info{flex:0 0 auto;max-height:38vh}.lb-img{max-height:55vh}.lb-close{top:4px;right:4px}}`;
    document.head.appendChild(css);
})();
