// The Planner's "View" options: how roomy the days are, whether weekends show, and which kinds of information a day shows.
// Remembered on this device (js/ui-memory.js); "photos or names" is the one account setting (Outfit photos). Also remembers
// which calendar view was open, for Settings → Open Planner in → Where I left off.
const PLANNER_OPTION_DEFAULTS = { density: 'comfortable', weekends: true, weather: true, holidays: true, activity: true };

// The classes the options put on the calendar. Pure (tests/appearance.test.js).
function plannerOptionClasses(o) {
    const m = { ...PLANNER_OPTION_DEFAULTS, ...(o || {}) };
    return [
        m.density === 'compact' ? 'opt-compact' : '',
        m.weekends === false ? 'opt-no-weekends' : '',
        m.weather === false ? 'opt-no-weather' : '',
        m.holidays === false ? 'opt-no-holidays' : '',
        m.activity === false ? 'opt-no-activity' : ''
    ].filter(Boolean);
}

function applyPlannerOptions() {
    const panel = document.querySelector('.calendar-panel');
    if (!panel) return;
    const o = { ...PLANNER_OPTION_DEFAULTS, ...(UIMemory.get('plannerOptions', {}) || {}) };
    ['opt-compact', 'opt-no-weekends', 'opt-no-weather', 'opt-no-holidays', 'opt-no-activity'].forEach(c => panel.classList.remove(c));
    plannerOptionClasses(o).forEach(c => panel.classList.add(c));
    document.querySelectorAll('[data-pdensity]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.pdensity === o.density)));
    document.querySelectorAll('[data-popt]').forEach(c => { c.checked = c.dataset.popt === 'photos' ? Store.getPrefs().showOutfitPhotos !== false : o[c.dataset.popt] !== false; });
}

if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', () => {
    const btn = document.getElementById('planner-options-btn'), pop = document.getElementById('planner-options');
    if (!btn || !pop) return;
    btn.addEventListener('click', () => { const open = pop.classList.toggle('hidden') === false; btn.setAttribute('aria-expanded', String(open)); if (open) applyPlannerOptions(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.classList.contains('hidden')) { pop.classList.add('hidden'); btn.setAttribute('aria-expanded', 'false'); btn.focus(); } });
    const save = (patch) => { UIMemory.set('plannerOptions', { ...(UIMemory.get('plannerOptions', {}) || {}), ...patch }); applyPlannerOptions(); };
    document.querySelectorAll('[data-pdensity]').forEach(b => b.addEventListener('click', () => save({ density: b.dataset.pdensity })));
    document.querySelectorAll('[data-popt]').forEach(c => c.addEventListener('change', () => {
        if (c.dataset.popt === 'photos') { Store.savePrefs({ showOutfitPhotos: c.checked }); return; }
        save({ [c.dataset.popt]: c.checked });
    }));
});

if (typeof module !== 'undefined') module.exports = { plannerOptionClasses, PLANNER_OPTION_DEFAULTS };
