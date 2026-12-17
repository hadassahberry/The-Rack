// Closet helpers that need no page: a piece's status, which color family it is, the extra filters, and what a saved outfit lacks.
// js/closet.js uses them; tests/closet-features.test.js covers them.

const PIECE_STATUSES = ['ready', 'laundry', 'archived'];
const OCCASION_CHOICES = [
    { value: 'casual', label: 'Casual' }, { value: 'work', label: 'Work / professional' },
    { value: 'formal', label: 'Formal / evening' }, { value: 'workout', label: 'Workout / active' }
];
// The named colors offered when editing a piece and when filtering the closet.
const CLOSET_COLOR_FAMILIES = [
    { name: 'Black', hex: '#222222' }, { name: 'White', hex: '#f5f5f5' }, { name: 'Gray', hex: '#9a9a9a' },
    { name: 'Beige', hex: '#d9c7a7' }, { name: 'Brown', hex: '#7b5233' }, { name: 'Navy', hex: '#1f2a52' },
    { name: 'Blue', hex: '#2f6fd0' }, { name: 'Green', hex: '#3f8f4f' }, { name: 'Red', hex: '#c62828' },
    { name: 'Pink', hex: '#f4a6c0' }, { name: 'Purple', hex: '#7b3fa0' }, { name: 'Yellow', hex: '#f4d03f' }
];

function itemStatus(item) {
    const s = item && item.status;
    return PIECE_STATUSES.includes(s) ? s : 'ready';
}

// The named color a hex color is closest to ("#2a5fc0" is Blue).
function colorFamily(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return CLOSET_COLOR_FAMILIES[0];
    const n = parseInt(m[1], 16);
    const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    let best = CLOSET_COLOR_FAMILIES[0], bestD = Infinity;
    for (const c of CLOSET_COLOR_FAMILIES) {
        const v = parseInt(c.hex.slice(1), 16);
        const d = (rgb[0] - ((v >> 16) & 255)) ** 2 + (rgb[1] - ((v >> 8) & 255)) ** 2 + (rgb[2] - (v & 255)) ** 2;
        if (d < bestD) { bestD = d; best = c; }
    }
    return best;
}

// Every occasion a piece is good for: the main one, then the "also good for" ones.
function itemOccasions(item) {
    const also = Array.isArray(item && item.alsoOccasions) ? item.alsoOccasions : [];
    return [...new Set([item && item.occasion, ...also].filter(Boolean))];
}

// Does a piece pass the Closet's occasion / color / status filters? ('all' = no filter.) wornIds: ids of pieces ever marked as worn.
function matchesClosetFilters(item, { occasion = 'all', color = 'all', status = 'all' } = {}, wornIds = new Set()) {
    if (occasion !== 'all' && !itemOccasions(item).includes(occasion)) return false;
    if (color !== 'all') {
        const mine = [item.color, ...(Array.isArray(item.otherColors) ? item.otherColors : String(item.otherColors || '').split(','))].filter(Boolean);
        if (!mine.some(h => colorFamily(h).name === color)) return false;
    }
    if (status === 'needs-tagging') return item.tagged === false || !item.tagged;
    if (status === 'never-worn') return !wornIds.has(item.id) && itemStatus(item) !== 'archived';
    if (status === 'favorite') return item.favorite === true;
    if (status === 'laundry' || status === 'archived') return itemStatus(item) === status;
    return true;
}

// What an outfit has no piece for: it is only a hint, never a block.
function outfitGaps(pieces) {
    const cats = new Set((pieces || []).map(p => p && p.category));
    if (!cats.size) return [];
    const gaps = [];
    if (!cats.has('bottoms') && !cats.has('dresses')) gaps.push('bottom');
    if (!cats.has('shoes')) gaps.push('shoes');
    return gaps;
}

// Saved outfit names are compared without caring about case or extra spaces.
function sameOutfitName(a, b) {
    const norm = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
    return norm(a) !== '' && norm(a) === norm(b);
}

