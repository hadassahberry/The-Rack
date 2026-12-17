// Closet filters, builder hints, the saved outfit window and the extra piece fields (js/closet-filters.js, js/closet.js).
const { check, done, assert, read } = require('./_harness');
const F = require('../js/closet-filters.js');

check('status: a piece is ready unless it says laundry or archived', () => {
    assert.strictEqual(F.itemStatus({}), 'ready');
    assert.strictEqual(F.itemStatus({ status: 'laundry' }), 'laundry');
    assert.strictEqual(F.itemStatus({ status: 'archived' }), 'archived');
    assert.strictEqual(F.itemStatus({ status: 'nonsense' }), 'ready');
});
check('color families: a hex color is named by the closest family', () => {
    assert.strictEqual(F.colorFamily('#2a5fc0').name, 'Blue');
    assert.strictEqual(F.colorFamily('#1c2450').name, 'Navy');
    assert.strictEqual(F.colorFamily('#fafafa').name, 'White');
    assert.strictEqual(F.colorFamily('#000000').name, 'Black');
});
check('filters: occasion (main or also), color (main or other), status', () => {
    const shirt = { id: 'a', occasion: 'casual', alsoOccasions: ['work'], color: '#2f6fd0', otherColors: ['#f5f5f5'], tagged: true };
    const worn = new Set(['b']);
    assert(F.matchesClosetFilters(shirt, { occasion: 'work' }, worn));
    assert(!F.matchesClosetFilters(shirt, { occasion: 'formal' }, worn));
    assert(F.matchesClosetFilters(shirt, { color: 'White' }, worn), 'a second color counts');
    assert(!F.matchesClosetFilters(shirt, { color: 'Red' }, worn));
    assert(F.matchesClosetFilters(shirt, { status: 'never-worn' }, worn));
    assert(!F.matchesClosetFilters({ ...shirt, id: 'b' }, { status: 'never-worn' }, worn));
    assert(F.matchesClosetFilters({ ...shirt, tagged: false }, { status: 'needs-tagging' }, worn));
    assert(!F.matchesClosetFilters(shirt, { status: 'needs-tagging' }, worn));
    assert(F.matchesClosetFilters({ ...shirt, status: 'laundry' }, { status: 'laundry' }, worn));
    assert(F.matchesClosetFilters(shirt, {}, worn), 'no filters: everything shows');
});
check('outfit gaps: no bottom or shoes is only a hint; a dress covers the bottom', () => {
    assert.deepStrictEqual(F.outfitGaps([{ category: 'tops' }]), ['bottom', 'shoes']);
    assert.deepStrictEqual(F.outfitGaps([{ category: 'dresses' }, { category: 'shoes' }]), []);
    assert.deepStrictEqual(F.outfitGaps([{ category: 'tops' }, { category: 'bottoms' }]), ['shoes']);
    assert.deepStrictEqual(F.outfitGaps([]), []);
});
check('names are compared without case or spacing', () => {
    assert(F.sameOutfitName(' Casual  Friday', 'casual friday'));
    assert(!F.sameOutfitName('', ''));
    assert(!F.sameOutfitName('a', 'b'));
});
check('saving the editor writes only what changed (brand, size, price, notes, other occasions)', () => {
    assert.deepStrictEqual(F.carePatch({}, { brand: '', size: ' ', price: '', notes: '' }), {});
    assert.deepStrictEqual(F.carePatch({ brand: 'A' }, { brand: 'A', size: 'M' }), { size: 'M' });
    assert.deepStrictEqual(F.carePatch({ brand: 'A' }, { brand: '' }), { brand: null });
    assert.deepStrictEqual(F.alsoOccasionsPatch({}, [], 'casual'), {});
    assert.deepStrictEqual(F.alsoOccasionsPatch({}, ['work', 'casual'], 'casual'), { alsoOccasions: ['work'] });
    assert.deepStrictEqual(F.alsoOccasionsPatch({ alsoOccasions: ['work'] }, ['work'], 'casual'), {});
});

const html = read('index.html'), closet = read('js/closet.js'), suggest = read('js/outfit-suggest.js');
check('the page has the new filters, the saved outfit window, the editor fields and one builder name', () => {
    ['occasion-filter', 'color-filter', 'status-filter', 'outfit-modal', 'modal-status', 'modal-brand', 'modal-size', 'modal-price', 'modal-notes', 'replace-photo-btn', 'remove-photo-btn', 'duplicate-item-btn', 'detail-duplicate-btn', 'modal-color-swatches', 'modal-also-occasions', 'build-save-hint'].forEach(id => assert(html.includes('id="' + id + '"'), id));
    assert(!/Build from pieces|>Building an outfit</.test(html));
    assert(/<script src="js\/closet-filters\.js"><\/script>/.test(html) && /js\/closet-filters\.js/.test(read('sw.js')));
});
check('Save outfit is disabled until there is a piece and a name; a repeated name only warns', () => {
    assert(/btn\.disabled = n === 0 \|\| !name/.test(closet));
    assert(/You already have an outfit called/.test(closet));
    assert(/Another outfit has this name/.test(closet));
});
check('Help me choose and the Planner leave out archived pieces (and the laundry for Help me choose)', () => {
    assert(/i\.status !== 'archived' && i\.status !== 'laundry'/.test(suggest));
    assert(/i\.status !== 'archived'/.test(read('js/calendar.js')));
});
check('saved outfit cards open their window; deleting still asks first', () => {
    assert(/openOutfitModal\(outfit\.id\)/.test(closet));
    assert(/This saved outfit will be deleted\. Your clothing pieces and any days you already planned with it are not affected\./.test(closet));
});

done();
