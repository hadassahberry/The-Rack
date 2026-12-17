const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Which range the calendar shows: 'week', '2weeks' or 'month'. It opens on the view saved in Settings > Default
// calendar view (see applyDefaultView below), or on Month when none was chosen. anchorDate is the date the range
// is built around: its month for 'month', its Sunday-start week for the others.
let viewMode = 'month';
let viewPickedByUser = false;      // the Week / 2 weeks / Month buttons were used this visit: a temporary choice, never overridden
let openingViewSettled = false;    // the account's saved default has been applied (once the server's answer has arrived)
let anchorDate;
let selectedDateKey;
let planningActiveCategory = 'tops';

// Kept in sync by Firestore's live listeners (see initLiveData) so render
// functions can read synchronously instead of awaiting Store on every call.
let plannerCloset = [];
let plannerOutfits = {};     // { 'YYYY-MM-DD': [{ id, label, itemIds, flagsOff }] } — what's planned each day
let plannerLoaded = false;    // the first answer for the planned days has arrived (so "nothing planned" is not said too early)
let plannerSchedule = {};    // { 'YYYY-MM-DD': [itemIds] } — the same days flattened (calendar cells, gap tags, "planned")
let plannerSavedOutfits = [];

// ---- Saving feedback (js/save-state.js) ----
// Plans save as you go. The line in the day popup (and, when the popup is closed, the one above the
// calendar) says Saving… / Saved / Couldn’t save – try again. A day whose save failed stays as the person
// left it on screen, and "try again" writes that same plan again.
let unsavedDays = {};        // { 'YYYY-MM-DD': [outfits] } — failed saves, shown (and retried) until one succeeds
let planSaveState = { status: 'idle', slow: false, failedCount: 0 };
let planSaveViews = null;
const planSaves = createSaveTracker({ onChange: (state) => { planSaveState = state; renderPlanSaveStatus(); } });
warnBeforeLeavingWhileSaving(planSaves);

function renderPlanSaveStatus() {
    if (!planSaveViews) return;
    const popupOpen = document.body.classList.contains('planning-open');
    planSaveViews.panel.render(planSaveState);
    planSaveViews.page.render(popupOpen ? { status: 'idle' } : planSaveState);     // one visible line at a time
}

function isoDateKey(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

document.addEventListener('DOMContentLoaded', () => {
    const today = new Date();
    anchorDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    selectedDateKey = isoDateKey(today);

    document.getElementById('prev-month-btn').addEventListener('click', () => stepView(-1));
    document.getElementById('next-month-btn').addEventListener('click', () => stepView(1));
    document.getElementById('today-btn').addEventListener('click', goToToday);
    const dayGrid = document.getElementById('month-grid');
    dayGrid.addEventListener('keydown', onCalendarKeydown);
    dayGrid.addEventListener('focusin', (e) => {        // however focus got onto a day (Tab, arrows, a click, a screen reader), it becomes the one Tab stop
        const day = e.target.closest && e.target.closest('.month-cell');
        if (!day) return;
        calendarFocusKey = day.dataset.date;
        dayGrid.querySelectorAll('.month-cell').forEach(c => { c.tabIndex = c === day ? 0 : -1; });
    });
    planSaveViews = {
        // Worded as being about the plan, so it never floats there as a bare "Saved" with nothing to say what was saved.
        panel: createSaveStatusView(document.getElementById('plan-save-status'), { onRetry: () => planSaves.retryFailed(), labels: PLAN_SAVE_LABELS }),
        page: createSaveStatusView(document.getElementById('calendar-save-status'), { onRetry: () => planSaves.retryFailed(), labels: PLAN_SAVE_LABELS })
    };
    document.getElementById('apply-undo-btn').addEventListener('click', undoApply);
    // "Change in Settings" under the calendar: straight to the location field.
    document.getElementById('calendar-defaults-btn').addEventListener('click', () => {
        document.querySelector('.nav-btn[data-tab="settings-view"]').click();
        const city = document.getElementById('city-input');
        const locCard = document.getElementById('location-card');
        if (locCard && locCard._set) locCard._set(true);          // sections start folded
        if (city && !city.disabled) { city.scrollIntoView({ block: 'center' }); city.focus(); }
    });
    document.getElementById('weather-retry-btn').addEventListener('click', retryWeather);
    document.getElementById('planning-weather-retry').addEventListener('click', retryWeather);
    document.addEventListener('weather-status', () => renderCalendar());   // loading / loaded / failed
    // which days are away (js/trips.js). When a trip's place or dates change, the Jewish-calendar data for its days (the
    // destination's candle lighting) is fetched; a tick on a packing list, which also arrives here, fetches nothing.
    let tripsSignature = null;
    document.addEventListener('trips-changed', () => {
        renderCalendar();
        const sig = Trips.list().map(t => [t.id, t.start, t.end, t.destination.latitude, t.destination.longitude, t.destination.timezone].join('|')).join(';');
        if (sig === tripsSignature) return;
        const first = tripsSignature === null;
        tripsSignature = sig;
        if (!first || sig) refreshHolidaysForView(Store.getLocation()).then(renderCalendar);
    });
    document.addEventListener('trip-weather', () => renderCalendar());     // a trip's destination forecast arrived or failed
    scheduleMidnightRefresh();
    // The planning panel is a popup: close with the button, a click outside, or Esc.
    document.getElementById('back-to-calendar-btn').addEventListener('click', closePlanningPopup);
    document.getElementById('planning-backdrop').addEventListener('click', closePlanningPopup);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && document.body.classList.contains('planning-open')) closePlanningPopup();
    });
    document.getElementById('view-switcher').addEventListener('click', (e) => {
        const btn = e.target.closest('[data-view]');
        if (!btn) return;
        viewPickedByUser = true;       // temporary: only this screen changes, nothing is saved
        setViewMode(btn.dataset.view);
    });
    document.getElementById('add-outfit-btn').addEventListener('click', () => {
        const id = newOutfitId();
        activeOutfitId = id;
        updateDay(selectedDateKey, outfits => [...outfits, { id, label: weekdayActivityFor(selectedDateKey, Store.getPrefs().weekdayActivities), itemIds: [], flagsOff: false, ...newOutfitExtras() }]);
    });

    window.waitForAuth().then(initCalendarLiveData);

    renderCalendar();
});

function initCalendarLiveData() {
    Store.onClosetChange((closet) => { plannerCloset = closet; renderCalendar(); if (typeof Trips !== 'undefined') Trips.refreshView(); });
    Store.onScheduleChange((byDate) => {
        plannerOutfits = byDate;
        plannerLoaded = true;
        // A day whose save failed keeps what the person did (the server copy reverted) until it is saved.
        for (const [date, outfits] of Object.entries(unsavedDays)) {
            if (outfits.length) plannerOutfits[date] = outfits; else delete plannerOutfits[date];
        }
        plannerSchedule = Store.flattenSchedule(plannerOutfits);
        renderCalendar();
        if (typeof Trips !== 'undefined') Trips.refreshView();        // the trip's days and packing checklist follow the planner
    });
    Store.onSavedOutfitsChange((outfits) => { plannerSavedOutfits = outfits; renderCalendar(); });
}

// One plain line saying what the numbers and highlights on the days are based on: which city, which unit, and which
// calendars are on (so "53°", a 🕯 time or a colored day never has to be guessed at). Built from the same settings
// the days are drawn from, so it can't disagree with them. '' when nothing here depends on the location.
function describeCalendarDefaults(prefs, location, unit) {
    const city = formatLocationLabel(location);
    const isDefault = !location || location.source === 'default';
    const parts = [];
    if (prefs.weatherEnabled) parts.push(`°${unit} highs`);
    if (prefs.hebrewCalendarEnabled) parts.push('🕯 candle times');
    if (prefs.publicHolidays) parts.push('green = public holiday');
    if (!parts.length || !city) return '';
    return `${parts.join(' · ')} · ${city}${isDefault ? ' (default: set yours in Settings)' : ''}`;
}

// The key to the calendar's colors and marks (drawn once).
function renderCalendarKey() {
    const ul = document.getElementById('calendar-key-list');
    if (!ul || ul.children.length || typeof CALENDAR_KEY_ROWS === 'undefined') return;
    const glyphs = { 'key-weather': '☀', 'key-candle': '🕯', 'key-trip': '', 'key-worn': '✓', 'key-note': 'Aa' };
    CALENDAR_KEY_ROWS.forEach(r => {
        const li = document.createElement('li');
        const sw = document.createElement('span');
        sw.className = 'key-swatch ' + r.swatch; sw.setAttribute('aria-hidden', 'true'); sw.textContent = glyphs[r.swatch] || '';
        const t = document.createElement('span'); t.textContent = r.text;
        li.append(sw, t);
        ul.appendChild(li);
    });
}
function renderCalendarDefaults(prefs) {
    renderCalendarKey();
    const box = document.getElementById('calendar-defaults-note');
    if (!box) return;
    const text = describeCalendarDefaults(prefs, Location.get(), currentTempUnit());
    box.classList.toggle('hidden', !text);
    document.getElementById('calendar-defaults-text').textContent = text;
}

const PLAN_SAVE_LABELS = { saving: 'Saving your plan…', saved: '✓ Plan saved', failed: 'Couldn’t save your plan –' };

function formatLocationLabel(location) {
    if (!location) return '';
    return location.region ? `${location.city}, ${location.region}` : location.city;
}

// Fetches whatever the user has switched on (Settings) for this location, then
// redraws. Anything switched off is never requested, so no location is sent
// to that service.
async function refreshLocationData(location) {
    const prefs = Store.getPrefs();
    if (prefs.weatherEnabled) await Weather.refresh(location);
    await refreshHolidaysForView(Store.getLocation() || location);
    renderCalendar();
}

// Every date shown in the current view. Month view fills out whole weeks, so
// it includes a few days from the neighboring months; the week views start on
// the Sunday of the anchor date's week.
function visibleDates() {
    const a = anchorDate;
    const weekStart = weekStartIndex();
    if (viewMode === 'month') {
        const y = a.getFullYear(), m = a.getMonth();
        const startDay = (new Date(y, m, 1).getDay() - weekStart + 7) % 7;   // blank days before the 1st
        const daysInMonth = new Date(y, m + 1, 0).getDate();
        const total = Math.ceil((startDay + daysInMonth) / 7) * 7;
        return Array.from({ length: total }, (_, i) => new Date(y, m, 1 + i - startDay));
    }
    const count = viewMode === 'week' ? 7 : 14;
    const daysIntoWeek = (a.getDay() - weekStart + 7) % 7;
    return Array.from({ length: count }, (_, i) => new Date(a.getFullYear(), a.getMonth(), a.getDate() - daysIntoWeek + i));
}

// Which weekday the calendar's week begins on (Settings): 0 = Sunday, 1 = Monday.
function weekStartIndex() {
    return resolveWeekStart(Store.getPrefs().weekStart) === 'mon' ? 1 : 0;      // a saved choice, else the device's region
}

