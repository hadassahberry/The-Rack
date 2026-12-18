// The Settings page: location, weather on/off, the Jewish calendar switches, account.
// js/app.js applies changes (fetching or dropping data); this file is the UI.

// A setting with a few choices is a row of chips (a radio group), never a dropdown. Each group is a <div class="chip-group"> that
// behaves like the <select> it replaces: it has a .value to read and set, and sends "change" (bubbling) when a chip is chosen, so
// the code that reads and saves the settings is the same as before. The chosen chip is marked with a check as well as its color;
// the arrow keys move between chips (and choose, as a radio group does) and only the chosen chip is in the tab order.
function setUpChipGroup(group) {
    const chipsOf = () => [...group.querySelectorAll('.chip')];
    let current = '';
    const show = () => {
        const all = chipsOf();
        const hit = all.find(c => c.dataset.value === current);
        all.forEach(c => { const on = c === hit; c.setAttribute('aria-checked', String(on)); c.tabIndex = on || (!hit && c === all[0]) ? 0 : -1; });
    };
    Object.defineProperty(group, 'value', { get: () => current, set: (v) => { current = String(v); show(); } });
    const choose = (chip) => {
        if (chip.dataset.value === current) return;
        group.value = chip.dataset.value;
        group.dispatchEvent(new Event('change', { bubbles: true }));
    };
    group.addEventListener('click', (e) => { const chip = e.target.closest('.chip'); if (chip && group.contains(chip)) choose(chip); });
    group.addEventListener('keydown', (e) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!step) return;
        const all = chipsOf(), at = all.indexOf(document.activeElement);
        if (at < 0) return;
        e.preventDefault();
        const next = all[(at + step + all.length) % all.length];
        next.focus();
        choose(next);
    });
    show();
}
if (typeof document !== 'undefined') document.querySelectorAll('.chip-group').forEach(setUpChipGroup);
function setLocationField(location) {
    const input = document.getElementById('city-input');
    if (input) input.value = formatLocationLabel(location);
}

// Credit lines required by the data providers' terms; only shown for the
// sources that are switched on.
function renderCredits(prefs) {
    const el = document.getElementById('app-credits');
    if (!el) return;
    const parts = [];
    if (prefs.weatherEnabled) {
        parts.push('Weather data by <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a>.');
    }
    if (prefs.hebrewCalendarEnabled) {
        parts.push('Jewish holidays and candle-lighting times are provided by ' +
            '<a href="https://www.hebcal.com/" target="_blank" rel="noopener">Hebcal.com</a> with a ' +
            '<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0 International License</a>.');
    }
    if (prefs.publicHolidays) {
        parts.push('Public holidays from <a href="https://date.nager.at/" target="_blank" rel="noopener">Nager.Date</a>.');
    }
    el.innerHTML = parts.join(' ');          // fixed strings above, no user input
    el.classList.toggle('hidden', parts.length === 0);
}

function syncSettingsUI(prefs) {
    const $ = (id) => document.getElementById(id);
    $('pref-weather').checked = prefs.weatherEnabled;
    $('pref-temp').value = prefs.tempUnit;
    $('pref-weekstart').value = prefs.weekStart;
    $('pref-photos').checked = prefs.showOutfitPhotos;

    // The other calendars. Public holidays follow the location's country.
    $('pref-public').checked = prefs.publicHolidays;
    $('pref-christian').checked = prefs.christianHolidays;
    $('pref-christian-style').value = prefs.christianStyle;
    $('pref-hijri').checked = prefs.hijriCalendar;
    $('pref-tips').checked = prefs.showTips !== false;
    if (typeof syncMoreSettings === 'function') syncMoreSettings(prefs);
    if (typeof Tips !== 'undefined' && Tips.applyMaster) Tips.applyMaster();
    const country = publicHolidayCountry(Location.get());
    $('public-hint').textContent = country
        ? `Days off for ${countryName(country)}.`
        : 'Set your location first.';
    // Say what "Automatic" currently means for the chosen location.
    $('temp-auto-hint').textContent = `Automatic is ${usesFahrenheit(Location.get()) ? '°F' : '°C'} where you are.`;

    // Nothing Jewish is mentioned unless the Jewish calendar is on.
    $('repeat-jewish-note').textContent = prefs.hebrewCalendarEnabled
        ? 'Flags a piece or outfit you already planned for the same activity. Shabbos and Yom Tov count as activities.'
        : 'Flags a piece or outfit you already planned for the same activity.';

    // Repeat warnings: the details only matter while the switch is on.
    $('pref-repeat').checked = prefs.repeatWarnings;
    $('pref-repeat-days').value = String(repeatWindowDays(prefs));
    document.querySelectorAll('#repeat-categories input').forEach(box => { box.checked = prefs.repeatCategories.includes(box.value); });
    refreshDependentSettings();
    renderCredits(prefs);
}

