// What a piece's read-only detail view says about it: when it was worn, what is planned with it, and which saved outfits use
// it. Pure: no page, no database (tests/piece-detail.test.js). js/closet.js draws it.
//
//   schedule  { 'YYYY-MM-DD': [{ itemIds, worn?, label? }] }   the planner
//   saved     [{ name, itemIds }]                             saved outfits
// A piece counts as WORN on a day only when its outfit was marked as worn (planning alone is not wearing).
function pieceHistory({ itemId, schedule = {}, saved = [], todayKey = '' }) {
    const worn = [], planned = [];
    Object.keys(schedule || {}).sort().forEach(date => {
        (schedule[date] || []).forEach(outfit => {
            if (!(outfit.itemIds || []).includes(itemId)) return;
            const entry = { date, label: outfit.label || '' };
            if (outfit.worn === true) worn.push(entry);
            else if (!todayKey || date >= todayKey) planned.push(entry);          // planned but not worn, today or later
        });
    });
    return {
        wornCount: worn.length,
        lastWorn: worn.length ? worn[worn.length - 1].date : '',
        recentWorn: worn.slice(-5).reverse(),                                      // newest first
        plannedCount: planned.length,
        nextPlanned: planned.slice(0, 5),
        savedOutfits: (saved || []).filter(s => (s.itemIds || []).includes(itemId)).map(s => s.name).filter(Boolean)
    };
}

// "Dec 10, 2026"
function shortDate(dateKey) {
    const d = new Date(dateKey + 'T00:00:00');
    return isNaN(d) ? String(dateKey) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

// The one-sentence summary of wearing ("Worn 3 times. Last worn Dec 10, 2026." / "Not worn yet.").
function wornSentence(h) {
    if (!h.wornCount) return 'Not marked as worn yet. Only outfits you mark as worn count.';
    return `Worn ${h.wornCount === 1 ? 'once' : h.wornCount + ' times'}. Last worn ${shortDate(h.lastWorn)}.`;
}

if (typeof module !== 'undefined') module.exports = { pieceHistory, shortDate, wornSentence };