// Holiday data comes from the network for two calendars, and only for the ones
// switched on: Hebcal (Jewish) one month at a time, and Nager.Date (public
// holidays) one year at a time. A week or 2-week view can straddle two months
// (or two years), so fetch each one that appears on screen. The Christian and
// Hijri calendars are worked out on the device and need nothing fetched.
async function refreshHolidaysForView(location) {
    const prefs = Store.getPrefs();
    const dates = visibleDates();
    const jobs = [];
    if (prefs.hebrewCalendarEnabled) {
        const months = new Map();
        dates.forEach(d => months.set(`${d.getFullYear()}-${d.getMonth()}`, d));
        months.forEach(d => jobs.push(Holidays.refresh(d.getFullYear(), d.getMonth() + 1, location)));
        // ...and, for any trip whose days are on screen, each month of those days for the DESTINATION (Hebcal needs a time zone)
        if (typeof Trips !== 'undefined') {
            const seen = new Set();
            Trips.list().forEach(trip => {
                const where = tripLocation(trip);
                if (!where.tzid) return;
                dates.filter(d => tripForDate(isoDateKey(d)) === trip).forEach(d => {
                    const key = `${trip.id}_${d.getFullYear()}-${d.getMonth() + 1}`;
                    if (!seen.has(key)) { seen.add(key); jobs.push(Holidays.refresh(d.getFullYear(), d.getMonth() + 1, where)); }
                });
            });
        }
    }
    if (prefs.publicHolidays) {
        const country = publicHolidayCountry(location || Location.get());
        new Set(dates.map(d => d.getFullYear())).forEach(y => jobs.push(PublicHolidays.refresh(y, country)));
    }
    await Promise.all(jobs);
}

function viewLabel(dates) {
    if (viewMode === 'month') return `${MONTH_NAMES[anchorDate.getMonth()]} ${anchorDate.getFullYear()}`;
    const first = dates[0], last = dates[dates.length - 1];
    const short = (d) => `${MONTH_NAMES[d.getMonth()].slice(0, 3)} ${d.getDate()}`;
    return first.getFullYear() === last.getFullYear()
        ? `${short(first)} – ${short(last)}, ${last.getFullYear()}`
        : `${short(first)}, ${first.getFullYear()} – ${short(last)}, ${last.getFullYear()}`;
}

async function stepView(direction) {
    anchorDate = stepAnchor(viewMode, anchorDate, direction);      // 2 weeks moves by ONE week (the other week stays on screen)
    renderCalendar();
    await refreshHolidaysForView(Store.getLocation());
    renderCalendar();
}

// "Today": come back to the current date in whichever view is open (Week, 2 weeks or
// Month) and select it. The view itself is not changed.
async function goToToday() {
    const now = new Date();
    anchorDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    selectedDateKey = isoDateKey(now);
    renderCalendar();
    await refreshHolidaysForView(Store.getLocation());
    renderCalendar();
}

// If the page stays open past midnight, today's marker moves to the new day by itself.
function scheduleMidnightRefresh() {
    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
    setTimeout(() => {
        renderCalendar();
        scheduleMidnightRefresh();
    }, nextMidnight - now);
}

// Opens the calendar on the saved default view. Called when the account's settings are first known (from this
// device's copy for the first paint, then with the server's answer) and never afterwards, so ordinary navigation,
// plan edits and unrelated settings updates leave the shown view alone. A view the person picked with the buttons
// this visit is never replaced. With no saved default nothing changes (the calendar stays on Month).
function applyDefaultView(prefs, meta) {
    if (openingViewSettled) return;
    if (meta && meta.fromCache === false) openingViewSettled = true;
    // "Open Planner in → Where I left off": the view this device last showed, instead of the default one.
    const last = typeof UIMemory !== 'undefined' ? UIMemory.get('plannerView', null) : null;
    const effective = prefs && prefs.plannerOpenIn === 'last' && CALENDAR_VIEWS.includes(last) ? { ...prefs, defaultCalendarView: last } : prefs;
    const mode = viewFromDefault({ prefs: effective, current: viewMode, userPicked: viewPickedByUser });
    if (mode) setViewMode(mode);
}

// Called by Settings when the person changes the default itself: the calendar shows it right away (it is their
// explicit choice, so it also counts as made for this visit and an older settings answer cannot undo it).
function showChosenDefaultView(mode) {
    viewPickedByUser = true;
    setViewMode(mode);
}

async function setViewMode(mode) {
    if (mode === viewMode || !['week', '2weeks', 'month'].includes(mode)) return;
    // The new range is built around the day you picked if you can see it, else today if
    // you can see that, else wherever you're looking now (js/view-range.js). Your
    // selected day is never changed by switching views.
    anchorDate = pickSwitchAnchor({
        fromMode: viewMode,
        toMode: mode,
        dates: visibleDates(),
        anchorDate,
        selectedKey: selectedDateKey,
        todayKey: isoDateKey(new Date())
    });
    viewMode = mode;
    if (typeof UIMemory !== 'undefined') UIMemory.set('plannerView', mode);
    renderCalendar();
    await refreshHolidaysForView(Store.getLocation());
    renderCalendar();
}

function renderCalendar() {
    renderCalendarGrid();
    renderPlanningPanel();
}

// Holiday data (and Friday candle-lighting) for one date. `cache` lets a
// caller rendering many dates reuse each month's map instead of re-reading it.
function getHolidayInfo(date, location, cache = {}) {
    const loc = location || Location.get();
    const k = `${date.getFullYear()}-${date.getMonth() + 1}_${loc.lat}_${loc.lon}`;       // per place: a trip's destination and home are different maps
    cache[k] = cache[k] || Holidays.getMap(date.getFullYear(), date.getMonth() + 1, loc);
    const info = cache[k][isoDateKey(date)];
    return typeof filterHolidayInfo === 'function' ? filterHolidayInfo(info, Store.getPrefs()) : info;       // candle times, minor holidays and the weekly portion follow Settings
}

// The place a day's Jewish-calendar data is for: the destination on a day of a trip (so candle lighting and holidays are the
// destination's), the given home location on any other day. Never the home location for a trip day.
function holidayLocationFor(dateKey, homeLocation) {
    const trip = typeof tripForDate === 'function' ? tripForDate(dateKey) : null;
    return trip ? tripLocation(trip) : homeLocation;
}

// "Shabbos", "Rosh Hashana I", ... for one date.
function holidayTitlesFor(date, holidayInfo) {
    return [
        ...(date.getDay() === 6 ? ['Shabbos'] : []),
        ...((holidayInfo && holidayInfo.holidays) ? holidayInfo.holidays.map(h => h.title) : [])
    ];
}

// A small photo of a piece (its color dot if it somehow has no photo).
// `alt` is '' where the piece's name is already written next to the photo.
function itemThumb(item, className, alt = item.name) {
    if (!itemPhoto(item)) {
        const dot = document.createElement('span');
        dot.className = 'color-dot';
        dot.style.background = item.color || '#ccc';
        return dot;
    }
    const img = document.createElement('img');
    img.className = className;
    img.src = itemPhoto(item);
    img.alt = alt;
    return img;
}

// The small "Demo" label for a sample piece (js/starter-closet.js), wherever its name is written out.
function demoBadge() {
    const badge = document.createElement('span');
    badge.className = 'badge badge-demo';
    badge.textContent = 'Demo';
    return badge;
}

const phoneQuery = window.matchMedia('(max-width: 640px)');
// Turning a phone sideways (or resizing a window) changes how many photos fit.
phoneQuery.addEventListener('change', () => renderCalendarGrid());

// How many photos fit in one calendar day before it says "+N".
function cellPhotoLimit() {
    if (phoneQuery.matches) return viewMode === 'month' ? 3 : 5;
    return viewMode === 'week' ? 5 : 4;
}

// The pieces planned for one calendar day: one group per outfit (activity),
// side by side, so two activities never blend together. Inside a group the
// pieces run head to toe, a top above a bottom.
function buildCellItems(outfits, closetById, showPhotos) {
    const groups = outfits
        .map(o => ({
            label: o.label || '',
            worn: o.worn === true,
            items: sortHeadToToe(o.itemIds.map(id => closetById[id]).filter(Boolean))
        }));
    // An outfit with no pieces yet (just an activity, or nothing at all) is still on the day, so it still
    // shows: as a dashed tag with its activity, never as a blank day.
    const withPieces = groups.filter(g => g.items.length > 0).length;

    // (spans, not divs: the whole day is a <button>, which may only hold inline elements)
    const box = document.createElement('span');
    box.className = showPhotos ? 'cell-items cell-groups' : 'cell-items';
    if (groups.length > 1) box.classList.add('multi');
    const limit = cellPhotoLimit();       // pieces per outfit before "+N"
    let tallestStack = 1;                 // most photos in any one outfit's column (drives their size in CSS)

    groups.forEach(group => {
        const groupEl = document.createElement('span');
        groupEl.className = 'cell-group' + (group.worn && group.items.length ? ' is-worn' : '');
        let tick = null;                 // the green check for a worn outfit; placed inside the photos (or the names) below
        if (group.worn && group.items.length) {
            tick = document.createElement('span');
            tick.className = 'cell-worn-tick';
            tick.setAttribute('aria-hidden', 'true');
            tick.title = 'Worn';
            tick.textContent = '✓';
        }
        if (group.items.length === 0) {
            groupEl.classList.add('is-empty');
            const tag = document.createElement('span');
            tag.className = 'cell-empty-outfit';
            tag.textContent = group.label || 'Outfit';
            tag.title = `${group.label || 'Outfit'}: no pieces yet`;
            groupEl.appendChild(tag);
            box.appendChild(groupEl);
            return;
        }
        if (group.label) {
            const label = document.createElement('span');
            label.className = 'cell-group-label';
            label.textContent = group.label;
            label.title = group.label;
            groupEl.appendChild(label);
        }

        if (!showPhotos) {
            group.items.forEach(item => {
                const row = document.createElement('span');
                row.className = 'cell-item-row';
                const dot = document.createElement('span');
                dot.className = 'color-dot';
                dot.style.background = item.color || '#ccc';
                row.append(dot, document.createTextNode(item.name));
                groupEl.appendChild(row);
            });
            if (tick) groupEl.appendChild(tick);
        } else {
            const photos = document.createElement('span');
            photos.className = 'cell-photos';
            const shown = group.items.length > limit ? group.items.slice(0, limit - 1) : group.items;
            shown.forEach(item => {
                const thumb = itemThumb(item, 'cell-thumb');
                thumb.title = item.name;
                photos.appendChild(thumb);
            });
            if (shown.length < group.items.length) {
                const more = document.createElement('span');
                more.className = 'cell-more';
                more.textContent = `+${group.items.length - shown.length}`;
                photos.appendChild(more);
            }
            tallestStack = Math.max(tallestStack, photos.children.length);        // counted before the worn check is added: it is not a photo
            if (tick) photos.appendChild(tick);
            groupEl.appendChild(photos);
        }
        box.appendChild(groupEl);
    });
    // CSS sizes the photos from these: as big as the day's width and height allow,
    // smaller with more pieces or more outfits.
    if (showPhotos) {
        box.style.setProperty('--per-row', String(Math.min(2, Math.max(1, withPieces))));   // outfits beyond two wrap underneath
        box.style.setProperty('--n', String(tallestStack));
        // A lone outfit of three or more pieces is laid out in two columns (2 x 2 for four) so each photo is about half the day's width,
        // instead of one narrow column of tiny ones. With several outfits side by side each already has only its share of the width.
        // Month view (a small day): a lone outfit of two or more pieces is two columns. A 2-week day is taller: up to three pieces stay one
        // centred column (bigger photos), four become 2 x 2. A week day is tallest: always one column. Several outfits side by side keep one each.
        const lone = withPieces <= 1;
        const colsMonth = lone && tallestStack >= 2 ? 2 : 1, colsTall = lone && tallestStack >= 4 && viewMode === '2weeks' ? 2 : 1;
        box.style.setProperty('--pcols', String(colsMonth));
        box.style.setProperty('--prows', String(Math.ceil(tallestStack / colsMonth)));
        box.style.setProperty('--pcols-tall', String(colsTall));
        box.style.setProperty('--prows-tall', String(Math.ceil(tallestStack / colsTall)));
    }
    return box;
}

