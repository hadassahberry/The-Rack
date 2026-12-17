// Section tabs (Planner, Closet, Trips, Wear stats, Settings), and the page address that goes with them.
//
// Each section has its own address ("#closet", "#trips"...), so the browser's Back button, a refresh and a bookmark all
// return to the section you were on. The Planner is the page's default and has no address of its own until it is
// visited from another section. Nothing here changes what a section shows: choosing a tab is still just a click on its
// button (other code clicks these buttons too), and the address follows.

const TAB_ROUTES = { 'calendar-view': 'planner', 'closet-view': 'closet', 'trips-view': 'trips', 'analytics-view': 'stats', 'settings-view': 'settings' };
const DEFAULT_TAB = 'calendar-view';

// '#closet' -> 'closet-view'. Anything unknown, or no address at all, is the Planner.
function tabForHash(hash) {
    const name = String(hash || '').replace(/^#\/?/, '').toLowerCase();
    return Object.keys(TAB_ROUTES).find(tab => TAB_ROUTES[tab] === name) || DEFAULT_TAB;
}
const hashForTab = (tab) => '#' + (TAB_ROUTES[tab] || TAB_ROUTES[DEFAULT_TAB]);

const RackNav = (function () {
    let started = false;       // the person (or a link) has chosen a section: nothing should move them off it on its own
    let following = false;     // the click is the page following the address, so it must not change the address again
    let replacing = false;     // the click is the app choosing a starting section: replace the address, leaving Back alone
    let click = () => {};
    return {
        // The app may choose where to start only if nobody has chosen yet.
        untouched: () => !started && !/^#\/?\w/.test(typeof location !== 'undefined' ? location.hash : ''),
        // Opens a section (its button is clicked, so everything that listens to that click still runs).
        show(tab, { replace = false } = {}) { replacing = replace; click(tab); replacing = false; },
        _wire(clickFn) { click = clickFn; },
        _state: { get started() { return started; }, set started(v) { started = v; }, get following() { return following; }, set following(v) { following = v; }, get replacing() { return replacing; } }
    };
})();

if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', () => {
    const navButtons = document.querySelectorAll('.nav-btn');
    const viewSections = document.querySelectorAll('.view-section');
    const buttonFor = (tab) => [...navButtons].find(b => b.dataset.tab === tab);

    function activate(btn) {
        navButtons.forEach(b => { b.classList.remove('active'); b.removeAttribute('aria-current'); });
        viewSections.forEach(v => v.classList.remove('active'));
        btn.classList.add('active');
        btn.setAttribute('aria-current', 'page');
        const targetView = document.getElementById(btn.dataset.tab);
        if (targetView) targetView.classList.add('active');
    }

    navButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            activate(btn);
            const state = RackNav._state;
            if (state.following) return;
            if (!state.replacing) state.started = true;
            const hash = hashForTab(btn.dataset.tab);
            if (location.hash === hash) return;
            if (state.replacing) history.replaceState(null, '', hash);       // the app's own choice of a starting section: Back still leaves the page
            else location.hash = hash;                                       // a new history entry, so Back returns to the previous section
        });
    });
    RackNav._wire((tab) => { const b = buttonFor(tab); if (b) b.click(); });

    // Back, Forward, a bookmark or a typed address: show the section the address names.
    function followAddress() {
        const btn = buttonFor(tabForHash(location.hash));
        if (!btn || btn.classList.contains('active')) return;
        RackNav._state.following = true;
        btn.click();
        RackNav._state.following = false;
    }
    window.addEventListener('hashchange', followAddress);
    followAddress();               // the page was opened on an address like #closet
});

if (typeof module !== 'undefined') module.exports = { TAB_ROUTES, tabForHash, hashForTab };
