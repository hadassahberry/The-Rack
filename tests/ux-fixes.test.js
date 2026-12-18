// The UX fix list (sign-in mode, first-run wording, empty-closet buttons, calendar notes, trip and settings fields, the starter form,
// the drawings, one vocabulary, Closet search/sort/filter recovery, the piece detail view, section addresses).
// Plain Node, no packages: node tests/ux-fixes.test.js
const { check, done, assert, read, loadScript, vm } = require('./_harness');
const html = read('index.html');
const idsInPage = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
const S = require('../js/starter-closet.js');
const { pieceHistory, wornSentence, shortDate } = require('../js/piece-detail.js');
const { isCameraFilename, nameFromFilename } = require('../js/item-name.js');
const { tabForHash, hashForTab, TAB_ROUTES } = require('../js/navigation.js');

// Runs the named top-level functions (or one-line consts) of a classic script in a sandbox, for scripts that can't load whole.
function extract(file, names, globals = {}) {
    const src = read(file);
    const parts = names.map(n => {
        const m = new RegExp('^(async )?function ' + n + '\\b|^const ' + n + '\\b', 'm').exec(src);
        assert(m, n + ' is in ' + file);
        if (m[0].startsWith('const')) return src.slice(m.index, src.indexOf(';\n', m.index) + 1);
        let i = src.indexOf('{', src.indexOf(')', m.index)), depth = 0;       // the body: from its first { to the matching }
        for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) break; }
        return src.slice(m.index, i + 1);
    });
    const sb = vm.createContext({ console, ...globals });
    vm.runInContext(parts.join('\n') + '\n;' + names.map(n => 'this.' + n + ' = ' + n + ';').join(''), sb);
    return sb;
}

// ================= 1. sign in / create account =================
const auth = loadScript('js/auth.js', { window: {}, document: { addEventListener() {}, getElementById() { return null; } }, sessionStorage: { getItem() { return null; }, removeItem() {} }, location: { reload() {} } }, ['authInputProblem', 'AUTH_MODES', 'MIN_PASSWORD_LENGTH']);
check('creating an account: a short password is caught before anything is sent, with the rule in the message', () => {
    assert.strictEqual(auth.MIN_PASSWORD_LENGTH, 6);
    assert.strictEqual(auth.authInputProblem('a@b.co', 'abc', { minPassword: 6 }), 'Choose a password with at least 6 characters.');
    assert.strictEqual(auth.authInputProblem('a@b.co', 'abcdef', { minPassword: 6 }), '');
    assert.strictEqual(auth.authInputProblem('', 'abc', { minPassword: 6 }), 'Enter your email.', 'the email problem comes first');
});
check('signing in never applies the length rule (an existing password is whatever it is)', () => {
    assert.strictEqual(auth.authInputProblem('a@b.co', 'x'), '');
});
check('the card has two modes with their own words, and the page has the controls for them', () => {
    assert.deepStrictEqual(Object.keys(auth.AUTH_MODES).sort(), ['signin', 'signup']);
    assert(/Create/i.test(auth.AUTH_MODES.signup.subtitle) && /Sign in/i.test(auth.AUTH_MODES.signin.subtitle));
    assert.strictEqual(auth.AUTH_MODES.signup.autocomplete, 'new-password');
    for (const id of ['auth-mode-signin', 'auth-mode-signup', 'auth-password-hint', 'auth-show-password', 'auth-switch-btn']) assert(idsInPage.has(id), id);
    assert(/id="auth-password-hint"[^>]*>Use at least 6 characters\./.test(html));
    assert(/id="auth-signup-btn" class="primary-btn hidden"/.test(html), 'Create account is the main button in its own mode');
});

// ================= 2/3. first run =================
check('the three first-run choices say which are kept and which are temporary, and there is a visible close', () => {
    const modal = html.slice(html.indexOf('id="first-run-modal"'), html.indexOf('id="first-run-starter"'));
    assert(/Yours to keep/.test(modal) && /Temporary/.test(modal));
    assert(/id="first-run-x-btn"[^>]*aria-label="Close and skip for now"/.test(modal));
    assert(/labeled Demo, left out of your wear stats/.test(modal));
    assert(/Real pieces you can edit/.test(modal));
});
check('the Help button says "Help" in words', () => {
    assert(/<span class="help-btn-text">Help<\/span>/.test(html));
});
check('an empty account is sent to the Closet (unless a section was chosen), and Skip works from the corner x', () => {
    const fr = read('js/first-run.js');
    assert(/RackNav\.untouched\(\)\) RackNav\.show\('closet-view', \{ replace: true \}\)/.test(fr));
    assert(/\$\('first-run-x-btn'\)\.addEventListener\('click', requestClose\)/.test(fr));
});

