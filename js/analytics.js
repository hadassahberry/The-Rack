// Wear stats. Planning an outfit is not wearing it, so only outfits the owner
// has marked as worn count as wears. Today's date is the cut-off: an outfit on a
// future day can never be a wear, and a plan on a past day that was never marked
// is shown as "not marked yet" rather than quietly assumed worn.
//
// Dates are 'YYYY-MM-DD' strings, which compare correctly as plain strings.

// allPieces: [{ id, name, category, demo?, ... }]
// scheduleByDate: { 'YYYY-MM-DD': [{ id, label, itemIds, worn? }] }
// sinceKey (optional): only wears on or after this day count ("the last 30 days"). A piece's lastWorn is always the latest wear, in or out of that range.
function computeWearStats(allPieces, scheduleByDate, todayKey, sinceKey = '') {
    // Demo pieces (the sample pieces from the first-run setup) are not part of the wardrobe: they never count as pieces,
    // wears or plans here. An outfit that mixes demo and real pieces counts for its real pieces only.
    const closet = allPieces.filter(i => i.demo !== true);
    const known = new Set(closet.map(i => i.id));
    const wornDays = {};      // itemId -> Set of days it was worn (within the range)
    const lastWornDay = {};   // itemId -> the latest day it was worn, whatever the range
    const plannedDays = {};   // itemId -> Set of days it's planned, today or later, not worn yet
    const unmarkedPast = [];  // past plans never marked as worn: [{ date, outfitId }]
    let plannedOutfits = 0;

    for (const [date, outfits] of Object.entries(scheduleByDate)) {
        outfits.forEach(o => {
            const ids = o.itemIds.filter(id => known.has(id));
            if (ids.length === 0) return;
            if (date <= todayKey && o.worn) {
                ids.forEach(id => {
                    if (!lastWornDay[id] || date > lastWornDay[id]) lastWornDay[id] = date;
                    if (!sinceKey || date >= sinceKey) (wornDays[id] = wornDays[id] || new Set()).add(date);
                });
            } else if (date >= todayKey) {
                plannedOutfits++;
                ids.forEach(id => (plannedDays[id] = plannedDays[id] || new Set()).add(date));
            } else {
                unmarkedPast.push({ date, outfitId: o.id });
            }
        });
    }

    const perItem = closet.map(item => ({
        item,
        worn: wornDays[item.id] ? wornDays[item.id].size : 0,
        planned: plannedDays[item.id] ? plannedDays[item.id].size : 0,
        lastWorn: lastWornDay[item.id] || ''
    }));
    const totalWears = perItem.reduce((sum, p) => sum + p.worn, 0);

    const categoryCounts = {};
    perItem.forEach(p => { if (p.worn) categoryCounts[p.item.category] = (categoryCounts[p.item.category] || 0) + p.worn; });
    const topCategory = Object.keys(categoryCounts).reduce((a, b) => categoryCounts[a] >= categoryCounts[b] ? a : b, null);

    return { totalItems: closet.length, totalWears, plannedOutfits, topCategory, perItem, unmarkedPast };
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        document.querySelectorAll('.nav-btn').forEach(btn => {
            if (btn.dataset.tab === 'analytics-view') btn.addEventListener('click', renderAnalytics);
        });
        const saved = UIMemory.get('wearStats', null);
        if (saved) { wearRange = saved.range || 'all'; wearCustomSince = saved.since || ''; wearLately = Number(saved.lately) || 0; Object.assign(wearModulesOff, saved.off || {}); }
        const remember = () => UIMemory.set('wearStats', { range: wearRange, since: wearCustomSince, lately: wearLately, off: { ...wearModulesOff } });
        const syncControls = () => {
            document.querySelectorAll('.wear-range .tab-btn').forEach(b => { const on = b.dataset.range === wearRange; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
            const since = document.getElementById('wear-custom-since');
            since.classList.toggle('hidden', wearRange !== 'custom'); since.value = wearCustomSince;
            document.getElementById('wear-lately').value = String(wearLately);
            document.querySelectorAll('[data-wear-module]').forEach(c => { c.checked = !wearModulesOff[c.dataset.wearModule]; });
            document.querySelectorAll('[data-wear-box]').forEach(b => b.classList.toggle('hidden', !!wearModulesOff[b.dataset.wearBox]));
        };
        syncControls();
        document.getElementById('wear-custom-since').addEventListener('change', (e) => { wearCustomSince = e.target.value; remember(); renderAnalytics(); });
        document.getElementById('wear-lately').addEventListener('change', (e) => { wearLately = Number(e.target.value) || 0; remember(); renderAnalytics(); });
        document.querySelectorAll('[data-wear-module]').forEach(c => c.addEventListener('change', () => { wearModulesOff[c.dataset.wearModule] = !c.checked; remember(); syncControls(); }));
        document.querySelectorAll('.wear-range .tab-btn').forEach(btn => btn.addEventListener('click', () => {
            wearRange = btn.dataset.range;
            remember(); syncControls();
            document.querySelectorAll('.wear-range .tab-btn').forEach(b => { b.classList.toggle('active', b === btn); b.setAttribute('aria-pressed', String(b === btn)); });
            renderAnalytics();
        }));
        const markBtn = document.getElementById('wear-mark-past-btn');
        if (markBtn) markBtn.addEventListener('click', markPastOutfitsWorn);
    });
}