// Clicking a day opens the planning panel (that day's outfit + the photo
// closet to pick from) as a popup over the calendar, on every screen size.
function openPlanningPopup() {
    applyStatus = null;                    // a fresh look at the day: no leftover message from before
    renderApplyStatus();
    const panel = document.querySelector('.planning-panel');
    document.body.classList.add('planning-open');
    if (typeof HelpChoose !== 'undefined') HelpChoose.reset();       // no suggestions carry over from another day
    planSaves.clearSaved();                // a freshly opened day shows no save status until something in it is saved
    renderPlanSaveStatus();
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'planning-date');
    panel.scrollTop = 0;
    planningActiveCategory = 'tops';                       // every day starts on the same tab, at the top of its list
    const pieceList = document.getElementById('planning-piece-grid'); if (pieceList) pieceList.scrollTop = 0;
    renderPlanningPanel();
    // It is genuinely modal: focus moves in (to the Close button), Tab stays inside, and the calendar
    // and page behind are blocked (only the dim backdrop stays clickable, to close it). Closing hands
    // focus back to the day that was opened (see returnTo: the calendar redraws, so the button that
    // was clicked may be gone).
    ModalDialogs.open(panel, {
        initialFocus: document.getElementById('back-to-calendar-btn'),
        keep: [document.getElementById('planning-backdrop')],
        returnTo: () => {
            const day = document.querySelector(`#month-grid [data-date="${selectedDateKey}"]`);
            if (day) calendarFocusKey = selectedDateKey;
            return day;
        }
    });
}

// Opens a day's planning window, exactly as clicking that day does (used by the first-run offer to start on today).
function openDayForPlanning(dateKey) {
    if (!visibleDates().some(d => isoDateKey(d) === dateKey)) {
        const d = new Date(dateKey + 'T00:00:00');
        anchorDate = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    }
    selectedDateKey = dateKey;
    calendarFocusKey = dateKey;
    renderCalendar();
    openPlanningPopup();
}

// An outfit with no piece and no activity is nothing yet: "Add an outfit" and then closing the day must not leave an empty
// dashed chip saved in the plan. (Closing is the one moment that cleans them up, including ones saved by older versions.)
const isEmptyOutfit = (o) => !(o.itemIds && o.itemIds.length) && !String(o.label || '').trim();
function dropEmptyOutfits(dateKey) {
    if (!dateKey || !(plannerOutfits[dateKey] || []).some(isEmptyOutfit)) return;
    const active = (plannerOutfits[dateKey] || []).find(o => o.id === activeOutfitId);
    if (active && isEmptyOutfit(active)) activeOutfitId = null;
    updateDay(dateKey, outfits => outfits.filter(o => !isEmptyOutfit(o)));
    renderCalendar();
}

function closePlanningPopup() {
    const wasOpen = document.body.classList.contains('planning-open');
    if (wasOpen) dropEmptyOutfits(selectedDateKey);
    const panel = document.querySelector('.planning-panel');
    document.body.classList.remove('planning-open');
    renderPlanSaveStatus();
    panel.removeAttribute('role');
    panel.removeAttribute('aria-modal');
    panel.removeAttribute('aria-labelledby');
    if (wasOpen) ModalDialogs.close(panel);   // un-blocks the page and returns keyboard focus to the day that was opened
}

// Keyboard focus on the calendar's days. The grid is ONE Tab stop (the day in calendarFocusKey,
// else the selected day, else today); the arrow keys move between days (see onCalendarKeydown).
let calendarFocusKey = null;     // the day that is the Tab stop / has keyboard focus
let pendingFocusKey = null;      // a day to give focus to once the grid has been rebuilt

function renderCalendarGrid() {
    const grid = document.getElementById('month-grid');
    if (!grid) return;
    // The grid is rebuilt from scratch on every redraw (a saved plan arriving, a day being
    // picked...), which would drop keyboard focus: remember which day had it and put it back.
    const focused = document.activeElement;
    const keepFocusKey = pendingFocusKey || (grid.contains(focused) && focused.dataset ? focused.dataset.date : null);
    pendingFocusKey = null;
    grid.innerHTML = '';
    grid.className = `month-grid view-${viewMode}`;
    // Lets CSS treat the weekday header row differently per view (phones
    // show week / 2-week views as a day-by-day list instead of a grid).
    grid.closest('.calendar-panel').dataset.view = viewMode;

    const dates = visibleDates();
    document.getElementById('month-label').textContent = viewLabel(dates);
    document.getElementById('view-sublabel').textContent = describeViewRange(viewMode, dates, new Date());   // "This week", "Next month"...

    // Weekday header row follows the chosen first day of the week.
    const weekStart = weekStartIndex();
    document.querySelector('.weekday-row').innerHTML = Array.from({ length: 7 }, (_, i) =>
        `<span data-dow="${(weekStart + i) % 7}">${WEEKDAY_NAMES[(weekStart + i) % 7].slice(0, 3).toUpperCase()}</span>`).join('');
    const unit = viewMode === 'month' ? 'month' : 'week';          // the 2-week view also steps by one week
    document.getElementById('prev-month-btn').setAttribute('aria-label', `Previous ${unit}`);
    document.getElementById('next-month-btn').setAttribute('aria-label', `Next ${unit}`);
    document.querySelectorAll('#view-switcher [data-view]').forEach(btn => {
        const active = btn.dataset.view === viewMode;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
    });

    const location = Location.get();
    const prefs = Store.getPrefs();                    // Settings: weather / Hebrew calendar on or off
    const weatherMap = prefs.weatherEnabled ? Weather.getForecastMap(location) : {};
    const holidayMaps = {};
    const closetById = Object.fromEntries(plannerCloset.map(i => [i.id, i]));

    const todayKey = isoDateKey(new Date());

    // The single Tab stop: the day that last had focus, else the selected day, else today, else the first day shown.
    const visibleKeys = dates.map(isoDateKey);
    const firstShown = dates.find(d => viewMode !== 'month' || d.getMonth() === anchorDate.getMonth()) || dates[0];
    const tabStopKey = [calendarFocusKey, selectedDateKey, todayKey].find(k => k && visibleKeys.includes(k)) || isoDateKey(firstShown);

    const markerKindsShown = new Set();      // which markers appear in this view (for the key under the calendar)
    for (const cellDate of dates) {
        const dateKey = isoDateKey(cellDate);
        const isToday = dateKey === todayKey;
        const isCurrentMonth = viewMode !== 'month' || cellDate.getMonth() === anchorDate.getMonth();
        const holidayInfo = prefs.hebrewCalendarEnabled ? getHolidayInfo(cellDate, holidayLocationFor(dateKey, location), holidayMaps) : undefined;
        const holidayTitles = prefs.hebrewCalendarEnabled ? holidayTitlesFor(cellDate, holidayInfo) : [];
        // A forecast only for days it really covers (today and the next 15). Never for a past
        // day (even a stale saved one) and never made up; why a day has none is explained
        // by the legend under the calendar and by the day's own popup.
        // A day of a trip shows the DESTINATION's forecast, or nothing: never the home forecast (js/trips.js).
        const tripDay = typeof tripWeatherFor === 'function' ? tripWeatherFor(dateKey) : null;
        const weather = tripDay ? tripDay.forecast : (prefs.weatherEnabled ? weatherFor(dateKey, weatherMap, todayKey).forecast : null);
        const extra = extraCalendarNotes(cellDate, prefs, location);   // public / Christian / Hijri

        // Each day is a real <button>: it can be reached with Tab / the arrow keys, shows a focus
        // ring, and opens with Enter or Space exactly as a click does. Its spoken name is the
        // date plus what matters (see js/calendar-access.js); everything inside is for the eye.
        // (A button may only contain inline elements, so the parts inside are spans.)
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'month-cell';
        cell.dataset.date = dateKey;
        cell.dataset.dow = String(cellDate.getDay());
        cell.tabIndex = dateKey === tabStopKey ? 0 : -1;
        if (!isCurrentMonth) cell.classList.add('not-current');
        if (holidayTitles.length > 0) cell.classList.add('holiday');
        else if (extra.notes.some(n => n.kind === 'public')) cell.classList.add('public-holiday');
        if (dateKey === selectedDateKey) cell.classList.add('selected');
        if (isToday) { cell.classList.add('today'); cell.setAttribute('aria-current', 'date'); }   // its own marker, separate from "selected"
        cell.setAttribute('aria-label', dayAccessibleName({
            date: cellDate,
            isToday,
            isSelected: dateKey === selectedDateKey,
            outfits: plannerOutfits[dateKey] || [],
            hijriDate: formatHijri(extra.hijri, 'full'),
            holidayNames: [...holidayTitles.filter(t => t !== 'Shabbos'), ...extra.notes.map(n => n.text)]   // real holidays, not the weekly Shabbos
        }) + (tripDay ? ` On a trip to ${tripDay.trip.destination.name}.` : ''));
        if (tripDay) cell.classList.add('in-trip');
        if ((plannerOutfits[dateKey] || []).some(o => o.worn === true && o.itemIds.length)) cell.classList.add('has-worn');
        cell.addEventListener('click', () => {
            selectedDateKey = dateKey;
            calendarFocusKey = dateKey;
            renderCalendar();
            openPlanningPopup();      // narrow screens: the day's closet pops up right here
        });

        const holidayLabel = holidayTitles.length > 0
            ? `<span class="cell-holiday-label">${holidayTitles.join(' / ')}</span>` : '';
        const candleLabel = (holidayInfo && holidayInfo.candleLighting)
            ? `<span class="cell-candle-label">🕯 ${holidayInfo.candleLighting}</span>` : '';
        const weatherBadge = weather
            ? `<span class="cell-weather">${weatherInfo(weather.code, weather.high).icon} ${formatTemp(weather.high, true)}</span>` : '';
        const tripLabel = tripDay
            ? `<span class="cell-trip" title="On a trip to ${escapeHtml(tripDay.trip.destination.label)}"><span class="cell-trip-name">${escapeHtml(tripDay.trip.destination.name)}</span></span>` : '';
        // The date row comes first and the labels (trip, holiday names, notes) go under it, so the numbers line up across a row
        // however many labels a day has.
        cell.innerHTML = `
            <span class="cell-top-row">
                <span class="cell-weekday">${WEEKDAY_NAMES[cellDate.getDay()].slice(0, 3)}</span>
                <span class="cell-date-num">${cellDate.getDate()}${isToday ? '<span class="sr-only"> (today)</span>' : ''}</span>
                ${weatherBadge}
            </span>
            ${tripLabel}
            ${holidayLabel}
            ${candleLabel}
            ${(plannerOutfits[dateKey] || []).length ? '' : '<span class="cell-add" aria-hidden="true">+</span>'}
        `;
        // Holiday names from the other calendars (built as elements: some come
        // from the network) and the Hijri date.
        const topRow = cell.querySelector('.cell-top-row');
        if (extra.notes.length) {
            const box = document.createElement('span');
            box.className = 'cell-notes';
            extra.notes.forEach(n => {
                const note = document.createElement('span');
                note.className = `cell-note cell-note-${n.kind}`;
                note.textContent = n.text;
                note.title = n.text;
                box.appendChild(note);
            });
            topRow.after(box);
        }
        if (prefs.hebrewCalendarEnabled && prefs.showHebrewDate && typeof hebrewDateText === 'function') {
            const hd = hebrewDateText(cellDate);
            if (hd) {
                const heb = document.createElement('span');
                heb.className = 'cell-hebrew-date';
                heb.textContent = hd;
                heb.title = hebrewDateText(cellDate, { withYear: true });
                topRow.after(heb);
            }
        }
        if (extra.hijri) {
            const h = extra.hijri;
            const hijri = document.createElement('span');
            hijri.className = 'cell-hijri';
            hijri.title = formatHijri(h, 'full');
            const full = document.createElement('span');
            full.className = 'hijri-full';
            full.textContent = formatHijri(h, 'compact');
            const short = document.createElement('span');          // phone month view: no room for words
            short.className = 'hijri-short';
            short.textContent = formatHijri(h, 'short');
            hijri.append(full, short);
            topRow.after(hijri);
        }
        // Phone month view: the words (weather, holiday names, candle times) live in the day's
        // popup, so a few tiny shapes under the date say "there is something here". Decoration
        // only (aria-hidden): the day's spoken name and its popup carry the real details.
        const markers = dayMarkers({
            hasWeather: !!weather,
            weatherIcon: weather ? weatherInfo(weather.code, weather.high).icon : '',
            hasHoliday: holidayTitles.some(t => t !== 'Shabbos') || extra.notes.length > 0,   // not the weekly Shabbos
            hasCandles: !!(holidayInfo && holidayInfo.candleLighting),
            hasEmptyOutfit: (plannerOutfits[dateKey] || []).some(o => !o.itemIds.some(id => closetById[id]))   // planned, but no pieces yet
        });
        if (markers.length) {
            const row = document.createElement('span');
            row.className = 'cell-markers';
            row.setAttribute('aria-hidden', 'true');
            markers.forEach(m => {
                const mark = document.createElement('span');
                mark.className = `cm cm-${m.kind}`;
                mark.textContent = m.glyph;
                row.appendChild(mark);
                markerKindsShown.add(m.kind);
            });
            topRow.after(row);
        }
        // The planned pieces: little photos (Settings → Outfit photos) or names.
        // Built as elements, not HTML, so an item's name can't break the page.
        cell.appendChild(buildCellItems(plannerOutfits[dateKey] || [], closetById, prefs.showOutfitPhotos));
        grid.appendChild(cell);
    }
    renderWeatherLegend(prefs.weatherEnabled, dates, weatherMap, todayKey);
    renderCalendarDefaults(prefs);
    renderMarkerKey(markerKindsShown);

    if (keepFocusKey) {                       // put keyboard focus back on the day that had it
        const again = grid.querySelector(`[data-date="${keepFocusKey}"]`);
        if (again) again.focus({ preventScroll: true });
    }
}

