// Planner features: copy / repeat, worn marks, past days, jump, 2-week paging, activity suggestions, Help me choose summary.
// Plain Node, no packages: node tests/planner-features.test.js
const { check, done, assert, read, loadScript, vm } = require('./_harness');
const html = read('index.html');
const idsInPage = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
const CA = require('../js/calendar-access.js');
const ACT = require('../js/activities.js');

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

check('the 2-week view pages by one week with Page Down, like its arrows', () => {
    assert.strictEqual(CA.calendarKeyTarget({ key: 'PageDown', dateKey: '2026-11-12', viewMode: '2weeks', weekStart: 0 }), '2026-11-19');
    assert.strictEqual(CA.calendarKeyTarget({ key: 'PageUp', dateKey: '2026-11-12', viewMode: 'week', weekStart: 0 }), '2026-11-05');
    assert.strictEqual(CA.calendarKeyTarget({ key: 'PageDown', dateKey: '2026-11-12', viewMode: 'month', weekStart: 0 }), '2026-12-12');
});

check('a day with worn outfits says so (worn, not planned), and says how many when only some were worn', () => {
    const d = new Date(2026, 11, 15);
    const name = (outfits) => CA.dayAccessibleName({ date: d, isToday: false, isSelected: false, outfits, holidayNames: [] });
    assert(/1 outfit planned\./.test(name([{ itemIds: ['a'] }])), 'planned stays planned');
    assert(/1 outfit worn\./.test(name([{ itemIds: ['a'], worn: true }])));
    const mixed = name([{ itemIds: ['a'], worn: true }, { itemIds: ['b'] }]);
    assert(/2 outfits planned\./.test(mixed) && /1 marked as worn\./.test(mixed));
});

check('copy and repeat: copies are new, unworn outfits; a day that already has the same pieces is skipped', () => {
    const calls = [];
    const state = { plannerOutfits: { '2026-12-22': [{ id: 'x', itemIds: ['b', 'a'] }] } };
    const sb = extract('js/calendar.js', ['copyOutfitToDates', 'copyResultText'], {
        plannerOutfits: state.plannerOutfits, newOutfitId: (() => { let n = 0; return () => 'new' + (++n); })(),
        updateDay: (date, mutate) => { calls.push([date, mutate([])]); },
        pluralize: (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
    });
    const outfit = { id: 'o', label: 'Work', itemIds: ['a', 'b'], worn: true, flagsOff: false };
    const r = sb.copyOutfitToDates(outfit, ['2026-12-22', '2026-12-29', '2027-01-05']);
    assert.strictEqual(r.added, 2); assert.strictEqual(r.already, 1, 'the 22nd already has a, b (in any order)');
    assert.deepStrictEqual(calls.map(c => c[0]), ['2026-12-29', '2027-01-05']);
    assert.strictEqual(calls[0][1][0].worn, undefined, 'a copy is not marked as worn');
    assert.strictEqual(calls[0][1][0].label, 'Work');
    assert.notStrictEqual(calls[0][1][0].id, 'o');
    assert(/Copies aren’t marked as worn/.test(sb.copyResultText(r, '2 days')));
    assert(/already have/.test(sb.copyResultText({ added: 0, already: 2 }, 'x')));
});

check('past days: outfits start as worn (with a switch); the window says "Log what you wore"; the heading adds the year when it is not this year', () => {
    const c = read('js/calendar.js');
    assert(/const isPastDay = \(dateKey\) => dateKey < isoDateKey\(new Date\(\)\)/.test(c));
    assert((c.match(/\.\.\.newOutfitExtras\(\)/g) || []).length >= 3, 'every place an outfit is created uses it');
    assert(/Log what you wore/.test(c) && /'Worn on'/.test(c) && /Nothing logged for this day yet/.test(c) && /\+ Log an outfit/.test(c));
    assert(/getFullYear\(\) === new Date\(\)\.getFullYear\(\)/.test(c) && /aria-labelledby', 'planning-eyebrow planning-date'/.test(c));
    for (const id of ['past-worn-default', 'past-worn-row', 'planning-eyebrow', 'jump-btn', 'jump-row', 'jump-month', 'jump-year', 'jump-go']) assert(idsInPage.has(id), id);
    assert(/cell-worn-tick/.test(c), 'a worn outfit shows a check on the grid');
});

check('the selected day is picked out in a neutral color only while its window is open', () => {
    const css = read('css/components.css'), vars = read('css/variables.css');
    assert(/--select: #3f3366/.test(vars));
    assert(/body\.planning-open \.month-cell\.selected \{ border: 2px solid var\(--select\)/.test(css));
    assert(!/month-cell\.selected \{[^}]*accent-pink/.test(css.slice(css.lastIndexOf('Planner: picked day'))));
    assert(/Adding pieces here/.test(read('js/calendar.js')));
});

check('opening a day starts it from the top on the first category', () => {
    const c = read('js/calendar.js');
    const open = c.slice(c.indexOf('function openPlanningPopup'), c.indexOf('function openDayForPlanning'));
    assert(/planningActiveCategory = 'tops'/.test(open) && /panel\.scrollTop = 0/.test(open));
});

check('the Activity field offers Casual / Work / Formal / Athletic next to recents, spelled one way, and a recent one can be removed', () => {
    const recent = [{ label: 'Class', key: 'class', usedAt: 5 }, { label: 'Work', key: 'work', usedAt: 4 }];
    const all = ACT.activitiesWithSuggestions(recent, []);
    assert.deepStrictEqual(all.map(a => a.label), ['Class', 'Work', 'Casual', 'Formal', 'Athletic'], 'Work is already a recent one, so it is not suggested twice');
    assert.strictEqual(all.find(a => a.label === 'Casual').suggested, true);
    const hidden = ACT.activitiesWithSuggestions(recent, ['work']);
    assert.deepStrictEqual(hidden.map(a => a.label), ['Class', 'Casual', 'Work', 'Formal', 'Athletic'], 'a removed recent goes back to being a suggestion');
    assert.strictEqual(ACT.resolveActivity(all, 'work'), 'Work');
    assert.strictEqual(ACT.resolveActivity(all, 'ATHLETIC'), 'Athletic');
    assert.strictEqual(ACT.resolveActivity(all, '  work  '), 'Work');
    const combo = read('js/activity-combo.js');
    assert(/activity-forget/.test(combo) && /plans that use it keep it/.test(combo));
    assert(/hiddenActivities/.test(read('js/state.js')) && /forgetRecentActivity/.test(read('js/calendar.js')));
});

check('Help me choose says an unfinished check once, puts feedback on top, and lets long buttons wrap', () => {
    const h = read('js/help-choose.js'), css = read('css/components.css');
    assert(/choose-gap/.test(h) && /checks are partial/.test(h) && /chooseGapShown/.test(h));
    assert(!/is-incomplete' : ''\)/.test(h.slice(h.indexOf('patternLine.className'), h.indexOf('patternLine.className') + 200)), 'no yellow incomplete box on the card');
    const top = h.indexOf('choose-feedback'), cards = h.indexOf("cards.className = 'choose-cards'");
    assert(top > 0 && top < cards, 'feedback is drawn before the ideas');
    assert(/\.choose-ask \.choose-btn[^{]*\{[^}]*white-space: normal/.test(css));
});

done();
