/* StreamElements custom widget - JS panel (PlayStation overlay)
       Settings come from the Fields panel (left side of the editor); see onWidgetLoad at the bottom. */

    // Values the Fields panel can change. Defaults match the standalone overlay.
    const SETTINGS = { forceMode: '', holiday: 'auto', testAlerts: false, alertFirstChat: true };

    const APP_CONFIG = {
        twitchUser: "werewolf3788", 
        dbUser: "Werewolf3788",
        timezone: "America/New_York",
        friends: ['phoenix_darkfire', 'raymystyro', 'terrdog420', 'mjolnirgaming'],
        firebasePrimary: {
            apiKey: "AIzaSyDeuNBGHcwU4rFyOcsfGxLHjmEdpADacmc",
            authDomain: "entertainment-71888.firebaseapp.com",
            databaseURL: "https://entertainment-71888-default-rtdb.firebaseio.com",
            projectId: "entertainment-71888",
            storageBucket: "entertainment-71888.firebasestorage.app",
            messagingSenderId: "660524340277",
            appId: "1:660524340277:web:ef8f4ed04fa985a4f88d7c",
            measurementId: "G-JDNSLD3GFE"
        },
        /* Dedicated FS25 Firebase RTDB Project Instance */
        firebaseFS25: {
            databaseURL: "https://fs25-a3563-default-rtdb.firebaseio.com",
            projectId: "fs25-a3563"
        },
        cotwOrder: [
            { id: 'greatone', icon: '🔴', name: 'Great One' },
            { id: 'diamond', icon: '💎', name: 'Diamond' },
            { id: 'albino', icon: '🤍', name: 'Albino' },
            { id: 'gold', icon: '🥇', name: 'Gold' },
            { id: 'silver', icon: '🥈', name: 'Silver' },
            { id: 'bronze', icon: '🥉', name: 'Bronze' }
        ]
    };

    // Line 527: Master dataset of Sniper Elite 5 collectibles
    const SE5_MASTER_ITEMS = [
        // M1
        { id: 'm1_pl1', m: 1, type: 'pl' }, { id: 'm1_pl2', m: 1, type: 'pl' }, { id: 'm1_pl3', m: 1, type: 'pl' }, { id: 'm1_pl4', m: 1, type: 'pl' }, { id: 'm1_pl5', m: 1, type: 'pl' }, { id: 'm1_pl6', m: 1, type: 'pl' },
        { id: 'm1_cd1', m: 1, type: 'cd' }, { id: 'm1_cd2', m: 1, type: 'cd' }, { id: 'm1_cd3', m: 1, type: 'cd' }, { id: 'm1_cd4', m: 1, type: 'cd' },
        { id: 'm1_hi1', m: 1, type: 'hi' }, { id: 'm1_hi2', m: 1, type: 'hi' }, { id: 'm1_hi3', m: 1, type: 'hi' },
        { id: 'm1_se1', m: 1, type: 'se' }, { id: 'm1_se2', m: 1, type: 'se' }, { id: 'm1_se3', m: 1, type: 'se' },
        { id: 'm1_wb1', m: 1, type: 'wb' }, { id: 'm1_wb2', m: 1, type: 'wb' }, { id: 'm1_wb3', m: 1, type: 'wb' },
        // M2
        { id: 'm2_pl1', m: 2, type: 'pl' }, { id: 'm2_pl2', m: 2, type: 'pl' }, { id: 'm2_pl3', m: 2, type: 'pl' }, { id: 'm2_pl4', m: 2, type: 'pl' },
        { id: 'm2_cd1', m: 2, type: 'cd' }, { id: 'm2_cd2', m: 2, type: 'cd' }, { id: 'm2_cd3', m: 2, type: 'cd' }, { id: 'm2_cd4', m: 2, type: 'cd' }, { id: 'm2_cd5', m: 2, type: 'cd' }, { id: 'm2_cd6', m: 2, type: 'cd' },
        { id: 'm2_hi1', m: 2, type: 'hi' }, { id: 'm2_hi2', m: 2, type: 'hi' }, { id: 'm2_hi3', m: 2, type: 'hi' },
        { id: 'm2_se1', m: 2, type: 'se' }, { id: 'm2_se2', m: 2, type: 'se' }, { id: 'm2_se3', m: 2, type: 'se' },
        { id: 'm2_wb1', m: 2, type: 'wb' }, { id: 'm2_wb2', m: 2, type: 'wb' }, { id: 'm2_wb3', m: 2, type: 'wb' },
        // M3
        { id: 'm3_pl1', m: 3, type: 'pl' }, { id: 'm3_pl2', m: 3, type: 'pl' }, { id: 'm3_pl3', m: 3, type: 'pl' }, { id: 'm3_pl4', m: 3, type: 'pl' }, { id: 'm3_pl5', m: 3, type: 'pl' },
        { id: 'm3_cd1', m: 3, type: 'cd' }, { id: 'm3_cd2', m: 3, type: 'cd' }, { id: 'm3_cd3', m: 3, type: 'cd' }, { id: 'm3_cd4', m: 3, type: 'cd' }, { id: 'm3_cd5', m: 3, type: 'cd' },
        { id: 'm3_hi1', m: 3, type: 'hi' }, { id: 'm3_hi2', m: 3, type: 'hi' }, { id: 'm3_hi3', m: 3, type: 'hi' },
        { id: 'm3_se1', m: 3, type: 'se' }, { id: 'm3_se2', m: 3, type: 'se' }, { id: 'm3_se3', m: 3, type: 'se' },
        { id: 'm3_wb1', m: 3, type: 'wb' }, { id: 'm3_wb2', m: 3, type: 'wb' }, { id: 'm3_wb3', m: 3, type: 'wb' },
        // M4
        { id: 'm4_pl1', m: 4, type: 'pl' }, { id: 'm4_pl2', m: 4, type: 'pl' }, { id: 'm4_pl3', m: 4, type: 'pl' }, { id: 'm4_pl4', m: 4, type: 'pl' }, { id: 'm4_pl5', m: 4, type: 'pl' }, { id: 'm4_pl6', m: 4, type: 'pl' },
        { id: 'm4_cd1', m: 4, type: 'cd' }, { id: 'm4_cd2', m: 4, type: 'cd' }, { id: 'm4_cd3', m: 4, type: 'cd' }, { id: 'm4_cd4', m: 4, type: 'cd' },
        { id: 'm4_hi1', m: 4, type: 'hi' }, { id: 'm4_hi2', m: 4, type: 'hi' }, { id: 'm4_hi3', m: 4, type: 'hi' },
        { id: 'm4_se1', m: 4, type: 'se' }, { id: 'm4_se2', m: 4, type: 'se' }, { id: 'm4_se3', m: 4, type: 'se' },
        { id: 'm4_wb1', m: 4, type: 'wb' }, { id: 'm4_wb2', m: 4, type: 'wb' }, { id: 'm4_wb3', m: 4, type: 'wb' },
        // M5
        { id: 'm5_pl1', m: 5, type: 'pl' }, { id: 'm5_pl2', m: 5, type: 'pl' }, { id: 'm5_pl3', m: 5, type: 'pl' }, { id: 'm5_pl4', m: 5, type: 'pl' }, { id: 'm5_pl5', m: 5, type: 'pl' },
        { id: 'm5_cd1', m: 5, type: 'cd' }, { id: 'm5_cd2', m: 5, type: 'cd' }, { id: 'm5_cd3', m: 5, type: 'cd' }, { id: 'm5_cd4', m: 5, type: 'cd' }, { id: 'm5_cd5', m: 5, type: 'cd' },
        { id: 'm5_hi1', m: 5, type: 'hi' }, { id: 'm5_hi2', m: 5, type: 'hi' }, { id: 'm5_hi3', m: 5, type: 'hi' },
        { id: 'm5_se1', m: 5, type: 'se' }, { id: 'm5_se2', m: 5, type: 'se' }, { id: 'm5_se3', m: 5, type: 'se' },
        { id: 'm5_wb1', m: 5, type: 'wb' }, { id: 'm5_wb2', m: 5, type: 'wb' }, { id: 'm5_wb3', m: 5, type: 'wb' },
        // M6
        { id: 'm6_pl1', m: 6, type: 'pl' }, { id: 'm6_pl2', m: 6, type: 'pl' }, { id: 'm6_pl3', m: 6, type: 'pl' }, { id: 'm6_pl4', m: 6, type: 'pl' }, { id: 'm6_pl5', m: 6, type: 'pl' },
        { id: 'm6_cd1', m: 6, type: 'cd' }, { id: 'm6_cd2', m: 6, type: 'cd' }, { id: 'm6_cd3', m: 6, type: 'cd' }, { id: 'm6_cd4', m: 6, type: 'cd' }, { id: 'm6_cd5', m: 6, type: 'cd' },
        { id: 'm6_hi1', m: 6, type: 'hi' }, { id: 'm6_hi2', m: 6, type: 'hi' }, { id: 'm6_hi3', m: 6, type: 'hi' },
        { id: 'm6_se1', m: 6, type: 'se' }, { id: 'm6_se2', m: 6, type: 'se' }, { id: 'm6_se3', m: 6, type: 'se' },
        { id: 'm6_wb1', m: 6, type: 'wb' }, { id: 'm6_wb2', m: 6, type: 'wb' }, { id: 'm6_wb3', m: 6, type: 'wb' },
        // M7
        { id: 'm7_pl1', m: 7, type: 'pl' }, { id: 'm7_pl2', m: 7, type: 'pl' }, { id: 'm7_pl3', m: 7, type: 'pl' }, { id: 'm7_pl4', m: 7, type: 'pl' }, { id: 'm7_pl5', m: 7, type: 'pl' },
        { id: 'm7_cd1', m: 7, type: 'cd' }, { id: 'm7_cd2', m: 7, type: 'cd' }, { id: 'm7_cd3', m: 7, type: 'cd' }, { id: 'm7_cd4', m: 7, type: 'cd' }, { id: 'm7_cd5', m: 7, type: 'cd' },
        { id: 'm7_hi1', m: 7, type: 'hi' }, { id: 'm7_hi2', m: 7, type: 'hi' }, { id: 'm7_hi3', m: 7, type: 'hi' },
        { id: 'm7_se1', m: 7, type: 'se' }, { id: 'm7_se2', m: 7, type: 'se' }, { id: 'm7_se3', m: 7, type: 'se' },
        { id: 'm7_wb1', m: 7, type: 'wb' }, { id: 'm7_wb2', m: 7, type: 'wb' }, { id: 'm7_wb3', m: 7, type: 'wb' },
        // M8
        { id: 'm8_pl1', m: 8, type: 'pl' }, { id: 'm8_pl2', m: 8, type: 'pl' }, { id: 'm8_pl3', m: 8, type: 'pl' }, { id: 'm8_pl4', m: 8, type: 'pl' }, { id: 'm8_pl5', m: 8, type: 'pl' },
        { id: 'm8_cd1', m: 8, type: 'cd' }, { id: 'm8_cd2', m: 8, type: 'cd' }, { id: 'm8_cd3', m: 8, type: 'cd' }, { id: 'm8_cd4', m: 8, type: 'cd' }, { id: 'm8_cd5', m: 8, type: 'cd' },
        { id: 'm8_hi1', m: 8, type: 'hi' }, { id: 'm8_hi2', m: 8, type: 'hi' }, { id: 'm8_hi3', m: 8, type: 'hi' },
        { id: 'm8_se1', m: 8, type: 'se' }, { id: 'm8_se2', m: 8, type: 'se' }, { id: 'm8_se3', m: 8, type: 'se' },
        { id: 'm8_wb1', m: 8, type: 'wb' }, { id: 'm8_wb2', m: 8, type: 'wb' }, { id: 'm8_wb3', m: 8, type: 'wb' },
        // M10
        { id: 'm10_pl1', m: 10, type: 'pl' }, { id: 'm10_pl2', m: 10, type: 'pl' }, { id: 'm10_pl3', m: 10, type: 'pl' }, { id: 'm10_pl4', m: 10, type: 'pl' }, { id: 'm10_pl5', m: 10, type: 'pl' },
        { id: 'm10_cd1', m: 10, type: 'cd' }, { id: 'm10_cd2', m: 10, type: 'cd' }, { id: 'm10_cd3', m: 10, type: 'cd' }, { id: 'm10_cd4', m: 10, type: 'cd' }, { id: 'm10_cd5', m: 10, type: 'cd' },
        { id: 'm10_hi1', m: 10, type: 'hi' }, { id: 'm10_hi2', m: 10, type: 'hi' }, { id: 'm10_hi3', m: 10, type: 'hi' },
        { id: 'm10_se1', m: 10, type: 'se' }, { id: 'm10_se2', m: 10, type: 'se' }, { id: 'm10_se3', m: 10, type: 'se' },
        { id: 'm10_wb1', m: 10, type: 'wb' }, { id: 'm10_wb2', m: 10, type: 'wb' }, { id: 'm10_wb3', m: 10, type: 'wb' },
        // M11
        { id: 'm11_pl1', m: 11, type: 'pl' }, { id: 'm11_pl2', m: 11, type: 'pl' }, { id: 'm11_pl3', m: 11, type: 'pl' },
        { id: 'm11_cd1', m: 11, type: 'cd' }, { id: 'm11_cd2', m: 11, type: 'cd' },
        { id: 'm11_hi1', m: 11, type: 'hi' }, { id: 'm11_hi2', m: 11, type: 'hi' },
        { id: 'm11_se1', m: 11, type: 'se' }, { id: 'm11_se2', m: 11, type: 'se' }, { id: 'm11_se3', m: 11, type: 'se' },
        { id: 'm11_wb1', m: 11, type: 'wb' }, { id: 'm11_wb2', m: 11, type: 'wb' }, { id: 'm11_wb3', m: 11, type: 'wb' },
        // M12
        { id: 'm12_pl1', m: 12, type: 'pl' }, { id: 'm12_pl2', m: 12, type: 'pl' }, { id: 'm12_pl3', m: 12, type: 'pl' },
        { id: 'm12_cd1', m: 12, type: 'cd' }, { id: 'm12_cd2', m: 12, type: 'cd' },
        { id: 'm12_hi1', m: 12, type: 'hi' }, { id: 'm12_hi2', m: 12, type: 'hi' },
        { id: 'm12_se1', m: 12, type: 'se' }, { id: 'm12_se2', m: 12, type: 'se' }, { id: 'm12_se3', m: 12, type: 'se' },
        { id: 'm12_wb1', m: 12, type: 'wb' }, { id: 'm12_wb2', m: 12, type: 'wb' }, { id: 'm12_wb3', m: 12, type: 'wb' },
        // M13
        { id: 'm13_pl1', m: 13, type: 'pl' }, { id: 'm13_pl2', m: 13, type: 'pl' }, { id: 'm13_pl3', m: 13, type: 'pl' },
        { id: 'm13_cd1', m: 13, type: 'cd' }, { id: 'm13_cd2', m: 13, type: 'cd' },
        { id: 'm13_hi1', m: 13, type: 'hi' }, { id: 'm13_hi2', m: 13, type: 'hi' }, { id: 'm13_hi3', m: 13, type: 'hi' },
        { id: 'm13_se1', m: 13, type: 'se' }, { id: 'm13_se2', m: 13, type: 'se' }, { id: 'm13_se3', m: 13, type: 'se' },
        { id: 'm13_wb1', m: 13, type: 'wb' }, { id: 'm13_wb2', m: 13, type: 'wb' }, { id: 'm13_wb3', m: 13, type: 'wb' },
        // M14
        { id: 'm14_pl1', m: 14, type: 'pl' }, { id: 'm14_pl2', m: 14, type: 'pl' },
        { id: 'm14_cd1', m: 14, type: 'cd' }, { id: 'm14_cd2', m: 14, type: 'cd' },
        { id: 'm14_hi1', m: 14, type: 'hi' }, { id: 'm14_hi2', m: 14, type: 'hi' },
        { id: 'm14_se1', m: 14, type: 'se' }, { id: 'm14_se2', m: 14, type: 'se' }, { id: 'm14_se3', m: 14, type: 'se' },
        { id: 'm14_wb1', m: 14, type: 'wb' }, { id: 'm14_wb2', m: 14, type: 'wb' }, { id: 'm14_wb3', m: 14, type: 'wb' }
    ];

    // Line 570: Master Mission Long Shot Target Requirements Map
    const SE5_LONGSHOT_CONFIG = {
        1: { id: 'med_ls_m1', target: 600, authId: 'med_ls_m1_auth', authTarget: 725 },
        2: { id: 'med_ls_m2', target: 375, authId: 'med_ls_m2_auth', authTarget: 250 },
        3: { id: 'med_ls_m3', target: 675, authId: 'med_ls_m3_auth', authTarget: 325 },
        4: { id: 'med_ls_m4', target: 200, authId: 'med_ls_m4_auth', authTarget: 200 },
        5: { id: 'med_ls_m5', target: 400, authId: 'med_ls_m5_auth', authTarget: 400 },
        6: { id: 'med_ls_m6', target: 400, authId: 'med_ls_m6_auth', authTarget: 400 },
        7: { id: 'med_ls_m7', target: 350, authId: 'med_ls_m7_auth', authTarget: 200 },
        8: { id: 'med_ls_m8', target: 200, authId: 'med_ls_m8_auth', authTarget: 200 },
        9: { id: 'med_ls_m9', target: 500, authId: 'med_ls_m9_auth', authTarget: 200 },
        10: { id: 'med_wm_fuhrerlong', target: 412, authId: 'med_fuhrerlongshot', authTarget: 257 },
        11: { id: 'med_ls_m11longshot', target: 500, authId: 'med_m11authlongshot', authTarget: 250 },
        12: { id: 'med_ls_m12longshot', target: 250, authId: 'med_ls_m12authlongshot', authTarget: 250 },
        13: { id: 'med_ls_m13_longshot', target: 240, authId: 'med_ls_m13_authlong', authTarget: 240 },
        14: { id: 'med_ls_m14longshot', target: 460, authId: 'med_ls_m14authlongshot', authTarget: 460 }
    };

    // Line 590: Birthday Registry (MM-DD)
    const BIRTHDAYS = { 
        "05-15": "RAYMYSTYRO", 
        "06-06": "PHOENIX_DARKFIRE", 
        "07-18": "WEREWOLF3788", 
        "09-04": "MJOLNIRGAMING",
        "10-02": "E... CLOUD"
    };
    
    // Line 599: Direct Poster Fallback Map
    const steamPoster = (id) => [
        `https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/${id}/library_600x900.jpg`,
        `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_600x900.jpg`
    ];
    const GAME_ART_FALLBACKS = {
        'farming simulator 25': steamPoster(2300320),
        'fs25': steamPoster(2300320),
        'path of titans': steamPoster(2237190),
        'sniper elite 5': steamPoster(1029690),
        'sniper': steamPoster(1029690),
        'thehunter': steamPoster(518790),
        'call of the wild': steamPoster(518790),
        'ghost recon': steamPoster(460930),
        'wildlands': steamPoster(460930),
        'ready or not': steamPoster(1144200),
        'red dead redemption 2': steamPoster(1174180),
        'red dead redemption ii': steamPoster(1174180)
    };

    // Twitch category IDs (the number in a twitch.tv/directory/category link, or on twitchtracker.com).
    // Twitch serves box art by this ID, so any game listed here gets its real Twitch poster.
    const TWITCH_GAME_IDS = {
        'red dead redemption 2': 493959,
        'red dead redemption ii': 493959   // Twitch's category name uses "II"
    };

    // Twitch category box art by name. Twitch redirects names it no longer serves to a
    // generic "404_boxart" placeholder (which loads fine, so onerror never fires) - detect that.
    const twitchArtCache = {};
    async function getTwitchBoxArt(gameName) {
        if (!gameName) return null;
        if (gameName in twitchArtCache) return twitchArtCache[gameName];
        const idKey = Object.keys(TWITCH_GAME_IDS).find(k => gameName.toLowerCase().includes(k));
        if (idKey) {
            return (twitchArtCache[gameName] = `https://static-cdn.jtvnw.net/ttv-boxart/${TWITCH_GAME_IDS[idKey]}_IGDB-285x380.jpg`);
        }
        const url = `https://static-cdn.jtvnw.net/ttv-boxart/${encodeURIComponent(gameName)}-285x380.jpg`;
        let result = url;
        try {
            const res = await fetch(url, { method: 'HEAD' });
            if (!res.ok || (res.url && res.url.includes('404_boxart'))) result = null;
        } catch (e) {
            // CORS blocked the check; still try the image and let onerror handle it
        }
        twitchArtCache[gameName] = result;
        return result;
    }

    // URLs that already failed to load, so the overlay stops retrying them every sync
    const failedArtUrls = new Set();

    let activeGameMode = 'default';

    // === Game-themed chat box ===
    // Themes come from overlay/stream_overlay_theme.json (checked first) and overlay/game-themes.json,
    // through overlay/game-themes.js - the same shared themes Overlay Studio uses. A game is matched by
    // exact name, then keywords, then genre, then the "default" theme. "lights" = flashing police lights.
    const CHAT = {
        enabled: true,
        max: 8,                 // messages on screen
        fadeSec: 90,            // a message fades out after this many seconds (0 = never)
        hideCommands: true,     // hide messages that start with "!"
        hideUsers: []           // Twitch names whose messages never show
    };
    const THEME_SRC = {
        script: 'https://entertainment-71888.web.app/overlay/game-themes.js',
        extra: [
            'https://raw.githubusercontent.com/Werewolf3788/website/main/overlay/stream_overlay_theme.json',
            'https://entertainment-71888.web.app/overlay/stream_overlay_theme.json'
        ]
    };

    function loadScriptOnce(src) {
        return new Promise((resolve, reject) => {
            if (window.GameThemes) return resolve();
            const el = document.createElement('script');
            el.src = src; el.onload = () => resolve(); el.onerror = reject;
            document.head.appendChild(el);
        });
    }

    // stream_overlay_theme.json can be written as:
    //   { "themes": [ ...same shape as game-themes.json... ] }   or a plain [ ... ] list
    //   or { "Game Name": { "primary": "#..", "accent": "#..", "border": "#..", "panel": "#..", "text": "#..", "effect": "lights" } }
    function normalizeExtraThemes(data) {
        if (!data) return [];
        let list = Array.isArray(data) ? data : Array.isArray(data.themes) ? data.themes : null;
        if (!list) {
            list = Object.keys(data).filter(k => !k.startsWith('_') && data[k] && typeof data[k] === 'object')
                .map(name => Object.assign({ name, games: [name] }, data[name]));
        }
        return list.map((t, i) => {
            const c = t.colors || {};
            const colors = {
                primary: c.primary || t.primary || t.glow || t.color,
                accent: c.accent || t.accent || t.highlight,
                border: c.border || t.border,
                panel: c.panel || t.panel || t.background,
                text: c.text || t.text
            };
            if (!colors.primary && !colors.accent) return null;
            colors.primary = colors.primary || colors.accent;
            colors.accent = colors.accent || colors.primary;
            colors.border = colors.border || colors.primary;
            colors.panel = colors.panel || '#0f172a';
            colors.text = colors.text || '#ffffff';
            let effect = t.effect;
            if (typeof effect === 'string') effect = { type: effect === 'police' ? 'lights' : effect };
            if (!effect && (t.police || t.flash)) effect = { type: 'lights', colors: ['#ff1f1f', '#1f4bff'] };
            return {
                id: t.id || `stream-${i}`,
                name: t.name || t.id || `Stream theme ${i + 1}`,
                games: t.games || (t.game ? [t.game] : []),
                keywords: t.keywords || [],
                genres: t.genres || [],
                colors,
                effect: effect || { type: 'pulse' }
            };
        }).filter(Boolean);
    }

    let chatThemesReady = null;
    function loadChatThemes() {
        if (chatThemesReady) return chatThemesReady;
        chatThemesReady = loadScriptOnce(THEME_SRC.script)
            .then(() => window.GameThemes.load())
            .then(async () => {
                for (const url of THEME_SRC.extra) {
                    try {
                        const r = await fetch(`${url}?v=${Math.floor(Date.now() / 300000)}`);
                        if (!r.ok) continue;
                        const txt = (await r.text()).trim();
                        if (!txt) continue;                                   // file still empty
                        const extra = normalizeExtraThemes(JSON.parse(txt));
                        if (extra.length) window.GameThemes.themes.unshift(...extra);   // these win over game-themes.json
                        break;
                    } catch (e) { console.warn('stream_overlay_theme.json not usable yet:', e); }
                }
                return true;
            })
            .catch(e => { console.warn('Game themes unavailable, chat uses overlay colors:', e); return false; });
        return chatThemesReady;
    }

    // Game-theme colors (from the shared themes) win over the built-in mode colors below.
    let gameThemeColors = null;
    function hexToRgba(h, a) {
        const m = String(h || '').trim().replace('#', '');
        if (!/^[0-9a-f]{6}$/i.test(m)) return null;
        const n = parseInt(m, 16);
        return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
    }
    function setAccentVars(c) {
        document.documentElement.style.setProperty('--accent', c.accent);
        document.documentElement.style.setProperty('--glow-color', c.glow);
        document.documentElement.style.setProperty('--url-accent', c.url);
        const tickerBox = document.getElementById('center-bottom-ticker-box');
        if (tickerBox) tickerBox.style.borderColor = c.accent;
    }

    let chatThemeGame = null;
    function themeChatFor(game) {
        const key = String(game || '').trim() || 'offline';
        if (key === chatThemeGame) return;
        chatThemeGame = key;
        loadChatThemes().then(ok => {
            const box = document.getElementById('chat-box');
            if (!ok || !box || chatThemeGame !== key) return;
            const why = window.GameThemes.explain(key).why;   // 'default' = no theme made for this game
            window.GameThemes.apply({ game: key, root: box, targets: [box], onTheme: (t) => {
                const c = t && t.colors, glow = c && hexToRgba(c.primary, 0.8);
                gameThemeColors = (why !== 'default' && glow) ? { accent: c.primary, glow, url: c.accent || c.primary } : null;
                if (gameThemeColors && !SETTINGS.forceMode && activeGameMode !== 'cop-mode') { setAccentVars(gameThemeColors); applyHolidayColors(activeGameMode); }
            } });
        });
    }

    function renderChatText(target, text, emotes) {
        // emotes: [{ start, end, url }] using character positions (Twitch counts emoji as one)
        const chars = Array.from(text);
        const list = (emotes || []).slice().sort((a, b) => a.start - b.start);
        let pos = 0;
        list.forEach(e => {
            if (e.start < pos || e.start >= chars.length) return;
            if (e.start > pos) target.appendChild(document.createTextNode(chars.slice(pos, e.start).join('')));
            const img = document.createElement('img');
            img.className = 'emote'; img.src = e.url; img.alt = chars.slice(e.start, e.end + 1).join('');
            target.appendChild(img);
            pos = e.end + 1;
        });
        if (pos < chars.length) target.appendChild(document.createTextNode(chars.slice(pos).join('')));
    }

    // === Viewer effects: a viewer's own emoji bursts up from the chat when they send a message ===
    let VIEWER_FX = { phoenix_darkfire: '🐦‍🔥', terrdog420: '🐕‍🦺' };   // set by the "Viewer effects" field
    const FX_GAP_MS = 20000;            // at most one burst per viewer every 20s, so spam doesn't flood the screen
    const fxLast = {};
    function viewerBurst(emoji) {
        const box = document.getElementById('chat-box');
        const wrap = document.getElementById('wp-custom-wrapper');
        if (!box || !wrap) return;
        const r = box.getBoundingClientRect();
        const baseX = r.width ? r.left + r.width / 2 : 190, baseY = r.height ? r.top : window.innerHeight - 320;
        for (let i = 0; i < 12; i++) {
            const b = document.createElement('span');
            b.className = 'viewer-fx';
            b.textContent = emoji;
            b.style.left = `${baseX + (Math.random() - 0.5) * 260}px`;
            b.style.top = `${baseY}px`;
            b.style.fontSize = `${26 + Math.random() * 26}px`;
            b.style.setProperty('--dx', `${(Math.random() - 0.5) * 160}px`);
            b.style.animationDelay = `${Math.random() * 0.6}s`;
            wrap.appendChild(b);
            setTimeout(() => b.remove(), 3800);
        }
    }

    function addChatMessage({ id, user, name, color, text, emotes }) {
        if (!CHAT.enabled || !text) return;
        if (CHAT.hideCommands && text.trim().startsWith('!')) return;
        if (CHAT.hideUsers.includes(String(user || '').toLowerCase())) return;
        const box = document.getElementById('chat-box');
        const lines = document.getElementById('chat-lines');
        if (!box || !lines) return;
        const row = document.createElement('div');
        row.className = 'chat-msg';
        if (id) row.dataset.msgId = id;
        row.dataset.user = String(user || '').toLowerCase();
        const nameEl = document.createElement('span');
        nameEl.className = 'chat-name';
        const fx = VIEWER_FX[String(user || '').toLowerCase()];
        nameEl.textContent = `${fx ? fx + ' ' : ''}${name || user}:`;
        if (fx) {
            row.classList.add('fx-msg');
            const key = String(user).toLowerCase();
            if (!fxLast[key] || Date.now() - fxLast[key] > FX_GAP_MS) { fxLast[key] = Date.now(); setTimeout(() => viewerBurst(fx), 50); }
        }
        row.appendChild(nameEl);
        renderChatText(row, text, emotes);
        lines.appendChild(row);
        while (lines.children.length > CHAT.max) lines.firstElementChild.remove();
        box.classList.add('has-msgs');
        if (CHAT.fadeSec > 0) {
            setTimeout(() => {
                row.classList.add('fading');
                setTimeout(() => { row.remove(); if (!lines.children.length) box.classList.remove('has-msgs'); }, 900);
            }, CHAT.fadeSec * 1000);
        }
    }

    function removeChatMessages({ id, user }) {
        const lines = document.getElementById('chat-lines');
        if (!lines) return;
        [...lines.children].forEach(r => {
            if ((id && r.dataset.msgId === id) || (user && r.dataset.user === String(user).toLowerCase())) r.remove();
        });
        if (!lines.children.length) document.getElementById('chat-box').classList.remove('has-msgs');
    }

    // === Holiday themes (America/New_York date) ===
    // Preview any of them with ?holiday=thanksgiving (or christmas, halloween...). Turn off with ?holiday=off.
    const HOLIDAYS = {
        newyear:      { label: '🎉 HAPPY NEW YEAR!',       accent: '#eab308', glow: 'rgba(234, 179, 8, 0.85)',  url: '#fde68a', bits: ['🎉','🎆','✨','🥂'] },
        valentines:   { label: "💘 HAPPY VALENTINE'S DAY", accent: '#ec4899', glow: 'rgba(236, 72, 153, 0.85)', url: '#fbcfe8', bits: ['❤️','💕','💘','🌹'] },
        stpatricks:   { label: "🍀 HAPPY ST. PATRICK'S DAY", accent: '#16a34a', glow: 'rgba(22, 163, 74, 0.85)', url: '#86efac', bits: ['🍀','☘️','🌈','🪙'] },
        easter:       { label: '🐰 HAPPY EASTER',          accent: '#a78bfa', glow: 'rgba(167, 139, 250, 0.85)', url: '#fbcfe8', bits: ['🐰','🥚','🌷','🐣'] },
        july4:        { label: '🎆 HAPPY 4TH OF JULY',     accent: '#dc2626', glow: 'rgba(37, 99, 235, 0.85)',  url: '#93c5fd', bits: ['🎆','⭐','🇺🇸','🎇'] },
        halloween:    { label: '🎃 HAPPY HALLOWEEN',       accent: '#f97316', glow: 'rgba(249, 115, 22, 0.85)', url: '#a3e635', bits: ['🎃','🦇','👻','🕸️'] },
        thanksgiving: { label: '🦃 HAPPY THANKSGIVING',    accent: '#c2410c', glow: 'rgba(194, 65, 12, 0.85)',  url: '#fbbf24', bits: ['🍂','🍁','🦃','🥧'] },
        christmas:    { label: '🎄 MERRY CHRISTMAS',       accent: '#dc2626', glow: 'rgba(22, 163, 74, 0.85)',  url: '#86efac', bits: ['❄️','🎄','🎁','⛄'] }
    };

    function nyDateParts(d) {
        const p = {};
        new Intl.DateTimeFormat('en-US', { timeZone: APP_CONFIG.timezone, year: 'numeric', month: 'numeric', day: 'numeric' })
            .formatToParts(d).forEach(x => { p[x.type] = Number(x.value); });
        return { y: p.year, m: p.month, d: p.day };
    }
    function nthWeekdayOfMonth(y, m, weekday, n) {      // m = 1-12, weekday 0=Sun
        const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
        return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
    }
    function easterSunday(y) {                           // returns { m, d }
        const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
        const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
        const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, mm = Math.floor((a + 11 * h + 22 * l) / 451);
        const month = Math.floor((h + l - 7 * mm + 114) / 31), day = ((h + l - 7 * mm + 114) % 31) + 1;
        return { m: month, d: day };
    }
    function holidayFor(date) {
        const { y, m, d } = nyDateParts(date);
        const e = easterSunday(y);
        if ((m === 12 && d === 31) || (m === 1 && d === 1)) return 'newyear';
        if (m === 2 && d === 14) return 'valentines';
        if (m === 3 && d === 17) return 'stpatricks';
        if (m === e.m && d === e.d) return 'easter';
        if (m === 7 && d === 4) return 'july4';
        if (m === 10 && d >= 25) return 'halloween';                       // Halloween week
        if (m === 11 && d === nthWeekdayOfMonth(y, 11, 4, 4)) return 'thanksgiving';
        if (m === 12 && d >= 24 && d <= 25) return 'christmas';            // Christmas Eve + Day
        return null;
    }
    function activeHolidayKey() {
        const forced = (SETTINGS.holiday || 'auto').toLowerCase();
        if (forced === 'auto') return holidayFor(new Date());
        if (forced === 'off') return null;
        if (forced && HOLIDAYS[forced]) return forced;
        return holidayFor(new Date());
    }

    let renderedHoliday = undefined;
    function renderHoliday() {
        const key = activeHolidayKey();
        applyHolidayColors(activeGameMode);
        if (key === renderedHoliday) return;
        renderedHoliday = key;
        const badge = document.getElementById('holiday-badge');
        const lanes = [document.getElementById('holiday-lane-left'), document.getElementById('holiday-lane-right')];
        lanes.forEach(l => { if (l) l.innerHTML = ''; });
        if (!key) { if (badge) badge.style.display = 'none'; return; }
        const h = HOLIDAYS[key];
        if (badge) { badge.textContent = h.label; badge.style.display = 'block'; }
        lanes.forEach(lane => {
            if (!lane) return;
            for (let i = 0; i < 7; i++) {
                const bit = document.createElement('span');
                bit.className = 'holiday-bit';
                bit.textContent = h.bits[i % h.bits.length];
                bit.style.left = `${Math.random() * 80}%`;
                bit.style.fontSize = `${18 + Math.random() * 16}px`;
                bit.style.animationDuration = `${9 + Math.random() * 9}s`;
                bit.style.animationDelay = `${-Math.random() * 18}s`;
                lane.appendChild(bit);
            }
        });
    }
    // Holiday colors win over game colors (cop-mode lights still flash)
    function applyHolidayColors(mode) {
        const key = activeHolidayKey();
        if (!key || mode === 'cop-mode') return;
        const h = HOLIDAYS[key];
        document.documentElement.style.setProperty('--accent', h.accent);
        document.documentElement.style.setProperty('--glow-color', h.glow);
        document.documentElement.style.setProperty('--url-accent', h.url);
        const tickerBox = document.getElementById('center-bottom-ticker-box');
        if (tickerBox) tickerBox.style.borderColor = h.accent;
    }

    // === "Playing together" friend cards ===
    // twitch -> PSN online ID for friends the PlayStation sync tracks. Marc (DesdemonaTiger) doesn't stream, so he's not listed.
    let FRIEND_PSN = { raymystyro: 'OneLIVIDMAN', terrdog420: 'Darkwing69420' };   // set by the "Friend PSN IDs" field
    window.myGameName = '';          // what the overlay is showing as my game right now
    window.friendTwitchGames = {};   // twitch login -> category while they're live
    const sameGame = (a, b) => {
        const n = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/ii$/, '2');
        return n(a) !== '' && n(a) === n(b);
    };
    function friendIsWithMe(login) {
        const mine = window.myGameName;
        if (!mine) return false;
        const theirTwitch = window.friendTwitchGames[login];
        if (theirTwitch === undefined) return false;           // not live on Twitch -> no card
        if (sameGame(theirTwitch, mine)) return true;
        const psnId = FRIEND_PSN[login];
        const psnCard = psnId && window.psnCards ? window.psnCards[psnId.toLowerCase()] : null;
        return !!(psnCard && psnCard.online && sameGame(psnCard.currentGame, mine));
    }
    function updateTogetherCards() {
        APP_CONFIG.friends.forEach(login => {
            const card = document.getElementById(`friend-${login}`);
            if (card) card.classList.toggle('together', card.classList.contains('live') && friendIsWithMe(login));
        });
    }

    // === Trophy progress pop-up ===
    // Only for the game I'm playing on PlayStation. Pops up each time the game's trophy % passes
    // another step (10%, 20%, 30%...), then hides. The first reading of a game is just the starting
    // point (no pop-up on load). The PSN sync refreshes about every 21 minutes, so a pop-up can come
    // a little after the trophy itself.
    const TROPHY = { enabled: true, stepPct: 10, showMs: 8000 };
    const trophySeen = {};               // game id -> highest step already passed
    let trophyHideTimer = null;
    function trophyNow() {
        const me = window.psnCards[PSN_SOURCE.me.toLowerCase()];
        if (!isPlayingOnPsn(me)) return null;
        const list = Array.isArray(me.recentGames) ? me.recentGames : Object.values(me.recentGames || {});
        const g = list.find(x => x && me.commId && x.npCommunicationId === me.commId) || list.find(x => x && sameGame(x.name, me.currentGame));
        if (!g || g.progress === undefined || g.progress === null) return null;
        return { key: g.npCommunicationId || g.name, name: String(me.currentGame).trim(), pct: Number(g.progress) || 0,
                 earned: Number(g.earnedTotal) || 0, total: Number(g.definedTotal) || 0 };
    }
    function trophyStepPassed(prev, pct, stepPct) {   // -> the new step to announce, or null
        const step = Math.floor(pct / stepPct);
        if (prev === undefined || step <= prev || step < 1) return null;
        return step;
    }
    function checkTrophyProgress() {
        if (!TROPHY.enabled) return;
        const t = trophyNow();
        if (!t) return;
        const prev = trophySeen[t.key];
        const step = trophyStepPassed(prev, t.pct, TROPHY.stepPct);
        trophySeen[t.key] = Math.max(prev === undefined ? -1 : prev, Math.floor(t.pct / TROPHY.stepPct));
        if (step !== null) showTrophyPop(t);
    }
    function showTrophyPop(t) {
        const box = document.getElementById('trophy-pop');
        if (!box) return;
        box.querySelector('.tpop-title').textContent = t.pct >= 100 ? '🏆 100% - PLATINUM PACE!' : `${Math.floor(t.pct / TROPHY.stepPct) * TROPHY.stepPct}% TROPHIES EARNED`;
        box.querySelector('.tpop-sub').textContent = t.total ? `${t.name} • ${t.earned}/${t.total}` : t.name;
        const bar = box.querySelector('.tpop-bar i');
        bar.style.width = '0';
        box.classList.add('show');
        setTimeout(() => { bar.style.width = `${Math.min(100, t.pct)}%`; }, 300);
        clearTimeout(trophyHideTimer);
        trophyHideTimer = setTimeout(() => box.classList.remove('show'), TROPHY.showMs);
    }

    // === Starting soon screen ===
    // Shows when the stream goes live and stays for STARTING.minutes (counted from Twitch's go-live
    // time, so reloading the overlay mid-stream doesn't bring it back), then fades to the gaming overlay.
    // Lists what friends are streaming on Twitch, what PSN friends are playing, and my released music.
    const STARTING = { minutes: 3, twitch: ['terrdog420', 'phoenix_darkfire'], psn: [{ label: 'Ray', id: 'OneLIVIDMAN' }], preview: false };
    let liveStartMs = null;
    let previewStartMs = null;
    const startingTwitch = {};           // login -> { live, game, title }
    function noteUptime(isOffline, uptimeRaw) {
        if (isOffline) { liveStartMs = null; return; }
        const num = (re) => parseInt((uptimeRaw.match(re) || [0, 0])[1], 10) || 0;
        const secs = num(/(\d+)\s*hour/i) * 3600 + num(/(\d+)\s*minute/i) * 60 + num(/(\d+)\s*second/i);
        const est = Date.now() - secs * 1000;
        if (!liveStartMs || Math.abs(est - liveStartMs) > 90000) liveStartMs = est;
    }
    function startingLeftMs() {
        const len = STARTING.minutes * 60000;
        if (STARTING.preview) {
            if (!previewStartMs) previewStartMs = Date.now();
            return len - ((Date.now() - previewStartMs) % len);   // loops so you can look at it
        }
        return liveStartMs ? liveStartMs + len - Date.now() : 0;
    }
    let startingWasShown = false;
    function tickStarting() {
        const box = document.getElementById('starting-soon');
        if (!box) return;
        const left = startingLeftMs();
        const show = STARTING.minutes > 0 && left > 0;
        box.classList.toggle('show', show);
        if (!show) { startingWasShown = false; return; }
        const s = Math.ceil(left / 1000);
        const timer = document.getElementById('ss-timer');
        if (timer) timer.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
        if (!startingWasShown) { startingWasShown = true; refreshStartingTwitch(); }
    }
    async function refreshStartingTwitch() {
        for (const login of STARTING.twitch) {
            try {
                const up = (await (await fetch(`https://decapi.me/twitch/uptime/${login}?v=${Date.now()}`)).text()).trim();
                if (isApiErrorResponse(up) || up.toLowerCase().includes('offline')) { startingTwitch[login] = { live: false }; continue; }
                const game = (await (await fetch(`https://decapi.me/twitch/game/${login}?v=${Date.now()}`)).text()).trim();
                const title = (await (await fetch(`https://decapi.me/twitch/status/${login}?v=${Date.now()}`)).text()).trim();
                startingTwitch[login] = { live: true, game: isApiErrorResponse(game) ? '' : game, title: isApiErrorResponse(title) ? '' : title };
            } catch (e) { console.warn('Starting screen Twitch check failed for ' + login, e); }
        }
        renderStartingFriends();
    }
    function renderStartingFriends() {
        const list = document.getElementById('ss-friend-list');
        if (!list) return;
        const rows = [];
        STARTING.twitch.forEach(login => {
            const t = startingTwitch[login];
            const what = !t ? 'CHECKING...' : t.live ? `🔴 LIVE${t.game ? ': ' + t.game : ''}` : 'OFFLINE';
            rows.push({ name: login, plat: 'TWITCH', psn: false, what, off: !t || !t.live, sub: t && t.live ? t.title : '' });
        });
        STARTING.psn.forEach(p => {
            const c = window.psnCards[p.id.toLowerCase()];
            const playing = isPlayingOnPsn(c);
            const what = playing ? `🎮 PLAYING ${String(c.currentGame).trim()}` : (c && c.online ? 'ONLINE' : 'OFFLINE');
            rows.push({ name: p.label || p.id, plat: 'PLAYSTATION', psn: true, what, off: !playing, sub: playing ? String(c.gameStatus || '').trim() : '' });
        });
        list.innerHTML = rows.map(r => `
            <div class="ss-friend">
                <div class="ss-fname">${escapeHtml(r.name)} <span class="ss-plat${r.psn ? ' psn' : ''}">${r.plat}</span></div>
                <div class="ss-fwhat${r.off ? ' off' : ''}">${escapeHtml(r.what)}</div>
                ${r.sub ? `<div class="ss-fwhat">${escapeHtml(r.sub)}</div>` : ''}
            </div>`).join('');
    }
    // Released albums/singles from the site's music list (site/music_releases), as a slideshow
    let albums = [], albumIdx = 0;
    function loadAlbums() {
        if (!rtdb) return;
        rtdb.ref('site/music_releases').once('value').then(snap => {
            const data = snap.val() || {}, now = Date.now();
            const when = (raw) => { const m = String(raw || '').match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/); return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : Date.parse(raw); };
            albums = Object.keys(data).map(k => {
                const it = data[k] || {};
                const img = formatAssetUrl(it.image || it.img || it.icon || '');
                const d = when(it.date);
                return img && (isNaN(d) || d <= now) ? { name: it.name || it.title || k.replace(/_/g, ' '), img } : null;
            }).filter(Boolean);
            showAlbum();
        }).catch(e => console.warn('Music list unavailable:', e));
    }
    function showAlbum() {
        const wrap = document.getElementById('ss-music'), img = document.getElementById('ss-album-img'), name = document.getElementById('ss-album-name');
        if (!wrap || !img || !name) return;
        wrap.classList.toggle('has', albums.length > 0);
        if (!albums.length) return;
        const a = albums[albumIdx % albums.length];
        img.style.opacity = '0';
        setTimeout(() => { img.src = a.img; name.textContent = a.name; img.style.opacity = '1'; }, 300);
        albumIdx++;
    }

    // === Buy Me a Coffee banner ===
    // Shows in the bottom ticker for COFFEE.showMs every COFFEE.everyMs while live,
    // and right away when someone types !coffee, !bmc, !tip or !support in chat.
    const COFFEE = {
        text: '☕ Buy me a coffee: buymeacoffee.com/raykevin71b',
        everyMs: 10 * 60 * 1000,
        showMs: 45 * 1000
    };
    let coffeeVisibleUntil = 0;
    let lastCoffeeSlot = null;   // which 10-minute mark of uptime we last showed it at
    function showCoffeeBanner() {
        coffeeVisibleUntil = Date.now() + COFFEE.showMs;
        syncActivity();
        setTimeout(syncActivity, COFFEE.showMs + 500);
    }
    let db, rtdb, fs25Rtdb;
    
    window.lastHunterData = null;
    window.lastSniperData = null;
    window.psnGameArt = null;
    window.psnGameTitle = null;
    window.psnCards = {};            // lowercase PSN id -> { online, currentGame, currentGameArt, currentGameHours, gameStatus }

    // === PlayStation data ===
    // The PSN sync (Playstation/psn.js) saves player cards to Ray's playstation-stats database,
    // NOT entertainment-71888 (it deleted the old /psn copy there), and refreshes about every 21 minutes.
    const PSN_SOURCE = {
        config: {
            apiKey: 'AIzaSyBT3RHrZQCcBdcoPpM9hMjuzSB0KBtu5UI',
            authDomain: 'playstation-stats.firebaseapp.com',
            databaseURL: 'https://playstation-stats-default-rtdb.firebaseio.com',
            projectId: 'playstation-stats'
        },
        me: 'wildhorse_spirit',
        friends: ['OneLIVIDMAN', 'Darkwing69420'],
        fields: ['online', 'currentGame', 'currentGameArt', 'currentGameHours', 'gameStatus']
    };

    function isPlayingOnPsn(card) {
        if (!card || !card.online) return false;
        const g = String(card.currentGame || '').trim().toLowerCase();
        return g !== '' && g !== 'dashboard' && g !== 'offline';
    }

    function applyMyPsnCard() {
        const me = window.psnCards[PSN_SOURCE.me.toLowerCase()];
        if (isPlayingOnPsn(me)) {
            window.psnGameTitle = String(me.currentGame).trim();
            window.psnGameArt = formatAssetUrl(me.currentGameArt);
        } else {
            window.psnGameTitle = null;      // not on PlayStation -> overlay switches to Twitch
            window.psnGameArt = null;
        }
    }

    let psnSyncTimer = null;
    function psnChanged() {               // many fields arrive at once; refresh the overlay once
        clearTimeout(psnSyncTimer);
        psnSyncTimer = setTimeout(() => { applyMyPsnCard(); syncActivity(); updateTogetherCards(); checkTrophyProgress(); renderStartingFriends(); }, 400);
    }

    async function startPsnListeners() {
        try {
            const app = firebase.initializeApp(PSN_SOURCE.config, 'psnStats');
            await app.auth().signInAnonymously();
            const token = await app.auth().currentUser.getIdToken();
            // Gamer tags are saved under their exact PSN spelling; look that up once
            let realIds = {};
            try {
                const r = await fetch(`${PSN_SOURCE.config.databaseURL}/psn/usersByGamerTag.json?shallow=true&auth=${encodeURIComponent(token)}`);
                if (r.ok) Object.keys((await r.json()) || {}).forEach(k => { realIds[k.toLowerCase()] = k; });
            } catch (e) { /* fall back to the names as written */ }

            const db = app.database();
            const extra = STARTING.psn.map(p => p.id).filter(id => ![PSN_SOURCE.me, ...PSN_SOURCE.friends].some(n => n.toLowerCase() === id.toLowerCase()));
            [PSN_SOURCE.me, ...PSN_SOURCE.friends, ...extra].forEach(name => {
                const key = name.toLowerCase();
                const realId = realIds[key] || name;
                window.psnCards[key] = window.psnCards[key] || {};
                // my card also gets the game's trophy-list id and recent games (they carry the trophy %)
                const fields = name === PSN_SOURCE.me ? PSN_SOURCE.fields.concat(['commId', 'recentGames']) : PSN_SOURCE.fields;
                fields.forEach(field => {
                    db.ref(`psn/gamertags/${realId}/${field}`).on('value', snap => {
                        window.psnCards[key][field] = snap.val();
                        psnChanged();
                    }, err => console.warn(`PSN ${realId}/${field}:`, err));
                });
            });
        } catch (e) {
            console.warn("PlayStation data unavailable, using Twitch only:", e);
        }
    }

    // Line 626: Protocol Normalizer
    function formatAssetUrl(url) {
        if (!url || typeof url !== 'string') return null;
        const clean = url.trim();
        if (clean.startsWith('//')) return `https:${clean}`;
        if (clean.startsWith('http://') || clean.startsWith('https://')) return clean;
        return null;
    }

    // Line 635: Strobe Engine for Police / Cop Mode
    let copStrobeInterval = null;
    let copStrobePhase = 0;

    function startCopStrobe() {
        if (copStrobeInterval) return;
        copStrobeInterval = setInterval(() => {
            copStrobePhase = (copStrobePhase + 1) % 4;
            let accent, glow, url;
            if (copStrobePhase === 0 || copStrobePhase === 1) {
                accent = '#ef4444';
                glow = 'rgba(239, 68, 68, 0.95)';
                url = '#fca5a5';
            } else {
                accent = '#2563eb';
                glow = 'rgba(37, 99, 235, 0.95)';
                url = '#93c5fd';
            }
            document.documentElement.style.setProperty('--accent', accent);
            document.documentElement.style.setProperty('--glow-color', glow);
            document.documentElement.style.setProperty('--url-accent', url);

            const tickerBox = document.getElementById('center-bottom-ticker-box');
            if (tickerBox) tickerBox.style.borderColor = accent;
        }, 320);
    }

    function stopCopStrobe() {
        if (copStrobeInterval) {
            clearInterval(copStrobeInterval);
            copStrobeInterval = null;
        }
    }

    function isApiErrorResponse(text) {
        if (!text) return true;
        const lower = text.toLowerCase().trim();
        return lower.includes('an error occurred') || 
               lower.includes('user not found') || 
               lower.includes('could not') || 
               lower.includes('rate limit') || 
               lower.includes('404') || 
               lower.includes('500') || 
               lower.startsWith('error');
    }

    // Line 682: Dynamic Timers & Countdown Engine
    function runDynamicWidgets() {
        setInterval(() => {
            const now = new Date();
            const currentYear = now.getFullYear();
            
            const startDate = new Date(currentYear, 6, 1, 0, 0, 0);  
            const targetDate = new Date(currentYear, 6, 18, 0, 0, 0); 
            
            const countdownContainer = document.getElementById('countdown-widget');
            const timerDigits = document.getElementById('countdown-timer-run');
            
            if (countdownContainer && timerDigits) {
                if (now >= startDate && now < targetDate) {
                    const diff = targetDate - now;
                    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
                    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
                    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
                    const seconds = Math.floor((diff % (1000 * 60)) / 1000);
                    
                    const pad = (num) => String(num).padStart(2, '0');
                    timerDigits.innerText = `${pad(days)}:${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
                    countdownContainer.style.display = 'block';
                } else {
                    countdownContainer.style.display = 'none';
                }
            }
            
            const mmdd = now.toLocaleDateString('en-US', { timeZone: APP_CONFIG.timezone, month: '2-digit', day: '2-digit' }).replace('/', '-');
            const alertBox = document.getElementById('birthday-alert');
            
            if (BIRTHDAYS[mmdd]) {
                if (alertBox) {
                    if (BIRTHDAYS[mmdd] === "WEREWOLF3788") {
                        alertBox.innerText = `🎉 HAPPY BIRTHDAY WEREWOLF! 🎉`;
                    } else {
                        alertBox.innerText = `🎉 HAPPY BIRTHDAY ${BIRTHDAYS[mmdd]}! 🎉`;
                    }
                    alertBox.classList.add('active');
                }
            } else {
                if (alertBox) alertBox.classList.remove('active');
            }
        }, 1000);
    }

    function formatUptimeCompact(rawText) {
        if (isApiErrorResponse(rawText) || rawText.toLowerCase().includes('offline')) {
            return "OFFLINE";
        }
        
        const hoursMatch = rawText.match(/(\d+)\s*hour/i);
        const minutesMatch = rawText.match(/(\d+)\s*minute/i);
        const secondsMatch = rawText.match(/(\d+)\s*second/i);
        
        const hours = hoursMatch ? parseInt(hoursMatch[1], 10) : 0;
        const minutes = minutesMatch ? parseInt(minutesMatch[1], 10) : 0;
        const seconds = secondsMatch ? parseInt(secondsMatch[1], 10) : 0;
        
        if (hours === 0 && minutes === 0 && seconds === 0) {
            return rawText.toUpperCase(); 
        }
        
        const pad = (num) => String(num).padStart(2, '0');
        return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
    }

    // Line 746: Friend Activity Poller
    async function checkFriends() {
        for (let friend of APP_CONFIG.friends) {
            try {
                const card = document.getElementById(`friend-${friend}`);
                if (!card) continue;

                const upRes = await fetch(`https://decapi.me/twitch/uptime/${friend}?v=${Date.now()}`);
                const uptime = await upRes.text();
                
                if (isApiErrorResponse(uptime) || uptime.toLowerCase().includes('offline')) {
                    card.classList.remove('live');
                    delete window.friendTwitchGames[friend];
                } else {
                    const gameRes = await fetch(`https://decapi.me/twitch/game/${friend}?v=${Date.now()}`);
                    const game = await gameRes.text();
                    const gameEl = card.querySelector('.friend-game');
                    if (gameEl) {
                        gameEl.innerText = isApiErrorResponse(game) ? "LIVE" : game.toUpperCase();
                    }
                    window.friendTwitchGames[friend] = isApiErrorResponse(game) ? '' : game.trim();

                    const statusRes = await fetch(`https://decapi.me/twitch/status/${friend}?v=${Date.now()}`);
                    const statusText = await statusRes.text();
                    const statusEl = card.querySelector('.friend-status-msg');
                    if (statusEl) {
                        if (!isApiErrorResponse(statusText) && statusText.trim() !== '') {
                            statusEl.innerText = statusText.trim();
                            statusEl.style.display = 'block';
                        } else {
                            statusEl.style.display = 'none';
                        }
                    }

                    card.classList.add('live');
                }
            } catch (e) {
                console.warn("Friend check failed for " + friend, e);
            }
        }
        updateTogetherCards();
    }

    // Line 788: Main Sync Activity Loop (PSN Priority Engine)
    async function syncActivity() {
        try {
            // Fetch Twitch Avatar
            try {
                const pfpEl = document.getElementById('user-pfp');
                if (pfpEl) {
                    const pfpRes = await fetch(`https://decapi.me/twitch/avatar/${APP_CONFIG.twitchUser}?v=${Date.now()}`);
                    if (pfpRes.ok) {
                        const pfpRaw = await pfpRes.text();
                        const pfpUrl = formatAssetUrl(pfpRaw);
                        if (pfpUrl && !isApiErrorResponse(pfpUrl)) {
                            if (pfpEl.src !== pfpUrl) {
                                pfpEl.src = pfpUrl;
                            }
                            pfpEl.style.display = 'block';
                        }
                    }
                }
            } catch (errPfp) {
                console.warn("Avatar fetch error:", errPfp);
            }

            applyMyPsnCard();

            const gameRes = await fetch(`https://decapi.me/twitch/game/${APP_CONFIG.twitchUser}?v=${Date.now()}`);
            const gameRaw = (await gameRes.text()).trim(); 
            const twitchGame = isApiErrorResponse(gameRaw) ? "" : gameRaw.toLowerCase();

            const upRes = await fetch(`https://decapi.me/twitch/uptime/${APP_CONFIG.twitchUser}?v=${Date.now()}`);
            const uptimeRaw = (await upRes.text()).trim();
            const isOffline = isApiErrorResponse(uptimeRaw) || uptimeRaw.toLowerCase().includes('offline');
            noteUptime(isOffline, uptimeRaw);
            
            const uptimeEl = document.getElementById('uptime-widget');
            if (uptimeEl) {
                uptimeEl.innerText = isOffline ? "UPTIME: OFFLINE" : `UPTIME: ${formatUptimeCompact(uptimeRaw)}`;
            }

            // Coffee banner on the stream's uptime clock: 10:00, 20:00, 30:00...
            if (!isOffline) {
                const h = parseInt((uptimeRaw.match(/(\d+)\s*hour/i) || [0, 0])[1], 10);
                const mi = parseInt((uptimeRaw.match(/(\d+)\s*minute/i) || [0, 0])[1], 10);
                const slot = Math.floor((h * 60 + mi) / (COFFEE.everyMs / 60000));
                if (lastCoffeeSlot === null) {
                    lastCoffeeSlot = slot;            // overlay just loaded: wait for the next mark
                } else if (slot > lastCoffeeSlot) {
                    lastCoffeeSlot = slot;
                    coffeeVisibleUntil = Date.now() + COFFEE.showMs;
                    setTimeout(syncActivity, COFFEE.showMs + 500);
                }
            } else {
                lastCoffeeSlot = null;
            }

            // Live viewer count (hidden while offline) + follower count
            try {
                const viewersEl = document.getElementById('viewers-widget');
                if (viewersEl) {
                    if (isOffline) {
                        viewersEl.style.display = 'none';
                    } else {
                        const vRes = await fetch(`https://decapi.me/twitch/viewercount/${APP_CONFIG.twitchUser}?v=${Date.now()}`);
                        const vRaw = (await vRes.text()).trim();
                        if (/^\d+$/.test(vRaw)) {
                            viewersEl.innerText = `VIEWERS: ${vRaw}`;
                            viewersEl.style.display = 'block';
                        }
                    }
                }
                const followersEl = document.getElementById('followers-widget');
                if (followersEl) {
                    const fRes = await fetch(`https://decapi.me/twitch/followcount/${APP_CONFIG.twitchUser}?v=${Date.now()}`);
                    const fRaw = (await fRes.text()).trim();
                    if (/^\d+$/.test(fRaw)) followersEl.innerText = `FOLLOWERS: ${Number(fRaw).toLocaleString('en-US')}`;
                }
            } catch (errCounts) {
                console.warn("Viewer/follower count error:", errCounts);
            }

            try {
                const statusRes = await fetch(`https://decapi.me/twitch/status/${APP_CONFIG.twitchUser}?v=${Date.now()}`);
                const statusRaw = (await statusRes.text()).trim();
                const statusEl = document.getElementById('twitch-status-message');
                
                if (statusEl) {
                    if (!isApiErrorResponse(statusRaw) && statusRaw !== "") {
                        statusEl.innerText = `💬 ${statusRaw.toUpperCase()}`;
                        statusEl.style.display = 'block';
                    } else {
                        statusEl.style.display = 'none';
                    }
                }
            } catch (errStatus) {
                console.warn("Status fetch error:", errStatus);
            }

            // GAME SELECTION: playing on PlayStation? use that game. Otherwise the Twitch category.
            const effectiveGameRaw = window.psnGameTitle || (isApiErrorResponse(gameRaw) ? "" : gameRaw);
            const effectiveGame = effectiveGameRaw.toLowerCase();
            const onPsn = !!window.psnGameTitle;
            window.myGameName = effectiveGameRaw;
            updateTogetherCards();
            themeChatFor(effectiveGameRaw);

            const today = new Date();
            const currentDayNumber = today.getDate();
            const is18th = (currentDayNumber === 18);
            const is17th = (currentDayNumber === 17);
            const isPlayingPoT = effectiveGame.includes('path of titans');
            
            const tickerBox = document.getElementById('center-bottom-ticker-box');
            const tickerTarget = document.getElementById('ticker-text-target');

            if (tickerBox && tickerTarget) {
                if (is18th && isPlayingPoT) {
                    tickerTarget.innerHTML = `<span class="pot-style">Path of Titans Referral Link: https://alderongames.com/refer-a-friend/844-207-993</span>`;
                    tickerBox.style.display = 'flex';
                } else if (is17th && effectiveGame !== "") {
                    tickerTarget.innerHTML = `<span class="support-style">Help me stay successful streaming: https://bit.ly/4wNHJc3</span>`;
                    tickerBox.style.display = 'flex';
                } else if (Date.now() < coffeeVisibleUntil) {
                    tickerTarget.innerHTML = `<span class="coffee-style">${COFFEE.text}</span>`;
                    tickerBox.style.display = 'flex';
                } else {
                    tickerBox.style.display = 'none';
                    tickerTarget.innerHTML = '';
                }
            }

            const forcedGame = (SETTINGS.forceMode || '').toLowerCase();

            let mode = 'default-mode';
            
            // Mode Detection
            if (forcedGame.includes('swat') || forcedGame.includes('police') || forcedGame.includes('ready or not') || forcedGame.includes('cop') || forcedGame.includes('racing') || forcedGame.includes('nfs')) {
                mode = 'cop-mode';
            } else if (forcedGame.includes('hunter') || forcedGame.includes('cotw')) {
                mode = 'hunter-mode';
            } else if (forcedGame.includes('sniper')) {
                mode = 'sniper-mode';
            } else if (forcedGame.includes('farming') || forcedGame.includes('fs25')) {
                mode = 'farming-mode';
            } else if (isPlayingPoT) {
                mode = 'dino-mode';
            } else if (
                effectiveGame.includes('ready or not') || 
                effectiveGame.includes('swat') || 
                effectiveGame.includes('police') || 
                effectiveGame.includes('cop') || 
                effectiveGame.includes('racing') || 
                effectiveGame.includes('need for speed') || 
                effectiveGame.includes('nfs')
            ) {
                mode = 'cop-mode';
            } else if (effectiveGame.includes('sniper elite') || effectiveGame.includes('sniper')) {
                mode = 'sniper-mode';
            } else if (effectiveGame.includes('thehunter') || effectiveGame.includes('call of the wild') || effectiveGame.includes('the hunter') || effectiveGame.includes('cotw')) {
                mode = 'hunter-mode';
            } else if (effectiveGame.includes('farming') || effectiveGame.includes('simulator') || effectiveGame.includes('fs25')) {
                mode = 'farming-mode';
            } else if (effectiveGame.includes('doki') || effectiveGame.includes('barbie')) {
                mode = 'pink-mode'; 
            } else if (effectiveGame.includes('dragon ball') || effectiveGame.includes('anime')) {
                mode = 'anime-mode'; 
            } else if (effectiveGame.includes('doom') || effectiveGame.includes('infamous') || effectiveGame.includes('uncharted')) {
                mode = 'action-mode';
            } else if (effectiveGame.includes('resident evil') || effectiveGame.includes('horror') || effectiveGame.includes('dead by daylight')) {
                mode = 'horror-mode';
            } else if (effectiveGame.includes('marvel') || effectiveGame.includes('spider-man') || effectiveGame.includes('batman')) {
                mode = 'superhero-mode';
            } else if (effectiveGame.includes('tekken') || effectiveGame.includes('mortal kombat') || effectiveGame.includes('fighting')) {
                mode = 'fighting-mode';
            } else if (effectiveGame.includes('stray') || effectiveGame.includes('nature')) {
                mode = 'nature-mode';
            } else if (effectiveGame.includes('elden ring') || effectiveGame.includes('hogwarts') || effectiveGame.includes('fantasy')) {
                mode = 'fantasy-mode';
            } else if (effectiveGame.includes('assassin') || effectiveGame.includes('hitman') || effectiveGame.includes('division')) {
                mode = 'stealth-mode';
            } else if (effectiveGame.includes('zombie') || effectiveGame.includes('walking dead')) {
                mode = 'zombie-mode';
            } else if (effectiveGame.includes('sonic')) {
                mode = 'sonic-mode'; 
            } else if (effectiveGame.includes('pirate') || effectiveGame.includes('sea of thieves')) {
                mode = 'pirate-mode';
            } else if (effectiveGame.includes('speed')) {
                mode = 'speed-mode';
            }

            document.body.className = mode;
            if (effectiveGame.includes('ghost')) document.body.classList.add('ghostly-pulse');
            activeGameMode = mode;

            // Handle Siren Strobe Loop vs Static Theme Colors
            if (mode === 'cop-mode') {
                startCopStrobe();
            } else {
                stopCopStrobe();
                const colors = {
                    'dino-mode': { accent: '#14b8a6', glow: 'rgba(20, 184, 166, 0.8)', url: '#5eead4' },
                    'pink-mode': { accent: '#f472b6', glow: 'rgba(244, 114, 182, 0.8)', url: '#f9a8d4' },
                    'anime-mode': { accent: '#f59e0b', glow: 'rgba(245, 158, 11, 0.8)', url: '#fbbf24' },
                    'action-mode': { accent: '#ef4444', glow: 'rgba(239, 68, 68, 0.8)', url: '#fca5a5' },
                    'horror-mode': { accent: '#7f1d1d', glow: 'rgba(127, 29, 29, 0.9)', url: '#b91c1c' },
                    'superhero-mode': { accent: '#2563eb', glow: 'rgba(37, 99, 235, 0.8)', url: '#fbbf24' },
                    'fighting-mode': { accent: '#ea580c', glow: 'rgba(234, 88, 12, 0.8)', url: '#fde047' },
                    'nature-mode': { accent: '#15803d', glow: 'rgba(21, 128, 61, 0.8)', url: '#86efac' },
                    'fantasy-mode': { accent: '#7c3aed', glow: 'rgba(124, 58, 237, 0.8)', url: '#fbbf24' },
                    'stealth-mode': { accent: '#374151', glow: 'rgba(55, 65, 81, 0.8)', url: '#10b981' },
                    'zombie-mode': { accent: '#4d7c0f', glow: 'rgba(77, 124, 15, 0.8)', url: '#94a3b8' },
                    'sonic-mode': { accent: '#1d4ed8', glow: 'rgba(29, 78, 216, 0.8)', url: '#fbbf24' },
                    'pirate-mode': { accent: '#D4AF37', glow: 'rgba(212, 175, 55, 0.8)', url: '#00CED1' },
                    'speed-mode': { accent: '#ff0000', glow: 'rgba(255, 0, 0, 0.8)', url: '#ffffff' },
                    'farming-mode': { accent: '#1b5e20', glow: 'rgba(27, 94, 32, 0.8)', url: '#8bc34a' },
                    'hunter-mode': { accent: '#228B22', glow: 'rgba(34, 139, 34, 0.8)', url: '#4ade80' },
                    'sniper-mode': { accent: '#0284c7', glow: 'rgba(2, 132, 199, 0.8)', url: '#38bdf8' },
                    'default-mode': { accent: '#9333ea', glow: 'rgba(147, 51, 234, 0.8)', url: '#d8b4fe' }
                };

                setAccentVars((!SETTINGS.forceMode && gameThemeColors) || colors[mode] || colors['default-mode']);
            }
            applyHolidayColors(mode);
            renderHoliday();
            
            // Set Activity Name directly from PSN currentGame
            const activityEl = document.getElementById('current-activity');
            if (activityEl) {
                if (effectiveGameRaw !== "") {
                    activityEl.innerText = effectiveGameRaw.toUpperCase();
                    activityEl.style.display = 'block';
                } else {
                    activityEl.style.display = 'none';      // no game anywhere -> hide it
                }
            }
            const meCard = window.psnCards[PSN_SOURCE.me.toLowerCase()] || {};
            const statusLine = document.getElementById('psn-game-status');
            const hoursLine = document.getElementById('psn-hours');
            if (statusLine) {
                const st = onPsn ? String(meCard.gameStatus || '').trim() : '';
                statusLine.textContent = st;
                statusLine.style.display = st ? 'block' : 'none';
            }
            if (hoursLine) {
                const hrs = onPsn ? String(meCard.currentGameHours || '').trim() : '';
                const show = hrs && !/^0\s*hrs?$/i.test(hrs);
                hoursLine.textContent = show ? `⏱ ${hrs} PLAYED` : '';
                hoursLine.style.display = show ? 'block' : 'none';
            }

            const fsMap = document.getElementById('fs-map-widget');
            const fsServer = document.getElementById('fs-server-widget');
            const fsSlots = document.getElementById('fs-slots-widget');

            if (fsMap) fsMap.style.display = (mode === 'farming-mode') ? 'block' : 'none';
            if (fsServer) fsServer.style.display = (mode === 'farming-mode') ? 'block' : 'none';
            if (fsSlots) fsSlots.style.display = (mode === 'farming-mode') ? 'block' : 'none';

            // REST Fallback for fs25-a3563 Realtime Database
            if (mode === 'farming-mode') {
                try {
                    const playersRes = await fetch(`https://fs25-a3563-default-rtdb.firebaseio.com/fs25/serverStatus/activePlayerCount.json?v=${Date.now()}`);
                    if (playersRes.ok) {
                        const countVal = await playersRes.json();
                        if (countVal !== null && fsSlots) {
                            fsSlots.innerText = `PLAYERS: ${countVal}`;
                        }
                    }
                } catch (errSlots) { console.warn("FS25 activePlayerCount REST issue:", errSlots); }

                try {
                    const serverRes = await fetch(`https://fs25-a3563-default-rtdb.firebaseio.com/fs25/serverName.json?v=${Date.now()}`);
                    if (serverRes.ok) {
                        const serverNameVal = await serverRes.json();
                        if (serverNameVal && fsServer) {
                            fsServer.innerText = `SERVER: ${String(serverNameVal).toUpperCase()}`;
                        }
                    }
                } catch (errServer) { console.warn("FS25 serverName REST issue:", errServer); }

                try {
                    const mapRes = await fetch(`https://fs25-a3563-default-rtdb.firebaseio.com/fs25/mapName.json?v=${Date.now()}`);
                    if (mapRes.ok) {
                        const mapNameVal = await mapRes.json();
                        if (mapNameVal && fsMap) {
                            fsMap.innerText = `MAP: ${String(mapNameVal).toUpperCase()}`;
                        }
                    }
                } catch (errMap) { console.warn("FS25 mapName REST issue:", errMap); }
            }

            // POSTER RESOLUTION: PlayStation art -> Twitch category art -> Steam poster -> Twitch fallback card
            const psnArt = onPsn ? window.psnGameArt : null;
            const boxArt = document.getElementById('game-boxart');
            const twitchPoster = document.getElementById('twitch-poster');

            if (boxArt) {
                const candidates = [];
                if (psnArt) candidates.push(psnArt);
                if (effectiveGame !== "") {
                    const matchedKey = Object.keys(GAME_ART_FALLBACKS).find(k => effectiveGame.includes(k));
                    const twitchArt = await getTwitchBoxArt(effectiveGameRaw);
                    if (twitchArt) candidates.push(twitchArt);
                    if (matchedKey) candidates.push(...GAME_ART_FALLBACKS[matchedKey]);
                }
                const usable = candidates.filter(u => u && !failedArtUrls.has(u));

                const showTwitchCard = () => {
                    boxArt.style.display = 'none';
                    if (twitchPoster) {
                        const liveTag = document.getElementById('tp-live');
                        if (liveTag) liveTag.style.display = isOffline ? 'none' : 'inline-block';
                        twitchPoster.style.display = 'flex';
                    }
                };

                if (effectiveGameRaw === "") {
                    boxArt.style.display = 'none';            // no game -> hide the poster too
                    if (twitchPoster) twitchPoster.style.display = 'none';
                } else if (usable.length === 0) {
                    showTwitchCard();
                } else {
                    boxArt.onload = () => {
                        boxArt.style.display = 'block';
                        if (twitchPoster) twitchPoster.style.display = 'none';
                    };
                    boxArt.onerror = () => {
                        failedArtUrls.add(boxArt.src);
                        console.warn("Poster failed to load:", boxArt.src);
                        const next = usable.find(u => !failedArtUrls.has(u));
                        if (next) boxArt.src = next;
                        else showTwitchCard();
                    };
                    if (boxArt.src !== usable[0]) boxArt.src = usable[0];
                }
            }

            const hud = document.getElementById('stats-hud');
            if (hud) {
                if (activeGameMode === 'hunter-mode') {
                    if (window.lastHunterData) renderHunterCOTW(window.lastHunterData);
                } else if (activeGameMode === 'sniper-mode') {
                    if (window.lastSniperData) renderSniperElite5(window.lastSniperData);
                } else {
                    hud.classList.remove('active');
                }
            }

        } catch (e) { console.warn("Sync error", e); }
    }

    // Line 1058: theHunter COTW HUD Rendering
    function renderHunterCOTW(data) {
        if (data) window.lastHunterData = data;
        else data = window.lastHunterData;

        const hud = document.getElementById('stats-hud');
        if (!hud) return;
        
        if (activeGameMode !== 'hunter-mode' || !data) { 
            hud.classList.remove('active'); 
            return; 
        }

        let html = `<div class="stat-header">TROPHIES</div>`;
        let hasTrophies = false;
        
        const lowerData = {};
        for(let key in data) { lowerData[key.toLowerCase()] = data[key]; }

        APP_CONFIG.cotwOrder.forEach(t => {
            const val = lowerData[t.id] !== undefined ? parseInt(lowerData[t.id], 10) : 0;
            if (t.id === 'greatone' && val === 0) return;
            
            html += `<div class="stat-pill"><span class="stat-icon">${t.icon}</span><span class="stat-val">${val}</span></div>`;
            hasTrophies = true;
        });

        if (hasTrophies) {
            hud.innerHTML = html;
            hud.classList.add('active');
        } else {
            hud.classList.remove('active');
        }
    }

    // Line 1094: Sniper Elite 5 HUD Rendering
    function renderSniperElite5(data) {
        window.lastSniperData = data;
        const hud = document.getElementById('stats-hud');
        if (!hud) return;

        if (activeGameMode !== 'sniper-mode' || !data) { 
            hud.classList.remove('active'); 
            return; 
        }

        const activeMissionRaw = data.activeMission || data.Activemission || data.activemission || data.Mission || data.mission || "3: SPY ACADEMY";
        const activeMission = String(activeMissionRaw).toUpperCase();

        let missionNum = 3;
        const numMatch = activeMissionRaw.match(/^(\d+)/) || activeMissionRaw.match(/m(\d+)/i) || activeMissionRaw.match(/mission\s*(\d+)/i);
        if (numMatch && numMatch[1]) {
            missionNum = parseInt(numMatch[1], 10);
        }

        const missionPrefix = `m${missionNum}_`;

        let progressArr = [];
        if (Array.isArray(data.progress)) {
            progressArr = data.progress;
        } else if (data.progress && typeof data.progress === 'object') {
            progressArr = Object.values(data.progress);
        } else {
            Object.keys(data).forEach(k => {
                if (data[k] && typeof data[k] === 'object' && data[k].id) {
                    progressArr.push(data[k]);
                }
            });
        }

        const collectedMap = {};
        const countMap = {};
        progressArr.forEach(item => {
            if (item && item.id) {
                const isCollected = (item.collected === true || item.collected === "true" || item.collected === 1);
                const itemId = String(item.id).toLowerCase();
                collectedMap[itemId] = isCollected;
                if (item.count !== undefined) {
                    countMap[itemId] = Number(item.count);
                }
            }
        });

        const categories = [
            { code: 'pl', icon: '✉️', label: 'Letters' },
            { code: 'cd', icon: '📁', label: 'Docs' },
            { code: 'se', icon: '🦅', label: 'Eagles' },
            { code: 'hi', icon: '🔍', label: 'Items' },
            { code: 'wb', icon: '🔧', label: 'Benches' }
        ];

        let html = `<div class="stat-header">${activeMission}</div>`;

        categories.forEach(cat => {
            const masterMatching = SE5_MASTER_ITEMS.filter(item => item.m === missionNum && item.type === cat.code);
            const maxVal = masterMatching.length > 0 ? masterMatching.length : (cat.code === 'pl' || cat.code === 'cd' ? 5 : 3);
            
            let collectedCount = 0;
            if (masterMatching.length > 0) {
                masterMatching.forEach(mItem => {
                    if (collectedMap[mItem.id.toLowerCase()]) {
                        collectedCount++;
                    }
                });
            } else {
                const catPrefix = `${missionPrefix}${cat.code}`;
                Object.keys(collectedMap).forEach(key => {
                    if (key.startsWith(catPrefix) && collectedMap[key]) {
                        collectedCount++;
                    }
                });
            }

            html += `<div class="stat-pill"><span class="stat-icon" title="${cat.label}">${cat.icon}</span><span class="stat-val">${collectedCount}/${maxVal}</span></div>`;
        });

        const lsConfig = SE5_LONGSHOT_CONFIG[missionNum];
        if (lsConfig) {
            const formatLongShotDisplay = (targetVal, userVal) => {
                const diff = userVal - targetVal;
                let diffText = '';
                if (diff > 0) {
                    diffText = `(+${diff}m)`;
                } else if (diff < 0) {
                    diffText = `(${diff}m)`;
                } else {
                    diffText = `(Met)`;
                }
                const fireBadge = userVal >= targetVal ? '🔥' : '';
                return `${targetVal}m | ${userVal}m ${diffText} ${fireBadge}`.trim();
            };

            const stdCount = countMap[lsConfig.id.toLowerCase()] || 0;
            html += `
                <div class="stat-pill longshot-pill">
                    <span class="stat-icon" title="Standard Long Shot (Target | My Shot)">🎯</span>
                    <span class="stat-val-longshot">${formatLongShotDisplay(lsConfig.target, stdCount)}</span>
                </div>
            `;

            if (lsConfig.authId) {
                const authCount = countMap[lsConfig.authId.toLowerCase()] || 0;
                html += `
                    <div class="stat-pill longshot-auth-pill">
                        <span class="stat-icon" title="Authentic Long Shot (Target | My Shot)">🎯</span>
                        <span class="stat-val-longshot-auth">${formatLongShotDisplay(lsConfig.authTarget, authCount)}</span>
                    </div>
                `;
            }
        }

        hud.innerHTML = html;
        hud.classList.add('active');
    }

    // === Twitch chat alerts (anonymous read-only chat connection, no key needed) ===
    const alertQueue = [];
    let alertShowing = false;
    let ALERT_MS = 6000;

    function escapeHtml(t) {
        return String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function queueAlert(title, sub, kind) {
        alertQueue.push({ title, sub, kind });
        if (!alertShowing) showNextAlert();
    }

    function showNextAlert() {
        const box = document.getElementById('twitch-alert-box');
        const next = alertQueue.shift();
        if (!box || !next) { alertShowing = false; return; }
        alertShowing = true;
        box.querySelector('.ta-title').textContent = next.title;
        const subEl = box.querySelector('.ta-sub');
        subEl.textContent = next.sub || '';
        subEl.style.display = next.sub ? 'block' : 'none';
        box.classList.toggle('first-chat', next.kind === 'first');
        box.classList.add('show');
        setTimeout(() => {
            box.classList.remove('show');
            setTimeout(showNextAlert, 600);
        }, next.kind === 'first' ? 4500 : ALERT_MS);
    }

    function parseIrcLine(line) {
        const msg = { tags: {}, prefix: '', command: '', params: [] };
        let rest = line;
        if (rest.startsWith('@')) {
            const sp = rest.indexOf(' ');
            rest.slice(1, sp).split(';').forEach(kv => {
                const i = kv.indexOf('=');
                const k = i === -1 ? kv : kv.slice(0, i);
                const v = i === -1 ? '' : kv.slice(i + 1).replace(/\\s/g, ' ').replace(/\\:/g, ';').replace(/\\\\/g, '\\');
                msg.tags[k] = v;
            });
            rest = rest.slice(sp + 1);
        }
        if (rest.startsWith(':')) {
            const sp = rest.indexOf(' ');
            msg.prefix = rest.slice(1, sp);
            rest = rest.slice(sp + 1);
        }
        const trailingIdx = rest.indexOf(' :');
        let trailing = null;
        if (trailingIdx !== -1) { trailing = rest.slice(trailingIdx + 2); rest = rest.slice(0, trailingIdx); }
        const parts = rest.split(' ').filter(Boolean);
        msg.command = parts.shift() || '';
        msg.params = parts;
        if (trailing !== null) msg.params.push(trailing);
        return msg;
    }

    function handleChatMessage(m) {
        const name = m.tags['display-name'] || (m.prefix.split('!')[0]) || 'Someone';
        const text = m.params[m.params.length - 1] || '';

        if (m.command === 'USERNOTICE') {
            const id = m.tags['msg-id'];
            const months = m.tags['msg-param-cumulative-months'];
            const recipient = m.tags['msg-param-recipient-display-name'];
            const count = m.tags['msg-param-mass-gift-count'];
            const viewers = m.tags['msg-param-viewerCount'];
            const raider = m.tags['msg-param-displayName'] || name;
            if (id === 'sub') queueAlert(`⭐ ${name} just subscribed!`, text, 'sub');
            else if (id === 'resub') queueAlert(`⭐ ${name} resubscribed${months ? ` for ${months} months` : ''}!`, text, 'sub');
            else if (id === 'subgift') queueAlert(`🎁 ${name} gifted a sub to ${recipient || 'someone'}!`, '', 'gift');
            else if (id === 'submysterygift') queueAlert(`🎁 ${name} gifted ${count || 'some'} subs!`, 'Thank you!', 'gift');
            else if (id === 'raid') queueAlert(`🚨 ${raider} is raiding!`, `with ${viewers || 'some'} viewer${viewers === '1' ? '' : 's'}`, 'raid');
            return;
        }

        if (m.command === 'CLEARMSG') { removeChatMessages({ id: m.tags['target-msg-id'] }); return; }
        if (m.command === 'CLEARCHAT') { removeChatMessages({ user: m.params[1] }); return; }

        if (m.command === 'PRIVMSG') {
            const ircEmotes = [];
            String(m.tags['emotes'] || '').split('/').filter(Boolean).forEach(part => {
                const [eid, ranges] = part.split(':');
                (ranges || '').split(',').forEach(r => {
                    const [a, b] = r.split('-').map(Number);
                    if (!isNaN(a) && !isNaN(b)) ircEmotes.push({ start: a, end: b, url: `https://static-cdn.jtvnw.net/emoticons/v2/${eid}/default/dark/2.0` });
                });
            });
            addChatMessage({ id: m.tags['id'], user: m.prefix.split('!')[0], name, color: m.tags['color'], text, emotes: ircEmotes });
            if (/^!(coffee|bmc|tip|support)\b/i.test(text.trim())) showCoffeeBanner();
            const bits = parseInt(m.tags['bits'] || '0', 10);
            if (bits > 0) {
                queueAlert(`💎 ${name} cheered ${bits} bit${bits === 1 ? '' : 's'}!`, text.replace(/\b[a-z]+\d+\b/gi, '').trim(), 'bits');
            } else if (m.tags['first-msg'] === '1' && SETTINGS.alertFirstChat) {
                queueAlert(`👋 First time chatter: ${name}`, text, 'first');
            }
        }
    }

    function connectTwitchChat() {
        let ws;
        try { ws = new WebSocket('wss://irc-ws.chat.twitch.tv:443'); }
        catch (e) { console.warn('Chat connect error:', e); return setTimeout(connectTwitchChat, 10000); }

        ws.onopen = () => {
            ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
            ws.send('PASS SCHMOOPIIE');
            ws.send(`NICK justinfan${Math.floor(10000 + Math.random() * 80000)}`);
            ws.send(`JOIN #${APP_CONFIG.twitchUser.toLowerCase()}`);
        };
        ws.onmessage = (ev) => {
            String(ev.data).split('\r\n').forEach(line => {
                if (!line) return;
                if (line.startsWith('PING')) { ws.send(line.replace('PING', 'PONG')); return; }
                try { handleChatMessage(parseIrcLine(line)); } catch (e) { console.warn('Chat parse error:', e, line); }
            });
        };
        ws.onclose = () => setTimeout(connectTwitchChat, 5000);
        ws.onerror = () => { try { ws.close(); } catch (e) {} };
    }

    // Test with the "Preview my alerts" field, or StreamElements' own Emulate buttons
    function runTestAlerts() {
        queueAlert('⭐ TestUser just subscribed!', 'Love the stream!', 'sub');
        queueAlert('🎁 TestUser gifted 5 subs!', 'Thank you!', 'gift');
        queueAlert('🚨 Phoenix_Darkfire is raiding!', 'with 12 viewers', 'raid');
        queueAlert('💎 TestUser cheered 100 bits!', 'GG!', 'bits');
        queueAlert('👋 First time chatter: NewViewer', 'hey werewolf!', 'first');
    }

    // Line 1208: DOM Ready Initialization & Multi-Database Listeners
    function buildFriendCards() {
        const list = document.getElementById('friends-list');
        if (!list) return;
        list.innerHTML = '';
        APP_CONFIG.friends.forEach(login => {
            const card = document.createElement('div');
            card.className = 'friend-card';
            card.id = `friend-${login}`;
            card.innerHTML = `
                <div class="friend-header-row"><div class="live-dot"></div><div class="friend-name-row"></div></div>
                <div class="friend-game">OFFLINE</div>
                <div class="friend-status-msg"></div>
                <div class="friend-together-tag"></div>`;
            card.querySelector('.friend-name-row').textContent = login.toUpperCase();
            card.querySelector('.friend-together-tag').textContent = `🤝 SAME GAME AS ${APP_CONFIG.twitchUser.toUpperCase()}`;
            list.appendChild(card);
        });
    }

    let overlayStarted = false;
    function startOverlay() {
        if (overlayStarted) return;
        overlayStarted = true;
        buildFriendCards();
        const tpUser = document.querySelector('#twitch-poster .tp-user');
        if (tpUser) tpUser.textContent = APP_CONFIG.twitchUser.toUpperCase();
        if (typeof firebase !== 'undefined') {
            try {
                const primaryApp = firebase.initializeApp(APP_CONFIG.firebasePrimary);
                db = primaryApp.firestore();
                rtdb = primaryApp.database();

                primaryApp.auth().signInAnonymously().catch(err => {
                    console.warn("Primary Auth initialization fallback:", err);
                });

                const fs25App = firebase.initializeApp(APP_CONFIG.firebaseFS25, 'fs25App');
                fs25Rtdb = fs25App.database();

                setupDatabaseListeners();
                startPsnListeners();
                loadAlbums();
            } catch (errInit) {
                console.error("Firebase multi-app init error:", errInit);
            }
        }
        
        runDynamicWidgets();
        renderHoliday();
        themeChatFor('offline');
        setInterval(renderHoliday, 60000);   // flips on/off at midnight

        // Chat, subs, bits and raids arrive through StreamElements events (see onEventReceived below),
        // so the overlay doesn't open its own chat connection here.
        if (SETTINGS.testAlerts) setTimeout(runTestAlerts, 2000);
        if (SETTINGS.testTrophy) setTimeout(() => showTrophyPop({ name: 'Farming Simulator 25', pct: 30, earned: 14, total: 46 }), 3000);
        renderStartingFriends();
        setInterval(tickStarting, 1000);
        setInterval(() => { if (startingLeftMs() > 0) refreshStartingTwitch(); }, 60000);
        setInterval(() => { if (startingLeftMs() > 0) showAlbum(); }, 6000);
        
        syncActivity();
        setTimeout(syncActivity, 1500);
        setTimeout(syncActivity, 4000);
        setTimeout(syncActivity, 8000);

        checkFriends();
        
        setInterval(syncActivity, 15000); 
        setInterval(checkFriends, 60000); 
    }

    function setupDatabaseListeners() {
        if (!db || !rtdb) return;

        // Primary DB: COTW Ranks Firestore
        try {
            db.collection('users')
              .doc(APP_CONFIG.dbUser)
              .collection('platform')
              .doc('playstation')
              .collection('progress')
              .doc('COTW_Ranks')
              .onSnapshot(doc => { 
                  if (doc.exists) renderHunterCOTW(doc.data()); 
              }, err => console.warn("COTW Firestore issue:", err));
        } catch (eCotw) { console.warn("COTW setup error:", eCotw); }

        // Primary DB: Sniper Elite 5 Firestore Listener
        try {
            db.collection('users')
              .doc(APP_CONFIG.dbUser)
              .collection('platform')
              .doc('playstation')
              .collection('progress')
              .doc('sniper-elite-5')
              .onSnapshot(doc => { 
                  if (doc.exists) renderSniperElite5(doc.data()); 
              }, err => console.warn("Sniper Elite Firestore issue:", err));
        } catch (eSe5) { console.warn("SE5 setup error:", eSe5); }

        // Dedicated FS25 RTDB Listeners (project fs25-a3563)
        if (fs25Rtdb) {
            try {
                // Node: /fs25/serverStatus/activePlayerCount
                fs25Rtdb.ref('fs25/serverStatus/activePlayerCount').on('value', snapshot => {
                    const countVal = snapshot.val();
                    const slotsEl = document.getElementById('fs-slots-widget');
                    if (slotsEl && countVal !== null) {
                        slotsEl.innerText = `PLAYERS: ${countVal}`;
                    }
                }, err => console.warn("FS25 activePlayerCount RTDB issue:", err));

                // Node: /fs25/serverName
                fs25Rtdb.ref('fs25/serverName').on('value', snapshot => {
                    const serverNameVal = snapshot.val();
                    const serverEl = document.getElementById('fs-server-widget');
                    if (serverEl && serverNameVal) {
                        serverEl.innerText = `SERVER: ${String(serverNameVal).toUpperCase()}`;
                    }
                }, err => console.warn("FS25 serverName RTDB issue:", err));

                // Node: /fs25/mapName
                fs25Rtdb.ref('fs25/mapName').on('value', snapshot => {
                    const mapNameVal = snapshot.val();
                    const mapEl = document.getElementById('fs-map-widget');
                    if (mapEl && mapNameVal) {
                        mapEl.innerText = `MAP: ${String(mapNameVal).toUpperCase()}`;
                    }
                }, err => console.warn("FS25 mapName RTDB issue:", err));
            } catch (eFs25) {
                console.warn("FS25 listeners setup error:", eFs25);
            }
        }
    }


    // ================= StreamElements hooks =================
    const listOf = (v) => String(v || '').split(/[\s,]+/).map(x => x.trim()).filter(Boolean);

    window.addEventListener('onWidgetLoad', (obj) => {
        const f = (obj && obj.detail && obj.detail.fieldData) || {};
        if (f.twitchUser) APP_CONFIG.twitchUser = String(f.twitchUser).trim().toLowerCase();
        if (f.twitchFriends !== undefined) APP_CONFIG.friends = listOf(f.twitchFriends).map(x => x.toLowerCase());
        if (f.psnMe) PSN_SOURCE.me = String(f.psnMe).trim();
        if (f.friendPsn !== undefined) {
            FRIEND_PSN = {};
            listOf(f.friendPsn).forEach(pair => {
                const [tw, psn] = pair.split('=');
                if (tw && psn) FRIEND_PSN[tw.trim().toLowerCase()] = psn.trim();
            });
            PSN_SOURCE.friends = Object.values(FRIEND_PSN);
        }
        if (f.coffeeText) COFFEE.text = f.coffeeText;
        if (f.coffeeEveryMin) COFFEE.everyMs = Number(f.coffeeEveryMin) * 60 * 1000;
        if (f.coffeeShowSec) COFFEE.showMs = Number(f.coffeeShowSec) * 1000;
        if (f.alertSeconds) ALERT_MS = Number(f.alertSeconds) * 1000;
        SETTINGS.forceMode = f.forceMode || '';
        SETTINGS.holiday = f.holiday || 'auto';
        SETTINGS.testAlerts = f.testAlerts === true || f.testAlerts === 'true';
        SETTINGS.alertFirstChat = f.alertFirstChat !== false && f.alertFirstChat !== 'false';
        SETTINGS.alertFollows = f.alertFollows !== false && f.alertFollows !== 'false';
        SETTINGS.alertTips = f.alertTips !== false && f.alertTips !== 'false';
        CHAT.enabled = f.chatEnabled !== false && f.chatEnabled !== 'false';
        if (f.chatMax) CHAT.max = Number(f.chatMax);
        if (f.chatFadeSec !== undefined && f.chatFadeSec !== '') CHAT.fadeSec = Number(f.chatFadeSec);
        CHAT.hideCommands = f.chatHideCommands !== false && f.chatHideCommands !== 'false';
        CHAT.hideUsers = listOf(f.chatHideUsers).map(x => x.toLowerCase());
        if (f.viewerFx !== undefined) {
            VIEWER_FX = {};
            String(f.viewerFx).split(',').forEach(pair => { const i = pair.indexOf('='); if (i > 0) VIEWER_FX[pair.slice(0, i).trim().toLowerCase()] = pair.slice(i + 1).trim(); });
        }
        if (f.startingMinutes !== undefined && f.startingMinutes !== '') STARTING.minutes = Math.max(0, Math.min(5, Number(f.startingMinutes) || 0));
        if (f.startingTwitch !== undefined) STARTING.twitch = listOf(f.startingTwitch).map(x => x.toLowerCase());
        if (f.startingPsn !== undefined) STARTING.psn = listOf(f.startingPsn).map(pair => { const [a, b] = pair.split('='); return b ? { label: a.trim(), id: b.trim() } : { label: a.trim(), id: a.trim() }; });
        STARTING.preview = f.startingPreview === true || f.startingPreview === 'true';
        TROPHY.enabled = f.trophyPop !== false && f.trophyPop !== 'false';
        if (f.trophyStep) TROPHY.stepPct = Math.max(1, Number(f.trophyStep));
        if (f.trophyShowSec) TROPHY.showMs = Number(f.trophyShowSec) * 1000;
        SETTINGS.testTrophy = f.trophyTest === true || f.trophyTest === 'true';
        startOverlay();
    });

    // Alerts come from StreamElements, which also gives us follows and tips (no Twitch key needed)
    window.addEventListener('onEventReceived', (obj) => {
        const d = obj && obj.detail;
        if (!d) return;
        const ev = d.event || {};
        const name = ev.displayName || ev.name || ev.username || 'Someone';
        switch (d.listener) {
            case 'follower-latest':
                if (SETTINGS.alertFollows) queueAlert(`💜 ${name} just followed!`, 'Welcome to the pack!', 'follow');
                break;
            case 'subscriber-latest':
                if (ev.isCommunityGift) break;                         // part of a bulk gift already shown
                if (ev.bulkGifted) queueAlert(`🎁 ${ev.sender || name} gifted ${ev.amount} subs!`, 'Thank you!', 'gift');
                else if (ev.gifted) queueAlert(`🎁 ${ev.sender || 'Someone'} gifted a sub to ${name}!`, '', 'gift');
                else if (Number(ev.amount) > 1) queueAlert(`⭐ ${name} resubscribed for ${ev.amount} months!`, ev.message || '', 'sub');
                else queueAlert(`⭐ ${name} just subscribed!`, ev.message || '', 'sub');
                break;
            case 'cheer-latest':
                queueAlert(`💎 ${name} cheered ${ev.amount} bit${Number(ev.amount) === 1 ? '' : 's'}!`, (ev.message || '').replace(/\b[a-z]+\d+\b/gi, '').trim(), 'bits');
                break;
            case 'raid-latest':
                queueAlert(`🚨 ${name} is raiding!`, `with ${ev.amount} viewer${Number(ev.amount) === 1 ? '' : 's'}`, 'raid');
                break;
            case 'tip-latest':
                if (SETTINGS.alertTips) queueAlert(`☕ ${name} tipped $${Number(ev.amount || 0).toFixed(2)}!`, ev.message || 'Thank you!', 'tip');
                break;
            case 'delete-message':
                removeChatMessages({ id: ev.msgId });
                break;
            case 'delete-messages':
                removeChatMessages({ user: ev.userId && ev.nick ? ev.nick : ev.userId });
                break;
            case 'message': {
                const data = ev.data || {};
                const tags = data.tags || {};
                const text = String(data.text || '');
                // SE emotes: [{ name, urls: { '1': url, '2': url, '4': url } }] -> mark every place the name appears
                const seEmotes = [];
                const chars = Array.from(text);
                (data.emotes || []).forEach(e => {
                    const url = e.urls && (e.urls['2'] || e.urls['1'] || e.urls['4']);
                    if (!url || !e.name) return;
                    const words = text.split(' ');
                    let pos = 0;
                    words.forEach(w => {
                        const len = Array.from(w).length;
                        if (w === e.name) seEmotes.push({ start: pos, end: pos + len - 1, url });
                        pos += len + 1;
                    });
                });
                addChatMessage({ id: data.msgId, user: data.nick, name: data.displayName || data.nick, color: data.displayColor, text, emotes: seEmotes });
                if (/^!(coffee|bmc|tip|support)\b/i.test(text.trim())) showCoffeeBanner();
                if (tags['first-msg'] === '1' && SETTINGS.alertFirstChat) {
                    queueAlert(`👋 First time chatter: ${data.displayName || name}`, text, 'first');
                }
                break;
            }
        }
    });