// Arrow keys, Home / End and Page Up / Down move between the days; Enter and Space open one
// (a <button> does that by itself). Only the focused day is a Tab stop, so Tab passes over
// the whole calendar in one step instead of through all of its days.
function onCalendarKeydown(e) {
    const cell = e.target.closest && e.target.closest('.month-cell');
    if (!cell || e.altKey || e.ctrlKey || e.metaKey) return;
    // Up / Down follow the layout: a week down in the 7-column grid, but just the next day when the
    // days are stacked in one column (the Week and 2-week views on a phone).
    let key = e.key;
    const oneColumn = getComputedStyle(document.getElementById('month-grid')).gridTemplateColumns.trim().split(/\s+/).length === 1;
    if (oneColumn && key === 'ArrowUp') key = 'ArrowLeft';
    if (oneColumn && key === 'ArrowDown') key = 'ArrowRight';
    let target = calendarKeyTarget({ key, dateKey: cell.dataset.date, viewMode, weekStart: weekStartIndex() });
    // With Sat & Sun hidden, Left and Right skip over them.
    const hidden = document.querySelector('.calendar-panel.opt-no-weekends');
    if (hidden && target && (key === 'ArrowLeft' || key === 'ArrowRight')) {
        for (let n = 0; n < 3 && target; n++) {
            const dow = new Date(target + 'T12:00:00').getDay();
            if (dow !== 0 && dow !== 6) break;
            target = calendarKeyTarget({ key, dateKey: target, viewMode, weekStart: weekStartIndex() });
        }
    }
    if (!target) return;
    e.preventDefault();                       // the arrows and Page keys shouldn't also scroll the page
    focusCalendarDay(target);
}

function focusCalendarDay(dateKey) {
    const grid = document.getElementById('month-grid');
    calendarFocusKey = dateKey;
    const shown = grid.querySelector(`[data-date="${dateKey}"]`);
    if (shown) {                              // already on screen: move focus (and the one Tab stop) there
        grid.querySelectorAll('.month-cell').forEach(c => { c.tabIndex = c === shown ? 0 : -1; });
        shown.focus();
        return;
    }
    // Off the edge of what's showing: move the view just far enough, then focus the day.
    anchorDate = anchorToShow(viewMode, dateKey);
    pendingFocusKey = dateKey;
    renderCalendar();
    refreshHolidaysForView(Store.getLocation()).then(renderCalendar);     // focus stays on the day through this redraw too
}

// --- Weather: what to show for a day, and why there's sometimes nothing (js/weather-status.js) ---

// { avail, forecast }: why a day has or hasn't got weather, and the forecast itself when it does.
function weatherFor(dateKey, weatherMap, todayKey) {
    const avail = weatherAvailability({ dateKey, todayKey, hasForecast: !!weatherMap[dateKey], status: Weather.status });
    return { avail, forecast: avail.kind === 'available' ? weatherMap[dateKey] : null };
}

// One quiet line under the calendar explaining the markers that are actually showing
// (phone month view only; CSS hides it elsewhere). The wording is in js/calendar-access.js.
function renderMarkerKey(kinds) {
    const key = document.getElementById('marker-key');
    if (!key) return;
    const text = markerKeyText(kinds);
    key.classList.toggle('hidden', !text);
    key.textContent = text;
}

// The one quiet line under the calendar. Shown only when some visible day has no forecast
// (past, too far ahead, still loading, or the request failed), and only if weather is on.
function renderWeatherLegend(enabled, dates, weatherMap, todayKey) {
    const box = document.getElementById('weather-legend');
    if (!box) return;
    const legend = enabled
        ? weatherLegend({ visibleKeys: dates.map(isoDateKey).filter(k => !(typeof tripForDate === 'function' && tripForDate(k))), todayKey, hasForecastFor: k => !!weatherMap[k], status: Weather.status })
        : null;
    box.classList.toggle('hidden', !legend);
    box.classList.toggle('is-error', !!legend && legend.retry);
    document.getElementById('weather-legend-text').textContent = legend ? legend.text : '';
    document.getElementById('weather-retry-btn').classList.toggle('hidden', !(legend && legend.retry));
}

// "Try again" after a failed forecast request. The calendar redraws as the request starts and ends.
function retryWeather() {
    const tripDay = typeof tripWeatherFor === 'function' ? tripWeatherFor(selectedDateKey) : null;
    if (tripDay) return Trips.refreshWeather(tripDay.trip, { force: true });       // a trip day: the destination's forecast
    return Weather.refresh(Location.get());
}

function computeGapDays(itemId, excludeDateKey) {
    const selected = new Date(excludeDateKey);
    let nearest = null;

    Object.keys(plannerSchedule).forEach(dateKey => {
        if (dateKey === excludeDateKey) return;
        if (!plannerSchedule[dateKey].includes(itemId)) return;
        const diffDays = Math.round((new Date(dateKey) - selected) / 86400000);
        if (nearest === null || Math.abs(diffDays) < Math.abs(nearest)) nearest = diffDays;
    });

    return nearest;
}

// ---------------------------------------------------------------------------
// Outfits on the selected day
//
// A day can hold several outfits ("Friday night", "Class"...), each with an
// optional activity label. The piece picker and saved outfits act on the
// ACTIVE outfit (the highlighted card). Repeat warnings come from js/repeats.js.
// ---------------------------------------------------------------------------

let activeOutfitId = null;

// A day that has already passed: outfits added to it start as worn (what you wore), unless the person turns that off.
const pastWornDefaultOn = () => Store.getPrefs().pastDaysWorn !== false;
const isPastDay = (dateKey) => dateKey < isoDateKey(new Date());
function newOutfitExtras() { return isPastDay(selectedDateKey) && pastWornDefaultOn() ? { worn: true } : {}; }

