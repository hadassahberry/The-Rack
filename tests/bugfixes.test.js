// Bug fixes: forgot-password confirm step, trip destination edits, settings dependents, empty outfits, snow at warm temperatures,
// saved outfit names, "most worn" ties, the desktop camera dialog.
// Plain Node, no packages: node tests/bugfixes.test.js
const { check, done, assert, read, loadScript, vm } = require('./_harness');
const html = read('index.html');
const idsInPage = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));

// Runs the named top-level functions / one-line consts of a classic script in a sandbox, for scripts that can't load whole.
function extract(file, names, globals = {}) {
    const src = read(file);
    const parts = names.map(n => {
        const m = new RegExp('^(async )?function ' + n + '\\b|^const ' + n + '\\b|^let ' + n + '\\b', 'm').exec(src);
        assert(m, n + ' is in ' + file);
        if (/^(const|let)/.test(m[0])) return src.slice(m.index, src.indexOf(';\n', m.index) + 1);
        let i = src.indexOf('{', src.indexOf(')', m.index)), depth = 0;
        for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) break; }
        return src.slice(m.index, i + 1);
    });
    const sb = vm.createContext({ console, ...globals });
    vm.runInContext(parts.join('\n') + '\n;' + names.map(n => 'this.' + n + ' = ' + n + ';').join(''), sb);
    return sb;
}

check('Forgot password asks first, shows the address, and only the confirm button sends; the password field is cleared', () => {
    const a = read('js/auth.js');
    const clickHandler = a.slice(a.indexOf("getElementById('auth-reset-btn').addEventListener('click'"), a.indexOf("resetSend.addEventListener"));
    assert(!/sendPasswordResetEmail/.test(clickHandler), 'the first click sends nothing');
    assert(/passwordInput\.value = ''/.test(clickHandler) && /showResetConfirm\(\)/.test(clickHandler));
    assert(/Send a password reset email to /.test(a) && /Reset email sent to /.test(a) && /Resend email/.test(a));
    assert(/resendDisabled|wait = 30/.test(a) || /let wait = 30/.test(a), 'resend waits a moment');
    for (const id of ['auth-reset-panel', 'auth-reset-send', 'auth-reset-resend', 'auth-reset-cancel', 'auth-reset-help']) assert(idsInPage.has(id), id);
    assert(/about an hour/.test(html) && /spam/.test(html), 'says how long the link lasts and to look in spam');
});

check('a trip destination typed over after choosing is forgotten, and saving says to pick it again', () => {
    const t = read('js/trips.js');
    assert(/function forgetChosenIfTextChanged/.test(t) && /state\.chosen = null; state\.chosenFor = ''/.test(t));
    assert(/forgetChosenIfTextChanged\(\);/.test(t.slice(t.indexOf("$('trip-dest-input').addEventListener('input'"))));
    assert(/state\.chosenFor = destText\(\)/.test(t));
    const L = loadScript('js/trip-logic.js', {});
    const v = L.validateTrip({ destination: null, start: '2030-01-01', end: '2030-01-02', todayKey: '2029-01-01' });
    assert.strictEqual(v.errors.destination, 'Pick a destination from the search results.');
    assert(!/population/.test(t), 'results no longer show population');
});

check('settings dependents are worked out from the switches on screen, every render and every change', () => {
    const s = read('js/settings.js');
    assert(/function refreshDependentSettings/.test(s));
    assert(/\$\('settings-view'\)\.addEventListener\('change', refreshDependentSettings\)/.test(s));
    const body = s.slice(s.indexOf('function refreshDependentSettings'), s.indexOf('// ---- Saving feedback'));
    // a control that depends on a switch is hidden until the switch is on; nothing is ever greyed out with a sentence
    for (const rule of ["show('row-christian-style', on('pref-christian'))", "show('row-temp', weather)", "show('row-repeat-days', repeat)", "show('row-categories', repeat)"]) assert(body.includes(rule), rule);
    assert(!/\.disabled\s*=/.test(body), 'no control is disabled');
    const sync = s.slice(s.indexOf('function syncSettingsUI'), s.indexOf('function refreshDependentSettings'));
    assert(/refreshDependentSettings\(\)/.test(sync) && !/pref-temp'\)\.disabled/.test(sync), 'syncSettingsUI uses the same function');
});

check('closing a day removes outfits with no piece and no activity (and nothing else)', () => {
    const sb = extract('js/calendar.js', ['isEmptyOutfit']);
    const e = sb.isEmptyOutfit;
    assert.strictEqual(e({ id: 'a', label: '', itemIds: [] }), true);
    assert.strictEqual(e({ id: 'a', label: '   ', itemIds: [] }), true);
    assert.strictEqual(e({ id: 'a', label: 'Work', itemIds: [] }), false, 'an activity alone is something');
    assert.strictEqual(e({ id: 'a', label: '', itemIds: ['x'] }), false);
    const c = read('js/calendar.js');
    assert(/if \(wasOpen\) dropEmptyOutfits\(selectedDateKey\)/.test(c));
});

check('a snow code on a warm day is shown as rain; cold days keep snow; every code has a label', () => {
    const W = loadScript('js/weather.js', { Store: { getPrefs: () => ({}) }, Location: { get: () => ({}) }, navigator: { language: 'en-US' } });
    for (const high of [53, 44, 54]) assert.strictEqual(W.weatherInfo(73, high).icon, '🌧️', 'snowy at ' + high + '°F');
    assert.strictEqual(W.weatherInfo(73, 30).icon, '❄️');
    assert.strictEqual(W.weatherInfo(73, 41).icon, '❄️', '41°F is still cold enough');
    assert.strictEqual(W.weatherInfo(71).icon, '❄️', 'no temperature given: unchanged');
    assert.strictEqual(W.weatherInfo(85, 60).icon, '🌦️');
    for (const code of [0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99]) assert(W.weatherInfo(code).label !== 'unknown conditions', 'code ' + code);
    assert(/effectiveWeatherCode\(weather\.code, weather\.high\)/.test(read('js/outfit-suggest.js')), 'outfit ideas use the same rule');
    assert(!/weatherInfo\([a-z.]+\.code\)/.test(read('js/calendar.js') + read('js/trips.js')), 'every icon passes the day\'s high');
});

check('saved outfits keep only piece ids, and their list is drawn again when a piece changes', () => {
    const c = read('js/closet.js');
    assert(/const outfit = \{ id: [^}]*name, itemIds \}/.test(c), 'only name and ids are saved');
    const live = c.slice(c.indexOf('function initClosetLiveData'), c.indexOf('Store.onSavedOutfitsChange'));
    assert(/renderSavedOutfitsList\(\)/.test(live), 'a renamed piece updates the saved outfits at once');
});

