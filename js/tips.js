// Tips and explanations: one master switch (Settings → "Show tips and explanations"), each tip shown only a couple of times,
// and a "?" on each screen to bring them back on demand. A tip is any element with class "tip".
//   body.tips-off      the master switch is off: every tip is hidden
//   .tip-retired       this tip has been shown TIP_SHOWN_MAX times already
//   .tips-forced       the screen's "?" was pressed: its tips show regardless
const TIP_SHOWN_MAX = 2;

// Decides, from how many times a tip has been shown before, whether it shows now. Pure (tests/copy-diet.test.js).
function tipDecision(timesShownBefore, max = TIP_SHOWN_MAX) {
    const n = Number.isFinite(timesShownBefore) ? timesShownBefore : 0;
    return n >= max ? { show: false, next: n } : { show: true, next: n + 1 };
}

const Tips = (function () {
    if (typeof document === 'undefined') return {};
    const seenThisPage = new Set();
    const keyOf = (id) => 'rack_tip_' + id;
    const enabled = () => !(Store.getPrefs && Store.getPrefs().showTips === false);

    function applyMaster() { document.body.classList.toggle('tips-off', !enabled()); }

    // A screen was just shown: each of its tips counts once per page load; one that has had its turns is retired.
    function noteView(viewId) {
        const view = document.getElementById(viewId);
        if (!view) return;
        view.querySelectorAll('.tip[data-tip]').forEach(el => {
            const id = el.dataset.tip;
            if (seenThisPage.has(id)) return;
            seenThisPage.add(id);
            let before = 0;
            try { before = Number(localStorage.getItem(keyOf(id))) || 0; } catch (e) { /* storage off: always show */ }
            const d = tipDecision(before);
            el.classList.toggle('tip-retired', !d.show);
            if (d.show) { try { localStorage.setItem(keyOf(id), String(d.next)); } catch (e) { /* ignore */ } }
        });
    }
    function resetAll() {
        try { Object.keys(localStorage).filter(k => k.startsWith('rack_tip_')).forEach(k => localStorage.removeItem(k)); } catch (e) { /* ignore */ }
        seenThisPage.clear();
        document.querySelectorAll('.tip-retired').forEach(el => el.classList.remove('tip-retired'));
    }
    const currentView = () => { const v = document.querySelector('.view-section.active'); return v ? v.id : ''; };

    document.addEventListener('DOMContentLoaded', () => {
        applyMaster();
        document.querySelectorAll('.nav-btn').forEach(b => b.addEventListener('click', () => setTimeout(() => noteView(b.dataset.tab), 0)));
        // the "?" on a screen: show (or hide) that screen's tips on demand
        document.querySelectorAll('.view-help-btn').forEach(b => b.addEventListener('click', () => {
            const view = b.closest('.view-section');
            const on = view.classList.toggle('tips-forced');
            b.setAttribute('aria-pressed', String(on));
        }));
        setTimeout(() => noteView(currentView()), 300);
    });
    return { applyMaster, noteView, resetAll };
})();

if (typeof module !== 'undefined') module.exports = { tipDecision, TIP_SHOWN_MAX };