// What saving the editor writes for the optional text fields: only those that changed.
function carePatch(existing, form) {
    const out = {};
    ['brand', 'size', 'price', 'notes'].forEach(k => {
        const v = String((form && form[k]) || '').trim();
        if (v !== String((existing && existing[k]) || '')) out[k] = v || null;
    });
    return out;
}
function alsoOccasionsPatch(existing, chosen, primary) {
    const valid = OCCASION_CHOICES.map(o => o.value);
    const next = [...new Set((chosen || []).filter(v => v !== primary && valid.includes(v)))];
    const had = Array.isArray(existing && existing.alsoOccasions) ? existing.alsoOccasions : [];
    const same = next.length === had.length && next.every(v => had.includes(v));
    return same ? {} : { alsoOccasions: next };
}


// The extra fields of a piece (the editor's "More details"): a favorite flag, where it is stored, free tags, other seasons it works in.
const EXTRA_SEASONS = ['spring', 'summer', 'fall', 'winter'];
function parseTags(text) {
    return [...new Set(String(text || '').split(',').map(t => t.trim().replace(/\s+/g, ' ').slice(0, 24)).filter(Boolean))].slice(0, 12);
}
// What saving writes for them: only what changed (nothing for a piece that never had them).
function extraFieldsPatch(existing, form) {
    const e = existing || {}, f = form || {};
    const out = {};
    if ((f.favorite === true) !== (e.favorite === true)) out.favorite = f.favorite === true ? true : null;
    const storage = String(f.storage || '').trim().slice(0, 40);
    if (storage !== String(e.storage || '')) out.storage = storage || null;
    const tags = parseTags(f.tags);
    const had = Array.isArray(e.tags) ? e.tags : [];
    if (tags.length !== had.length || tags.some((t, i) => t !== had[i])) out.tags = tags.length ? tags : null;
    const seasons = [...new Set((f.alsoSeasons || []).filter(s => EXTRA_SEASONS.includes(s) && s !== f.primarySeason))];
    const hadS = Array.isArray(e.alsoSeasons) ? e.alsoSeasons : [];
    if (seasons.length !== hadS.length || seasons.some(s => !hadS.includes(s))) out.alsoSeasons = seasons.length ? seasons : null;
    return out;
}
// Does a piece suit a season filter ('all' = every piece; its own season, all-season, or one of its other seasons)?
function suitsSeason(item, season) {
    if (season === 'all') return true;
    if (season === 'all-season') return item.season === 'all-season';
    return item.season === season || item.season === 'all-season' || (Array.isArray(item.alsoSeasons) && item.alsoSeasons.includes(season));
}

// How often and when each piece was worn: { id: { count, last } } from the planner ({ 'YYYY-MM-DD': [{ itemIds, worn }] }).
function wearSummary(schedule) {
    const out = {};
    Object.keys(schedule || {}).sort().forEach(date => {
        (schedule[date] || []).forEach(o => {
            if (!o || o.worn !== true) return;
            (o.itemIds || []).forEach(id => { const e = out[id] || (out[id] = { count: 0, last: '' }); e.count += 1; e.last = date; });
        });
    });
    return out;
}

// The extra sorts: "last worn" (most recent first, never worn last), "least worn" (fewest wears first, then longest unworn) and
// "rested" (pieces never worn first, then strictly by the date last worn, oldest first: the day picker's Most rested).
function sortByWear(items, how, summary) {
    const info = (i) => summary[i.id] || { count: 0, last: '' };
    const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' });
    if (how === 'last-worn') return [...items].sort((a, b) => (info(b).last || '').localeCompare(info(a).last || '') || byName(a, b));
    if (how === 'rested') return [...items].sort((a, b) => (info(a).last || '').localeCompare(info(b).last || '') || byName(a, b));
    if (how === 'least-worn') return [...items].sort((a, b) => info(a).count - info(b).count || (info(a).last || '').localeCompare(info(b).last || '') || byName(a, b));
    return items;
}

