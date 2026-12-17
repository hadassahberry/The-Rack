const CATEGORIES = ['tops', 'bottoms', 'outerwear', 'shoes', 'dresses', 'accessories'];

// The picture to show for an item: the square the owner framed (js/photo-frame.js)
// if there is one, otherwise the whole photo. The edit popup always uses the
// original photo, so the framing can be changed any time.
function itemPhoto(item) {
    return item.thumb || item.image;
}

// Pieces of an outfit are always shown head to toe: a top above a bottom,
// shoes last. Only the display is sorted; the saved order never changes, and
// pieces of the same kind stay in the order they were added.
const HEAD_TO_TOE = ['outerwear', 'tops', 'dresses', 'bottoms', 'shoes', 'accessories'];
function sortHeadToToe(items) {
    const rank = (item) => {
        const i = HEAD_TO_TOE.indexOf(item.category);
        return i === -1 ? HEAD_TO_TOE.length : i;
    };
    return items.map((item, index) => ({ item, index }))
        .sort((a, b) => rank(a.item) - rank(b.item) || a.index - b.index)
        .map(entry => entry.item);
}

// Text from the user (item and outfit names) is escaped wherever it goes into HTML.
function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

let activeCategory = 'all';
let activeSeason = 'all';
let activeOccasion = 'all';
let activeColor = 'all';
let activeStatus = 'all';      // 'all' | 'needs-tagging' | 'never-worn' | 'laundry' | 'archived'
let activeSearch = '';          // the Closet's search box (a piece matches when every word is in its name, kind, occasion, season or color name)
let activeSort = 'default';     // 'default' | 'name' | 'category' | 'last-worn' | 'least-worn'
let closetMode = 'pieces';       // 'pieces' | 'outfits' (the Closet's switch)
let closetDensity = 'm';         // card size: 's' | 'm' | 'l'
let cardInfo = { lastWorn: false, wearCount: false, laundry: true };     // what a card says besides its name
let currentEditingItemId = null;
let editFromTagQueue = false;
let editSnapshot = null;          // the edit form as it was when opened, to tell if anything changed
let lastTaggedCategory = null;    // the category confirmed on the last item tagged this session (suggested for the next one, never saved by itself)
let editSaving = false;           // the open edit window's Save is waiting for the server
let editSession = 0;              // counts how many times the edit window has been opened, so a late answer can tell it is out of date
let editOtherColors = [];          // the other colors shown in the open edit window (besides the main color)
let colorsTouched = false;        // the owner added, changed or removed one themselves: the name no longer suggests any
let colorsFromName = false;       // the other colors shown right now are a suggestion made from the name
let patternTouched = false;       // the owner chose a pattern themselves in the open edit window: the name no longer suggests one
let patternFromName = false;      // the Pattern field currently shows a suggestion made from the name (not a saved or chosen value)
let editSaveStarted = false;      // Save was pressed in the open edit window (so its status line shows that save)

// ---- Saving feedback for item edits (js/save-state.js) ----
// Save waits for the server to confirm before the window closes. If that fails the window stays open with
// everything as typed and "Couldn’t save – try again"; if the connection is slow the window can be closed and
// the same line continues above the closet.
let closetSaveState = { status: 'idle', slow: false, failedCount: 0 };
let closetSaveViews = null;
const closetSaves = createSaveTracker({ onChange: (state) => { closetSaveState = state; renderClosetSaveStatus(); } });
warnBeforeLeavingWhileSaving(closetSaves);

function renderClosetSaveStatus() {
    if (!closetSaveViews) return;
    const modalOpen = !document.getElementById('edit-modal').classList.contains('hidden');
    closetSaveViews.modal.render(modalOpen && editSaveStarted ? closetSaveState : { status: 'idle' });
    closetSaveViews.page.render(modalOpen ? { status: 'idle' } : closetSaveState);
}
let outfitBuilderSelectedIds = [];
let outfitBuilderBusy = false;
let outfitBuilderEditingId = null;   // a saved outfit being changed: Save writes over it instead of adding another
let buildMode = false;            // "Build an outfit": tapping a card selects it instead of opening it

// Kept in sync by Firestore's live listeners (see initLiveData below) so
// render functions can stay synchronous and read from here instead of
// re-fetching after every mutation.
let liveCloset = [];
let closetLoaded = false;        // the closet's first answer from the server has arrived (an empty list before that means "not loaded", not "empty")
let liveSavedOutfits = [];

function compressImage(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (ev) => {
            const img = new Image();
            img.onload = () => {
                const maxDim = 500;
                let { width, height } = img;
                if (width > height && width > maxDim) {
                    height = Math.round(height * maxDim / width);
                    width = maxDim;
                } else if (height > maxDim) {
                    width = Math.round(width * maxDim / height);
                    height = maxDim;
                }
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                canvas.getContext('2d').drawImage(img, 0, 0, width, height);
                resolve(canvas.toDataURL('image/jpeg', 0.6));
            };
            img.onerror = () => reject(new Error('Could not read image'));
            img.src = ev.target.result;
        };
        reader.onerror = () => reject(new Error('Could not read file'));
        reader.readAsDataURL(file);
    });
}

// How long to wait for the server to confirm a new piece before moving on to the next photo. Offline, a save only finishes
// when the connection is back, and the pieces already show on screen, so the rest of the photos must not wait behind it.
const ADD_CONFIRM_WAIT_MS = 6000;

// What each kind of piece is, for the screen shown while that kind is empty, and the name of one of them for the button.
const CATEGORY_ABOUT = {
    tops: { one: 'a top', what: 'Tops are shirts, blouses, tees and sweaters.' },
    bottoms: { one: 'a bottom', what: 'Bottoms are pants, jeans, skirts and shorts.' },
    outerwear: { one: 'outerwear', what: 'Outerwear is jackets, coats, blazers and cardigans.' },
    shoes: { one: 'shoes', what: 'Shoes are sneakers, boots, heels, sandals and flats.' },
    dresses: { one: 'a dress', what: 'Dresses are dresses and jumpsuits: a whole outfit in one piece.' },
    accessories: { one: 'an accessory', what: 'Accessories are bags, belts, scarves, hats and jewelry.' }
};
// Set by the "Add a dress" button of an empty kind: the next photo picked is filed under that kind (cleared if the picker is cancelled).
let pendingUploadCategory = null;

// Adds the photos as new pieces (each "needs tagging"), then says what happened, in words: how many were added, which could
// not be read (never silent), and what to do next. Returns { added, failed: [file names], waiting }.
async function addImageFiles(files) {
    const list = [...files];
    const result = { added: 0, failed: [], waiting: 0 };
    const chosenKind = pendingUploadCategory; pendingUploadCategory = null;
    if (!list.length) return result;
    // Photos can be added from any tab; the new pieces appear in the Closet, so go there.
    const closetTab = document.querySelector('.nav-btn[data-tab="closet-view"]');
    if (closetTab && !closetTab.classList.contains('active')) closetTab.click();
    for (let n = 0; n < list.length; n++) {
        const file = list[n];
        if (list.length > 1) showUploadStatus({ busy: `Adding photo ${n + 1} of ${list.length}…` });
        else showUploadStatus({ busy: 'Adding your photo…' });
        try {
            const image = await compressImage(file);
            // The item's name comes from the file's name: extension removed, underscores turned into
            // spaces, Each Word Capitalized (js/item-name.js), and kept IN FULL. How much of it a card
            // shows is the card's business (it wraps and clamps, with a "Show full name" link); the
            // stored name is never shortened. 'Item' only when the file name leaves nothing.
            const fullName = isCameraFilename(file.name) ? 'New piece' : nameFromFilename(file.name);
            const color = await pickItemColor(fullName, image);
            // A guess from the name (e.g. "...skirt" -> bottoms), or the old default of tops when
            // the name gives nothing to go on. Either way the item stays "needs tagging": the
            // category counts as confirmed only when the owner saves it in the editor.
            const guessed = guessCategory(fullName);
            const saving = Store.addClosetItem({
                id: 'item_' + Date.now() + Math.random().toString(36).substr(2, 5),
                name: fullName,
                category: guessed || chosenKind || 'tops', occasion: 'casual', season: 'all-season',
                color, tagged: false,
                ...(guessed ? { categoryGuess: 'name' } : {}),
                image
            });
            saving.catch(err => console.error('Saving a new piece failed', err));
            const confirmed = await Promise.race([saving.then(() => true), new Promise(r => setTimeout(() => r(false), ADD_CONFIRM_WAIT_MS))]);
            result.added++;
            if (!confirmed) result.waiting++;
        } catch (err) {
            console.error('Failed to add item', err);
            result.failed.push(file.name || 'a photo');
        }
    }
    showUploadStatus(result);
    return result;
}

// The note above the pieces after photos were added. busy: a progress line; otherwise the result of addImageFiles.
function uploadStatusText({ added = 0, failed = [], waiting = 0 }) {
    const parts = [];
    if (added) parts.push(`Added ${added === 1 ? 'your photo' : added + ' photos'} as ${added === 1 ? 'a new piece' : 'new pieces'}. ${added === 1 ? 'It’s' : 'They’re'} marked “needs tagging”: pick the kind, season and occasion so Help me choose can use ${added === 1 ? 'it' : 'them'}.`);
    if (waiting) parts.push('Still waiting for the connection to save. Keep this page open until you’re back online.');
    if (failed.length) parts.push(`Couldn’t read ${failed.length === 1 ? 'this photo' : failed.length + ' photos'}: ${failed.slice(0, 3).join(', ')}${failed.length > 3 ? '…' : ''}. Try a JPG or PNG (on an iPhone, choose “Most Compatible” in Camera settings, or take the photo from here).`);
    return parts.join(' ');
}
function showUploadStatus(state) {
    const box = document.getElementById('upload-status');
    if (!box) return;
    const text = state.busy || uploadStatusText(state);
    box.classList.toggle('hidden', !text);
    box.classList.toggle('is-error', !state.busy && !!(state.failed && state.failed.length) && !state.added);
    document.getElementById('upload-status-text').textContent = text;
    document.getElementById('upload-tag-btn').classList.toggle('hidden', !!state.busy || !state.added);
    document.getElementById('upload-dismiss-btn').classList.toggle('hidden', !!state.busy);
}

// "Add clothes" and "Build a starter closet": the two ways forward, for any place that finds the closet empty (the
// Planner's day window, Help me choose). Both hand over to the first-run code, which takes the person to the Closet
// (Add clothes: opens its menu) or opens the starter form. beforeGo runs first (a day window closes itself).
function emptyClosetActions(beforeGo) {
    const row = document.createElement('div');
    row.className = 'empty-actions';
    [['photos', 'Add clothes', 'primary-btn'], ['starter', 'Build a starter closet', 'secondary-btn']].forEach(([kind, label, cls]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = cls;
        b.textContent = label;
        b.addEventListener('click', () => {
            if (beforeGo) beforeGo();
            if (typeof FirstRun !== 'undefined') FirstRun.start(kind);
        });
        row.appendChild(b);
    });
    return row;
}

// Closes a popup when the dark backdrop itself is clicked. Requires the press
// to start AND end on the backdrop, so selecting text inside the popup and
// releasing the mouse outside it doesn't close it by accident.
function closeOnBackdrop(modalEl, closeFn) {
    let pressedOnBackdrop = false;
    modalEl.addEventListener('mousedown', (e) => { pressedOnBackdrop = e.target === modalEl; });
    modalEl.addEventListener('click', (e) => {
        if (pressedOnBackdrop && e.target === modalEl) closeFn();
        pressedOnBackdrop = false;
    });
}

// --- In-page webcam capture (laptops/desktops) ---

let webcamStream = null;

async function openWebcam() {
    const modal = document.getElementById('camera-modal');
    const video = document.getElementById('camera-video');
    const error = document.getElementById('camera-error');
    const captureBtn = document.getElementById('camera-capture-btn');
    error.classList.add('hidden');
    captureBtn.disabled = true;
    modal.classList.remove('hidden');
    // Cancel has focus first (Capture is off until the camera is ready); the page behind is blocked,
    // and closing returns focus to "+ Add clothes" (the menu item that opened this is gone by then).
    ModalDialogs.open(modal, {
        initialFocus: document.getElementById('camera-cancel-btn'),
        returnTo: () => document.getElementById('add-clothes-btn')
    });

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showCameraError('Your browser doesn\'t support camera access here.');
        return;
    }
    try {
        webcamStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'environment', width: { ideal: 1280 } },
            audio: false
        });
        video.srcObject = webcamStream;
        captureBtn.disabled = false;
    } catch (err) {
        const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
        const missing = err && (err.name === 'NotFoundError' || err.name === 'OverconstrainedError');
        showCameraError(denied
            ? 'Camera access was blocked. Allow the camera for this site in your browser\'s address bar, then try again.'
            : missing ? 'No camera was found on this device.'
            : 'Couldn\'t start the camera. Make sure no other app is using it.');
    }
}