// ================= 4. never a dead end =================
check('an empty day, the piece list and Help me choose each offer Add clothes and Build a starter closet', () => {
    const closet = read('js/closet.js'), cal = read('js/calendar.js'), hc = read('js/help-choose.js');
    assert(/function emptyClosetActions\(/.test(closet) && /'Add clothes'/.test(closet) && /'Build a starter closet'/.test(closet));
    assert((cal.match(/emptyClosetActions\(closePlanningPopup\)/g) || []).length === 2, 'day list and piece list');
    assert(/emptyClosetActions\(/.test(hc));
});
check('calendar days show a + and say they can be pressed', () => {
    assert(/class="cell-add"/.test(read('js/calendar.js')));
    assert(/Click a day to plan\./.test(html));
});

// ================= 5. what the numbers are based on =================
const describe = extract('js/calendar.js', ['describeCalendarDefaults', 'formatLocationLabel']);
check('the calendar says which unit, which calendars and which city its numbers come from', () => {
    const ny = { city: 'New York', region: 'NY', source: 'default' };
    const t = describe.describeCalendarDefaults({ weatherEnabled: true, hebrewCalendarEnabled: true, publicHolidays: false }, ny, 'F');
    assert(/°F/.test(t) && /candle/.test(t) && /New York, NY/.test(t) && /default: set yours in Settings/.test(t));
    const chosen = describe.describeCalendarDefaults({ weatherEnabled: true, hebrewCalendarEnabled: false }, { city: 'Leeds', region: 'England', source: 'manual' }, 'C');
    assert(/°C/.test(chosen) && !/candle/.test(chosen) && !/default/.test(chosen));
    assert.strictEqual(describe.describeCalendarDefaults({ weatherEnabled: false, hebrewCalendarEnabled: false }, ny, 'F'), '', 'nothing depends on the place');
});

// ================= 6. settings and trips =================
check('settings: a Save city button, suggestions, and the greyed-out Easter choice explains itself', () => {
    for (const id of ['city-search-btn', 'city-suggest-list', 'city-help', 'row-christian-style']) assert(idsInPage.has(id), id);
    const settings = read('js/settings.js');
    assert(/show\('row-christian-style', on\('pref-christian'\)\)/.test(settings), 'Easter dates stay hidden until Christian holidays are on');
    assert(/Location\.suggestCities\(q\)/.test(settings));
    assert(/async suggestCities\(/.test(read('js/geolocation.js')));
});
check('trips: each message sits under its own field, and places appear as you type', () => {
    for (const id of ['trip-error-destination', 'trip-error-start', 'trip-error-end', 'trip-error-dates']) assert(idsInPage.has(id), id);
    const trips = read('js/trips.js');
    assert(/showFieldErrors\(verdict\.errors\)/.test(trips));
    assert(!/showErrors\(verdict\.messages\)/.test(trips), 'no longer one grouped box');
    assert(/destTimer = setTimeout/.test(trips));
});

// ================= 7. add without a photo =================
check('the Add clothes menu has Add without a photo, which opens the starter form', () => {
    assert(/id="menu-nophoto-btn"[^>]*>Add without a photo</.test(html));
    assert(/menu-nophoto-btn'\)\.addEventListener\('click'[\s\S]{0,120}FirstRun\.start\('starter', \{ menu: true \}\)/.test(read('js/closet.js')));
});

// ================= 8. starter form =================
const row = (category, color, extra = {}) => ({ category, color, name: '', occasion: 'casual', photo: null, ...extra });
check('starter pieces save the season and pattern that were shown (defaults all-season and solid), and fall back to them', () => {
    const [a, b, c] = S.makeStarterItems([row('tops', '#222222', { season: 'winter', pattern: 'striped' }), row('shoes', '#f5f5f5'), row('tops', '#222222', { season: 'monsoon', pattern: 'sparkly' })]);
    assert.deepStrictEqual([a.season, a.pattern], ['winter', 'striped']);
    assert.deepStrictEqual([b.season, b.pattern], ['all-season', 'solid']);
    assert.deepStrictEqual([c.season, c.pattern], ['all-season', 'solid'], 'unknown values never get saved');
});
check('the form marks what is required, shows its defaults, and puts a color problem at the piece', () => {
    const fr = read('js/first-run.js');
    assert(/required-mark/.test(fr) && /starter-row-error/.test(fr) && /has-error/.test(fr));
    assert(/season: 'all-season', pattern: 'solid'/.test(fr), 'new rows start on the defaults that are shown');
    assert(/<span class="required-mark">\*<\/span> needed/.test(html));
    const step = html.slice(html.indexOf('id="first-run-starter"'), html.indexOf('id="first-run-ready"'));
    assert(step.indexOf('first-run-message') < step.indexOf('id="starter-rows"'), 'the message is above the long form, not below it');
});

// ================= 9. drawings in the piece's color =================
const decode = (uri) => decodeURIComponent(uri.slice(uri.indexOf(',') + 1));
check('the drawing is filled with the chosen color (white shoes are white, not a blue sneaker), plus an edge so pale colors show', () => {
    const svg = decode(S.placeholderImage({ category: 'shoes', color: '#f5f5f5' }));
    assert(/<feFlood flood-color="#f5f5f5"\/>/.test(svg) && /filter="url\(#c\)"/.test(svg) && /feMorphology/.test(svg));
    assert(/<feFlood flood-color="#7b5233"\/>/.test(decode(S.placeholderImage({ category: 'outerwear', color: '#7b5233' }))));
    assert(!/<script|onload|href=/i.test(svg));
});

// ================= 10. one vocabulary =================
check('the button the instructions name exists: New saved outfit (no "Build from pieces" anywhere)', () => {
    assert(!/Build from pieces/.test(html + read('js/closet.js') + read('js/calendar.js') + read('js/help-content.js') + read('js/tour.js')));
    assert((html.match(/>New saved outfit</g) || []).length === 1 && (html.match(/>New outfit</g) || []).length === 1, 'one New outfit button (the duplicate is gone) and the builder heading');
    assert(/Make a saved outfit in the Closet/.test(read('js/calendar.js')), 'the empty saved-outfits note offers the button that makes one');
    assert(/make.textContent = 'New outfit'/.test(read('js/closet.js')));
});
check('the day window says what Mark as worn affects, and the save label says what was saved', () => {
    assert(/id="worn-explainer"[^>]*>[\s\S]*Mark worn to update stats/.test(html));
    const cal = read('js/calendar.js');
    assert(/Adds this outfit to your Wear stats/.test(cal));
    assert(/PLAN_SAVE_LABELS = \{[^}]*'✓ Plan saved'/.test(cal));
});
check('save-status labels can be overridden without touching the defaults', () => {
    const { createSaveStatusView } = loadScript('js/save-state.js', { window: undefined, document: undefined }, ['createSaveStatusView']);
    assert.strictEqual(typeof createSaveStatusView, 'function');
    const src = read('js/save-state.js');
    assert(/labels = \{\} \} = \{\}\) \{\s*const TEXT = \{ \.\.\.SAVE_TEXT, \.\.\.labels \}/.test(src));
    assert(/saved: 'Saved'/.test(src), 'the default is unchanged');
});

// ================= 11. Help me choose =================
check('Help me choose states its assumptions up front, explains Different ideas, and is styled as an active button', () => {
    const hc = read('js/help-choose.js');
    assert(/'no activity set'/.test(hc), 'one "Based on" line carries the assumptions');
    assert(!/function assumptionText\(/.test(hc) && /Nothing changes your plan until you press Use this outfit/.test(hc));
    assert(/\.help-choose-btn \{ background: var\(--surface\); color: var\(--primary\); border: 2px solid var\(--primary\)/.test(read('css/components.css')));
    assert(/Help me choose for today/.test(html), 'the first-run button says which day it opens');
});

// ================= 12. Closet find / count / sort =================
const find = extract('js/closet.js', ['searchWords', 'searchPieces', 'sortPieces'], { HEAD_TO_TOE: ['outerwear', 'tops', 'dresses', 'bottoms', 'shoes', 'accessories'], starterColorName: S.starterColorName });
const closet = [
    { id: 'a', name: 'Navy top', category: 'tops', color: '#1f2a52', occasion: 'work', season: 'all-season' },
    { id: 'b', name: 'black pants', category: 'bottoms', color: '#222222', occasion: 'casual', season: 'winter' },
    { id: 'c', name: 'Camel coat', category: 'outerwear', color: '#d9c7a7', occasion: 'casual', season: 'winter' }
];
const ids = (l) => l.map(i => i.id).join('');
check('search matches every typed word against name, kind, occasion, season and color name (any case)', () => {
    assert.strictEqual(ids(find.searchPieces(closet, 'NAVY')), 'a');
    assert.strictEqual(ids(find.searchPieces(closet, 'winter casual')), 'bc');
    assert.strictEqual(ids(find.searchPieces(closet, 'black')), 'b', 'by color name too');
    assert.strictEqual(ids(find.searchPieces(closet, 'tops')), 'a');
    assert.strictEqual(ids(find.searchPieces(closet, '   ')), 'abc', 'blank search shows everything');
    assert.strictEqual(ids(find.searchPieces(closet, 'zzz')), '');
});
check('sorting never changes the saved order, and "head to toe" puts a coat before a top before pants', () => {
    assert.strictEqual(ids(find.sortPieces(closet, 'name')), 'bca');
    assert.strictEqual(ids(find.sortPieces(closet, 'category')), 'cab');
    assert.strictEqual(ids(find.sortPieces(closet, 'default')), 'abc');
    assert.strictEqual(ids(closet), 'abc');
});
check('no near-duplicate filter labels, and a filtered-empty Closet offers Clear filters and Add clothes', () => {
    assert(/<option value="all">Any season<\/option>/.test(html) && /All-season only/.test(html) && !/Show every season/.test(html) && (html.match(/id="season-filter"/g) || []).length === 1, 'one season filter, inside Filters');
    assert(/data-category="all">All pieces</.test(html));
    ['closet-search', 'closet-sort', 'closet-count'].forEach(id => assert(idsInPage.has(id), id));
    const c = read('js/closet.js');
    assert(/closet-filtered-empty/.test(c) && /'Clear filters'/.test(c) && /'Add clothes'/.test(c));
    assert(!/No items match this filter/.test(c));
    assert(!/\btap(ping)? a piece\b/i.test(read('js/tour.js')), 'no "tap" wording on desktop');
});

// ================= 13. the piece detail view =================
check('wear history counts only outfits marked as worn, newest first, and planned means today or later and not worn', () => {
    const schedule = {
        '2026-12-01': [{ itemIds: ['x', 'y'], worn: true, label: 'Work' }],
        '2026-12-05': [{ itemIds: ['x'], worn: false }],            // planned in the past, never worn: neither
        '2026-12-10': [{ itemIds: ['x'], worn: true }],
        '2026-12-20': [{ itemIds: ['x'], worn: false, label: 'Wedding' }],
        '2026-12-21': [{ itemIds: ['z'] }]
    };
    const saved = [{ name: 'Shabbos', itemIds: ['x', 'q'] }, { name: 'Other', itemIds: ['q'] }];
    const h = pieceHistory({ itemId: 'x', schedule, saved, todayKey: '2026-12-16' });
    assert.strictEqual(h.wornCount, 2);
    assert.strictEqual(h.lastWorn, '2026-12-10');
    assert.deepStrictEqual(h.recentWorn.map(w => w.date), ['2026-12-10', '2026-12-01']);
    assert.strictEqual(h.plannedCount, 1);
    assert.strictEqual(h.nextPlanned[0].label, 'Wedding');
    assert.deepStrictEqual(h.savedOutfits, ['Shabbos']);
    assert.strictEqual(pieceHistory({ itemId: 'nope', schedule, saved, todayKey: '2026-12-16' }).wornCount, 0);
});
check('the wear sentence says so plainly, with and without history', () => {
    assert.strictEqual(wornSentence({ wornCount: 0 }), 'Not marked as worn yet. Only outfits you mark as worn count.');
    assert.strictEqual(wornSentence({ wornCount: 1, lastWorn: '2026-12-10' }), 'Worn once. Last worn ' + shortDate('2026-12-10') + '.');
    assert(/^Worn 3 times\./.test(wornSentence({ wornCount: 3, lastWorn: '2026-12-10' })));
});
check('a card opens the read-only details first; Edit and Delete are there; Save and Cancel stay in reach; drawings have no zoom', () => {
    const c = read('js/closet.js');
    assert(/item\.tagged \? openDetailModal\(item\.id\) : openEditModal\(item\.id\)/.test(c), 'saved pieces show details first; a new piece goes straight to tagging');
    assert(/card\.addEventListener\('click', openIt\)/.test(c));
    for (const id of ['detail-modal', 'detail-edit-btn', 'detail-delete-btn', 'detail-worn', 'detail-used']) assert(idsInPage.has(id), id);
    assert(/openEditModal\(id\)/.test(c.slice(c.indexOf("'detail-edit-btn'"), c.indexOf("'detail-edit-btn'") + 200)));
    assert(/#edit-modal \.modal-content > \.modal-actions \{ position: sticky; bottom: 0/.test(read('css/components.css')));
    assert(/item\.noPhoto === true/.test(c) && /crop-controls'\)\.classList\.toggle\('hidden', isDrawing\)/.test(c));
    assert(/deletePiece\(detailItemId, 'detail'\)/.test(c) && /async function deletePiece\(id, from\)/.test(c));
});

// ================= 14. orphan signals =================
check('trash and close icons have words or tooltips, the help "?" has the word Help, and the month keeps its row height', () => {
    const cal = read('js/calendar.js'), css = read('css/components.css');
    assert(/remove\.title = 'Remove this outfit from this day'/.test(cal) && /remove\.textContent = 'Remove'/.test(cal));
    assert(/x\.title = 'Remove from this outfit'/.test(cal));
    assert(/\.month-grid\.view-month \{ --stack: max\(96px, 100cqw\)/.test(css), "a planned outfit no longer stretches its month row on a small screen; on a wide one the photos follow the day");
});

// ================= 15. addresses =================
check('every section has an address, unknown addresses mean the Planner, and the buttons are what changes it', () => {
    assert.deepStrictEqual(Object.keys(TAB_ROUTES).sort(), ['analytics-view', 'calendar-view', 'closet-view', 'settings-view', 'trips-view']);
    assert.strictEqual(tabForHash('#closet'), 'closet-view');
    assert.strictEqual(tabForHash('#stats'), 'analytics-view');
    assert.strictEqual(tabForHash('#/Trips'), 'trips-view', 'case and a slash do not matter');
    assert.strictEqual(tabForHash(''), 'calendar-view');
    assert.strictEqual(tabForHash('#nonsense'), 'calendar-view');
    for (const tab of Object.keys(TAB_ROUTES)) assert.strictEqual(tabForHash(hashForTab(tab)), tab, tab + ' round-trips');
    const nav = read('js/navigation.js');
    assert(/addEventListener\('hashchange', followAddress\)/.test(nav) && /history\.replaceState/.test(nav));
    for (const b of html.match(/class="nav-btn[^"]*" data-tab="[^"]+"/g)) assert(Object.keys(TAB_ROUTES).includes(b.match(/data-tab="([^"]+)"/)[1]), b);
});

// ================= Photo upload =================
check('camera and messenger file names are not kept as the piece\'s name; real words are', () => {
    for (const n of ['IMG_4021.jpg', 'IMG_20250101_093000.JPG', 'PXL_20250101_093000123.jpg', 'DSC01234.jpg', 'image.png', 'image (3).png', 'Photo 2025-01-01.jpg', 'WhatsApp Image 2025-01-01 at 9.30.00 AM.jpeg', '20250101_093000.jpg', '1700000000.jpg', 'Screenshot_2025.png', 'New piece.jpg'.replace('New piece', '123456')])
        assert.strictEqual(isCameraFilename(n), true, n);
    for (const n of ['navy_skirt.jpg', 'Black dress.png', 'photo of my coat.jpg', 'image_shirt.jpg', 'Zara-blazer.webp', 'pxl-top.png', ''])
        assert.strictEqual(isCameraFilename(n), false, n);
    assert.strictEqual(nameFromFilename('navy_skirt.jpg'), 'Navy Skirt', 'the normal rule is unchanged');
});
const up = extract('js/closet.js', ['uploadStatusText']);
check('after adding photos the note says how many were added, what that means, and which could not be read', () => {
    const one = up.uploadStatusText({ added: 1, failed: [], waiting: 0 });
    assert(/Added your photo as a new piece\./.test(one) && /needs tagging/.test(one) && /kind, season and occasion/.test(one));
    const many = up.uploadStatusText({ added: 3, failed: ['a.heic', 'b.heic'], waiting: 0 });
    assert(/Added 3 photos as new pieces\./.test(many) && /Couldn’t read 2 photos: a\.heic, b\.heic/.test(many) && /JPG or PNG/.test(many));
    assert(/Couldn’t read this photo: x\.heic/.test(up.uploadStatusText({ added: 0, failed: ['x.heic'], waiting: 0 })));
    assert(/waiting for the connection/.test(up.uploadStatusText({ added: 1, failed: [], waiting: 1 })));
    assert.strictEqual(up.uploadStatusText({}), '');
});
check('a failed photo is reported (never only logged), the tagging window counts "2 of 5" and a saved piece moves on', () => {
    const c = read('js/closet.js');
    assert(/result\.failed\.push\(file\.name/.test(c) && /showUploadStatus\(result\)/.test(c));
    assert(/Tag this piece/.test(c) && /Save and tag next/.test(c) && /tagRun\.done\+\+/.test(c));
    for (const id of ['upload-status', 'upload-tag-btn', 'edit-tag-lead']) assert(idsInPage.has(id), id);
    assert(/Upload photos</.test(html));
});

// ================= Empty screens =================
check('every empty screen says what it is and offers the action that fills it', () => {
    const c = read('js/closet.js'), a = read('js/analytics.js'), cal = read('js/calendar.js');
    // Trips
    assert(/id="trips-empty"[^>]*class="empty-state"/.test(html) && /id="trips-empty-add-btn"[^>]*>Add trip/.test(html));
    assert(/trips-empty-add-btn/.test(read('js/trips.js')));
    // Wear stats: with and without pieces
    assert(/Nothing to count yet/.test(a) && /emptyClosetActions/.test(a) && /No wears counted yet/.test(a) && /Open Planner/.test(a) && /Mark an outfit as worn/.test(a));
    // Saved outfits (Closet list and Planner)
    assert(/No saved outfits yet/.test(c) && /New outfit/.test(c) && /setBuildMode\(true\)/.test(c));
    assert(/Make a saved outfit in the Closet/.test(cal));
    // Each Closet kind explains itself and offers a button named for it
    for (const k of ['tops', 'bottoms', 'outerwear', 'shoes', 'dresses', 'accessories']) assert(new RegExp(k + ': \\{ one: ').test(c), k);
    assert(c.includes('Add ${about.one}') && c.includes('pendingUploadCategory = activeCategory') && c.includes("guessed || chosenKind || 'tops'"));
});

// ================= Phone size and accessibility =================
check('text colors meet the 4.5:1 contrast the guidelines ask for', () => {
    const v = read('css/variables.css');
    const hex = (name) => (v.match(new RegExp('--' + name + ':\\s*(#[0-9a-fA-F]{6})')) || [])[1];
    const lum = (h) => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const bg = hex('bg-main') || '#f7ece5';
    for (const name of ['text-muted', 'accent-pink', 'primary']) {
        assert(hex(name), name + ' is a plain hex color');
        assert(ratio(hex(name), '#ffffff') >= 4.5, name + ' on white: ' + ratio(hex(name), '#ffffff').toFixed(2));
        assert(ratio(hex(name), bg) >= 4.5, name + ' on the page: ' + ratio(hex(name), bg).toFixed(2));
    }
});
check('keyboard focus is visible everywhere, and on phones every control is at least 44px', () => {
    const css = read('css/components.css');
    assert(/(^|\n):focus-visible \{ outline: 3px solid var\(--primary\)/.test(css));
    const phone = css.slice(css.indexOf('Phones: every control is at least 44px'));
    for (const sel of ['.primary-btn', '.secondary-btn', '.tab-btn', '.modal-close-btn', '.nav-btn', '.closet-search', '#prev-month-btn']) assert(phone.includes(sel), sel);
    assert(/min-height: 44px/.test(phone));
    assert(/max-height: 92dvh/.test(css) && /overscroll-behavior: contain/.test(css), 'popups fit the visible window on phones and do not scroll the page behind them');
});
check('every control without visible text has a name for screen readers', () => {
    for (const id of ['item-upload', 'item-camera', 'link-import-file']) assert(new RegExp('id="' + id + '" aria-label="[^"]+"').test(html), id);
    assert(/aria-label="Close"|aria-label="Close[^"]*"/.test(html));
});

done();