// Which controls depend on which switch. A control that only matters while its switch is on is HIDDEN until then (never shown
// greyed out with a sentence explaining why). Worked out from the switches as they are on screen right now, every time a switch
// changes or the page is drawn.
function refreshDependentSettings() {
    const $ = (id) => document.getElementById(id);
    const on = (id) => !!$(id).checked;
    const weather = on('pref-weather'), repeat = on('pref-repeat');
    const show = (id, yes) => $(id).classList.toggle('dep-hidden', !yes);

    show('row-christian-style', on('pref-christian'));         // Easter dates: only once Christian holidays are on
    show('row-temp', weather);                                 // the unit only matters with the forecast on
    show('row-repeat-days', repeat);
    show('row-categories', repeat);
    show('row-hijri', hijriSupported());                       // a browser that can't draw the Hijri calendar simply doesn't offer it
    const boxes = [...document.querySelectorAll('#repeat-categories input')];
    $('repeat-categories-hint').textContent = repeat && boxes.length && boxes.every(b => !b.checked) ? 'Pick at least one kind.' : '';

    // Location says what it is used for right now; it is always there to change.
    const uses = [];
    if (weather) uses.push('the weather forecast');
    if (on('pref-hebrew-candle')) uses.push('candle-lighting times');
    if (on('pref-public')) uses.push('your country\'s public holidays');
    $('location-hint').textContent = uses.length
        ? `Used for ${uses.length > 1 ? uses.slice(0, -1).join(', ') + ' and ' + uses[uses.length - 1] : uses[0]}.`
        : 'Used for the weather, candle-lighting times and public holidays when you turn them on.';
}

// ---- Saving feedback (js/save-state.js) ----
// Each switch saves to the account the moment it changes. One line at the top of the page says
// Saving… / Saved / Couldn’t save – try again; a failed switch is shown as the person set it and
// "try again" saves that same choice again.
const prefSaves = createSaveTracker({ onChange: (state) => { if (prefSaveView) prefSaveView.render(state); } });
warnBeforeLeavingWhileSaving(prefSaves);
let prefSaveView = null;

function savePref(patch) {
    const key = 'pref:' + Object.keys(patch).join(',');
    return prefSaves.run(key, () => Store.savePrefs(patch), {
        onFail: (err, latest) => {
            console.error('Saving a setting failed', err);
            if (latest) syncSettingsUI({ ...Store.getPrefs(), ...patch });      // keep showing what they chose
        }
    });
}