check('"most worn" shows the top 4 and everything tied with the 4th, and says so', () => {
    const sb = extract('js/analytics.js', ['mostWornPieces', 'leastWornPieces']);
    const p = (name, worn, lastWorn = '') => ({ item: { name }, worn, lastWorn });
    const six = [p('a', 5), p('b', 4), p('c', 3), p('d', 2), p('e', 2), p('f', 2)];
    const r = sb.mostWornPieces(six, 4);
    assert.deepStrictEqual(r.shown.map(x => x.item.name), ['a', 'b', 'c', 'd', 'e', 'f'], 'three pieces tie for 4th: all are shown');
    assert.strictEqual(r.tiedExtra, 2); assert.strictEqual(r.total, 6);
    const clean = sb.mostWornPieces([p('a', 5), p('b', 4), p('c', 3), p('d', 2), p('e', 1)], 4);
    assert.deepStrictEqual(clean.shown.map(x => x.item.name), ['a', 'b', 'c', 'd']); assert.strictEqual(clean.tiedExtra, 0);
    assert.strictEqual(sb.mostWornPieces([p('a', 0)], 4).shown.length, 0, 'never-worn pieces are not "most worn"');
    const lw = sb.leastWornPieces([p('z', 0, '2026-01-01'), p('y', 0), p('x', 3), p('w', 0, '2025-06-01')], 8);
    assert.deepStrictEqual(lw.shown.map(x => x.item.name), ['y', 'w', 'z'], 'never worn first, then the longest ago');
    assert(/Top 4 of/.test(read('js/analytics.js')));
});

check('wear stats can be limited to a range, and a piece remembers its last wear', () => {
    const A = loadScript('js/analytics.js', { document: undefined });
    const pieces = [{ id: 'a', name: 'A', category: 'tops' }, { id: 'b', name: 'B', category: 'tops' }];
    const sched = { '2026-12-10': [{ id: 'o1', itemIds: ['a'], worn: true }], '2026-10-01': [{ id: 'o2', itemIds: ['a', 'b'], worn: true }] };
    const all = A.computeWearStats(pieces, sched, '2026-12-17');
    assert.strictEqual(all.perItem[0].worn, 2); assert.strictEqual(all.perItem[0].lastWorn, '2026-12-10');
    const recent = A.computeWearStats(pieces, sched, '2026-12-17', '2026-11-17');
    assert.strictEqual(recent.perItem[0].worn, 1); assert.strictEqual(recent.perItem[1].worn, 0);
    assert.strictEqual(recent.perItem[1].lastWorn, '2026-10-01', 'the last wear is remembered even outside the range');
    for (const id of ['analytics-most-worn-note', 'analytics-least-worn', 'analytics-least-note']) assert(idsInPage.has(id), id);
    assert((html.match(/data-range="(30|90|all)"/g) || []).length === 3);
});

check('the camera dialog always offers Upload, and Take a photo is left out where there is no camera', () => {
    assert(/id="camera-upload-btn"[^>]*>Upload a photo instead/.test(html));
    const c = read('js/closet.js');
    assert(/getElementById\('camera-upload-btn'\)\.addEventListener\('click', \(\) => \{ closeWebcam\(\); itemUpload\.click\(\); \}\)/.test(c));
    assert(/function hideTakePhotoWithoutCamera/.test(c) && /videoinput/.test(c) && /pointer: coarse/.test(c.slice(c.indexOf('function hideTakePhotoWithoutCamera'))));
});

done();
