// Settings that shape the app: appearance, suggestion profile, My week, Hebrew calendar details, Planner view options, settings search.
const fs = require('fs'), path = require('path'), vm = require('vm');
const { check, done, assert, read } = require('./_harness');
const { resolveAppearance } = require('../js/appearance.js');
const { settingMatches } = require('../js/settings-more.js');
const { plannerOptionClasses } = require('../js/planner-options.js');
const { formatClockText, filterHolidayInfo, deviceWeekStart, deviceUses24Hour, resolveWeekStart, resolveTimeFormat } = require('../js/calendar-help.js');
const { sortByWear, uniqueById, wearSummary } = require('../js/closet-filters.js');
const A = require('../js/activities.js');

check('appearance: unknown values fall back, auto follows the device', () => {
    assert.deepStrictEqual(resolveAppearance({}, false), { dark: false, accent: 'burgundy', text: 'default', colorblind: false });
    assert.strictEqual(resolveAppearance({ theme: 'auto' }, true).dark, true);
    assert.strictEqual(resolveAppearance({ theme: 'auto' }, false).dark, false);
    assert.strictEqual(resolveAppearance({ theme: 'dark' }, false).dark, true);
    assert.strictEqual(resolveAppearance({ accent: 'lime', textSize: 'huge' }).accent, 'burgundy');
    assert.strictEqual(resolveAppearance({ accent: 'teal', textSize: 'large', colorblind: true }).text, 'large');
});
check('the dark theme and accents are variables, so no screen is left with a light box', () => {
    const css = read('css/variables.css'), comp = read('css/components.css');
    assert(/data-theme="dark"/.test(css) && /data-accent="plum"/.test(css) && /data-text="large"/.test(css));
    const light = [...comp.split('\n').filter(l => !/colorblind/.test(l)).join('\n').matchAll(/background(?:-color)?: *(#[0-9a-f]{3,6})\b/gi)].map(m => m[1].toLowerCase()).filter(h => /^#f[0-9a-f]{5}$|^#fff$/.test(h));
    assert.strictEqual(light.length, 0, 'hard-coded light backgrounds: ' + light.join(' '));
});
check('settings search: every word must match', () => {
    assert(settingMatches('Hebrew calendar candle-lighting times', 'candle'));
    assert(settingMatches('Hebrew calendar candle-lighting times', 'hebrew times'));
    assert(!settingMatches('Hebrew calendar', 'dark'));
    assert(settingMatches('anything', ''));
});
check('planner view options map to classes; defaults add none', () => {
    assert.deepStrictEqual(plannerOptionClasses({}), []);
    assert.deepStrictEqual(plannerOptionClasses({ density: 'compact', weekends: false, weather: false, holidays: false, activity: false }), ['opt-no-weekends', 'opt-no-weather', 'opt-no-holidays', 'opt-no-activity']);
});
check('Hebrew calendar details: candle times (12/24 hour), minor holidays and the weekly portion follow Settings', () => {
    assert.strictEqual(formatClockText('4:01 PM', '24'), '16:01');
    assert.strictEqual(formatClockText('12:05 AM', '24'), '00:05');
    assert.strictEqual(formatClockText('12:05 PM', '24'), '12:05');
    assert.strictEqual(formatClockText('4:01 PM', '12'), '4:01 PM');
    const info = { holidays: [{ title: 'Chanukah', subcat: 'major' }, { title: 'Tu BiShvat', subcat: 'minor' }, { title: 'Fast', subcat: 'fast' }], candleLighting: '4:01 PM', parsha: 'Vayeshev' };
    const dflt = filterHolidayInfo(info, {});
    assert.strictEqual(dflt.holidays.length, 3); assert.strictEqual(dflt.candleLighting, '4:01 PM'); assert(!('parsha' in dflt), 'weekly portion is off until asked for');
    const custom = filterHolidayInfo(info, { hebrewCandle: false, hebrewMinor: false, hebrewParsha: true });
    assert.strictEqual(custom.candleLighting, null); assert.deepStrictEqual(custom.holidays.map(h => h.title), ['Chanukah']); assert.strictEqual(custom.parsha, 'Vayeshev');
    assert.strictEqual(info.holidays.length, 3, 'the saved data is never changed');
    assert.strictEqual(filterHolidayInfo(undefined, {}), undefined);
});
check('My week: the weekday default, and a weekday activity learned from three weeks running (offered once)', () => {
    assert.strictEqual(A.weekdayActivityFor('2026-12-14', { 1: 'Work' }), 'Work');        // a Monday
    assert.strictEqual(A.weekdayActivityFor('2026-12-15', { 1: 'Work' }), '');
    const plan = { '2026-12-14': [{ label: 'Class' }], '2026-12-07': [{ label: ' class ' }], '2026-11-30': [{ label: 'Class' }] };
    assert.deepStrictEqual(A.learnWeekdayDefault(plan, '2026-12-14', {}, []), { dow: 1, label: 'Class' });
    assert.strictEqual(A.learnWeekdayDefault(plan, '2026-12-14', { 1: 'Work' }, []), null, 'already has a default');
    assert.strictEqual(A.learnWeekdayDefault(plan, '2026-12-14', {}, [1]), null, 'offered once');
    assert.strictEqual(A.learnWeekdayDefault({ ...plan, '2026-12-07': [{ label: 'Gym' }] }, '2026-12-14', {}, []), null, 'must be the same three weeks running');
    assert.strictEqual(A.learnWeekdayDefault({ '2026-12-14': [{ label: 'Class' }] }, '2026-12-14', {}, []), null);
});
check('Settings has the new sections, saved as account settings with safe defaults', () => {
    const html = read('index.html'), st = read('js/state.js');
    for (const id of ['settings-search', 'appearance-card', 'suggest-card', 'week-more', 'pref-theme', 'pref-accent', 'pref-textsize', 'pref-colorblind', 'pref-planner-open', 'pref-suggest-repeat', 'pref-hebrew-candle', 'pref-hebrew-parsha', 'pref-timeformat', 'planner-options']) assert(new RegExp('id="' + id + '"').test(html), id);
    for (const k of ['theme', 'accent', 'textSize', 'colorblind', 'timeFormat', 'plannerOpenIn', 'suggestRepeatDays', 'suggestWarmth', 'suggestStyle', 'suggestNovelty', 'weekdayActivities', 'hebrewCandle', 'hebrewParsha', 'hebrewMinor']) assert(new RegExp(k + ':').test(st), k);
});

// ---- the suggestion profile, in the same sandbox the engine tests use ----
const ctx = vm.createContext({ console, Date, Math, JSON, Object, Array, Set, Map, Number, String, Promise });
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js/outfit-suggest.js'), 'utf8'), ctx);
vm.runInContext('this.api = { suggestOutfits, suggestProfile };', ctx);
const { suggestOutfits, suggestProfile } = ctx.api;
const P = (id, name, category, color, extra = {}) => ({ id, name, category, color, season: 'all-season', occasion: 'casual', tagged: true, ...extra });
const CLOSET = [P('t1', 'Tee', 'tops', '#f5f5f5'), P('t2', 'Blouse', 'tops', '#1f2a52'), P('b1', 'Jeans', 'bottoms', '#4a6fa5'), P('b2', 'Skirt', 'bottoms', '#222222'),
    P('d1', 'Green dress', 'dresses', '#3f8f4f'), P('d2', 'Black dress', 'dresses', '#222222'), P('s1', 'Sneakers', 'shoes', '#f5f5f5')];
const base = (over = {}) => ({ items: CLOSET, dateKey: '2026-11-12', weather: { high: 62, low: 50, code: 2 }, texts: [], isShabbat: false, isYomTov: false, worn: [], weekendPlanned: [], ...over });
check('suggestion profile: always valid', () => {
    assert.strictEqual(JSON.stringify(suggestProfile(null)), JSON.stringify({ recentDays: 7, warmth: 'normal', style: 'either', novelty: 'balanced' }));
    assert.strictEqual(suggestProfile({ recentDays: 14, style: 'dresses', warmth: 'cold', novelty: 'new' }).recentDays, 14);
    assert.strictEqual(suggestProfile({ recentDays: 5 }).recentDays, 7, 'an unlisted window is the default');
    assert.strictEqual(suggestProfile({ style: 'x' }).style, 'either');
});
check('suggestion profile: dresses or separates nudge the ideas; the rest window can be turned off', () => {
    const count = (style) => suggestOutfits(base({ profile: { style } })).suggestions.filter(s => s.itemIds.some(id => id.startsWith('d'))).length;
    assert(count('dresses') >= count('either') && count('either') >= count('separates'), `dresses ${count('dresses')} either ${count('either')} separates ${count('separates')}`);
    const wornYesterday = [{ date: '2026-11-11', itemIds: ['t1', 'b1', 's1'] }];
    const first = (days) => suggestOutfits(base({ worn: wornYesterday, profile: { recentDays: days } })).suggestions;
    assert(first(7).every(s => !s.itemIds.includes('t1') && !s.itemIds.includes('b1')), 'a piece worn yesterday rests for a week');
    assert(first(0).length >= 1);
});
const H = require('../js/help-content.js');
check('help search keeps only entries that mention every word', () => {
    assert.deepStrictEqual(H.helpSearchWords('  Weather  forecast '), ['weather', 'forecast']);
    assert(H.helpEntryMatches('Set your city once; it drives weather and holidays', ['weather', 'city']));
    assert(!H.helpEntryMatches('Set your city once', ['weather']));
    assert(H.helpEntryMatches('anything', []), 'an empty search shows everything');
});
const F = require('../js/closet-filters.js');
check('piece extras: favorite, storage, tags and other seasons are written only when changed, and filters see them', () => {
    assert.deepStrictEqual(F.parseTags(' shul, Travel ,shul,, '), ['shul', 'Travel']);
    assert.deepStrictEqual(F.extraFieldsPatch({}, { favorite: false, storage: '', tags: '', alsoSeasons: [] }), {}, 'nothing for a piece that never had them');
    assert.deepStrictEqual(F.extraFieldsPatch({}, { favorite: true, storage: ' Attic ', tags: 'a, b', alsoSeasons: ['fall', 'summer', 'monsoon'], primarySeason: 'summer' }), { favorite: true, storage: 'Attic', tags: ['a', 'b'], alsoSeasons: ['fall'] });
    assert.deepStrictEqual(F.extraFieldsPatch({ favorite: true, tags: ['a'] }, { favorite: false, storage: '', tags: 'a', alsoSeasons: [] }), { favorite: null });
    assert(F.suitsSeason({ season: 'summer', alsoSeasons: ['spring'] }, 'spring') && !F.suitsSeason({ season: 'summer' }, 'winter') && F.suitsSeason({ season: 'all-season' }, 'winter') && !F.suitsSeason({ season: 'summer' }, 'all-season'));
    assert(F.matchesClosetFilters({ id: 'a', favorite: true }, { status: 'favorite' }) && !F.matchesClosetFilters({ id: 'b' }, { status: 'favorite' }));
});
const T = require('../js/trip-logic.js');
check('trip preferences: only valid choices are kept, and a guide counts pieces against the bag', () => {
    assert.deepStrictEqual(T.cleanTripPrefs({ purpose: 'business', season: 'winter', perDay: '2', rewear: 2, bag: 'carryon' }), { purpose: 'business', season: 'winter', perDay: 2, rewear: 2, bag: 'carryon' });
    assert.deepStrictEqual(T.cleanTripPrefs({ purpose: 'party', season: 'monsoon', perDay: 9, bag: 'huge' }), {});
    assert.deepStrictEqual(T.cleanTripPrefs(null), {});
    const g = T.packingGuide({ days: 7, prefs: { perDay: 2, rewear: 2, bag: 'carryon' }, pieces: 14 });
    assert.strictEqual(g.need, 7); assert.strictEqual(g.over, true); assert(/carry-on/.test(g.text));
    assert.strictEqual(T.packingGuide({ days: 3, prefs: {}, pieces: 5 }).need, 3);
    const trip = T.normalizeTrip('t1', { destination: { name: 'Paris', label: 'Paris, France', latitude: 48.85, longitude: 2.35 }, start: '2026-11-24', end: '2026-11-27', tripPrefs: { bag: 'checked', purpose: 'zzz' } });
    assert.deepStrictEqual(trip.tripPrefs, { bag: 'checked' });
    assert(!('tripPrefs' in T.normalizeTrip('t2', { destination: { name: 'Paris', label: 'Paris', latitude: 1, longitude: 2 }, start: '2026-11-24', end: '2026-11-27' })), 'nothing stored when nothing chosen');
});
check('the Tune row and the profile reach Help me choose', () => {
    const h = read('js/help-choose.js');
    assert(/tune:season/.test(h) && /tune:repeat/.test(h) && /tune:style/.test(h) && /applyTune\(ctx/.test(h) && /choose-tune/.test(h));
});
check('desktop layout: no Comfortable/Compact switch, the page uses the window, the worn check sits inside the photos, Wear stats waits for sign-in', () => {
    const html = read('index.html'), css = read('css/components.css'), lay = read('css/layout.css'), cal = read('js/calendar.js');
    assert(!/data-pdensity|Comfortable|opt-compact/.test(html + css + read('js/planner-options.js')));
    assert(/\.app-container\s*\{[^}]*width:\s*100%/.test(lay));
    assert(/@media \(min-width: 1280px\)[^}]*\.calendar-panel/.test(css));
    assert(/if \(tick\) photos\.appendChild\(tick\)/.test(cal));
    assert(/await waitForAuth\(\)/.test(read('js/analytics.js')));
});
check('day picker: Most rested is strictly by last-worn date (never worn first); a record is listed once; two real look-alikes both stay', () => {
    const mk = (id, name) => ({ id, name, category: 'tops', color: '#111', image: 'img-' + name });
    const items = [mk('a', 'Dec 11 top'), mk('b', 'Nov 10 top'), mk('c', 'Nov 15 top'), mk('d', 'Never top'), mk('e', 'Half Black And White')];
    const worn = (date, ...ids) => [date, [{ id: 'o' + date, worn: true, itemIds: ids }]];
    const schedule = Object.fromEntries([worn('2026-12-11', 'a'), worn('2026-11-10', 'b'), worn('2026-11-02', 'b'), worn('2026-11-15', 'c'), worn('2026-11-05', 'c'), worn('2026-11-12', 'e')]);
    assert.deepStrictEqual(sortByWear(items, 'rested', wearSummary(schedule)).map(p => p.name), ['Never top', 'Nov 10 top', 'Half Black And White', 'Nov 15 top', 'Dec 11 top']);
    // the same id twice is one piece
    const twice = uniqueById([items[4], items[0], items[4]]);
    assert.deepStrictEqual(twice.list.map(p => p.id), ['e', 'a']); assert.deepStrictEqual(twice.repeated, ['e']);
    // two pieces someone really owns twice (same name and photo, different ids) are both kept, and each keeps its own wear history
    const pair = [mk('t1', 'Black tee'), mk('t2', 'Black tee')];
    assert.strictEqual(uniqueById(pair).list.length, 2);
    const own = wearSummary(Object.fromEntries([worn('2026-11-01', 't1'), worn('2026-12-01', 't2')]));
    assert.deepStrictEqual(sortByWear(pair, 'rested', own).map(p => p.id), ['t1', 't2']);
    assert(!/collapseDuplicatePieces/.test(read('js/calendar.js')), 'no merging of look-alike pieces');
});
check('a lone outfit of 3+ pieces is a two-column grid in the month; the photo box never squeezes; the day is never shorter than its content', () => {
    const cal = read('js/calendar.js'), css = read('css/components.css');
    assert(/lone && tallestStack >= 2 \? 2 : 1/.test(cal) && /--pcols/.test(cal) && /--prows/.test(cal) && /--pcols-tall/.test(cal));
    assert(/tallestStack = Math\.max\(tallestStack, photos\.children\.length\);[^\n]*\n\s*if \(tick\)/.test(cal), 'the worn check is not counted as a photo');
    assert(/\.cell-photos \{ display: grid; grid-template-columns: repeat\(var\(--cols, 1\), max-content\)/.test(css));
    assert(/var\(--rows, 1\)/.test(css) && /\.month-grid \.cell-items \{ flex-shrink: 0; \}/.test(css) && /view-month \.month-cell \{ min-height: calc\(\(100cqw/.test(css) && !/aspect-ratio: 1 \/ 1\.2/.test(css), 'days grow with their photos (a minimum height, not a fixed ratio)');
});
check('defaults come from the device; a saved choice always wins', () => {
    assert.strictEqual(resolveWeekStart('mon'), 'mon'); assert.strictEqual(resolveWeekStart('sun'), 'sun');
    assert.strictEqual(resolveTimeFormat('24'), '24'); assert.strictEqual(resolveTimeFormat('12', 'de-DE'), '12');
    assert.strictEqual(deviceWeekStart('en-US'), 'sun'); assert.strictEqual(deviceWeekStart('de-DE'), 'mon'); assert.strictEqual(deviceWeekStart('fr-FR'), 'mon');
    assert.strictEqual(deviceUses24Hour('en-US'), false); assert.strictEqual(deviceUses24Hour('de-DE'), true);
    assert.strictEqual(resolveTimeFormat('auto', 'de-DE'), '24');
    assert.strictEqual(resolveAppearance({}, true).dark, true, 'no saved theme: follow the device');
    assert.strictEqual(resolveAppearance({ theme: 'light' }, true).dark, false, 'a saved Light stays Light');
    assert.strictEqual(resolveAppearance({ theme: 'dark' }, false).dark, true);
    assert.strictEqual(resolveAppearance({}, false).text, 'default', 'text size follows the device unless overridden');
    assert.strictEqual(resolveAppearance({ textSize: 'large' }).text, 'large');
    const html = read('index.html');
    assert(/<select id="pref-textsize"[^>]*>.*value="xlarge"/.test(html), 'the text size override stays');
    assert(!/data-density/.test(html) && !/density-/.test(read('js/closet.js')), 'no card size choice in the Closet');
});
done();