// On a computer with no camera (or a page that may not use one) "Take a photo" would only lead to an error: leave it out.
// Phones and tablets keep it: their camera app does the work, and the page can't see it.
function hideTakePhotoWithoutCamera() {
    const btn = document.getElementById('menu-camera-btn');
    if (!btn || window.matchMedia('(pointer: coarse)').matches) return;
    const check = async () => {
        let has = false;
        try {
            if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
                has = (await navigator.mediaDevices.enumerateDevices()).some(d => d.kind === 'videoinput');
            }
        } catch (err) { has = true; }          // can't tell: leave it, the dialog explains and offers Upload
        btn.classList.toggle('hidden', !has);
    };
    check();
    if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', check);
}

function showCameraError(message) {
    const error = document.getElementById('camera-error');
    error.textContent = message;
    error.classList.remove('hidden');
}

function closeWebcam() {
    if (webcamStream) {
        webcamStream.getTracks().forEach(t => t.stop());
        webcamStream = null;
    }
    document.getElementById('camera-video').srcObject = null;
    document.getElementById('camera-modal').classList.add('hidden');
    ModalDialogs.close(document.getElementById('camera-modal'));
}

function captureWebcamPhoto() {
    const video = document.getElementById('camera-video');
    if (!video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    canvas.toBlob(async (blob) => {
        closeWebcam();
        if (blob) await addImageFiles([new File([blob], 'New piece.jpg', { type: 'image/jpeg' })]);
    }, 'image/jpeg', 0.9);
}

document.addEventListener('DOMContentLoaded', () => {
    const itemUpload = document.getElementById('item-upload');
    const categoryTabs = document.getElementById('category-tabs');
    const seasonFilter = document.getElementById('season-filter');
    const tagQueueBtn = document.getElementById('tag-queue-btn');

    categoryTabs.addEventListener('click', (e) => {
        if (e.target.classList.contains('tab-btn')) {
            categoryTabs.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
            e.target.classList.add('active');
            activeCategory = e.target.dataset.category;
            rememberCloset();
            renderCloset();
        }
    });

    document.getElementById('detail-close-btn').addEventListener('click', () => closeDetailModal());
    document.getElementById('detail-edit-btn').addEventListener('click', () => { const id = detailItemId; closeDetailModal(); if (id) openEditModal(id); });
    document.getElementById('detail-delete-btn').addEventListener('click', () => { if (detailItemId) deletePiece(detailItemId, 'detail'); });
    closeOnBackdrop(document.getElementById('detail-modal'), () => closeDetailModal());
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !document.getElementById('detail-modal').classList.contains('hidden') && ModalDialogs.isOpen(document.getElementById('detail-modal'))) closeDetailModal();
    });
    document.getElementById('upload-dismiss-btn').addEventListener('click', () => showUploadStatus({}));
    document.getElementById('upload-tag-btn').addEventListener('click', () => { showUploadStatus({}); startTagQueue(); });
    seasonFilter.addEventListener('change', (e) => {
        activeSeason = e.target.value;
        rememberCloset();
        renderCloset();
        renderSavedOutfitsList();
    });
    document.getElementById('occasion-filter').addEventListener('change', (e) => { activeOccasion = e.target.value; rememberCloset(); renderCloset(); renderSavedOutfitsList(); });
    document.getElementById('color-filter').addEventListener('change', (e) => { activeColor = e.target.value; rememberCloset(); renderCloset(); });
    document.getElementById('status-filter').addEventListener('change', (e) => { activeStatus = e.target.value; rememberCloset(); renderCloset(); });
    document.getElementById('closet-search').addEventListener('input', (e) => { activeSearch = e.target.value; renderCloset(); });
    document.getElementById('closet-sort').addEventListener('change', (e) => { activeSort = e.target.value; rememberCloset(); renderCloset(); });
    // Filters and View are two small panels; opening one closes the other.
    [['closet-filters-btn', 'closet-filters-panel', 'closet-view-btn', 'closet-view-panel'], ['closet-view-btn', 'closet-view-panel', 'closet-filters-btn', 'closet-filters-panel']].forEach(([btn, panel, otherBtn, otherPanel]) => {
        document.getElementById(btn).addEventListener('click', () => {
            const open = document.getElementById(panel).classList.toggle('hidden') === false;
            document.getElementById(btn).setAttribute('aria-expanded', String(open));
            if (open) { document.getElementById(otherPanel).classList.add('hidden'); document.getElementById(otherBtn).setAttribute('aria-expanded', 'false'); }
        });
    });
    document.querySelectorAll('[data-closet-mode]').forEach(b => { if (b.tagName === 'BUTTON') b.addEventListener('click', () => setClosetMode(b.dataset.closetMode)); });
    document.querySelectorAll('[data-density]').forEach(b => b.addEventListener('click', () => { closetDensity = b.dataset.density; rememberCloset(); renderCloset(); }));
    document.querySelectorAll('[data-card-info]').forEach(c => c.addEventListener('change', () => { cardInfo[c.dataset.cardInfo] = c.checked; rememberCloset(); renderCloset(); }));

    // "+ Add clothes" (file picker) and phone camera (`capture` input) share
    // one handler. On touch devices "Take photo" opens the native camera;
    // on laptops/desktops it opens an in-page webcam preview instead.
    const itemCamera = document.getElementById('item-camera');
    itemUpload.addEventListener('cancel', () => { pendingUploadCategory = null; });
    [itemUpload, itemCamera].forEach(input => input.addEventListener('change', async (e) => {
        const files = [...e.target.files];
        e.target.value = '';
        await addImageFiles(files);
    }));

    // "+ Add clothes" dropdown: Upload a photo / Take a photo.
    const addMenu = document.getElementById('add-menu');
    const addBtn = document.getElementById('add-clothes-btn');
    const addList = document.getElementById('add-menu-list');
    const setAddMenuOpen = (open) => {
        addList.classList.toggle('hidden', !open);
        addBtn.setAttribute('aria-expanded', String(open));
    };
    addBtn.addEventListener('click', () => setAddMenuOpen(addList.classList.contains('hidden')));
    document.addEventListener('click', (e) => { if (!addMenu.contains(e.target)) setAddMenuOpen(false); });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !addList.classList.contains('hidden')) { setAddMenuOpen(false); addBtn.focus(); }
    });
    document.getElementById('menu-upload-btn').addEventListener('click', () => {
        setAddMenuOpen(false);
        itemUpload.click();
    });
    document.getElementById('menu-camera-btn').addEventListener('click', () => {
        setAddMenuOpen(false);
        if (window.matchMedia('(pointer: coarse)').matches) itemCamera.click();
        else openWebcam();
    });
    // No photo at all: pick a kind and a color and the piece is drawn for you (the same form as the first-run starter closet).
    document.getElementById('menu-nophoto-btn').addEventListener('click', () => {
        setAddMenuOpen(false);
        if (typeof FirstRun !== 'undefined') FirstRun.start('starter', { menu: true });
    });
    // "Add from a link" only appears once the server function behind it is set up (js/features.js).
    const linkBtn = document.getElementById('menu-link-btn');
    if (featureEnabled('linkImport')) linkBtn.classList.remove('hidden');
    linkBtn.addEventListener('click', () => { setAddMenuOpen(false); LinkImport.open(); });
    document.getElementById('camera-capture-btn').addEventListener('click', captureWebcamPhoto);
    document.getElementById('camera-cancel-btn').addEventListener('click', closeWebcam);
    // A camera that doesn't work (blocked, missing, in use) is never the end of the road: pick a photo file instead.
    document.getElementById('camera-upload-btn').addEventListener('click', () => { closeWebcam(); itemUpload.click(); });
    hideTakePhotoWithoutCamera();

    tagQueueBtn.addEventListener('click', () => {
        document.querySelector('.nav-btn[data-tab="closet-view"]').click();
        startTagQueue();
    });

    // Click the dark area around a popup (or press Esc) to close it. The edit popup asks
    // first if there are unsaved changes; the camera has nothing to lose.
    closeOnBackdrop(document.getElementById('edit-modal'), requestCloseEditModal);
    closeOnBackdrop(document.getElementById('camera-modal'), closeWebcam);
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (!document.getElementById('edit-modal').classList.contains('hidden')) requestCloseEditModal();
        if (!document.getElementById('camera-modal').classList.contains('hidden')) closeWebcam();
    });

    document.getElementById('modal-category').addEventListener('change', () => { showCategoryNote({ text: '' }); updateDetailFields(document.getElementById('modal-category').value); });
    // typing a name keeps the suggested pattern in step; choosing a pattern yourself ends the suggestions for this window
    document.getElementById('modal-name').addEventListener('input', () => {
        const item = liveCloset.find(i => i.id === currentEditingItemId);
        if (item) { applyPatternFromName(item.pattern); applyColorsFromName(item.otherColors); updatePatternStrengthState(); }
    });
    document.getElementById('modal-color').addEventListener('input', () => {
        const item = liveCloset.find(i => i.id === currentEditingItemId);
        if (item) applyColorsFromName(item.otherColors);
    });
    document.getElementById('modal-add-color-btn').addEventListener('click', () => {
        if (editOtherColors.length >= OTHER_COLORS_MAX) return;
        editOtherColors.push('#cccccc');
        colorsTouched = true; colorsFromName = false; showColorsNote('');
        renderOtherColors();
        const inputs = document.querySelectorAll('#modal-other-colors input[type="color"]');
        if (inputs.length) inputs[inputs.length - 1].focus();
    });
    document.getElementById('modal-pattern').addEventListener('change', () => { patternTouched = true; patternFromName = false; showPatternNote(''); });
    closetSaveViews = {
        modal: createSaveStatusView(document.getElementById('edit-save-status'), { onRetry: () => saveEditModal() }),      // saves what is in the form now
        page: createSaveStatusView(document.getElementById('closet-save-status'), { onRetry: () => closetSaves.retryFailed() })
    };
    document.getElementById('save-item-btn').addEventListener('click', saveEditModal);
    document.getElementById('cancel-item-btn').addEventListener('click', requestCloseEditModal);
    document.getElementById('edit-close-btn').addEventListener('click', requestCloseEditModal);
    document.getElementById('delete-item-btn').addEventListener('click', deleteEditingItem);
    document.getElementById('detail-duplicate-btn').addEventListener('click', () => duplicateItem(detailItemId, 'detail'));
    document.getElementById('replace-photo-btn').addEventListener('click', () => document.getElementById('replace-photo-input').click());
    document.getElementById('replace-photo-input').addEventListener('change', replacePiecePhoto);
    document.getElementById('remove-photo-btn').addEventListener('click', removePiecePhoto);
    document.getElementById('modal-custom-color-btn').addEventListener('click', () => document.getElementById('modal-color').click());
    document.getElementById('modal-color').addEventListener('input', () => { if (!swatchPicking) renderColorSwatches(); });
    document.getElementById('modal-pattern').addEventListener('change', updatePatternStrengthState);
    document.getElementById('modal-occasion').addEventListener('change', () => renderAlsoOccasions());
    // a saved outfit's own window
    document.getElementById('outfit-close-btn').addEventListener('click', closeOutfitModal);
    document.getElementById('outfit-rename-btn').addEventListener('click', renameOpenOutfit);
    document.getElementById('outfit-rename-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); renameOpenOutfit(); } });
    document.getElementById('outfit-plan-btn').addEventListener('click', planOpenOutfit);
    document.getElementById('outfit-edit-btn').addEventListener('click', changeOpenOutfitPieces);
    document.getElementById('outfit-delete-btn').addEventListener('click', async () => {
        const outfit = liveSavedOutfits.find(o => o.id === openOutfitId);
        if (outfit && await deleteSavedOutfit(outfit)) closeOutfitModal();
    });
    closeOnBackdrop(document.getElementById('outfit-modal'), () => closeOutfitModal());
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !document.getElementById('outfit-modal').classList.contains('hidden') && ModalDialogs.isOpen(document.getElementById('outfit-modal'))) closeOutfitModal();
    });

    watchCardGrid();
    document.querySelectorAll('.build-trigger').forEach(btn => btn.addEventListener('click', () => setBuildMode(true)));
    document.getElementById('build-done-btn').addEventListener('click', requestExitBuildMode);
    document.getElementById('save-outfit-btn').addEventListener('click', saveOutfitFromBuilder);
    // Typing a name clears an old complaint about it.
    document.getElementById('outfit-name-input').addEventListener('input', () => { setBuilderMessage(''); updateBuilderSaveState(); });
    document.getElementById('outfit-name-input').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); saveOutfitFromBuilder(); }
    });

    window.waitForAuth().then(initClosetLiveData);
});

