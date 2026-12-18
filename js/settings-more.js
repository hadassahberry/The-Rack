// The newer Settings: Appearance, Suggestions, My week, the Jewish calendar switches and the search box.
// Each control saves as it changes (savePref in js/settings.js) and is drawn from the saved settings (syncMoreSettings,
// called by syncSettingsUI).

// [control id, setting]. The "selects" are rows of chips (js/settings.js setUpChipGroup) that read and write .value like a select.
const MORE_SELECTS = [
    ['pref-theme', 'theme'], ['pref-accent', 'accent'], ['pref-textsize', 'textSize'],
    ['pref-timeformat', 'timeFormat'], ['pref-suggest-warmth', 'suggestWarmth'], ['pref-suggest-style', 'suggestStyle'], ['pref-suggest-novelty', 'suggestNovelty']
];
const MORE_NUMBER_SELECTS = [['pref-suggest-repeat', 'suggestRepeatDays']];
const MORE_SWITCHES = [
    ['pref-colorblind', 'colorblind', false], ['past-worn-default', 'pastDaysWorn', true]
];

// Does a settings row match what was typed? Every typed word must be in the row's words. The row's words are what it says plus
// the other words people use for it (its data-keywords: "backup" finds Back up my data and Restore from backup, "degrees" finds
// Temperature, "dark mode" finds Theme, "sign out" finds Account). Pure (tests/appearance.test.js).
function settingMatches(text, query) {
    const words = String(query || '').toLowerCase().replace(/colou?r/g, 'color').split(/\s+/).filter(Boolean);     // one spelling
    const hay = String(text || '').toLowerCase();
    return words.every(w => hay.includes(w));
}

function syncMoreSettings(prefs) {
    const $ = (id) => document.getElementById(id);
    if (!$('pref-theme')) return;
    MORE_SELECTS.forEach(([id, key]) => { $(id).value = String(prefs[key]); });
    // "Automatic" says what it currently means on this device
    if (typeof resolveTimeFormat === 'function') $('time-auto-hint').textContent = 'Automatic is ' + (resolveTimeFormat('auto') === '24' ? '24-hour' : '12-hour') + ' on this device.';
    if (typeof resolveWeekStart === 'function') $('week-auto-hint').textContent = 'Automatic is ' + (resolveWeekStart('auto') === 'mon' ? 'Monday' : 'Sunday') + ' on this device.';
    // "Planner opens in": one control for the default view and "where I left off"
    $('pref-planner-open').value = prefs.plannerOpenIn === 'last' ? 'last' : (typeof savedDefaultView === 'function' && savedDefaultView(prefs)) || 'month';
    MORE_NUMBER_SELECTS.forEach(([id, key]) => { $(id).value = String(prefs[key]); });
    MORE_SWITCHES.forEach(([id, key, dflt]) => { $(id).checked = prefs[key] === undefined ? dflt : prefs[key] === true; });
    const week = prefs.weekdayActivities || {};
    document.querySelectorAll('.week-activity-input').forEach(inp => { if (document.activeElement !== inp) inp.value = week[inp.dataset.dow] || ''; });
    // The five Jewish-calendar switches, each as it stands (js/calendar-help.js hebrewParts reads the old master switch for accounts that still have one)
    const h = hebrewParts(prefs);
    $('pref-hebrew-holidays').checked = h.holidays; $('pref-hebrew-candle').checked = h.candle; $('pref-hebrew-minor').checked = h.minor;
    $('pref-hebrew-parsha').checked = h.parsha; $('pref-hebrew-date').checked = h.date;
    if (typeof applyAppearance === 'function') applyAppearance(prefs);
}

if (typeof document !== 'undefined') document.addEventListener('DOMContentLoaded', () => {
    const $ = (id) => document.getElementById(id);
    if (!$('pref-theme')) return;
    MORE_SELECTS.forEach(([id, key]) => $(id).addEventListener('change', (e) => { savePref({ [key]: e.target.value }); if (typeof applyAppearance === 'function') applyAppearance({ ...Store.getPrefs(), [key]: e.target.value }); renderCalendar(); }));
    MORE_NUMBER_SELECTS.forEach(([id, key]) => $(id).addEventListener('change', (e) => savePref({ [key]: Number(e.target.value) })));
    $('pref-planner-open').addEventListener('change', (e) => {
        const v = e.target.value;
        if (v === 'last') { savePref({ plannerOpenIn: 'last' }); return; }
        if (!CALENDAR_VIEWS.includes(v)) return;
        savePref({ plannerOpenIn: 'default', defaultCalendarView: v });
        if (typeof showChosenDefaultView === 'function') showChosenDefaultView(v);
    });
    MORE_SWITCHES.forEach(([id, key]) => $(id).addEventListener('change', (e) => { savePref({ [key]: e.target.checked }); if (typeof applyAppearance === 'function') applyAppearance({ ...Store.getPrefs(), [key]: e.target.checked }); renderCalendar(); }));
    document.querySelectorAll('.week-activity-input').forEach(inp => inp.addEventListener('change', () => {
        const next = { ...(Store.getPrefs().weekdayActivities || {}) };
        const v = typeof cleanActivity === 'function' ? cleanActivity(inp.value) : inp.value.trim();
        if (v) next[inp.dataset.dow] = v; else delete next[inp.dataset.dow];
        savePref({ weekdayActivities: next });
    }));

    // Search. Every section is open; typing hides the rows that don't match and any section left with nothing. A section whose
    // name matches keeps all of its rows. What a row "says" includes its data-keywords (synonyms), and its section's.
    const cards = [...document.querySelectorAll('#settings-view .settings-card')];
    const search = $('settings-search');
    const words = (el) => (el.textContent || '') + ' ' + (el.dataset.keywords || '');
    if (search) search.addEventListener('input', () => {
        const q = search.value.trim();
        document.querySelectorAll('#settings-view .setting-group').forEach(g => g.classList.toggle('search-hidden', !!q));
        cards.forEach(card => {
            const title = (card.querySelector('h3') || {}).textContent || '';
            const cardWords = title + ' ' + (card.dataset.keywords || '');      // only an account card carries extra words
            const items = [...card.querySelectorAll('.s-item')];
            const titleHit = !!q && settingMatches(cardWords, q);
            let any = false;
            items.forEach(r => { const hit = !q || titleHit || settingMatches(words(r), q); r.classList.toggle('search-hidden', !hit); if (hit) any = true; });
            // rows nested inside a matching row (My week's seven days) follow their row
            card.classList.toggle('search-hidden', !!q && !any && !titleHit);
        });
        const empty = $('settings-search-empty');
        if (empty) {
            const anyCard = cards.some(c => !c.classList.contains('search-hidden'));
            empty.textContent = q && !anyCard ? 'No settings match “' + q + '”.' : '';
            empty.classList.toggle('hidden', !(q && !anyCard));
        }
    });
});

if (typeof module !== 'undefined') module.exports = { settingMatches };
