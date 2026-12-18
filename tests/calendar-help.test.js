// Hebrew date, holiday explanations, the calendar key, and the Settings location suggestions (js/calendar-help.js, js/settings.js).
const { check, done, assert, read } = require('./_harness');
const H = require('../js/calendar-help.js');

check('the Hebrew date reads like 7 Tevet, with the year when asked', () => {
    assert.strictEqual(H.hebrewDateText(new Date(2026, 11, 17)), '7 Tevet');
    assert.strictEqual(H.hebrewDateText(new Date(2026, 11, 17), { withYear: true }), '7 Tevet 5787');
    assert.strictEqual(H.hebrewDateText(new Date(2026, 8, 12)), '1 Tishrei', 'spelled the way the holiday names are');
});
check('holidays have a one-line explanation; unknown ones have none', () => {
    assert(/festival of lights/.test(H.explainHoliday('Chanukah: 3 Candles')));
    assert(/Passover/.test(H.explainHoliday('Erev Pesach')));
    assert(/New Year/.test(H.explainHoliday('Rosh Hashana I')));
    assert(/rest/.test(H.explainHoliday('Shabbos')));
    assert(/Christian/.test(H.explainHoliday('Christmas Day')));
    assert.strictEqual(H.explainHoliday('Some Unknown Day'), '');
    assert.strictEqual(H.explainHoliday(''), '');
});
check('the calendar key covers colors, weather unit, candles, trips and worn ticks', () => {
    const all = H.CALENDAR_KEY_ROWS.map(r => r.text).join(' ');
    ['Today', 'holiday', 'Public', 'Weather', 'Candle', 'trip', 'worn'].forEach(w => assert(all.includes(w), w));
});
const html = read('index.html'), cal = read('js/calendar.js'), settings = read('js/settings.js');
check('the page has the key, the Hebrew date switch (off by default) and the visible city suggestions', () => {
    assert(/id="calendar-key"/.test(html) && /id="pref-hebrew-date"/.test(html) && /id="city-suggest-list"/.test(html));
    assert(/showHebrewDate: false/.test(read('js/state.js')));
    assert(/formatTemp\(weather\.high, true\)/.test(cal), 'the grid says °F or °C');
    assert(/hebrewPatch\(Store\.getPrefs\(\), \{ \[part\]: e\.target\.checked \}\)/.test(settings), 'the Hebrew date is its own switch, not a part of a master switch');
    assert(!/id="pref-hebrew"/.test(html), 'no master Hebrew calendar switch');
    assert(/10000\)/.test(settings), 'an error line clears itself');
});

done();
