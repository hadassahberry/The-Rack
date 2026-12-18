// The reworked Settings page: everything open, chips instead of dropdowns, two fixed columns, plain words, searchable synonyms,
// five separate Jewish-calendar switches (and what an account that still has the old master switch sees).
const { check, done, assert, read } = require('./_harness');
const H = require('../js/calendar-help.js');
const { settingMatches } = require('../js/settings-more.js');
const html = read('index.html'), css = read('css/components.css'), more = read('js/settings-more.js'), settings = read('js/settings.js');
const page = html.slice(html.indexOf('<section id="settings-view"'), html.indexOf('</section>', html.indexOf('<section id="settings-view"')));

check('every section is an open card: no accordions, no nested disclosures, no folded state', () => {
    assert(!/<details|<summary|class="[^"]*\bcollapsed\b/.test(page));
    assert(!/card-toggle|\.collapsed|setting-sub/.test(more + css), 'the folding code and styles are gone');
    assert(!/<select/.test(page), 'no dropdown anywhere in Settings');
});
check('every setting with a few choices is a row of chips', () => {
    for (const id of ['pref-theme', 'pref-accent', 'pref-textsize', 'pref-temp', 'pref-timeformat', 'pref-weekstart', 'pref-planner-open',
        'pref-suggest-warmth', 'pref-suggest-style', 'pref-suggest-novelty', 'pref-suggest-repeat', 'pref-repeat-days', 'pref-christian-style'])
        assert(new RegExp('<div class="chip-group" id="' + id + '" role="radiogroup"').test(page), id);
    assert(/function setUpChipGroup/.test(settings) && /ArrowRight/.test(settings) && /aria-checked/.test(settings));
    assert(/\.chip\[aria-checked="true"\]::before \{ content: '✓/.test(css), 'the chosen chip carries a check mark, not only a color');
    // every option the old dropdowns had is still there, so every saved value still shows as chosen
    assert.deepStrictEqual([...page.slice(page.indexOf('id="pref-repeat-days"')).split('</div>')[0].matchAll(/data-value="(\d+)"/g)].map(m => m[1]), ['3', '7', '14', '30', '60'], 'Look back is in days, like Rest');
    assert.deepStrictEqual([...page.slice(page.indexOf('id="pref-suggest-repeat"')).split('</div>')[0].matchAll(/data-value="(\d+)"/g)].map(m => m[1]), ['0', '3', '7', '14', '30']);
    assert.deepStrictEqual([...page.slice(page.indexOf('id="pref-planner-open"')).split('</div>')[0].matchAll(/data-value="([^"]+)"/g)].map(m => m[1]), ['month', '2weeks', 'week', 'last']);
});
check('on and off are written in words on every switch, not only shown by color', () => {
    assert(/input\.switch::before \{[^}]*content: 'Off'/.test(css) && /input\.switch:checked::before \{[^}]*content: 'On'/.test(css));
});
check('two fixed columns on a wide screen, one stacked column on a phone, in the order Appearance, Suggestions ... Your data, Account, About', () => {
    assert(/id="settings-col-a"/.test(page) && /id="settings-col-b"/.test(page));
    const colA = page.slice(page.indexOf('id="settings-col-a"'), page.indexOf('id="settings-col-b"'));
    const colB = page.slice(page.indexOf('id="settings-col-b"'));
    for (const id of ['appearance-card', 'planner-card', 'data-card']) assert(colA.includes('id="' + id + '"'), id + ' is in the left column');
    for (const id of ['suggest-card', 'location-card', 'calendars-card', 'account-card', 'about-card']) assert(colB.includes('id="' + id + '"'), id + ' is in the right column');
    assert(/\.settings-col \{ display: contents; \}/.test(css), 'phone: the column wrappers disappear');
    const order = [...css.matchAll(/#([a-z]+)-card \{ order: (\d); \}/g)].sort((a, b) => a[2] - b[2]).map(m => m[1]);
    assert.deepStrictEqual(order, ['appearance', 'suggest', 'planner', 'location', 'calendars', 'data', 'account', 'about']);
    assert(/@media \(min-width: 1000px\) \{\s*\.settings-page \{ max-width: none; \}\s*\.settings-cols \{ flex-direction: row;/.test(css), 'wide screens: two flex columns, not text columns that move cards around');
    assert(!/column-count/.test(css.slice(css.indexOf('Settings: open cards'))));
});
check('one Help entry (the top-right button): no How to use card in Settings; Tips stays in Appearance', () => {
    assert(!/id="help-card"|id="settings-help-btn"|How to use The Rack<\/h3>/.test(page));
    assert(/id="help-btn"/.test(html));
    const appearance = page.slice(page.indexOf('id="appearance-card"'), page.indexOf('id="planner-card"'));
    assert(/id="pref-tips"/.test(appearance));
});
check('Repeats are one group: rest each piece, warn, look back and the kinds to warn about together; the old Repeat warnings card is gone', () => {
    const suggest = page.slice(page.indexOf('id="suggest-card"'), page.indexOf('id="location-card"'));
    for (const id of ['pref-suggest-repeat', 'pref-repeat', 'pref-repeat-days', 'repeat-categories']) assert(suggest.includes('id="' + id + '"'), id);
    assert(/>Repeats<\/h4>/.test(suggest) && !/id="repeat-card"|Repeat warnings<\/h3>/.test(page));
});
check('the Hebrew calendar master switch is gone; the Jewish calendar parts stand alone; Easter dates stay hidden until Christian holidays are on', () => {
    assert(!/id="pref-hebrew"/.test(html));
    for (const id of ['pref-hebrew-holidays', 'pref-hebrew-candle', 'pref-hebrew-minor', 'pref-hebrew-parsha', 'pref-hebrew-date']) assert(new RegExp('id="' + id + '" class="switch"').test(page), id);
    const dep = settings.slice(settings.indexOf('function refreshDependentSettings'), settings.indexOf('// ---- Saving feedback'));
    assert(/show\('row-christian-style', on\('pref-christian'\)\)/.test(dep));
    assert(!/\.disabled\s*=|\.title\s*=/.test(dep), 'nothing is greyed out with an explanation');
    assert(!/Turn on the (Hebrew calendar|weather forecast|Christian holidays)/.test(settings), 'no instruction sentences for disabled controls');
});
check('plain words: Back up my data, Restore from backup, and a hint in My week', () => {
    assert(/>Back up my data</.test(page) && /Restore from backup/.test(page));
    assert(!/Export everything|Import from a file/.test(html + read('js/account.js') + read('js/data-import.js')));
    const week = page.slice(page.indexOf('id="week-more"'), page.indexOf('id="data-card"'));
    assert(/<p class="setting-hint">Type what you usually do each day/.test(week), 'a permanent hint (not a tip that retires)');
});
check('search knows other words for a setting', () => {
    const rowWords = (marker) => { const i = html.indexOf(marker); const open = html.lastIndexOf('<', i); const tag = html.slice(open, html.indexOf('>', i)); return tag + ' ' + html.slice(i, i + 400).replace(/<[^>]+>/g, ' '); };
    const dataRow = rowWords('id="export-data-btn"'), clearRow = rowWords('id="clear-data-btn"'), signOutRow = rowWords('id="sign-out-btn"');
    const cardKw = (id) => (new RegExp('id="' + id + '"[^>]*data-keywords="([^"]*)"').exec(html) || [])[1] || '';
    const kw = (re) => (re.exec(html) || [])[1] || '';
    assert(settingMatches(kw(/data-keywords="([^"]*backup[^"]*)"/), 'backup') && settingMatches(kw(/data-keywords="([^"]*backup[^"]*)"/), 'export') && settingMatches(kw(/data-keywords="([^"]*backup[^"]*)"/), 'import'));
    assert(settingMatches(kw(/data-keywords="([^"]*degrees[^"]*)"/g), 'degrees'));
    assert(settingMatches(kw(/data-keywords="([^"]*dark mode[^"]*)"/), 'dark mode'));
    assert(settingMatches(kw(/data-keywords="([^"]*delete[^"]*clear[^"]*)"/), 'delete data'));
    assert(settingMatches(cardKw('account-card'), 'sign out') && settingMatches(cardKw('account-card'), 'account'));
    assert(settingMatches('Color', 'colour'), 'one spelling: colour finds Color');
    assert(dataRow && clearRow && signOutRow);
    assert(/\.s-item/.test(more) && /dataset\.keywords/.test(more), 'the search reads each row\'s keywords');
});
check('defaults: Planner opens where I left off; Theme, Temperature, Time and Week start follow the device; a saved choice is untouched', () => {
    const st = read('js/state.js');
    assert(/plannerOpenIn: 'last'/.test(st) && /theme: 'auto'/.test(st) && /tempUnit: 'auto'/.test(st) && /timeFormat: 'auto'/.test(st) && /weekStart: 'auto'/.test(st));
    // defaults only fill what is NOT saved: a prefs document holds just the values a person changed
    assert(/\{ \.\.\.this\.PREF_DEFAULTS, \.\.\.this\._readLocalPrefs\(\) \}/.test(st) && /await this\._doc\('settings', 'prefs'\), patch, \{ merge: true \}/.test(st));
});

// ---- the Jewish calendar switches ----
check('an account that still has the old master switch sees exactly what it had', () => {
    const P = (o) => H.hebrewParts(o);
    assert.deepStrictEqual(P({}), { holidays: true, candle: true, minor: true, parsha: false, date: false, dataOn: true }, 'defaults');
    const off = P({ hebrewCalendarEnabled: false, hebrewCandle: true, hebrewMinor: true, hebrewParsha: true, showHebrewDate: true });
    assert.deepStrictEqual([off.holidays, off.candle, off.minor, off.parsha, off.date, off.dataOn], [false, false, false, false, false, false], 'master off: all off, even a Hebrew date that was left on');
    const majorOnly = P({ hebrewCalendarEnabled: true, hebrewCandle: false, hebrewMinor: false, hebrewParsha: false });
    assert.deepStrictEqual([majorOnly.holidays, majorOnly.candle, majorOnly.minor, majorOnly.parsha, majorOnly.dataOn], [true, false, false, false, true], 'only the major holidays stays only the major holidays');
    assert.strictEqual(P({ hebrewCalendarEnabled: true, showHebrewDate: true }).date, true);
});
check('each switch stands alone once one has been touched', () => {
    const p = H.hebrewPatch({ hebrewCalendarEnabled: false, hebrewCandle: true, hebrewMinor: true, showHebrewDate: true }, { candle: true });
    assert.deepStrictEqual(p, { hebrewHolidays: false, hebrewCandle: true, hebrewMinor: false, hebrewParsha: false, showHebrewDate: false, hebrewSplit: true, hebrewCalendarEnabled: true },
        'from "master off" turning one on leaves the others off, and data is on for it');
    const s = H.hebrewParts({ ...p });
    assert.strictEqual(s.candle, true); assert.strictEqual(s.holidays, false); assert.strictEqual(s.dataOn, true);
    const dateOnly = H.hebrewPatch(p, { candle: false, date: true });
    assert.strictEqual(dateOnly.hebrewCalendarEnabled, false, 'the Hebrew date alone needs no data');
    assert.strictEqual(H.hebrewParts(dateOnly).date, true, 'and it shows, with every other part off');
    const allOff = H.hebrewParts(H.hebrewPatch(dateOnly, { date: false }));
    assert.strictEqual(allOff.dataOn, false);
});
check('the calendar reads the Hebrew date from its own switch, and holidays honour both the major and minor switches', () => {
    const cal = read('js/calendar.js');
    assert(/hebrewParts\(prefs\)\.date/.test(cal) && !/prefs\.hebrewCalendarEnabled && prefs\.showHebrewDate/.test(cal));
    const info = { holidays: [{ title: 'Chanukah', subcat: 'major' }, { title: 'Fast of Tevet', subcat: 'fast' }], candleLighting: '4:00 PM', parsha: 'Vayigash' };
    const titles = (p) => H.filterHolidayInfo(info, p).holidays.map(h => h.title).join(',');
    assert.strictEqual(titles({}), 'Chanukah,Fast of Tevet');
    assert.strictEqual(titles({ hebrewHolidays: false }), 'Fast of Tevet');
    assert.strictEqual(titles({ hebrewMinor: false }), 'Chanukah');
    assert.strictEqual(titles({ hebrewHolidays: false, hebrewMinor: false }), '');
});
done();
