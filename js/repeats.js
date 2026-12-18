// Repeat warnings: "you already wore this to that activity."
//
// An outfit can carry an activity label ("Class", "Shul", ...). Shabbos
// (Saturdays) and Yom Tov get a label automatically when the Hebrew calendar
// is on. For an outfit with a label, we look at the other times that same
// activity was planned within the last X days (before or after the day, so
// planning ahead works too) and flag:
//   - an item that was also worn to that activity   (soft: shown on the item)
//   - the same combination of items                 (strong: shown on the outfit)
// Settings decide X (in days, like "Rest each piece for") and which categories count (e.g. only tops, bottoms and
// dresses, so wearing the same shoes every week doesn't nag).
//
// Pure functions only — no page access — so they can be tested on their own.

// "Class", " class ", "CLASS" are the same activity.
function normalizeActivity(label) {
    return String(label || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

// Whole days from aKey to bKey ('YYYY-MM-DD'); positive when b is later.
// Bare dates parse as UTC midnight, so the difference is an exact multiple of a day.
function daysBetween(aKey, bKey) {
    return Math.round((new Date(bKey) - new Date(aKey)) / 86400000);
}

// "yesterday", "5 days ago", "3 weeks ago", "in 2 weeks", "4 months ago"...
function describeWhen(daysAway) {
    const n = Math.abs(daysAway);
    const future = daysAway > 0;
    if (n === 1) return future ? 'tomorrow' : 'yesterday';
    if (n < 14) return future ? `in ${n} days` : `${n} days ago`;
    if (n < 60) {
        const weeks = Math.round(n / 7);
        return future ? `in ${weeks} weeks` : `${weeks} weeks ago`;
    }
    const months = Math.round(n / 30);
    return future ? `in ${months} months` : `${months} months ago`;
}

// The small tag on a piece in a day's plan when the same piece is planned again close to that day, in plain words.
// daysAway: days from this day to the other day (positive = later). { text, title }.
function describeGap(daysAway) {
    const when = describeWhen(daysAway);
    return {
        text: `Also planned ${when}`,
        title: `You also planned this piece ${when}, so you may be wearing it twice close together.`
    };
}

// How many days back a warning looks. Settings saves a number of days (repeatDays). Accounts that saved the older "look back N
// times" (repeatLookBack) and never chose days get the days that N weekly plans span, rounded up to a choice on offer, so a warning
// that used to show still shows: last time = 7 days, 2 times = 14, 3 times (the old default) and 4 = 30, 5 and 6 = 60.
const REPEAT_DAY_CHOICES = [3, 7, 14, 30, 60];
const LOOKBACK_TIMES_TO_DAYS = { 1: 7, 2: 14, 3: 30, 4: 30, 5: 60, 6: 60 };
function repeatWindowDays(prefs) {
    const p = prefs || {};
    const saved = Number(p.repeatDays);
    if (Number.isFinite(saved) && saved > 0) return saved;
    const times = Math.min(6, Math.max(1, Math.round(Number(p.repeatLookBack)) || 3));       // unset or 0 meant the default of 3
    return LOOKBACK_TIMES_TO_DAYS[times];
}

// Everything needed to judge one activity on one day, worked out once:
// the other times that activity was planned within the window, closest first. Returns null when
// warnings don't apply (switched off, no activity label, or no categories chosen).
//   outfitsByDate: { 'YYYY-MM-DD': [{ id, label, itemIds }] }
//   labelOf(dateKey, outfit): the outfit's effective label (typed or automatic)
function repeatContext({ dateKey, label, outfitsByDate, labelOf, prefs }) {
    if (!prefs.repeatWarnings) return null;
    const wanted = normalizeActivity(label);
    if (!wanted) return null;
    const tracked = new Set(prefs.repeatCategories || []);
    if (tracked.size === 0) return null;

    const matches = [];
    for (const [otherKey, outfits] of Object.entries(outfitsByDate)) {
        if (otherKey === dateKey) continue;                     // same day isn't a repeat
        for (const o of outfits) {
            if (!o.itemIds.length) continue;                    // nothing was planned, so no outfit to repeat
            if (normalizeActivity(labelOf(otherKey, o)) !== wanted) continue;
            matches.push({ dateKey: otherKey, daysAway: daysBetween(dateKey, otherKey), itemIds: new Set(o.itemIds) });
        }
    }
    // Closest first (the earlier day wins a tie); only days inside the window count (a day exactly X days away is inside).
    matches.sort((a, b) => Math.abs(a.daysAway) - Math.abs(b.daysAway) || a.daysAway - b.daysAway);
    const windowDays = repeatWindowDays(prefs);
    return { label: String(label).trim(), tracked, windowDays, occurrences: matches.filter(m => Math.abs(m.daysAway) <= windowDays) };
}

// Soft flag: the closest of those times this item was worn, or null.
// Only items in the chosen categories count.
function itemRepeat(ctx, itemId, category) {
    if (!ctx || !ctx.tracked.has(category)) return null;
    return ctx.occurrences.find(o => o.itemIds.has(itemId)) || null;
}

// Strong flag: the closest of those times with exactly the same combination
// of (counted) items, or null. Needs at least two counted items; with just
// one, the item flag already says it.
function sameOutfitRepeat(ctx, itemIds, categoryOf) {
    if (!ctx) return null;
    const mine = itemIds.filter(id => ctx.tracked.has(categoryOf(id)));
    if (mine.length < 2) return null;
    const mineSet = new Set(mine);
    return ctx.occurrences.find(o => {
        const theirs = [...o.itemIds].filter(id => ctx.tracked.has(categoryOf(id)));
        return theirs.length === mineSet.size && theirs.every(id => mineSet.has(id));
    }) || null;
}

if (typeof module !== 'undefined') {
    module.exports = { normalizeActivity, daysBetween, describeWhen, describeGap, repeatContext, itemRepeat, sameOutfitRepeat, repeatWindowDays, REPEAT_DAY_CHOICES };
}
