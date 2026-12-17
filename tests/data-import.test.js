// Import (js/data-import.js), the undo toast (js/toast.js) and the sign-in / account bits of the Settings batch.
const { check, done, assert, read } = require('./_harness');
const { planImport } = require('../js/data-import.js');

const file = {
    app: 'The Rack',
    closet: [{ id: 'a', name: 'Navy top', category: 'tops' }, { id: 'b', name: 'Jeans', category: 'bottoms' }, { id: 'bad' }],
    savedOutfits: [{ id: 's1', name: 'Casual', itemIds: ['a', 'b'] }, { id: 's2', name: 'Gone', itemIds: ['zzz'] }],
    schedule: { '2026-12-20': [{ id: 'o1', label: '', itemIds: ['a'] }, { id: 'o2', label: '', itemIds: ['q'] }], 'nope': [{ id: 'o3', itemIds: ['a'] }] },
    trips: [{ id: 't1' }, { id: 't2' }]
};

check('import only accepts a Rack export, and says so otherwise', () => {
    assert.strictEqual(planImport(null, {}).ok, false);
    assert.strictEqual(planImport({ app: 'Other' }, {}).ok, false);
    assert.strictEqual(planImport([], {}).ok, false);
});
check('import adds what is new and skips what is here or unusable', () => {
    const p = planImport(file, { closet: [{ id: 'b' }], savedOutfits: [], schedule: { '2026-12-20': [{ id: 'mine', itemIds: ['b'] }] }, trips: [{ id: 't2' }] });
    assert(p.ok);
    assert.deepStrictEqual(p.closet.map(i => i.id), ['a'], 'b is already here; the one without a name is dropped');
    assert.deepStrictEqual(p.savedOutfits.map(o => o.id), ['s1'], 's2 has no piece left');
    assert.deepStrictEqual(p.savedOutfits[0].itemIds, ['a', 'b']);
    assert.deepStrictEqual(p.days['2026-12-20'].map(o => o.id), ['mine', 'o1'], 'the day keeps its own outfit and gains the new one');
    assert(!p.days.nope, 'a bad date is ignored');
    assert.deepStrictEqual(p.trips.map(t => t.id), ['t1']);
    assert.deepStrictEqual(p.counts, { pieces: 1, savedOutfits: 1, plannedOutfits: 1, plannedDays: 1, trips: 1 });
});
check('importing the same file twice adds nothing the second time', () => {
    const now = { closet: file.closet.slice(0, 2), savedOutfits: [file.savedOutfits[0]], schedule: { '2026-12-20': [file.schedule['2026-12-20'][0]] }, trips: file.trips };
    const p = planImport(file, now);
    assert.deepStrictEqual(p.counts, { pieces: 0, savedOutfits: 0, plannedOutfits: 0, plannedDays: 0, trips: 0 });
});

const html = read('index.html'), account = read('js/account.js'), auth = read('js/auth.js'), toast = read('js/toast.js');
check('sign-in has real labels, the last email is remembered on this device, and Forgot password is pointed to', () => {
    assert(/<label for="auth-email"/.test(html) && /<label for="auth-password"/.test(html));
    assert(!/id="auth-email"[^>]*placeholder/.test(html) && !/id="auth-password"[^>]*placeholder/.test(html));
    assert(/rack_last_email/.test(auth) && /Forgot password/.test(auth));
});
check('Delete my account stays off until a password is typed', () => {
    assert(/confirmBtn\.disabled = busy \|\| \(usesPassword && !passwordInput\.value\)/.test(account));
    assert(/class="danger-outline-btn" type="button">Delete account/.test(html) && /class="danger-outline-btn" type="button">Clear my closet/.test(html));
});
check('every deletion offers Undo for several seconds', () => {
    assert(/UNDO_TOAST_MS = 4000/.test(toast));
    assert(/showUndoToast\(`Deleted “\$\{item\.name\}”\.`/.test(read('js/closet.js')));
    assert(/showUndoToast\(`Deleted the saved outfit/.test(read('js/closet.js')));
    assert(/showUndoToast\(`Deleted the trip/.test(read('js/trips.js')));
    assert(/showUndoToast\('Outfit removed\.'/.test(read('js/calendar.js')));
    assert(/js\/toast\.js/.test(read('sw.js')) && /js\/data-import\.js/.test(read('sw.js')));
});

done();