function initClosetLiveData() {
    Store.onClosetChange((closet, meta) => {
        liveCloset = closet;
        closetLoaded = !(meta && meta.fromCache === true);
        renderCloset();
        renderSavedOutfitsList();        // saved outfits keep only piece ids: their pieces' names and photos are looked up again whenever a piece changes
        renderBuildBar();
        updateTagQueueUI();
        if (typeof FirstRun !== 'undefined') FirstRun.noteCloset(closet, meta);
    });
    Store.onSavedOutfitsChange((outfits) => {
        liveSavedOutfits = outfits;
        renderSavedOutfitsList();
    });
}

// ---- find, count, sort ----
const searchWords = (text) => String(text || '').toLowerCase().split(/\s+/).filter(Boolean);
// Every typed word must appear in the piece's name, kind, occasion, season or color name.
function searchPieces(items, text) {
    const words = searchWords(text);
    if (!words.length) return items;
    return items.filter(i => {
        const hay = [i.name, i.category, i.occasion, i.season, i.storage, ...(Array.isArray(i.tags) ? i.tags : []), typeof starterColorName === 'function' ? starterColorName(i.color) : ''].join(' ').toLowerCase();
        return words.every(w => hay.includes(w));
    });
}
function sortPieces(items, how) {
    if (how === 'name') return [...items].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' }));
    if (how === 'category') {
        const rank = (i) => { const n = HEAD_TO_TOE.indexOf(i.category); return n === -1 ? HEAD_TO_TOE.length : n; };
        return [...items].sort((a, b) => rank(a) - rank(b) || String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' }));
    }
    if (how === 'last-worn' || how === 'least-worn') return sortByWear(items, how, wearSummary(typeof plannerOutfits !== 'undefined' ? plannerOutfits : {}));
    return items;
}

// ---- What the Closet remembers on this device (js/ui-memory.js) ----
function rememberCloset() {
    UIMemory.set('closet', { season: activeSeason, occasion: activeOccasion, color: activeColor, status: activeStatus, sort: activeSort, category: activeCategory,
        mode: closetMode, density: closetDensity, cardInfo });
}
function restoreClosetView() {
    const m = UIMemory.get('closet', null);
    if (m) {
        activeSeason = m.season || 'all'; activeOccasion = m.occasion || 'all'; activeColor = m.color || 'all'; activeStatus = m.status || 'all';
        activeSort = m.sort || 'default'; activeCategory = m.category || 'all'; closetMode = m.mode === 'outfits' ? 'outfits' : 'pieces';
        closetDensity = ['s', 'm', 'l'].includes(m.density) ? m.density : 'm';
        cardInfo = { ...cardInfo, ...(m.cardInfo || {}) };
    }
    const $ = (id) => document.getElementById(id);
    $('season-filter').value = activeSeason; $('occasion-filter').value = activeOccasion; $('color-filter').value = activeColor; $('status-filter').value = activeStatus;
    $('closet-sort').value = activeSort;
    document.querySelectorAll('#category-tabs .tab-btn').forEach(b => b.classList.toggle('active', b.dataset.category === activeCategory));
    document.querySelectorAll('[data-card-info]').forEach(c => { c.checked = !!cardInfo[c.dataset.cardInfo]; });
    applyClosetMode();
    renderCloset();
    renderSavedOutfitsList();
}
function setClosetMode(mode) {
    if (mode !== 'outfits') mode = 'pieces';
    if (mode === 'outfits' && buildMode) return;       // the builder works on pieces: finish or leave it first
    closetMode = mode;
    rememberCloset();
    applyClosetMode();
    renderCloset();
    renderSavedOutfitsList();
}
function applyClosetMode() {
    document.getElementById('closet-view').dataset.closetMode = closetMode;
    document.querySelectorAll('button[data-closet-mode]').forEach(b => { const on = b.dataset.closetMode === closetMode; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
}
// Only the choices that exist in this closet are listed (the one currently picked always stays).
function refreshFilterChoices() {
    const have = availableFilterValues(liveCloset, wornPieceIds());
    // Only values the closet really has are listed. The options are removed, not hidden: iPhone browsers ignore "hidden" on an option.
    const trim = (id, set, keep) => {
        const sel = document.getElementById(id);
        if (!sel) return;
        if (!sel._allOptions) sel._allOptions = [...sel.options].map(o => ({ value: o.value, text: o.textContent }));
        const now = sel.value;
        sel.innerHTML = '';
        sel._allOptions.filter(o => o.value === 'all' || set.has(o.value) || o.value === keep).forEach(o => sel.add(new Option(o.text, o.value)));
        sel.value = [...sel.options].some(o => o.value === now) ? now : 'all';
    };
    trim('occasion-filter', have.occasions, activeOccasion);
    trim('color-filter', have.colors, activeColor);
    trim('status-filter', have.statuses, activeStatus);
    const n = activeFilterCount({ season: activeSeason, occasion: activeOccasion, color: activeColor, status: activeStatus });
    document.getElementById('closet-filters-btn').textContent = n ? 'Filters (' + n + ')' : 'Filters';
    renderFilterChips();
    document.querySelectorAll('[data-density]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.density === closetDensity)));
}
const extraFiltersOn = () => activeOccasion !== 'all' || activeColor !== 'all' || activeStatus !== 'all';
// One small chip per filter that is on (season, occasion, color, status), each cleared with a tap.
const FILTER_CHIP_LABELS = { season: { 'all-season': 'All-season only' }, status: { favorite: 'Favorites', 'needs-tagging': 'Needs tagging', 'never-worn': 'Never worn', laundry: 'In the laundry', archived: 'Archived' } };
function renderFilterChips() {
    const box = document.getElementById('closet-chips');
    if (!box) return;
    const outfits = closetMode === 'outfits';
    const defs = [['season', activeSeason], ['occasion', activeOccasion]];
    if (!outfits) defs.push(['color', activeColor], ['status', activeStatus]);
    box.innerHTML = '';
    defs.filter(([, v]) => v !== 'all').forEach(([key, v]) => {
        const label = (FILTER_CHIP_LABELS[key] || {})[v] || v.charAt(0).toUpperCase() + v.slice(1);
        const chip = document.createElement('button');
        chip.type = 'button'; chip.className = 'filter-chip';
        chip.textContent = label + ' ×';
        chip.setAttribute('aria-label', 'Clear filter: ' + label);
        chip.addEventListener('click', () => {
            if (key === 'season') activeSeason = 'all'; else if (key === 'occasion') activeOccasion = 'all'; else if (key === 'color') activeColor = 'all'; else activeStatus = 'all';
            document.getElementById(key + '-filter').value = 'all';
            rememberCloset(); renderCloset(); renderSavedOutfitsList();
        });
        box.appendChild(chip);
    });
}
const filtersAreOn = () => activeCategory !== 'all' || activeSeason !== 'all' || !!activeSearch.trim() || extraFiltersOn();
function renderClosetCount(shown) {
    const el = document.getElementById('closet-count');
    if (!el || closetMode === 'outfits') return;
    const total = liveCloset.length;
    el.textContent = !closetLoaded && total === 0 ? '' : total === 0 ? '' : filtersAreOn() ? `${shown} of ${pluralize(total, 'piece')}` : pluralize(total, 'piece');
}
function clearClosetFilters() {
    activeCategory = 'all'; activeSeason = 'all'; activeSearch = ''; activeOccasion = 'all'; activeColor = 'all'; activeStatus = 'all';
    rememberCloset();
    ['occasion-filter', 'color-filter', 'status-filter'].forEach(id => { document.getElementById(id).value = 'all'; });
    document.querySelectorAll('#category-tabs .tab-btn').forEach(b => b.classList.toggle('active', b.dataset.category === 'all'));
    document.getElementById('season-filter').value = 'all';
    document.getElementById('closet-search').value = '';
    renderCloset();
}

function renderCloset() {
    const grid = document.getElementById('full-closet-grid');
    if (!grid) return;
    // The cards are rebuilt on every change; keep keyboard focus on the same piece's card.
    const focused = document.activeElement;
    const refocusItem = (grid.contains(focused) && focused.classList && focused.classList.contains('closet-card')) ? focused.dataset.itemId : null;
    grid.innerHTML = '';
    queueMicrotask(() => {
        if (!refocusItem || document.activeElement !== document.body) return;       // only if focus was dropped by the redraw
        const again = cardForItem(refocusItem);
        if (again) again.focus({ preventScroll: true });
    });

    let filtered = activeCategory === 'all' ? liveCloset : liveCloset.filter(i => i.category === activeCategory);
    if (activeSeason !== 'all') filtered = filtered.filter(i => suitsSeason(i, activeSeason));
    if (extraFiltersOn()) filtered = filtered.filter(i => matchesClosetFilters(i, { occasion: activeOccasion, color: activeColor, status: activeStatus }, wornPieceIds()));
    if (buildMode && activeStatus !== 'archived') filtered = filtered.filter(i => itemStatus(i) !== 'archived');      // archived pieces are not used in outfits
    refreshFilterChoices();
    grid.className = 'full-closet-grid pieces-only density-' + closetDensity;
    filtered = searchPieces(filtered, activeSearch);
    filtered = sortPieces(filtered, activeSort);
    renderClosetCount(filtered.length);

    if (liveCloset.length === 0 && closetLoaded) {
        grid.innerHTML = `
            <div class="closet-empty">
                <h3>Your closet is empty</h3>
                <p>Add a few pieces to get outfit suggestions.</p>
                <div class="closet-empty-actions">
                    <button type="button" class="primary-btn" data-first-run="starter">Build a starter closet</button>
                    <button type="button" class="secondary-btn" data-first-run="demo">Try demo pieces</button>
                    <button type="button" class="secondary-btn" data-first-run="photos">Add my own photos</button>
                </div>
            </div>`;
        return;
    }
    if (filtered.length === 0) {
        // Never a dead end: say what is filtered, and offer to clear it or to add something.
        const kind = activeCategory === 'all' ? 'pieces' : activeCategory;
        // Only a kind is picked (no search, no season): that kind is simply empty, so explain it and offer to add one.
        const about = !activeSearch.trim() && activeSeason === 'all' && !extraFiltersOn() ? CATEGORY_ABOUT[activeCategory] : null;
        const why = [activeSearch.trim() ? `matching “${activeSearch.trim()}”` : '', activeSeason !== 'all' ? `for ${activeSeason === 'all-season' ? 'all-season' : activeSeason}` : '', activeOccasion !== 'all' ? `for ${activeOccasion}` : '', activeColor !== 'all' ? `in ${activeColor.toLowerCase()}` : '', activeStatus !== 'all' ? ({ 'needs-tagging': 'that need tagging', 'never-worn': 'never worn', laundry: 'in the laundry', archived: 'archived' })[activeStatus] : ''].filter(Boolean).join(' ');
        const box = document.createElement('div');
        box.className = 'closet-empty closet-filtered-empty';
        const h = document.createElement('h3');
        h.textContent = `No ${kind} ${why ? why : 'yet'}`.trim();
        const p = document.createElement('p');
        p.textContent = !about && filtersAreOn() ? `${pluralize(liveCloset.length, 'piece')} hidden by filters.`
            : about ? about.what
            : 'Nothing here yet.';
        const actions = document.createElement('div');
        actions.className = 'closet-empty-actions';
        if (!about && filtersAreOn()) {
            const clear = document.createElement('button');
            clear.type = 'button'; clear.className = 'primary-btn'; clear.textContent = 'Clear filters';
            clear.addEventListener('click', clearClosetFilters);
            actions.appendChild(clear);
        }
        const add = document.createElement('button');
        add.type = 'button'; add.className = !about && filtersAreOn() ? 'secondary-btn' : 'primary-btn';
        if (about) {
            // From an empty category: pick a photo and it is filed under this kind (the person can still change it when tagging).
            add.textContent = `Add ${about.one}`;
            add.addEventListener('click', () => { pendingUploadCategory = activeCategory; document.getElementById('item-upload').click(); });
        } else {
            add.textContent = 'Add clothes';
            add.addEventListener('click', () => { const b = document.getElementById('add-clothes-btn'); b.scrollIntoView && b.scrollIntoView({ block: 'center' }); if (b.getAttribute('aria-expanded') !== 'true') b.click(); });
        }
        actions.appendChild(add);
        box.append(h, p, actions);
        grid.appendChild(box);
        return;
    }

    const wearInfo = (cardInfo.lastWorn || cardInfo.wearCount) ? wearSummary(typeof plannerOutfits !== 'undefined' ? plannerOutfits : {}) : {};
    const anyWorn = Object.keys(wearInfo).length > 0;       // when nothing has been worn yet, "never worn" on every card says nothing
    filtered.forEach(item => {
        const card = document.createElement('div');
        card.className = 'closet-card';
        card.title = item.name;                      // the full name, when a long one is shortened
        card.dataset.itemId = item.id;
        card.innerHTML = `
            <img src="${itemPhoto(item)}" alt="">
            <div class="closet-card-info">
                <div class="closet-card-header-row">
                    <span class="color-dot" style="background:${item.color || '#ccc'}"></span>${otherColorDots(item)}
                    <span class="closet-card-name">${escapeHtml(item.name)}</span>
                </div>
                <button type="button" class="name-more hidden" tabindex="-1" aria-hidden="true">Show full name</button>
                <div class="tags-row">
                    ${buildMode ? `<span class="badge badge-category">${escapeHtml(item.category)}</span>` : ''}
                    ${item.demo === true ? '<span class="badge badge-demo" title="A sample piece. Remove all demo pieces with one button above.">Demo</span>' : ''}
                    ${item.favorite === true ? '<span class="badge badge-fav">Favorite</span>' : ''}
                    <span class="badge">${item.occasion}</span>
                    <span class="badge">${item.season}</span>
                    ${itemStatus(item) !== 'ready' && (cardInfo.laundry || itemStatus(item) === 'archived') ? `<span class="badge badge-status">${itemStatus(item) === 'laundry' ? 'in the laundry' : 'archived'}</span>` : ''}
                    ${cardInfo.wearCount ? `<span class="badge">worn ${(wearInfo[item.id] || { count: 0 }).count}×</span>` : ''}
                    ${cardInfo.lastWorn && ((wearInfo[item.id] || {}).last || anyWorn) ? `<span class="badge">${(wearInfo[item.id] || {}).last ? 'last worn ' + shortDate(wearInfo[item.id].last) : 'never worn'}</span>` : ''}
                    ${!item.tagged && item.categoryGuess ? `<span class="badge badge-guess" title="Guessed from the name. Open the piece and save it to confirm.">guessed: ${escapeHtml(item.category)}</span>` : ''}
                    ${!item.tagged ? '<span class="badge badge-untagged">needs tagging</span>' : ''}
                </div>
            </div>
        `;
        card.tabIndex = 0;
        // "Show full name": reads a long name in place. It only ever appears for a name that is
        // actually cut off. It is a sighted-user aid (hidden from screen readers and the Tab
        // order) because the card's own label already gives them the full name. Pressing it never
        // opens the editor or toggles the selection.
        const more = card.querySelector('.name-more');
        more.addEventListener('click', (e) => {
            e.stopPropagation();
            const open = card.classList.toggle('name-expanded');
            more.textContent = open ? 'Show less' : 'Show full name';
        });
        if (buildMode) {
            // Building an outfit: the card is a checkbox. Tapping, Space or Enter selects it.
            card.classList.add('selectable');
            card.setAttribute('role', 'checkbox');
            card.setAttribute('aria-label', `${item.name}, ${item.category}, ${item.occasion}`);
            setCardSelected(card, outfitBuilderSelectedIds.includes(item.id));
            card.addEventListener('click', () => toggleBuildSelection(item.id, card));
            card.addEventListener('keydown', (e) => {
                if (e.target !== card) return;     // a key on the card's inner "Show full name" button isn't a selection
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleBuildSelection(item.id, card); }
            });
        } else {
            // Normally the whole card opens the item's details (no gear icon needed).
            card.setAttribute('role', 'button');
            card.setAttribute('aria-label', `Open details for ${item.name}`);
            // A piece that still needs tagging goes straight to the form that tags it; a saved one shows its details first.
            const openIt = () => (item.tagged ? openDetailModal(item.id) : openEditModal(item.id));
            card.addEventListener('click', openIt);
            card.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openIt(); }
            });
        }
        grid.appendChild(card);
    });
    updateNameOverflow();
}

