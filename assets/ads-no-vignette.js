// Stop AdSense vignette (full-screen) ads from opening when a link is clicked.
// Google documents data-google-vignette="false" on each <a> for this.
// Auto Ads still serve in-page, anchor (top/bottom), and side-rail units.
// Additional vignette triggers (tab focus, inactivity, back button) are
// controlled only in the AdSense dashboard: Ads > site > Overlay formats > Vignette ads.
(function () {
    'use strict';
    if (window.__wwNoVignette) return;
    window.__wwNoVignette = true;

    function mark(node) {
        if (!node || node.nodeType !== 1) return;
        if (node.matches && node.matches('a[href]')) node.setAttribute('data-google-vignette', 'false');
        if (node.querySelectorAll) {
            node.querySelectorAll('a[href]').forEach((a) => a.setAttribute('data-google-vignette', 'false'));
        }
    }

    function start() {
        mark(document.documentElement);
        const obs = new MutationObserver((records) => {
            records.forEach((rec) => rec.addedNodes.forEach(mark));
        });
        obs.observe(document.documentElement, { childList: true, subtree: true });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
