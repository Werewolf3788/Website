/* Wildlands Story Missions guide + completion tracker.
 * Catalog: public/games/wildlands-story-missions.json
 * Ticks live in appState.missions and save on the current platform doc only. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.WWWildlandsStoryMissions = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const APPROACHES = ['stealth_required', 'stealth_recommended', 'loud_ok'];
    const FAILS = ['instant_fail_detection', 'keep_alive', 'no_escape', 'timed', 'escort_defend', 'squad_wipe_resets'];
    const FAIL_FILTERS = [
        { id: 'instant_fail_detection', label: 'Instant-Fail Stealth' },
        { id: 'timed', label: 'Timed' },
        { id: 'keep_alive', label: 'Keep Alive' }
    ];
    const UI = { province: '', approach: '', fail: '', q: '', incomplete: false, openGroups: {} };

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
    function catalogOf(data) {
        if (!data) return null;
        if (data.storyMissions && Array.isArray(data.storyMissions.missions)) return data.storyMissions;
        if (data.story_missions && Array.isArray(data.story_missions.missions)) return data.story_missions;
        return null;
    }
    function missionsOf(cat) {
        return (cat && Array.isArray(cat.missions) ? cat.missions : []).filter(m => m && m.id && m.title);
    }
    function provincesOf(cat) {
        return (cat && Array.isArray(cat.provinces) ? cat.provinces : []).filter(p => p && p.name);
    }
    function isDone(st, id) {
        return !!(st && st.missions && st.missions[id] && st.missions[id].completed);
    }
    function campaignMissions(cat) {
        return missionsOf(cat).filter(m => m.kind !== 'special');
    }
    function progressOf(st, list) {
        const total = list.length;
        const done = list.filter(m => isDone(st, m.id)).length;
        return { done, total, label: total ? `${done}/${total}` : '0/0' };
    }
    function provinceProgress(st, cat, name) {
        return progressOf(st, missionsOf(cat).filter(m => m.province === name && m.kind !== 'special'));
    }
    function campaignProgress(st, cat) {
        return progressOf(st, campaignMissions(cat));
    }
    function overallProgress(st, cat) {
        return progressOf(st, missionsOf(cat));
    }
    function completionKey(platform, missionId) {
        const plat = String(platform || '').toLowerCase();
        return `user/{friendCode}/platform/${plat}/game/wildlands#missions.${missionId}`;
    }
    function hydrate(st, cat) {
        if (!st || !cat) return;
        missionsOf(cat).forEach(m => {
            if (typeof st.ensureMissionEntry === 'function') {
                st.ensureMissionEntry(m.id, { name: m.title, region: m.province, guide: m.brief || '' });
            } else {
                st.missions = st.missions || {};
                if (!st.missions[m.id]) st.missions[m.id] = { completed: false, mission_name: m.title, region: m.province, guide: m.brief || '' };
            }
        });
    }
    function matches(m, st) {
        if (UI.province && m.province !== UI.province && !(UI.province === 'Special Operations' && (m.kind === 'special' || m.province === 'Special Operations' || m.pack === 'Last Rites'))) return false;
        if (UI.approach && m.approach !== UI.approach) return false;
        if (UI.fail && !(m.fails || []).includes(UI.fail)) return false;
        if (UI.incomplete && isDone(st, m.id)) return false;
        const q = String(UI.q || '').trim().toLowerCase();
        if (!q) return true;
        const hay = [m.title, m.province, m.pack, m.kind, m.dontFail, m.brief, m.unlock, (m.fails || []).join(' '), m.approach].join(' ').toLowerCase();
        return q.split(/\s+/).every(w => hay.includes(w));
    }
    function filtersActive() {
        return !!(UI.province || UI.approach || UI.fail || UI.incomplete || String(UI.q || '').trim());
    }
    function searchHay(m) {
        return [m.title, m.province, m.pack, m.kind, m.dontFail, m.brief, m.unlock, (m.fails || []).join(' '), m.approach, m.id]
            .join(' ').toLowerCase().replace(/[^a-z0-9áéíóúñü#]+/g, ' ').trim();
    }
    function approachLabel(cat, id) {
        return (cat.approachLabels && cat.approachLabels[id]) || id;
    }
    function failLabel(cat, id) {
        return (cat.failLabels && cat.failLabels[id]) || id;
    }
    function badgeHtml(cat, m) {
        const bits = [];
        const ap = m.approach;
        bits.push(`<span class="wl-sm-pill wl-sm-ap-${esc(ap)}">${esc(approachLabel(cat, ap))}</span>`);
        (m.fails || []).forEach(f => {
            const cls = f === 'instant_fail_detection' || f === 'keep_alive' || f === 'no_escape' ? 'wl-sm-fail-hot' : (f === 'timed' || f === 'escort_defend' ? 'wl-sm-fail-warn' : 'wl-sm-fail-mute');
            bits.push(`<span class="wl-sm-pill ${cls}">${esc(failLabel(cat, f))}</span>`);
        });
        if (m.unidad) bits.push('<span class="wl-sm-pill wl-sm-unidad">Unidad Base</span>');
        if (m.pack) bits.push(`<span class="wl-sm-pill wl-sm-pack">${esc(m.pack)}</span>`);
        if (m.kind === 'buchon' || m.kind === 'boss') bits.push(`<span class="wl-sm-pill wl-sm-boss">${m.kind === 'boss' ? 'Boss' : 'Buchon'}</span>`);
        return bits.join('');
    }
    function cardHtml(cat, m, st) {
        const load = m.loadout || {};
        const gadgets = Array.isArray(load.gadgets) ? load.gadgets.join(' · ') : '';
        return `
            <article class="trophy-card game-item-card wl-sm-card${m.unidad ? ' is-unidad' : ''}${m.approach === 'stealth_required' ? ' is-stealth-lock' : ''}" data-id="${esc(m.id)}" data-type="mission" data-province="${esc(m.province)}" data-approach="${esc(m.approach)}" data-search="${esc(searchHay(m))}">
                <div class="wl-sm-card-top">
                    <div>
                        <span class="wl-sm-prov">${esc(m.province)}</span>
                        <h3>${esc(m.title)}</h3>
                    </div>
                    <button type="button" class="check-btn" onclick="appState.toggleItem('${esc(m.id)}', 'mission')" aria-label="Toggle ${esc(m.title)}"></button>
                </div>
                <div class="wl-sm-badges">${badgeHtml(cat, m)}</div>
                <p class="wl-sm-dont">${esc(m.dontFail || '')}</p>
                <p class="wl-sm-brief">${esc(m.brief || '')}</p>
                <dl class="wl-sm-load">
                    <div><dt>Primary</dt><dd>${esc(load.primary || '')}</dd></div>
                    <div><dt>Secondary</dt><dd>${esc(load.secondary || '')}</dd></div>
                    <div><dt>Gadgets</dt><dd>${esc(gadgets)}</dd></div>
                    <div><dt>Rebel support</dt><dd>${esc(load.rebel || '')}</dd></div>
                </dl>
                ${m.unlock ? `<p class="wl-sm-unlock">Unlock: ${esc(m.unlock)}</p>` : ''}
            </article>`;
    }
    function filtersHtml(cat) {
        const provOpts = ['<option value="">All provinces</option>']
            .concat(provincesOf(cat).map(p => `<option value="${esc(p.name)}"${UI.province === p.name ? ' selected' : ''}>${esc(p.name)}</option>`))
            .concat([`<option value="Special Operations"${UI.province === 'Special Operations' ? ' selected' : ''}>Special Operations / Last Rites</option>`])
            .join('');
        const apBtns = [['', 'All approaches']].concat(APPROACHES.map(id => [id, approachLabel(cat, id)]))
            .map(([id, label]) => `<button type="button" class="wl-sm-chip${UI.approach === id ? ' on' : ''}" data-sm-approach="${esc(id)}">${esc(label)}</button>`).join('');
        const failBtns = FAIL_FILTERS.map(f => `<button type="button" class="wl-sm-chip${UI.fail === f.id ? ' on' : ''}" data-sm-fail="${esc(f.id)}">${esc(f.label)}</button>`).join('');
        return `
            <div class="wl-sm-filters">
                <label class="wl-sm-field">Province
                    <select id="wlSmProvince" class="wl-sm-input">${provOpts}</select>
                </label>
                <label class="wl-sm-field wl-sm-search">Search
                    <input type="search" id="wlSmSearch" class="wl-sm-input" placeholder="Mission, VIP, stealth, HTI…" value="${esc(UI.q)}" autocomplete="off">
                </label>
                <div class="wl-sm-chips" role="group" aria-label="Approach">${apBtns}</div>
                <div class="wl-sm-chips" role="group" aria-label="Fail risk">
                    <button type="button" class="wl-sm-chip${!UI.fail ? ' on' : ''}" data-sm-fail="">Any fail risk</button>
                    ${failBtns}
                </div>
                <label class="wl-sm-check"><input type="checkbox" id="wlSmIncomplete"${UI.incomplete ? ' checked' : ''}> Incomplete only</label>
            </div>`;
    }
    function groupMissions(cat, st) {
        const visible = missionsOf(cat).filter(m => matches(m, st));
        const groups = [];
        provincesOf(cat).forEach(p => {
            const list = visible.filter(m => m.province === p.name && m.kind !== 'special');
            if (list.length) groups.push({ key: p.name, title: p.name, sub: `${p.branch} · ${p.buchon}`, image: p.image, list, progress: provinceProgress(st, cat, p.name) });
        });
        const special = visible.filter(m => m.kind === 'special');
        if (special.length) groups.push({ key: 'special', title: 'Special Operations & Last Rites', sub: 'Live ops, Predator hunt, Last Rites', image: '', list: special, progress: progressOf(st, missionsOf(cat).filter(m => m.kind === 'special')) });
        return { visible, groups };
    }
    function innerHtml(st, cat) {
        const camp = campaignProgress(st, cat);
        const all = overallProgress(st, cat);
        const { visible, groups } = groupMissions(cat, st);
        const expandGroups = filtersActive();
        const body = groups.map(g => {
            const open = expandGroups || !!(UI.openGroups && UI.openGroups[g.key]);
            return `
            <section class="category-section wl-sm-group${open ? '' : ' section-collapsed'}" data-sm-group="${esc(g.key)}">
                <div class="category-header" onclick="this.parentElement.classList.toggle('section-collapsed')">
                    ${g.image ? `<img src="${esc(provinceImg(g.image))}" alt="" onerror="this.style.display='none'">` : ''}
                    <div>
                        <h2>${esc(g.title)}</h2>
                        <p>${esc(g.sub)}</p>
                    </div>
                    <span class="sec-progress${g.progress.done === g.progress.total && g.progress.total ? ' is-complete' : ''}">${esc(g.progress.label)}</span>
                    <span>▾</span>
                </div>
                <div class="section-content"><div class="trophy-grid">${g.list.map(m => cardHtml(cat, m, st)).join('')}</div></div>
            </section>`;
        }).join('') || '<p class="wl-sm-empty">No missions match those filters.</p>';
        return `
            <div class="wl-sm-head">
                <div>
                    <p class="wl-sm-kicker">Ghost Recon Wildlands</p>
                    <h2>Story Missions</h2>
                    <p class="wl-sm-lead">Read the approach and fail badges before you start. Ticks save on the platform selected above — PlayStation, Steam, Xbox, and PC stay separate.</p>
                </div>
                <div class="wl-sm-totals">
                    <div><span>Campaign</span><strong id="wlSmCampaignProg">${esc(camp.label)}</strong></div>
                    <div><span>All listed</span><strong id="wlSmAllProg">${esc(all.label)}</strong></div>
                    <div><span>Showing</span><strong>${visible.length}</strong></div>
                </div>
            </div>
            ${filtersHtml(cat)}
            ${body}`;
    }
    function jumpHtml() {
        return `<nav class="wl-sm-jump" id="wlStoryJump" aria-label="Wildlands tracker jumps">
            <a href="#wlStoryMissions">Story Missions</a>
            <a href="#wlGunsmithSection">Gunsmith</a>
            <a href="#section-container">Full tracker</a>
        </nav>`;
    }
    function sectionHeaderHtml(st, cat) {
        const all = cat ? overallProgress(st, cat) : { label: '' };
        return `<div class="category-header" onclick="this.parentElement.classList.toggle('section-collapsed')"><h2>Story Missions</h2><span class="sec-progress">${esc(all.label)}</span><span>▾</span></div>`;
    }
    function sectionHtml(st) {
        const cat = catalogOf(st && st.gameData);
        if (!cat) {
            return `<section class="category-section section-collapsed wl-sm-section" id="wlStoryMissions">${sectionHeaderHtml(st, null)}<div class="section-content" id="wlStoryMissionsRoot"><p class="wl-sm-empty">Loading Story Missions…</p></div></section>`;
        }
        return `<section class="category-section section-collapsed wl-sm-section" id="wlStoryMissions">${sectionHeaderHtml(st, cat)}<div class="section-content" id="wlStoryMissionsRoot">${innerHtml(st, cat)}</div></section>`;
    }
    function openSection() {
        if (typeof document === 'undefined') return;
        const sec = document.getElementById('wlStoryMissions');
        if (!sec) return;
        sec.classList.remove('section-collapsed');
        sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    function openGunsmith() {
        if (typeof document === 'undefined') return;
        const sec = document.getElementById('wlGunsmithSection');
        if (!sec) return;
        sec.classList.remove('section-collapsed');
        sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    function captureOpenGroups(rootEl) {
        const open = {};
        if (!rootEl) return open;
        rootEl.querySelectorAll('.wl-sm-group').forEach(sec => {
            const key = sec.getAttribute('data-sm-group');
            if (key && !sec.classList.contains('section-collapsed')) open[key] = true;
        });
        return open;
    }
    function ensureStyles() {
        if (typeof document === 'undefined' || document.getElementById('wlSmStyles')) return;
        const style = document.createElement('style');
        style.id = 'wlSmStyles';
        style.textContent = `
            .wl-sm-jump { display:flex; flex-wrap:wrap; gap:8px; margin:0; flex: 1 1 100%; }
            .wl-sm-jump a { display:inline-flex; align-items:center; min-height:40px; padding:8px 12px; border-radius:999px; border:1px solid rgba(255,255,255,.16); background:#131d31; color:#f8fafc; font-weight:800; font-size:.82rem; }
            .wl-sm-jump a:first-child { border-color:#ff5500; background:rgba(255,85,0,.16); }
            .wl-sm-section { overflow:hidden; scroll-margin-top: calc(var(--ww-tracker-sticky-top, var(--ww-bar-h, 60px)) + 128px); }
            .wl-sm-section.section-collapsed > .section-content,
            .wl-sm-group.section-collapsed > .section-content { display:none; }
            .uni-search-wrap:has(.wl-sm-jump) { background: #0b1220; }
            @media (max-width: 719px) {
                .wl-sm-section { scroll-margin-top: calc(var(--ww-tracker-sticky-top, var(--ww-bar-h, 60px)) + 250px); }
            }
            @media (max-width: 640px) {
                .wl-sm-jump { flex: 0 0 auto; flex-wrap: nowrap; }
                .wl-sm-section { scroll-margin-top: calc(var(--ww-tracker-sticky-top, 52px) + 72px); }
                .wl-sm-head { gap: 8px; }
                .wl-sm-head h2 { font-size: 1.12rem; }
                .wl-sm-lead { font-size: .8rem; }
                .wl-sm-totals div { min-width: 78px; padding: 6px 8px; }
                .wl-sm-group > .category-header { padding: 0.65rem 0.7rem; }
                .wl-sm-group > .category-header img { width: 44px; height: 32px; }
            }
            .wl-sm-input { flex: none; width: 100%; height: 44px; min-height: 44px; max-height: 44px; background: #1e293b; color: #fff; border: 1px solid rgba(255,255,255,0.15); border-radius: 10px; padding: 8px 12px; font-size: 0.95rem; outline: none; }
            .wl-sm-head { display:flex; flex-wrap:wrap; gap:12px; justify-content:space-between; align-items:flex-start; margin-bottom:12px; }
            .wl-sm-kicker { color:#ff5500; font-weight:800; letter-spacing:.08em; text-transform:uppercase; font-size:.72rem; }
            .wl-sm-head h2 { font-family:var(--font-display, 'Chakra Petch', sans-serif); font-size:1.35rem; color:#fff; }
            .wl-sm-lead { color:#94a3b8; font-size:.86rem; max-width:46rem; }
            .wl-sm-totals { display:flex; gap:8px; flex-wrap:wrap; }
            .wl-sm-totals div { min-width:92px; background:#0f172a; border:1px solid rgba(255,255,255,.12); border-radius:12px; padding:8px 10px; }
            .wl-sm-totals span { display:block; color:#94a3b8; font-size:.7rem; font-weight:700; }
            .wl-sm-totals strong { font-size:1.05rem; }
            .wl-sm-filters { display:flex; flex-direction:column; gap:8px; margin-bottom:14px; }
            .wl-sm-field { display:flex; flex-direction:column; gap:4px; color:#94a3b8; font-size:.75rem; font-weight:700; }
            .wl-sm-chips { display:flex; flex-wrap:wrap; gap:6px; }
            .wl-sm-chip { min-height:40px; padding:8px 10px; border-radius:999px; border:1px solid rgba(255,255,255,.16); background:#0f172a; color:#e2e8f0; font-weight:800; font-size:.78rem; cursor:pointer; }
            .wl-sm-chip.on { border-color:#ff5500; background:rgba(255,85,0,.2); color:#fff; }
            .wl-sm-check { display:flex; align-items:center; gap:8px; color:#e2e8f0; font-weight:700; font-size:.86rem; min-height:40px; }
            .wl-sm-group { margin: 0 0 10px; }
            .wl-sm-group > .category-header { gap:10px; }
            .wl-sm-group > .category-header img { width:52px; height:36px; object-fit:cover; border-radius:8px; flex:0 0 auto; }
            .wl-sm-group > .category-header h2 { color:#fff; font-size:1.05rem; }
            .wl-sm-group > .category-header p { color:#94a3b8; font-size:.78rem; margin:0; }
            .wl-sm-group > .category-header .sec-progress { margin-left:auto; }
            .wl-sm-card { display:flex; flex-direction:column; gap:8px; }
            .wl-sm-card.is-unidad { border-color: rgba(168, 85, 247, .7); box-shadow: 0 0 0 1px rgba(168,85,247,.35) inset; }
            .wl-sm-card.is-stealth-lock { border-color: rgba(239, 68, 68, .65); }
            .wl-sm-card-top { display:flex; justify-content:space-between; gap:8px; align-items:flex-start; }
            .wl-sm-prov { color:#f59e0b; font-size:.72rem; font-weight:800; letter-spacing:.04em; text-transform:uppercase; }
            .wl-sm-card h3 { color:#fff; font-size:1rem; margin-top:2px; }
            .wl-sm-badges { display:flex; flex-wrap:wrap; gap:6px; }
            .wl-sm-pill { display:inline-flex; align-items:center; min-height:26px; padding:3px 8px; border-radius:999px; font-size:.72rem; font-weight:800; letter-spacing:.01em; }
            .wl-sm-ap-stealth_required { background:#7f1d1d; color:#fecaca; border:1px solid #ef4444; }
            .wl-sm-ap-stealth_recommended { background:#78350f; color:#fde68a; border:1px solid #f59e0b; }
            .wl-sm-ap-loud_ok { background:#14532d; color:#bbf7d0; border:1px solid #22c55e; }
            .wl-sm-fail-hot { background:#9f1239; color:#ffe4e6; border:1px solid #fb7185; }
            .wl-sm-fail-warn { background:#9a3412; color:#ffedd5; border:1px solid #fb923c; }
            .wl-sm-fail-mute { background:#1e293b; color:#e2e8f0; border:1px solid #64748b; }
            .wl-sm-unidad { background:#581c87; color:#f3e8ff; border:1px solid #c084fc; }
            .wl-sm-pack, .wl-sm-boss { background:#1e293b; color:#e2e8f0; border:1px solid #94a3b8; }
            .wl-sm-dont { color:#fecaca; font-weight:800; font-size:.84rem; line-height:1.35; }
            .wl-sm-brief { color:#cbd5e1; font-size:.82rem; line-height:1.4; }
            .wl-sm-load { display:grid; gap:4px; }
            .wl-sm-load div { display:grid; grid-template-columns: 92px 1fr; gap:8px; font-size:.78rem; }
            .wl-sm-load dt { color:#94a3b8; font-weight:800; }
            .wl-sm-load dd { color:#f8fafc; }
            .wl-sm-unlock, .wl-sm-empty { color:#94a3b8; font-size:.78rem; }
            @media (min-width: 720px) {
                .wl-sm-filters { display:grid; grid-template-columns: 220px 1fr; }
                .wl-sm-chips, .wl-sm-check { grid-column: 1 / -1; }
            }
            @media (max-width: 719px) {
                .wl-sm-load div { grid-template-columns: 1fr; gap:0; }
                .trophy-grid { grid-template-columns: 1fr; }
            }
        `;
        document.head.appendChild(style);
    }
    function bind(rootEl, st) {
        if (!rootEl) return;
        rootEl.onclick = (e) => {
            const t = e.target.closest('[data-sm-approach],[data-sm-fail]');
            if (!t || !rootEl.contains(t)) return;
            e.preventDefault();
            if (t.hasAttribute('data-sm-approach')) UI.approach = t.getAttribute('data-sm-approach') || '';
            if (t.hasAttribute('data-sm-fail')) UI.fail = t.getAttribute('data-sm-fail') || '';
            refresh(st);
        };
        const prov = rootEl.querySelector('#wlSmProvince');
        if (prov) prov.onchange = () => { UI.province = prov.value; refresh(st); };
        const search = rootEl.querySelector('#wlSmSearch');
        if (search) search.oninput = () => { UI.q = search.value; refresh(st, true); };
        const inc = rootEl.querySelector('#wlSmIncomplete');
        if (inc) inc.onchange = () => { UI.incomplete = !!inc.checked; refresh(st); };
    }
    function refresh(st, keepSearch) {
        if (typeof document === 'undefined') return;
        st = st || (typeof appState !== 'undefined' ? appState : null);
        const rootEl = document.getElementById('wlStoryMissionsRoot');
        if (!rootEl || !st) return;
        const cat = catalogOf(st.gameData);
        if (!cat) return;
        ensureStyles();
        hydrate(st, cat);
        const searchFocused = document.activeElement && document.activeElement.id === 'wlSmSearch';
        if (searchFocused) keepSearch = true;
        if (!keepSearch) UI.q = ((rootEl.querySelector('#wlSmSearch') || {}).value || UI.q);
        if (!filtersActive()) UI.openGroups = captureOpenGroups(rootEl);
        rootEl.innerHTML = innerHtml(st, cat);
        bind(rootEl, st);
        paintDone(st);
        if (keepSearch) {
            const search = rootEl.querySelector('#wlSmSearch');
            if (search) { search.focus(); search.setSelectionRange(search.value.length, search.value.length); }
        }
    }
    function bindJumps() {
        if (typeof document === 'undefined') return;
        const nav = document.getElementById('wlStoryJump');
        if (nav && !nav._wlBound) {
            nav._wlBound = true;
            nav.addEventListener('click', (e) => {
                const a = e.target.closest('a');
                if (!a || !nav.contains(a)) return;
                const href = a.getAttribute('href') || '';
                if (href === '#wlStoryMissions') { e.preventDefault(); openSection(); }
                if (href === '#wlGunsmithSection' || href === '#wlGunsmithRoot') { e.preventDefault(); openGunsmith(); }
            });
        }
        if (!bindJumps._hash) {
            bindJumps._hash = true;
            if (typeof location !== 'undefined' && location.hash === '#wlStoryMissions') openSection();
        }
    }
    function mount(st) {
        ensureStyles();
        bindJumps();
        refresh(st);
    }
    function siteRoot() {
        try {
            if (typeof wmSiteRoot === 'function') return wmSiteRoot();
        } catch (e) {}
        try { return new URL('../', (typeof location !== 'undefined' && location.href) || 'https://localhost/games/all.html').href; } catch (e) { return '../'; }
    }
    function provinceImg(slug) {
        try { return new URL('Images/wildlands/provinces/' + slug + '.jpg', siteRoot()).href; } catch (e) { return '/Images/wildlands/provinces/' + slug + '.jpg'; }
    }
    function catalogUrl() {
        try { return new URL('public/games/wildlands-story-missions.json', siteRoot()).href; } catch (e) { return '../public/games/wildlands-story-missions.json'; }
    }
    function paintDone(st) {
        if (typeof document === 'undefined' || !st) return;
        document.querySelectorAll('#wlStoryMissions .game-item-card').forEach(card => {
            const id = card.getAttribute('data-id');
            const done = isDone(st, id);
            card.classList.toggle('completed', done);
            const btn = card.querySelector('.check-btn');
            if (btn) { btn.classList.toggle('is-done', done); btn.innerHTML = done ? '✓' : ''; }
        });
        const cat = catalogOf(st.gameData);
        if (!cat) return;
        const camp = campaignProgress(st, cat);
        const all = overallProgress(st, cat);
        const cEl = document.getElementById('wlSmCampaignProg');
        const aEl = document.getElementById('wlSmAllProg');
        if (cEl) cEl.textContent = camp.label;
        if (aEl) aEl.textContent = all.label;
        document.querySelectorAll('#wlStoryMissions .wl-sm-group').forEach(sec => {
            const title = ((sec.querySelector('h2') || {}).textContent || '').trim();
            const badge = sec.querySelector('.sec-progress');
            if (!badge) return;
            const prog = title === 'Special Operations & Last Rites'
                ? progressOf(st, missionsOf(cat).filter(m => m.kind === 'special'))
                : provinceProgress(st, cat, title);
            badge.textContent = prog.label;
            badge.classList.toggle('is-complete', prog.total > 0 && prog.done === prog.total);
        });
        const outer = document.querySelector('#wlStoryMissions > .category-header .sec-progress');
        if (outer) {
            const all = overallProgress(st, cat);
            outer.textContent = all.label;
            outer.classList.toggle('is-complete', all.total > 0 && all.done === all.total);
        }
    }
    async function attach(data) {
        if (!data || catalogOf(data)) return catalogOf(data);
        if (typeof fetch !== 'function') return null;
        try {
            const r = await fetch(catalogUrl(), { cache: 'no-cache' });
            if (!r.ok) return null;
            data.storyMissions = await r.json();
            return data.storyMissions;
        } catch (e) { return null; }
    }

    return {
        APPROACHES, FAILS, FAIL_FILTERS, UI,
        catalogOf, missionsOf, provincesOf, hydrate, isDone,
        campaignProgress, overallProgress, provinceProgress, completionKey,
        matches, filtersActive, innerHtml, sectionHtml, jumpHtml, mount, refresh, paintDone, attach, catalogUrl,
        openSection, openGunsmith
    };
}));