// Shows "Show full name" on exactly those cards whose name is cut off at two lines
// (or already expanded, so it can be closed). The sizes only exist while the Closet tab
// is showing, so this also re-runs whenever the card grid changes size or appears
// (window resized, phone turned, tab opened): see watchCardGrid.
function updateNameOverflow() {
    document.querySelectorAll('#full-closet-grid .closet-card').forEach(card => {
        const name = card.querySelector('.closet-card-name');
        const more = card.querySelector('.name-more');
        if (!name || !more) return;
        const cutOff = name.scrollHeight > name.clientHeight + 1;
        more.classList.toggle('hidden', !(cutOff || card.classList.contains('name-expanded')));
    });
}
function watchCardGrid() {
    const grid = document.getElementById('full-closet-grid');
    if (!grid) return;
    if (window.ResizeObserver) {
        new ResizeObserver(() => updateNameOverflow()).observe(grid);
    } else {
        let timer = null;
        window.addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(updateNameOverflow, 120); });
    }
}

// Small dots for a piece's other colors (only real hex colors ever reach the page).
function otherColorDots(item) {
    return cleanOtherColors(item.otherColors, item.color).map(c => `<span class="color-dot" style="background:${c}" title="Also ${nameOfColor(c)}"></span>`).join('');
}

function updateTagQueueUI() {
    const btn = document.getElementById('tag-queue-btn');
    if (!btn) return;
    const count = liveCloset.filter(i => !i.tagged).length;
    btn.textContent = `${pluralize(count, 'piece')} to tag`;
    btn.classList.toggle('hidden', count === 0);
}

// One run through the pieces that need tagging: how many there were when it started, and how many are done (for "2 of 5").
let tagRun = { total: 0, done: 0 };
function startTagQueue() {
    tagRun = { total: liveCloset.filter(i => !i.tagged).length, done: 0 };
    openNextUntaggedItem();
}

function openNextUntaggedItem() {
    const next = liveCloset.find(i => !i.tagged);
    if (next) {
        editFromTagQueue = true;
        openEditModal(next.id);
    }
}

// ---- the editor's extra controls: color swatches, other occasions, photo, duplicate ----
let swatchPicking = false;
function renderColorSwatches() {
    const box = document.getElementById('modal-color-swatches');
    const input = document.getElementById('modal-color');
    const current = String(input.value || '').toLowerCase();
    box.innerHTML = '';
    const exact = CLOSET_COLOR_FAMILIES.find(c => c.hex.toLowerCase() === current);
    const list = exact ? CLOSET_COLOR_FAMILIES : [...CLOSET_COLOR_FAMILIES, { name: 'Custom color', hex: current }];
    list.forEach(c => {
        const label = document.createElement('label');
        label.className = 'swatch';
        const radio = document.createElement('input');
        radio.type = 'radio'; radio.name = 'piece-color'; radio.value = c.hex;
        radio.checked = c.hex.toLowerCase() === current;
        radio.setAttribute('aria-label', c.name === 'Custom color' ? `Custom color, close to ${colorFamily(c.hex).name}` : c.name);
        const dot = document.createElement('span');
        dot.className = 'swatch-dot'; dot.style.background = c.hex; dot.title = c.name;
        radio.addEventListener('change', () => {
            swatchPicking = true;
            input.value = c.hex;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            swatchPicking = false;
            document.getElementById('modal-color-name').textContent = c.name === 'Custom color' ? `custom, close to ${colorFamily(c.hex).name}` : c.name;
        });
        label.append(radio, dot);
        box.appendChild(label);
    });
    document.getElementById('modal-color-name').textContent = exact ? exact.name : `custom, close to ${colorFamily(current).name}`;
}
// The editor's extra fields (favorite, other seasons, where it is stored, tags), the remembered state of its two "more" sections,
// and the occasion / season / formality last used for a new piece.
function renderAlsoSeasons(selected) {
    const box = document.getElementById('modal-also-seasons');
    const keep = selected || readAlsoSeasons();
    const primary = document.getElementById('modal-season').value;
    box.innerHTML = '';
    EXTRA_SEASONS.filter(s => s !== primary).forEach(s => {
        const label = document.createElement('label');
        const cb = document.createElement('input');
        cb.type = 'checkbox'; cb.value = s; cb.checked = keep.includes(s);
        label.append(cb, ' ' + s.charAt(0).toUpperCase() + s.slice(1));
        box.appendChild(label);
    });
}
function readAlsoSeasons() { return [...document.querySelectorAll('#modal-also-seasons input:checked')].map(i => i.value); }
function readEditExtras() {
    return { favorite: document.getElementById('modal-favorite').checked, storage: document.getElementById('modal-storage').value, tags: document.getElementById('modal-tags').value,
        alsoSeasons: readAlsoSeasons(), primarySeason: document.getElementById('modal-season').value };
}
function applyEditExtras(item) {
    document.getElementById('modal-favorite').checked = item.favorite === true;
    document.getElementById('modal-storage').value = item.storage || '';
    document.getElementById('modal-tags').value = Array.isArray(item.tags) ? item.tags.join(', ') : '';
    renderAlsoSeasons(Array.isArray(item.alsoSeasons) ? item.alsoSeasons : []);
    // "More details" and the care section open the way the person last left them (or when something is set in them)
    const mem = UIMemory.get('editOpen', {}) || {};
    const care = document.getElementById('modal-care'), more = document.getElementById('modal-details');
    if (mem.care === true) care.open = true;
    if (mem.details === true) more.open = true;
    // the section opens by itself when the piece has something set in it
    const colorsMore = typeof item.otherColors === 'string' ? item.otherColors.length > 0 : Array.isArray(item.otherColors) && item.otherColors.length > 0;
    if ((item.pattern && item.pattern !== 'unknown') || item.patternStrength || (item.status && item.status !== 'ready') || (Array.isArray(item.alsoOccasions) && item.alsoOccasions.length) || colorsMore) more.open = true;
    if (item.favorite === true || item.storage || (Array.isArray(item.tags) && item.tags.length) || (Array.isArray(item.alsoSeasons) && item.alsoSeasons.length)) care.open = true;
    // a new piece starts from the occasion, season and formality used last time
    if (!item.tagged) {
        const last = UIMemory.get('lastNew', null);
        if (last) {
            ['occasion', 'season'].forEach(k => { const el = document.getElementById('modal-' + k); if (last[k] && [...el.options].some(o => o.value === last[k])) el.value = last[k]; });
            const f = document.getElementById('modal-formality');
            if (last.formality !== undefined && last.formality !== null && f && !f.value && [...f.options].some(o => o.value === String(last.formality))) f.value = String(last.formality);
            renderAlsoSeasons([]);
        }
    }
}
function rememberLastNew() {
    UIMemory.set('lastNew', { occasion: document.getElementById('modal-occasion').value, season: document.getElementById('modal-season').value, formality: document.getElementById('modal-formality').value || null });
}
document.addEventListener('DOMContentLoaded', () => {
    const care = document.getElementById('modal-care'), more = document.getElementById('modal-details');
    if (!care || !more) return;
    const save = () => UIMemory.set('editOpen', { care: care.open, details: more.open });
    care.addEventListener('toggle', save); more.addEventListener('toggle', save);
    document.getElementById('modal-season').addEventListener('change', () => renderAlsoSeasons());
});
function renderAlsoOccasions(selected) {
    const box = document.getElementById('modal-also-occasions');
    const keep = selected || readAlsoOccasions();
    const primary = document.getElementById('modal-occasion').value;
    box.innerHTML = '';
    OCCASION_CHOICES.filter(o => o.value !== primary).forEach(o => {
        const label = document.createElement('label');
        const cb = document.createElement('input');
        cb.type = 'checkbox'; cb.value = o.value; cb.checked = keep.includes(o.value);
        label.append(cb, ' ' + o.label);
        box.appendChild(label);
    });
}
function readAlsoOccasions() {
    return [...document.querySelectorAll('#modal-also-occasions input:checked')].map(i => i.value);
}
function updatePhotoButtons(item) {
    const drawing = item.noPhoto === true;
    document.getElementById('replace-photo-btn').textContent = drawing ? 'Add a photo…' : 'Replace photo…';
    document.getElementById('remove-photo-btn').classList.toggle('hidden', drawing);
    document.querySelector('#edit-modal .crop-controls').classList.toggle('hidden', drawing);
    document.querySelector('#edit-modal .crop-hint').classList.toggle('hidden', drawing);
    document.getElementById('photo-action-msg').textContent = '';
}
async function replacePiecePhoto(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    const id = currentEditingItemId;
    const msg = document.getElementById('photo-action-msg');
    if (!file || !id) return;
    const session = editSession;
    msg.textContent = 'Adding the new photo…';
    try {
        const image = await compressImage(file);
        const patch = { image, thumb: null, crop: null, noPhoto: false };
        await Store.updateClosetItem(id, patch);
        if (editSession !== session || currentEditingItemId !== id) return;
        const item = { ...liveCloset.find(i => i.id === id), ...patch };
        PhotoFrame.load(item);
        updatePhotoButtons(item);
        msg.textContent = 'Photo replaced. This is saved already; the other fields still need Save.';
    } catch (err) {
        console.error('Replacing the photo failed', err);
        if (editSession === session) msg.textContent = 'Couldn’t use that photo. Try another one.';
    }
}
async function removePiecePhoto() {
    const id = currentEditingItemId;
    const item = liveCloset.find(i => i.id === id);
    if (!item) return;
    const ok = await confirmDialog({ title: 'Remove this photo?', message: 'The piece stays in your closet and is shown as a simple drawing. You can add a photo again any time.', confirmLabel: 'Remove photo', cancelLabel: 'Keep it' });
    if (!ok || currentEditingItemId !== id) return;
    const patch = { image: placeholderImage({ category: item.category, color: item.color }), noPhoto: true, thumb: null, crop: null };
    try {
        await Store.updateClosetItem(id, patch);
        const next = { ...item, ...patch };
        PhotoFrame.load(next);
        updatePhotoButtons(next);
        document.getElementById('photo-action-msg').textContent = 'Photo removed. The piece is shown as a drawing.';
    } catch (err) {
        console.error('Removing the photo failed', err);
        document.getElementById('photo-action-msg').textContent = 'Couldn’t remove the photo. Try again.';
    }
}
async function duplicateItem(id, from) {
    const item = liveCloset.find(i => i.id === id);
    if (!item) return;
    if (from === 'edit' && isEditDirty()) {
        const go = await confirmDialog({ title: 'Duplicate the saved version?', message: 'Changes you haven’t saved won’t be in the copy.', confirmLabel: 'Duplicate', cancelLabel: 'Cancel', danger: false });
        if (!go) return;
    }
    const copy = JSON.parse(JSON.stringify(item));
    copy.id = 'item_' + Date.now() + Math.random().toString(36).slice(2, 7);
    copy.name = `${item.name} (copy)`;
    delete copy.demo;                      // the copy is the owner's own piece
    try {
        await Store.addClosetItem(copy);
    } catch (err) {
        console.error('Duplicating a piece failed', err);
        await confirmDialog({ title: 'Couldn’t duplicate it', message: 'Something went wrong. Please try again.', confirmLabel: 'OK', cancelLabel: '', danger: false });
        return;
    }
    if (from === 'edit') closeEditModal(); else closeDetailModal();
    for (let n = 0; n < 20 && !liveCloset.find(i => i.id === copy.id); n++) await new Promise(r => setTimeout(r, 100));
    if (liveCloset.find(i => i.id === copy.id)) openEditModal(copy.id);       // open so it can be renamed
}

