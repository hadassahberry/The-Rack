// Firestore-backed Store, scoped to the signed-in user (js/auth.js calls
// Store.setUid() once auth resolves). Firebase itself loads as an ES module
// (js/firebase-init.js) and publishes window.Firebase + a 'firebase-ready'
// event, since this file is a classic script. waitForFirebase() bridges that
// gap regardless of which of the two finishes loading first.
function waitForFirebase() {
    if (window.Firebase) return Promise.resolve(window.Firebase);
    return new Promise((resolve) => {
        window.addEventListener('firebase-ready', () => resolve(window.Firebase), { once: true });
    });
}

let currentUid = null;

const Store = {
    getUid() { return currentUid; },
    setUid(uid) {
        currentUid = uid;
        // Before preferences were kept per account, one device-wide copy lived under "rack_prefs". It could belong to
        // any account that had used this browser, so it is never read again: removed, and each account's own
        // settings arrive from the account (and are then remembered under that account's own key, below).
        try { localStorage.removeItem('rack_prefs'); } catch (e) { /* storage unavailable */ }
    },

    async _collection(name) {
        const { db, dbFns } = await waitForFirebase();
        return dbFns.collection(db, 'users', currentUid, name);
    },

    async _doc(name, id) {
        const { db, dbFns } = await waitForFirebase();
        return dbFns.doc(db, 'users', currentUid, name, id);
    },

    // onSnapshot right after sign-in can transiently fail with
    // permission-denied before Firestore's internal credential provider has
    // finished picking up the freshly-signed-in auth token (a known Firebase
    // Web SDK race) — and Firestore treats permission-denied as terminal, it
    // won't retry on its own. Retry a few times with backoff so a cold-start
    // sign-in doesn't leave a listener silently dead.
    _subscribe(name, mapFn, callback, attempt = 0) {
        waitForFirebase().then(async ({ dbFns }) => {
            dbFns.onSnapshot(await this._collection(name), (snap) => {
                // The second argument says whether this answer came from the server (fromCache false) or only from a
                // copy kept on this device, so code that must not act on a not-yet-loaded (empty) answer can tell.
                callback(mapFn(snap), { fromCache: snap.metadata ? snap.metadata.fromCache : undefined });
            }, (err) => {
                if (err.code === 'permission-denied' && attempt < 5) {
                    setTimeout(() => this._subscribe(name, mapFn, callback, attempt + 1), 500 * (attempt + 1));
                } else {
                    console.error(`Store: live listener for "${name}" failed`, err);
                }
            });
        });
    },

    // ---- Closet ----
    async getCloset() {
        const { dbFns } = await waitForFirebase();
        const snap = await dbFns.getDocs(await this._collection('closet'));
        return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    },
    async addClosetItem(item) {
        const { dbFns } = await waitForFirebase();
        await dbFns.setDoc(await this._doc('closet', item.id), item);
    },
    async updateClosetItem(id, patch) {
        const { dbFns } = await waitForFirebase();
        await dbFns.setDoc(await this._doc('closet', id), patch, { merge: true });
    },
    async deleteClosetItem(id) {
        const { dbFns } = await waitForFirebase();
        await dbFns.deleteDoc(await this._doc('closet', id));
    },
    // Several pieces at once (the starter closet, the demo pieces): all arrive together or not at all.
    async addClosetItems(items) {
        const { db, dbFns } = await waitForFirebase();
        const batch = dbFns.writeBatch(db);
        for (const item of items) batch.set(await this._doc('closet', item.id), item);
        await batch.commit();
    },
    // "Remove demo pieces": one action. What is removed is worked out by planDemoCleanup (js/starter-closet.js): the demo
    // pieces, planned outfits and saved outfits made only of demo pieces; mixed ones keep their real pieces; nothing else
    // is touched. Plans and saved outfits are fixed first and the demo pieces deleted last, so if something fails halfway
    // the demo pieces are still there to remove again, and nothing real was ever deleted.
    async removeDemoData() {
        const plan = planDemoCleanup({ closet: await this.getCloset(), schedule: await this.getScheduleDetail(), saved: await this.getSavedOutfits() });
        for (const { date, outfits } of plan.scheduleWrites) await this.setScheduleOutfits(date, outfits);
        for (const id of plan.savedDeletes) await this.deleteSavedOutfit(id);
        for (const outfit of plan.savedWrites) await this.addSavedOutfit(outfit);
        const { db, dbFns } = await waitForFirebase();
        for (let i = 0; i < plan.itemIds.length; i += 400) {
            const batch = dbFns.writeBatch(db);
            for (const id of plan.itemIds.slice(i, i + 400)) batch.delete(await this._doc('closet', id));
            await batch.commit();
        }
        return plan.counts;
    },
    onClosetChange(callback) {
        this._subscribe('closet', (snap) => snap.docs.map(d => ({ id: d.id, ...d.data() })), callback);
    },

    // ---- Schedule (keyed by ISO date) ----
    // A day holds a list of outfits: [{ id, label, itemIds, flagsOff?, worn? }].
    // `label` is the activity ("Class"); `flagsOff` hides repeat warnings for
    // that outfit; `worn` is set only when the owner marks the outfit as worn
    // (planning alone is never treated as wearing, and nothing already saved
    // is turned into "worn" automatically). Days saved before outfits existed hold only { itemIds };
    // they're read as one unlabeled outfit, so nothing needs migrating.
    // Each day's document also keeps a flat `itemIds` (every item across its
    // outfits) so older copies of the app still show the right items.
    _outfitsFromDoc(data) {
        if (Array.isArray(data.outfits)) {
            return data.outfits.map(o => ({
                id: o.id || 'main',
                label: o.label || '',
                itemIds: Array.isArray(o.itemIds) ? o.itemIds : [],
                flagsOff: !!o.flagsOff,
                worn: !!o.worn,          // only ever true if the owner marked it as worn
                // when the activity was last saved on this outfit (orders the Activity dropdown); older plans have none
                ...(Number.isFinite(o.labelAt) ? { labelAt: o.labelAt } : {})
            }));
        }
        if (Array.isArray(data.itemIds) && data.itemIds.length) {
            return [{ id: 'main', label: '', itemIds: data.itemIds, flagsOff: false, worn: false }];
        }
        return [];
    },
    _scheduleDetailFromSnap(snap) {
        const byDate = {};
        snap.docs.forEach(d => {
            const outfits = this._outfitsFromDoc(d.data());
            if (outfits.length) byDate[d.id] = outfits;
        });
        return byDate;
    },
    // { 'YYYY-MM-DD': [itemId, ...] } — every item planned that day, across its outfits.
    flattenSchedule(byDate) {
        const flat = {};
        for (const [date, outfits] of Object.entries(byDate)) {
            const ids = [...new Set(outfits.flatMap(o => o.itemIds))];
            if (ids.length) flat[date] = ids;
        }
        return flat;
    },
    async getScheduleDetail() {
        const { dbFns } = await waitForFirebase();
        return this._scheduleDetailFromSnap(await dbFns.getDocs(await this._collection('schedule')));
    },
    async getSchedule() {
        return this.flattenSchedule(await this.getScheduleDetail());
    },
    // Replaces a day's outfits. An empty list removes the day.
    async setScheduleOutfits(dateKey, outfits) {
        const { dbFns } = await waitForFirebase();
        if (outfits.length === 0) {
            await dbFns.deleteDoc(await this._doc('schedule', dateKey));
            return;
        }
        const clean = outfits.map(o => ({
            id: o.id,
            label: String(o.label || '').trim().slice(0, 40),
            itemIds: [...new Set(o.itemIds)],
            ...(o.flagsOff ? { flagsOff: true } : {}),
            ...(o.worn ? { worn: true } : {}),
            ...(o.label && Number.isFinite(o.labelAt) ? { labelAt: o.labelAt } : {})
        }));
        await dbFns.setDoc(await this._doc('schedule', dateKey), {
            outfits: clean,
            itemIds: [...new Set(clean.flatMap(o => o.itemIds))]
        });
    },
    // Used when an item is deleted from the closet: take it out of every planned outfit.
    async removeItemFromSchedule(itemId) {
        const byDate = await this.getScheduleDetail();
        for (const [date, outfits] of Object.entries(byDate)) {
            if (!outfits.some(o => o.itemIds.includes(itemId))) continue;
            const next = outfits
                .map(o => ({ ...o, itemIds: o.itemIds.filter(id => id !== itemId) }))
                .filter(o => o.itemIds.length > 0 || o.label);     // drop outfits left empty and unlabeled
            await this.setScheduleOutfits(date, next);
        }
    },
    // Live updates: callback receives { 'YYYY-MM-DD': [outfit, ...] }.
    onScheduleChange(callback) {
        this._subscribe('schedule', (snap) => this._scheduleDetailFromSnap(snap), callback);
    },

    // ---- Saved outfits ----
    async getSavedOutfits() {
        const { dbFns } = await waitForFirebase();
        const snap = await dbFns.getDocs(await this._collection('savedOutfits'));
        return snap.docs.map(d => ({ id: d.id, ...d.data() }));
    },
    async addSavedOutfit(outfit) {
        const { dbFns } = await waitForFirebase();
        await dbFns.setDoc(await this._doc('savedOutfits', outfit.id), outfit);
    },
    async deleteSavedOutfit(id) {
        const { dbFns } = await waitForFirebase();
        await dbFns.deleteDoc(await this._doc('savedOutfits', id));
    },
    onSavedOutfitsChange(callback) {
        this._subscribe('savedOutfits', (snap) => snap.docs.map(d => ({ id: d.id, ...d.data() })), callback);
    },

    // ---- Trips ----
    // users/{uid}/trips/{tripId}: { name, destination, start, end, packed: { pieceId: true | false }, createdAt } (js/trip-logic.js).
    // A trip's days are ordinary planner days (the schedule collection); only the trip itself and which pieces are ticked
    // off its packing checklist are stored here. The checklist itself is never stored: it is worked out from the planner.
    async getTrips() {
        const { dbFns } = await waitForFirebase();
        const snap = await dbFns.getDocs(await this._collection('trips'));
        return snap.docs.map(d => normalizeTrip(d.id, d.data())).filter(Boolean).sort((a, b) => a.start.localeCompare(b.start));
    },
    async saveTrip(trip) {
        const { dbFns } = await waitForFirebase();
        await dbFns.setDoc(await this._doc('trips', trip.id), trip);
    },
    async deleteTrip(id) {
        const { dbFns } = await waitForFirebase();
        await dbFns.deleteDoc(await this._doc('trips', id));
    },
    // Ticks or unticks one piece on a trip's packing checklist. A MERGE of just that piece, so two devices ticking different
    // pieces never overwrite each other, and ticking the same piece again writes the same thing (no duplicate entry).
    async setTripPacked(tripId, pieceId, checked) {
        const { dbFns } = await waitForFirebase();
        await dbFns.setDoc(await this._doc('trips', tripId), { packed: { [pieceId]: !!checked } }, { merge: true });
    },
    // The "other things to pack" on a trip (a name and a count each): merged into the trip, so ticks and the rest are untouched.
    async setTripExtras(tripId, extras) {
        const { dbFns } = await waitForFirebase();
        await dbFns.setDoc(await this._doc('trips', tripId), { extras }, { merge: true });
    },
    onTripsChange(callback) {
        this._subscribe('trips', (snap) => snap.docs.map(d => normalizeTrip(d.id, d.data())).filter(Boolean).sort((a, b) => a.start.localeCompare(b.start)), callback);
    },
    // The trips as last seen on this device, per ACCOUNT, so the first paint already knows which days are away (and never
    // paints the home weather on them). Replaced by the server's answer as soon as it arrives.
    getTripsLocal() { return (currentUid && this.getCache('trips_' + currentUid)) || []; },
    saveTripsLocal(trips) { if (currentUid) { try { this.saveCache('trips_' + currentUid, trips); } catch (e) { /* storage full: the server copy still works */ } } },

    // ---- Preferences (Settings page) ----
    // Synced with the account (users/{uid}/settings/prefs) so they follow you
    // between devices; a local copy makes the first paint instant. Location is
    // deliberately NOT in here — it stays on the device.
    PREF_DEFAULTS: {
        weatherEnabled: true,
        hebrewCalendarEnabled: true, // kept in step with the five Jewish-calendar switches below (js/calendar-help.js hebrewParts): on when any of holidays, candle times, minor holidays or the Torah reading is
        // The other optional calendars (js/calendars.js) all start switched off.
        publicHolidays: false,
        christianHolidays: false,
        christianStyle: 'western',   // 'western' | 'orthodox' (which Easter)
        hijriCalendar: false,
        // Appearance (js/appearance.js) and how the day looks
        theme: 'auto',               // 'auto' (follows the device: the default) | 'light' | 'dark'. A saved choice always wins.
        accent: 'burgundy',          // 'burgundy' | 'plum' | 'teal' | 'navy'
        textSize: 'default',         // 'small' | 'default' | 'large' | 'xlarge'
        colorblind: false,           // colorblind-safe palette, with a mark as well as a color for each kind of day
        timeFormat: 'auto',          // candle-lighting times: 'auto' (from the device's language and region) | '12' | '24'
        plannerOpenIn: 'last',       // 'last' (where it was left off: the default) | 'default' (always the chosen default calendar view). A saved choice always wins.
        // Suggestions (js/outfit-suggest.js suggestProfile)
        suggestRepeatDays: 7, suggestWarmth: 'normal', suggestStyle: 'either', suggestNovelty: 'balanced',
        packingStaples: [],          // [{ name, qty }] things to pack on every trip, offered as one-tap chips in Trips
        pastDaysWorn: true,          // an outfit added to a day that has passed starts as worn (Settings → Planner)
        quickSetupDone: false,       // the three quick questions at first run were answered or skipped
        weekdayOffered: [],          // weekdays already offered a learned default (asked once each)
        weekdayActivities: {},       // { 0..6: 'Work' }: the activity a new outfit starts with on that weekday
        hebrewCandle: true, hebrewParsha: false, hebrewMinor: true, hebrewHolidays: true,       // the parts of the Hebrew calendar that show (each its own switch; hebrewSplit is saved once any of them has been touched)
        showTips: true,              // the master switch for tips and explanations (js/tips.js)
        showHebrewDate: false,       // the Hebrew date (7 Tevet) on each day, when the Hebrew calendar is on
        tempUnit: 'auto',      // 'auto' (by location) | 'F' | 'C'
        weekStart: 'auto',     // 'auto' (from the device's region) | 'sun' | 'mon'
        showOutfitPhotos: true, // little photos of the planned pieces on each calendar day
        // Repeat warnings (js/repeats.js): on/off, how many days back to look (repeatDays, saved when a choice is made;
        // until then js/repeats.js repeatWindowDays works it out from the older repeatLookBack, so it is not defaulted here),
        // and which categories count. Shoes, accessories and coats repeat constantly, so they start switched off.
        repeatWarnings: true,
        repeatLookBack: 3,         // older "last N times" setting: only read for accounts that have not chosen days yet
        repeatCategories: ['tops', 'bottoms', 'dresses'],
        hiddenActivities: []     // activities removed from the Activity field's recent list (plans that use them keep them)
    },

    // The local copy that makes the first paint instant is kept PER ACCOUNT ("rack_prefs_<uid>"): a browser used by
    // several accounts must never paint one account's settings (calendars, week start...) onto another. Before
    // anyone is signed in there is no copy to read, so the plain defaults are used (nothing is visible yet).
    _localPrefsKey() {
        return currentUid ? 'rack_prefs_' + currentUid : null;
    },
    _readLocalPrefs() {
        const key = this._localPrefsKey();
        if (!key) return {};
        try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; }
    },
    _writeLocalPrefs(prefs) {
        const key = this._localPrefsKey();
        if (!key) return;
        try { localStorage.setItem(key, JSON.stringify(prefs)); } catch (e) { /* storage full or unavailable: the account copy still saves */ }
    },
    getPrefs() {
        return { ...this.PREF_DEFAULTS, ...this._readLocalPrefs() };
    },
    async savePrefs(patch) {
        const next = { ...this.getPrefs(), ...patch };
        this._writeLocalPrefs(next);
        const { dbFns } = await waitForFirebase();
        // Merged: only the setting that changed is written, so a device that hasn't yet heard this account's saved
        // settings (the local copy is per account, and empty on a new device) can't overwrite the others with defaults.
        await dbFns.setDoc(await this._doc('settings', 'prefs'), patch, { merge: true });
        return next;
    },
    // Records that this account has been shown the welcome card (js/welcome.js), on the account itself so it
    // holds on every device. Written as a MERGE: it adds this one field to the prefs document and cannot
    // overwrite the other settings. (welcomeSeen is deliberately not in PREF_DEFAULTS: an account without
    // it reads as "unknown", which is how accounts that predate the welcome card are told apart.)
    async markWelcomeSeen() {
        const next = { ...this.getPrefs(), welcomeSeen: true };
        this._writeLocalPrefs(next);
        const { dbFns } = await waitForFirebase();
        await dbFns.setDoc(await this._doc('settings', 'prefs'), { welcomeSeen: true }, { merge: true });
    },
    // Records that this account has been offered the first-run setup (js/first-run.js): shown, skipped or finished, or
    // it already had pieces, or its closet was cleared on purpose. On the account itself, so it holds on every device and
    // after emptying the closet. The setup replaces the older welcome card, so that is recorded as seen in the same
    // write. A MERGE of just these two fields, like markWelcomeSeen; neither is in PREF_DEFAULTS, so "unknown" (never
    // offered) can be told from "seen".
    async markFirstRunSeen() {
        const marks = { firstRunSeen: true, welcomeSeen: true };
        this._writeLocalPrefs({ ...this.getPrefs(), ...marks });
        const { dbFns } = await waitForFirebase();
        await dbFns.setDoc(await this._doc('settings', 'prefs'), marks, { merge: true });
    },
    onPrefsChange(callback) {
        this._subscribe('settings', (snap) => {
            const doc = snap.docs.find(d => d.id === 'prefs');
            return { ...this.PREF_DEFAULTS, ...(doc ? doc.data() : {}) };
        }, (prefs, meta) => {
            this._writeLocalPrefs(prefs);
            callback(prefs, meta);
        });
    },

    // ---- Clearing and deleting data ----
    // Deletes every document in the named collections. Batches of 400 keep a
    // big closet under Firestore's per-batch limit.
    async _deleteCollections(names) {
        const { db, dbFns } = await waitForFirebase();
        for (const name of names) {
            const snap = await dbFns.getDocs(await this._collection(name));
            for (let i = 0; i < snap.docs.length; i += 400) {
                const batch = dbFns.writeBatch(db);
                snap.docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
                await batch.commit();
            }
        }
    },

    // "Clear my closet" (Settings): empties the closet, planner and saved
    // outfits but keeps the account and the user's settings.
    clearClosetData() {
        return this._deleteCollections(['closet', 'schedule', 'savedOutfits']);
    },

    // "Delete account": everything stored for the signed-in user, settings
    // included. The login itself is deleted separately (js/account.js).
    deleteAllUserData() {
        return this._deleteCollections(['closet', 'schedule', 'savedOutfits', 'trips', 'settings']);
    },

    // "Export everything" (Settings): everything the user has stored, in one object.
    async exportAllUserData(accountEmail) {
        return {
            app: 'The Rack',
            exportedAt: new Date().toISOString(),
            account: accountEmail || null,
            settings: this.getPrefs(),
            closet: await this.getCloset(),          // each item's photo is included as base64 text
            schedule: await this.getScheduleDetail(),  // { 'YYYY-MM-DD': [{ id, label, itemIds }] }
            savedOutfits: await this.getSavedOutfits(),
            trips: await this.getTrips()                 // destination, dates and which pieces are ticked on each packing checklist
        };
    },

    // ---- Device-local only (not synced: inherently per-device) ----
    getLocation() {
        return JSON.parse(localStorage.getItem('rack_location')) || null;
    },
    saveLocation(location) {
        localStorage.setItem('rack_location', JSON.stringify(location));
    },
    getCache(key) {
        try {
            return JSON.parse(localStorage.getItem('rack_cache_' + key)) || null;
        } catch {
            return null;
        }
    },
    saveCache(key, value) {
        localStorage.setItem('rack_cache_' + key, JSON.stringify(value));
    }
};
