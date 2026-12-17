// Applies the user's Settings (js/settings.js draws the page itself).
//
// Weather, the Hebrew calendar and public holidays are each optional. Anything
// switched off is never requested, so the user's location is never sent to
// that service, and the browser's location prompt only appears if at least one
// of them is on. (Christian and Hijri dates are worked out on the device.)
// Nothing is fetched until the user is signed in and their saved settings
// have arrived (they sync with the account).
let appliedPrefs = null;

document.addEventListener('DOMContentLoaded', async () => {
    renderCredits(Store.getPrefs());
    await window.waitForAuth();
    // Now that we know whose account this is, paint from THIS account's remembered settings (or the defaults, for
    // a new account or device) until its saved settings arrive. Nothing from another account can be shown.
    renderCredits(Store.getPrefs());
    syncSettingsUI(Store.getPrefs());
    if (typeof restoreClosetView === 'function') restoreClosetView();       // this account's Closet filters, sort and size, as left on this device
    applyDefaultView(Store.getPrefs(), { fromCache: true });      // this account's saved default view, for the first paint
    renderCalendar();
    Store.onPrefsChange(applyPrefs);
});

async function applyPrefs(prefs, meta) {
    const was = appliedPrefs;
    appliedPrefs = prefs;

    // The first-run setup (js/first-run.js) decides who is offered it only once the account's settings AND closet
    // have really arrived from the server. If it isn't shown, the older welcome card keeps its own rules (js/welcome.js).
    FirstRun.notePrefs(prefs, meta);

    // The saved default calendar view, from the server's answer (a no-op once applied, or if the person already chose a view).
    applyDefaultView(prefs, meta);

    syncSettingsUI(prefs);
    renderCalendar();
    if (typeof Trips !== 'undefined') Trips.list().forEach(t => Trips.refreshWeather(t));     // trips follow the weather switch; a forecast that is still fresh is not asked for again

    // Only fetch what was just switched on, or everything on the first pass
    // after page load. (Saving a setting echoes back here; that must not refetch.)
    const needWeather = prefs.weatherEnabled && !(was && was.weatherEnabled);
    const needHebrew = prefs.hebrewCalendarEnabled && !(was && was.hebrewCalendarEnabled);
    const needPublic = prefs.publicHolidays && !(was && was.publicHolidays);
    if (!needWeather && !needHebrew && !needPublic) return;

    const location = Store.getLocation() || await Location.init();   // may ask the device for location
    setLocationField(location);
    if (needWeather) await Weather.refresh(location);
    if (needHebrew || needPublic) await refreshHolidaysForView(Store.getLocation() || location);
    renderCalendar();
}
