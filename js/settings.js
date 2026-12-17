// The Settings page: location, weather on/off, Hebrew calendar on/off, account.
// js/app.js applies changes (fetching or dropping data); this file is the UI.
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
    $('pref-hebrew').checked = prefs.hebrewCalendarEnabled;
    $('pref-temp').value = prefs.tempUnit;
    $('pref-weekstart').value = prefs.weekStart;
    $('pref-calview').value = savedDefaultView(prefs) || 'month';      // no saved choice: the calendar opens on Month
    $('pref-photos').checked = prefs.showOutfitPhotos;

    // The other calendars. Public holidays follow the location's country.
    $('pref-public').checked = prefs.publicHolidays;
    $('pref-christian').checked = prefs.christianHolidays;
    $('pref-christian-style').value = prefs.christianStyle;
    $('pref-hijri').checked = prefs.hijriCalendar;
    $('pref-tips').checked = prefs.showTips !== false;
    if (typeof syncMoreSettings === 'function') syncMoreSettings(prefs);
    if (typeof Tips !== 'undefined' && Tips.applyMaster) Tips.applyMaster();
    $('pref-hebrew-date').checked = prefs.showHebrewDate === true;
    const country = publicHolidayCountry(Location.get());
    $('public-hint').textContent = country
        ? `Days off for ${countryName(country)}, based on your location.`
        : 'Set your location below and your country\'s days off will appear.';
    if (!hijriSupported()) {
        $('pref-hijri').disabled = true;
        $('hijri-hint').textContent = 'This browser can\'t show the Hijri calendar. Try updating it.';
    }

    // Say what "Automatic" currently means for the chosen location; units only matter with the weather on.
    $('pref-temp').options[0].textContent = `Automatic (${usesFahrenheit(Location.get()) ? '°F' : '°C'} here)`;

    // Nothing Jewish is mentioned unless the Hebrew calendar is on.
    $('repeat-jewish-note').textContent = prefs.hebrewCalendarEnabled
        ? ' Shabbos and Yom Tov count as activities automatically.' : '';

    // Repeat warnings: the details only matter while the switch is on.
    $('pref-repeat').checked = prefs.repeatWarnings;
    $('pref-lookback').value = String(prefs.repeatLookBack);
    document.querySelectorAll('#repeat-categories input').forEach(box => { box.checked = prefs.repeatCategories.includes(box.value); });
    refreshDependentSettings();
    renderCredits(prefs);
}

// Which controls depend on which switch. Worked out from the switches as they are on screen right now, every time a
// switch changes or the page is drawn, so a dropdown is never left disabled after its switch is turned back on.
function refreshDependentSettings() {
    const $ = (id) => document.getElementById(id);
    const on = (id) => !!$(id).checked;
    const christian = on('pref-christian'), weather = on('pref-weather'), repeat = on('pref-repeat');

    $('pref-christian-style').disabled = !christian;
    // Greyed out is explained, never left as a mystery.
    $('christian-style-hint').textContent = christian
        ? 'Western churches and Orthodox churches celebrate Easter on different days.'
        : 'Turn on Christian holidays above to choose which Easter dates to show.';
    $('pref-christian-style').title = christian ? '' : 'Turn on Christian holidays to choose';

    const hebrew = on('pref-hebrew');
    $('pref-hebrew-date').disabled = !hebrew;
    $('hebrew-date-hint').textContent = hebrew
        ? 'The date in the Hebrew calendar (like 7 Tevet) on each day and in the day’s window.'
        : 'Turn on the Hebrew calendar above to show Hebrew dates.';
    $('pref-temp').disabled = !weather;
    $('pref-temp').title = weather ? '' : 'Turn on the weather forecast to choose';

    $('pref-lookback').disabled = !repeat;
    const boxes = [...document.querySelectorAll('#repeat-categories input')];
    boxes.forEach(box => { box.disabled = !repeat; });
    $('repeat-categories-hint').textContent = repeat && boxes.length && boxes.every(b => !b.checked)
        ? 'Nothing selected, so there are no warnings. Pick at least one.'
        : 'Only these kinds of pieces count.';

    // Location only matters to those features.
    const uses = [];
    if (weather) uses.push('the weather forecast');
    if (on('pref-hebrew')) uses.push('the Hebrew calendar (candle-lighting times)');
    if (on('pref-public')) uses.push('your country\'s public holidays');
    const noneOn = uses.length === 0;
    $('location-card').classList.toggle('is-disabled', noneOn);
    $('city-input').disabled = noneOn;
    $('city-search-btn').disabled = noneOn;
    $('use-location-btn').disabled = noneOn;
    $('location-hint').textContent = noneOn
        ? 'Not needed while the weather, the Hebrew calendar and public holidays are all off. Your location isn\'t used or sent anywhere.'
        : `Used for ${uses.length > 1 ? uses.slice(0, -1).join(', ') + ' and ' + uses[uses.length - 1] : uses[0]}.`;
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

    // Switches. The change is saved to the account; js/app.js reacts to it.
    $('pref-weather').addEventListener('change', (e) => {
        savePref({ weatherEnabled: e.target.checked });
    });
    $('pref-hebrew').addEventListener('change', (e) => {
        savePref({ hebrewCalendarEnabled: e.target.checked });
    });
    $('pref-temp').addEventListener('change', (e) => {
        savePref({ tempUnit: e.target.value });
    });
    $('pref-weekstart').addEventListener('change', (e) => {
        savePref({ weekStart: e.target.value });
    });
    $('pref-calview').addEventListener('change', (e) => {
        const mode = e.target.value;
        if (!CALENDAR_VIEWS.includes(mode)) return;
        savePref({ defaultCalendarView: mode });
        showChosenDefaultView(mode);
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
    $('pref-hebrew-date').addEventListener('change', (e) => {
        savePref({ showHebrewDate: e.target.checked });
    });
    $('pref-hijri').addEventListener('change', (e) => {
        savePref({ hijriCalendar: e.target.checked });
    });

    // Repeat warnings: switch, how many past times, and which categories count.
    $('pref-repeat').addEventListener('change', (e) => {
        savePref({ repeatWarnings: e.target.checked });
    });
    $('pref-lookback').addEventListener('change', (e) => {
        savePref({ repeatLookBack: Number(e.target.value) });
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
