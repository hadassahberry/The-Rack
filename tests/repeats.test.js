// js/repeats.js: "you already wore this to that activity" warnings.
const { check, done, assert } = require('./_harness');
const R = require('../js/repeats.js');

const prefs = { repeatWarnings: true, repeatDays: 30, repeatCategories: ['tops', 'bottoms'] };
const plans = {
    '2026-11-01': [{ id: 'a', label: 'Class', itemIds: ['t1', 'b1', 's1'] }],
    '2026-11-05': [{ id: 'b', label: 'class', itemIds: ['t1', 'b2'] }],
    '2026-11-08': [{ id: 'c', label: 'Dinner', itemIds: ['t1'] }],
    '2026-11-12': [{ id: 'd', label: 'Class', itemIds: [] }]
};
const labelOf = (k, o) => o.label;
const ctxFor = (over = {}) => R.repeatContext({ dateKey: '2026-11-10', label: 'Class', outfitsByDate: plans, labelOf, prefs, ...over });
const category = (id) => ({ t1: 'tops', b1: 'bottoms', b2: 'bottoms', s1: 'shoes' }[id]);

check('an activity is the same ignoring spaces and capitals', () => {
    assert.strictEqual(R.normalizeActivity('  Class  '), 'class');
    assert.strictEqual(R.normalizeActivity('GIRLS   night'), 'girls night');
    assert.strictEqual(R.normalizeActivity(null), '');
});
check('whole days between dates, either way round', () => {
    assert.strictEqual(R.daysBetween('2026-11-01', '2026-11-08'), 7);
    assert.strictEqual(R.daysBetween('2026-11-08', '2026-11-01'), -7);
    assert.strictEqual(R.daysBetween('2026-03-07', '2026-03-09'), 2, 'across a clock change');
    assert.strictEqual(R.daysBetween('2026-12-31', '2027-01-01'), 1);
});
check('"how long ago" in plain words', () => {
    const past = [1, 2, 5, 13, 14, 30, 59, 60, 100].map(n => R.describeWhen(-n));
    assert.deepStrictEqual(past, ['yesterday', '2 days ago', '5 days ago', '13 days ago', '2 weeks ago', '4 weeks ago', '8 weeks ago', '2 months ago', '3 months ago']);
    assert.deepStrictEqual([1, 3, 14, 21, 90].map(n => R.describeWhen(n)), ['tomorrow', 'in 3 days', 'in 2 weeks', 'in 3 weeks', 'in 3 months']);
});