// The pieces shown as "most worn": the top n by times worn, and every piece tied with the last of them (a tie is never cut in the middle).
function mostWornPieces(perItem, n = 4) {
    const worn = perItem.filter(p => p.worn > 0).sort((a, b) => b.worn - a.worn || String(a.item.name).localeCompare(String(b.item.name)));
    if (worn.length <= n) return { shown: worn, total: worn.length, tiedExtra: 0 };
    const cut = worn[n - 1].worn;
    const shown = worn.filter(p => p.worn >= cut);
    return { shown, total: worn.length, tiedExtra: shown.length - n };
}

// Pieces with no wear in the range, the ones never worn first, then the longest since the last wear. At most `limit`.
function leastWornPieces(perItem, limit = 8) {
    const unworn = perItem.filter(p => p.worn === 0).sort((a, b) => (a.lastWorn || '') < (b.lastWorn || '') ? -1 : (a.lastWorn || '') > (b.lastWorn || '') ? 1 : String(a.item.name).localeCompare(String(b.item.name)));
    return { shown: unworn.slice(0, limit), total: unworn.length };
}

let wearRange = 'all';         // 'all', '30', '90' (days) or 'custom' (since a date)
let wearCustomSince = '';
let wearLately = 0;            // 0: "not worn lately" follows the range; else days (Customize)
const wearModulesOff = {};     // { totals|most|least: true } the modules the person hid (Customize)
const rangeWords = () => wearRange === 'all' ? 'so far' : wearRange === 'custom' ? (wearCustomSince ? `since ${shortDate(wearCustomSince)}` : 'so far') : `in the last ${wearRange} days`;

// Pieces with no wear in the last `days` days (never worn first, then the longest ago). Pure.
function notWornSince(perItem, todayKey, days, limit = 8) {
    const cut = new Date(todayKey + 'T12:00:00'); cut.setDate(cut.getDate() - days);
    const cutKey = cut.getFullYear() + '-' + String(cut.getMonth() + 1).padStart(2, '0') + '-' + String(cut.getDate()).padStart(2, '0');
    const list = perItem.filter(p => !p.lastWorn || p.lastWorn < cutKey).sort((a, b) => (a.lastWorn || '').localeCompare(b.lastWorn || '') || String(a.item.name).localeCompare(String(b.item.name)));
    return { shown: list.slice(0, limit), total: list.length };
}
function wearRangeStart() {
    if (wearRange === 'custom') return /^\d{4}-\d{2}-\d{2}$/.test(wearCustomSince) ? wearCustomSince : '';
    if (wearRange === 'all') return '';
    const d = new Date(); d.setDate(d.getDate() - Number(wearRange));
    return isoDateKey(d);
}

let wearUnmarkedPast = [];     // what the "Mark them as worn" button would mark

async function renderAnalytics() {
    // Opened straight from an address (#stats) the page draws this before sign-in has finished: wait, or it shows zeros until you leave and return.
    if (typeof waitForAuth === 'function') await waitForAuth();
    const closet = await Store.getCloset();
    const schedule = await Store.getScheduleDetail();
    const stats = computeWearStats(closet, schedule, isoDateKey(new Date()), wearRangeStart());

    const demoNote = document.getElementById('wear-demo-note');
    if (demoNote) demoNote.classList.toggle('hidden', !closet.some(i => i.demo === true));    // demo pieces are not counted
    document.getElementById('stat-total-items').textContent = stats.totalItems;
    document.getElementById('stat-total-wears').textContent = stats.totalWears;
    document.getElementById('stat-planned').textContent = stats.plannedOutfits;
    document.getElementById('stat-top-category').textContent = stats.topCategory ? stats.topCategory.toUpperCase() : 'None yet';

    // Past plans nobody marked: offered, never assumed.
    wearUnmarkedPast = stats.unmarkedPast;
    const notice = document.getElementById('wear-unmarked');
    notice.classList.toggle('hidden', wearUnmarkedPast.length === 0);
    document.getElementById('wear-unmarked-text').textContent = wearUnmarkedPast.length === 0 ? '' :
        `${pluralize(wearUnmarkedPast.length, 'past planned outfit')} ${wearUnmarkedPast.length === 1 ? 'isn’t' : 'aren’t'} marked as worn, so ${wearUnmarkedPast.length === 1 ? 'it isn’t' : 'they aren’t'} counted. ` +
        'Wore them? Mark them all here, or open a day in the Planner to mark outfits one at a time.';

    const wornGrid = document.getElementById('analytics-most-worn');
    wornGrid.innerHTML = '';
    renderLeastWorn(stats, closet);
    const { shown: worn, total: wornTotal, tiedExtra } = mostWornPieces(stats.perItem, 4);
    document.getElementById('analytics-most-worn-note').textContent = worn.length === 0 ? '' :
        wornTotal <= 4 ? `Pieces you’ve worn ${rangeWords()}, most worn first.` :
        `Top 4 of ${wornTotal} pieces worn ${rangeWords()}${tiedExtra ? `; ${pluralize(tiedExtra, 'more piece')} tied with the 4th, so they’re shown too` : ''}. Press a piece to see its history.`;
    if (worn.length === 0) {
        // Nothing is worn yet: say what this screen is for, and offer the step that fills it.
        const box = document.createElement('div');
        box.className = 'empty-state';
        const h = document.createElement('h3');
        const p = document.createElement('p');
        const noPieces = closet.filter(i => i.demo !== true).length === 0;
        if (noPieces) {
            h.textContent = 'Nothing to count yet';
            p.textContent = 'Add clothes first.';
            box.append(h, p);
            if (typeof emptyClosetActions === 'function') box.appendChild(emptyClosetActions());
        } else {
            h.textContent = 'No wears counted yet';
            p.textContent = 'Mark an outfit as worn.';
            const go = document.createElement('button');
            go.type = 'button'; go.className = 'primary-btn'; go.textContent = 'Open Planner';
            go.addEventListener('click', () => {
                document.querySelector('.nav-btn[data-tab="calendar-view"]').click();
                const today = document.getElementById('today-btn');
                if (today) today.click();
                const cell = document.querySelector('.month-cell.today');
                if (cell) cell.click();
            });
            box.append(h, p, go);
        }
        wornGrid.appendChild(box);
        return;
    }
    worn.forEach(p => wornGrid.appendChild(wearCard(p, `Worn ${p.worn === 1 ? 'once' : p.worn + ' times'}${p.planned ? ` · planned ${p.planned}x` : ''}`)));
}

