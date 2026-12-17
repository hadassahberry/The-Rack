// Trip countdown and years, the packing list text, and the "other things to pack" (js/trip-logic.js, js/trips.js).
const { check, done, assert, read } = require('./_harness');
const T = require('../js/trip-logic.js');

check('countdown says how far off a trip is', () => {
    assert.strictEqual(T.tripCountdown('2026-12-21', '2026-12-24', '2026-12-17'), 'in 4 days');
    assert.strictEqual(T.tripCountdown('2026-12-18', '2026-12-24', '2026-12-17'), 'tomorrow');
    assert.strictEqual(T.tripCountdown('2026-12-17', '2026-12-24', '2026-12-17'), 'starts today');
    assert.strictEqual(T.tripCountdown('2026-12-15', '2026-12-19', '2026-12-17'), 'on now (day 3 of 5)');
    assert.strictEqual(T.tripCountdown('2026-12-10', '2026-12-16', '2026-12-17'), 'ended yesterday');
    assert.strictEqual(T.tripCountdown('2026-12-01', '2026-12-10', '2026-12-17'), 'ended 7 days ago');
});
check('trip dates always carry the year', () => {
    assert.strictEqual(T.tripRangeWithYear('2026-11-24', '2026-11-27'), 'Nov 24, 2026 to Nov 27, 2026');
    assert.strictEqual(T.tripRangeWithYear('2026-12-31', '2027-01-02'), 'Dec 31, 2026 to Jan 2, 2027');
    assert.strictEqual(T.tripRangeWithYear('2026-11-24', '2026-11-24'), 'Nov 24, 2026');
});
check('extra items are cleaned: a name, 1 to 99', () => {
    assert.deepStrictEqual(T.cleanTripExtras([{ id: 'a', name: ' Socks ', qty: 3 }, { id: 'b', name: '', qty: 1 }, { id: 'c', name: 'Charger', qty: 500 }, { name: 'no id' }, { id: 'd', name: 'Hat', qty: 'x' }]),
        [{ id: 'a', name: 'Socks', qty: 3 }, { id: 'c', name: 'Charger', qty: 99 }, { id: 'd', name: 'Hat', qty: 1 }]);
    assert.deepStrictEqual(T.cleanTripExtras(null), []);
    const t = T.normalizeTrip('t', { destination: { name: 'Paris', label: 'Paris, France', latitude: 1, longitude: 2 }, start: '2026-11-24', end: '2026-11-25', extras: [{ id: 'a', name: 'Socks', qty: 2 }] });
    assert.deepStrictEqual(t.extras, [{ id: 'a', name: 'Socks', qty: 2 }]);
});
check('the packing list text lists pieces with their ticks, then the other things with counts', () => {
    const txt = T.packingListText({ title: 'Paris', place: 'Paris, France', range: 'Nov 24, 2026 to Nov 27, 2026', categoryLabels: { tops: 'Tops' },
        groups: [{ category: 'tops', items: [{ name: 'Navy top', checked: true }, { name: 'White tee', checked: false }] }],
        extras: [{ name: 'Socks', qty: 3, checked: false }, { name: 'Charger', qty: 1, checked: true }] });
    assert(txt.startsWith('Packing list: Paris\nParis, France · Nov 24, 2026 to Nov 27, 2026\n'));
    assert(/Tops\n  \[x\] Navy top\n  \[ \] White tee/.test(txt));
    assert(/Other things\n  \[ \] 3 × Socks\n  \[x\] Charger/.test(txt));
    assert(/Nothing to pack yet/.test(T.packingListText({ title: 'x' })));
});
check('the page wires back-to-trip, print, share and the extras form', () => {
    const html = read('index.html'), trips = read('js/trips.js');
    ['trip-back-btn', 'planning-trip-back', 'trip-extra-form', 'trip-print-btn', 'trip-share-btn'].forEach(id => assert(html.includes('id="' + id + '"'), id));
    assert(/Store\.setTripExtras\(trip\.id, extras\)/.test(trips) && /function backToTrip/.test(trips));
    assert(/body\.print-pack/.test(read('css/components.css')));
});

done();