function openEditModal(itemId) {
    const item = liveCloset.find(i => i.id === itemId);
    if (!item) return;
    currentEditingItemId = itemId;

    document.getElementById('modal-name').value = item.name;
    document.getElementById('modal-img').alt = `Photo of ${item.name}`;      // not a generic "preview": say which piece it is
    // Where an item added from a link came from (only ever a plain http(s) address).
    const sourceLink = document.getElementById('modal-source-link');
    const hasSource = typeof item.sourceUrl === 'string' && /^https?:\/\//i.test(item.sourceUrl);
    document.getElementById('modal-source').classList.toggle('hidden', !hasSource);
    if (hasSource) {
        sourceLink.href = item.sourceUrl;
        try { sourceLink.textContent = new URL(item.sourceUrl).hostname.replace(/^www\./, ''); } catch (e) { sourceLink.textContent = 'the store'; }
    }
    // For an item that hasn't been tagged yet the Category field starts as a SUGGESTION (a guess
    // from the name, or the category just confirmed on the previous item), and says so. Nothing is
    // saved until the owner presses Save; Cancel leaves the item exactly as it was.
    const suggestion = categorySuggestionFor(item, lastTaggedCategory);
    document.getElementById('modal-category').value = suggestion.category;
    showCategoryNote(suggestion);
    document.getElementById('modal-occasion').value = item.occasion;
    document.getElementById('modal-season').value = item.season;
    document.getElementById('modal-color').value = item.color || '#cccccc';
    // Other colors: what was saved; else, for a name that names colors the main one doesn't cover, a labeled suggestion (not saved until Save)
    editOtherColors = cleanOtherColors(item.otherColors, item.color);
    colorsTouched = false;
    colorsFromName = false;
    applyColorsFromName(item.otherColors);
    initPatternField(item);                  // what was saved; or, for a piece whose pattern was NEVER set and whose name says one, a labeled suggestion
    const savedStrength = normalizePatternStrength(item.patternStrength);
    document.getElementById('modal-pattern-strength').value = savedStrength === 'unknown' ? '' : savedStrength;
    // "More details" (used by Help me choose): what was set, else "Not set"; opened only when something is set.
    const detailFields = { warmth: 'modal-warmth', formality: 'modal-formality', length: 'modal-length', fit: 'modal-fit', layer: 'modal-layer', coverage: 'modal-coverage' };
    let anyDetail = false;
    updateDetailFields(document.getElementById('modal-category').value);                       // only the details that make sense for this kind of piece
    Object.entries(detailFields).forEach(([field, id]) => {
        const v = item[field] === null || item[field] === undefined ? '' : String(item[field]);
        document.getElementById(id).value = v;
        if (document.getElementById(id).value !== v) document.getElementById(id).value = '';      // an unknown stored value reads as not set
        if (document.getElementById(id).value !== '' && detailShown(field)) anyDetail = true;
    });
    document.getElementById('modal-details').open = anyDetail;
    document.getElementById('modal-status').value = itemStatus(item);
    ['brand', 'size', 'price', 'notes'].forEach(k => { document.getElementById('modal-' + k).value = item[k] || ''; });
    document.getElementById('modal-care').open = !!(item.brand || item.size || item.price || item.notes);
    renderAlsoOccasions(Array.isArray(item.alsoOccasions) ? item.alsoOccasions : []);
    applyEditExtras(item);
    renderColorSwatches();
    updatePatternStrengthState();
    updatePhotoButtons(item);
    if (item.tagged) {
        const h = pieceHistory({ itemId, schedule: typeof plannerOutfits !== 'undefined' ? plannerOutfits : {}, saved: liveSavedOutfits, todayKey: isoDateKey(new Date()) });
        document.getElementById('edit-history').textContent = [wornSentence(h), h.savedOutfits.length ? `In ${pluralize(h.savedOutfits.length, 'saved outfit')}.` : '', h.plannedCount ? `Planned on ${pluralize(h.plannedCount, 'upcoming day')}.` : ''].filter(Boolean).join(' ');
    } else document.getElementById('edit-history').textContent = '';

    // A piece that is new (not yet tagged) says so, and says where it is in the queue; Save moves on to the next one.
    const untagged = liveCloset.filter(i => !i.tagged);
    const tagging = !item.tagged;
    const position = editFromTagQueue && tagRun.total > 1 ? `${Math.min(tagRun.done + 1, tagRun.total)} of ${tagRun.total}` : '';
    document.getElementById('edit-modal-title').textContent = tagging ? `Tag this piece${position ? ' (' + position + ')' : ''}` : 'Edit piece details';
    document.getElementById('edit-tag-lead').classList.toggle('hidden', !tagging);
    document.getElementById('save-item-btn').textContent = tagging && editFromTagQueue && untagged.length > 1 ? 'Save and tag next' : 'Save';

    editSession++;
    editSaveStarted = false;
    editSaving = false;
    document.getElementById('save-item-btn').disabled = false;
    document.getElementById('edit-modal').classList.remove('hidden');
    renderClosetSaveStatus();
    PhotoFrame.load(item);          // after the popup is visible: the frame needs a size
    // A drawing (no photo) has nothing to frame, so the zoom control and its hint aren't shown for it.
    const isDrawing = item.noPhoto === true;
    document.querySelector('#edit-modal .crop-controls').classList.toggle('hidden', isDrawing);
    document.querySelector('#edit-modal .crop-hint').classList.toggle('hidden', isDrawing);
    editSnapshot = readEditForm();  // what "unchanged" means for this popup
    // Focus moves into the window (the name field; on a phone just the first control, so the
    // on-screen keyboard doesn't pop up), the page behind is blocked, and closing returns focus to
    // the card that opened it, or to that piece's new card if the closet was redrawn meanwhile.
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    ModalDialogs.open(document.getElementById('edit-modal'), {
        initialFocus: coarse ? null : document.getElementById('modal-name'),
        returnTo: () => cardForItem(itemId) || document.querySelector('.nav-btn[data-tab="closet-view"]')
    });
    // Focus lands with the caret after the name, not with the whole name selected, so the next key
    // typed can't silently replace it.
    const nameField = document.getElementById('modal-name');
    if (document.activeElement === nameField) nameField.setSelectionRange(nameField.value.length, nameField.value.length);
}

// The line under the Category field that says it's only a suggestion (and an amber outline on
// the field itself). Cleared as soon as the owner picks a category.
function showCategoryNote(suggestion) {
    const note = document.getElementById('modal-category-note');
    const select = document.getElementById('modal-category');
    note.textContent = suggestion.text || '';
    note.classList.toggle('hidden', !suggestion.text);
    select.classList.toggle('is-unconfirmed', !!suggestion.text);
}

// "More details": each detail is shown only when it makes sense for the piece's category (detailFieldApplies, js/outfit-suggest.js)
// and hidden entirely otherwise, and the whole section is hidden when none applies (an accessory). Hiding never clears a value: a
// hidden detail keeps what the piece already had, and is not written when the piece is saved.
function updateDetailFields(category) {
    const applicable = detailFieldsFor(category);
    ['warmth', 'formality', 'length', 'fit', 'layer', 'coverage'].forEach(field => {
        document.getElementById('detail-' + field).classList.toggle('hidden', !applicable.includes(field));
    });
    document.getElementById('modal-details').classList.toggle('hidden', false);        // always there: it also holds pattern, status, other colors and other occasions
}
function detailShown(field) { return !document.getElementById('detail-' + field).classList.contains('hidden'); }

// The values currently in the edit form.
function readEditForm() {
    return {
        name: document.getElementById('modal-name').value,
        category: document.getElementById('modal-category').value,
        occasion: document.getElementById('modal-occasion').value,
        season: document.getElementById('modal-season').value,
        color: document.getElementById('modal-color').value,
        otherColors: editOtherColors.join(','),
        pattern: document.getElementById('modal-pattern').value,
        patternStrength: document.getElementById('modal-pattern-strength').value,
        warmth: document.getElementById('modal-warmth').value,
        formality: document.getElementById('modal-formality').value,
        length: document.getElementById('modal-length').value,
        fit: document.getElementById('modal-fit').value,
        layer: document.getElementById('modal-layer').value,
        coverage: document.getElementById('modal-coverage').value,
        status: document.getElementById('modal-status').value,
        alsoOccasions: readAlsoOccasions().join(','),
        brand: document.getElementById('modal-brand').value, size: document.getElementById('modal-size').value,
        price: document.getElementById('modal-price').value, notes: document.getElementById('modal-notes').value,
        extras: JSON.stringify(readEditExtras())
    };
}

// Anything typed, picked, or reframed since the popup opened?
function isEditDirty() {
    if (!editSnapshot) return false;
    const now = readEditForm();
    return Object.keys(now).some(k => now[k] !== editSnapshot[k]) || PhotoFrame.isChanged();
}

// Close button, Cancel, Esc and a click outside all come here: nothing changed closes
// at once; unsaved changes ask before they're thrown away.
async function requestCloseEditModal() {
    if (document.getElementById('edit-modal').classList.contains('hidden')) return;
    if (isEditDirty() && !editSaving) {          // (a save in flight is not thrown away by closing)
        const discard = await confirmDialog({
            title: 'Discard your changes?',
            message: 'You changed this item but haven’t saved. If you close now, those changes are lost.',
            confirmLabel: 'Discard changes',
            cancelLabel: 'Keep editing'
        });
        if (!discard) return;
    }
    closeEditModal();
}

// The Pattern field follows the name while nothing is saved and the owner hasn't picked one: "Striped navy top" pre-fills
// Striped (labeled as a suggestion); a name with no pattern word, or two different ones, leaves it Unknown. A pattern that is
// already saved, or one the owner chose, is never replaced. Strength is never suggested. Nothing here saves anything.
// Pattern strength only means something for a patterned piece: it is greyed out for Unknown and Solid (what was chosen stays).
function updatePatternStrengthState() {
    const p = document.getElementById('modal-pattern').value;
    const on = p !== '' && p !== 'solid';
    const sel = document.getElementById('modal-pattern-strength');
    sel.disabled = !on;
    sel.title = on ? '' : 'Choose a pattern (not Solid) to set how strong it is';
}
// Opening the editor on an item: the Pattern field shows what is saved (Unknown when nothing, or an Unknown, is saved), and only an
// item whose pattern was NEVER set can then be given a labeled suggestion from its name (applyPatternFromName).
function initPatternField(item) {
    const savedPattern = normalizePattern(item.pattern);
    document.getElementById('modal-pattern').value = savedPattern === 'unknown' ? '' : savedPattern;
    patternTouched = false;
    patternFromName = false;
    applyPatternFromName(item.pattern);
}
// What the owner's Pattern choice writes: patternPatch, told whether Unknown was chosen by the owner in this window (patternTouched).
function patternFormPatch(existing) {
    return patternPatch(existing, document.getElementById('modal-pattern').value, patternTouched);
}