check('the closest other times that activity was planned, ignoring the same day and empty outfits', () => {
    const c = ctxFor();
    assert.deepStrictEqual(c.occurrences.map(o => [o.dateKey, o.daysAway]), [['2026-11-05', -5], ['2026-11-01', -9]]);
    assert.strictEqual(c.label, 'Class');
    assert.deepStrictEqual([...c.tracked], ['tops', 'bottoms']);
});
check('only other times inside the day window count: 5 and 9 days away are in 14 days, only 5 is in 7, neither is in 3; the edge day is inside', () => {
    const at = (d) => ctxFor({ prefs: { ...prefs, repeatDays: d } }).occurrences.map(o => o.dateKey);
    assert.deepStrictEqual(at(14), ['2026-11-05', '2026-11-01']);
    assert.deepStrictEqual(at(7), ['2026-11-05']);
    assert.deepStrictEqual(at(3), []);
    assert.deepStrictEqual(at(9), ['2026-11-05', '2026-11-01'], 'exactly 9 days away is still inside 9');
    assert.deepStrictEqual(at(5), ['2026-11-05'], 'and exactly 5');
    assert.deepStrictEqual(at(4), []);
    const far = { '2026-09-01': [{ id: 'x', label: 'Class', itemIds: ['t1'] }] };
    assert.strictEqual(R.repeatContext({ dateKey: '2026-11-10', label: 'Class', outfitsByDate: far, labelOf, prefs }).occurrences.length, 0, '70 days away is outside 30');
});
check('no piece is flagged outside the window and one is flagged inside it', () => {
    const inside = ctxFor({ prefs: { ...prefs, repeatDays: 7 } }), outside = ctxFor({ prefs: { ...prefs, repeatDays: 3 } });
    assert.strictEqual(R.itemRepeat(inside, 't1', 'tops').daysAway, -5);
    assert.strictEqual(R.itemRepeat(outside, 't1', 'tops'), null);
    assert.strictEqual(R.sameOutfitRepeat(outside, ['t1', 'b1'], category), null);
});
check('accounts that saved "look back N times" get days that keep their warnings: 1 to 7, 2 to 14, 3 and 4 to 30, 5 and 6 to 60', () => {
    const days = (n) => R.repeatWindowDays({ repeatLookBack: n });
    assert.deepStrictEqual([1, 2, 3, 4, 5, 6].map(days), [7, 14, 30, 30, 60, 60]);
    assert.strictEqual(R.repeatWindowDays({}), 30, 'nothing saved: the old default of 3 times');
    assert.strictEqual(R.repeatWindowDays({ repeatLookBack: 0 }), 30);
    assert.strictEqual(R.repeatWindowDays({ repeatLookBack: 99 }), 60);
    assert.strictEqual(R.repeatWindowDays({ repeatLookBack: 1, repeatDays: 14 }), 14, 'a chosen number of days wins over the old setting');
    assert.strictEqual(R.repeatWindowDays({ repeatDays: 3 }), 3);
    for (let n = 1; n <= 6; n++) assert(R.REPEAT_DAY_CHOICES.includes(days(n)), 'always one of the chips');
    // what an old setting used to show still shows: a weekly activity's last 3 plans are about 3 weeks back, inside 30 days
    const weekly = {}; [7, 14, 21].forEach((d, i) => { weekly['2026-10-' + String(31 - d + 10 - 10).padStart(2, '0')] = [{ id: 'w' + i, label: 'Class', itemIds: ['t1'] }]; });
    const old3 = R.repeatContext({ dateKey: '2026-10-31', label: 'Class', outfitsByDate: weekly, labelOf, prefs: { repeatWarnings: true, repeatLookBack: 3, repeatCategories: ['tops'] } });
    assert.strictEqual(old3.occurrences.length, 3);
});
check('planning ahead counts too: a later day is a repeat as well', () => {
    const c = ctxFor({ dateKey: '2026-10-28' });
    assert(c.occurrences.some(o => o.daysAway > 0));
});
check('nothing to warn about when it is off, has no activity, or no category is chosen', () => {
    assert.strictEqual(ctxFor({ prefs: { ...prefs, repeatWarnings: false } }), null);
    assert.strictEqual(ctxFor({ label: '' }), null);
    assert.strictEqual(ctxFor({ label: '   ' }), null);
    assert.strictEqual(ctxFor({ prefs: { ...prefs, repeatCategories: [] } }), null);
});
check('a piece is flagged only in the categories the person chose', () => {
    const c = ctxFor();
    assert.strictEqual(R.itemRepeat(c, 't1', 'tops').dateKey, '2026-11-05');
    assert.strictEqual(R.itemRepeat(c, 's1', 'shoes'), null, 'shoes are not tracked');
    assert.strictEqual(R.itemRepeat(c, 'zz', 'tops'), null, 'never worn to this activity');
    assert.strictEqual(R.itemRepeat(null, 't1', 'tops'), null);
});
check('the same whole outfit is a stronger flag, and needs at least two counted pieces', () => {
    const c = ctxFor();
    assert.strictEqual(R.sameOutfitRepeat(c, ['t1', 'b2', 's1'], category).dateKey, '2026-11-05', 'shoes do not count towards "same"');
    assert.strictEqual(R.sameOutfitRepeat(c, ['t1', 'b1'], category).dateKey, '2026-11-01');
    assert.strictEqual(R.sameOutfitRepeat(c, ['t1', 'b1', 'b2'], category), null, 'a different combination');
    assert.strictEqual(R.sameOutfitRepeat(c, ['t1'], category), null, 'one piece is the soft flag only');
    assert.strictEqual(R.sameOutfitRepeat(null, ['t1', 'b1'], category), null);
});

// ---- the small "planned again nearby" tag on a piece ----
check('"1d gap" is explained in plain English', () => {
    assert.strictEqual(R.describeGap(1).text, 'Also planned tomorrow');
    assert.strictEqual(R.describeGap(-1).text, 'Also planned yesterday');
    assert.strictEqual(R.describeGap(2).text, 'Also planned in 2 days');
    assert.strictEqual(R.describeGap(-3).text, 'Also planned 3 days ago');
    assert(/also planned this piece tomorrow/.test(R.describeGap(1).title) && /twice close together/.test(R.describeGap(1).title));
    for (const n of [-3, -2, -1, 1, 2, 3]) assert(!/\dd gap/.test(R.describeGap(n).text), 'no "Nd gap" jargon');
});
check('the page uses it for the tag (no more "1d gap")', () => {
    const { read } = require('./_harness');
    const cal = read('js/calendar.js');
    assert(/describeGap\(gap\)/.test(cal));
    assert(!/d gap/.test(cal.replace(/\/\/.*$/gm, '')), 'the old "Nd gap" text is gone');
});

done();