document.addEventListener('DOMContentLoaded', () => {
    const $ = (id) => document.getElementById(id);
    const status = $('location-status');
    let statusTimer = null;
    const setStatus = (text, isError = false) => {
        status.textContent = text;
        status.classList.toggle('is-error', isError);
        clearTimeout(statusTimer);
        if (isError) statusTimer = setTimeout(() => { if (status.textContent === text) { status.textContent = ''; status.classList.remove('is-error'); } }, 10000);     // an old complaint doesn't stay
    };

    prefSaveView = createSaveStatusView($('settings-save-status'), { onRetry: () => prefSaves.retryFailed() });
    syncSettingsUI(Store.getPrefs());
    setLocationField(Location.get());

    // Whatever a switch does, the controls that depend on it follow at once (not only when the saved copy comes back).
    $('settings-view').addEventListener('change', refreshDependentSettings);
    // Position of each Jewish-calendar switch: five separate ones, saved together so none is left to the old master switch.
    [['pref-hebrew-holidays', 'holidays'], ['pref-hebrew-candle', 'candle'], ['pref-hebrew-minor', 'minor'], ['pref-hebrew-parsha', 'parsha'], ['pref-hebrew-date', 'date']].forEach(([id, part]) => {
        $(id).addEventListener('change', (e) => { savePref(hebrewPatch(Store.getPrefs(), { [part]: e.target.checked })); if (typeof renderCalendar === 'function') renderCalendar(); });
    });

    // Switches. The change is saved to the account; js/app.js reacts to it.
    $('pref-weather').addEventListener('change', (e) => {
        savePref({ weatherEnabled: e.target.checked });
    });
    $('pref-temp').addEventListener('change', (e) => {
        savePref({ tempUnit: e.target.value });
    });
    $('pref-weekstart').addEventListener('change', (e) => {
        savePref({ weekStart: e.target.value });
    });
    $('pref-photos').addEventListener('change', (e) => {
        savePref({ showOutfitPhotos: e.target.checked });
    });
    $('pref-public').addEventListener('change', (e) => {
        savePref({ publicHolidays: e.target.checked });
    });
    $('pref-christian').addEventListener('change', (e) => {
        savePref({ christianHolidays: e.target.checked });
    });
    $('pref-christian-style').addEventListener('change', (e) => {
        savePref({ christianStyle: e.target.value });
    });
    $('pref-tips').addEventListener('change', (e) => {
        if (e.target.checked && typeof Tips !== 'undefined') Tips.resetAll();       // turning tips back on starts them afresh
        savePref({ showTips: e.target.checked });
    });
    $('pref-hijri').addEventListener('change', (e) => {
        savePref({ hijriCalendar: e.target.checked });
    });

    // Repeat warnings: switch, how many days back, and which categories count.
    $('pref-repeat').addEventListener('change', (e) => {
        savePref({ repeatWarnings: e.target.checked });
    });
    $('pref-repeat-days').addEventListener('change', (e) => {
        savePref({ repeatDays: Number(e.target.value) });
    });
    const categoryBoxes = $('repeat-categories');
    CATEGORIES.forEach(cat => {
        const label = document.createElement('label');
        label.className = 'chip-check';
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.value = cat;
        const text = document.createElement('span');
        text.textContent = cat.charAt(0).toUpperCase() + cat.slice(1);
        label.append(box, text);
        categoryBoxes.appendChild(label);
    });
    categoryBoxes.addEventListener('change', () => {
        const chosen = [...categoryBoxes.querySelectorAll('input:checked')].map(b => b.value);
        savePref({ repeatCategories: chosen });
    });
    syncSettingsUI(Store.getPrefs());          // the category boxes now exist, so tick them

    // Typing a city: Save city, Enter, or clicking away all do the same lookup (once).
    const cityInput = $('city-input');
    let lookingUp = false;
    async function lookUpCity() {
        const value = cityInput.value.trim();
        if (lookingUp) return;
        if (!value || value === formatLocationLabel(Location.get())) { setLocationField(Location.get()); if (value) setStatus(`Location is ${value}.`); return; }
        lookingUp = true;
        setStatus('Looking up that city…');
        try {
            const resolved = await Location.searchCity(value);
            if (!resolved) { setStatus('Couldn\'t find that city. Try adding the state or country.', true); return; }
            setLocationField(resolved);
            await refreshLocationData(resolved);
            syncSettingsUI(Store.getPrefs());          // "Automatic" may now mean °C instead of °F
            setStatus(`Location set to ${formatLocationLabel(resolved)}.`);
        } catch (err) {
            setStatus('Couldn\'t look that up right now. Please try again.', true);
        } finally { lookingUp = false; }
    }
    cityInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); lookUpCity(); }
    });
    cityInput.addEventListener('blur', (e) => { if (e.relatedTarget !== $('city-search-btn') && !(e.relatedTarget && e.relatedTarget.classList && e.relatedTarget.classList.contains('city-suggest-item'))) lookUpCity(); });     // (the button does its own)
    $('city-search-btn').addEventListener('click', lookUpCity);

    // Suggestions while typing: the same free city search the page already uses, a few matches at a time.
    let suggestTimer = null, suggestSeq = 0;
    cityInput.addEventListener('input', () => {
        clearTimeout(suggestTimer);
        const q = cityInput.value.trim();
        if (q.length < 3) { $('city-suggest-list').classList.add('hidden'); return; }
        suggestTimer = setTimeout(async () => {
            const mine = ++suggestSeq;
            const names = await Location.suggestCities(q);
            if (mine !== suggestSeq) return;                     // typed on since
            const list = $('city-suggest-list');
            list.innerHTML = '';
            names.slice(0, 6).forEach(n => {
                const b = document.createElement('button');
                b.type = 'button'; b.className = 'city-suggest-item'; b.textContent = n;
                b.addEventListener('click', () => { cityInput.value = n; list.classList.add('hidden'); list.innerHTML = ''; lookUpCity(); });
                list.appendChild(b);
            });
            list.classList.toggle('hidden', names.length === 0);
        }, 350);
    });

    // Re-detect from the device.
    $('use-location-btn').addEventListener('click', async () => {
        setStatus('Finding your location…');
        const found = await Location.detect();
        if (!found) { setStatus('Couldn\'t get your location. Allow location access for this site, or type a city instead.', true); return; }
        setLocationField(found);
        await refreshLocationData(found);
        syncSettingsUI(Store.getPrefs());
        setStatus(`Location set to ${formatLocationLabel(Location.get())}.`);
    });
});