function applyPatternFromName(savedPattern) {
    const select = document.getElementById('modal-pattern');
    const suggestion = patternSuggestionFor(document.getElementById('modal-name').value, savedPattern);
    if (suggestion.kind === 'saved' || suggestion.kind === 'decided' || patternTouched) { patternFromName = false; showPatternNote(''); return; }
    if (suggestion.kind === 'guess') { select.value = suggestion.pattern; patternFromName = true; showPatternNote(suggestion.text); return; }
    if (patternFromName) select.value = '';                    // the name no longer says one: take back what the name had put there
    patternFromName = false;
    showPatternNote('');
}
function showPatternNote(text) {
    const note = document.getElementById('modal-pattern-note');
    note.textContent = text;
    note.classList.toggle('hidden', !text);
    document.getElementById('modal-pattern').classList.toggle('is-unconfirmed', !!text);
}

// The other colors follow the name while nothing is saved and the owner hasn't touched them: "Tan and blue striped maxi skirt" with a
// tan main color pre-fills blue (labeled as a suggestion); a name with no new color leaves them empty. Colors that are already
// saved, or that the owner added or changed, are never replaced. Nothing here saves anything.
function applyColorsFromName(savedOther) {
    const main = document.getElementById('modal-color').value;
    if (cleanOtherColors(savedOther, main).length || colorsTouched) { colorsFromName = false; showColorsNote(''); renderOtherColors(); return; }
    const suggested = suggestOtherColors(document.getElementById('modal-name').value, main);
    if (suggested.length) {
        editOtherColors = suggested;
        colorsFromName = true;
        showColorsNote(`Suggested from the name: ${suggested.map(nameOfColor).join(', ')}. Please check ${suggested.length === 1 ? 'it' : 'them'}.`);
    } else {
        if (colorsFromName) editOtherColors = [];              // the name no longer names one: take back what the name had put there
        colorsFromName = false;
        showColorsNote('');
    }
    renderOtherColors();
}
function showColorsNote(text) {
    const note = document.getElementById('modal-colors-note');
    note.textContent = text;
    note.classList.toggle('hidden', !text);
}
// One color picker per other color, each with a Remove button; at most three.
function renderOtherColors() {
    const box = document.getElementById('modal-other-colors');
    box.innerHTML = '';
    editOtherColors.forEach((hex, i) => {
        const row = document.createElement('div');
        row.className = 'other-color-row';
        const input = document.createElement('input');
        input.type = 'color';
        input.value = hex;
        input.setAttribute('aria-label', `Other color ${i + 1}`);
        input.addEventListener('input', () => { editOtherColors[i] = input.value; colorsTouched = true; colorsFromName = false; showColorsNote(''); });
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'other-color-remove';
        remove.setAttribute('aria-label', `Remove other color ${i + 1}`);
        remove.textContent = '×';
        remove.addEventListener('click', () => { editOtherColors.splice(i, 1); colorsTouched = true; colorsFromName = false; showColorsNote(''); renderOtherColors(); document.getElementById('modal-add-color-btn').focus(); });
        row.append(input, remove);
        box.appendChild(row);
    });
    document.getElementById('modal-add-color-btn').classList.toggle('hidden', editOtherColors.length >= OTHER_COLORS_MAX);
}

// ---- the read-only detail view ----
let detailItemId = null;
function openDetailModal(itemId) {
    const item = liveCloset.find(i => i.id === itemId);
    if (!item) return;
    detailItemId = itemId;
    const $ = (id) => document.getElementById(id);
    $('detail-title').textContent = item.name;
    $('detail-img').src = item.image || itemPhoto(item);
    $('detail-img').alt = item.noPhoto === true ? `Drawing of ${item.name}` : `Photo of ${item.name}`;
    const OCC = { casual: 'Casual', work: 'Work / professional', formal: 'Formal / evening', workout: 'Workout / active' };
    const SEASON = { 'all-season': 'All-season', summer: 'Summer', winter: 'Winter', spring: 'Spring', fall: 'Fall' };
    const colorName = (hex) => (typeof starterColorName === 'function' && starterColorName(hex)) || (typeof nameOfColor === 'function' ? nameOfColor(hex) : hex);
    const facts = [
        ['Kind', (item.category || '').replace(/^./, c => c.toUpperCase())],
        ['Occasion', OCC[item.occasion] || item.occasion],
        ['Season', SEASON[item.season] || item.season],
        ['Color', [item.color, ...cleanOtherColors(item.otherColors, item.color)].filter(Boolean).map(colorName).join(', ')],
        ['Pattern', item.pattern ? item.pattern.replace(/^./, c => c.toUpperCase()) : 'Not set'],
        ['Also good for', (Array.isArray(item.alsoOccasions) ? item.alsoOccasions : []).map(o => OCC[o] || o).join(', ')],
        ['Status', itemStatus(item) === 'laundry' ? 'In the laundry' : itemStatus(item) === 'archived' ? 'Archived' : ''],
        ['Brand', item.brand], ['Size', item.size], ['Price', item.price], ['Notes', item.notes]
    ].filter(([, v]) => v);
    const dl = $('detail-facts');
    dl.innerHTML = '';
    facts.forEach(([k, v]) => { const dt = document.createElement('dt'); dt.textContent = k; const dd = document.createElement('dd'); dd.textContent = v; dl.append(dt, dd); });
    if (item.demo === true) { const dt = document.createElement('dt'); dt.textContent = 'Demo'; const dd = document.createElement('dd'); dd.textContent = 'A sample piece. It doesn’t count in your wear stats.'; dl.append(dt, dd); }

    const h = pieceHistory({ itemId, schedule: typeof plannerOutfits !== 'undefined' ? plannerOutfits : {}, saved: liveSavedOutfits, todayKey: isoDateKey(new Date()) });
    $('detail-worn').textContent = wornSentence(h);
    const fill = (ul, rows) => { ul.innerHTML = ''; rows.forEach(t => { const li = document.createElement('li'); li.textContent = t; ul.appendChild(li); }); };
    fill($('detail-worn-list'), h.recentWorn.map(w => shortDate(w.date) + (w.label ? ' · ' + w.label : '')));
    const used = [];
    if (h.plannedCount) used.push(`Planned on ${pluralize(h.plannedCount, 'upcoming day')}`);
    if (h.savedOutfits.length) used.push(`${pluralize(h.savedOutfits.length, 'saved outfit')}`);
    $('detail-used').textContent = used.length ? used.join(' and ') + '.' : 'Not in any saved outfit or upcoming plan yet.';
    fill($('detail-used-list'), [...h.savedOutfits.map(n => 'Saved outfit: ' + n), ...h.nextPlanned.map(p => 'Planned ' + shortDate(p.date) + (p.label ? ' · ' + p.label : ''))]);

    $('detail-modal').classList.remove('hidden');
    ModalDialogs.open($('detail-modal'), {
        initialFocus: $('detail-edit-btn'),
        returnTo: () => cardForItem(itemId) || document.querySelector('.nav-btn[data-tab="closet-view"]')
    });
}
function closeDetailModal() {
    const modal = document.getElementById('detail-modal');
    if (modal.classList.contains('hidden')) return;
    modal.classList.add('hidden');
    ModalDialogs.close(modal);
    detailItemId = null;
}

function closeEditModal() {
    editOtherColors = [];
    colorsTouched = false;
    colorsFromName = false;
    patternTouched = false;
    patternFromName = false;
    PhotoFrame.unload();
    document.getElementById('edit-modal').classList.add('hidden');
    ModalDialogs.close(document.getElementById('edit-modal'));      // focus goes back to where it was
    currentEditingItemId = null;
    editFromTagQueue = false;
    editSnapshot = null;
    editSaving = false;
    editSaveStarted = false;
    document.getElementById('save-item-btn').disabled = false;
    renderClosetSaveStatus();                       // anything still saving or failed continues above the closet
}

async function saveEditModal() {
    if (!currentEditingItemId || editSaving) return;
    const existing = liveCloset.find(i => i.id === currentEditingItemId);
    if (!existing) return;

    const patch = {
        name: document.getElementById('modal-name').value.trim() || existing.name,
        category: document.getElementById('modal-category').value,
        occasion: document.getElementById('modal-occasion').value,
        season: document.getElementById('modal-season').value,
        color: document.getElementById('modal-color').value,
        ...otherColorsPatch(existing, editOtherColors, document.getElementById('modal-color').value),      // nothing is written for a piece that never had other colors
        ...patternFormPatch(existing),      // nothing is written for a piece whose pattern was never set, unless the owner chose Unknown themselves
        ...patternStrengthPatch(existing, document.getElementById('modal-pattern-strength').value),
        // optional details for Help me choose: a number, a word, or null when left as "Not set" (then it is estimated).
        // Only the details SHOWN for this kind of piece are written; one that is hidden keeps whatever the piece already had.
        ...(detailShown('warmth') ? { warmth: document.getElementById('modal-warmth').value === '' ? null : Number(document.getElementById('modal-warmth').value) } : {}),
        ...(detailShown('formality') ? { formality: document.getElementById('modal-formality').value === '' ? null : Number(document.getElementById('modal-formality').value) } : {}),
        ...(detailShown('length') ? { length: document.getElementById('modal-length').value || null } : {}),
        ...(detailShown('fit') ? { fit: document.getElementById('modal-fit').value || null } : {}),
        ...(detailShown('layer') ? { layer: document.getElementById('modal-layer').value || null } : {}),
        ...(detailShown('coverage') ? { coverage: document.getElementById('modal-coverage').value || null } : {}),        // shoes: open / closed / boot (a sandal is not worn in the cold)
        ...(document.getElementById('modal-status').value !== itemStatus(existing) ? { status: document.getElementById('modal-status').value } : {}),
        ...alsoOccasionsPatch(existing, readAlsoOccasions(), document.getElementById('modal-occasion').value),
        ...extraFieldsPatch(existing, readEditExtras()),
        ...carePatch(existing, { brand: document.getElementById('modal-brand').value, size: document.getElementById('modal-size').value, price: document.getElementById('modal-price').value, notes: document.getElementById('modal-notes').value }),
        tagged: true,
        ...(existing.categoryGuess ? { categoryGuess: null } : {}),   // saving confirms it: no longer a guess
        ...PhotoFrame.buildPatch()      // the framed picture, only if it was changed
    };
    const id = currentEditingItemId;
    const wasTagQueue = editFromTagQueue;
    const wasTagged = existing.tagged;
    const session = editSession;
    // The window stays open (with everything as typed) until the server confirms; Save can't be pressed twice meanwhile.
    editSaving = true;
    editSaveStarted = true;
    document.getElementById('save-item-btn').disabled = true;
    const op = () => Store.updateClosetItem(id, patch);       // one item document, merged: running it again changes nothing twice
    const ok = await closetSaves.run('item:' + id, op, { onFail: (err) => console.error('Saving the item failed', err) });
    if (editSession !== session || currentEditingItemId !== id) return;      // the window was closed (or moved on) while it saved: the line above the closet carries on
    editSaving = false;
    document.getElementById('save-item-btn').disabled = false;
    if (!ok) return;                                          // stays open: "Couldn’t save – try again"; nothing typed is lost
    // Tagging an item remembers its category as the suggestion for the next untagged one.
    if (!wasTagged) { lastTaggedCategory = patch.category; rememberLastNew(); }
    closeEditModal();
    if (wasTagQueue) { tagRun.done++; openNextUntaggedItem(); }
}

// Deleting a piece also takes it out of every planned day and saved outfit, so the
// confirmation spells that out first. Cancel changes nothing, and the edit popup
// (with anything typed in it) stays open.
async function deleteEditingItem() {
    if (!currentEditingItemId) return;
    return deletePiece(currentEditingItemId, 'edit');
}

