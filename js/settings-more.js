// The newer Settings: Appearance, Suggestions, My week, the Hebrew calendar details, a search box and folding sections.
// Each control saves as it changes (savePref in js/settings.js) and is drawn from the saved settings (syncMoreSettings,
// called by syncSettingsUI).

// [control id, setting, how to read it back from the control, how to write it to the control]
const MORE_SELECTS = [
    ['pref-theme', 'theme'], ['pref-accent', 'accent'], ['pref-textsize', 'textSize'],
    ['pref-timeformat', 'timeFormat'], ['pref-suggest-warmth', 'suggestWarmth'], ['pref-suggest-style', 'suggestStyle'], ['pref-suggest-novelty', 'suggestNovelty']
];
const MORE_NUMBER_SELECTS = [['pref-suggest-repeat', 'suggestRepeatDays']];
const MORE_SWITCHES = [
    ['pref-colorblind', 'colorblind', false], ['past-worn-default', 'pastDaysWorn', true], ['pref-hebrew-candle', 'hebrewCandle', true], ['pref-hebrew-minor', 'hebrewMinor', true], ['pref-hebrew-parsha', 'hebrewParsha', false]
];

// Does a settings row match what was typed? Every typed word must be in the row's words. Pure (tests/appearance.test.js).
function settingMatches(text, query) {
    const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
    const hay = String(text || '').toLowerCase();
    return words.every(w => hay.includes(w));
}

function syncMoreSettings(prefs) {
    const $ = (id) => document.getElementById(id);
    if (!$('pref-theme')) return;
    MORE_SELECTS.forEach(([id, key]) => { $(id).value = String(prefs[key]); });
    // "Automatic" says what it currently means on this device
    const autoText = (id, text) => { const o = $(id).querySelector('option[value="auto"]'); if (o) o.textContent = 'Automatic (' + text + ')'; };
    if (typeof resolveTimeFormat === 'function') autoText('pref-timeformat', resolveTimeFormat('auto') === '24' ? '24-hour' : '12-hour');
    if (typeof resolveWeekStart === 'function') autoText('pref-weekstart', resolveWeekStart('auto') === 'mon' ? 'Monday' : 'Sunday');
    // "Planner opens in": one control for the default view and "where I left off"
    $('pref-planner-open').value = prefs.plannerOpenIn === 'last' ? 'last' : (typeof savedDefaultView === 'function' && savedDefaultView(prefs)) || 'month';
    MORE_NUMBER_SELECTS.forEach(([id, key]) => { $(id).value = String(prefs[key]); });
    MORE_SWITCHES.forEach(([id, key, dflt]) => { $(id).checked = prefs[key] === undefined ? dflt : prefs[key] === true; });
    const week = prefs.weekdayActivities || {};
    document.querySelectorAll('.week-activity-input').forEach(inp => { if (document.activeElement !== inp) inp.value = week[inp.dataset.dow] || ''; });
    const hebrewOn = prefs.hebrewCalendarEnabled !== false;
    ['pref-hebrew-candle', 'pref-hebrew-minor', 'pref-hebrew-parsha'].forEach(id => { $(id).disabled = !hebrewOn; });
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

    // Sections fold: the title is the button, what was open is remembered, a card marked "collapsed" starts folded.
    const cards = [...document.querySelectorAll('#settings-view .settings-card')].filter(c => c.id !== 'help-card');
    cards.forEach((card, i) => {
        const h = card.querySelector('h3');
        if (!h) return;
        const key = card.id || ('card' + i);
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'card-toggle';
        btn.textContent = h.textContent;
        h.textContent = '';
        h.appendChild(btn);
        const set = (open) => { card.classList.toggle('collapsed', !open); btn.setAttribute('aria-expanded', String(open)); };
        set(false);                                    // every section starts folded: a list of rows to drill into
        btn.addEventListener('click', () => set(card.classList.contains('collapsed')));
        card._set = set;
    });

    // Search: rows that match stay, the rest hide, and a card with a match opens.
    const search = $('settings-search');
    if (search) search.addEventListener('input', () => {
        const q = search.value.trim();
        const helpCard = $('help-card');
        if (helpCard) helpCard.classList.toggle('search-hidden', !!q);
        cards.forEach(card => {
            const rows = [...card.querySelectorAll('.setting-row, .setting-block, .location-search-row, .settings-actions, details')];
            let any = false;
            rows.forEach(r => { const hit = !q || settingMatches(r.textContent + ' ' + (card.querySelector('h3') || {}).textContent, q); r.classList.toggle('search-hidden', !hit); if (hit) any = true; });
            const titleHit = q && settingMatches((card.querySelector('h3') || {}).textContent, q);
            if (titleHit) rows.forEach(r => r.classList.remove('search-hidden'));
            card.classList.toggle('search-hidden', !!q && !any && !titleHit);
            if (q && (any || titleHit) && card._set) card._set(true);
            else if (!q && card._set) card._set(false);
        });
        const empty = $('settings-search-empty');
        if (empty) {
            const anyCard = cards.some(c => !c.classList.contains('search-hidden'));
            empty.textContent = q && !anyCard ? 'No settings match “' + q + '”.' : '';
            empty.classList.toggle('hidden', !(q && !anyCard));
        }
        // a nested "more" row opens when the search finds something inside it
        document.querySelectorAll('#settings-view details.setting-sub').forEach(d => { if (q && [...d.querySelectorAll('.setting-row, .setting-block')].some(r => !r.classList.contains('search-hidden'))) d.open = true; });
    });
});

if (typeof module !== 'undefined') module.exports = { settingMatches };
