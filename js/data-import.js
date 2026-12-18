// "Import" (Settings, Your data): reads a file made by "Back up my data" and works out what it would ADD. Nothing already in the
// account is replaced or deleted: a piece, saved outfit or trip whose id is already there is skipped, and planned days only gain
// outfits they don't have yet. Pure: no page, no database (tests/data-import.test.js).

const IMPORT_APP_NAME = 'The Rack';

// data: the parsed file. current: { closet: [], savedOutfits: [], schedule: { date: [outfit] }, trips: [] } as stored now.
// Returns { ok: false, error } or { ok: true, closet, savedOutfits, days: { date: [full list for that day] }, trips, counts }.
function planImport(data, current) {
    if (!data || typeof data !== 'object' || Array.isArray(data) || data.app !== IMPORT_APP_NAME) {
        return { ok: false, error: 'That doesn’t look like a backup file made by “Back up my data” in The Rack.' };
    }
    const list = (v) => (Array.isArray(v) ? v : []);
    const haveItems = new Set(list(current && current.closet).map(i => i.id));
    const closet = list(data.closet).filter(i => i && typeof i.id === 'string' && i.id && typeof i.name === 'string' && typeof i.category === 'string' && !haveItems.has(i.id));
    const importedIds = new Set([...haveItems, ...closet.map(i => i.id)]);

    const haveSaved = new Set(list(current && current.savedOutfits).map(o => o.id));
    const savedOutfits = list(data.savedOutfits).filter(o => o && typeof o.id === 'string' && o.id && typeof o.name === 'string' && Array.isArray(o.itemIds) && !haveSaved.has(o.id))
        .map(o => ({ ...o, itemIds: o.itemIds.filter(id => importedIds.has(id)) }))
        .filter(o => o.itemIds.length > 0);

    const days = {};
    let plannedOutfits = 0;
    const schedule = data.schedule && typeof data.schedule === 'object' && !Array.isArray(data.schedule) ? data.schedule : {};
    const now = (current && current.schedule) || {};
    for (const [date, outfits] of Object.entries(schedule)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
        const have = now[date] || [];
        const haveIds = new Set(have.map(o => o.id));
        const add = list(outfits).filter(o => o && typeof o.id === 'string' && !haveIds.has(o.id) && Array.isArray(o.itemIds))
            .map(o => ({ ...o, itemIds: o.itemIds.filter(id => importedIds.has(id)) }))
            .filter(o => o.itemIds.length > 0 || o.label);
        if (add.length) { days[date] = [...have, ...add]; plannedOutfits += add.length; }
    }

    const haveTrips = new Set(list(current && current.trips).map(t => t.id));
    const trips = list(data.trips).filter(t => t && typeof t.id === 'string' && t.id && !haveTrips.has(t.id));

    return {
        ok: true, closet, savedOutfits, days, trips,
        counts: { pieces: closet.length, savedOutfits: savedOutfits.length, plannedOutfits, plannedDays: Object.keys(days).length, trips: trips.length }
    };
}

if (typeof module !== 'undefined') module.exports = { planImport };