function newOutfitId() {
    return 'out_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// Edits one day's outfits and saves. `mutate` gets a copy of the list and
// returns the new list (an empty list removes the day).
function updateDay(dateKey, mutate) {
    const copy = (plannerOutfits[dateKey] || []).map(o => ({ ...o, itemIds: [...o.itemIds] }));
    const next = mutate(copy);
    // Apply it locally straight away. A second tap before the save comes back
    // from the server then builds on this change instead of overwriting it.
    if (next.length) plannerOutfits[dateKey] = next; else delete plannerOutfits[dateKey];
    plannerSchedule = Store.flattenSchedule(plannerOutfits);
    renderApplyStatus();      // any change to a day makes an earlier "Added…" notice (and its Undo) out of date, right away
    delete unsavedDays[dateKey];                 // this edit already builds on (and replaces) any earlier failed one for the day
    // Saved only when the server has confirmed it. The same list is what "try again" writes, so a retry can
    // neither lose the edit nor add a second copy (the day's document is replaced, not appended to).
    return planSaves.run(dateKey, () => Store.setScheduleOutfits(dateKey, next), {
        onOk: (latest) => { if (latest) delete unsavedDays[dateKey]; },
        onFail: (err, latest) => {
            console.error('Saving the plan failed', err);
            if (!latest) return;                       // a newer edit to this day has replaced it
            unsavedDays[dateKey] = next;
            if (next.length) plannerOutfits[dateKey] = next; else delete plannerOutfits[dateKey];
            plannerSchedule = Store.flattenSchedule(plannerOutfits);
            renderCalendar();
        }
    });
}

// Shabbos (Saturdays) and Yom Tov count as activities on their own when the
// Hebrew calendar is on, so repeats are caught without any typing. Yom Tov
// needs that month's holiday data to be on this device, which it is for any
// month that's been viewed.
function autoActivityLabel(dateKey, prefs, location, cache) {
    if (!prefs.hebrewCalendarEnabled) return '';
    const date = new Date(dateKey + 'T00:00:00');
    const info = getHolidayInfo(date, holidayLocationFor(dateKey, location), cache);
    if (info && info.holidays && info.holidays.some(h => h.yomtov)) return 'Yom Tov';
    return date.getDay() === 6 ? 'Shabbos' : '';
}

// An outfit's activity: what the user typed, otherwise the automatic one.
function makeLabelOf(prefs, location) {
    const cache = {};
    return (dateKey, outfit) => (outfit.label || '').trim() || autoActivityLabel(dateKey, prefs, location, cache);
}

// This person's activities, as saved on their plans, most recently used first (js/activities.js).
// Nothing is built in: no plans means an empty list.
// What the Activity field offers: the person's own recent activities (minus ones they removed), then the usual occasions.
function savedActivities() {
    return activitiesWithSuggestions(activityList(plannerOutfits, Date.now()), Store.getPrefs().hiddenActivities || []);
}

// Removes an activity from the recent list only; plans that use it are not touched.
function forgetRecentActivity(label) {
    const key = activityKey(label);
    const hidden = (Store.getPrefs().hiddenActivities || []);
    if (!hidden.includes(key)) Store.savePrefs({ hiddenActivities: [...hidden, key] });
}

// Saves an activity on one of the selected day's outfits. The time is kept so the list can show
// the most recently used first. Only that outfit's label changes; the rest of the plan is as it was.
function setOutfitActivity(outfitId, label) {
    // Using an activity again brings it back to the recent list if it had been removed from it.
    const hidden = Store.getPrefs().hiddenActivities || [];
    if (label && hidden.includes(activityKey(label))) Store.savePrefs({ hiddenActivities: hidden.filter(k => k !== activityKey(label)) });
    const saved = updateDay(selectedDateKey, outfits => {
        const o = outfits.find(x => x.id === outfitId);
        if (o) {
            o.label = label;
            if (label) o.labelAt = Date.now(); else delete o.labelAt;
        }
        return outfits;
    });
    if (label) offerWeekdayDefault(selectedDateKey);
    return saved;
}

// The same activity three weeks running on one weekday: offer, once, to make it that weekday's default (Settings → My week).
function offerWeekdayDefault(dateKey) {
    if (typeof learnWeekdayDefault !== 'function' || typeof showUndoToast !== 'function') return;
    const prefs = Store.getPrefs();
    const found = learnWeekdayDefault(plannerOutfits, dateKey, prefs.weekdayActivities, prefs.weekdayOffered);
    if (!found) return;
    Store.savePrefs({ weekdayOffered: [...(prefs.weekdayOffered || []), found.dow] });          // asked once per weekday, whatever the answer
    showUndoToast(`Always ${found.label} on ${WEEKDAY_NAMES[found.dow]}s?`, async () => {
        Store.savePrefs({ weekdayActivities: { ...(Store.getPrefs().weekdayActivities || {}), [found.dow]: found.label } });
    }, { ms: 12000, actionLabel: 'Yes', doneText: 'Saved in Settings → My week.' });
}

function repeatContextFor(dateKey, outfit, prefs, labelOf) {
    return repeatContext({ dateKey, label: labelOf(dateKey, outfit), outfitsByDate: plannerOutfits, labelOf, prefs });
}

// "Worn to Class · 2 weeks ago"
function repeatTagText(ctx, occurrence) {
    return `Worn to ${ctx.label} · ${describeWhen(occurrence.daysAway)}`;
}

function setActiveOutfit(id) {
    if (activeOutfitId === id) return;
    activeOutfitId = id;
    document.querySelectorAll('#planning-items .outfit-card').forEach(card => {
        card.classList.toggle('active', card.dataset.outfitId === id);
    });
    renderPicker();   // the picker's highlights and warnings depend on the active outfit
}

// Copy an outfit to other days, or repeat it every week. The copies are new outfits (not marked as worn); a day that already
// has an outfit with exactly these pieces is skipped rather than given a second copy.
function copyOutfitToDates(outfit, dateKeys) {
    const sig = (ids) => [...ids].sort().join('|');
    let added = 0, already = 0;
    const made = [];                                   // { date, id } of every copy, so Undo can take exactly those back
    for (const date of dateKeys) {
        if ((plannerOutfits[date] || []).some(o => sig(o.itemIds) === sig(outfit.itemIds))) { already++; continue; }
        const id = newOutfitId();
        updateDay(date, list => [...list, { id, label: outfit.label || '', itemIds: [...outfit.itemIds], flagsOff: !!outfit.flagsOff }]);
        made.push({ date, id });
        added++;
    }
    return { added, already, made };
}

function copyResultText(r, what) {
    if (r.added === 0) return r.already ? `Nothing to add: ${r.already === 1 ? 'that day already has' : 'those days already have'} this outfit.` : '';
    return `Added to ${what}${r.already ? `; ${pluralize(r.already, 'day')} already had it` : ''}. Copies aren’t marked as worn.`;
}

// The days a copy would land on: the chosen day, then the same weekday for each extra week.
function copyTargets(startKey, weeks) {
    return Array.from({ length: Math.max(1, weeks) }, (_, k) => caAddDays(startKey, 7 * k));
}

// One panel: pick the day, optionally repeat weekly, SEE the dates, then copy. The result names the dates and can be undone.
function buildCopyPanel(outfit) {
    const wrap = document.createElement('div');
    wrap.className = 'outfit-copy';
    const toggle = document.createElement('button');
    toggle.type = 'button'; toggle.className = 'link-btn outfit-copy-toggle';
    toggle.textContent = 'Copy to another day…';
    toggle.setAttribute('aria-expanded', 'false');
    const panel = document.createElement('div');
    panel.className = 'outfit-copy-panel hidden';
    const uid = outfit.id;

    const copyRow = document.createElement('div'); copyRow.className = 'outfit-copy-row';
    const dateLabel = document.createElement('label'); dateLabel.setAttribute('for', 'copy-date-' + uid); dateLabel.textContent = 'Copy to';
    const date = document.createElement('input'); date.type = 'date'; date.id = 'copy-date-' + uid; date.value = caAddDays(selectedDateKey, 1);
    copyRow.append(dateLabel, date);

    const repeatRow = document.createElement('div'); repeatRow.className = 'outfit-copy-row';
    const weeksLabel = document.createElement('label'); weeksLabel.setAttribute('for', 'copy-weeks-' + uid); weeksLabel.textContent = 'Repeat';
    const weeks = document.createElement('select'); weeks.id = 'copy-weeks-' + uid;
    [[1, 'Just that day'], [2, 'Weekly, 2 times'], [3, 'Weekly, 3 times'], [4, 'Weekly, 4 times'], [8, 'Weekly, 8 times'], [12, 'Weekly, 12 times']].forEach(([n, text]) => {
        const o = document.createElement('option'); o.value = String(n); o.textContent = text; weeks.appendChild(o);
    });
    repeatRow.append(weeksLabel, weeks);

    const preview = document.createElement('p'); preview.className = 'setting-hint outfit-copy-preview';
    const actions = document.createElement('div'); actions.className = 'outfit-copy-row';
    const copyBtn = document.createElement('button'); copyBtn.type = 'button'; copyBtn.className = 'secondary-btn'; copyBtn.textContent = 'Copy';
    actions.appendChild(copyBtn);
    const status = document.createElement('p'); status.className = 'setting-hint outfit-copy-status'; status.setAttribute('role', 'status');

    const targets = () => /^\d{4}-\d{2}-\d{2}$/.test(date.value) ? copyTargets(date.value, Number(weeks.value)).filter(k => k !== selectedDateKey) : [];
    const datesText = (keys) => keys.length > 4 ? `${shortDate(keys[0])} … ${shortDate(keys[keys.length - 1])} (${keys.length} days)` : keys.map(shortDate).join(', ');
    const showPreview = () => {
        const t = targets();
        preview.textContent = t.length ? `Will add to: ${datesText(t)}.` : 'Choose a day other than this one.';
        copyBtn.disabled = t.length === 0;
    };
    date.addEventListener('input', () => { status.textContent = ''; showPreview(); });
    weeks.addEventListener('change', () => { status.textContent = ''; showPreview(); });
    showPreview();

    toggle.addEventListener('click', () => {
        const open = panel.classList.contains('hidden');
        panel.classList.toggle('hidden', !open);
        toggle.setAttribute('aria-expanded', String(open));
    });
    copyBtn.addEventListener('click', () => {
        const t = targets();
        if (!t.length) { status.textContent = 'Choose a day to copy to.'; return; }
        const r = copyOutfitToDates(outfit, t);
        status.textContent = copyResultText(r, datesText(t));
        if (r.added && typeof showUndoToast === 'function') {
            showUndoToast(`Copied to ${datesText(t)}.`, () => {
                r.made.forEach(m => updateDay(m.date, list => list.filter(o => o.id !== m.id)));
                status.textContent = 'Copies removed.';
            }, { doneText: 'Copies removed.' });
        }
    });
    panel.append(copyRow, repeatRow, preview, actions, status);
    wrap.append(toggle, panel);
    return wrap;
}

function buildOutfitCard({ outfit, isActive, multiple = false, ctx, autoLabel, catById, chips }) {
    const card = document.createElement('div');
    card.className = 'outfit-card' + (isActive ? ' active' : '');
    card.dataset.outfitId = outfit.id;
    card.addEventListener('click', (e) => {
        if (!e.target.closest('input, button')) setActiveOutfit(outfit.id);
    });

    // --- header: activity label + remove ---
    const head = document.createElement('div');
    head.className = 'outfit-card-head';

    // The Activity field is an editable dropdown of the person's own saved activities (js/activity-combo.js).
    const combo = createActivityCombo({
        value: outfit.label || '',
        getActivities: savedActivities,
        onFocus: () => setActiveOutfit(outfit.id),
        onCommit: (label) => setOutfitActivity(outfit.id, label),
        onForget: forgetRecentActivity
    });
    combo.element.classList.add('hidden', 'activity-other');       // the full list and typing live behind "Other…" (below)

    // With more than one outfit on the day, say which one the pieces below will go into.
    if (multiple && isActive) {
        const target = document.createElement('span');
        target.className = 'outfit-target';
        target.textContent = 'Adding pieces here';
        head.appendChild(target);
    }

    if (!outfit.label && autoLabel) {
        const pill = document.createElement('span');
        pill.className = 'outfit-auto-label';
        pill.textContent = `${autoLabel} (automatic)`;
        head.appendChild(pill);
    }

    // "Mark as worn": wearing is something you confirm, not something planning implies.
    // Only today and past days can be marked (you can't have worn tomorrow's outfit yet).
    if (selectedDateKey <= isoDateKey(new Date()) && outfit.itemIds.length > 0) {
        const worn = document.createElement('button');
        worn.type = 'button';
        worn.className = 'worn-toggle' + (outfit.worn ? ' is-worn' : '');
        worn.setAttribute('aria-pressed', String(!!outfit.worn));
        worn.textContent = outfit.worn ? 'Worn' : 'Mark worn';
        // What it does, where the button is: only worn outfits count in Wear stats (planning alone doesn't).
        worn.title = outfit.worn ? 'Marked as worn: counted in your Wear stats. Press to undo.' : 'Adds this outfit to your Wear stats. Planning alone doesn’t count.';
        worn.setAttribute('aria-describedby', 'worn-explainer');
        worn.addEventListener('click', () => {
            updateDay(selectedDateKey, outfits => {
                const o = outfits.find(x => x.id === outfit.id);
                if (o) o.worn = !o.worn;
                return outfits;
            });
        });
        head.appendChild(worn);
    }

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'outfit-delete';
    remove.setAttribute('aria-label', 'Remove this outfit');
    remove.title = 'Remove this outfit from this day';
    remove.textContent = 'Remove';
    remove.addEventListener('click', async () => {
        // An empty outfit with no activity has nothing in it to lose: remove it straight away.
        const hasContent = outfit.itemIds.length > 0 || !!outfit.label;
        if (hasContent) {
            const day = new Date(selectedDateKey + 'T00:00:00');
            const what = [outfit.label ? `“${outfit.label}”` : 'This outfit',
                outfit.itemIds.length ? `with ${pluralize(outfit.itemIds.length, 'piece')}` : ''].filter(Boolean).join(' ');
            const sure = await confirmDialog({
                title: 'Remove this outfit?',
                message: `${what} will be removed from ${WEEKDAY_NAMES[day.getDay()]}, ${MONTH_NAMES[day.getMonth()]} ${day.getDate()}.`,
                details: outfit.worn ? ['It is marked as worn, so it will also leave your wear stats.'] : [],
                note: 'Your clothing pieces stay in your closet.',
                confirmLabel: 'Remove outfit'
            });
            if (!sure) return;
        }
        if (activeOutfitId === outfit.id) activeOutfitId = null;
        const dayKey = selectedDateKey;
        const before = (plannerOutfits[dayKey] || []).map(o => ({ ...o, itemIds: [...o.itemIds] }));
        updateDay(dayKey, outfits => outfits.filter(x => x.id !== outfit.id));
        if (hasContent) showUndoToast('Outfit removed.', () => updateDay(dayKey, () => before));
    });
    head.appendChild(remove);
    card.appendChild(head);
    if (outfit.itemIds.length > 0) card.appendChild(buildCopyPanel(outfit));

    // --- activity: quick-pick chips, with "Other…" opening the full list / typing (one control, no second dropdown) ---
    {
        const row = document.createElement('div');
        row.className = 'label-chips';
        row.setAttribute('role', 'group');
        row.setAttribute('aria-label', 'Activity');
        const names = [...new Set([outfit.label, ...chips].filter(Boolean))].slice(0, 6);
        names.forEach(text => {
            const on = text === outfit.label;
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'label-chip' + (on ? ' is-selected' : '');
            chip.setAttribute('aria-pressed', String(on));
            chip.textContent = text;
            chip.addEventListener('click', () => {
                activeOutfitId = outfit.id;
                setOutfitActivity(outfit.id, on ? '' : text);          // pressing the chosen one clears it
            });
            row.appendChild(chip);
        });
        const other = document.createElement('button');
        other.type = 'button';
        other.className = 'label-chip label-chip-other';
        other.textContent = 'Other…';
        other.addEventListener('click', () => {
            activeOutfitId = outfit.id;
            other.classList.add('hidden');
            combo.element.classList.remove('hidden');
            combo.input.focus();
            combo.input.click();
        });
        combo.input.addEventListener('blur', () => setTimeout(() => {
            if (document.activeElement === combo.input) return;
            combo.element.classList.add('hidden');
            other.classList.remove('hidden');
        }, 250));
        row.append(other, combo.element);
        card.appendChild(row);
    }

    // --- repeat warnings ---
    const flagsOn = !!ctx && !outfit.flagsOff;
    const same = flagsOn ? sameOutfitRepeat(ctx, outfit.itemIds, id => catById[id]) : null;
    const itemFlags = {};
    if (flagsOn) {
        outfit.itemIds.forEach(id => {
            const item = plannerCloset.find(i => i.id === id);
            const rep = item ? itemRepeat(ctx, id, item.category) : null;
            if (rep) itemFlags[id] = rep;
        });
    }
    const anyFlag = !!same || Object.keys(itemFlags).length > 0;

    if (same) {
        const banner = document.createElement('div');
        banner.className = 'repeat-banner';
        banner.textContent = `⚠ Same outfit as ${ctx.label} ${describeWhen(same.daysAway)}`;
        card.appendChild(banner);
    }

    // --- items ---
    if (outfit.itemIds.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'planning-empty';
        empty.textContent = 'No pieces yet — pick some below.';
        card.appendChild(empty);
    }
    sortHeadToToe(outfit.itemIds.map(id => plannerCloset.find(i => i.id === id)).filter(Boolean)).forEach(item => {
        const id = item.id;
        const row = document.createElement('div');
        row.className = 'planning-item-row';

        row.appendChild(itemThumb(item, 'planning-item-thumb', ''));

        const name = document.createElement('span');
        name.className = 'planning-item-name';
        name.textContent = item.name;
        row.appendChild(name);
        if (item.demo === true) row.appendChild(demoBadge());

        if (itemFlags[id]) {
            const tag = document.createElement('span');
            tag.className = 'repeat-tag';
            tag.textContent = repeatTagText(ctx, itemFlags[id]);
            row.appendChild(tag);
        }
        const gap = computeGapDays(id, selectedDateKey);
        if (gap !== null && Math.abs(gap) <= 3) {
            const gapTag = document.createElement('span');
            gapTag.className = 'gap-tag';
            const g = describeGap(gap);
            gapTag.textContent = g.text;                    // "Also planned tomorrow": the same piece again close to this day
            gapTag.title = g.title;
            row.appendChild(gapTag);
        }

        const x = document.createElement('button');
        x.type = 'button';
        x.className = 'remove-item-btn';
        x.setAttribute('aria-label', 'Remove');
        x.title = 'Remove from this outfit';
        x.textContent = '×';
        x.addEventListener('click', () => {
            updateDay(selectedDateKey, outfits => {
                const o = outfits.find(y => y.id === outfit.id);
                if (!o) return outfits;
                o.itemIds = o.itemIds.filter(y => y !== id);
                // an outfit emptied of everything (and with no activity) just goes away
                return (!o.itemIds.length && !o.label) ? outfits.filter(y => y !== o) : outfits;
            });
        });
        row.appendChild(x);
        card.appendChild(row);
    });

    // --- dismissing / restoring the warnings ---
    if (anyFlag || (outfit.flagsOff && ctx)) {
        const link = document.createElement('button');
        link.type = 'button';
        link.className = 'link-btn flag-toggle';
        link.textContent = outfit.flagsOff ? 'Repeat warnings are off for this outfit — turn them back on' : 'Don’t warn about repeats for this outfit.';
        link.addEventListener('click', () => {
            updateDay(selectedDateKey, outfits => {
                const o = outfits.find(y => y.id === outfit.id);
                if (o) o.flagsOff = !o.flagsOff;
                return outfits;
            });
        });
        card.appendChild(link);
    }
    return card;
}

function renderOutfitCards(prefs, location, labelOf) {
    const box = document.getElementById('planning-items');
    const addBtn = document.getElementById('add-outfit-btn');
    const outfits = plannerOutfits[selectedDateKey] || [];
    if (!outfits.some(o => o.id === activeOutfitId)) activeOutfitId = outfits.length ? outfits[0].id : null;

    const catById = Object.fromEntries(plannerCloset.map(i => [i.id, i.category]));
    // The quick-pick chips under an outfit with no activity are the person's own most recent ones.
    // No activity is ever suggested that they haven't saved themselves.
    const suggestions = savedActivities().map(a => a.label);

    box.innerHTML = '';
    if (outfits.length === 0) {
        const empty = document.createElement('p');
        empty.className = 'planning-empty';
        if (plannerCloset.length === 0) {
            // Nothing to plan with yet: say so, and offer the way forward right here instead of pointing at an empty list below.
            empty.textContent = 'Your closet is empty, so there’s nothing to plan with yet. Add some clothes first:';
            box.append(empty, emptyClosetActions(closePlanningPopup));
        } else {
            empty.textContent = isPastDay(selectedDateKey) ? 'Nothing logged yet.' : 'Nothing planned yet.';
            box.appendChild(empty);
        }
    }
    const explainer = document.getElementById('worn-explainer');
    if (explainer) explainer.classList.toggle('hidden', !(selectedDateKey <= isoDateKey(new Date()) && outfits.some(o => o.itemIds.length > 0)));
    outfits.forEach(outfit => {
        box.appendChild(buildOutfitCard({
            outfit,
            isActive: outfit.id === activeOutfitId,
            multiple: outfits.length > 1,
            ctx: repeatContextFor(selectedDateKey, outfit, prefs, labelOf),
            autoLabel: autoActivityLabel(selectedDateKey, prefs, location, {}),
            catById,
            chips: suggestions.slice(0, 5)
        }));
    });
    addBtn.textContent = isPastDay(selectedDateKey) ? (outfits.length ? 'Log another outfit' : 'Log an outfit') : (outfits.length ? 'Add another outfit' : 'Add an outfit');
    const heading = document.getElementById('piece-picker-heading');
    if (heading) heading.textContent = outfits.length > 1 ? 'Pick pieces for the marked outfit' : 'Pick pieces';
}

// --- Applying a saved outfit to the selected day (rules: js/apply-outfit.js) ---
let applyStatus = null;      // { dateKey, text, kind: 'info' | 'already', undo }: what the last apply did

function renderApplyStatus() {
    const box = document.getElementById('apply-status');
    if (!box) return;
    // The notice describes the day as it was right after the apply. If the day has changed since (an
    // outfit added or removed, a piece changed, anything), it is out of date: drop it, and its Undo
    // with it, so Undo can never work from an old snapshot and wipe out later edits.
    if (applyStatus && !applyNoticeIsCurrent(applyStatus, plannerOutfits[applyStatus.dateKey])) applyStatus = null;
    const show = !!applyStatus && applyStatus.dateKey === selectedDateKey;
    box.classList.toggle('hidden', !show);
    box.classList.toggle('is-already', show && applyStatus.kind === 'already');
    document.getElementById('apply-status-text').textContent = show ? applyStatus.text : '';
    document.getElementById('apply-undo-btn').classList.toggle('hidden', !(show && applyStatus.undo));
}

// Adds or replaces pieces as the rules say, never silently, and tells the person what happened.
// mode: 'auto' (the rules in js/apply-outfit.js), or one the person chose when the day already has pieces planned:
//   'add'      always add it as another outfit
//   'replace'  swap the pieces of the outfit with id targetId (never one marked as worn)
// Every path ends with the same notice and Undo.
function applySavedOutfit(saved, { mode = 'auto', targetId = null } = {}) {
    const dateKey = selectedDateKey;
    const dayOutfits = plannerOutfits[dateKey] || [];
    const plan = resolveApplyPlan({ dayOutfits, activeId: activeOutfitId, savedItemIds: saved.itemIds, mode, targetId });
    const target = dayOutfits.find(o => o.id === plan.outfitId);
    let undo = null;

    if (plan.action === 'already') {
        if (plan.outfitId !== activeOutfitId) setActiveOutfit(plan.outfitId);   // point at the outfit that has it
    } else if (plan.action === 'create' || plan.action === 'add' || plan.action === 'another') {
        const id = newOutfitId();
        activeOutfitId = id;
        updateDay(dateKey, outfits => [...outfits, { id, label: '', itemIds: [...saved.itemIds], flagsOff: false, ...newOutfitExtras() }]);
        undo = () => {
            if (activeOutfitId === id) activeOutfitId = null;
            return updateDay(dateKey, outfits => outfits.filter(o => o.id !== id));
        };
    } else if (plan.action === 'fill' || plan.action === 'replace') {
        const before = plan.action === 'replace' ? plan.previousItemIds : [];
        updateDay(dateKey, outfits => {
            const o = outfits.find(x => x.id === plan.outfitId);
            if (o) o.itemIds = [...saved.itemIds];            // only the pieces: its activity (and everything else) stays
            return outfits;
        });
        undo = () => updateDay(dateKey, outfits => {
            const o = outfits.find(x => x.id === plan.outfitId);
            if (o) o.itemIds = [...before];
            return outfits;
        });
    }

    // The day has already been updated locally by now, so this is how the day looks right after the apply.
    applyStatus = {
        dateKey, text: describeApply(plan, saved.name, target), kind: plan.action === 'already' ? 'already' : 'info', undo,
        signature: outfitsSignature(plannerOutfits[dateKey])
    };
    renderApplyStatus();
}

function undoApply() {
    renderApplyStatus();                                   // drops a notice that has gone out of date
    if (!applyStatus || !applyStatus.undo) return;
    const { dateKey, undo } = applyStatus;
    undo();                                                // (changes the day, which clears the old notice)
    applyStatus = { dateKey, text: 'Undone.', kind: 'info', undo: null, signature: outfitsSignature(plannerOutfits[dateKey]) };
    renderApplyStatus();
}

// The day window's piece picker: how it is sorted and narrowed, remembered on this device.
function pickerState() {
    return { sort: 'rested', occasion: 'all', color: 'all', lastWorn: false, ...(typeof UIMemory !== 'undefined' ? (UIMemory.get('picker', {}) || {}) : {}) };
}
function savePickerState(patch) {
    if (typeof UIMemory !== 'undefined') UIMemory.set('picker', { ...pickerState(), ...patch });
    renderPicker();
}
document.addEventListener('DOMContentLoaded', () => {
    const sort = document.getElementById('picker-sort');
    if (!sort) return;
    sort.addEventListener('change', () => savePickerState({ sort: sort.value }));
    document.getElementById('picker-occasion').addEventListener('change', (e) => savePickerState({ occasion: e.target.value }));
    document.getElementById('picker-color').addEventListener('change', (e) => savePickerState({ color: e.target.value }));
    document.getElementById('picker-lastworn').addEventListener('change', (e) => savePickerState({ lastWorn: e.target.checked }));
    [['picker-filters-btn', 'picker-filter-panel', 'picker-view-panel', 'picker-view-btn'], ['picker-view-btn', 'picker-view-panel', 'picker-filter-panel', 'picker-filters-btn']].forEach(([btn, panel, otherPanel, otherBtn]) => {
        document.getElementById(btn).addEventListener('click', () => {
            const open = document.getElementById(panel).classList.toggle('hidden') === false;
            document.getElementById(btn).setAttribute('aria-expanded', String(open));
            if (open) { document.getElementById(otherPanel).classList.add('hidden'); document.getElementById(otherBtn).setAttribute('aria-expanded', 'false'); }
        });
    });
});
function syncPickerControls() {
    const s = pickerState(), sort = document.getElementById('picker-sort');
    if (!sort) return;
    sort.value = s.sort; document.getElementById('picker-occasion').value = s.occasion; document.getElementById('picker-color').value = s.color; document.getElementById('picker-lastworn').checked = !!s.lastWorn;
}

// Saved outfits, the category tabs and the piece grid (all act on the active outfit).
function renderPicker() {
    const outfitsRow = document.getElementById('planning-saved-outfits');
    const catTabs = document.getElementById('planning-category-tabs');
    const pieceGrid = document.getElementById('planning-piece-grid');
    const prefs = Store.getPrefs();
    const location = Location.get();
    const labelOf = makeLabelOf(prefs, location);
    const dayOutfits = plannerOutfits[selectedDateKey] || [];
    const active = dayOutfits.find(o => o.id === activeOutfitId) || null;
    const ctx = active && !active.flagsOff ? repeatContextFor(selectedDateKey, active, prefs, labelOf) : null;
    const closetById = Object.fromEntries(plannerCloset.map(i => [i.id, i]));

    // This panel is rebuilt after every change (a piece added or removed, a category picked), which
    // would drop keyboard focus: note what had it, and give it back once the new buttons exist.
    const focused = document.activeElement;
    const refocusPiece = pieceGrid.contains(focused) ? focused.dataset.itemId : null;
    const refocusCategory = catTabs.contains(focused) ? focused.dataset.category : null;

    // Saved outfits: replace the active outfit's pieces (or start a new outfit)
    outfitsRow.innerHTML = '';
    if (plannerSavedOutfits.length === 0) {
        // Saved outfits are reusable sets of pieces, separate from what is planned on this day, so this must not
        // read as "nothing is planned": say what they are, and (when the day has a plan) that the plan isn't one.
        const dayHasPlan = (plannerOutfits[selectedDateKey] || []).length > 0;
        const empty = document.createElement('p');
        empty.className = 'planning-empty';
        empty.textContent = (dayHasPlan ? 'Your plan for this day is saved, but it isn’t a saved outfit. ' : '') +
            'No saved outfits yet.';
        outfitsRow.appendChild(empty);
        if (plannerCloset.length > 0) {
            const make = document.createElement('button');
            make.type = 'button'; make.className = 'secondary-btn'; make.textContent = 'Make a saved outfit in the Closet';
            make.addEventListener('click', () => {
                closePlanningPopup();
                document.querySelector('.nav-btn[data-tab="closet-view"]').click();
                const trigger = [...document.querySelectorAll('.build-trigger')].find(b => b.offsetParent !== null);
                if (trigger) trigger.click();
            });
            outfitsRow.appendChild(make);
        }
    }
    plannerSavedOutfits.forEach(saved => {
        const pill = document.createElement('button');
        pill.className = 'outfit-pill';
        // a peek at the pieces, so you can tell outfits apart by sight
        const savedPieces = sortHeadToToe(saved.itemIds.map(id => closetById[id]).filter(Boolean));
        savedPieces.slice(0, 3).forEach(item => pill.appendChild(itemThumb(item, 'outfit-pill-thumb', '')));
        const pillName = document.createElement('span');
        pillName.textContent = saved.name;
        pill.appendChild(pillName);
        // Spoken: the outfit's name is the button's name; its pieces (what the thumbnails show) are
        // the description. The thumbnails themselves stay silent (empty alt text).
        pill.setAttribute('aria-label', saved.name);
        const piecesText = outfitPiecesSummary(savedPieces.map(i => i.name));
        if (piecesText) {
            const desc = document.createElement('span');
            desc.className = 'sr-only';
            desc.id = `saved-pieces-${saved.id}`;
            desc.textContent = piecesText;
            pill.appendChild(desc);
            pill.setAttribute('aria-describedby', desc.id);
        }
        // Already on this day? Say so before it's even clicked.
        if (dayOutfits.some(o => o.itemIds.length > 0 && sameItemSet(o.itemIds, saved.itemIds))) {
            pill.classList.add('is-planned');
            const tag = document.createElement('span');
            tag.className = 'pill-planned';
            tag.textContent = 'Planned';
            pill.appendChild(tag);
            pill.setAttribute('aria-label', `${saved.name} (already planned on this day)`);
        }
        pill.addEventListener('click', () => applySavedOutfit(saved));
        outfitsRow.appendChild(pill);
    });
    renderApplyStatus();

    // Add-a-single-piece category tabs
    catTabs.innerHTML = '';
    CATEGORIES.forEach(cat => {
        const btn = document.createElement('button');
        btn.className = `tab-btn ${cat === planningActiveCategory ? 'active' : ''}`;
        btn.dataset.category = cat;
        btn.textContent = cat.charAt(0).toUpperCase() + cat.slice(1);
        btn.addEventListener('click', () => {
            planningActiveCategory = cat;
            renderPicker();
        });
        catTabs.appendChild(btn);
    });

    // Piece grid
    pieceGrid.innerHTML = '';
    const anyPlannedIds = new Set(Object.values(plannerSchedule).flat());
    const pf = pickerState();
    if (typeof syncPickerControls === 'function') syncPickerControls();
    let pieces = plannerCloset.filter(i => i.category === planningActiveCategory && i.status !== 'archived');
    const unique = uniqueById(pieces);                       // one record is listed once, whatever delivered it twice
    if (unique.repeated.length) console.warn('Picker: closet record(s) delivered twice', unique.repeated);
    pieces = unique.list;
    const wears = wearSummary(plannerOutfits);
    if (pf.occasion !== 'all' || pf.color !== 'all') pieces = pieces.filter(i => matchesClosetFilters(i, { occasion: pf.occasion, color: pf.color }, new Set()));
    if (pf.sort === 'rested') pieces = sortByWear(pieces, 'rested', wears);              // never worn first, then strictly oldest last-worn date first
    else if (pf.sort === 'name') pieces = [...pieces].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' }));
    document.getElementById('picker-filters-btn').textContent = pf.occasion !== 'all' || pf.color !== 'all' ? 'Filters (' + [pf.occasion, pf.color].filter(v => v !== 'all').length + ')' : 'Filters';
    if (pieces.length === 0) {
        pieceGrid.innerHTML = '';
        const none = document.createElement('p');
        none.className = 'planning-empty';
        none.textContent = plannerCloset.length === 0 ? 'Your closet is empty. Add some clothes to pick from here.' : 'No pieces in this category yet.';
        pieceGrid.appendChild(none);
        if (plannerCloset.length === 0) pieceGrid.appendChild(emptyClosetActions(closePlanningPopup));
    }
    pieces.forEach((item, index) => {
        const inActive = !!active && active.itemIds.includes(item.id);
        const rep = ctx ? itemRepeat(ctx, item.id, item.category) : null;
        const status = rep ? repeatTagText(ctx, rep) : (anyPlannedIds.has(item.id) ? 'planned' : 'rested');

        // Each piece is a real toggle button: reachable with Tab, switched with Space or Enter, and
        // "pressed" says it is in the outfit being edited. Its name is the piece's name; its
        // status ("planned", "Worn to Class · 6 days ago") is the description. The photo and the
        // tick are decoration (the photo has empty alt text because the name already says it).
        // Parts are spans because a button may only hold inline content.
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `piece-card ${inActive ? 'selected' : ''} ${rep ? 'is-repeat' : ''}`;
        card.dataset.itemId = item.id;
        card.setAttribute('aria-pressed', String(inActive));

        // Photo first: sometimes you just want to see it. The name is underneath.
        const photoBox = document.createElement('span');
        photoBox.className = 'piece-card-photo';
        photoBox.appendChild(itemThumb(item, 'piece-card-img', ''));
        if (inActive) {
            const check = document.createElement('span');
            check.className = 'piece-check';
            check.setAttribute('aria-hidden', 'true');
            check.textContent = '✓';
            photoBox.appendChild(check);
        }
        const name = document.createElement('span');
        name.className = 'piece-card-name';
        name.id = `piece-name-${index}`;
        name.textContent = item.name;
        const st = document.createElement('span');
        st.className = 'piece-card-status';
        st.id = `piece-status-${index}`;
        st.textContent = (item.demo === true ? 'Demo · ' : '') + status + (pf.lastWorn && wears[item.id] ? ' · last worn ' + shortDate(wears[item.id].last) : '');
        card.title = item.name;                      // the full name on hover, when a long one is shortened
        card.setAttribute('aria-labelledby', name.id);
        card.setAttribute('aria-describedby', st.id);
        card.append(photoBox, name, st);

        card.addEventListener('click', () => {
            if (!active) {
                const id = newOutfitId();
                activeOutfitId = id;
                updateDay(selectedDateKey, outfits => [...outfits, { id, label: weekdayActivityFor(selectedDateKey, Store.getPrefs().weekdayActivities), itemIds: [item.id], flagsOff: false, ...newOutfitExtras() }]);
                return;
            }
            updateDay(selectedDateKey, outfits => {
                const o = outfits.find(x => x.id === active.id);
                if (!o) return outfits;
                o.itemIds = o.itemIds.includes(item.id) ? o.itemIds.filter(x => x !== item.id) : [...o.itemIds, item.id];
                return (!o.itemIds.length && !o.label) ? outfits.filter(x => x !== o) : outfits;
            });
        });
        pieceGrid.appendChild(card);
    });

    // Keyboard focus goes back to the same piece (or category tab) it was on.
    if (refocusPiece) {
        const again = [...pieceGrid.children].find(c => c.dataset && c.dataset.itemId === refocusPiece);
        if (again) again.focus({ preventScroll: true });
    } else if (refocusCategory) {
        const again = [...catTabs.children].find(c => c.dataset.category === refocusCategory);
        if (again) again.focus({ preventScroll: true });
    }
}

function renderPlanningPanel() {
    const dateHeading = document.getElementById('planning-date');
    const weatherLine = document.getElementById('planning-weather');
    if (!dateHeading) return;

    const location = Location.get();
    const prefs = Store.getPrefs();
    const weatherMap = prefs.weatherEnabled ? Weather.getForecastMap(location) : {};
    const selectedDate = new Date(selectedDateKey + 'T00:00:00');

    // The year is added when the day isn't in the current one. The line above it says what the window is for on THIS day:
    // planning ahead, logging what was worn (a day that has passed), or "Worn on" once what was worn is recorded.
    const sameYear = selectedDate.getFullYear() === new Date().getFullYear();
    dateHeading.textContent = `${WEEKDAY_NAMES[selectedDate.getDay()]}, ${MONTH_NAMES[selectedDate.getMonth()]} ${selectedDate.getDate()}${sameYear ? '' : ', ' + selectedDate.getFullYear()}`;
    const dayOutfits = plannerOutfits[selectedDateKey] || [];
    const pieced = dayOutfits.filter(o => o.itemIds.length > 0);
    const past = isPastDay(selectedDateKey);
    const eyebrow = document.getElementById('planning-eyebrow');
    eyebrow.textContent = pieced.length > 0 && pieced.every(o => o.worn === true) ? 'Worn on' : past ? 'Log what you wore' : 'Planning';
    document.querySelector('.planning-panel').setAttribute('aria-labelledby', 'planning-eyebrow planning-date');

    // The forecast for this day, or (when weather is on) a short note saying why there isn't one:
    // a past date, too far ahead ("not available yet", which isn't an error), still loading,
    // or the request failed (with Try again). If the last refresh failed but an earlier
    // forecast is on hand, it's shown with a note saying how old it is.
    // A day of a trip: the destination's weather (or "Forecast not available yet."), said to be the destination's, never home's.
    const tripDay = typeof tripWeatherFor === 'function' ? tripWeatherFor(selectedDateKey) : null;
    const tripLine = document.getElementById('planning-trip');
    if (tripLine) {
        tripLine.classList.toggle('hidden', !tripDay);
        tripLine.textContent = tripDay ? `On your trip to ${tripDay.trip.destination.label} (${tripRangeLabel(tripDay.trip.start, tripDay.trip.end, isoDateKey(new Date()))}). The weather here is for ${tripDay.trip.destination.name}, not home.` : '';
    }
    const { avail, forecast: weather } = tripDay ? tripDay : weatherFor(selectedDateKey, weatherMap, isoDateKey(new Date()));
    // (the place is named: "53°F" alone doesn't say where)
    const weatherPlace = tripDay ? tripDay.trip.destination.name : (location && location.city) || '';
    weatherLine.textContent = weather ? `${weatherInfo(weather.code, weather.high).icon} ${formatTemp(weather.high, true)}${weatherPlace ? ' · ' + weatherPlace : ''}` : '';
    weatherLine.title = weather ? weatherInfo(weather.code, weather.high).label : '';
    weatherLine.classList.toggle('hidden', !weather);

    let noteText = '';
    if (tripDay) {
        // (the trip's own switch-off, failure and range messages; the home ones don't apply to it)
        if (avail.kind !== 'available') noteText = [avail.text, avail.detail].filter(Boolean).join(' ');
        else if (avail.stale) noteText = `Couldn’t refresh the forecast for ${tripDay.trip.destination.name}. This one was loaded earlier.`;
    } else if (prefs.weatherEnabled) {
        if (avail.kind !== 'available') noteText = avail.text;
        else if (avail.stale) {
            const fetchedAt = Weather.getFetchedAt(location);
            noteText = `Couldn’t refresh the forecast. This one was loaded ${describeAge(fetchedAt ? Date.now() - fetchedAt : NaN)}.`;
        }
    }
    const note = document.getElementById('planning-weather-note');
    note.classList.toggle('hidden', !noteText);
    note.classList.toggle('is-error', avail.kind === 'failed' || !!avail.stale);
    document.getElementById('planning-weather-note-text').textContent = noteText;
    document.getElementById('planning-weather-retry').classList.toggle('hidden', !(noteText && (avail.kind === 'failed' || avail.stale)));

    // Holiday + candle-lighting for the selected day (the calendar cells
    // are too small on phones to show them).
    const holidayLine = document.getElementById('planning-holiday');
    const holidayInfo = prefs.hebrewCalendarEnabled ? getHolidayInfo(selectedDate, holidayLocationFor(selectedDateKey, location)) : undefined;
    const extra = extraCalendarNotes(selectedDate, prefs, location);
    const holidayText = [
        !prefs.hebrewCalendarEnabled ? '' : [
            holidayTitlesFor(selectedDate, holidayInfo).join(' / '),
            holidayInfo && holidayInfo.candleLighting ? `🕯 Candle lighting ${holidayInfo.candleLighting}` : ''
        ].filter(Boolean).join(' · '),
        extra.notes.map(n => n.text).join(' · '),
        formatHijri(extra.hijri, 'full')
    ].filter(Boolean).join('\n');          // one line per calendar
    const hebrewLine = prefs.hebrewCalendarEnabled && prefs.showHebrewDate && typeof hebrewDateText === 'function' ? hebrewDateText(selectedDate, { withYear: true }) : '';
    const parshaLine = holidayInfo && holidayInfo.parsha ? `Parsha: ${holidayInfo.parsha}` : '';
    holidayLine.textContent = [hebrewLine ? `Hebrew date: ${hebrewLine}` : '', parshaLine, holidayText].filter(Boolean).join('\n');
    holidayLine.classList.toggle('hidden', !holidayLine.textContent);
    // Tap a holiday for a short explanation (built in: nothing is fetched).
    const about = document.getElementById('planning-holiday-about');
    about.innerHTML = '';
    const names = [...(prefs.hebrewCalendarEnabled ? holidayTitlesFor(selectedDate, holidayInfo) : []), ...extra.notes.map(n => n.text)];
    const seen = new Set();
    names.forEach(n => {
        const text = typeof explainHoliday === 'function' ? explainHoliday(n) : '';
        if (!text || seen.has(text)) return;
        seen.add(text);
        const d = document.createElement('details');
        d.className = 'holiday-about-item';
        const s = document.createElement('summary'); s.textContent = `What is ${n.replace(/:.*$/, '')}?`;
        const p = document.createElement('p'); p.textContent = text;
        d.append(s, p);
        about.appendChild(d);
    });

    renderOutfitCards(prefs, location, makeLabelOf(prefs, location));
    renderPicker();
}