// from: 'edit' (the Edit window is open) or 'detail' (the read-only window is).
async function deletePiece(id, from) {
    const item = liveCloset.find(i => i.id === id);
    if (!item) return;

    const impact = itemDeletionImpact(id, plannerOutfits, liveSavedOutfits);
    const text = describeItemDeletion(item.name, impact);
    const sure = await confirmDialog({
        title: `Delete “${item.name}”?`,
        message: text.message,
        details: text.details,
        note: 'Right after deleting you can press Undo for a few seconds.',
        confirmLabel: 'Delete piece'
    });
    if (!sure) return;
    if (from === 'edit') {
        if (currentEditingItemId !== id) return;      // the popup was closed in the meantime
        closeEditModal();
    } else {
        if (detailItemId !== id) return;
        closeDetailModal();
    }
    // What Undo needs to put everything back: the piece, the planned days it was on, and the saved outfits it was in.
    const savedItem = JSON.parse(JSON.stringify(item));
    const savedDays = Object.entries(typeof plannerOutfits !== 'undefined' ? plannerOutfits : {})
        .filter(([, list]) => (list || []).some(o => (o.itemIds || []).includes(id)))
        .map(([date, list]) => [date, JSON.parse(JSON.stringify(list))]);
    const savedOutfitsBefore = JSON.parse(JSON.stringify(liveSavedOutfits.filter(o => (o.itemIds || []).includes(id))));
    try {
        await Store.deleteClosetItem(id);
        await Store.removeItemFromSchedule(id);
        const outfits = await Store.getSavedOutfits();
        for (const outfit of outfits) {
            if (outfit.itemIds.includes(id)) {
                const itemIds = outfit.itemIds.filter(x => x !== id);
                if (itemIds.length === 0) await Store.deleteSavedOutfit(outfit.id);
                else await Store.addSavedOutfit({ ...outfit, itemIds });
            }
        }
        showUndoToast(`Deleted “${item.name}”.`, async () => {
            await Store.addClosetItem(savedItem);
            for (const [date, list] of savedDays) await Store.setScheduleOutfits(date, list);
            for (const o of savedOutfitsBefore) await Store.addSavedOutfit(o);
        });
    } catch (err) {
        console.error('Deleting an item failed', err);
        await confirmDialog({
            title: 'Couldn’t finish deleting',
            message: `Something went wrong while deleting “${item.name}”. Check your connection and try again.`,
            confirmLabel: 'OK',
            cancelLabel: '',
            danger: false
        });
    }
}

// --- Saved outfits builder (Closet tab) ---

// "Build an outfit" mode. The closet cards themselves become the picker: each shows
// its name and a checkbox, tapping one selects it (it doesn't open the editor), and a
// bar above them shows how many are selected, which ones (by name), and holds the
// name field and Save button. Category/season filters still work, so a big closet can
// be searched while the selection is kept.

function setCardSelected(card, selected) {
    card.classList.toggle('selected', selected);
    card.setAttribute('aria-checked', String(selected));
}

function cardForItem(itemId) {
    return [...document.querySelectorAll('#full-closet-grid .closet-card')].find(c => c.dataset.itemId === itemId);
}

function setBuildMode(on) {
    if (buildMode === on) return;
    buildMode = on;
    if (on && closetMode !== 'pieces') { closetMode = 'pieces'; applyClosetMode(); }       // the builder picks from pieces
    const bar = document.getElementById('build-bar');
    bar.classList.toggle('hidden', !on);
    document.getElementById('closet-view').classList.toggle('is-building', on);
    document.querySelectorAll('.build-trigger').forEach(b => {
        b.classList.toggle('hidden', on);
        b.setAttribute('aria-expanded', String(on));
    });
    if (!on) {
        if (typeof HelpChoose !== 'undefined') HelpChoose.reset();
        outfitBuilderSelectedIds = [];
        outfitBuilderEditingId = null;
        document.getElementById('outfit-name-input').value = '';
        setBuilderMessage('');
    }
    renderCloset();
    renderBuildBar();
    if (on) {
        bar.scrollIntoView({ block: 'nearest', behavior: 'smooth' });   // visible even if started from the lower button
        bar.focus({ preventScroll: true });                              // so a screen reader announces the builder
    }
}

// Done: leaves the mode, asking first if there's an unsaved outfit in progress.
async function requestExitBuildMode() {
    const n = outfitBuilderSelectedIds.length;
    const nameTyped = document.getElementById('outfit-name-input').value.trim() !== '';
    if (n > 0 || nameTyped) {
        const leave = await confirmDialog({
            title: 'Stop building this outfit?',
            message: n > 0
                ? `Your ${pluralize(n, 'selected piece')} won’t be saved as an outfit.`
                : 'The name you typed won’t be saved.',
            confirmLabel: 'Discard outfit',
            cancelLabel: 'Keep building'
        });
        if (!leave) return;
    }
    setBuildMode(false);
    const trigger = [...document.querySelectorAll('.build-trigger')].find(b => b.offsetParent !== null);
    if (trigger) trigger.focus({ preventScroll: true });
}

function toggleBuildSelection(itemId, card) {
    const was = outfitBuilderSelectedIds.includes(itemId);
    outfitBuilderSelectedIds = was
        ? outfitBuilderSelectedIds.filter(id => id !== itemId)
        : [...outfitBuilderSelectedIds, itemId];
    setCardSelected(card, !was);        // updated in place, so keyboard focus stays on this card
    setBuilderMessage('');
    renderBuildBar();
}

// The bar's count and the list of selected pieces (by name, head to toe).
function renderBuildBar() {
    if (!buildMode) return;
    // A piece deleted elsewhere drops out of the selection.
    const known = new Set(liveCloset.map(i => i.id));
    outfitBuilderSelectedIds = outfitBuilderSelectedIds.filter(id => known.has(id));

    const n = outfitBuilderSelectedIds.length;
    document.getElementById('build-count').textContent = `${pluralize(n, 'piece')} selected`;
    updateBuilderSaveState();
    document.getElementById('build-bar').classList.toggle('has-selection', n > 0);   // phones then hide the long hint

    const box = document.getElementById('build-selected');
    box.innerHTML = '';
    if (n === 0) {
        box.innerHTML = '<span class="build-empty">Nothing selected yet.</span>';
        return;
    }
    const selectedItems = sortHeadToToe(outfitBuilderSelectedIds.map(id => liveCloset.find(i => i.id === id)).filter(Boolean));
    selectedItems.forEach(item => {
        // Each chip says what kind of piece it is; if two selected pieces share a name
        // (and a kind), it adds the occasion and season so they can be told apart.
        const twin = selectedItems.some(o => o !== item && o.name === item.name && o.category === item.category);
        const meta = [item.demo === true ? 'Demo' : '', item.category, ...(twin ? [item.occasion, item.season] : [])].filter(Boolean).join(' · ');
        const chip = document.createElement('span');
        chip.className = 'build-chip';
        chip.title = `${item.name} (${meta})`;
        const img = document.createElement('img');
        img.src = itemPhoto(item);
        img.alt = '';
        const label = document.createElement('span');
        label.className = 'build-chip-text';
        const name = document.createElement('span');
        name.className = 'build-chip-name';
        name.textContent = item.name;
        const kind = document.createElement('span');
        kind.className = 'build-chip-meta';
        kind.textContent = meta;
        label.append(name, kind);
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'build-chip-remove';
        remove.setAttribute('aria-label', `Remove ${item.name} from this outfit`);
        remove.textContent = '×';
        remove.addEventListener('click', () => {
            outfitBuilderSelectedIds = outfitBuilderSelectedIds.filter(id => id !== item.id);
            const card = cardForItem(item.id);
            if (card) setCardSelected(card, false);
            setBuilderMessage('');
            renderBuildBar();
            document.getElementById('build-bar').focus({ preventScroll: true });   // the chip that had focus is gone
        });
        chip.append(img, label, remove);
        box.appendChild(chip);
    });
}

// Save outfit is only pressable with a piece and a name; the line under it says what is missing, or warns softly about a repeated name
// or a missing bottom / shoes (never a block).
function updateBuilderSaveState() {
    const btn = document.getElementById('save-outfit-btn');
    const hint = document.getElementById('build-save-hint');
    if (!btn || !hint) return;
    const n = outfitBuilderSelectedIds.length;
    const name = document.getElementById('outfit-name-input').value.trim();
    document.getElementById('build-count').classList.toggle('is-zero', n === 0);
    btn.disabled = n === 0 || !name;
    const bits = [];
    if (n === 0) bits.push('Pick at least one piece to save this outfit.');
    else if (!name) bits.push('Give it a name to save it.');
    if (name && liveSavedOutfits.some(o => o.id !== outfitBuilderEditingId && sameOutfitName(o.name, name))) bits.push(`You already have an outfit called “${name}”. You can still save this one.`);
    if (n > 0) {
        const gaps = outfitGaps(outfitBuilderSelectedIds.map(id => liveCloset.find(i => i.id === id)).filter(Boolean));
        if (gaps.length) bits.push(`No ${gaps.join(' or ')} yet. That's fine if it's on purpose.`);
    }
    hint.textContent = bits.join(' ');
    document.querySelector('#build-bar .build-title').textContent = outfitBuilderEditingId ? 'Changing a saved outfit' : 'New saved outfit';
}

// The line under the pieces that says why Save outfit didn't save, or that it did.
// kind: 'error' | 'success' | '' (empty text hides it).
function setBuilderMessage(text, kind = '', retry = null) {
    const el = document.getElementById('outfit-builder-message');
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('hidden', !text);
    el.classList.toggle('is-error', kind === 'error');
    el.classList.toggle('is-success', kind === 'success');
    if (retry) {                                    // "try again" after a failed save
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'link-btn save-status-retry';
        btn.textContent = 'try again';
        btn.setAttribute('aria-label', 'Try saving the outfit again');
        btn.addEventListener('click', retry);
        el.append(' ', btn);
    }
    if (kind !== 'error') document.getElementById('outfit-name-input').removeAttribute('aria-invalid');
}

// What's wrong with the outfit being built, or '' if it's ready to save. Pieces are
// checked first, then the name.
function outfitBuilderProblem(name, pieceCount) {
    if (pieceCount === 0) return 'Pick at least one piece.';
    if (!name) return 'Give the outfit a name first.';
    return '';
}

// ---- Saving feedback for saved outfits (js/save-state.js) ----
// "Saved" only appears once the server has confirmed the outfit (not the moment Save outfit is pressed).
let lastBuilderOutfitName = '';
const outfitSaves = createSaveTracker({ onChange: (state) => {
    if (!buildMode && state.status !== 'failed') return;             // the builder was left: nothing to say in it
    if (state.status === 'saving') setBuilderMessage(state.slow ? SAVE_TEXT.slow : `Saving “${lastBuilderOutfitName}”…`);
    else if (state.status === 'saved') setBuilderMessage(`Saved “${lastBuilderOutfitName}”. Pick more pieces to build another outfit.`, 'success');
    else if (state.status === 'failed') setBuilderMessage('Couldn’t save the outfit –', 'error', () => outfitSaves.retryFailed());
} });
warnBeforeLeavingWhileSaving(outfitSaves);

async function saveOutfitFromBuilder() {
    if (outfitBuilderBusy) return;
    const nameInput = document.getElementById('outfit-name-input');
    const name = nameInput.value.trim();

    // Nothing is cleared when something is missing: the pieces and name stay as they were.
    const problem = outfitBuilderProblem(name, outfitBuilderSelectedIds.length);
    if (problem) {
        setBuilderMessage(problem, 'error');
        if (!name && outfitBuilderSelectedIds.length > 0) {
            nameInput.setAttribute('aria-invalid', 'true');
            nameInput.focus();
        }
        return;
    }

    outfitBuilderBusy = true;
    const editingId = outfitBuilderEditingId;
    const others = liveSavedOutfits.filter(o => o.id !== editingId);
    // The same name with the same pieces is already saved: saving again would be a silent duplicate, so ask first.
    if (findDuplicateSavedOutfit(others, name, outfitBuilderSelectedIds)) {
        const again = await confirmDialog({
            title: 'You already saved this outfit',
            message: `“${name}” with these same pieces is already in your saved outfits. Save another copy?`,
            confirmLabel: 'Save another copy', cancelLabel: 'Don’t save', danger: false
        });
        if (!again) { outfitBuilderBusy = false; return; }                 // nothing is cleared: the pieces and name stay
    } else if (others.some(o => sameOutfitName(o.name, name))) {
        const same = await confirmDialog({
            title: 'Another outfit has this name',
            message: `You already have a saved outfit called “${name}”, with different pieces. Use the same name anyway?`,
            confirmLabel: 'Use this name', cancelLabel: 'Change the name', danger: false
        });
        if (!same) { outfitBuilderBusy = false; nameInput.focus(); return; }
    }
    const itemIds = [...outfitBuilderSelectedIds];
    const rawName = nameInput.value;
    // The id is fixed here, so "try again" overwrites this same saved outfit instead of adding a second one.
    const outfit = { id: editingId || 'outfit_' + Date.now() + Math.random().toString(36).slice(2, 6), name, itemIds };
    lastBuilderOutfitName = name;
    const saving = outfitSaves.run(outfit.id, () => Store.addSavedOutfit(outfit));
    if (editingId) {
        // A changed outfit goes back to the Outfits list. The builder closes as it is (never re-titled "New saved outfit" first).
        outfitBuilderBusy = false;
        setBuildMode(false);
        setClosetMode('outfits');
    } else {
        outfitBuilderEditingId = null;
        nameInput.value = '';
        outfitBuilderSelectedIds = [];
        renderCloset();
        renderBuildBar();
        outfitBuilderBusy = false;
    }

    // If the save fails, give the user their pieces and name back.
    saving.then(ok => {
        if (ok) return;
        console.error('Saving an outfit failed');
        if (!nameInput.value && outfitBuilderSelectedIds.length === 0) {
            setBuildMode(true);                  // (in case they pressed Done in the meantime)
            nameInput.value = rawName;
            outfitBuilderEditingId = editingId;
            outfitBuilderSelectedIds = itemIds;
            renderCloset();
            renderBuildBar();
            // The pieces and name are back in the form, so pressing Save outfit IS the retry. The failed attempt is
            // forgotten so a second "try again" can't save the same outfit twice.
            outfitSaves.forget(outfit.id);
            setBuilderMessage(`Couldn’t save “${name}”. Your pieces and the name are back – press Save outfit to try again.`, 'error');
        }
    });
}