// Two closet records that are the same piece (same name, kind, color and picture: an upload done twice, or a copy that was never
// renamed) show once in the day picker. The record that was worn most recently stands for the group, and the group's wears are
// added together, so Most rested still sorts the piece by when it was last worn. Pure (tests/customization.test.js).
function collapseDuplicatePieces(items, summary = {}) {
    const key = (i) => [String(i.name || '').trim().toLowerCase(), i.category || '', String(i.color || '').toLowerCase(), i.image || ''].join('|');
    const groups = new Map();
    (items || []).forEach(i => { const k = key(i); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); });
    const outSummary = { ...summary };
    const pieces = [];
    groups.forEach(list => {
        if (list.length === 1) { pieces.push(list[0]); return; }
        const last = (i) => (summary[i.id] && summary[i.id].last) || '';
        const rep = list.reduce((best, i) => (last(i) > last(best) ? i : best), list[0]);
        const total = list.reduce((n, i) => n + ((summary[i.id] && summary[i.id].count) || 0), 0);
        if (total > 0) outSummary[rep.id] = { count: total, last: last(rep) };
        pieces.push(rep);
    });
    const order = new Map((items || []).map((i, n) => [i.id, n]));
    pieces.sort((a, b) => order.get(a.id) - order.get(b.id));          // keep the closet's own order for the other sorts
    return { pieces, summary: outSummary };
}

// Only the filter choices that exist in this closet: { occasions, colors, statuses } (sets of values).
function availableFilterValues(items, wornIds = new Set()) {
    const occasions = new Set(), colors = new Set(), statuses = new Set();
    (items || []).forEach(i => {
        itemOccasions(i).forEach(o => occasions.add(o));
        [i.color, ...(Array.isArray(i.otherColors) ? i.otherColors : String(i.otherColors || '').split(','))].filter(Boolean).forEach(h => colors.add(colorFamily(h).name));
        const s = itemStatus(i);
        if (s === 'laundry' || s === 'archived') statuses.add(s);
        if (!i.tagged) statuses.add('needs-tagging');
        if (i.favorite === true) statuses.add('favorite');
        if (!wornIds.has(i.id) && s !== 'archived') statuses.add('never-worn');
    });
    return { occasions, colors, statuses };
}

// How many of the Filters button's choices are on (season and kind are visible controls of their own).
function activeFilterCount({ season = 'all', occasion = 'all', color = 'all', status = 'all' } = {}) {
    return [season, occasion, color, status].filter(v => v && v !== 'all').length;
}

// A saved outfit passes the Outfits filters when every piece suits the occasion / season (all-season pieces suit any season).
function outfitMatches(pieces, { occasion = 'all', season = 'all' } = {}) {
    if (!pieces.length) return occasion === 'all' && season === 'all';
    if (occasion !== 'all' && !pieces.every(p => itemOccasions(p).includes(occasion))) return false;
    if (season !== 'all' && !pieces.every(p => suitsSeason(p, season))) return false;
    return true;
}

// Pinned outfits first; otherwise the order they came in.
function pinnedFirst(outfits) {
    return [...outfits].sort((a, b) => (b.pinned === true) - (a.pinned === true));
}

// The piece that stands for an outfit: the chosen cover if it is still in the outfit, else the first piece.
function outfitCover(outfit, pieces) {
    return pieces.find(p => p.id === outfit.coverId) || pieces[0] || null;
}

if (typeof module !== 'undefined') module.exports = { collapseDuplicatePieces, PIECE_STATUSES, OCCASION_CHOICES, CLOSET_COLOR_FAMILIES, itemStatus, colorFamily, itemOccasions, matchesClosetFilters, outfitGaps, sameOutfitName, carePatch, alsoOccasionsPatch, parseTags, extraFieldsPatch, suitsSeason, EXTRA_SEASONS, wearSummary, sortByWear, availableFilterValues, activeFilterCount, outfitMatches, pinnedFirst, outfitCover };
