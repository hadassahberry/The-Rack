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

if (typeof module !== 'undefined') module.exports = { PIECE_STATUSES, OCCASION_CHOICES, CLOSET_COLOR_FAMILIES, itemStatus, colorFamily, itemOccasions, matchesClosetFilters, outfitGaps, sameOutfitName, carePatch, alsoOccasionsPatch };