async function deleteSavedOutfit(outfit) {
    const sure = await confirmDialog({
        title: `Delete “${outfit.name}”?`,
        message: 'This saved outfit will be deleted. Your clothing pieces and any days you already planned with it are not affected.',
        confirmLabel: 'Delete outfit'
    });
    if (!sure) return false;
    try {
        const copy = JSON.parse(JSON.stringify(outfit));
        await Store.deleteSavedOutfit(outfit.id);
        showUndoToast(`Deleted the saved outfit “${outfit.name}”.`, () => Store.addSavedOutfit(copy));
        return true;
    } catch (err) {
        console.error('Deleting a saved outfit failed', err);
        await confirmDialog({ title: 'Couldn’t delete the outfit', message: 'Something went wrong. Please try again.', confirmLabel: 'OK', cancelLabel: '', danger: false });
        return false;
    }
}

// The ids of pieces that were ever marked as worn (for the "Never worn" filter).
function wornPieceIds() {
    const ids = new Set();
    if (typeof plannerOutfits === 'undefined') return ids;
    Object.values(plannerOutfits).forEach(list => (list || []).forEach(o => { if (o.worn === true) (o.itemIds || []).forEach(id => ids.add(id)); }));
    return ids;
}

// ---- A saved outfit's own window: its pieces, rename, plan it, change its pieces, delete ----
let openOutfitId = null;
document.addEventListener('DOMContentLoaded', () => {
    const sel = document.getElementById('outfit-cover-select');
    if (sel) sel.addEventListener('change', () => {
        const outfit = liveSavedOutfits.find(o => o.id === openOutfitId);
        if (outfit) Store.addSavedOutfit({ ...outfit, coverId: sel.value }).catch(err => console.error('Setting the cover failed', err));
    });
});
function openOutfitModal(outfitId) {
    const outfit = liveSavedOutfits.find(o => o.id === outfitId);
    if (!outfit) return;
    openOutfitId = outfitId;
    const $ = (id) => document.getElementById(id);
    $('outfit-modal-title').textContent = outfit.name;
    const pieces = sortHeadToToe(outfit.itemIds.map(id => liveCloset.find(i => i.id === id)).filter(Boolean));
    const box = $('outfit-modal-pieces');
    box.innerHTML = '';
    pieces.forEach(p => {
        const row = document.createElement('div');
        row.className = 'outfit-modal-piece';
        const img = document.createElement('img'); img.src = itemPhoto(p); img.alt = '';
        const name = document.createElement('span'); name.textContent = p.name;
        row.append(img, name);
        box.appendChild(row);
    });
    const missing = outfit.itemIds.length - pieces.length;
    const gaps = outfitGaps(pieces);
    $('outfit-modal-note').textContent = [
        pieces.length ? '' : 'None of this outfit’s pieces are in your closet any more.',
        missing && pieces.length ? `${pluralize(missing, 'piece')} from this outfit ${missing === 1 ? 'is' : 'are'} no longer in your closet.` : '',
        gaps.length ? `No ${gaps.join(' or ')} in this outfit. That's fine if it's on purpose.` : ''
    ].filter(Boolean).join(' ');
    const coverSel = $('outfit-cover-select');
    coverSel.innerHTML = '';
    pieces.forEach(p => { const o = document.createElement('option'); o.value = p.id; o.textContent = p.name; coverSel.appendChild(o); });
    const cur = outfitCover(outfit, pieces);
    if (cur) coverSel.value = cur.id;
    $('outfit-cover-row').classList.toggle('hidden', pieces.length < 2);
    $('outfit-rename-input').value = outfit.name;
    $('outfit-rename-msg').textContent = '';
    $('outfit-plan-msg').textContent = '';
    $('outfit-plan-date').value = typeof isoDateKey === 'function' ? isoDateKey(new Date()) : '';
    const modal = $('outfit-modal');
    modal.classList.remove('hidden');
    ModalDialogs.open(modal, {
        initialFocus: $('outfit-plan-date'),
        returnTo: () => document.querySelector(`[data-outfit-open="${outfitId}"]`) || document.querySelector('.nav-btn[data-tab="closet-view"]')
    });
}
function closeOutfitModal() {
    const modal = document.getElementById('outfit-modal');
    if (modal.classList.contains('hidden')) return;
    modal.classList.add('hidden');
    ModalDialogs.close(modal);
    openOutfitId = null;
}
async function renameOpenOutfit() {
    const outfit = liveSavedOutfits.find(o => o.id === openOutfitId);
    const msg = document.getElementById('outfit-rename-msg');
    if (!outfit) return;
    const name = document.getElementById('outfit-rename-input').value.trim();
    if (!name) { msg.textContent = 'Type a name first.'; return; }
    if (name === outfit.name) { msg.textContent = 'That is already its name.'; return; }
    if (liveSavedOutfits.some(o => o.id !== outfit.id && sameOutfitName(o.name, name))) {
        const ok = await confirmDialog({ title: 'Another outfit has this name', message: `You already have a saved outfit called “${name}”. Use the same name anyway?`, confirmLabel: 'Use this name', cancelLabel: 'Change the name', danger: false });
        if (!ok) return;
    }
    try {
        await Store.addSavedOutfit({ ...outfit, name });
        document.getElementById('outfit-modal-title').textContent = name;
        msg.textContent = `Renamed to “${name}”.`;
    } catch (err) {
        console.error('Renaming a saved outfit failed', err);
        msg.textContent = 'Couldn’t rename it. Try again.';
    }
}
function planOpenOutfit() {
    const outfit = liveSavedOutfits.find(o => o.id === openOutfitId);
    const msg = document.getElementById('outfit-plan-msg');
    const date = document.getElementById('outfit-plan-date').value;
    if (!outfit) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { msg.textContent = 'Pick a day first.'; return; }
    if (typeof copyOutfitToDates !== 'function') { msg.textContent = 'The Planner isn’t ready yet. Try again in a moment.'; return; }
    const r = copyOutfitToDates({ label: '', itemIds: outfit.itemIds, flagsOff: false }, [date]);
    msg.textContent = '';
    if (!r.added) { msg.textContent = `${shortDate(date)} already has this outfit.`; return; }
    msg.append(`Added to ${shortDate(date)}. `);
    const view = document.createElement('button');
    view.type = 'button'; view.className = 'link-btn';
    view.textContent = 'View in Planner';
    view.addEventListener('click', () => {
        closeOutfitModal();
        const tab = document.querySelector('.nav-btn[data-tab="calendar-view"]');
        if (tab) tab.click();
        if (typeof openDayForPlanning === 'function') openDayForPlanning(date);
    });
    msg.appendChild(view);
}
async function changeOpenOutfitPieces() {
    const outfit = liveSavedOutfits.find(o => o.id === openOutfitId);
    if (!outfit) return;
    if (buildMode && (outfitBuilderSelectedIds.length || document.getElementById('outfit-name-input').value.trim())) {
        const go = await confirmDialog({ title: 'Replace the outfit you are building?', message: 'What you have selected now won’t be saved.', confirmLabel: 'Replace it', cancelLabel: 'Keep building', danger: false });
        if (!go) return;
    }
    closeOutfitModal();
    document.getElementById('closet-view').classList.contains('hidden') && document.querySelector('.nav-btn[data-tab="closet-view"]').click();
    setBuildMode(true);
    outfitBuilderEditingId = outfit.id;
    outfitBuilderSelectedIds = outfit.itemIds.filter(id => liveCloset.some(i => i.id === id));
    document.getElementById('outfit-name-input').value = outfit.name;
    setBuilderMessage('');
    renderCloset();
    renderBuildBar();
}

function renderSavedOutfitsList() {
    const list = document.getElementById('saved-outfits-list');
    if (!list) return;
    list.innerHTML = '';

    if (liveSavedOutfits.length === 0) {
        const box = document.createElement('div');
        box.className = 'empty-state';
        const h = document.createElement('h3'); h.textContent = 'No saved outfits yet';
        const p = document.createElement('p');
        if (liveCloset.length === 0) {
            p.textContent = 'Add clothes first.';
            box.append(h, p);
        } else {
            p.textContent = 'Pieces you like together.';
            const make = document.createElement('button');
            make.type = 'button'; make.className = 'primary-btn'; make.textContent = 'New outfit';
            make.addEventListener('click', () => setBuildMode(true));
            box.append(h, p, make);
        }
        list.appendChild(box);
        return;
    }

    const shown = pinnedFirst(liveSavedOutfits).filter(o => outfitMatches(o.itemIds.map(id => liveCloset.find(i => i.id === id)).filter(Boolean), { occasion: activeOccasion, season: activeSeason }));
    if (closetMode === 'outfits') {
        const count = document.getElementById('closet-count');
        if (count) count.textContent = liveSavedOutfits.length ? (shown.length === liveSavedOutfits.length ? pluralize(shown.length, 'outfit') : `Showing ${shown.length} of ${pluralize(liveSavedOutfits.length, 'outfit')}`) : '';
        renderFilterChips();
    }
    if (shown.length === 0) {
        const none = document.createElement('div');
        none.className = 'empty-state';
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'primary-btn'; b.textContent = 'Clear filters';
        b.addEventListener('click', () => { activeOccasion = 'all'; activeSeason = 'all'; document.getElementById('occasion-filter').value = 'all'; document.getElementById('season-filter').value = 'all'; rememberCloset(); renderSavedOutfitsList(); renderCloset(); });
        none.append(Object.assign(document.createElement('h3'), { textContent: 'No outfits match' }), b);
        list.appendChild(none);
        return;
    }
    shown.forEach(outfit => {
        const card = document.createElement('div');
        card.className = 'saved-outfit-card' + (outfit.pinned === true ? ' is-pinned' : '');
        const pieces = sortHeadToToe(outfit.itemIds
            .map(id => liveCloset.find(i => i.id === id))
            .filter(Boolean));
        const cover = outfitCover(outfit, pieces);
        const thumbs = (cover ? [cover, ...pieces.filter(p => p !== cover)] : pieces).map((i, n) => `<img src="${itemPhoto(i)}" alt="" class="${n === 0 && outfit.coverId ? 'is-cover' : ''}">`).join('');
        // The thumbnails are the only place the pieces show, so they are described once, in words
        // ("Pieces: Blue top, Black skirt"), and the pictures themselves stay silent.
        card.innerHTML = `
            <div class="saved-outfit-thumbs" aria-hidden="true">${thumbs}</div>
            <button type="button" class="saved-outfit-open" data-outfit-open="${escapeHtml(outfit.id)}" aria-label="Open saved outfit ${escapeHtml(outfit.name)}">${escapeHtml(outfit.name)}</button>
            <span class="sr-only saved-outfit-pieces"></span>
            <button type="button" class="pin-btn" aria-pressed="${outfit.pinned === true}" aria-label="${outfit.pinned === true ? 'Unpin' : 'Pin'} ${escapeHtml(outfit.name)}" title="${outfit.pinned === true ? 'Unpin' : 'Pin to the top'}"><span aria-hidden="true">${outfit.pinned === true ? 'Pinned' : 'Pin'}</span></button>
        `;
        card.querySelector('.saved-outfit-pieces').textContent = outfitPiecesSummary(pieces.map(i => i.name));
        card.querySelector('.pin-btn').addEventListener('click', () => { Store.addSavedOutfit({ ...outfit, pinned: outfit.pinned !== true }).catch(err => console.error('Pinning failed', err)); });
        card.addEventListener('click', (e) => { if (!e.target.closest('.pin-btn')) openOutfitModal(outfit.id); });
        list.appendChild(card);
    });
}
