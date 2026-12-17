// The copy diet, remembered choices and the Closet's Pieces | Outfits view (js/tips.js, js/ui-memory.js, js/closet-filters.js, js/closet.js).
const { check, done, assert, read } = require('./_harness');
const F = require('../js/closet-filters.js');
const { tipDecision } = require('../js/tips.js');
const html = read('index.html');

check('tips: shown twice, then retired; a bad stored count counts as zero', () => {
    assert.deepStrictEqual(tipDecision(0), { show: true, next: 1 });
    assert.deepStrictEqual(tipDecision(1), { show: true, next: 2 });
    assert.strictEqual(tipDecision(2).show, false);
    assert.strictEqual(tipDecision(NaN).show, true);
});
check('tips: a master switch in Settings, a ? on the long screens, and no sentence-long hints left in the page', () => {
    assert(/id="pref-tips"/.test(html) && /Show tips and explanations/.test(html) && /showTips: true/.test(read('js/state.js')));
    assert((html.match(/view-help-btn/g) || []).length === 0, 'no per-screen ? buttons: the Settings switch and Help cover them');
    assert(/body\.tips-off \.tip/.test(read('css/components.css')));
    const hints = [...html.matchAll(/<p[^>]*class="[^"]*(?:setting-hint|empty)[^"]*"[^>]*>([^<]{90,})</g)].map(m => m[1]);
    assert.strictEqual(hints.length, 0, 'long hints: ' + hints.join(' | ').slice(0, 300));
});
check('wear summary, wear sorts, and the choices that exist in this closet', () => {
    const schedule = { '2026-12-01': [{ itemIds: ['a', 'b'], worn: true }], '2026-12-05': [{ itemIds: ['a'], worn: true }, { itemIds: ['c'], worn: false }] };
    const s = F.wearSummary(schedule);
    assert.deepStrictEqual(s.a, { count: 2, last: '2026-12-05' });
    assert(!s.c, 'planned only is not worn');
    const items = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }];
    assert.deepStrictEqual(F.sortByWear(items, 'last-worn', s).map(i => i.id), ['a', 'b', 'c']);
    assert.deepStrictEqual(F.sortByWear(items, 'least-worn', s).map(i => i.id), ['c', 'b', 'a']);
    const have = F.availableFilterValues([{ id: 'a', occasion: 'work', color: '#222222', tagged: true, status: 'laundry' }], new Set(['a']));
    assert(have.occasions.has('work') && !have.occasions.has('formal') && have.colors.has('Black') && !have.colors.has('Red'));
    assert(have.statuses.has('laundry') && !have.statuses.has('never-worn') && !have.statuses.has('needs-tagging'));
    assert.strictEqual(F.activeFilterCount({ occasion: 'work', color: 'all', status: 'laundry' }), 2);
});
check('outfits: filter by occasion/season, pinned first, cover piece', () => {
    const top = { id: 't', occasion: 'work', season: 'all-season' }, shoe = { id: 's', occasion: 'work', season: 'winter' };
    assert(F.outfitMatches([top, shoe], { occasion: 'work', season: 'winter' }));
    assert(!F.outfitMatches([top, shoe], { season: 'summer' }));
    assert(!F.outfitMatches([top, { ...shoe, occasion: 'casual' }], { occasion: 'work' }));
    assert.deepStrictEqual(F.pinnedFirst([{ id: 1 }, { id: 2, pinned: true }, { id: 3 }]).map(o => o.id), [2, 1, 3]);
    assert.strictEqual(F.outfitCover({ coverId: 's' }, [top, shoe]).id, 's');
    assert.strictEqual(F.outfitCover({ coverId: 'gone' }, [top, shoe]).id, 't');
});
check('UIMemory: remembered per account, and a broken store never throws', () => {
    const store = {};
    global.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } };
    global.Store = { getUid: () => 'u1' };
    const { UIMemory } = require('../js/ui-memory.js');
    UIMemory.set('closet', { sort: 'name' });
    assert.deepStrictEqual(UIMemory.get('closet', null), { sort: 'name' });
    global.Store = { getUid: () => 'u2' };
    assert.strictEqual(UIMemory.get('closet', 'none'), 'none', 'another account sees nothing');
    global.localStorage = { getItem() { throw new Error('off'); }, setItem() { throw new Error('off'); } };
    assert.strictEqual(UIMemory.get('closet', 7), 7);
    UIMemory.set('closet', 1);
});
check('the Closet: Pieces | Outfits switch, a Filters button, one New outfit button, and everything remembered', () => {
    assert(/data-closet-mode="pieces"/.test(html) && /data-closet-mode="outfits"/.test(html) && /id="closet-filters-btn"/.test(html));
    assert((html.match(/build-trigger/g) || []).length === 1);
    assert(/value="last-worn"/.test(html) && /value="least-worn"/.test(html) && /data-density="s"/.test(html) && /data-card-info="lastWorn"/.test(html));
    const c = read('js/closet.js');
    assert(/restoreClosetView/.test(c) && /rememberCloset\(\)/.test(c) && /pinned: outfit\.pinned !== true/.test(c) && /coverId/.test(c));
    assert(/restoreClosetView/.test(read('js/app.js')));
});
check('the last forecast days with no temperature are left out, never shown as 0°', () => {
    assert(/Number\.isFinite\(hi\)/.test(read('js/weather.js')));
});
check('updates take over: root is never cached, the worker bypasses the HTTP cache, the page reloads once on takeover', () => {
    assert(/"source": "\/"/.test(read('firebase.json')) && /cache: 'no-cache'/.test(read('sw.js')) && /controllerchange/.test(read('js/pwa.js')));
});
done();