// One piece in the stats: its picture, name and a line about wearing. A button: it opens the piece's details and wear history.
function wearCard(p, line) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'worn-card';
    card.title = 'See this piece’s wear history';
    const img = document.createElement('img'); img.src = itemPhoto(p.item); img.alt = '';
    const name = document.createElement('span'); name.textContent = p.item.name;
    const sub = document.createElement('span'); sub.className = 'worn-card-sub'; sub.textContent = line;
    card.append(img, name, sub);
    card.addEventListener('click', () => { if (typeof openDetailModal === 'function') openDetailModal(p.item.id); });
    return card;
}

function renderLeastWorn(stats, closet) {
    const grid = document.getElementById('analytics-least-worn');
    const note = document.getElementById('analytics-least-note');
    if (!grid) return;
    grid.innerHTML = '';
    const { shown, total } = wearLately > 0 ? notWornSince(stats.perItem, isoDateKey(new Date()), wearLately, 8) : leastWornPieces(stats.perItem, 8);
    if (closet.filter(i => i.demo !== true).length === 0) { note.textContent = ''; return; }
    const when = wearLately > 0 ? `in the last ${wearLately} days` : rangeWords();
    note.textContent = total === 0 ? `Every piece has been worn ${when}.` :
        `${pluralize(total, 'piece')} not worn ${when}${total > shown.length ? ` (showing the first ${shown.length}, never worn first)` : ''}. Plan one of these tomorrow, or consider whether you still want it.`;
    shown.forEach(p => grid.appendChild(wearCard(p, p.lastWorn ? `Last worn ${shortDate(p.lastWorn)}` : 'Never worn')));
}

// Explicitly marks the listed past outfits as worn (after asking).
async function markPastOutfitsWorn() {
    const todo = wearUnmarkedPast;
    if (todo.length === 0) return;
    const sure = await confirmDialog({
        title: `Mark ${pluralize(todo.length, 'past outfit')} as worn?`,
        message: 'They’ll count toward your wear stats. You can unmark any of them later by opening that day in the Planner.',
        confirmLabel: 'Mark as worn',
        danger: false
    });
    if (!sure) return;

    const btn = document.getElementById('wear-mark-past-btn');
    if (btn.disabled) return;
    btn.disabled = true;                                           // one run at a time; the writes below finish only when the server confirms each day
    btn.textContent = 'Marking…';

    try {
        const schedule = await Store.getScheduleDetail();        // fresh copy, not the one on screen
        const idsByDate = {};
        todo.forEach(t => (idsByDate[t.date] = idsByDate[t.date] || new Set()).add(t.outfitId));
        for (const [date, ids] of Object.entries(idsByDate)) {
            const outfits = (schedule[date] || []).map(o => ids.has(o.id) ? { ...o, worn: true } : o);
            await Store.setScheduleOutfits(date, outfits);
        }
    } catch (err) {
        console.error('Marking outfits as worn failed', err);
        await confirmDialog({ title: 'Couldn’t mark them', message: 'Something went wrong. Please try again.', confirmLabel: 'OK', cancelLabel: '', danger: false });
    } finally {
        btn.disabled = false;
        btn.textContent = 'Mark worn';
    }
    renderAnalytics();
}

if (typeof module !== 'undefined') {
    module.exports = { computeWearStats, notWornSince };
}
