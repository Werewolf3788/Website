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
// A game can have a separate PS4 trophy list; merge it with the main one so either version counts.
function mergePsnProgress(maps) {
    const out = {};
    maps.filter(Boolean).forEach(m => (Array.isArray(m) ? [...m.entries()] : Object.entries(m)).forEach(([k, t]) => {
        if (!t) return;
        const id = t.trophyId !== undefined ? t.trophyId : k, o = out[id];
        if (!o || (!o.earned && (t.earned || (t.currentValue || 0) > (o.currentValue || 0)))) out[id] = t;
    }));
    return Object.keys(out).length ? out : null;
}
function psnCommIds(commId) {
    const ps4 = window.appState?.gameData?.platforms?.playstation?.ps4?.commId;
    return [...new Set([commId, commId === ACTIVE_COMM_ID ? ps4 : null].filter(Boolean))];
}
async function readPsnProgress(tag, commId) {
    return mergePsnProgress(await Promise.all(psnCommIds(commId).map(c => readOnePsnList(tag, c))));
}
function trophyWhen(ts) {
    return ts ? new Date(ts).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
}
async function readOnePsnList(tag, commId) {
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

// Firestore platform docs are always ps | xbox | steam | pc. Aliases map onto those
// keys; unknown values stay empty so a save never falls back onto PlayStation.
const VALID_PLATFORMS = ['ps', 'xbox', 'steam', 'pc'];
function normalizePlatformKey(p) {
    const v = String(p || '').toLowerCase().trim();
    if (!v) return '';
    if (v.startsWith('play') || v === 'psn' || v === 'ps5' || v === 'ps4') return 'ps';
    if (v === 'microsoft' || v === 'windows') return 'pc';
    return VALID_PLATFORMS.includes(v) ? v : '';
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

    switchGame: async function(targetGameKey) {
        if (!targetGameKey) return;
        const normalized = targetGameKey.toLowerCase() === 'se5' ? 'sniperelite5' : targetGameKey.toLowerCase();
        if (normalized === this.gameId && this.gameData) return;

        CURRENT_GAME_KEY = normalized;
        this.gameId = CURRENT_GAME_KEY;

        const newUrl = `${window.location.pathname}?game=${CURRENT_GAME_KEY}`;
        window.history.replaceState({ path: newUrl }, '', newUrl);
        window.dispatchEvent(new CustomEvent('ww-game', { detail: CURRENT_GAME_KEY }));   // lets add-ons like cotw-kills.js follow the game switch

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
        this.campaignRank = null;
        this.campaignRankSource = null;
        this.activeMission = null;
        this.ranks = {};
        this.taggedTally = {};
        if (typeof cancelPendingSaves === 'function') cancelPendingSaves(this);
        if (typeof stopLiveSync === 'function') stopLiveSync();

        document.querySelectorAll('.game-pill').forEach(pill => {
            const key = pill.getAttribute('data-game-key');
            if (key === CURRENT_GAME_KEY || (key === 'se5' && CURRENT_GAME_KEY === 'sniperelite5')) {
                pill.classList.add('active');
            } else {
                pill.classList.remove('active');
            }
        });
        refreshGameDropdownLabel();

        this.friendsProgress = [];
        await loadAndHydrateGame(CURRENT_GAME_KEY);
        if (this.currentUser) this.syncFriendsProgress();
    },

    switchPlatform: async function(newPlatform, persistPin = true) {
        if (!newPlatform) return;
        const normalized = normalizePlatformKey(newPlatform);
        if (!normalized) return;

        // Drop the previous platform's timers, listeners, and in-memory ticks
        // BEFORE this.platform changes, so a late PlayStation save cannot land
        // on the Steam path (or the reverse).
        cancelPendingSaves(this);
        stopLiveSync();
        this.resetProgressState();
        this.platform = normalized;

        const platformSelector = document.getElementById('platformSelector') || document.getElementById('platformSelect');
        if (platformSelector) {
            const want = [...platformSelector.options].some(o => o.value === this.platform) ? this.platform
                : (this.platform === 'ps' && [...platformSelector.options].some(o => o.value === 'playstation') ? 'playstation' : this.platform);
            if (platformSelector.value !== want) platformSelector.value = want;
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

        this.updateStatus(`[Platform] Loading ${this.platform.toUpperCase()} progress…`);
        await this.loadProgress();
        surfacePcSettingsPanel();
        if (window.__gamesCatalog) renderGameDropdown(window.__gamesCatalog);
        if (this.currentUser) {
            this.syncFriendsProgress();
            if (this.platform === 'ps' && this.psnGamertag) {
                await autoCheckUserPsnTrophies();
            }
            const ok = await refreshPsnAutoJumpEligibility();
            if (ok && this.psnGamertag) startLiveGameFollow(this.psnGamertag).catch(e => console.warn('[Live game follow]', e));
        }
    },

    // Wipe every in-memory tick back to a blank catalog. loadProgress / hydrate
    // then rebuild unmarked items and overlay only the save for this.platform.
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
        this.campaignRank = null;
        this.campaignRankSource = null;
        this.activeMission = null;
        this.ranks = {};
        this.taggedTally = {};
        this.trophies_earned = 0;
        this.trophies_total = 0;
        this.trophies_percent = 0;
        this.steamAchNames = [];
        this._steamAchKey = null;
        this.psnTimes = {};
        this.psnStatus = null;
        this.psnSkeleton = null;
        this.wildlandsLoadout = null;
        this.wildlandsGunsmith = null;
        this._keptSaved = null;
        this._loadedKey = null;
        this._lastLocalSave = 0;
    },

    hydrateFromRawJson: function(data) {
        if (!data || typeof data !== 'object') return;
        this.resetProgressState(); // unmarked catalog; the platform save is applied after this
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
        applyGameSeo(data);
        renderGamePlaytime(data);

        searchGamePosterArt(ACTIVE_COMM_ID, this.gameTitle);

        // 1. Mission-by-Mission Schema (Sniper Elite Architecture)
        if (isMissionSchema(data)) {
            this.hydrateMissionSchema(data);
        }

        // 2. Legacy / Standard Collectibles & Walkthroughs
        if (data.collectibles && typeof data.collectibles === 'object') {
            for (const cKey in data.collectibles) {
                const group = data.collectibles[cKey];
                const rawItems = group?.items ? (Array.isArray(group.items) ? group.items : Object.values(group.items)) : [];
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
                            location_images: Array.isArray(cItem.location_images) ? cItem.location_images.filter((u) => typeof u === 'string' && u) : [],
                            map_x: cItem.map_x != null ? Number(cItem.map_x) : null,
                            map_y: cItem.map_y != null ? Number(cItem.map_y) : null,
                            // Tech-upgrade-style fields (cost in Tech Points, category, upgrade levels,
                            // and a Defiance-style unlock condition); harmless passthrough for any
                            // game that doesn't use them.
                            cost: cItem.cost != null ? cItem.cost : null,
                            category: cItem.category || '',
                            tags: cItem.tags || '',
                            // Short code (e.g. AC-ITA-05) shown on the card and searchable.
                            code: cItem.code || '',
                            // Older save keys for this same pickup (e.g. Gunsmith Scopes part_scope_*).
                            legacy_ids: Array.isArray(cItem.legacy_ids) ? cItem.legacy_ids.filter(id => typeof id === 'string' && id) : [],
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
                    if (item && item.collected) {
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
            collectibles: collectiblesForSave(this),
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
        migrateLoadouts(this);
        if (payload.activeMission !== undefined) this.activeMission = payload.activeMission;
        if (payload.taggedTally && typeof payload.taggedTally === 'object') this.taggedTally = payload.taggedTally;
        if (payload.campaignRank !== undefined && payload.campaignRank !== null && !(this.campaignRankSource === 'psn' && payload.campaignRankSource !== 'psn')) {
            this.campaignRank = payload.campaignRank; this.campaignRankSource = payload.campaignRankSource || 'manual';
        }
        this.trophies_earned = payload.trophies_earned || 0;
        this.trophies_total = payload.trophies_total || this.trophies_total;
        this.trophies_percent = payload.trophies_percent || 0;

        if (payload.collectibles) {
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
                if (this.missions[mId]) this.missions[mId].completed = !!payload.missions[mId].completed;
            }
        }

        if (payload.trophies) {
            for (const tKey in payload.trophies) {
                if (!this.trophies[tKey]) continue;
                const saved = payload.trophies[tKey] || {};
                this.trophies[tKey].earned = !!saved.earned;
                if (saved.psnSynced) this.trophies[tKey].psnSynced = true;
                if (saved.steamSynced) this.trophies[tKey].steamSynced = true;
                // PSN counters belong on the PlayStation save only.
                if (this.platform === 'ps') {
                    if (saved.progressValue !== undefined) this.trophies[tKey].progressValue = saved.progressValue;
                    if (saved.progressTarget !== undefined) this.trophies[tKey].progressTarget = saved.progressTarget;
                    if (saved.progressRate !== undefined) this.trophies[tKey].progressRate = saved.progressRate;
                }
            }
        }

        if (payload.medals) {
            for (const medId in payload.medals) {
                if (this.medals[medId]) {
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

        if (payload.wildlandsLoadout && typeof payload.wildlandsLoadout === 'object') {
            this.wildlandsLoadout = {
                primary: payload.wildlandsLoadout.primary || '',
                secondary: payload.wildlandsLoadout.secondary || '',
                pistol: payload.wildlandsLoadout.pistol || ''
            };
            try { localStorage.setItem(myLoadoutStorageKey(), JSON.stringify(this.wildlandsLoadout)); } catch (e) {}
        }

        if (payload.wildlandsGunsmith && typeof payload.wildlandsGunsmith === 'object') {
            this.wildlandsGunsmith = normalizeGunsmithSave(payload.wildlandsGunsmith);
            try { localStorage.setItem(gunsmithStorageKey(), JSON.stringify(this.wildlandsGunsmith)); } catch (e) {}
        }

        applyLegacyCollectibleProgress(this, payload);
        this.applyStateToUI();
    }
};

// Older Wildlands Gunsmith part ids still sitting on a save count for the matching Accessory Case.
function collectibleLegacyIds(it) {
    return Array.isArray(it && it.legacy_ids) ? it.legacy_ids.filter(id => typeof id === 'string' && id) : [];
}
function savedCollectibleCollected(groups, id) {
    if (!groups || typeof groups !== 'object' || !id) return false;
    for (const g of Object.values(groups)) {
        const items = g && g.items;
        if (!items || typeof items !== 'object') continue;
        const saved = Array.isArray(items) ? items.find(x => x && x.id === id) : items[id];
        if (saved === true || (saved && saved.collected)) return true;
    }
    return false;
}
function applyLegacyCollectibleProgress(st, payload) {
    const saved = payload && payload.collectibles;
    if (!st || !saved) return false;
    let changed = false;
    Object.values(st.collectibles || {}).forEach(group => {
        Object.values((group && group.items) || {}).forEach(it => {
            if (!it || it.collected) return;
            if (collectibleLegacyIds(it).some(id => savedCollectibleCollected(saved, id))) {
                it.collected = true;
                changed = true;
            }
        });
    });
    st._legacyMigrated = changed;
    return changed;
}
function collectiblesForSave(st) {
    const src = (st && st.collectibles) || {};
    const out = {};
    Object.keys(src).forEach(gk => {
        const g = src[gk] || {};
        const items = {};
        Object.keys(g.items || {}).forEach(id => { items[id] = Object.assign({}, g.items[id]); });
        out[gk] = Object.assign({}, g, { items });
    });
    Object.values(src).forEach(group => {
        Object.values((group && group.items) || {}).forEach(it => {
            const legs = collectibleLegacyIds(it);
            if (!legs.length) return;
            legs.forEach(lid => {
                let found = false;
                Object.values(out).forEach(og => {
                    if (og.items && og.items[lid]) {
                        og.items[lid] = Object.assign({}, og.items[lid], { collected: false });
                        found = true;
                    }
                });
                // Keep leftover Gunsmith keys from sticking the Accessory Case checked after an uncheck,
                // and from counting twice while the primary id is saved.
                if (!found) {
                    if (!out.gunsmith_scopes) out.gunsmith_scopes = { items: {} };
                    if (!out.gunsmith_scopes.items) out.gunsmith_scopes.items = {};
                    out.gunsmith_scopes.items[lid] = Object.assign({}, out.gunsmith_scopes.items[lid], { collected: false });
                }
            });
        });
    });
    return out;
}

// Section 4: Authoritative Storage Gate
window.appState.saveKey = function() { return [this.getUserKey(), normalizePlatformKey(this.platform) || this.platform, this.getCanonicalGameName()].join('|'); };
window.appState.saveProgress = function(onlyFields) {
    this._lastLocalSave = Date.now();
    let payload = this.buildPayload();
    const userKey = this.getUserKey();
    const gameName = this.getCanonicalGameName();
    const platform = normalizePlatformKey(this.platform);
    if (!platform) {
        console.warn('[Save blocked] unknown platform', this.platform);
        return;
    }
    this.platform = platform;
    payload.platform = platform;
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
        this.updateStatus('Waiting for your saved progress to load before saving…');
        return;
    }
    if (Array.isArray(onlyFields)) { const p = { updatedAt: payload.updatedAt }; onlyFields.forEach(k => { if (payload[k] !== undefined) p[k] = payload[k]; }); payload = p; }

    if (!this.currentUser || !userKey) {
        const guestKey = `guest_progress_${this.gameId}_${platform}`;
        try {
            localStorage.setItem(guestKey, JSON.stringify(payload));
            this.updateStatus(`[Guest Mode] Saved locally [${platform.toUpperCase()}].`);
        } catch (e) {}
        return;
    }

    if (firestore) {
        const docRef = firestore
            .collection("user")
            .doc(userKey)
            .collection("platform")
            .doc(platform)
            .collection("game")
            .doc(gameName);

        docRef.set(payload, { merge: true }).then(() => {
            this.updateStatus(`[Cloud Saved] user/${userKey}/platform/${platform}/game/${gameName}`);
        }).catch(err => {
            console.error("[Firestore Save Error]:", err);
            this.updateStatus(`Firestore Sync Error: ${err.message}`);
        });
    }
    // A real mark/unmark (click, tap, or key) happened just now: tell friends this player is on the tracker.
    if (Date.now() - (window.__wwLastUserInput || 0) < 10000) publishTrackerPresence();
};
// Lightweight "I'm marking the tracker" heartbeat. Writes only users/{emailKey}/trackerPresence
// (lastActiveAt + activeGame). Never write tracker presence into the collectible save.
let trackerPresenceLastWrite = 0;
function publishTrackerPresence() {
    const st = window.appState;
    if (!st || !st.currentUser || !st.currentUser.email || !rtdb) return;
    const now = Date.now();
    if (now - trackerPresenceLastWrite < 60000) return;
    trackerPresenceLastWrite = now;
    const emailKey = st.currentUser.email.replace(/@/g, '_at_').replace(/\./g, '_');
    const activeGame = (st.getCanonicalGameName && st.getCanonicalGameName()) || st.gameId || '';
    rtdb.ref(`/users/${emailKey}/trackerPresence`).set({
        lastActiveAt: firebase.database.ServerValue.TIMESTAMP,
        activeGame: String(activeGame).slice(0, 80),
        platform: String(st.platform || '').slice(0, 16)
    }).catch((err) => console.warn('[Tracker presence]', err && err.message));
}

// Live updates: your save (changed by another device, a sync or a friend action) and your PSN
// trophies show up on the open page by themselves - no refresh. A change that arrives while you
// are clicking waits a few seconds so it never undoes what you just ticked.
let liveSaveUnsub = null, livePsnUnsubs = [], lastUserInput = 0, liveApplyTimer = null, livePsnTimer = null;
['pointerdown', 'keydown', 'touchstart'].forEach(ev => addEventListener(ev, () => { lastUserInput = Date.now(); window.__wwLastUserInput = lastUserInput; }, { passive: true, capture: true }));
function cancelPendingSaves(st) {
    if (!st) return;
    ['_platformFixSave', '_trophyAutoSave', '_bonusSaveTimer', '_medalSaveTimer', '_ribbonSaveTimer',
     '_taggedSaveTimer', '_techLevelSaveTimer', '_pfSaveTimer', '_flashTimer'].forEach(k => {
        if (st[k]) { clearTimeout(st[k]); st[k] = null; }
    });
    clearTimeout(liveApplyTimer); liveApplyTimer = null;
    clearTimeout(livePsnTimer); livePsnTimer = null;
}
function stopLiveSync() {
    if (window.appState) window.appState.psnTimes = {};
    if (liveSaveUnsub) { try { liveSaveUnsub(); } catch (e) {} liveSaveUnsub = null; }
    livePsnUnsubs.forEach(u => { try { u(); } catch (e) {} }); livePsnUnsubs = [];
    clearTimeout(liveApplyTimer); liveApplyTimer = null;
    clearTimeout(livePsnTimer); livePsnTimer = null;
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
            if (d && d.platform && normalizePlatformKey(d.platform) && normalizePlatformKey(d.platform) !== normalizePlatformKey(st.platform)) return;
            const at = d.updatedAt && typeof d.updatedAt.toMillis === 'function' ? d.updatedAt.toMillis() : 0;
            if (at && st._lastLocalSave && Math.abs(at - st._lastLocalSave) < 15000) return;   // the echo of our own save
            st.applyPayload(d);
            st.updateStatus('[Live] Progress updated.');
        };
        apply();
    }, err => console.warn('[Live save]', err && err.message));
}
function startLivePsn(st) {
    if (!st.psnGamertag || !ACTIVE_COMM_ID || st.platform !== 'ps') return;
    const db = psnRtdb || rtdb; if (!db) return;
    const tags = [...new Set([String(st.psnGamertag).trim(), String(st.psnGamertag).trim().toLowerCase()])];
    tags.flatMap(t => psnCommIds(ACTIVE_COMM_ID).map(c => [t, c])).forEach(([t, c]) => {
        const ref = db.ref(`/psn/gamertags/${t}/liveTrophyProgress/${c}`);
        let first = true;
        const cb = () => { if (first) { first = false; return; } clearTimeout(livePsnTimer); livePsnTimer = setTimeout(() => autoCheckUserPsnTrophies(), 800); };
        ref.on('value', cb, () => {});
        livePsnUnsubs.push(() => ref.off('value', cb));
    });
}

window.appState.loadProgress = async function() {
    const userKey = this.getUserKey();
    const gameName = this.getCanonicalGameName();
    const platform = normalizePlatformKey(this.platform);
    cancelPendingSaves(this);
    stopLiveSync();
    if (platform) this.platform = platform;

    // Always start from a blank catalog so the previous platform's ticks cannot
    // stay on screen when this platform has no save yet.
    if (this.gameData) this.hydrateFromRawJson(this.gameData);
    else this.resetProgressState();

    // Signed in but the friend code hasn't loaded yet: don't read guest storage or any other key.
    // Sign-in calls loadProgress again as soon as the friend code is in.
    if (this.currentUser && !userKey) {
        this._loadedKey = null;
        this.updateStatus('Loading your account…');
        this.applyStateToUI();
        return;
    }

    if (!this.currentUser || !userKey) {
        const guestKey = `guest_progress_${this.gameId}_${this.platform}`;
        try {
            const raw = localStorage.getItem(guestKey);
            if (raw) {
                const guest = JSON.parse(raw);
                if (!guest.platform || normalizePlatformKey(guest.platform) === this.platform) this.applyPayload(guest);
                else this.applyStateToUI();
                if (this._legacyMigrated) this.saveProgress();
                this.updateStatus(`[Guest Mode] Restored local progress [${this.platform.toUpperCase()}].`);
                return;
            }
        } catch (e) {}
        this.applyStateToUI();
        this.updateStatus(`[Guest Mode] No local progress on ${this.platform.toUpperCase()} yet.`);
        return;
    }

    if (firestore) {
        const wantKey = this.saveKey();
        this._loadedKey = null;
        try {
            const docRef = firestore
                .collection("user")
                .doc(userKey)
                .collection("platform")
                .doc(this.platform)
                .collection("game")
                .doc(gameName);

            const doc = await docRef.get({ source: 'server' }).catch(() => docRef.get());
            if (wantKey !== this.saveKey()) return; // user/game/platform changed while loading
            let cloudEmpty = !doc.exists;
            if (doc.exists) {
                const data = doc.data() || {};
                if (data.platform && normalizePlatformKey(data.platform) && normalizePlatformKey(data.platform) !== this.platform) {
                    cloudEmpty = true;
                    this.applyStateToUI();
                    this.updateStatus(`[Cloud Synced] Ignored a save tagged for ${String(data.platform).toUpperCase()} while viewing ${this.platform.toUpperCase()}.`);
                } else {
                    this.applyPayload(data);
                    this.updateStatus(`[Cloud Synced] Loaded progress data.`);
                }
            } else {
                // Empty platform: keep the clean 0-progress catalog. Do not write a doc
                // just because this platform was opened.
                this.applyStateToUI();
                this.updateStatus(`[Cloud Synced] No saved progress on ${this.platform.toUpperCase()} yet.`);
            }
            const mergedGuest = mergeGuestProgressIntoState(this, cloudEmpty);
            this._loadedKey = wantKey;
            if (mergedGuest || this._legacyMigrated) this.saveProgress();
            startLiveSave(this, docRef, wantKey);
            if (this.platform === 'ps') psnReady.then(() => { if (wantKey === this.saveKey()) startLivePsn(this); });
        } catch (err) {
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

let ownProfileRef = null, ownProfileCb = null, friendProfileOffs = [];
function stopOwnProfileWatch() {
    if (ownProfileRef && ownProfileCb) { try { ownProfileRef.off('value', ownProfileCb); } catch (e) {} }
    ownProfileRef = ownProfileCb = null;
}
function stopFriendProfileWatches() {
    friendProfileOffs.forEach(off => { try { off(); } catch (e) {} });
    friendProfileOffs = [];
}
function applyOwnIdentity(uData, user) {
    uData = uData || {};
    applyUserProfileStyling(uData);
    if (uData.username && String(uData.username).trim()) {
        appState.activeUser = String(uData.username).trim();
        const n1 = document.getElementById('resistance-name');
        if (n1) n1.innerText = `${appState.activeUser.toUpperCase()} [${appState.platform.toUpperCase()}]`;
        const n2 = document.getElementById('userDisplayName');
        if (n2) n2.innerText = appState.activeUser;
    }
    const av = uData.avatar_url || (user && user.photoURL) || '';
    try {
        if (av) localStorage.setItem('ww_user_avatar', av); else localStorage.removeItem('ww_user_avatar');
        if (uData.username) localStorage.setItem('ww_user_name', String(uData.username).trim());
        window.dispatchEvent(new Event('ww-avatar'));
    } catch (e) {}
}
function watchFriendProfiles() {
    stopFriendProfileWatches();
    toArr(appState.friendsProgress).forEach(f => {
        if (!f || !f.userKey) return;
        const ref = rtdb.ref('/users/' + f.userKey);
        const cb = snap => {
            const u = snap.val() || {};
            const nextAv = u.avatar_url || f.avatar || '';
            const nextNm = u.username || u.display_name || f.name;
            if (nextAv === f.avatar && nextNm === f.name) return;
            f.avatar = nextAv;
            f.name = nextNm;
            renderSquadRoster();
        };
        ref.on('value', cb);
        friendProfileOffs.push(() => { try { ref.off('value', cb); } catch (e) {} });
    });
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
    (st.steamAchNames || []).forEach(n => s.add(xnorm(n)));
    return s;
}
// Platforms are kept apart. Older versions copied PSN trophies (and Steam achievements) into
// whichever platform save was open; take those back off, along with the collectibles they ticked.
function dropOtherPlatformTrophies(st) {
    let undo = false;
    Object.values(st.trophies || {}).forEach(t => {
        if (!t) return;
        if (t.psnSynced && st.platform !== 'ps') { t.earned = false; delete t.psnSynced; undo = true; }
        if (t.steamSynced && st.platform !== 'steam') { t.earned = false; delete t.steamSynced; undo = true; }
    });
    if (!undo) return;
    const earned = new Set(Object.values(st.trophies || {}).filter(t => t && t.earned && t.name).map(t => xnorm(t.name)));
    Object.values(st.collectibles || {}).forEach(g => {
        const rules = Array.isArray(g.trophy_completes) ? g.trophy_completes : [];
        Object.values(g.items || {}).forEach(it => {
            if (!it || !it.autoTrophy) return;
            const still = rules.some(r => r && earned.has(xnorm(r.trophy)) && (!Array.isArray(r.categories) || r.categories.map(xnorm).includes(xnorm(it.category))));
            if (!still) { it.collected = false; delete it.autoTrophy; }
        });
    });
    clearTimeout(st._platformFixSave); st._platformFixSave = setTimeout(() => st.saveProgress(['trophies', 'collectibles']), 800);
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
    if (st.platform !== 'steam') { st.steamAchNames = []; st._steamAchKey = null; return; }
    const appid = st.gameData && st.gameData.platforms && st.gameData.platforms.steam && st.gameData.platforms.steam.appId;
    if (!appid || !st.steamId || typeof rtdb === 'undefined') return;
    const key = `${st.steamId}_${appid}`;
    if (st._steamAchKey === key) return;
    st._steamAchKey = key;
    Promise.all([
        rtdb.ref(`/platforms/steam_users/${st.steamId}/ach/${appid}/u`).once('value'),
        rtdb.ref(`/platforms/steam_games/${appid}/ach`).once('value')
    ]).then(([u, names]) => {
        const got = toArr(u.val()).map(x => Array.isArray(x) ? x[0] : x).filter(Boolean);
        const nm = names.val() || {};
        if (st.platform !== 'steam' || st._steamAchKey !== key) return;
        st.steamAchNames = got.map(api => (nm[api] && nm[api].n) || api);
        if (!st.steamAchNames.length) return;
        const have = new Set(st.steamAchNames.map(xnorm));
        let mark = false;
        Object.values(st.trophies || {}).forEach(t => { if (t && t.name && !t.earned && have.has(xnorm(t.name))) { t.earned = true; t.steamSynced = true; mark = true; } });
        if (mark) st.saveProgress(['trophies']);
        st.applyStateToUI();
    }).catch(e => console.warn('[Steam achievements]', e && e.message));
}

window.appState.applyStateToUI = function() {
    window.dispatchEvent(new Event('ww-state'));   // lets add-ons like cotw-kills.js re-read your save and your squad's
    // Editable resource counters ("resources" in the game JSON): show compact HUD amounts.
    document.querySelectorAll('.res-input[data-res]').forEach(el => {
        const n = walletResInt(this.wallet && this.wallet['res_' + el.dataset.res]);
        if (document.activeElement !== el) el.value = formatCompactHud(n);
        const name = el.getAttribute('aria-label') || el.dataset.res;
        el.title = name + ': ' + n.toLocaleString('en-US');
        const slot = el.closest('.wl-hud-slot');
        if (slot) {
            const hint = slot.getAttribute('data-hint');
            slot.title = name + (hint ? ' — ' + hint : '') + ': ' + n.toLocaleString('en-US');
        }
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
            ? '<b>Still needed to max every skill:</b> ' + keys.map(k => `<span class="rc-part ${resHave(k) >= need[k] ? 'rc-ok' : 'rc-short'}" title="${escapeHtml(RES_LABELS[k].short)}: ${fmtNum(need[k])}">${wlHudIconHtml(RES_LABELS[k].res, 16)} ${formatCompactHud(need[k])} ${RES_LABELS[k].short}</span>`).join('')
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
        if (this.platform !== 'ps' || !t || t.earned || !(t.progressTarget || t.progressRate != null)) { el.hidden = true; return; }
        const max = t.progressTarget || 100, v = t.progressTarget ? (t.progressValue || 0) : Math.round(t.progressRate || 0);
        el.innerHTML = `🎮 PSN progress: ${t.progressTarget ? `${fmtNum(v)}/${fmtNum(max)}` : `${v}%`}` + meterHtml(max - v, max, '').replace(/^<span class="wm-num[^>]*>.*?<\/span>/, '');
        el.hidden = false;
    });
    // when each trophy was earned (PlayStation save only)
    document.querySelectorAll('.game-item-card[data-type="trophy"]').forEach(el => {
        const ts = this.platform === 'ps' && this.trophies[el.dataset.id]?.earned && this.psnTimes?.[el.dataset.id];
        let row = el.querySelector(':scope > .trophy-when');
        if (!ts) { if (row) row.remove(); return; }
        if (!row) { row = document.createElement('div'); row.className = 'trophy-when'; row.style.cssText = 'font-size:0.72rem;color:#94a3b8;margin-top:4px;'; el.appendChild(row); }
        row.textContent = `🏆 Earned ${trophyWhen(ts)}`;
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
    refreshGunUpgradeFinder();
    refreshGunsmithLoadout();
    refreshRecommendedLoadouts();
    addWeaponUpgradeButtons();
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
                isDone = !!it.collected;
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

    refreshSectionProgress(this);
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
    applyCollectibleFilters();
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
            const rolledUp = rawKeys.length > 24 && rawKeys.every(regionOf);
            if (rolledUp) {
                rawKeys.forEach(k => { const region = regionOf(k); (groups[region] = groups[region] || []).push(...rawGroups[k]); });
            } else {
                Object.assign(groups, rawGroups);
            }
            const chips = Object.entries(groups).map(([g, list]) => {
                const done = doneOf(list), total = list.length;
                const cls = done === total && total > 0 ? ' is-done' : (done > 0 ? ' is-partial' : '');
                const label = collectibleGroupLabel(g, data);
                const filterAttr = rolledUp
                    ? ` data-filter-region="${escapeHtml(g)}"`
                    : ` data-filter-cat="${escapeHtml(g)}"`;
                return `<button type="button" class="metric-chip${cls}"${filterAttr} title="Show ${escapeHtml(label)}">${escapeHtml(label)} <b>${done}/${total}</b></button>`;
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
    grid.querySelectorAll('.metric-chip[data-filter-cat], .metric-chip[data-filter-region]').forEach(btn => {
        btn.onclick = () => {
            const cat = btn.getAttribute('data-filter-cat');
            const region = btn.getAttribute('data-filter-region');
            if (cat) jumpToCollectibleCategory(cat);
            else if (region) jumpToCollectibleRegion(region);
        };
    });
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
// In-game Wildlands HUD order. Firestore keys stay res_skill_points / res_gasoline /
// res_medication / res_comms / res_food; only the icons and labels change.
const WL_HUD = [
    { id: 'skill_points', file: 'skill_points.png', label: 'Skill Points' },
    { id: 'gasoline', file: 'gasoline.png', label: 'Gasoline' },
    { id: 'medication', file: 'medicine.png', label: 'Medicine' },
    { id: 'comms', file: 'comms.png', label: 'Comms' },
    { id: 'food', file: 'food.png', label: 'Food' }
];
// Compact HUD numbers: under 10,000 stay plain; 10,000+ become 10k / 12.5k.
function formatCompactHud(value) {
    const n = walletResInt(value);
    if (n < 10000) return String(n);
    const rounded = Math.round((n / 1000) * 100) / 100;
    return rounded.toFixed(2).replace(/\.?0+$/, '') + 'k';
}
// Accept 15k, 15K, 12.5k, 10k, 9550, 15,000. Always returns a non-negative integer.
function parseCompactNumber(raw) {
    if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, Math.round(raw));
    let s = String(raw == null ? '' : raw).trim().replace(/,/g, '').replace(/\s+/g, '');
    if (!s) return 0;
    const m = /^(-?\d+(?:\.\d+)?)([kK])?$/.exec(s);
    if (!m) return 0;
    let n = Number(m[1]);
    if (!Number.isFinite(n)) return 0;
    if (m[2]) n *= 1000;
    if (n < 0) return 0;
    return Math.round(n);
}
function walletResInt(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.round(value));
    if (value == null || value === '') return 0;
    return parseCompactNumber(value);
}
function wlHudMeta(resId) {
    return WL_HUD.find(x => x.id === resId) || null;
}
function wlHudIconUrl(file) {
    return (typeof wmAssetUrl === 'function') ? wmAssetUrl('Images/wildlands/hud-icons/' + file) : ('../Images/wildlands/hud-icons/' + file);
}
function wlHudIconHtml(resId, size) {
    const meta = wlHudMeta(resId);
    if (!meta) return '';
    const px = Number(size) || 28;
    return `<img class="wl-hud-ico" src="${escapeHtml(wlHudIconUrl(meta.file))}" alt="" width="${px}" height="${px}">`;
}
function rankCostParts(c) {
    return Object.keys(RES_LABELS).filter(k => Number(c && c[k]) > 0).map(k => [k, Number(c[k])]);
}
function resHave(k) {
    return walletResInt(appState.wallet && appState.wallet['res_' + RES_LABELS[k].res]);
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
    groups.forEach(g => Object.entries(this.collectibles[g].items || {}).forEach(([id, it]) => { before[g + '|' + id] = !!it.collected; it.collected = value; }));
    if (!groups.length) return;
    markAllUndo = { missionKey, before };
    document.querySelectorAll('.mark-all-bar .mark-undo').forEach(b => { b.hidden = b.closest('.mark-all-bar').dataset.mission !== missionKey; });
    this.applyStateToUI(); this.saveProgress();
    this.updateStatus(`${value ? 'Marked' : 'Cleared'} all collectibles in ${missionKey.replace(/_/g, ' ')}.`);
};
window.appState.undoMarkAll = function() {
    if (!markAllUndo) return;
    Object.entries(markAllUndo.before).forEach(([k, v]) => { const [g, id] = k.split('|'); const it = this.collectibles[g]?.items?.[id]; if (it) it.collected = v; });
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
window.appState.toggleItem = function(itemId, type, group) {
    if (type === 'collectible') {
        if (group && this.collectibles[group]?.items?.[itemId]) {
            this.collectibles[group].items[itemId].collected = !this.collectibles[group].items[itemId].collected;
            mirrorStarFromMedal(this, this.collectibles[group].items[itemId]);
        }
    } else if (type === 'trophy') {
        if (!this.trophies[itemId]) this.trophies[itemId] = { earned: false };
        this.trophies[itemId].earned = !this.trophies[itemId].earned;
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
};

window.appState.updateStatus = function(msg) {
    const statLine = document.getElementById('stat-line');
    if (statLine) statLine.innerText = `[${new Date().toLocaleTimeString('en-US', { hour12: false })}] ${msg}`;
};
// Pop-up note at the bottom of the screen, so a refused click says why right where you are
// (the status line is at the top of the page, out of sight when you're down in the skill cards).
window.appState.flashNotice = function(msg) {
    this.updateStatus(msg);
    let n = document.getElementById('wwFlashNotice');
    if (!n) {
        n = document.createElement('div'); n.id = 'wwFlashNotice';
        n.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:99999;max-width:min(560px,92vw);background:#1e293b;color:#fff;border:1px solid #f59e0b;border-left:4px solid #f59e0b;border-radius:12px;padding:12px 16px;font-size:0.9rem;font-weight:600;box-shadow:0 12px 30px rgba(0,0,0,.6);';
        document.body.appendChild(n);
    }
    n.textContent = msg; n.style.display = 'block';
    clearTimeout(this._flashTimer); this._flashTimer = setTimeout(() => { n.style.display = 'none'; }, 5000);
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
async function readFriendSave(keys, platforms, gameName) {
    if (!firestore) return null;
    // A friend's progress lives under their friend code (never an email key), possibly on more
    // than one platform. Read them all and use the one they updated most recently.
    const reads = [];
    for (const key of keys) for (const plat of platforms) {
        const platKey = normalizePlatformKey(plat);
        if (!platKey) continue;
        reads.push(firestore.collection('user').doc(key).collection('platform').doc(platKey).collection('game').doc(gameName).get()
            .then(doc => doc.exists ? { data: doc.data(), key, platform: platKey } : null)
            .catch(err => { console.warn('[Squad] could not read', key, platKey, err && err.message); return null; }));
    }
    const found = (await Promise.all(reads)).filter(Boolean);
    const when = (r) => { const u = r.data && r.data.updatedAt; return u && typeof u.toMillis === 'function' ? u.toMillis() : (Number(u) || 0); };
    found.sort((a, b) => when(b) - when(a));
    if (!found[0]) return null;
    // The newest save wins for ticks, but kills logged on another platform's save still count.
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
            try { const raw = (await rtdb.ref(`/accounts/friend_codes/${code}`).once('value')).val(); const k = await ownerKeyOfCode(raw, code, async (pth) => (await rtdb.ref('/' + pth).once('value')).val()); if (k) userKey = k; } catch (e) {}
            if (userKey) { try { profile = (await rtdb.ref(`/users/${userKey}`).once('value')).val() || {}; } catch (e) {} }
            const name = profile.username || profile.display_name || fObj.username || code;   // their current username wins over the one saved when added
            // Respect the friend's "Game & trophy tracking" setting (default: friends can see it).
            const scope = profile.tracking_scope || 'friends';
            let allowed = scope !== 'private';
            if (scope === 'close') {
                allowed = false;
                const myCode = this.myFriendCode;
                if (userKey && myCode) { try { allowed = (await rtdb.ref(`/users/${userKey}/friends/${myCode}/close_friend`).once('value')).val() === true; } catch (e) {} }
            }
            const psnTagEarly = profile.psn_username || fObj.psn_username || '';
            const nowWho = {
                code, userKey, psn: psnTagEarly, xbox: profile.xbox_gamertag || fObj.xbox_gamertag, steam: profile.steam_id,
                nowPlaying: profile.now_playing, trackerPresence: profile.trackerPresence, profile,
                mobileGameActive: profile.mobileGameActive, activeMobileGame: profile.activeMobileGame,
                presence: profile.presence, lastActiveAt: profile.lastActiveAt, activeGame: profile.activeGame
            };
            const squad = window.WWNowPlaying && window.WWNowPlaying.squadStatus
                ? await window.WWNowPlaying.squadStatus(rtdb, nowWho).catch(() => ({ online: false, kind: '', label: '', game: '' }))
                : { online: false, kind: '', label: '', game: '' };
            if (!allowed) return { code, userKey, name, avatar: profile.avatar_url || fObj.avatar_url || '', hidden: scope, done: new Set(), ribbons: {}, hasSave: false, psnCount: 0, nowWho, squad, nowPlays: [], psnTag: psnTagEarly };
            const avatar = profile.avatar_url || fObj.avatar_url || '';
            const viewPlat = normalizePlatformKey(this.platform);
            const plats = [...new Set([normPlatform(profile.primary_platform), normPlatform(fObj.primary_platform), viewPlat, 'ps', 'xbox', 'steam', 'pc'].filter(Boolean))];
            // Squad badges follow the platform on screen. A friend's PlayStation save
            // must not light up cards while the tracker is showing Steam (or the reverse).
            const save = viewPlat ? await readFriendSave([code], [viewPlat], gameName) : null;   // friend saves live under the friend code only
            const psnTag = psnTagEarly;
            const psnEarned = [], trophyProg = {}, psnTimes = {};
            let psnRank = null;
            const friendPlat = viewPlat;   // keep each friend's platforms apart too
            if (psnTag && ACTIVE_COMM_ID && friendPlat === 'ps') {
                try {
                    const live = await readPsnProgress(psnTag, ACTIVE_COMM_ID);
                    const entries = Array.isArray(live) ? [...live.entries()] : Object.entries(live || {});
                    const crf = this.gameData && this.gameData.campaign_rank;
                    entries.forEach(([tId, t]) => {
                        if (!t) return;
                        const id = t.trophyId !== undefined ? t.trophyId : tId;
                        if (t.earned === true || t.isEarned === true) { psnEarned.push(`trophy_${this.gameId}_${id}`); psnTimes[`trophy_${this.gameId}_${id}`] = t.timestamp; }
                        else { const cur = Number(t.currentValue ?? t.trophyProgress ?? 0) || 0, tgt = Number(t.targetValue ?? 0) || 0; if (cur > 0) trophyProg[`trophy_${this.gameId}_${id}`] = tgt ? `${fmtNum(cur)}/${fmtNum(tgt)}` : `${Math.round(Number(t.progressRate) || 0)}%`; }
                        if (crf && String(id) === String(crf.trophyId)) psnRank = (t.earned === true || t.isEarned === true) ? crf.max : Number(t.currentValue ?? t.trophyProgress ?? 0) || null;
                    });
                } catch (e) {}
            }
            // Live "playing now" on every platform: the shared reader in assets/now-playing.js
            const nowPlays = window.WWNowPlaying ? await window.WWNowPlaying.read(rtdb, nowWho).catch(() => []) : [];
            var sid = String(profile.steam_id || '').trim();
            try { if (sid && !/^7656119\d{10}$/.test(sid)) { const vn = (await rtdb.ref(`/platforms/steam_vanity/${sid.toLowerCase()}`).once('value')).val(); sid = typeof vn === 'string' ? vn : ''; } } catch (e) {}
            // Steam friends: their unlocked achievements count as the matching trophy cards (matched by name).
            const appid = this.gameData && this.gameData.platforms && this.gameData.platforms.steam && this.gameData.platforms.steam.appId;
            if (appid && friendPlat === 'steam' && typeof sid === 'string' && /^7656119\d{10}$/.test(sid)) {
                try {
                    const [u, nm] = await Promise.all([rtdb.ref(`/platforms/steam_users/${sid}/ach/${appid}/u`).once('value'), rtdb.ref(`/platforms/steam_games/${appid}/ach`).once('value')]);
                    const names = nm.val() || {}, got = new Set(toArr(u.val()).map(x => Array.isArray(x) ? x[0] : x).filter(Boolean).map(a => xnorm((names[a] && names[a].n) || a)));
                    Object.entries(this.trophies || {}).forEach(([k, t]) => { if (t && t.name && got.has(xnorm(t.name)) && !psnEarned.includes(k)) psnEarned.push(k); });
                } catch (e) {}
            }
            const { done, ribbons, medalProg, rankProg } = friendDoneSet(save && save.data, psnEarned);
            const rank = psnRank || (save && save.data && save.data.campaignRank) || null;
            return {
                code, userKey, name, avatar, nowPlays, nowWho, squad, plats, steamId: (typeof sid === 'string' && /^7656119\d{10}$/.test(sid)) ? sid : '',
                platform: save ? save.platform : (viewPlat || ''), hasSave: !!save, psnTag, psnCount: psnEarned.length,
                done, ribbons, medalProg, rankProg, trophyProg, psnTimes, rank, save: save && save.data, killLogs: (save && save.killLogs) || {},
                // kept so a live Firestore update can recompute done/ribbons without re-running
                // the whole friend fetch (RTDB lookups + PSN) again
                saveDocKey: save && save.key, psnEarnedList: psnEarned
            };
        }));
        if (token !== friendSyncToken) return;
        this.friendsProgress = results;
        this.applyStateToUI();
        renderSquadRoster();
        watchFriendPresence(results, token);
        watchFriendProfiles();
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
// Live squad online status: PlayStation / mobile / tracker presence, via assets/now-playing.js.
// Tracker marks and mobile heartbeats are watched live; PSN is re-read on the same minute tick.
function watchFriendPresence(results, token) {
    let redraw = null;
    const schedule = () => { clearTimeout(redraw); redraw = setTimeout(() => { if (token === friendSyncToken) renderSquadRoster(); }, 200); };
    const refreshOne = async (cur) => {
        if (!cur || !cur.nowWho || !window.WWNowPlaying) return;
        try {
            cur.nowPlays = await window.WWNowPlaying.read(rtdb, cur.nowWho).catch(() => cur.nowPlays || []);
            if (window.WWNowPlaying.squadStatus) cur.squad = await window.WWNowPlaying.squadStatus(rtdb, cur.nowWho).catch(() => cur.squad || { online: false });
        } catch (e) {}
        schedule();
    };
    const listen = (ref, onVal) => {
        const cb = snap => { if (token === friendSyncToken) onVal(snap.val()); };
        ref.on('value', cb, err => console.warn('[Squad presence]', err && err.message));
        friendSnapshotUnsubs.push(() => ref.off('value', cb));
    };
    toArr(results).forEach(entry => {
        if (!entry) return;
        const cur = () => toArr(appState.friendsProgress).find(x => x.code === entry.code);
        if (entry.userKey) {
            listen(rtdb.ref(`/users/${entry.userKey}/trackerPresence`), v => {
                const c = cur(); if (!c || !c.nowWho) return;
                c.nowWho.trackerPresence = v; refreshOne(c);
            });
            listen(rtdb.ref(`/users/${entry.userKey}/now_playing`), v => {
                const c = cur(); if (!c || !c.nowWho) return;
                c.nowWho.nowPlaying = v; refreshOne(c);
            });
        }
        if (entry.code) {
            listen(rtdb.ref(`/mobilegames/rooms/presence/${String(entry.code).toUpperCase()}`), () => {
                const c = cur(); if (c) refreshOne(c);
            });
        }
        if (entry.psnTag) {
            const key = String(entry.psnTag).replace(/[.$#\[\]\/]/g, '_');
            const db = psnRtdb || rtdb;
            Promise.resolve(psnRtdb ? psnReady : null).then(() => {
                if (token !== friendSyncToken) return;
                ['online', 'onlineStatus', 'currentGame'].forEach(field => listen(db.ref(`/psn/gamertags/${key}/${field}`), () => {
                    const c = cur(); if (c) refreshOne(c);
                }));
            });
        }
    });
    const t = setInterval(() => {
        if (token !== friendSyncToken) return clearInterval(t);
        if (document.hidden) return;
        toArr(appState.friendsProgress).forEach(c => refreshOne(c));
    }, 60000);
    friendSnapshotUnsubs.push(() => clearInterval(t));
}
function friendInitials(n) { return String(n || '?').trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase(); }
function friendBadge(f, extra, notDone) {
    const first = String(f.name || '').trim().split(/\s+/)[0];
    return `<span class="fm-chip" data-ww-friend-open data-code="${escapeHtml(f.code || '')}" data-key="${escapeHtml(f.userKey || '')}" data-name="${escapeHtml(f.name || '')}" data-avatar="${escapeHtml(f.avatar || '')}" title="${escapeHtml(f.name)}${extra ? ' — ' + escapeHtml(extra) : ' has this'}">${f.avatar ? `<img src="${toSecureUrl(f.avatar)}" alt="" onerror="this.remove()">` : `<b>${escapeHtml(friendInitials(f.name))}</b>`}${notDone ? '' : '✓ '}${escapeHtml(first)}${extra ? ` <i>${escapeHtml(extra)}</i>` : ''}</span>`;
}
function friendIsOnline(f) { return !!(f && f.squad && f.squad.online); }
function squadStatusPill(f) {
    if (!friendIsOnline(f)) return '';
    const label = (f.squad && f.squad.label) || (f.squad.kind === 'ps' ? 'Online on PS' : f.squad.kind === 'mobile' ? 'Active on mobile' : 'Active on tracker');
    return `<div class="squad-online-pill">🟢 ${escapeHtml(label)}</div>`;
}
function squadFriendCode() {
    const shown = document.getElementById('myFriendCodeDisplay');
    return (appState && appState.myFriendCode) || (shown && shown.textContent) || '--';
}
window.appState.toggleOfflineSquad = function() {
    window._squadShowOffline = !window._squadShowOffline;
    renderSquadRoster();
};
function squadCardHtml(f, cards, total, hunting) {
    const doneHere = cards.filter(c => c.getAttribute('data-type') !== 'ribbon' && f.done && f.done.has(c.getAttribute('data-id'))).length;
    const trophies = cards.filter(c => c.getAttribute('data-type') === 'trophy');
    const tDone = trophies.filter(c => f.done && f.done.has(c.getAttribute('data-id'))).length;
    const ribbonTotal = Object.values(f.ribbons || {}).reduce((a, b) => a + b, 0);
    const sv = f.save || {};
    const stats = hunting
        ? `<span>Level <strong>${escapeHtml(String(sv.wallet?.level || '?'))}</strong></span><span>Kills <strong>${toArr(sv.harvestLog).length}</strong></span><span>🏆 <strong>${toArr(sv.harvestLog).filter(h => h.taxidermy).length}</strong></span>`
        : `${f.rank ? `<span>Rank <strong>${f.rank}</strong></span>` : ''}<span>Checklist <strong>${doneHere}/${total}</strong></span>${trophies.length ? `<span>Trophies <strong>${tDone}/${trophies.length}</strong></span>` : ''}${ribbonTotal ? `<span>Ribbons <strong>${fmtNum(ribbonTotal)}</strong></span>` : ''}`;
    const onlineCls = friendIsOnline(f) ? ' is-online' : ' is-offline';
    const friendOpen = `data-ww-friend-open data-code="${escapeHtml(f.code || '')}" data-key="${escapeHtml(f.userKey || '')}" data-name="${escapeHtml(f.name || '')}" data-avatar="${escapeHtml(f.avatar || '')}"`;
    if (f.hidden) return `<div class="squad-card${onlineCls}">${f.avatar ? `<img src="${toSecureUrl(f.avatar)}" class="squad-av" ${friendOpen} onerror="this.style.display='none'">` : `<div class="squad-av squad-ini" ${friendOpen}>${escapeHtml(friendInitials(f.name))}</div>`}
        <div style="flex:1;"><div style="font-weight:900;color:#fff;font-size:0.95rem;" ${friendOpen}>${escapeHtml(f.name)}</div>${squadStatusPill(f)}<div style="font-size:0.72rem;color:#94a3b8;">🔒 ${f.hidden === 'close' ? 'Shares tracking with close friends only' : 'Keeps game tracking private'}</div></div></div>`;
    const note = !f.hasSave && !f.psnCount ? 'No save for this game yet' : [f.hasSave ? `Save on ${String(f.platform || '').toUpperCase()}` : 'No site save', f.psnTag ? (f.psnCount ? `PSN ${f.psnTag}: ${f.psnCount} trophies` : `PSN ${f.psnTag}`) : ''].filter(Boolean).join(' · ');
    return `<div class="squad-card${onlineCls}">
        ${f.avatar ? `<img src="${toSecureUrl(f.avatar)}" class="squad-av" ${friendOpen} onerror="this.style.display='none'">` : `<div class="squad-av squad-ini" ${friendOpen}>${escapeHtml(friendInitials(f.name))}</div>`}
        <div style="flex:1;min-width:0;"><div style="font-weight:900;color:#fff;font-size:0.95rem;" ${friendOpen}>${escapeHtml(f.name)}</div>
        ${squadStatusPill(f)}
        <div class="squad-stats">${stats}</div><div style="font-size:0.68rem;color:#64748b;">${escapeHtml(note)}</div>
        <button type="button" class="pack-btn" style="margin-top:6px;" onclick="appState.showFriendAllGames('${escapeHtml(f.code)}', this)">📚 All games</button>
        <div class="squad-all" data-for="${escapeHtml(f.code)}"></div></div></div>`;
}
function renderSquadRoster() {
    const el = document.getElementById('friendsRosterContainer'); if (!el) return;
    const panel = el.closest('.squad-panel');
    const list = toArr(appState.friendsProgress);
    addFriendTrophyCompletions(list);
    const cards = [...document.querySelectorAll('#section-container .game-item-card')].filter(c => !String(c.getAttribute('data-id')).startsWith('wpn_'));
    const total = cards.filter(c => c.getAttribute('data-type') !== 'ribbon').length;
    const data = appState.gameData || {};
    const hunting = !isMissionSchema(data) && Array.isArray(data.species);
    if (!list.length) {
        if (panel) panel.classList.remove('squad-collapsed');
        el.innerHTML = '<div style="font-size:0.8rem; color:#94a3b8;">No squad members linked.</div>';
        return;
    }
    const online = list.filter(friendIsOnline);
    const offline = list.filter(f => !friendIsOnline(f));
    const showOffline = !!window._squadShowOffline;
    const visible = showOffline ? online.concat(offline) : online;
    const toggleLabel = online.length
        ? (showOffline ? `Hide offline (${offline.length})` : `Show offline (${offline.length})`)
        : (showOffline ? `Hide offline squad (${offline.length})` : `Show offline squad (${offline.length})`);
    const toggle = offline.length ? `<button type="button" class="squad-offline-toggle" onclick="appState.toggleOfflineSquad()">${toggleLabel}</button>` : '';
    if (!online.length && !showOffline) {
        if (panel) panel.classList.add('squad-collapsed');
        el.innerHTML = `<div class="squad-compact">
            <div class="squad-compact-code">Your Friend Code: <strong>${escapeHtml(String(squadFriendCode()))}</strong></div>
            <div class="squad-compact-note">No squad members online right now.</div>
            ${toggle}
        </div>`;
        return;
    }
    if (panel) panel.classList.remove('squad-collapsed');
    const bar = `<div class="squad-online-bar">${online.length ? `<span>${online.length} online</span>` : '<span>Showing offline squad</span>'}${toggle}</div>`;
    el.innerHTML = bar + visible.map(f => squadCardHtml(f, cards, total, hunting)).join('');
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
    const rows = await Promise.all(Object.entries(cat).map(async ([gKey, g]) => {
        const save = await readFriendSave([...new Set([f.code, f.userKey].filter(Boolean))], f.plats || [this.platform], canonicalFor(gKey, g));
        const d = save && save.data;
        const title = (g && (g.game || g.title)) || gKey;
        if (!d) return `<div class="sa-row"><span>${escapeHtml(title)}</span><span style="color:#64748b;">No save</span></div>`;
        let col = 0; Object.entries(d.collectibles || {}).forEach(([gk, gr]) => { if (gk === 'gunsmith_scopes') return; Object.values((gr && gr.items) || {}).forEach(it => { if (it && it.collected) col++; }); });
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
        if (!f.done || f._trophyAutoSize === f.done.size) return;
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
            html = list.filter(f => f.medalProg && f.medalProg[id]).sort((a, b) => b.medalProg[id] - a.medalProg[id])
                .map(f => friendBadge(f, `${fmtNum(f.medalProg[id])} m`, goal && f.medalProg[id] < goal)).join('');
        } else html = list.filter(f => f.done.has(id) || (bonusFor && f.done.has('bonus:' + bonusFor))).map(f => friendBadge(f, isRibbon ? `×${f.ribbons[id] || 0}` : trophyWhen(f.psnTimes?.[id]))).join('')
            // Skill cards: friends who have this skill's bonus medal (★).
            + list.filter(f => f.done.has('bonus:' + id)).map(f => friendBadge(f, '★ medal', true)).join('')
            // Skills a friend has partly ranked up (e.g. Battery rank 2 of 4).
            + list.filter(f => !f.done.has(id) && f.rankProg && f.rankProg[id]).map(f => friendBadge(f, `Rank ${f.rankProg[id]}`, true)).join('')
            // Trophies a friend is part-way through on PlayStation (e.g. 12/50).
            + list.filter(f => !f.done.has(id) && f.trophyProg && f.trophyProg[id]).map(f => friendBadge(f, f.trophyProg[id], true)).join('');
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
        if (wantKey !== appState.saveKey() || appState.platform !== 'ps') return;
        appState.psnStatus = liveTrophies ? 'ok' : 'none';

        if (liveTrophies && (Array.isArray(liveTrophies) || typeof liveTrophies === 'object')) {
            let stateModified = false;
            appState.psnTimes = {};
            Object.values(liveTrophies).forEach(t => { if (t.earned && t.timestamp) appState.psnTimes[`trophy_${appState.gameId}_${t.trophyId}`] = t.timestamp; });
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
            if (!stateModified) appState.applyStateToUI();   // still show the earned times
            if (stateModified) {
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
        .content-tier-legend { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center;
            margin: 0 0 14px; padding: 8px 12px; border-radius: 10px; background: rgba(15,23,42,0.55);
            border: 1px solid rgba(255,255,255,0.08); }
        .content-tier-legend-label { font-size: 0.68rem; font-weight: 800; letter-spacing: 0.04em;
            text-transform: uppercase; color: #94a3b8; }
        .content-tier-legend-item { display: inline-flex; align-items: center; gap: 6px;
            font-size: 0.72rem; font-weight: 800; color: #e2e8f0; }
        .content-tier-legend-item i { width: 10px; height: 10px; border-radius: 50%; display: inline-block;
            box-shadow: 0 0 0 1px rgba(255,255,255,0.25); }
        .content-tier-pill { display: inline-block; margin-left: 6px; padding: 1px 7px; border-radius: 999px;
            font-size: 0.62rem; font-weight: 900; letter-spacing: 0.04em; text-transform: uppercase;
            vertical-align: middle; line-height: 1.5; }
        .content-tier-pill.tier-main { background: rgba(56,189,248,0.16); color: #7dd3fc; }
        .content-tier-pill.tier-free_update { background: rgba(45,212,191,0.18); color: #5eead4; }
        .content-tier-pill.tier-paid_dlc { background: rgba(192,132,252,0.18); color: #d8b4fe; }
        .content-tier-pill.tier-store { background: rgba(245,158,11,0.18); color: #fbbf24; }
        .category-header h2 .content-tier-pill { margin-left: 8px; }
        .game-item-card.tier-main { border-left: 4px solid #38bdf8; }
        .game-item-card.tier-free_update { border-left: 4px solid #2dd4bf; border-color: rgba(45,212,191,0.38);
            background: linear-gradient(90deg, rgba(45,212,191,0.10), rgba(30,41,59,0.75) 42%); }
        .game-item-card.tier-paid_dlc { border-left: 4px solid #c084fc; border-color: rgba(192,132,252,0.40);
            background: linear-gradient(90deg, rgba(192,132,252,0.12), rgba(30,41,59,0.75) 42%); }
        .game-item-card.tier-store { border-left: 4px solid #f59e0b; border-color: rgba(245,158,11,0.42);
            background: linear-gradient(90deg, rgba(245,158,11,0.12), rgba(30,41,59,0.75) 42%); }
        .game-item-card.tier-free_update:hover { border-color: rgba(45,212,191,0.7); }
        .game-item-card.tier-paid_dlc:hover { border-color: rgba(192,132,252,0.7); }
        .game-item-card.tier-store:hover { border-color: rgba(245,158,11,0.75); }
        .game-item-card.completed.tier-main { background: rgba(16,185,129,0.08); border-color: rgba(16,185,129,0.4); border-left-color: #38bdf8; }
        .game-item-card.completed.tier-free_update { background: linear-gradient(90deg, rgba(45,212,191,0.16), rgba(16,185,129,0.10) 55%);
            border-color: rgba(45,212,191,0.55); border-left-color: #2dd4bf; }
        .game-item-card.completed.tier-paid_dlc { background: linear-gradient(90deg, rgba(192,132,252,0.16), rgba(16,185,129,0.10) 55%);
            border-color: rgba(192,132,252,0.55); border-left-color: #c084fc; }
        .game-item-card.completed.tier-store { background: linear-gradient(90deg, rgba(245,158,11,0.16), rgba(16,185,129,0.10) 55%);
            border-color: rgba(245,158,11,0.55); border-left-color: #f59e0b; }
        .category-section.tier-free_update { border-color: rgba(45,212,191,0.38); }
        .category-section.tier-paid_dlc { border-color: rgba(192,132,252,0.40); }
        .category-section.tier-store { border-color: rgba(245,158,11,0.42); }
        .category-section.tier-free_update > .category-header { box-shadow: inset 4px 0 0 #2dd4bf; background: rgba(45,212,191,0.08); }
        .category-section.tier-paid_dlc > .category-header { box-shadow: inset 4px 0 0 #c084fc; background: rgba(192,132,252,0.08); }
        .category-section.tier-store > .category-header { box-shadow: inset 4px 0 0 #f59e0b; background: rgba(245,158,11,0.08); }
        .metric-card-collectibles { grid-column: 1 / -1; }
        .metric-chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 2px; }
        .metric-chip { display: inline-flex; align-items: baseline; gap: 5px; max-width: 100%; min-height: 32px; padding: 2px 7px; border-radius: 999px; background: rgba(148,163,184,0.12); border: 1px solid rgba(148,163,184,0.2); color: #cbd5e1; font-size: 0.68rem; font-weight: 700; line-height: 1.35; white-space: nowrap; cursor: pointer; }
        .metric-chip b { font-weight: 800; color: #e2e8f0; font-variant-numeric: tabular-nums; }
        .metric-chip.is-partial b { color: #fbbf24; }
        .metric-chip.is-done { background: rgba(34,197,94,0.14); border-color: rgba(34,197,94,0.38); color: #86efac; }
        .metric-chip.is-done b { color: #bbf7d0; }
        .search-hidden { display: none !important; }
        .filter-hidden { display: none !important; }
        .category-section.section-collapsed > .section-content { display: none; }
        .category-section .category-section { margin-top: 10px; margin-left: 4px; }
        .category-section .category-section > .category-header { opacity: 0.95; }
        .category-section .category-section .category-header h2 { font-size: 0.95rem; }
        .category-header { display: flex; justify-content: flex-start; align-items: center; gap: 8px; flex-wrap: nowrap; }
        .category-header h2 { flex: 1 1 auto; min-width: 0; margin-right: auto; }
        .sec-progress { flex: 0 0 auto; font-size: 0.82rem; font-weight: 800; font-variant-numeric: tabular-nums;
            letter-spacing: 0.02em; line-height: 1.35; white-space: nowrap; color: #f8fafc;
            background: #0f172a; border: 1px solid #64748b; border-radius: 999px; padding: 2px 8px; }
        .sec-progress:empty, .sec-progress[hidden] { display: none !important; }
        .sec-progress.is-complete { color: #bbf7d0; background: rgba(22,163,74,0.28); border-color: rgba(74,222,128,0.7); }
        .sec-caret { flex: 0 0 auto; color: #e2e8f0; font-size: 0.95rem; line-height: 1; }
        .uni-search-wrap { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 14px;
            position: sticky; top: var(--ww-bar-h, 60px); z-index: 500; background: #131d31;
            padding: 10px; border-radius: 12px; box-shadow: 0 6px 14px -8px rgba(0,0,0,0.6); }
        .uni-search-input { flex: 1 1 260px; background: #1e293b; color: #fff; border: 1px solid rgba(255,255,255,0.15);
            border-radius: 10px; padding: 10px 14px; font-size: 0.95rem; outline: none; }
        .uni-search-input:focus { border-color: var(--user-theme-accent, #ff5500); }
        .uni-search-btn { background: #1e293b; color: #cbd5e1; border: 1px solid rgba(255,255,255,0.15);
            border-radius: 10px; padding: 10px 14px; font-size: 0.8rem; font-weight: 800; cursor: pointer; }
        .uni-search-btn:hover { border-color: var(--user-theme-accent, #ff5500); color: #fff; }
        .uni-search-count { flex-basis: 100%; font-size: 0.75rem; color: #94a3b8; min-height: 1em; }
        .coord-near { display: inline-block; margin-left: 6px; padding: 1px 7px; border-radius: 999px;
            background: rgba(56,189,248,0.16); color: #7dd3fc; font-size: 0.68rem; font-weight: 800; letter-spacing: 0.02em; white-space: nowrap; }
        .coord-near[hidden] { display: none !important; }
        .coord-cat { display: inline-flex; align-items: center; gap: 5px; margin: 0 0 4px; padding: 1px 8px 1px 4px;
            border-radius: 999px; background: rgba(251,191,36,0.12); border: 1px solid rgba(251,191,36,0.28);
            color: #fde68a; font-size: 0.68rem; font-weight: 800; letter-spacing: 0.02em; }
        .coord-cat[hidden] { display: none !important; }
        .coord-cat img { width: 16px; height: 16px; object-fit: contain; display: block; }
        #coordNearbySection { border-color: rgba(56,189,248,0.35); }
        #coordNearbySection > .category-header { box-shadow: inset 4px 0 0 #38bdf8; }
        #coordNearbyGrid { grid-template-columns: 1fr; }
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
        .wm-legend img.wm-layer-ico, .wm-chip img.wm-layer-ico { width: 16px; height: 16px; object-fit: contain; display: inline-block; filter: drop-shadow(0 1px 1px rgba(0,0,0,.85)); }
        .wm-legend small { color: #94a3b8; font-weight: 700; margin-left: auto; padding-left: 8px; }
        .wm-wrap { position: relative; isolation: isolate; margin-top: 4px; width: 100%; aspect-ratio: 1 / 1; max-height: 80vh; overflow: hidden; border-radius: 12px; background: #0b1220; touch-action: none; cursor: grab;
            scroll-margin-top: calc(var(--ww-bar-h, 60px) + 96px); }
        #worldMapSection { scroll-margin-top: calc(var(--ww-bar-h, 60px) + 96px); }
        .wm-wrap.dragging { cursor: grabbing; }
        .wm-inner { position: absolute; left: 0; top: 0; width: 100%; height: 100%; transform-origin: 0 0; }
        .wm-inner > img { width: 100%; height: 100%; display: block; user-select: none; -webkit-user-drag: none; pointer-events: none; position: relative; z-index: 0; }
        .wm-tiles { position: absolute; inset: 0; pointer-events: none; z-index: 1; overflow: hidden; }
        .wm-tiles img { position: absolute; display: block; user-select: none; -webkit-user-drag: none; pointer-events: none; }
        .wm-pin { position: absolute; z-index: 2; width: 22px; height: 22px; margin: -11px 0 0 -11px; border: 0; border-radius: 0; background: transparent; box-shadow: none; transform: scale(calc(1 / var(--wm-s, 1))); cursor: pointer; padding: 0; display: block; filter: drop-shadow(0 1px 1px rgba(0,0,0,.92)) drop-shadow(0 0 2px rgba(15,23,42,.9)); }
        .wm-pin img { width: 100%; height: 100%; display: block; object-fit: contain; pointer-events: none; user-select: none; -webkit-user-drag: none; }
        .wm-pin-fallback { display: block; width: 12px; height: 12px; margin: 5px auto 0; border-radius: 50%; border: 2px solid #0f172a; box-shadow: 0 0 0 1px rgba(255,255,255,.35); }
        .wm-pin.got { opacity: .34; filter: grayscale(.55) drop-shadow(0 1px 1px rgba(0,0,0,.92)) drop-shadow(0 0 2px rgba(15,23,42,.9)); }
        .wm-pin.got::after { content: '✓'; position: absolute; right: -4px; bottom: -3px; width: 11px; height: 11px; border-radius: 50%; background: #16a34a; color: #ecfdf5; font: 900 8px/11px Inter, system-ui, sans-serif; text-align: center; box-shadow: 0 0 0 1px #052e16; }
        .wm-wrap.hide-got .wm-pin.got { display: none; }
        .wm-pin.off, .wm-pin.miss { display: none; }
        .wm-pin.sel { outline: 2px solid #fff; outline-offset: 1px; z-index: 2; }
        .wm-pin.hit, .wm-pin.focus { opacity: 1; z-index: 2; filter: drop-shadow(0 1px 1px rgba(0,0,0,.92)) drop-shadow(0 0 2px rgba(15,23,42,.9)); }
        .wm-wrap.hide-got .wm-pin.got.hit, .wm-wrap.hide-got .wm-pin.got.focus, .wm-pin.off.focus { display: block; }
        .wm-pin.focus { animation: wmPulse 1.2s ease-out 3; }
        @keyframes wmPulse { 0% { filter: drop-shadow(0 0 0 3px #fff) drop-shadow(0 0 0 0 rgba(250,204,21,.9)); } 100% { filter: drop-shadow(0 1px 1px rgba(0,0,0,.92)) drop-shadow(0 0 14px rgba(250,204,21,0)); } }
        .item-code { display: inline-block; margin-left: 4px; padding: 1px 7px; border-radius: 6px; background: #0f172a; border: 1px solid #334155; color: #fbbf24; font: 800 .72rem/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: .04em; vertical-align: middle; user-select: all; }
        .wm-view-btn { margin-top: 8px; min-height: 44px; padding: 8px 12px; border-radius: 999px; border: 1px solid #334155; background: #0f172a; color: #93c5fd; font-size: .78rem; font-weight: 800; cursor: pointer; }
        .wm-view-btn:hover { background: #1e293b; color: #fff; }
        .gun-upgrade-btn { margin-top: 8px; margin-left: 6px; min-height: 44px; padding: 8px 12px; border-radius: 999px; border: 1px solid #334155; background: #0f172a; color: #fdba74; font-size: .78rem; font-weight: 800; cursor: pointer; }
        .gun-upgrade-btn:hover { background: #1e293b; color: #fff; }
        .guide-tool-note { color: #94a3b8; font-size: 0.8rem; margin: 0 0 10px; }
        .guide-tool-count { font-weight: 800; color: #e2e8f0; font-size: 0.85rem; margin: 8px 0; }
        .gun-finder-controls { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
        .gun-finder-controls input, .gun-finder-controls select { flex: 1 1 220px; min-height: 44px; background: #1e293b; color: #fff; border: 1px solid rgba(255,255,255,0.15); border-radius: 10px; padding: 10px 12px; font-size: 0.9rem; }
        .gun-slot { margin: 10px 0 4px; font-weight: 800; color: #e2e8f0; font-size: 0.82rem; }
        .gun-upgrade-row, .loadout-gun-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; width: 100%; text-align: left; background: #0f172a; border: 1px solid #334155; border-radius: 10px; padding: 8px 10px; margin: 0 0 6px; color: #e2e8f0; cursor: pointer; min-height: 44px; }
        .gun-upgrade-row:hover, .loadout-gun-row:hover { border-color: var(--user-theme-accent, #ff5500); }
        .gun-upgrade-row.is-got, .loadout-gun-row.is-got { border-color: rgba(34,197,94,0.45); }
        .gun-upgrade-check { width: 1.2em; color: #86efac; font-weight: 900; }
        .gun-upgrade-meta { color: #94a3b8; font-size: 0.72rem; }
        .loadout-build { border: 1px solid #334155; border-radius: 12px; padding: 10px 12px; margin-bottom: 10px; }
        .loadout-build h3 { margin: 0 0 4px; color: #fff; font-size: 0.95rem; }
        .loadout-role { font-size: 0.72rem; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; color: #94a3b8; margin: 8px 0 4px; }
        .loadout-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-left: auto; }
        .loadout-actions button { min-height: 36px; padding: 6px 10px; border-radius: 999px; border: 1px solid #334155; background: #1e293b; color: #cbd5e1; font-size: 0.72rem; font-weight: 800; cursor: pointer; }
        .pc-settings-list { margin: 0 0 10px; padding-left: 18px; color: #cbd5e1; font-size: 0.85rem; line-height: 1.5; }
        .card-jump-flash { outline: 2px solid #fbbf24; box-shadow: 0 0 0 4px rgba(251,191,36,0.25); }
        .my-loadout-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; margin: 8px 0 12px; }
        .my-loadout-slot { background: #0f172a; border: 1px solid #334155; border-radius: 12px; padding: 10px; }
        .my-loadout-slot label { display: block; font-size: 0.72rem; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; color: #94a3b8; margin-bottom: 6px; }
        .my-loadout-slot input, .my-loadout-slot select { width: 100%; min-height: 44px; margin-bottom: 6px; background: #1e293b; color: #fff; border: 1px solid rgba(255,255,255,0.15); border-radius: 10px; padding: 8px 10px; }
        .my-loadout-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; }
        .my-loadout-tabs button { min-height: 40px; padding: 6px 12px; border-radius: 999px; border: 1px solid #334155; background: #1e293b; color: #cbd5e1; font-size: 0.75rem; font-weight: 800; cursor: pointer; }
        .my-loadout-tabs button.is-on { background: #2563eb; color: #fff; border-color: #2563eb; }
        .fixed-attach-note { color: #fbbf24; font-size: 0.78rem; margin: 6px 0; }
        .gs-fav-card { border: 1px solid rgba(251,191,36,0.45); background: linear-gradient(180deg, #1c1910, #0f172a); border-radius: 14px; padding: 12px; margin: 0 0 12px; }
        .gs-fav-card h3 { margin: 0 0 8px; color: #fde68a; font-size: 1rem; }
        .gs-fav-weapon { border: 1px solid #334155; border-radius: 12px; padding: 10px; margin: 0 0 8px; background: #0b1220; }
        .gs-fav-weapon:last-child { margin-bottom: 0; }
        .gs-toolbar { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; }
        .gs-toolbar input, .gs-toolbar select { flex: 1 1 180px; min-height: 44px; background: #1e293b; color: #fff; border: 1px solid rgba(255,255,255,0.15); border-radius: 10px; padding: 10px 12px; font-size: 0.9rem; }
        .gs-layout { display: grid; grid-template-columns: minmax(220px, 280px) 1fr; gap: 12px; }
        .gs-weapon-list { max-height: 520px; overflow: auto; border: 1px solid #334155; border-radius: 12px; background: #0b1220; }
        .gs-weapon-btn { display: flex; align-items: center; gap: 8px; width: 100%; text-align: left; min-height: 44px; padding: 8px 10px; border: 0; border-bottom: 1px solid #1e293b; background: transparent; color: #e2e8f0; cursor: pointer; }
        .gs-weapon-btn.is-on { background: #1e293b; box-shadow: inset 3px 0 0 #f59e0b; }
        .gs-weapon-btn.is-owned .gs-owned { color: #86efac; }
        .gs-owned { font-size: 0.68rem; font-weight: 800; color: #94a3b8; margin-left: auto; }
        .gs-detail { border: 1px solid #334155; border-radius: 12px; padding: 12px; background: #0f172a; }
        .gs-detail-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 8px; }
        .gs-detail-head h3 { margin: 0; color: #fff; font-size: 1.05rem; }
        .gs-star { min-height: 44px; min-width: 44px; border-radius: 999px; border: 1px solid #334155; background: #1e293b; color: #fde68a; font-size: 1.1rem; cursor: pointer; }
        .gs-star.is-on { background: #854d0e; border-color: #f59e0b; }
        .gs-stat { display: grid; grid-template-columns: 118px 1fr 52px; gap: 8px; align-items: center; margin: 0 0 6px; font-size: 0.75rem; color: #cbd5e1; }
        .gs-stat-bar { height: 10px; border-radius: 999px; background: #1e293b; overflow: hidden; }
        .gs-stat-bar > span { display: block; height: 100%; background: linear-gradient(90deg, #f59e0b, #22c55e); }
        .gs-delta-pos { color: #86efac; font-weight: 800; }
        .gs-delta-neg { color: #fca5a5; font-weight: 800; }
        .gs-slot { margin: 10px 0 6px; }
        .gs-part { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-start; width: 100%; text-align: left; min-height: 44px; padding: 8px 10px; margin: 0 0 6px; border-radius: 10px; border: 1px solid #334155; background: #0b1220; color: #e2e8f0; cursor: pointer; }
        .gs-part.is-on { border-color: #f59e0b; box-shadow: 0 0 0 1px rgba(245,158,11,0.35); }
        .gs-part.is-got { border-color: rgba(34,197,94,0.45); }
        .gs-part-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-left: auto; }
        .gs-part-actions button { min-height: 36px; padding: 6px 10px; border-radius: 999px; border: 1px solid #334155; background: #1e293b; color: #cbd5e1; font-size: 0.72rem; font-weight: 800; cursor: pointer; }
        .gs-need { color: #fdba74; font-size: 0.72rem; }
        .gs-found { color: #86efac; font-size: 0.72rem; font-weight: 800; }
        @media (max-width: 800px) { .gs-layout { grid-template-columns: 1fr; } .gs-weapon-list { max-height: 240px; } .gs-stat { grid-template-columns: 96px 1fr 48px; } }
        .wm-pop img.loc-photo { width: 100%; max-height: 160px; object-fit: cover; border-radius: 8px; margin: 6px 0; display: block; }
        @media (max-width: 700px) {
            .wm-pop { max-height: 46%; overflow: auto; }
            .wm-pop img.loc-photo { max-height: 88px; }
        }
        .collectible-filter-bar { position: sticky; top: calc(var(--ww-bar-h, 64px) + 62px); z-index: 490; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; background: var(--bg-surface, #131d31); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 10px; margin-bottom: 14px; }
        .collectible-filter-bar select, .collectible-filter-bar .hide-done-btn { min-height: 44px; background: #1e293b; color: #fff; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; padding: 8px 12px; font-weight: 700; }
        .hide-done-btn.is-on { border-color: #22c55e; color: #86efac; }
        .wm-bar { position: relative; z-index: 6; min-height: 32px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 10px; overflow: visible; }
        .wm-chip { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 999px; border: 1px solid #334155; background: #0f172a; color: #e2e8f0; font-size: .75rem; font-weight: 800; cursor: pointer; }
        .wm-chip.off { opacity: .4; }
        .wm-chip i { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
        .wm-zoom { position: absolute; right: 10px; top: 10px; display: flex; flex-direction: column; gap: 6px; z-index: 3; }
        .wm-zoom button { width: 34px; height: 34px; border-radius: 8px; border: 1px solid #334155; background: rgba(15,23,42,.9); color: #fff; font-weight: 900; font-size: 1rem; cursor: pointer; }
        .wm-pop { position: absolute; left: 10px; bottom: 10px; right: 10px; max-width: 420px; background: rgba(15,23,42,.96); border: 1px solid #334155; border-radius: 10px; padding: 10px 12px; color: #e2e8f0; font-size: .8rem; z-index: 4; }
        .wm-pop b { color: #fff; font-size: .9rem; }
        .wm-pop .wm-pop-x { position: absolute; right: 8px; top: 6px; background: none; border: 0; color: #94a3b8; font-size: 1rem; cursor: pointer; }
        .wm-count { margin-left: auto; flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; max-width: 100%; box-sizing: border-box; padding: 6px 14px; border-radius: 999px; border: 1px solid #475569; background: #020617; color: #f8fafc; font-size: .78rem; font-weight: 800; letter-spacing: 0.01em; line-height: 1.35; white-space: nowrap; text-shadow: 0 1px 1px rgba(0,0,0,.85); box-shadow: 0 0 0 1px rgba(15,23,42,.9), inset 0 1px 0 rgba(255,255,255,.06); }
        @media (max-width: 900px) { .wm-count { margin-left: 0; } }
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
        .res-box-weapon { grid-column: span 2; min-width: min(100%, 240px); }
        .res-name { font-size: 0.78rem; font-weight: 700; color: #fff; }
        .res-input { width: 100%; flex: 0 0 auto; height: auto; min-height: 0; padding: 8px 10px; font-size: 1.05rem; font-weight: 700; text-align: center; }   /* flex: 0 stops the search box's 260px flex size turning into a 260px-tall box inside these columns */
        .res-box-weapon .res-input { text-align: left; font-size: 0.95rem; min-height: 44px; }
        .res-hint { font-size: 0.68rem; color: #94a3b8; line-height: 1.3; }
        .wl-hud-bar { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px;
            padding: 10px; border-radius: 12px; background: linear-gradient(180deg, #0b1220, #111827);
            border: 1px solid rgba(255,255,255,0.14); }
        .wl-hud-slot { display: flex; flex-direction: column; align-items: center; gap: 4px; min-width: 0;
            padding: 6px 4px; border-radius: 10px; }
        .wl-hud-ico { width: 36px; height: 36px; object-fit: contain; display: block;
            filter: drop-shadow(0 1px 2px rgba(0,0,0,0.75)); }
        .wl-hud-label { font-size: 0.68rem; font-weight: 800; color: #e2e8f0; text-align: center; line-height: 1.2; }
        .wl-hud-slot .res-input { width: 100%; max-width: 7.5rem; padding: 6px 6px; font-size: 1rem; }
        .wl-hud-level { max-width: 180px; margin-bottom: 10px; }
        @media (max-width: 900px) {
            .wl-hud-bar { gap: 6px; padding: 8px; }
            .wl-hud-ico { width: 32px; height: 32px; }
            .wl-hud-slot .res-input { font-size: 0.95rem; padding: 6px 4px; }
        }
        @media (max-width: 560px) {
            .wl-hud-bar { grid-template-columns: repeat(3, minmax(0, 1fr)); }
            .wl-hud-ico { width: 28px; height: 28px; }
            .wl-hud-label { font-size: 0.64rem; }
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
        .fm-chip { display: inline-flex; align-items: center; gap: 3px; background: rgba(16,185,129,0.15); border: 1px solid rgba(16,185,129,0.5); border-radius: 999px; padding: 1px 6px 1px 1px; font-size: 0.65rem; color: #a7f3d0; }
        .fm-chip img, .fm-chip b { width: 18px; height: 18px; border-radius: 50%; object-fit: cover; display: inline-flex; align-items: center; justify-content: center; background: #065f46; color: #fff; font-size: 0.55rem; }
        .fm-chip i { font-style: normal; font-weight: 700; }
        .squad-all { margin-top: 6px; }
        .sa-row { display: flex; justify-content: space-between; gap: 8px; font-size: 0.72rem; color: #cbd5e1; padding: 3px 0; border-bottom: 1px solid rgba(255,255,255,0.05); }
        .sa-row a { color: #fff; font-weight: 700; text-decoration: none; }
        .sa-row small { color: #64748b; }
        .squad-card { background: var(--bg-card, #1e293b); border: 1px solid rgba(255,255,255,0.1); border-radius: 10px; padding: 12px; display: flex; align-items: center; gap: 12px; }
        .squad-card.is-online { border-color: rgba(34,197,94,0.45); box-shadow: inset 3px 0 0 #22c55e; }
        .squad-card.is-offline { opacity: 0.82; }
        .squad-av { width: 40px; height: 40px; border-radius: 50%; object-fit: cover; flex-shrink: 0; }
        .squad-ini { background: #334155; display: flex; align-items: center; justify-content: center; color: #fff; font-weight: 800; }
        .squad-stats { font-size: 0.75rem; color: #cbd5e1; display: flex; flex-wrap: wrap; gap: 10px; }
        .squad-online-pill { display: inline-flex; align-items: center; gap: 4px; margin: 4px 0 2px; padding: 2px 8px; border-radius: 999px; background: rgba(34,197,94,0.16); border: 1px solid rgba(34,197,94,0.45); color: #86efac; font-size: 0.68rem; font-weight: 800; letter-spacing: 0.01em; max-width: 100%; }
        .squad-online-bar, .squad-compact { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
        .squad-online-bar { font-size: 0.72rem; font-weight: 800; color: #86efac; }
        .squad-compact { background: rgba(15,23,42,0.45); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 10px 12px; }
        .squad-compact-code { font-size: 0.78rem; color: #94a3b8; }
        .squad-compact-code strong { color: #fff; letter-spacing: 1px; }
        .squad-compact-note { font-size: 0.75rem; color: #94a3b8; flex: 1 1 160px; }
        .squad-offline-toggle { background: #1e293b; border: 1px solid #334155; color: #cbd5e1; border-radius: 999px; font-size: 0.72rem; font-weight: 700; padding: 6px 10px; cursor: pointer; min-height: 32px; }
        .squad-offline-toggle:hover { border-color: #22c55e; color: #86efac; }
        .squad-panel.squad-collapsed .squad-roster-grid { margin-top: 10px; }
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

function contentTierApi() {
    return window.WWContentTier || null;
}
function contentTierPillHtml(tier) {
    const api = contentTierApi();
    if (!api || !tier || tier === 'main' || !api.TIERS[tier]) return '';
    return `<span class="content-tier-pill tier-${tier}">${escapeHtml(api.TIERS[tier].pill)}</span>`;
}
function contentTierLegendHtml(data) {
    const api = contentTierApi();
    if (!api) return '';
    const tiers = api.tiersPresent(data || appState.gameData);
    if (!tiers || tiers.length < 2) return '';
    return `<div class="content-tier-legend" role="note" aria-label="Card color key">${
        `<span class="content-tier-legend-label">Colors</span>` +
        tiers.map((tier) => {
            const meta = api.TIERS[tier];
            return `<span class="content-tier-legend-item"><i style="background:${meta.color}"></i>${escapeHtml(meta.label)}</span>`;
        }).join('')
    }</div>`;
}
function collectibleCardTier(groupKey, id, hydrated) {
    const api = contentTierApi();
    if (!api) return 'main';
    const data = appState.gameData || {};
    const group = (data.collectibles && data.collectibles[groupKey]) || {};
    const raw = api.rawCollectible(data, groupKey, id) || hydrated || {};
    let mission = null;
    if (data.missions && groupKey && String(groupKey).includes('__')) {
        const mKey = String(groupKey).split('__')[0];
        mission = data.missions[mKey] || null;
        if (mission) mission = Object.assign({ key: mKey, id: mKey }, mission);
    }
    return api.itemTier(raw, groupKey, group, mission);
}
function collectibleSectionTier(groupKey, group) {
    const api = contentTierApi();
    return api ? api.collectibleSectionTier(groupKey, group) : '';
}

function sectionHeaderToolsHtml() {
    return '<span class="sec-progress" aria-live="polite"></span><span class="sec-caret" aria-hidden="true">▾</span>';
}

function buildFolder(titleHtml, innerHtml, tier) {
    const t = tier && tier !== 'main' ? tier : '';
    return `
    <section class="category-section section-collapsed${t ? ` tier-${t}` : ''}">
        <div class="category-header" onclick="this.parentElement.classList.toggle('section-collapsed')">
            <h2>${titleHtml}${contentTierPillHtml(t)}</h2>
            ${sectionHeaderToolsHtml()}
        </div>
        <div class="section-content">${innerHtml}</div>
    </section>`;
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
const WM_TILE_MAX_Z = 4;
const WM_TILE_PX = 480;
const WM_MAP_ASSET_V = '20261227g';
const WM_PIN_ICONS = {
    bonus_medal_locations: 'bonus-medal.png',
    accessory_cases: 'accessory-case.png',
    weapons_by_province: 'weapon-case.png',
    skill_points: 'skill-point.png',
    kingslayer_files: 'kingslayer-file.png',
    intel: 'intel.png',
    major_intel: 'major-intel.png'
};
// Site root from Universal.js so /Images/... works on Firebase (/games/all)
// and GitHub Pages (/Website/games/all).
function wmSiteRoot() {
    const tagged = document.querySelector('script[src*="Universal.js"]');
    const src = (tagged && tagged.src) || '';
    try { if (src) return new URL('../', src).href; } catch (e) {}
    try { return new URL('../', window.location.href).href; } catch (e) { return '../'; }
}
function wmAssetUrl(path) {
    const raw = String(path || '').trim();
    if (!raw) return '';
    if (/^https?:\/\//i.test(raw) || raw.startsWith('data:')) return raw;
    const rel = raw.replace(/^\/+/, '');
    try { return new URL(rel, wmSiteRoot()).href; } catch (e) { return '../' + rel; }
}
function wmMapAssetUrl(path) {
    const url = wmAssetUrl(path);
    if (!url) return '';
    return url + (url.includes('?') ? '&' : '?') + 'v=' + WM_MAP_ASSET_V;
}
function wmTileUrl(z, x, y) {
    return wmMapAssetUrl('Images/wildlands/map-tiles/' + z + '/' + x + '/' + y + '.webp');
}
// Pick tile zoom from the rendered map size in device pixels so a tablet only
// downloads the ~50–70 KB WebP tiles that are actually on screen.
function wmTileZoomLevel(renderedMapWidthPx) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.max(1, Number(renderedMapWidthPx) || 1) * dpr;
    return Math.min(WM_TILE_MAX_Z, Math.max(0, Math.ceil(Math.log2(px / WM_TILE_PX))));
}
function wmUpdateTiles() {
    const inner = document.getElementById('wmInner'), wrap = document.getElementById('wmWrap');
    if (!inner || !wrap) return;
    let layer = document.getElementById('wmTiles') || inner.querySelector('.wm-tiles');
    if (!layer) {
        layer = document.createElement('div');
        layer.className = 'wm-tiles';
        layer.id = 'wmTiles';
        layer.setAttribute('aria-hidden', 'true');
        const base = inner.querySelector(':scope > img');
        if (base && base.nextSibling) inner.insertBefore(layer, base.nextSibling);
        else inner.appendChild(layer);
    }
    const W = wrap.clientWidth, H = wrap.clientHeight, s = wmState.s;
    if (!(W > 0 && H > 0 && s > 0)) return;
    const z = wmTileZoomLevel(W * s);
    const n = 1 << z;
    const x0 = -wmState.x / (W * s), y0 = -wmState.y / (H * s);
    const x1 = (W - wmState.x) / (W * s), y1 = (H - wmState.y) / (H * s);
    const tx0 = Math.max(0, Math.floor(x0 * n) - 1);
    const ty0 = Math.max(0, Math.floor(y0 * n) - 1);
    const tx1 = Math.min(n - 1, Math.ceil(x1 * n - 1e-9) - 1 + 1);
    const ty1 = Math.min(n - 1, Math.ceil(y1 * n - 1e-9) - 1 + 1);
    const want = new Set();
    const iw = inner.clientWidth || W, ih = inner.clientHeight || H;
    for (let y = ty0; y <= ty1; y++) {
        for (let x = tx0; x <= tx1; x++) {
            const key = z + '/' + x + '/' + y;
            want.add(key);
            let tile = layer.querySelector('img[data-k="' + key + '"]');
            if (!tile) {
                tile = document.createElement('img');
                tile.dataset.k = key;
                tile.alt = '';
                tile.draggable = false;
                tile.decoding = 'async';
                tile.src = wmTileUrl(z, x, y);
                layer.appendChild(tile);
            }
            // Pixel edges that share rounded boundaries so neighbouring tiles
            // meet exactly after the map's CSS scale transform.
            const left = Math.round(x * iw / n), top = Math.round(y * ih / n);
            const right = Math.round((x + 1) * iw / n), bottom = Math.round((y + 1) * ih / n);
            tile.style.left = left + 'px';
            tile.style.top = top + 'px';
            tile.style.width = Math.max(1, right - left) + 'px';
            tile.style.height = Math.max(1, bottom - top) + 'px';
        }
    }
    layer.querySelectorAll('img[data-k]').forEach(img => { if (!want.has(img.dataset.k)) img.remove(); });
}
function wmPinIconFile(group) {
    const g = String(group || '').toLowerCase();
    if (WM_PIN_ICONS[g]) return WM_PIN_ICONS[g];
    if (/bonus.?medal/.test(g)) return 'bonus-medal.png';
    if (/accessor|gunsmith|attachment|parts/.test(g)) return 'accessory-case.png';
    if (/weapon/.test(g)) return 'weapon-case.png';
    if (/skill.?point/.test(g)) return 'skill-point.png';
    if (/kingslayer/.test(g)) return 'kingslayer-file.png';
    if (/major.?intel/.test(g)) return 'major-intel.png';
    if (/intel/.test(g)) return 'intel.png';
    return '';
}
function wmPinIconUrl(group) {
    const file = wmPinIconFile(group);
    return file ? wmAssetUrl('Images/wildlands/icons/' + file) : '';
}
function wmLayerMarkHtml(layer) {
    const icon = wmPinIconUrl(layer && layer.group);
    if (icon) return `<img class="wm-layer-ico" src="${escapeHtml(icon)}" alt="">`;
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
        (g.items || []).forEach(it => {
            if (it.map_x == null || it.map_y == null) return;
            const label = (it.region ? it.region + ' · ' : '') + (it.name || '');
            const icon = wmPinIconUrl(l.group);
            const face = icon
                ? `<img src="${escapeHtml(icon)}" alt="" draggable="false">`
                : `<span class="wm-pin-fallback" style="background:${escapeHtml(l.color || '#fff')}"></span>`;
            pins.push(`<button type="button" class="wm-pin${icon ? ' has-icon' : ' is-fallback'}" data-g="${escapeHtml(l.group)}" data-id="${escapeHtml(it.id)}" style="left:${it.map_x * 100}%;top:${it.map_y * 100}%" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">${face}</button>`);
        });
    });
    return `<div class="category-section" id="worldMapSection">
        <div class="category-header" onclick="this.parentElement.classList.toggle('section-collapsed')"><h2>🗺️ Interactive Map</h2>${sectionHeaderToolsHtml()}</div>
        <div class="section-content">
            <div class="wm-bar">
                ${layers.map(l => `<button type="button" class="wm-chip${wmState.layersOn[l.group] === false ? ' off' : ''}" data-layer="${escapeHtml(l.group)}">${wmLayerMarkHtml(l)}${escapeHtml(l.label)}</button>`).join('')}
                <button type="button" class="wm-chip" id="wmGotBtn">${wmState.hideGot ? '👁 Show collected' : '🙈 Hide collected'}</button>
                <span class="wm-count" id="wmCount"></span>
            </div>
            <div class="wm-wrap${wmState.hideGot ? ' hide-got' : ''}" id="wmWrap">
                <div class="wm-inner" id="wmInner"><img src="${escapeHtml(wmMapAssetUrl(wm.image_url))}" alt="Map"><div class="wm-tiles" id="wmTiles" aria-hidden="true"></div>${pins.join('')}</div>
                <div class="wm-legend" id="wmLegend">${layers.map(l => `<div data-layer="${escapeHtml(l.group)}"${wmState.layersOn[l.group] === false ? ' class="off"' : ''}>${wmLayerMarkHtml(l)}${escapeHtml(l.label)}<small data-count="${escapeHtml(l.group)}"></small></div>`).join('')}<div style="cursor:default;opacity:.7;"><i style="background:#64748b;opacity:.4"></i>Collected (dimmed)</div></div>
                <div class="wm-zoom"><button type="button" data-z="in">+</button><button type="button" data-z="out">−</button><button type="button" data-z="reset">⟲</button></div>
                <div class="wm-pop" id="wmPop" hidden></div>
            </div>
            <div style="font-size:.7rem;color:#64748b;margin-top:6px;">Drag to move, scroll or pinch to zoom. Bright pins are what you still need; tap one for details. Searching above zooms the map to what matches, and every item with a pin has a Show on map button.</div>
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
    const friends = toArr(appState.friendsProgress).filter(f => f.done && (f.done.has(id) || (it.bonus_for && f.done.has('bonus:' + it.bonus_for.id)))).map(f => friendBadge(f, '')).join('');
    const locShots = locPhotoUrls({ locImgs: it.location_images, locImg: it.location_image_url });
    const locHtml = locShots.map(src => `<img src="${escapeHtml(toSecureUrl(src))}" class="loc-photo" alt="Where to find ${escapeHtml(it.name || id)}" loading="lazy" onerror="this.remove()">`).join('');
    pop.innerHTML = `<button type="button" class="wm-pop-x" onclick="wmState.sel=null;wmShowPop()">✕</button>
        <div style="font-size:.68rem;color:#94a3b8;font-weight:800;text-transform:uppercase;">${escapeHtml(it.region || '')}</div>
        <b>${escapeHtml(it.name || id)}</b>
        <div style="margin:3px 0 6px;color:#cbd5e1;">${escapeHtml(it.location || '')}</div>
        ${locHtml}
        ${it.guide ? `<div style="color:#94a3b8;max-height:8em;overflow:auto;">${escapeHtml(it.guide)}</div>` : ''}
        ${friends ? `<div style="margin-top:6px;">${friends}</div>` : ''}
        <button type="button" class="uni-search-btn" style="margin-top:8px;min-height:44px;" onclick="appState.toggleItem('${escapeHtml(id)}','collectible','${escapeHtml(g)}'); wmShowPop();">${it.collected ? '✓ Collected — untick' : '☐ Mark collected'}</button>`;
    pop.hidden = false;
}
window.wmState = wmState; window.wmShowPop = wmShowPop;
// Centre the map on pins (inner coords at scale 1) at zoom s.
function wmCenterOn(px, py, s, vis) {
    const wrap = document.getElementById('wmWrap'); if (!wrap) return;
    const pt = vis ? wmVisiblePoint() : { cx: wrap.clientWidth / 2, cy: wrap.clientHeight / 2 };
    wmState.s = s; wmState.x = pt.cx - px * s; wmState.y = pt.cy - py * s; wmApply();
}
// Sticky header + search height. Use sizes, not current viewport bottoms: before the
// page scrolls, the search bar still sits far below the fold.
function wmStickyBottom() {
    const root = getComputedStyle(document.documentElement);
    const barH = parseFloat(root.getPropertyValue('--ww-bar-h')) || 60;
    const header = document.querySelector('.site-header') || document.getElementById('ww-topbar');
    const headerH = header ? Math.max(header.getBoundingClientRect().height, barH) : barH;
    const search = document.querySelector('.uni-search-wrap');
    const searchH = search ? search.offsetHeight : 0;
    return headerH + searchH;
}
function wmViewportFloor() {
    let floor = window.innerHeight;
    if (document.documentElement.classList.contains('ww-bn-mode')) {
        const nav = document.getElementById('ww-bottom-nav');
        if (nav) {
            const top = nav.getBoundingClientRect().top;
            if (top > 0 && top < floor) floor = top;
        } else {
            floor -= parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ww-bn-h')) || 66;
        }
    }
    return floor;
}
// Point inside the map wrap that is actually on screen under the sticky search.
// On phones the details popup is full-width, so keep the pin in the open map above it.
function wmVisiblePoint() {
    const wrap = document.getElementById('wmWrap');
    if (!wrap) return { cx: 0, cy: 0 };
    const r = wrap.getBoundingClientRect();
    let visTop = Math.max(r.top, wmStickyBottom());
    let visBot = Math.min(r.bottom, wmViewportFloor());
    let visLeft = r.left, visRight = r.right;
    const pop = document.getElementById('wmPop');
    if (pop && !pop.hidden) {
        const p = pop.getBoundingClientRect();
        if (p.width >= r.width * 0.72) visBot = Math.min(visBot, p.top - 8);
        else if (p.left < r.left + r.width * 0.55) visLeft = Math.max(visLeft, p.right + 8);
    }
    let cx = r.width / 2, cy = r.height / 2;
    if (visRight - visLeft > 40) cx = ((visLeft + visRight) / 2) - r.left;
    if (visBot - visTop > 40) cy = ((visTop + visBot) / 2) - r.top;
    cx = Math.min(r.width - 12, Math.max(12, cx));
    cy = Math.min(r.height - 12, Math.max(12, cy));
    return { cx, cy };
}
// Keep the world map (and a northern pin near the top edge) on screen under the sticky search.
function wmScrollMapIntoView() {
    const wrap = document.getElementById('wmWrap');
    const sec = document.getElementById('worldMapSection');
    const target = wrap || sec;
    if (!target) return;
    if (sec) sec.classList.remove('section-collapsed');
    const top = target.getBoundingClientRect().top + window.scrollY - wmStickyBottom() - 8;
    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
}
window.wmScrollMapIntoView = wmScrollMapIntoView;
function wmPlaceFocusedPin(g, id, opts) {
    const pin = document.querySelector(`.wm-pin[data-g="${CSS.escape(g)}"][data-id="${CSS.escape(id)}"]`);
    if (!pin) return;
    if (!opts || opts.pop !== false) { wmState.sel = { g, id }; wmShowPop(); }
    wmCenterOn(pin.offsetLeft, pin.offsetTop, Math.max(wmState.s, 6), true);
}
// "📍 View on map" on an item: open the map, zoom in on that pin, select it and make it pulse.
function wmFocus(g, id, opts) {
    const sec = document.getElementById('worldMapSection'), wrap = document.getElementById('wmWrap'); if (!sec || !wrap) return;
    sec.classList.remove('section-collapsed');
    const pin = document.querySelector(`.wm-pin[data-g="${CSS.escape(g)}"][data-id="${CSS.escape(id)}"]`); if (!pin) return;
    document.querySelectorAll('.wm-pin.focus').forEach(p => p.classList.remove('focus'));
    pin.classList.remove('miss'); void pin.offsetWidth; pin.classList.add('focus');
    const scroll = !opts || opts.scroll !== false;
    if (scroll) wmScrollMapIntoView();
    requestAnimationFrame(() => wmPlaceFocusedPin(g, id));
    if (scroll) {
        setTimeout(() => wmPlaceFocusedPin(g, id, { pop: false }), 480);
        setTimeout(() => wmPlaceFocusedPin(g, id, { pop: false }), 1000);
    }
}
window.wmFocus = wmFocus;
// Add a "View on map" button to every item card that has a pin.
function wmAddCardButtons() {
    const have = new Set([...document.querySelectorAll('#wmInner .wm-pin')].map(p => p.dataset.g + '|' + p.dataset.id));
    document.querySelectorAll('#section-container .game-item-card[data-group][data-id]').forEach(card => {
        const g = card.getAttribute('data-group'), id = card.getAttribute('data-id');
        const hasPin = have.has(g + '|' + id);
        const hasCoords = card.hasAttribute('data-lat') || card.hasAttribute('data-map');
        if ((!hasPin && !hasCoords) || card.querySelector('.wm-view-btn')) return;
        if (!hasPin) return;
        const b = document.createElement('button'); b.type = 'button'; b.className = 'wm-view-btn'; b.textContent = 'Show on map';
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
        const has = !!(it && it.collected);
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
    const mapAttr = (o.mapX != null && o.mapY != null && Number.isFinite(Number(o.mapX)) && Number.isFinite(Number(o.mapY)))
        ? ` data-map="1"` : '';
    const regionAttr = o.region ? ` data-region="${escapeHtml(o.region)}"` : '';
    const catAttr = o.cat ? ` data-cat="${escapeHtml(o.cat)}"` : (o.group ? ` data-cat="${escapeHtml(String(o.group).split('__').pop())}"` : '');
    const groupArg = o.group ? `, '${escapeHtml(o.group)}'` : '';
    const locPhotos = locPhotoUrls(o);
    const hasMore = !!(o.body || locPhotos.length || o.link);
    const tier = o.tier || 'main';
    const tierClass = ` tier-${tier}`;
    const tierAttr = ` data-tier="${escapeHtml(tier)}"`;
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
    return `
    <div class="trophy-card game-item-card${tierClass}${o.type === 'trophy' && hasMore ? ' more-open' : ''}" data-id="${escapeHtml(o.id)}" data-type="${o.type}"${groupAttr}${coordAttr}${mapAttr}${regionAttr}${catAttr}${tierAttr}${o.unit ? ` data-unit="${escapeHtml(o.unit)}" data-goal="${Number(o.progressGoal) || 0}"` : ''} data-search="${escapeHtml(search)}">
        <div style="display:flex; justify-content:space-between; align-items:flex-start;">
            <div class="${hasMore ? 'card-more-toggle' : ''}" style="display:flex; gap:10px; align-items:center; min-width:0; flex:1 1 auto; ${hasMore ? 'cursor:pointer;' : ''}"${hasMore ? ` onclick="this.closest('.game-item-card').classList.toggle('more-open')"` : ''}>
                ${img ? `<img src="${img}" alt="" loading="lazy" style="${o.wideImg ? 'width:96px; height:40px; object-fit:contain; background:#0f172a;' : 'width:40px; height:40px; object-fit:cover;'} border-radius:6px; flex:0 0 auto;" onerror="this.style.display='none'">` : ''}
                <div style="min-width:0;">
                    <span class="trophy-rank ${o.badgeClass || 'rank-bronze'}">${escapeHtml(o.badge || '')}</span>${contentTierPillHtml(tier)}${o.code ? ` <span class="item-code" title="Type this code in search to jump to it">${escapeHtml(o.code)}</span>` : ''}
                    <h3 style="color:#fff; font-size:0.95rem; margin-top:4px;">${escapeHtml(o.title || '')}${hasMore ? ' <span class="card-chevron">▾</span>' : ''}<span class="coord-near" hidden></span></h3>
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
        ${o.body ? `<p style="color:var(--text-muted); font-size:0.8rem; line-height:1.4;">${escapeHtml(o.body)}</p>` : ''}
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
        Object.values((grp && grp.items) || {}).forEach(it => { total++; if (it && it.collected) got++; });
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
    const api = contentTierApi();
    const tier = api ? api.trophyTier(Object.assign({}, raw, { name: t.name, description: t.description || raw.description })) : 'main';
    return buildItemCard({
        id: tKey, type: 'trophy', badge: tType, badgeClass, tier,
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

    const api = contentTierApi();
    const missionTier = api ? api.missionTier(mKey, Object.assign({ key: mKey, id: mKey }, m)) : 'main';
    let inner = `<div class="active-mission-bar"><button type="button" class="uni-search-btn active-mission-btn" data-mission="${escapeHtml(mKey)}" onclick="appState.setActiveMission('${escapeHtml(mKey)}')">📺 Show on stream overlay</button></div>` + gridOf([buildItemCard({
        id: mKey, type: 'mission', badge: m.region || 'Campaign', badgeClass: 'rank-gold', tier: missionTier,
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
                tier: api ? api.itemTier(it, `${mKey}__${cat}`, null, Object.assign({ key: mKey, id: mKey }, m)) : missionTier,
                title: it.name, sub: [vidAt(it) ? `🎬 Guide video ${vidAt(it)}` : '', it.location].filter(Boolean).join(' · '),
                body: [it.headline, it.author ? `— ${it.author}` : '', it.summary, it.unlocks ? `Unlocks: ${it.unlocks}` : ''].filter(Boolean).join(' '),
                img: it.image_url, ctx, locImg: it.location_image_url, locImgs: it.location_images,
                region: it.region || m.region || '', cat, lat: it.lat, long: it.long, mapX: it.map_x, mapY: it.map_y,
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
                tier: api ? api.itemTier(it, mKey, g, Object.assign({ key: mKey, id: mKey }, m)) : missionTier,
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
            id: `kill_${mKey}`, type: 'mission', badge: 'Kill List', badgeClass: 'rank-silver', tier: missionTier,
            title: kc.target_name, sub: kc.challenge, body: [kc.description, body].filter(Boolean).join(' '), locImg: kc.image_url, ctx
        }));
    }
    const pm = m.propaganda_mission;
    if (pm && pm.id) {
        chCards.push(buildItemCard({
            id: pm.id, type: 'mission', badge: 'Propaganda', badgeClass: 'rank-gold', tier: missionTier,
            title: pm.title, sub: pm.target_score ? `Target: ${pm.target_score}` : '', body: pm.briefing || '', img: pm.image_url, ctx
        }));
    }
    if (chCards.length) inner += buildFolder('🎯 Challenges', gridOf(chCards));
    if (toArr(m.points_of_interest).length) inner += buildFolder('📍 Other Spots (snipers, keys, tools)', gridOf(toArr(m.points_of_interest).map(pt => buildItemCard({
        id: pt.id, type: 'mission', badge: pt.type || 'Spot', badgeClass: 'rank-silver', tier: missionTier, title: pt.name, sub: pt.location || '', ctx: `${ctx} spot`, locImg: pt.location_image_url
    }))), missionTier);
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
    return buildFolder(title, inner, missionTier);
}

function renderMissionSchema(data) {
    const placedTrophyKeys = new Set();
    let html = `
        <div class="uni-search-wrap">
            <input type="search" id="universalSearchInput" class="uni-search-input" autocomplete="off"
                   placeholder="Search missions, medals, ribbons, collectibles, trophies...">
            <button type="button" class="uni-search-btn" id="uniExpandAll">Expand all</button>
            <button type="button" class="uni-search-btn" id="uniCollapseAll">Collapse all</button>
            <div class="uni-search-count" id="universalSearchCount"></div>
        </div>` + collectibleFilterBarHtml() + contentTierLegendHtml(data);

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
    const next = WWCoordSearch.formatWildlandsSearchInput(input.value, {
        inputType: e && e.inputType,
        prevValue
    });
    if (next === input.value) return;
    const atEnd = input.selectionStart == null || input.selectionStart === input.value.length;
    input.value = next;
    if (atEnd) {
        try { input.setSelectionRange(next.length, next.length); } catch (err) {}
    }
}
function setupUniversalSearch() {
    const input = document.getElementById('universalSearchInput');
    const container = document.getElementById('section-container');
    if (!input || !container) return;

    let timer = null;
    let lastSearchVal = input.value;
    input.addEventListener('input', (e) => {
        applyWildlandsCoordFormat(input, e, lastSearchVal);
        lastSearchVal = input.value;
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
function sectionProgressCards(sec) {
    const cards = [...sec.querySelectorAll('.game-item-card')];
    const nearby = document.getElementById('coordNearbySection');
    if (!nearby || nearby === sec) return cards;
    nearby.querySelectorAll('.game-item-card').forEach(c => {
        if (c._coordHomeGrid && sec.contains(c._coordHomeGrid)) cards.push(c);
    });
    return cards;
}
function ensureSectionProgressBadge(header) {
    if (!header) return null;
    let badge = header.querySelector(':scope > .sec-progress');
    if (badge) return badge;
    badge = document.createElement('span');
    badge.className = 'sec-progress';
    badge.setAttribute('aria-live', 'polite');
    const caret = [...header.children].reverse().find(el => el.classList.contains('sec-caret') || (el.tagName === 'SPAN' && /[▾▸]/.test(el.textContent || '')));
    if (caret) {
        if (!caret.classList.contains('sec-caret')) caret.classList.add('sec-caret');
        header.insertBefore(badge, caret);
    } else header.appendChild(badge);
    return badge;
}
function refreshSectionProgress(state) {
    const st = state || window.appState;
    document.querySelectorAll('.category-section').forEach(sec => {
        if (sec.id === 'coordNearbySection' || sec.id === 'worldMapSection') return;
        const header = sec.querySelector(':scope > .category-header');
        const badge = ensureSectionProgressBadge(header);
        if (!badge) return;
        const cards = sectionProgressCards(sec);
        const total = cards.length;
        const onlyRibbons = total && [...cards].every(c => c.getAttribute('data-type') === 'ribbon');
        if (onlyRibbons) {
            const earned = [...cards].reduce((n, c) => n + ((st && st.ribbons[c.getAttribute('data-id')]?.count) || 0), 0);
            badge.hidden = false;
            badge.classList.remove('is-complete');
            badge.innerText = `${earned} earned`;
            badge.title = `${earned} ribbons earned`;
            return;
        }
        const done = cards.filter(c => c.classList.contains('completed')).length;
        if (!total) {
            badge.hidden = true;
            badge.classList.remove('is-complete');
            badge.innerText = '';
            badge.removeAttribute('title');
            return;
        }
        badge.hidden = false;
        badge.innerText = `${done}/${total}`;
        badge.title = `${done} of ${total} found`;
        badge.classList.toggle('is-complete', done === total);
    });
}
function rememberCardOrder(container) {
    container.querySelectorAll('.trophy-grid').forEach(grid => {
        [...grid.children].forEach((c, i) => { if (c.dataset.ord == null) c.dataset.ord = String(i); });
    });
}
function rememberCardHomes(container) {
    container.querySelectorAll('.game-item-card').forEach(c => {
        if (!c._coordHomeGrid && c.parentElement && c.parentElement.id !== 'coordNearbyGrid') {
            c._coordHomeGrid = c.parentElement;
        }
    });
}
function setCoordCategoryLabel(card, show) {
    let el = card.querySelector('.coord-cat');
    if (!show) {
        if (el) el.hidden = true;
        return;
    }
    const group = card.getAttribute('data-group') || card.getAttribute('data-cat') || '';
    const data = (window.appState && appState.gameData) || {};
    const label = (typeof collectibleGroupLabel === 'function' ? collectibleGroupLabel(group, data) : '') || group || 'Collectible';
    const icon = (typeof wmPinIconUrl === 'function') ? wmPinIconUrl(group) : '';
    if (!el) {
        el = document.createElement('span');
        el.className = 'coord-cat';
        const titleWrap = card.querySelector('h3') && card.querySelector('h3').parentElement;
        if (titleWrap) titleWrap.insertBefore(el, titleWrap.firstChild);
        else card.insertBefore(el, card.firstChild);
    }
    el.hidden = false;
    el.innerHTML = `${icon ? `<img src="${escapeHtml(icon)}" alt="">` : ''}${escapeHtml(label)}`;
}
function restoreCoordNearby(container) {
    const nearby = document.getElementById('coordNearbySection');
    container.querySelectorAll('.coord-cat').forEach(el => { el.hidden = true; });
    if (!nearby) return;
    [...nearby.querySelectorAll('.game-item-card')].forEach(c => {
        const home = c._coordHomeGrid;
        if (home && home.isConnected) home.appendChild(c);
    });
    nearby.remove();
}
function ensureCoordNearbySection(container) {
    let sec = document.getElementById('coordNearbySection');
    if (sec) return sec;
    sec = document.createElement('section');
    sec.id = 'coordNearbySection';
    sec.className = 'category-section';
    sec.innerHTML = `
        <div class="category-header" onclick="this.parentElement.classList.toggle('section-collapsed')">
            <h2>📍 Nearby</h2>
            <span class="sec-progress" id="coordNearbyCount"></span>
            <span class="sec-caret" aria-hidden="true">▾</span>
        </div>
        <div class="section-content"><div class="trophy-grid" id="coordNearbyGrid"></div></div>`;
    const map = document.getElementById('worldMapSection');
    if (map && map.parentElement === container) map.after(sec);
    else {
        const search = container.querySelector('.uni-search-wrap');
        if (search) search.after(sec);
        else container.prepend(sec);
    }
    return sec;
}
function restoreCardOrder(container) {
    container.querySelectorAll('.trophy-grid').forEach(grid => {
        const cards = [...grid.children].filter(c => c.classList && c.classList.contains('game-item-card'));
        if (!cards.some(c => c.dataset.ord != null)) return;
        cards.sort((a, b) => Number(a.dataset.ord || 0) - Number(b.dataset.ord || 0));
        cards.forEach(c => grid.appendChild(c));
    });
}
function clearCoordBadges(container) {
    container.querySelectorAll('.coord-near').forEach(el => { el.hidden = true; el.textContent = ''; });
}
function applyCoordSearch(container, cards, sections, countEl, query) {
    const CS = window.WWCoordSearch;
    rememberCardHomes(container);
    rememberCardOrder(container);
    clearCoordBadges(container);
    const scored = [];
    cards.forEach(c => {
        const pair = cardCoordPair(c);
        if (!pair) { c.classList.add('search-hidden'); return; }
        const km = CS.haversineKm(query, pair);
        if (km <= CS.RADIUS_KM) {
            const dir = CS.compassFromTo ? CS.compassFromTo(query, pair) : '';
            scored.push({ c, km, dir, pair });
        } else c.classList.add('search-hidden');
    });
    scored.sort((a, b) => a.km - b.km);
    scored.forEach((row, i) => {
        row.c.classList.remove('search-hidden');
        const badge = row.c.querySelector('.coord-near');
        const near = CS.formatNearby ? CS.formatNearby(row.km, row.dir) : CS.formatKm(row.km);
        if (badge) { badge.hidden = false; badge.textContent = `#${i + 1} · ${near}`; }
        setCoordCategoryLabel(row.c, true);
    });
    // One closest-first list so #2 is never buried under a later category folder.
    sections.forEach(s => {
        if (s.dataset.prevCollapsed === undefined) s.dataset.prevCollapsed = s.classList.contains('section-collapsed') ? '1' : '0';
        s.classList.add('search-hidden');
    });
    const nearby = scored.length ? ensureCoordNearbySection(container) : null;
    const grid = nearby && nearby.querySelector('#coordNearbyGrid');
    if (grid) scored.forEach(row => grid.appendChild(row.c));
    if (nearby) {
        nearby.classList.remove('search-hidden', 'section-collapsed');
        const countBadge = nearby.querySelector('#coordNearbyCount');
        if (countBadge) countBadge.textContent = `${scored.length} closest first`;
        const title = nearby.querySelector('.category-header h2');
        if (title) title.textContent = `📍 Nearby (${scored.length})`;
    }
    const closest = scored[0];
    const closestCode = closest && (closest.c.querySelector('.item-code') || {}).textContent;
    const closestNear = closest && (CS.formatNearby ? CS.formatNearby(closest.km, closest.dir) : CS.formatKm(closest.km));
    if (countEl) {
        countEl.innerText = scored.length
            ? `${scored.length} nearby · closest ${closestCode || 'match'} (${closestNear})`
            : 'No nearby items';
    }
    document.querySelectorAll('.mark-shown-bar').forEach(b => { b.hidden = !scored.length; });
    updateWorldMap();
    // Keep the world map and matched pin on screen. Scrolling the nearby card to
    // the centre of the viewport pushes northern pins off the top of the map.
    const mapSec = document.getElementById('worldMapSection');
    if (mapSec) mapSec.classList.remove('section-collapsed');
    if (closest) {
        const g = closest.c.getAttribute('data-group');
        const id = closest.c.getAttribute('data-id');
        const pin = (g && id) ? document.querySelector(`.wm-pin[data-g="${CSS.escape(g)}"][data-id="${CSS.escape(id)}"]`) : null;
        if (pin) { wmFocus(g, id); return; }
    }
    if (mapSec) wmScrollMapIntoView();
    else if (nearby) nearby.scrollIntoView({ behavior: 'smooth', block: 'start' });
    else if (closest) closest.c.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function runUniversalSearch(raw) {
    const container = document.getElementById('section-container');
    const countEl = document.getElementById('universalSearchCount');
    if (!container) return;

    const q = String(raw || '').trim().toLowerCase();
    const cards = container.querySelectorAll('.game-item-card');
    const sections = Array.from(container.querySelectorAll('.category-section')).filter(s => s.id !== 'worldMapSection' && s.id !== 'coordNearbySection');

    restoreCoordNearby(container);
    restoreCardOrder(container);
    clearCoordBadges(container);

    if (!q) {
        cards.forEach(c => c.classList.remove('search-hidden'));
        sections.forEach(s => {
            s.classList.remove('search-hidden');
            if (s.dataset.prevCollapsed !== undefined) {
                s.classList.toggle('section-collapsed', s.dataset.prevCollapsed === '1');
                delete s.dataset.prevCollapsed;
            }
        });
        if (countEl) countEl.innerText = '';
        document.querySelectorAll('.mark-shown-bar').forEach(b => { b.hidden = true; });
        applyCollectibleFilters();
        updateWorldMap();
        return;
    }

    if (window.WWCoordSearch) {
        const items = [...cards].map(c => cardCoordPair(c)).filter(Boolean);
        const coordQ = WWCoordSearch.parseSearchQuery(raw, WWCoordSearch.boundsOf(items));
        if (coordQ) {
            applyCoordSearch(container, cards, sections, countEl, coordQ);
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
            if (countEl) countEl.innerText = `${exact.length} result${exact.length === 1 ? '' : 's'}`;
            document.querySelectorAll('.mark-shown-bar').forEach(b => { b.hidden = false; }); updateWorldMap();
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

    if (countEl) countEl.innerText = matches ? `${closest ? 'No exact match - showing any word: ' : ''}${matches} result${matches === 1 ? '' : 's'}` : 'No results';
    document.querySelectorAll('.mark-shown-bar').forEach(b => { b.hidden = !matches; });
    applyCollectibleFilters();
    updateWorldMap();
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
        before[g + '|' + id] = !!it.collected;
        if (!!it.collected !== value) { it.collected = value; n++; }
        mirrorStarFromMedal(this, it);
    });
    markShownUndo = before;
    document.querySelectorAll('.mark-shown-undo').forEach(b => { b.hidden = false; });
    this.applyStateToUI(); this.saveProgress();
    this.updateStatus(`${value ? 'Marked' : 'Cleared'} ${n} item${n === 1 ? '' : 's'}.`);
};
window.appState.undoMarkShown = function() {
    if (!markShownUndo) return;
    Object.entries(markShownUndo).forEach(([k, v]) => { const i = k.indexOf('|'); const it = this.collectibles[k.slice(0, i)]?.items?.[k.slice(i + 1)]; if (it) { it.collected = v; mirrorStarFromMedal(this, it); } });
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
    const platform = normalizePlatformKey(appState.platform);
    if (!platform) return null;
    return firestore.collection('user').doc(key).collection('platform').doc(platform)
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
    const weaponField = /^pf_(favweapon2?|loadout_(primary|secondary|pistol))$/.test(field);
    this.wallet[field] = String(value || '').trim().slice(0, weaponField ? 60 : 40);
    if (weaponField && /^pf_loadout_/.test(field)) {
        try {
            const loadout = {
                primary: this.wallet.pf_loadout_primary || '',
                secondary: this.wallet.pf_loadout_secondary || '',
                pistol: this.wallet.pf_loadout_pistol || ''
            };
            this.wildlandsLoadout = loadout;
            localStorage.setItem(myLoadoutStorageKey(), JSON.stringify(loadout));
        } catch (e) {}
        if (typeof refreshGunUpgradeFinder === 'function') refreshGunUpgradeFinder();
    }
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
        const n = /^res_/.test(field) ? parseCompactNumber(value) : Math.max(0, Math.floor(Number(value) || 0));
        if (field === 'level') { this.wallet.level = Math.max(1, n); this.wallet.xpNext = null; }
        else if (field === 'xpNext') this.wallet.xpNext = n || null;
        else if (field === 'gameDay') this.wallet.gameDay = Math.max(1, n);
        else this.wallet[field] = n;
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
    const fmt = (parts) => parts.map(([k, n]) => `${wlHudIconHtml(RES_LABELS[k].res, 14)} ${formatCompactHud(n)}`).join(' ');
    const row = (r) => `<div style="padding:6px 0;border-top:1px solid #334155;font-size:0.82rem;color:#e2e8f0"><b>${escapeHtml(r.name)}</b> rank ${r.rank}${r.effect ? ' (' + escapeHtml(r.effect) + ')' : ''} <span style="color:#94a3b8">costs ${fmt(r.parts)}</span>${r.lock ? ` <span style="color:#fbbf24">needs level ${r.lock}</span>` : (r.missing.length ? ` <span style="color:#f87171">short ${fmt(r.missing)}</span>` : ' <span style="color:#22c55e;font-weight:700">you can buy this now</span>')}</div>`;
    const now = list.filter(r => !r.lock && !r.missing.length), soon = list.filter(r => !(!r.lock && !r.missing.length));
    return (now.length ? `<div style="font-weight:700;color:#22c55e;margin-bottom:2px">Affordable now (${now.length})</div>` + now.slice(0, 8).map(row).join('') : '<div class="muted">Nothing affordable with the numbers you entered.</div>')
        + (soon.length ? `<div style="font-weight:700;color:#94a3b8;margin:10px 0 2px">Closest next</div>` + soon.slice(0, 6).map(row).join('') : '');
}
function playBetterHtml(data) {
    const pb = data && data.play_better; const tips = pb ? toArr(pb.tips) : [];
    return `
    <section class="category-section">
        <div class="category-header" onclick="this.parentElement.classList.toggle('section-collapsed')"><h2>🧭 ${escapeHtml((pb && pb.title) || 'What to unlock next')}</h2>${sectionHeaderToolsHtml()}</div>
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
    <section class="category-section section-collapsed">
        <div class="category-header" onclick="this.parentElement.classList.toggle('section-collapsed')"><h2>🎮 ${escapeHtml(c.title || 'Controls')}</h2>${sectionHeaderToolsHtml()}</div>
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
    return guides.map(g => {
    const api = contentTierApi();
    const tier = api ? api.guideTier(g) : 'main';
    const t = tier && tier !== 'main' ? tier : '';
    return `
    <section class="category-section section-collapsed${t ? ` tier-${t}` : ''}" id="guide-${escapeHtml(g.id || '')}">
        <div class="category-header" onclick="this.parentElement.classList.toggle('section-collapsed')"><h2>📘 ${escapeHtml(g.title)}${contentTierPillHtml(t)}</h2>${sectionHeaderToolsHtml()}</div>
        <div class="section-content">
            ${g.summary ? `<p style="color:#cbd5e1;font-size:0.9rem;margin:0 0 10px">${escapeHtml(g.summary)}</p>` : ''}
            <div style="columns:2 320px;column-gap:24px">${toArr(g.sections).map(sec).join('')}</div>
            ${sourcesLineHtml(g.sources)}
        </div>
    </section>`;
    }).join('');
}

function weaponDatalistOptions(data, slot) {
    return listFinderGuns(data).filter(g => {
        if (slot === 'pistol') return g.slot === 'pistol';
        if (slot === 'long') return g.slot !== 'pistol';
        return true;
    }).map(g => `<option value="${escapeHtml(g.name)}"></option>`).join('');
}

function weaponDatalistsHtml(data) {
    return `<datalist id="wlGunsAll">${weaponDatalistOptions(data, 'all')}</datalist>
        <datalist id="wlGunsLong">${weaponDatalistOptions(data, 'long')}</datalist>
        <datalist id="wlGunsPistol">${weaponDatalistOptions(data, 'pistol')}</datalist>`;
}

function profileFieldHtml(f, w, data) {
    const weapon = /^(favweapon2?|loadout_(primary|secondary|pistol))$/.test(f.id);
    const list = f.id === 'loadout_pistol' ? 'wlGunsPistol' : (f.id === 'loadout_primary' || f.id === 'loadout_secondary' ? 'wlGunsLong' : (weapon ? 'wlGunsAll' : ''));
    const max = weapon ? 60 : 40;
    return `<label class="res-box${weapon ? ' res-box-weapon' : ''}"><span class="res-name">${escapeHtml(f.emoji || '')} ${escapeHtml(f.name)}${f.unit ? ' <span style="color:#94a3b8">(' + escapeHtml(f.unit.trim()) + ')</span>' : ''}</span>
                    <input class="uni-search-input res-input" data-pf="${escapeHtml(f.id)}" type="text" maxlength="${max}" ${list && data && data.gun_upgrade_finder ? `list="${list}"` : ''} placeholder="${escapeHtml(f.hint || '')}" value="${escapeHtml(w['pf_' + f.id] || '')}" oninput="appState.setWalletText('pf_${escapeHtml(f.id)}', this.value)"></label>`;
}

function profilePanelHtml(data) {
    const pp = data && data.player_profile; if (!pp) return '';
    const w = (appState.wallet) || {};
    const groups = toArr(pp.groups).filter(g => g && toArr(g.fields).length);
    if (data && data.gun_upgrade_finder && !groups.some(g => g && g.name === 'Loadout')) {
        groups.push({
            name: 'Loadout',
            fields: [
                { id: 'loadout_primary', name: 'Primary weapon', emoji: '🎯', hint: 'Type ACR, HTI, M4…' },
                { id: 'loadout_secondary', name: 'Secondary weapon', emoji: '🎯', hint: 'Type SR25, Vector…' },
                { id: 'loadout_pistol', name: 'Pistol', emoji: '🔫', hint: 'Type 5.7, P45T…' }
            ]
        });
    }
    return `
    <section class="category-section">
        <div class="category-header" onclick="this.parentElement.classList.toggle('section-collapsed')"><h2>🪪 ${escapeHtml(pp.title || 'My profile')}</h2>${sectionHeaderToolsHtml()}</div>
        <div class="section-content">
            <p style="color:var(--text-muted); font-size:0.8rem; margin-bottom:10px;">${escapeHtml(pp.note || '')}</p>
            <div class="res-grid" style="margin-bottom:8px">
                <label class="res-box"><span class="res-name">🎖️ Player Level</span>
                    <input class="uni-search-input res-input" id="wildlandsLevelInput2" type="number" min="1" inputmode="numeric" value="${Number(w.level) || 1}" onchange="appState.setWallet('level', this.value)"></label>
            </div>
            ${groups.map(g => `<div style="font-weight:700;color:#e2e8f0;margin:10px 0 4px">${escapeHtml(g.name)}</div><div class="res-grid">${toArr(g.fields).filter(f => f && f.id).map(f => profileFieldHtml(f, w, data)).join('')}</div>`).join('')}
            ${data && data.gun_upgrade_finder ? weaponDatalistsHtml(data) : ''}
        </div>
    </section>`;
}

function resourcePanelHtml(data) {
    const list = toArr(data && data.resources).filter(r => r && r.id && r.name);
    if (!list.length) return '';
    const hudReady = WL_HUD.every(h => list.some(r => r.id === h.id));
    const hudList = hudReady ? WL_HUD.map(h => list.find(r => r.id === h.id)) : list;
    const slot = (r) => {
        const meta = wlHudMeta(r.id) || { label: r.name, file: '' };
        const n = walletResInt(appState.wallet && appState.wallet['res_' + r.id]);
        const label = meta.label || r.name;
        const tip = `${label}${r.hint ? ' — ' + r.hint : ''}: ${n.toLocaleString('en-US')}`;
        return `
                <label class="wl-hud-slot" data-hint="${escapeHtml(r.hint || '')}" title="${escapeHtml(tip)}">
                    ${meta.file ? `<img class="wl-hud-ico" src="${escapeHtml(wlHudIconUrl(meta.file))}" alt="${escapeHtml(label)}" width="36" height="36">` : ''}
                    <span class="wl-hud-label">${escapeHtml(label)}</span>
                    <input class="uni-search-input res-input" data-res="${escapeHtml(r.id)}" type="text" inputmode="text" autocomplete="off" spellcheck="false" aria-label="${escapeHtml(label)}" title="${escapeHtml(label + ': ' + n.toLocaleString('en-US'))}" value="${escapeHtml(formatCompactHud(n))}" onchange="appState.setWallet('res_${escapeHtml(r.id)}', this.value)" onkeydown="if(event.key==='Enter'){event.preventDefault();this.blur();}">
                </label>`;
    };
    return `
    <section class="category-section">
        <div class="category-header" onclick="this.parentElement.classList.toggle('section-collapsed')"><h2>🎒 ${escapeHtml(data.resources_title || 'Resources I have')}</h2>${sectionHeaderToolsHtml()}</div>
        <div class="section-content">
            <p style="color:var(--text-muted); font-size:0.8rem; margin-bottom:10px;">${escapeHtml(data.resources_note || 'Type in what your game shows. It saves automatically.')}</p>
            ${data.resources_cost_note ? `<p style="color:#94a3b8; font-size:0.72rem; margin:-4px 0 10px;">${escapeHtml(data.resources_cost_note)}</p>` : ''}
            <div id="resRemaining" class="res-remaining"></div>
            <label class="res-box wl-hud-level" title="Your in-game player level. Skills locked behind a level show it here once you're high enough.">
                <span class="res-name">🎖️ Player Level</span>
                <input class="uni-search-input res-input" id="wildlandsLevelInput" type="number" min="1" inputmode="numeric" value="${Number(appState.wallet && appState.wallet.level) || 1}" onchange="appState.setWallet('level', this.value)">
            </label>
            ${hudReady ? `<div class="wl-hud-bar" role="group" aria-label="Wildlands skill points and resources">${hudList.map(slot).join('')}</div>` : `
            <div class="res-grid">
                ${list.map(r => `
                <label class="res-box" title="${escapeHtml(r.hint || '')}">
                    <span class="res-name">${escapeHtml(r.emoji || '')} ${escapeHtml(r.name)}</span>
                    <input class="uni-search-input res-input" data-res="${escapeHtml(r.id)}" type="text" inputmode="text" autocomplete="off" spellcheck="false" value="${escapeHtml(formatCompactHud(walletResInt(appState.wallet && appState.wallet['res_' + r.id])))}" onchange="appState.setWallet('res_${escapeHtml(r.id)}', this.value)" onkeydown="if(event.key==='Enter'){event.preventDefault();this.blur();}">
                    ${r.hint ? `<span class="res-hint">${escapeHtml(r.hint)}</span>` : ''}
                </label>`).join('')}
            </div>`}
        </div>
    </section>`;
}

function walletPanelHtml(data) {
    const speciesOpts = toArr(data.species).map(s => s && s.name).filter(Boolean).sort().map(n => `<option>${escapeHtml(n)}</option>`).join('');
    const inp = 'class="uni-search-input hunt-input"';
    const two = (formHtml, cardsHtml) => `<div class="hunt-2col"><div class="hunt-form-col">${formHtml}</div><div class="hunt-cards-col">${cardsHtml}</div></div>`;
    return `
    <section class="category-section section-collapsed">
        <div class="category-header" onclick="this.parentElement.classList.toggle('section-collapsed')"><h2>💰 Hunter Wallet & Clock</h2>${sectionHeaderToolsHtml()}</div>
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
    if (live) Object.entries(Array.isArray(live) ? { ...live } : live).forEach(([tid, t]) => {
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
            <button type="button" class="uni-search-btn" id="uniExpandAll">Expand all</button>
            <button type="button" class="uni-search-btn" id="uniCollapseAll">Collapse all</button>
            <div class="uni-search-count" id="universalSearchCount"></div>
        </div>` + collectibleFilterBarHtml() + contentTierLegendHtml(data);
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

    ensureUniversalStyles();

    if (!isMissionSchema(data) && Array.isArray(data.species)) {
        container.innerHTML = renderHuntingSchema(data);
        const wf = document.getElementById('watchForm'); if (wf) fillWatchDefaults(wf);
        renderPsnTrophyList(data);
        appState.applyStateToUI();
        setupUniversalSearch();
        setupCollectibleFilters();
        return;
    }

    if (isMissionSchema(data)) {
        container.innerHTML = renderMissionSchema(data);
        appState.applyStateToUI();
        setupUniversalSearch();
        setupCollectibleFilters();
        return;
    }

    // Legacy fallback renderer
    let html = '';
    let pinnedHtml = profilePanelHtml(appState.gameData) + resourcePanelHtml(appState.gameData) + (appState.gameData && appState.gameData.play_better ? playBetterHtml(appState.gameData) : '') + gunsmithLoadoutHtml(appState.gameData) + gunUpgradeFinderHtml(appState.gameData) + recommendedLoadoutsHtml(appState.gameData) + pcSettingsHtml(appState.gameData) + guidesHtml(appState.gameData) + controlsHtml(appState.gameData);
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
            const pinnedTier = collectibleSectionTier(cKey, (data.collectibles && data.collectibles[cKey]) || grp);
            pinnedHtml += `
            <section class="category-section section-collapsed${pinnedTier ? ` tier-${pinnedTier}` : ''}" data-pinned="true">
                <div class="category-header" onclick="this.parentElement.classList.toggle('section-collapsed')">
                    <h2>📌 ${escapeHtml(humanize(cKey))}${contentTierPillHtml(pinnedTier)}</h2>
                    ${sectionHeaderToolsHtml()}
                </div>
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
                                tier: collectibleCardTier(cKey, id, it),
                                title: it.name || id,
                                sub: [it.category, levelsText, it.unlock_requirement || ''].filter(Boolean).join(' · '),
                                body: it.guide || '', img: it.image_url, locImg: it.location_image_url, locImgs: it.location_images,
                                region: it.region || '', cat: cKey, mapX: it.map_x, mapY: it.map_y,
                                lat: it.lat, long: it.long,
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
            <div class="category-header" onclick="this.parentElement.classList.toggle('section-collapsed')">
                <h2>📖 Story Operations & Quests</h2>
                ${sectionHeaderToolsHtml()}
            </div>
            <div class="section-content">
                <div class="trophy-grid">
                    ${rawMissions.map(m => {
                        const api = contentTierApi();
                        const tier = api ? api.missionTier(m.id, m) : 'main';
                        return `
                        <div class="trophy-card game-item-card tier-${tier}" data-id="${m.id}" data-type="mission" data-tier="${tier}">
                            <div style="display:flex; justify-content:space-between; align-items:flex-start;">
                                <div>
                                    <span class="trophy-rank rank-gold">${escapeHtml(m.region || 'Campaign')}</span>${contentTierPillHtml(tier)}
                                    <h3 style="color:#fff; font-size:1rem; margin-top:4px;">${escapeHtml(m.mission_name || m.title)}</h3>
                                </div>
                                <button type="button" class="check-btn" onclick="appState.toggleItem('${m.id}', 'mission')" aria-label="Toggle Mission"></button>
                            </div>
                            <p style="color:var(--text-muted); font-size:0.8rem; line-height:1.4;">${escapeHtml(m.guide || '')}</p>
                        </div>`;
                    }).join('')}
                </div>
            </div>
        </section>`;
    }

    const trophyEntries = Object.entries(appState.trophies);
    if (trophyEntries.length > 0) {
        html += `
        <section class="category-section section-collapsed">
            <div class="category-header" onclick="this.parentElement.classList.toggle('section-collapsed')">
                <h2>🏆 Trophies & Achievements</h2>
                ${sectionHeaderToolsHtml()}
            </div>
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
    if (collectibleGroups.length > 0) {
        collectibleGroups.forEach(([cKey, grp]) => {
            const items = Object.entries(grp.items || {});
            const rawGroup = (data.collectibles && data.collectibles[cKey]) || {};
            const sectionTier = collectibleSectionTier(cKey, rawGroup);
            html += `
            <section class="category-section section-collapsed${sectionTier ? ` tier-${sectionTier}` : ''}">
                <div class="category-header" onclick="this.parentElement.classList.toggle('section-collapsed')">
                    <h2>🗂️ ${escapeHtml(humanize(cKey))}${contentTierPillHtml(sectionTier)}</h2>
                    ${sectionHeaderToolsHtml()}
                </div>
                <div class="section-content">
                    <div class="trophy-grid">
                        ${items.map(([id, it]) => buildItemCard({
                            id, type: 'collectible', group: cKey,
                            badge: it.region || humanize(cKey), badgeClass: 'rank-silver',
                            tier: collectibleCardTier(cKey, id, it),
                            // Section name + item type are searchable too ("koani kingslayer", "barvechos weapon case").
                            ctx: [humanize(cKey), data.collectibles && data.collectibles[cKey] && data.collectibles[cKey].quest_name, it.category, it.tags].filter(Boolean).join(' '),
                            title: it.name || id, sub: it.location || '', code: it.code || '',
                            lat: it.lat, long: it.long, mapX: it.map_x, mapY: it.map_y,
                            region: it.region || '', cat: cKey,
                            bonusFor: it.bonus_for && it.bonus_for.id,
                            body: it.guide || '', img: it.image_url, locImg: it.location_image_url, locImgs: it.location_images,
                            levelGoal: it.levels > 1 ? it.levels : 0, bonus: it.bonus || null,
                            rankCosts: !!(it.rank_costs && it.rank_costs.length),
                            tierGroups: it.tier_groups || null
                        })).join('')}
                    </div>
                </div>
            </section>`;
        });
    }

    // Search bar (sticky at the top): find a card by name, number, province or place,
    // e.g. "libertad #4", "skill point #3", "interview", "ak-47".
    const searchBar = `<div class="uni-search-wrap">
            <input type="search" id="universalSearchInput" class="uni-search-input" autocomplete="off"
                   placeholder="Search: name, code (AC-ITA-05), coords (164989 629937), province or place">
            <span class="mark-shown-bar" hidden>
                <button type="button" class="uni-search-btn" onclick="appState.markShown(true)">✓ Mark all shown</button>
                <button type="button" class="uni-search-btn" onclick="appState.markShown(false)">Clear shown</button>
                <button type="button" class="uni-search-btn mark-shown-undo" onclick="appState.undoMarkShown()" hidden>↶ Undo</button>
            </span>
            <button type="button" class="uni-search-btn" id="uniExpandAll">Expand all</button>
            <button type="button" class="uni-search-btn" id="uniCollapseAll">Collapse all</button>
            <div class="uni-search-count" id="universalSearchCount"></div>
        </div>`;
    container.innerHTML = searchBar + worldMapHtml(data) + collectibleFilterBarHtml() + contentTierLegendHtml(data) + pinnedHtml + html;
    setupWorldMap(data);
    appState.applyStateToUI();
    setupUniversalSearch();
    setupCollectibleFilters();
    setupGunUpgradeFinder();
    setupGunsmithLoadout();
    addWeaponUpgradeButtons();
    surfacePcSettingsPanel();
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

const CORE_SQUAD_TAGS = ['wildhorse_spirit', 'onelividman', 'darkwing69420', 'desdemonatiger'];
const CORE_SQUAD_EMAIL_BITS = ['raykevin71888', 'cartnalray9'];

function gameMatchesPlatform(gData, platform) {
    const plats = gData && gData.platforms;
    if (!plats || typeof plats !== 'object') return true;
    const keys = Object.keys(plats).map(k => k.toLowerCase());
    if (!keys.length) return true;
    if (platform === 'ps') return keys.includes('playstation') || keys.includes('ps') || keys.includes('ps4') || keys.includes('ps5');
    if (platform === 'xbox') return keys.includes('xbox');
    if (platform === 'steam' || platform === 'pc') return keys.includes('steam') || keys.includes('pc') || keys.includes('windows') || keys.includes('microsoft');
    return true;
}

function refreshGameDropdownLabel() {
    const btn = document.getElementById('gameDropdownBtn');
    if (!btn) return;
    const active = document.querySelector('.game-pill.active span');
    const title = (active && active.textContent) || (window.appState && window.appState.gameTitle) || 'Choose a game';
    const label = btn.querySelector('.game-dropdown-label');
    if (label) label.textContent = title;
}

function closeGameDropdown() {
    const panel = document.getElementById('gameDropdownPanel');
    const btn = document.getElementById('gameDropdownBtn');
    if (panel) panel.classList.remove('is-open');
    if (btn) btn.setAttribute('aria-expanded', 'false');
}

function renderGameDropdown(gamesCatalog) {
    const container = document.getElementById('gamePillsContainer');
    if (!container || !gamesCatalog) return;
    const platform = normalizePlatformKey(window.appState && window.appState.platform) || (window.appState && window.appState.platform) || '';
    const keys = Object.keys(gamesCatalog).filter(gKey => gameMatchesPlatform(gamesCatalog[gKey], platform) || gKey.toLowerCase() === CURRENT_GAME_KEY);
    const pillsHtml = keys.map(gKey => {
        const gData = gamesCatalog[gKey];
        const gTitle = gData?.game || gData?.title || gKey.toUpperCase();
        const isActive = (gKey.toLowerCase() === CURRENT_GAME_KEY);
        return `<button type="button" class="game-pill ${isActive ? 'active' : ''}" data-game-key="${escapeHtml(gKey)}" data-game-title="${escapeHtml(String(gTitle).toLowerCase())}">
                    <i class="fas fa-gamepad game-pill-icon"></i>
                    <span>${escapeHtml(gTitle)}</span>
                </button>`;
    }).join('');
    const activeTitle = (gamesCatalog[CURRENT_GAME_KEY] && (gamesCatalog[CURRENT_GAME_KEY].game || gamesCatalog[CURRENT_GAME_KEY].title)) || CURRENT_GAME_KEY;
    container.innerHTML = `
        <button type="button" class="game-dropdown-btn" id="gameDropdownBtn" aria-haspopup="listbox" aria-expanded="false">
            <span class="game-dropdown-label">${escapeHtml(activeTitle)}</span>
            <span aria-hidden="true">▾</span>
        </button>
        <div class="game-dropdown-panel" id="gameDropdownPanel">
            <input type="search" class="game-dropdown-search" id="gameDropdownSearch" placeholder="Search games" autocomplete="off">
            <div class="game-dropdown-list" id="gameDropdownList" role="listbox">${pillsHtml}</div>
        </div>`;
    const btn = document.getElementById('gameDropdownBtn');
    const panel = document.getElementById('gameDropdownPanel');
    const search = document.getElementById('gameDropdownSearch');
    btn.onclick = (e) => {
        e.stopPropagation();
        const open = !panel.classList.contains('is-open');
        panel.classList.toggle('is-open', open);
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open && search) { search.value = ''; filterGameDropdown(''); search.focus(); }
    };
    container.querySelectorAll('.game-pill').forEach(pill => {
        pill.onclick = () => {
            closeGameDropdown();
            appState.switchGame(pill.getAttribute('data-game-key'));
        };
    });
    if (search) search.oninput = () => filterGameDropdown(search.value);
    refreshGameDropdownLabel();
}

function filterGameDropdown(raw) {
    const q = String(raw || '').trim().toLowerCase();
    document.querySelectorAll('#gameDropdownList .game-pill').forEach(pill => {
        const hay = (pill.getAttribute('data-game-title') || '') + ' ' + (pill.getAttribute('data-game-key') || '');
        pill.style.display = !q || hay.includes(q) ? '' : 'none';
    });
}

document.addEventListener('click', (e) => {
    if (!e.target.closest('#gamePillsContainer')) closeGameDropdown();
});

// Section 12: Game dropdown
async function buildGamePillsBar() {
    const container = document.getElementById('gamePillsContainer');
    if (!container || !rtdb) return;

    try {
        const snap = await rtdb.ref('/platforms/games').once('value');
        const gamesCatalog = snap.val();
        if (!gamesCatalog) return;
        window.__gamesCatalog = gamesCatalog;
        renderGameDropdown(gamesCatalog);
    } catch (err) {
        console.warn("[Game Dropdown Build Error]:", err);
    }
}

function collectibleFilterBarHtml() {
    return `<div class="collectible-filter-bar" id="collectibleFilterBar">
        <label for="filterRegion">Province / Region</label>
        <select id="filterRegion"><option value="">All regions</option></select>
        <label for="filterCategory">Category</label>
        <select id="filterCategory"><option value="">All categories</option></select>
        <button type="button" class="hide-done-btn" id="hideCompletedBtn">Hide Completed</button>
    </div>`;
}

function setupCollectibleFilters() {
    const bar = document.getElementById('collectibleFilterBar');
    if (!bar) return;
    const regionSel = document.getElementById('filterRegion');
    const catSel = document.getElementById('filterCategory');
    const hideBtn = document.getElementById('hideCompletedBtn');
    const cards = [...document.querySelectorAll('#section-container .game-item-card[data-type="collectible"]')];
    const regions = [...new Set(cards.map(c => c.getAttribute('data-region')).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const cats = [...new Set(cards.map(c => c.getAttribute('data-cat')).filter(Boolean))];
    if (regionSel) {
        const keep = regionSel.value;
        regionSel.innerHTML = '<option value="">All regions</option>' + regions.map(r => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`).join('');
        if (keep && regions.includes(keep)) regionSel.value = keep;
        regionSel.onchange = applyCollectibleFilters;
        regionSel.parentElement && (regionSel.hidden = !regions.length);
        const regionLabel = bar.querySelector('label[for="filterRegion"]');
        if (regionLabel) regionLabel.hidden = !regions.length;
        regionSel.hidden = !regions.length;
    }
    if (catSel) {
        const keep = catSel.value;
        catSel.innerHTML = '<option value="">All categories</option>' + cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(collectibleGroupLabel(c, appState.gameData))}</option>`).join('');
        if (keep && cats.includes(keep)) catSel.value = keep;
        catSel.onchange = applyCollectibleFilters;
    }
    if (hideBtn) {
        hideBtn.onclick = () => {
            hideBtn.classList.toggle('is-on');
            applyCollectibleFilters();
        };
    }
    applyCollectibleFilters();
}

function applyCollectibleFilters() {
    const region = ((document.getElementById('filterRegion') || {}).value || '');
    const cat = ((document.getElementById('filterCategory') || {}).value || '');
    const hideDone = !!(document.getElementById('hideCompletedBtn') && document.getElementById('hideCompletedBtn').classList.contains('is-on'));
    if (!region && !cat && !hideDone) {
        document.querySelectorAll('#section-container .game-item-card.filter-hidden').forEach(c => c.classList.remove('filter-hidden'));
        refreshSectionProgress();
        return;
    }
    document.querySelectorAll('#section-container .game-item-card').forEach(card => {
        if (card.getAttribute('data-type') !== 'collectible') {
            card.classList.remove('filter-hidden');
            return;
        }
        const regionOk = !region || card.getAttribute('data-region') === region;
        const catOk = !cat || card.getAttribute('data-cat') === cat;
        const doneOk = !hideDone || !card.classList.contains('completed');
        card.classList.toggle('filter-hidden', !(regionOk && catOk && doneOk));
    });
    document.querySelectorAll('#section-container .category-section').forEach(s => {
        if (s.id === 'worldMapSection') return;
        const cards = s.querySelectorAll('.game-item-card[data-type="collectible"]');
        if (!cards.length) return;
        const visible = [...cards].some(c => !c.classList.contains('filter-hidden') && !c.classList.contains('search-hidden'));
        if (!visible && (region || cat || hideDone)) s.classList.add('section-collapsed');
    });
    refreshSectionProgress();
}

function jumpToCollectibleCategory(cat) {
    const catSel = document.getElementById('filterCategory');
    if (catSel) catSel.value = cat || '';
    applyCollectibleFilters();
    const section = [...document.querySelectorAll('#section-container .category-section')].find(s => {
        const card = s.querySelector(`.game-item-card[data-cat="${CSS.escape(cat)}"]`);
        return !!card;
    });
    if (section) {
        section.classList.remove('section-collapsed');
        section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
}

function jumpToCollectibleRegion(region) {
    const regionSel = document.getElementById('filterRegion');
    if (regionSel) regionSel.value = region || '';
    applyCollectibleFilters();
    const section = [...document.querySelectorAll('#section-container .category-section')].find(s => {
        const card = s.querySelector(`.game-item-card[data-region="${CSS.escape(region)}"]`);
        return !!card;
    });
    if (section) {
        section.classList.remove('section-collapsed');
        section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
}

function isPlaytimeBreakdown(pt) {
    return !!(pt && typeof pt === 'object' && !Array.isArray(pt) && (pt.main_story || pt.main_plus_sides || pt.completionist || pt.coop));
}

function playtimeDlcs(pt) {
    return toArr(pt && pt.dlcs).filter(d => d && (d.name || d.range));
}

function playtimeSummaryText(pt) {
    if (!isPlaytimeBreakdown(pt)) return '';
    const bits = [];
    if (pt.main_story) bits.push(`Main Story ${pt.main_story}`);
    if (pt.main_plus_sides) bits.push(`Main + Sides ${pt.main_plus_sides}`);
    if (pt.completionist) bits.push(`100% ${pt.completionist}`);
    if (pt.coop) bits.push(`Co-op ${pt.coop}`);
    const dlcs = playtimeDlcs(pt).map(d => `${d.name || 'DLC'} ${d.range || ''}`.trim()).filter(Boolean);
    if (dlcs.length) bits.push(`DLC: ${dlcs.join(', ')}`);
    const src = pt.source ? ` Source: ${pt.source}.` : '';
    return bits.length ? `Estimated playtime: ${bits.join('; ')}.${src}` : '';
}

function safeHttpUrl(url) {
    const s = String(url || '').trim();
    return /^https?:\/\//i.test(s) ? s : '';
}

async function ensureGamePlaytime(data) {
    if (!data || typeof data !== 'object') return data;
    const needPlaytime = !isPlaytimeBreakdown(data.playtime);
    const needGuides = !(data.gun_upgrade_finder || data.recommended_loadouts || data.pc_settings);
    const needGunsmith = !data.gunsmith_loadout;
    const needProfileLoadout = !!(data.player_profile && !toArr(data.player_profile.groups).some(g => g && g.name === 'Loadout'));
    if (!needPlaytime && !needGuides && !needGunsmith && !needProfileLoadout) return data;
    const key = String((data.gameId || CURRENT_GAME_KEY || '')).toLowerCase();
    if (!key) return data;
    try {
        const res = await fetch(`../public/games/${encodeURIComponent(key)}.json`, { cache: 'no-cache' });
        if (!res.ok) return data;
        const file = await res.json();
        if (needPlaytime && isPlaytimeBreakdown(file && file.playtime)) data.playtime = file.playtime;
        if (file && typeof file === 'object') {
            if (!data.gun_upgrade_finder && file.gun_upgrade_finder) data.gun_upgrade_finder = file.gun_upgrade_finder;
            if (file.gunsmith_loadout) data.gunsmith_loadout = file.gunsmith_loadout;
            if (!data.recommended_loadouts && file.recommended_loadouts) data.recommended_loadouts = file.recommended_loadouts;
            if (!data.pc_settings && file.pc_settings) data.pc_settings = file.pc_settings;
            if (file.player_profile && data.player_profile) {
                const liveGroups = toArr(data.player_profile.groups);
                const fileGroups = toArr(file.player_profile.groups);
                if (!liveGroups.some(g => g && g.name === 'Loadout')) {
                    const loadoutGroup = fileGroups.find(g => g && g.name === 'Loadout');
                    if (loadoutGroup) data.player_profile.groups = liveGroups.concat([loadoutGroup]);
                }
            } else if (!data.player_profile && file.player_profile) {
                data.player_profile = file.player_profile;
            }
        }
    } catch (e) { /* static JSON is optional; RTDB remains the live source */ }
    return data;
}

function renderGamePlaytime(data) {
    const host = document.getElementById('gamePlaytimeStrip');
    if (!host) return;
    const pt = data && data.playtime;
    if (!isPlaytimeBreakdown(pt)) {
        host.hidden = true;
        host.innerHTML = '';
        return;
    }
    const pills = [
        pt.main_story ? ['Main Story', pt.main_story] : null,
        pt.main_plus_sides ? ['Main + Sides', pt.main_plus_sides] : null,
        pt.completionist ? ['100%', pt.completionist] : null,
        pt.coop ? ['Co-op', pt.coop] : null
    ].filter(Boolean).map(([label, value]) =>
        `<span class="game-playtime-pill">${escapeHtml(label)} <b>${escapeHtml(value)}</b></span>`
    ).join('');
    const dlcBits = playtimeDlcs(pt).map(d => `${d.name || 'DLC'} ${d.range || ''}`.trim()).filter(Boolean);
    const dlcText = dlcBits.join(' · ');
    const dlcHtml = dlcText
        ? `<span class="game-playtime-dlc">${escapeHtml(dlcText)}</span>`
        : '';
    const sourceUrl = safeHttpUrl(pt.source_url);
    const sourceLabel = pt.source || 'HowLongToBeat';
    const sourceHtml = sourceUrl
        ? `<a class="game-playtime-source" href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(sourceLabel)}</a>`
        : (pt.source ? `<span class="game-playtime-source">${escapeHtml(sourceLabel)}</span>` : '');
    host.hidden = false;
    host.innerHTML = `<span class="game-playtime-kicker">Playtime</span>${pills}${dlcHtml}${sourceHtml}`;
}

function wildlandsCollectibleItems(groupKey) {
    const grp = appState.collectibles && appState.collectibles[groupKey];
    return grp && grp.items ? Object.entries(grp.items).map(([id, it]) => ({ id, ...it })) : [];
}

function normalizeGunName(name) {
    return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function normalizeWeaponClass(raw, aliases) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const map = aliases || {};
    return map[s] || s;
}

function accessoryFitsClasses(item, finder) {
    const overrides = (finder && finder.accessory_fits) || {};
    if (item && item.id && overrides[item.id]) return toArr(overrides[item.id]);
    const blob = `${item && item.guide || ''} ${item && item.location || ''}`;
    const m = blob.match(/Fits:\s*([^.]+)/i);
    if (!m) return [];
    return m[1].split(',').map(s => normalizeWeaponClass(s, finder && finder.class_aliases)).filter(Boolean);
}

function listFinderGuns(data) {
    const finder = (data && data.gun_upgrade_finder) || {};
    const aliases = finder.class_aliases || {};
    const roster = toArr(finder.weapon_roster).filter(g => g && g.name);
    if (roster.length) {
        return roster.map(g => ({
            id: g.id || `roster_${normalizeGunName(g.name)}`,
            name: g.name,
            class: normalizeWeaponClass(g.class, aliases) || 'Other',
            group: g.case_id ? 'weapons_by_province' : '',
            collectible: !!g.case_id,
            case_id: g.case_id || '',
            code: g.case_code || '',
            unlock: g.unlock || '',
            customizable: g.customizable !== false,
            slot: g.slot || (normalizeWeaponClass(g.class, aliases) === 'Handgun' ? 'pistol' : 'long'),
            note: g.unlock || g.note || ''
        }));
    }
    const guns = [];
    const seen = new Set();
    const add = (gun) => {
        const key = normalizeGunName(gun.name);
        if (!key || seen.has(key)) return;
        seen.add(key);
        guns.push(gun);
    };
    wildlandsCollectibleItems('weapons_by_province').forEach(it => {
        add({
            id: it.id,
            name: it.name,
            class: normalizeWeaponClass(it.category, aliases) || 'Other',
            group: 'weapons_by_province',
            collectible: true,
            case_id: it.id,
            code: it.code || '',
            tags: it.tags || '',
            customizable: !/boss weapon/i.test(it.tags || ''),
            slot: /handgun|compact machine gun/i.test(it.category || '') ? 'pistol' : 'long'
        });
    });
    toArr(finder.extra_guns).forEach(g => {
        if (!g || !g.name) return;
        add({
            id: g.id || `extra_${normalizeGunName(g.name)}`,
            name: g.name,
            class: normalizeWeaponClass(g.class, aliases) || 'Handgun',
            group: '',
            collectible: false,
            customizable: true,
            slot: 'pistol',
            note: g.note || ''
        });
    });
    return guns;
}

function finderGunById(data, gunId) {
    if (!gunId) return null;
    return listFinderGuns(data).find(g => g.id === gunId || g.case_id === gunId) || null;
}

function myLoadoutStorageKey() {
    const game = (window.appState && (appState.gameId || appState.gameData && appState.gameData.gameId)) || 'wildlands';
    const plat = normalizePlatformKey(window.appState && appState.platform) || (window.appState && appState.platform) || '';
    return `wildlands_my_loadout_${game}_${plat}`;
}

function readMyLoadout() {
    if (window.appState && appState.wildlandsLoadout && typeof appState.wildlandsLoadout === 'object') {
        return {
            primary: appState.wildlandsLoadout.primary || '',
            secondary: appState.wildlandsLoadout.secondary || '',
            pistol: appState.wildlandsLoadout.pistol || ''
        };
    }
    try {
        const raw = JSON.parse(localStorage.getItem(myLoadoutStorageKey()) || '{}');
        return { primary: raw.primary || '', secondary: raw.secondary || '', pistol: raw.pistol || '' };
    } catch (e) {
        return { primary: '', secondary: '', pistol: '' };
    }
}

function persistMyLoadout(next) {
    const loadout = {
        primary: next.primary || '',
        secondary: next.secondary || '',
        pistol: next.pistol || ''
    };
    if (window.appState) appState.wildlandsLoadout = loadout;
    try { localStorage.setItem(myLoadoutStorageKey(), JSON.stringify(loadout)); } catch (e) {}
    const st = window.appState;
    if (!st || !st.currentUser || !firestore) return;
    const userKey = st.getUserKey && st.getUserKey();
    if (!userKey) return;
    const platform = normalizePlatformKey(st.platform);
    if (!platform) return;
    if (st._loadedKey !== st.saveKey()) return;   // never write a loadout onto a platform whose save has not loaded
    const gameName = st.getCanonicalGameName ? st.getCanonicalGameName() : st.gameId;
    firestore.collection('user').doc(userKey).collection('platform').doc(platform).collection('game').doc(gameName)
        .set({ wildlandsLoadout: loadout, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true })
        .catch(err => console.warn('[My Loadout save]', err));
}

function findGunByName(data, name) {
    const want = normalizeGunName(name);
    if (!want) return null;
    const guns = listFinderGuns(data);
    return guns.find(g => normalizeGunName(g.name) === want)
        || guns.find(g => normalizeGunName(g.name).includes(want) || want.includes(normalizeGunName(g.name)))
        || null;
}

function compatibleAccessories(data, gun) {
    if (!gun) return [];
    const finder = (data && data.gun_upgrade_finder) || {};
    const gunClass = normalizeWeaponClass(gun.class, finder.class_aliases);
    return wildlandsCollectibleItems('accessory_cases').filter(it => accessoryFitsClasses(it, finder).includes(gunClass));
}

function jumpToCollectibleCard(group, id) {
    if (!group || !id) return;
    const card = document.querySelector(`.game-item-card[data-group="${CSS.escape(group)}"][data-id="${CSS.escape(id)}"]`);
    if (!card) return;
    card.classList.remove('search-hidden', 'filter-hidden');
    const section = card.closest('.category-section');
    if (section) {
        section.classList.remove('section-collapsed', 'search-hidden', 'filter-hidden');
    }
    card.classList.add('more-open', 'card-jump-flash');
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => card.classList.remove('card-jump-flash'), 1800);
    const map = document.getElementById('worldMapSection');
    if (map && !map.classList.contains('section-collapsed') && typeof wmFocus === 'function') wmFocus(group, id, { scroll: false });
}
window.jumpToCollectibleCard = jumpToCollectibleCard;

function gunUpgradeFinderHtml(data) {
    const finder = data && data.gun_upgrade_finder;
    if (!finder || !data.collectibles || !data.collectibles.accessory_cases) return '';
    return `
    <section class="category-section section-collapsed" id="gunUpgradeFinderSection">
        <div class="category-header" onclick="this.parentElement.classList.toggle('section-collapsed')"><h2>🔫 ${escapeHtml(finder.title || 'Gun Upgrade Finder')}</h2>${sectionHeaderToolsHtml()}</div>
        <div class="section-content">
            <p class="guide-tool-note">${escapeHtml(finder.note || 'Pick a gun to see compatible Accessory Cases.')}</p>
            <div class="my-loadout-tabs" id="gunFinderLoadoutTabs">
                <button type="button" data-loadout-tab="primary">Primary</button>
                <button type="button" data-loadout-tab="secondary">Secondary</button>
                <button type="button" data-loadout-tab="pistol">Pistol</button>
                <button type="button" data-loadout-tab="all" class="is-on">All 3</button>
                <button type="button" data-loadout-tab="any">Any gun</button>
            </div>
            <div class="gun-finder-controls" id="gunFinderAnyControls">
                <input type="search" id="gunFinderSearch" placeholder="Search guns" autocomplete="off">
                <select id="gunFinderSelect" aria-label="Choose a gun"></select>
            </div>
            <div id="gunFinderResults"></div>
        </div>
    </section>`;
}

function profileLoadoutNames() {
    const w = (appState && appState.wallet) || {};
    const stored = readMyLoadout();
    return {
        primary: w.pf_loadout_primary || stored.primary || '',
        secondary: w.pf_loadout_secondary || stored.secondary || '',
        pistol: w.pf_loadout_pistol || stored.pistol || ''
    };
}

function accessoryResultsHtml(data, gun, heading) {
    if (!gun) return `<p class="guide-tool-note">${escapeHtml(heading || 'Choose a gun')} — set it in My Wildlands profile → Loadout, or pick Any gun.</p>`;
    const finder = data.gun_upgrade_finder || {};
    const parts = gun.customizable === false ? [] : compatibleAccessories(data, gun);
    const got = parts.filter(p => p.collected).length;
    const slotOrder = toArr(finder.slot_order);
    const labels = finder.slot_labels || {};
    const bySlot = {};
    parts.forEach(p => { const slot = p.category || 'Other'; (bySlot[slot] || (bySlot[slot] = [])).push(p); });
    const slots = [...slotOrder.filter(s => bySlot[s]), ...Object.keys(bySlot).filter(s => !slotOrder.includes(s))];
    const caseId = gun.case_id || (gun.collectible ? gun.id : '');
    const gunTick = caseId && appState.collectibles.weapons_by_province?.items?.[caseId]?.collected ? '✓ ' : '';
    const fixed = gun.customizable === false ? `<p class="fixed-attach-note">${escapeHtml(gun.name)} uses fixed attachments, so Accessory Cases do not change this variant.</p>` : '';
    return `<div class="guide-tool-count">${escapeHtml(heading ? heading + ': ' : '')}${gunTick}${escapeHtml(gun.name)} · ${got} / ${parts.length} compatible upgrades collected</div>`
        + fixed
        + (caseId ? `<button type="button" class="uni-search-btn" onclick="jumpToCollectibleCard('weapons_by_province','${escapeHtml(caseId)}')">Jump to Weapon Case</button>` : `<p class="guide-tool-note">${escapeHtml(gun.unlock || gun.note || 'No Weapon Case card for this gun.')}</p>`)
        + (gun.customizable === false ? '' : (slots.length ? slots.map(slot => `<div class="gun-slot">${escapeHtml(labels[slot] || slot)}</div>` + bySlot[slot].map(p => {
            const coords = (p.lat != null && p.long != null) ? `${p.lat}, ${p.long}` : '';
            return `<button type="button" class="gun-upgrade-row${p.collected ? ' is-got' : ''}" onclick="jumpToCollectibleCard('accessory_cases','${escapeHtml(p.id)}')">
                <span class="gun-upgrade-check">${p.collected ? '✓' : '☐'}</span>
                <span><b>${escapeHtml(p.name || p.id)}</b><div class="gun-upgrade-meta">${escapeHtml([p.region, coords, p.code].filter(Boolean).join(' · '))}</div></span>
            </button>`;
        }).join('')).join('') : '<p class="guide-tool-note">No Accessory Cases list this weapon class.</p>'));
}

function fillGunFinderSelect(query) {
    const sel = document.getElementById('gunFinderSelect');
    if (!sel) return;
    const data = appState.gameData || {};
    const q = String(query || '').trim().toLowerCase();
    const guns = listFinderGuns(data).filter(g => !q || `${g.name} ${g.class} ${g.code || ''}`.toLowerCase().includes(q));
    const groups = {};
    guns.forEach(g => { (groups[g.class] || (groups[g.class] = [])).push(g); });
    const current = sel.value;
    sel.innerHTML = `<option value="">Choose a gun</option>` + Object.keys(groups).sort().map(cls =>
        `<optgroup label="${escapeHtml(cls)}">${groups[cls].map(g => `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)}</option>`).join('')}</optgroup>`
    ).join('');
    if (current && [...sel.options].some(o => o.value === current)) sel.value = current;
}

let gunFinderTab = 'all';

function renderGunFinderResults(gunId) {
    const host = document.getElementById('gunFinderResults');
    if (!host) return;
    const data = appState.gameData || {};
    const anyControls = document.getElementById('gunFinderAnyControls');
    if (anyControls) anyControls.hidden = gunFinderTab !== 'any';
    document.querySelectorAll('#gunFinderLoadoutTabs [data-loadout-tab]').forEach(btn => {
        btn.classList.toggle('is-on', btn.getAttribute('data-loadout-tab') === gunFinderTab);
    });
    if (gunFinderTab === 'any') {
        const gun = finderGunById(data, gunId);
        host.innerHTML = gun ? accessoryResultsHtml(data, gun) : '<p class="guide-tool-note">Choose a gun to list compatible Accessory Cases.</p>';
        return;
    }
    const names = profileLoadoutNames();
    const slots = gunFinderTab === 'all' ? ['primary', 'secondary', 'pistol'] : [gunFinderTab];
    host.innerHTML = slots.map(slot => {
        const gun = findGunByName(data, names[slot]);
        const label = slot === 'primary' ? 'Primary' : slot === 'secondary' ? 'Secondary' : 'Pistol';
        return `<div class="loadout-build">${accessoryResultsHtml(data, gun, label)}</div>`;
    }).join('');
}

function refreshGunUpgradeFinder() {
    const sel = document.getElementById('gunFinderSelect');
    if (!document.getElementById('gunFinderResults')) return;
    renderGunFinderResults(sel ? sel.value : '');
}

function setupGunUpgradeFinder() {
    const names = profileLoadoutNames();
    if (appState.wallet) {
        if (!appState.wallet.pf_loadout_primary && names.primary) appState.wallet.pf_loadout_primary = names.primary;
        if (!appState.wallet.pf_loadout_secondary && names.secondary) appState.wallet.pf_loadout_secondary = names.secondary;
        if (!appState.wallet.pf_loadout_pistol && names.pistol) appState.wallet.pf_loadout_pistol = names.pistol;
    }
    const search = document.getElementById('gunFinderSearch');
    const sel = document.getElementById('gunFinderSelect');
    if (!sel) return;
    fillGunFinderSelect('');
    document.querySelectorAll('#gunFinderLoadoutTabs [data-loadout-tab]').forEach(btn => {
        btn.onclick = () => { gunFinderTab = btn.getAttribute('data-loadout-tab') || 'all'; renderGunFinderResults(sel.value); };
    });
    renderGunFinderResults(sel.value);
    if (search) search.oninput = () => { fillGunFinderSelect(search.value); renderGunFinderResults(sel.value); };
    sel.onchange = () => { gunFinderTab = 'any'; renderGunFinderResults(sel.value); };
}

function openGunUpgradeFinder(gunId) {
    const section = document.getElementById('gunUpgradeFinderSection');
    if (!section) return;
    section.classList.remove('section-collapsed');
    const search = document.getElementById('gunFinderSearch');
    if (search) search.value = '';
    fillGunFinderSelect('');
    const gun = finderGunById(appState.gameData, gunId);
    const sel = document.getElementById('gunFinderSelect');
    gunFinderTab = 'any';
    if (sel && gun) sel.value = gun.id;
    renderGunFinderResults(sel ? sel.value : gunId);
    section.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
window.openGunUpgradeFinder = openGunUpgradeFinder;

const GUNSMITH_CLASS_FILTERS = ['Assault Rifle', 'Sniper Rifle', 'Submachine Gun', 'Light Machine Gun', 'Shotgun', 'Handgun'];
const GUNSMITH_CLASS_SHORT = { 'Assault Rifle': 'Assault Rifles', 'Sniper Rifle': 'Sniper Rifles', 'Submachine Gun': 'SMGs', 'Light Machine Gun': 'LMGs', 'Shotgun': 'Shotguns', 'Handgun': 'Handguns' };
let gunsmithOwnedOnly = false;
let gunsmithClassFilter = '';
let gunsmithSearch = '';
let gunsmithSelectedId = '';

function gunsmithStorageKey() {
    const game = (window.appState && (appState.gameId || appState.gameData && appState.gameData.gameId)) || 'wildlands';
    const plat = normalizePlatformKey(window.appState && appState.platform) || (window.appState && appState.platform) || '';
    return `wildlands_gunsmith_${game}_${plat}`;
}

function weaponFamilyKey(name) {
    let s = String(name || '').toLowerCase();
    s = s.replace(/\(.*?\)/g, ' ');
    s = s.replace(/\b(pistol|variant|pack weapon|exclusive weapons)\b/g, ' ');
    const key = s.replace(/[^a-z0-9]+/g, '');
    const aliases = {
        mk17: 'mk17', mk249: 'mk249', psg9mm: 'psg', whisper: 'whisper',
        '57usgladykiller': 'ladykiller', ladykiller: 'ladykiller', '57usg': '57usg'
    };
    return aliases[key] || key;
}

function isGenericWeaponName(name) {
    return /pack weapon|exclusive weapons/i.test(String(name || ''));
}

function normalizeGunsmithSave(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const favorites = Array.isArray(src.favorites) ? src.favorites.filter(id => typeof id === 'string' && id).slice(0, 8) : [];
    const weapons = {};
    const bag = src.weapons && typeof src.weapons === 'object' ? src.weapons : {};
    Object.keys(bag).forEach(id => {
        const row = bag[id];
        if (!row || typeof row !== 'object') return;
        const parts = {};
        const srcParts = row.parts && typeof row.parts === 'object' ? row.parts : {};
        Object.keys(srcParts).forEach(slot => {
            const partId = srcParts[slot];
            if (typeof partId === 'string' && partId) parts[slot] = partId;
        });
        if (!favorites.includes(id) && !Object.keys(parts).length) return;
        weapons[id] = {
            name: String(row.name || '').slice(0, 60),
            class: String(row.class || '').slice(0, 40),
            parts
        };
    });
    favorites.forEach(id => {
        if (!weapons[id]) weapons[id] = { name: '', class: '', parts: {} };
    });
    return { favorites, selected: typeof src.selected === 'string' ? src.selected : '', weapons };
}

function gunsmithSaveIsEmpty(save) {
    const s = normalizeGunsmithSave(save);
    return !s.favorites.length && !Object.keys(s.weapons).some(id => Object.keys(s.weapons[id].parts || {}).length);
}

function readGunsmith() {
    if (window.appState && appState.wildlandsGunsmith && typeof appState.wildlandsGunsmith === 'object') {
        return normalizeGunsmithSave(appState.wildlandsGunsmith);
    }
    try { return normalizeGunsmithSave(JSON.parse(localStorage.getItem(gunsmithStorageKey()) || '{}')); }
    catch (e) { return normalizeGunsmithSave({}); }
}

function persistGunsmith(next) {
    const save = normalizeGunsmithSave(next);
    if (window.appState) appState.wildlandsGunsmith = save;
    try { localStorage.setItem(gunsmithStorageKey(), JSON.stringify(save)); } catch (e) {}
    const st = window.appState;
    if (!st || !st.currentUser || !firestore) return;
    const userKey = st.getUserKey && st.getUserKey();
    if (!userKey) return;
    const platform = normalizePlatformKey(st.platform);
    if (!platform) return;
    if (st._loadedKey !== st.saveKey()) return;
    const gameName = st.getCanonicalGameName ? st.getCanonicalGameName() : st.gameId;
    firestore.collection('user').doc(userKey).collection('platform').doc(platform).collection('game').doc(gameName)
        .set({ wildlandsGunsmith: save, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true })
        .catch(err => console.warn('[Gunsmith save]', err));
}

function gunsmithCollectibleOwned(group, id) {
    return !!(id && appState.collectibles && appState.collectibles[group] && appState.collectibles[group].items && appState.collectibles[group].items[id] && appState.collectibles[group].items[id].collected);
}

function listGunsmithWeapons(data) {
    const finder = (data && data.gun_upgrade_finder) || {};
    const aliases = finder.class_aliases || {};
    const byFamily = new Map();
    const add = (gun) => {
        if (!gun || !gun.name || isGenericWeaponName(gun.name)) return;
        const family = weaponFamilyKey(gun.name);
        if (!family) return;
        const cur = byFamily.get(family);
        if (!cur) {
            byFamily.set(family, gun);
            return;
        }
        const sources = [...(cur.sources || []), ...(gun.sources || [])];
        const seen = new Set();
        cur.sources = sources.filter(s => {
            const k = s.group + '|' + s.id;
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
        });
        if (!cur.case_id && gun.case_id) cur.case_id = gun.case_id;
        if (!cur.unlock && gun.unlock) cur.unlock = gun.unlock;
        if (cur.customizable !== false && gun.customizable === false) cur.customizable = false;
        if ((!cur.class || cur.class === 'Other') && gun.class) cur.class = gun.class;
        if (gun.case_id && !/^roster_/.test(cur.id)) cur.id = gun.id || cur.id;
        if (gun.name && gun.case_id) cur.name = gun.name;
    };

    listFinderGuns(data).forEach(g => add({
        id: g.case_id || g.id,
        name: g.name,
        class: g.class,
        case_id: g.case_id || '',
        unlock: g.unlock || '',
        customizable: g.customizable !== false,
        sources: g.case_id ? [{ group: 'weapons_by_province', id: g.case_id }] : []
    }));

    const pushCollectible = (group, classFrom) => {
        wildlandsCollectibleItems(group).forEach(it => {
            add({
                id: it.id,
                name: it.name,
                class: normalizeWeaponClass(classFrom(it), aliases) || 'Other',
                case_id: group === 'weapons_by_province' && /weapon case/i.test(it.tags || '') ? it.id : '',
                unlock: it.location || it.region || '',
                customizable: !/boss weapon/i.test(it.tags || ''),
                sources: [{ group, id: it.id }]
            });
        });
    };
    pushCollectible('weapons_by_province', it => it.category);
    pushCollectible('recommended_weapons', it => it.region);
    pushCollectible('dlc_weapons', it => it.region);

    return [...byFamily.values()].sort((a, b) => a.class.localeCompare(b.class) || a.name.localeCompare(b.name));
}

function gunsmithWeaponById(data, id) {
    if (!id) return null;
    return listGunsmithWeapons(data).find(g => g.id === id || g.case_id === id || (g.sources || []).some(s => s.id === id)) || null;
}

function gunsmithWeaponOwned(gun) {
    if (!gun) return false;
    if (/^starter$/i.test(gun.unlock || '')) return true;
    return (gun.sources || []).some(s => gunsmithCollectibleOwned(s.group, s.id));
}

function gunsmithPartName(part) {
    return String(part && part.name || '').replace(/^(Scope|Barrel|Stock|Trigger|Magazine|Underbarrel|Rail|Muzzle):\s*/i, '');
}

function gunsmithPartCases(data, gun, slot) {
    if (!gun || gun.customizable === false) return [];
    return compatibleAccessories(data, gun).filter(p => (p.category || '') === slot);
}

function gunsmithGroupedParts(data, gun, slot) {
    const groups = [];
    const byName = new Map();
    gunsmithPartCases(data, gun, slot).forEach(part => {
        const key = part.name || part.id;
        if (!byName.has(key)) {
            const row = { name: key, slot, cases: [], collected: false };
            byName.set(key, row);
            groups.push(row);
        }
        const row = byName.get(key);
        row.cases.push(part);
        if (part.collected) row.collected = true;
    });
    return groups;
}

function gunsmithPartCollected(data, partId) {
    if (!partId) return false;
    const items = wildlandsCollectibleItems('accessory_cases');
    const hit = items.find(p => p.id === partId);
    if (!hit) return gunsmithCollectibleOwned('accessory_cases', partId);
    return items.some(p => p.name === hit.name && p.collected);
}

function gunsmithBaseStats(data, gun) {
    const gs = (data && data.gunsmith_loadout) || {};
    const named = (gs.weapon_stats && gun && (gs.weapon_stats[gun.name] || gs.weapon_stats[String(gun.name || '').replace(/\s+/g, ' ')])) || null;
    const cls = (gs.class_base && gun && gs.class_base[gun.class]) || {};
    const stats = {};
    toArr(gs.stats).forEach(s => { stats[s.id] = Number((named && named[s.id] != null) ? named[s.id] : (cls[s.id] || 0)); });
    return stats;
}

function gunsmithPartDelta(data, partName) {
    const table = data && data.gunsmith_loadout && data.gunsmith_loadout.part_stats;
    return (table && partName && table[partName]) || {};
}

function gunsmithEquippedStats(data, gun, parts) {
    const stats = gunsmithBaseStats(data, gun);
    const items = wildlandsCollectibleItems('accessory_cases');
    Object.values(parts || {}).forEach(partId => {
        const hit = items.find(p => p.id === partId);
        const delta = gunsmithPartDelta(data, hit && hit.name);
        Object.keys(delta).forEach(k => { stats[k] = (stats[k] || 0) + Number(delta[k] || 0); });
    });
    const max = Number(data && data.gunsmith_loadout && data.gunsmith_loadout.stat_max) || 30;
    Object.keys(stats).forEach(k => { stats[k] = Math.max(0, Math.min(max + 6, Math.round(stats[k]))); });
    return stats;
}

function gunsmithStatBarsHtml(data, stats, base) {
    const gs = (data && data.gunsmith_loadout) || {};
    const max = Number(gs.stat_max) || 30;
    return toArr(gs.stats).map(s => {
        const val = Number(stats[s.id] || 0);
        const prev = base ? Number(base[s.id] || 0) : val;
        const delta = val - prev;
        const pct = Math.max(0, Math.min(100, Math.round(val / max * 100)));
        const dHtml = !base || !delta ? '' : `<span class="${delta > 0 ? 'gs-delta-pos' : 'gs-delta-neg'}">${delta > 0 ? '+' : ''}${delta}</span>`;
        return `<div class="gs-stat"><span>${escapeHtml(s.label)}</span><div class="gs-stat-bar"><span style="width:${pct}%"></span></div><span>${val}${dHtml ? ' ' + dHtml : ''}</span></div>`;
    }).join('');
}

function gunsmithHint(part) {
    const loc = String(part.location || '').replace(/📍.*$/, '').replace(/🔫[^·]*·\s*/, '').trim();
    return [part.region, loc, part.code].filter(Boolean).join(' · ');
}

function gunsmithLoadoutHtml(data) {
    const gs = data && data.gunsmith_loadout;
    if (!gs || !data.collectibles || !data.collectibles.accessory_cases) return '';
    return `
    <section class="category-section" id="gunsmithLoadoutSection">
        <div class="category-header" onclick="this.parentElement.classList.toggle('section-collapsed')"><h2>🛠️ ${escapeHtml(gs.title || 'My Weapons / Gunsmith Loadout')}</h2>${sectionHeaderToolsHtml()}</div>
        <div class="section-content">
            <p class="guide-tool-note">${escapeHtml(gs.note || '')}</p>
            <div id="gunsmithFavoriteCard"></div>
            <div class="my-loadout-tabs" id="gunsmithOwnedTabs">
                <button type="button" data-gs-owned="0" class="is-on">All Weapons</button>
                <button type="button" data-gs-owned="1">Owned / Found</button>
            </div>
            <div class="my-loadout-tabs" id="gunsmithClassTabs">
                <button type="button" data-gs-class="" class="is-on">All classes</button>
                ${GUNSMITH_CLASS_FILTERS.map(cls => `<button type="button" data-gs-class="${escapeHtml(cls)}">${escapeHtml(GUNSMITH_CLASS_SHORT[cls] || cls)}</button>`).join('')}
            </div>
            <div class="gs-toolbar">
                <input type="search" id="gunsmithSearch" placeholder="Search weapons" autocomplete="off">
            </div>
            <div class="gs-layout">
                <div class="gs-weapon-list" id="gunsmithWeaponList"></div>
                <div class="gs-detail" id="gunsmithDetail"><p class="guide-tool-note">Choose a weapon to open Gunsmith.</p></div>
            </div>
        </div>
    </section>`;
}

function gunsmithFavoriteCardHtml(data, save) {
    const favs = (save.favorites || []).map(id => gunsmithWeaponById(data, id)).filter(Boolean);
    if (!favs.length) return '';
    const gs = data.gunsmith_loadout || {};
    const labels = gs.slot_labels || {};
    const order = toArr(gs.slot_order);
    return `<div class="gs-fav-card" id="gunsmithFavoriteInner">
        <h3>★ Favorite Weapon${favs.length > 1 ? 's' : ''}</h3>
        ${favs.map(gun => {
            const row = (save.weapons && save.weapons[gun.id]) || { parts: {} };
            const parts = row.parts || {};
            const stats = gunsmithEquippedStats(data, gun, parts);
            const base = gunsmithBaseStats(data, gun);
            const slotHtml = order.map(slot => {
                const partId = parts[slot];
                if (!partId) return `<div class="gun-upgrade-meta">${escapeHtml(labels[slot] || slot)}: Stock / none</div>`;
                const item = wildlandsCollectibleItems('accessory_cases').find(p => p.id === partId);
                const found = gunsmithPartCollected(data, partId);
                return `<div class="${found ? 'gs-found' : 'gs-need'}">${escapeHtml(labels[slot] || slot)}: ${escapeHtml(item ? gunsmithPartName(item) : partId)}${found ? ' · Found' : ' · Still need this part'}</div>`;
            }).join('');
            return `<div class="gs-fav-weapon">
                <div class="gs-detail-head"><b>${escapeHtml(gun.name)}</b><span class="gun-upgrade-meta">${escapeHtml(gun.class)}</span>
                <button type="button" class="gs-star is-on" data-gs-fav="${escapeHtml(gun.id)}" aria-label="Unfavorite ${escapeHtml(gun.name)}">★</button></div>
                ${slotHtml}
                ${gunsmithStatBarsHtml(data, stats, base)}
            </div>`;
        }).join('')}
    </div>`;
}

function gunsmithDetailHtml(data, gun, save) {
    if (!gun) return '<p class="guide-tool-note">Choose a weapon to open Gunsmith.</p>';
    const gs = data.gunsmith_loadout || {};
    const labels = gs.slot_labels || {};
    const order = toArr(gs.slot_order);
    const row = (save.weapons && save.weapons[gun.id]) || { parts: {} };
    const parts = row.parts || {};
    const fav = (save.favorites || []).includes(gun.id);
    const owned = gunsmithWeaponOwned(gun);
    const stats = gunsmithEquippedStats(data, gun, parts);
    const base = gunsmithBaseStats(data, gun);
    const caseId = gun.case_id || '';
    const slots = gun.customizable === false
        ? `<p class="fixed-attach-note">${escapeHtml(gun.name)} uses fixed attachments, so Gunsmith parts do not change this variant.</p>`
        : order.map(slot => {
            const groups = gunsmithGroupedParts(data, gun, slot);
            if (!groups.length) {
                return `<div class="gs-slot"><div class="gun-slot">${escapeHtml(labels[slot] || slot)}</div><p class="guide-tool-note">${slot === 'Trigger' ? 'Wildlands Trigger parts are not tracked as Accessory Cases.' : 'No Accessory Cases for this slot on this weapon class.'}</p></div>`;
            }
            const equipped = parts[slot] || '';
            const noneOn = !equipped;
            return `<div class="gs-slot"><div class="gun-slot">${escapeHtml(labels[slot] || slot)}</div>
                <button type="button" class="gs-part${noneOn ? ' is-on' : ''}" data-gs-equip="${escapeHtml(gun.id)}" data-gs-slot="${escapeHtml(slot)}" data-gs-part="">
                    <span>None / stock</span>
                </button>
                ${groups.map(g => {
                    const pick = g.cases.find(c => c.collected) || g.cases[0];
                    const on = equipped && g.cases.some(c => c.id === equipped);
                    const delta = gunsmithPartDelta(data, g.name);
                    const deltaTxt = Object.keys(delta).filter(k => delta[k]).map(k => {
                        const label = (toArr(gs.stats).find(s => s.id === k) || {}).label || k;
                        return `${delta[k] > 0 ? '+' : ''}${delta[k]} ${label}`;
                    }).join(' · ');
                    const needHint = g.collected ? '' : g.cases.map(gunsmithHint).filter(Boolean).slice(0, 2).join(' | ');
                    return `<div class="gs-part${on ? ' is-on' : ''}${g.collected ? ' is-got' : ''}">
                        <button type="button" class="gs-part" style="border:0;background:transparent;padding:0;flex:1;min-height:44px" data-gs-equip="${escapeHtml(gun.id)}" data-gs-slot="${escapeHtml(slot)}" data-gs-part="${escapeHtml(pick.id)}">
                            <span class="gun-upgrade-check">${g.collected ? '✓' : '☐'}</span>
                            <span><b>${escapeHtml(gunsmithPartName({ name: g.name }))}</b>
                            <div class="${g.collected ? 'gs-found' : 'gs-need'}">${g.collected ? 'Found' : 'Still need'} · ${g.cases.length} case${g.cases.length === 1 ? '' : 's'}</div>
                            ${deltaTxt ? `<div class="gun-upgrade-meta">${escapeHtml(deltaTxt)}</div>` : ''}
                            ${needHint ? `<div class="gs-need">${escapeHtml(needHint)}</div>` : ''}</span>
                        </button>
                        <span class="gs-part-actions">${g.cases.slice(0, 3).map(c => `<button type="button" data-gs-jump="${escapeHtml(c.id)}">${escapeHtml(c.code || c.region || 'Case')}</button>`).join('')}</span>
                    </div>`;
                }).join('')}
            </div>`;
        }).join('');
    return `<div class="gs-detail-head">
            <h3>${owned ? '✓ ' : ''}${escapeHtml(gun.name)}</h3>
            <span class="gun-upgrade-meta">${escapeHtml(gun.class)}${owned ? ' · Owned / Found' : ' · Not marked found yet'}</span>
            <button type="button" class="gs-star${fav ? ' is-on' : ''}" data-gs-fav="${escapeHtml(gun.id)}" aria-label="${fav ? 'Unfavorite' : 'Favorite'} ${escapeHtml(gun.name)}">${fav ? '★' : '☆'}</button>
        </div>
        ${caseId ? `<button type="button" class="uni-search-btn" onclick="jumpToCollectibleCard('weapons_by_province','${escapeHtml(caseId)}')">Jump to Weapon Case</button>` : ''}
        <div class="gun-slot">Loadout stats</div>
        ${gunsmithStatBarsHtml(data, stats, base)}
        ${slots}`;
}

function filteredGunsmithWeapons(data) {
    const q = gunsmithSearch.trim().toLowerCase();
    return listGunsmithWeapons(data).filter(g => {
        if (gunsmithOwnedOnly && !gunsmithWeaponOwned(g)) return false;
        if (gunsmithClassFilter && g.class !== gunsmithClassFilter) return false;
        if (q && !`${g.name} ${g.class} ${g.unlock || ''}`.toLowerCase().includes(q)) return false;
        return true;
    });
}

function renderGunsmithLoadout() {
    const section = document.getElementById('gunsmithLoadoutSection');
    if (!section) return;
    const data = appState.gameData || {};
    const save = readGunsmith();
    if (!gunsmithSelectedId) gunsmithSelectedId = save.selected || (save.favorites && save.favorites[0]) || '';
    const favHost = document.getElementById('gunsmithFavoriteCard');
    if (favHost) favHost.innerHTML = gunsmithFavoriteCardHtml(data, save);
    document.querySelectorAll('#gunsmithOwnedTabs [data-gs-owned]').forEach(btn => {
        btn.classList.toggle('is-on', (btn.getAttribute('data-gs-owned') === '1') === gunsmithOwnedOnly);
    });
    document.querySelectorAll('#gunsmithClassTabs [data-gs-class]').forEach(btn => {
        btn.classList.toggle('is-on', (btn.getAttribute('data-gs-class') || '') === gunsmithClassFilter);
    });
    const list = document.getElementById('gunsmithWeaponList');
    const guns = filteredGunsmithWeapons(data);
    if (list) {
        list.innerHTML = guns.length ? guns.map(g => {
            const owned = gunsmithWeaponOwned(g);
            const fav = (save.favorites || []).includes(g.id);
            return `<button type="button" class="gs-weapon-btn${g.id === gunsmithSelectedId ? ' is-on' : ''}${owned ? ' is-owned' : ''}" data-gs-pick="${escapeHtml(g.id)}">
                <span>${fav ? '★ ' : ''}${escapeHtml(g.name)}</span>
                <span class="gun-upgrade-meta">${escapeHtml(GUNSMITH_CLASS_SHORT[g.class] || g.class)}</span>
                <span class="gs-owned">${owned ? 'Owned' : ''}</span>
            </button>`;
        }).join('') : '<p class="guide-tool-note" style="padding:10px">No weapons match that filter.</p>';
    }
    const detail = document.getElementById('gunsmithDetail');
    if (detail) detail.innerHTML = gunsmithDetailHtml(data, gunsmithWeaponById(data, gunsmithSelectedId), save);
}

function rememberGunsmithWeapon(save, gun) {
    if (!gun) return save;
    save.weapons[gun.id] = save.weapons[gun.id] || { name: gun.name, class: gun.class, parts: {} };
    save.weapons[gun.id].name = gun.name;
    save.weapons[gun.id].class = gun.class;
    save.weapons[gun.id].parts = save.weapons[gun.id].parts || {};
    return save;
}

function setupGunsmithLoadout() {
    const section = document.getElementById('gunsmithLoadoutSection');
    if (!section) return;
    const save = readGunsmith();
    gunsmithSelectedId = save.selected || gunsmithSelectedId || '';
    const search = document.getElementById('gunsmithSearch');
    if (search) search.oninput = () => { gunsmithSearch = search.value || ''; renderGunsmithLoadout(); };
    section.onclick = (e) => {
        const ownedBtn = e.target.closest('[data-gs-owned]');
        if (ownedBtn) { gunsmithOwnedOnly = ownedBtn.getAttribute('data-gs-owned') === '1'; renderGunsmithLoadout(); return; }
        const classBtn = e.target.closest('[data-gs-class]');
        if (classBtn) { gunsmithClassFilter = classBtn.getAttribute('data-gs-class') || ''; renderGunsmithLoadout(); return; }
        const pick = e.target.closest('[data-gs-pick]');
        if (pick) {
            gunsmithSelectedId = pick.getAttribute('data-gs-pick') || '';
            const next = readGunsmith();
            next.selected = gunsmithSelectedId;
            if (window.appState) appState.wildlandsGunsmith = next;
            try { localStorage.setItem(gunsmithStorageKey(), JSON.stringify(next)); } catch (err) {}
            renderGunsmithLoadout();
            return;
        }
        const favBtn = e.target.closest('[data-gs-fav]');
        if (favBtn) {
            const id = favBtn.getAttribute('data-gs-fav');
            const gun = gunsmithWeaponById(appState.gameData, id);
            const next = readGunsmith();
            rememberGunsmithWeapon(next, gun);
            if (next.favorites.includes(id)) next.favorites = next.favorites.filter(x => x !== id);
            else next.favorites = next.favorites.concat([id]).slice(0, 8);
            if (!next.favorites.includes(id) && next.weapons[id] && !Object.keys(next.weapons[id].parts || {}).length) delete next.weapons[id];
            persistGunsmith(next);
            renderGunsmithLoadout();
            return;
        }
        const jump = e.target.closest('[data-gs-jump]');
        if (jump) { jumpToCollectibleCard('accessory_cases', jump.getAttribute('data-gs-jump')); return; }
        const equip = e.target.closest('[data-gs-equip]');
        if (equip) {
            const id = equip.getAttribute('data-gs-equip');
            const slot = equip.getAttribute('data-gs-slot');
            const partId = equip.getAttribute('data-gs-part') || '';
            const gun = gunsmithWeaponById(appState.gameData, id);
            const next = readGunsmith();
            rememberGunsmithWeapon(next, gun);
            if (partId) next.weapons[id].parts[slot] = partId;
            else delete next.weapons[id].parts[slot];
            if (!next.favorites.includes(id) && !Object.keys(next.weapons[id].parts).length) delete next.weapons[id];
            persistGunsmith(next);
            renderGunsmithLoadout();
        }
    };
    renderGunsmithLoadout();
}

function refreshGunsmithLoadout() {
    if (!document.getElementById('gunsmithLoadoutSection')) return;
    renderGunsmithLoadout();
}

function addWeaponUpgradeButtons() {
    document.querySelectorAll('#section-container .game-item-card[data-group="weapons_by_province"]').forEach(card => {
        if (card.querySelector('.gun-upgrade-btn')) return;
        const id = card.getAttribute('data-id');
        const it = appState.collectibles.weapons_by_province?.items?.[id];
        if (!it || !/weapon case/i.test(it.tags || '')) return;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'gun-upgrade-btn';
        b.textContent = 'Find upgrades';
        b.onclick = (e) => { e.stopPropagation(); openGunUpgradeFinder(id); };
        card.appendChild(b);
    });
}

function recommendedLoadoutsHtml(data) {
    const lo = data && data.recommended_loadouts;
    const builds = toArr(lo && lo.builds).filter(b => b && b.name);
    if (!builds.length) return '';
    return `
    <section class="category-section section-collapsed" id="recommendedLoadoutsSection">
        <div class="category-header" onclick="this.parentElement.classList.toggle('section-collapsed')"><h2>🎯 ${escapeHtml(lo.title || 'Recommended Loadouts')}</h2>${sectionHeaderToolsHtml()}</div>
        <div class="section-content">
            <p class="guide-tool-note">${escapeHtml(lo.note || '')}</p>
            <div id="recommendedLoadoutsBody">${builds.map(loadoutBuildHtml).join('')}</div>
        </div>
    </section>`;
}

function loadoutGunCollected(data, name) {
    const gun = findGunByName(data, name);
    const caseId = gun && (gun.case_id || (gun.collectible ? gun.id : ''));
    if (!caseId) return false;
    return !!(appState.collectibles.weapons_by_province?.items?.[caseId]?.collected);
}

function loadoutBuildHtml(build) {
    const slots = toArr(build.slots).map(slot => {
            const rows = toArr(slot.options).map(opt => {
            const finderName = opt.finder_gun || opt.name;
            const caseGun = findGunByName(appState.gameData, opt.name);
            const finderGun = findGunByName(appState.gameData, finderName);
            const accessory = wildlandsCollectibleItems('accessory_cases').find(a => normalizeGunName(a.name).includes(normalizeGunName(opt.name)));
            const collected = loadoutGunCollected(appState.gameData, opt.name) || !!(accessory && accessory.collected);
            const upgrades = toArr(opt.upgrades).join(', ');
            return `<div class="loadout-gun-row${collected ? ' is-got' : ''}">
                <span class="gun-upgrade-check">${collected ? '✓' : '☐'}</span>
                <span><b>${escapeHtml(opt.name)}</b>${opt.note ? ` <span class="gun-upgrade-meta">${escapeHtml(opt.note)}</span>` : ''}${upgrades ? `<div class="gun-upgrade-meta">Upgrades: ${escapeHtml(upgrades)}</div>` : ''}</span>
                <span class="loadout-actions">
                    ${caseGun && (caseGun.case_id || caseGun.collectible) ? `<button type="button" onclick="jumpToCollectibleCard('weapons_by_province','${escapeHtml(caseGun.case_id || caseGun.id)}')">Weapon Case</button>` : ''}
                    ${accessory ? `<button type="button" onclick="jumpToCollectibleCard('accessory_cases','${escapeHtml(accessory.id)}')">Accessory Case</button>` : ''}
                    ${finderGun ? `<button type="button" onclick="openGunUpgradeFinder('${escapeHtml(finderGun.id)}')">Compatible attachments</button>` : ''}
                </span>
            </div>`;
        }).join('');
        return `<div class="loadout-role">${escapeHtml(slot.role || 'Weapon')}</div>${rows}`;
    }).join('');
    return `<div class="loadout-build"><h3>${escapeHtml(build.name)}</h3>${build.summary ? `<p class="guide-tool-note">${escapeHtml(build.summary)}</p>` : ''}${slots}${build.gadgets ? `<p class="guide-tool-note"><b>Gadgets:</b> ${escapeHtml(build.gadgets)}</p>` : ''}</div>`;
}

function refreshRecommendedLoadouts() {
    const host = document.getElementById('recommendedLoadoutsBody');
    const lo = appState.gameData && appState.gameData.recommended_loadouts;
    if (!host || !lo) return;
    host.innerHTML = toArr(lo.builds).filter(b => b && b.name).map(loadoutBuildHtml).join('');
}

function pcSettingsHtml(data) {
    const pc = data && data.pc_settings;
    if (!pc) return '';
    const list = (items) => `<ul class="pc-settings-list">${toArr(items).map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul>`;
    return `
    <section class="category-section section-collapsed" id="pcSettingsSection">
        <div class="category-header" onclick="this.parentElement.classList.toggle('section-collapsed')"><h2>🖥️ ${escapeHtml(pc.title || 'PC Settings & Specs')}</h2>${sectionHeaderToolsHtml()}</div>
        <div class="section-content">
            <p class="guide-tool-note">${escapeHtml(pc.note || '')}</p>
            <div class="gun-slot">Smooth FPS setup</div>
            ${list(pc.fps_setup)}
            <div class="gun-slot">Controls, audio, and HUD</div>
            ${list(pc.controls_audio_hud)}
            <div class="gun-slot">${escapeHtml(pc.specs_title || 'Recommended specs')}</div>
            ${list(pc.specs)}
            ${sourcesLineHtml(pc.sources)}
        </div>
    </section>`;
}

function surfacePcSettingsPanel() {
    const section = document.getElementById('pcSettingsSection');
    if (!section) return;
    const plat = (appState && appState.platform) || '';
    if (plat === 'pc' || plat === 'steam') section.classList.remove('section-collapsed');
}

function applyGameSeo(data) {
    const title = (data && (data.game || data.title)) || 'Game Companion';
    let collectibles = 0;
    const groups = (data && data.collectibles) || {};
    Object.values(groups).forEach(g => {
        const items = g && g.items ? (Array.isArray(g.items) ? g.items : Object.values(g.items)) : [];
        collectibles += items.length;
    });
    const playtimeText = playtimeSummaryText(data && data.playtime);
    const desc = `${title} collectible tracker${collectibles ? ` with ${collectibles} items` : ''}. Filter by province and category, search coordinates, and open map pins with location guides.${playtimeText ? ` ${playtimeText}` : ''}`;
    const url = `https://entertainment-71888.web.app/games/all?game=${encodeURIComponent(CURRENT_GAME_KEY)}`;
    const set = (id, attr, value) => { const el = document.getElementById(id); if (el) el.setAttribute(attr, value); };
    const pageTitle = document.getElementById('pageHeaderTitle');
    if (pageTitle) pageTitle.textContent = `${title} Collectibles & Tracker | Werewolf Project`;
    document.title = `${title} Collectibles & Tracker | Werewolf Project`;
    set('metaDescription', 'content', desc);
    set('canonicalLink', 'href', url);
    set('ogTitle', 'content', `${title} Collectibles & Tracker`);
    set('ogDescription', 'content', desc);
    set('ogUrl', 'content', url);
    set('twitterTitle', 'content', `${title} Collectibles & Tracker`);
    set('twitterDescription', 'content', desc);
    const faq = [
        { '@type': 'Question', name: 'How do I track collectibles on this site?', acceptedAnswer: { '@type': 'Answer', text: 'Open a game tracker, tick each collectible, and filter by province or category. Guests save on this device; Google sign-in syncs across devices.' } },
        { '@type': 'Question', name: 'Which game has an interactive map?', acceptedAnswer: { '@type': 'Answer', text: 'Ghost Recon Wildlands has an interactive map. Cards with coordinates include a Show on map button.' } }
    ];
    if (playtimeText) {
        faq.push({
            '@type': 'Question',
            name: `How long does ${title} take to beat?`,
            acceptedAnswer: { '@type': 'Answer', text: playtimeText }
        });
    }
    const loadouts = toArr(data && data.recommended_loadouts && data.recommended_loadouts.builds).filter(b => b && b.name);
    if (loadouts.length) {
        faq.push({
            '@type': 'Question',
            name: `What are good ${title} loadouts?`,
            acceptedAnswer: { '@type': 'Answer', text: loadouts.map(b => `${b.name}: ${b.summary || ''}`).join(' ') }
        });
    }
    if (data && data.pc_settings) {
        const pc = data.pc_settings;
        faq.push({
            '@type': 'Question',
            name: `What PC settings work well for ${title}?`,
            acceptedAnswer: { '@type': 'Answer', text: [...toArr(pc.fps_setup), ...toArr(pc.specs)].join(' ') }
        });
    }
    const ld = document.getElementById('gameJsonLd');
    if (ld) {
        ld.textContent = JSON.stringify({
            '@context': 'https://schema.org',
            '@graph': [
                { '@type': 'WebSite', name: 'Werewolf Project', url: 'https://entertainment-71888.web.app/' },
                { '@type': 'WebApplication', name: `${title} Tracker`, url, applicationCategory: 'GameApplication', operatingSystem: 'Web', description: desc },
                { '@type': 'VideoGame', name: title, url, description: desc, gameItem: collectibles ? `${collectibles} tracked collectibles` : undefined },
                { '@type': 'FAQPage', mainEntity: faq },
                { '@type': 'HowTo', name: `Track ${title} collectibles`, step: [
                    { '@type': 'HowToStep', text: 'Open the game tracker and pick the title from the dropdown.' },
                    { '@type': 'HowToStep', text: 'Filter by province or category, or hide completed items.' },
                    { '@type': 'HowToStep', text: 'Tick each collectible. Guests save on this device; sign in to sync.' }
                ] }
            ]
        });
    }
}

function guestProgressKey(st) {
    return `guest_progress_${st.gameId}_${st.platform}`;
}

function mergeGuestProgressIntoState(st, cloudWasEmpty) {
    let raw = null;
    try { raw = localStorage.getItem(guestProgressKey(st)); } catch (e) { return false; }
    if (!raw) return false;
    let guest;
    try { guest = JSON.parse(raw); } catch (e) { return false; }
    if (!guest || typeof guest !== 'object') return false;
    if (guest.platform && normalizePlatformKey(guest.platform) && normalizePlatformKey(guest.platform) !== normalizePlatformKey(st.platform)) return false;
    let changed = false;
    if (cloudWasEmpty) {
        st.applyPayload(guest);
        changed = true;
    } else {
        Object.entries(guest.collectibles || {}).forEach(([g, grp]) => {
            Object.entries((grp && grp.items) || {}).forEach(([id, it]) => {
                const cur = st.collectibles[g] && st.collectibles[g].items && st.collectibles[g].items[id];
                if (!cur || !it) return;
                if (it.collected && !cur.collected) { cur.collected = true; changed = true; }
                const lvl = Number(it.level);
                if (Number.isFinite(lvl) && lvl > (Number(cur.level) || 0)) { cur.level = lvl; changed = true; }
                if (it.bonusEarned && !cur.bonusEarned) { cur.bonusEarned = true; changed = true; }
            });
        });
        if (applyLegacyCollectibleProgress(st, guest)) changed = true;
        try {
            const guestGs = normalizeGunsmithSave(JSON.parse(localStorage.getItem(gunsmithStorageKey()) || '{}'));
            if (!gunsmithSaveIsEmpty(guestGs) && gunsmithSaveIsEmpty(st.wildlandsGunsmith)) {
                st.wildlandsGunsmith = guestGs;
                persistGunsmith(guestGs);
                changed = true;
            }
        } catch (e) {}
        Object.entries(guest.missions || {}).forEach(([id, m]) => {
            if (m && m.completed && st.missions[id] && !st.missions[id].completed) { st.missions[id].completed = true; changed = true; }
        });
        Object.entries(guest.trophies || {}).forEach(([id, t]) => {
            if (t && t.earned && st.trophies[id] && !st.trophies[id].earned) { st.trophies[id].earned = true; changed = true; }
        });
        Object.entries(guest.medals || {}).forEach(([id, m]) => {
            if (m && m.earned && st.medals[id] && !st.medals[id].earned) { st.medals[id].earned = true; changed = true; }
        });
    }
    try { localStorage.removeItem(guestProgressKey(st)); } catch (e) {}
    if (changed) st.applyStateToUI();
    return changed;
}

function refreshGuestBanner() {
    const banner = document.getElementById('guestSyncBanner');
    if (!banner) return;
    banner.hidden = !!(window.appState && window.appState.currentUser);
}

async function userHasSharedSquadNpsso(emailKey, uData) {
    const tag = String((uData && (uData.psn_username || uData.psn_online_id)) || '').trim().toLowerCase();
    if (CORE_SQUAD_TAGS.includes(tag)) return true;
    if (CORE_SQUAD_EMAIL_BITS.some(bit => String(emailKey || '').toLowerCase().includes(bit))) return true;
    try {
        const friends = (await rtdb.ref(`/users/${emailKey}/friends`).once('value')).val() || {};
        for (const [fKey, fObj] of Object.entries(friends)) {
            const code = (fObj && fObj.friend_code) || fKey;
            let userKey = null;
            try {
                const raw = (await rtdb.ref(`/accounts/friend_codes/${code}`).once('value')).val();
                userKey = await ownerKeyOfCode(raw, code, async (pth) => (await rtdb.ref('/' + pth).once('value')).val());
            } catch (e) {}
            if (!userKey) continue;
            const profile = (await rtdb.ref(`/users/${userKey}`).once('value')).val() || {};
            const fTag = String(profile.psn_username || (fObj && fObj.psn_username) || '').trim().toLowerCase();
            if (CORE_SQUAD_TAGS.includes(fTag) || CORE_SQUAD_EMAIL_BITS.some(bit => String(userKey).toLowerCase().includes(bit))) return true;
        }
    } catch (e) {}
    return false;
}

async function refreshPsnAutoJumpEligibility() {
    const st = window.appState;
    st.psnAutoJumpOk = false;
    if (!st.currentUser || !st.currentUser.email || st.platform !== 'ps' || !rtdb) {
        stopLiveGameFollow();
        stopSteamFollow();
        refreshLiveFollowButton();
        return false;
    }
    const emailKey = st.currentUser.email.replace(/@/g, '_at_').replace(/\./g, '_');
    let uData = {};
    try { uData = (await rtdb.ref(`/users/${emailKey}`).once('value')).val() || {}; } catch (e) {}
    const psnId = String(uData.psn_account_id || uData.psn_username || st.psnGamertag || '').trim();
    let ownNpsso = '';
    try { ownNpsso = String((await rtdb.ref(`/user_secrets/${emailKey}/psn_npsso`).once('value')).val() || '').trim(); } catch (e) {}
    const hasOwn = !!(psnId && /^[A-Za-z0-9]{64}$/.test(ownNpsso));
    const shared = !!(psnId && await userHasSharedSquadNpsso(emailKey, uData));
    st.psnAutoJumpOk = hasOwn || shared;
    if (!st.psnAutoJumpOk) {
        stopLiveGameFollow();
        stopSteamFollow();
    }
    refreshLiveFollowButton();
    return st.psnAutoJumpOk;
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
    if (!window.appState || !window.appState.psnAutoJumpOk || window.appState.platform !== 'ps') return;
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
    if (plat && plat !== appState.platform) {                         // set the platform first so the game loads the right save once
        cancelPendingSaves(appState);
        stopLiveSync();
        appState.resetProgressState();
        appState.platform = plat;
        const sel = document.getElementById('platformSelector') || document.getElementById('platformSelect'); if (sel) sel.value = plat;
        const nameEl = document.getElementById('resistance-name');
        if (nameEl) nameEl.innerText = `${appState.currentUser ? appState.activeUser.toUpperCase() : 'GUEST'} [${plat.toUpperCase()}]`;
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
    let id = String(raw || '').trim().replace(/\/+$/, '').split('/').pop();
    if (id && !/^7656119\d{10}$/.test(id)) {
        try { const v = (await rtdb.ref('/platforms/steam_vanity/' + id.toLowerCase().replace(/[.$#\[\]\/]/g, '_')).once('value')).val(); id = typeof v === 'string' ? v : ''; } catch (e) { id = ''; }
    }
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
    if (!window.appState || !window.appState.psnAutoJumpOk || window.appState.platform !== 'ps') { stopLiveGameFollow(); return; }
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
            await ensureGamePlaytime(data);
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
                await ensureGamePlaytime(data);
                appState.hydrateFromRawJson(data);
                appState.updateStatus(`[Connected] Authoritative ledger active for /games/${gameKey}`);
                renderUniversalCompanion(data);
                await appState.loadProgress();
                watchGameData(gameKey, data && data._meta);
                applyPsnTrophyIcons();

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
    refreshGuestBanner();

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
    const guestSignInBtn = document.getElementById('guestSignInBtn');
    refreshGuestBanner();

    if (authBtn && authModal) authBtn.addEventListener('click', () => authModal.classList.remove('hidden'));
    if (guestSignInBtn && authModal) guestSignInBtn.addEventListener('click', () => authModal.classList.remove('hidden'));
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
                refreshGuestBanner();
                const badge = document.getElementById('userProfileBadge');
                const avatar = document.getElementById('headerUserAvatar');
                const nameBadge = document.getElementById('userDisplayName');
                if (badge) badge.classList.remove('hidden');
                if (avatar && user.photoURL) avatar.src = user.photoURL;
                if (nameBadge) nameBadge.innerText = appState.activeUser;
                if (authModal) authModal.classList.add('hidden');

                const emailKey = user.email.replace(/@/g, '_at_').replace(/\./g, '_');
                try {
                    stopOwnProfileWatch();
                    const uData = await new Promise((resolve) => {
                        let settled = false;
                        ownProfileRef = rtdb.ref(`/users/${emailKey}`);
                        ownProfileCb = (snap) => {
                            const live = snap.val() || {};
                            applyOwnIdentity(live, user);
                            if (!settled) { settled = true; resolve(live); }
                            else {
                                appState.myFriendCode = live.friend_code || appState.myFriendCode;
                                appState.psnGamertag = live.psn_username || appState.psnGamertag;
                                appState.steamId = live.steam_id || appState.steamId;
                            }
                        };
                        ownProfileRef.on('value', ownProfileCb, () => { if (!settled) { settled = true; resolve({}); } });
                    });
                    appState.myFriendCode = uData.friend_code || null;
                    appState.psnGamertag = uData.psn_username || null;
                    appState.steamId = uData.steam_id || null;
                    applyOwnIdentity(uData, user);
                    // Older accounts have a friend code but no /friend_codes lookup entry, so friends cannot add them. Repair it.
                    if (appState.myFriendCode) {
                        try {
                            const fcRef = rtdb.ref(`/accounts/friend_codes/${appState.myFriendCode}`);
                            if (!(await fcRef.once('value')).exists()) await fcRef.set(emailKey);
                        } catch (e) { console.warn('[friend code repair]', e && e.message); }
                    }

                    const codeDisplay = document.getElementById('myFriendCodeDisplay');
                    if (codeDisplay && appState.myFriendCode) codeDisplay.innerText = appState.myFriendCode;

                    if (uData.primary_platform) {
                        await appState.switchPlatform(uData.primary_platform, false);
                    }
                } catch (e) { console.warn('[Profile load]', e && e.message); }
                if (!appState.myFriendCode) appState.updateStatus("Couldn't load your friend code, so progress can't load or save yet. Refresh to retry.");

                // Auto-jump only for signed-in PlayStation users who have a PSN ID plus their own
                // NPSSO, or who share squad NPSSO with Kevin's linked friends (and vice versa).
                const canJump = await refreshPsnAutoJumpEligibility();
                if (canJump) startLiveGameFollow(appState.psnGamertag).catch(e => console.warn('[Live game follow]', e));

                if (appState.gameData) {
                    await appState.loadProgress();
                    await appState.syncFriendsProgress();
                    if (appState.platform === 'ps' && appState.psnGamertag) {
                        await autoCheckUserPsnTrophies();
                    }
                }
            } else {
                stopOwnProfileWatch();
                stopFriendProfileWatches();
                appState.currentUser = null;
                appState.myFriendCode = null;
                try { localStorage.removeItem('ww_user_avatar'); localStorage.removeItem('ww_user_name'); window.dispatchEvent(new Event('ww-avatar')); } catch (e) {}
                appState.psnGamertag = null;
                appState.steamId = null;
                appState.psnAutoJumpOk = false;
                stopLiveGameFollow();
                stopSteamFollow();
                refreshGuestBanner();

                const nameEl = document.getElementById('resistance-name');
                if (nameEl) nameEl.innerText = `GUEST [${appState.platform.toUpperCase()}]`;

                if (authBtn) authBtn.classList.remove('hidden');
                const badge = document.getElementById('userProfileBadge');
                if (badge) badge.classList.add('hidden');

                if (appState.gameData) await appState.loadProgress();
            }
        });
    }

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
