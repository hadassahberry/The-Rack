// "Delete account": required by both the App Store and Google Play for any app
// that lets people create an account. Flow:
//   1. re-confirm identity (password, or Google sign-in) — Firebase requires a
//      recent sign-in before it will delete a login, and it's a safeguard anyway
//   2. delete the user's data (closet, schedule, saved outfits)
//   3. delete the login itself
// Data is deleted BEFORE the login but only AFTER re-confirming, so a wrong
// password can never leave someone with a half-deleted account.
document.addEventListener('DOMContentLoaded', () => {
    const $ = (id) => document.getElementById(id);
    const modal = $('delete-account-modal');
    const errorBox = $('delete-account-error');
    const confirmBtn = $('delete-account-confirm-btn');
    const cancelBtn = $('delete-account-cancel-btn');
    const passwordSection = $('delete-password-section');
    const passwordInput = $('delete-password');
    const googleNote = $('delete-google-note');
    let busy = false;

    function showError(message) {
        errorBox.textContent = message;
        errorBox.classList.toggle('hidden', !message);
    }

    function setBusy(isBusy) {
        busy = isBusy;
        cancelBtn.disabled = isBusy;
        passwordInput.disabled = isBusy;
        confirmBtn.textContent = isBusy ? 'Deleting…' : 'Delete my account';
        updateConfirmEnabled();
    }

    function friendlyError(err) {
        const code = (err && err.code) || '';
        if (code.includes('wrong-password') || code.includes('invalid-credential')) return 'That password isn\'t right.';
        if (code.includes('too-many-requests')) return 'Too many attempts. Please wait a few minutes and try again.';
        if (code.includes('popup-closed-by-user') || code.includes('cancelled-popup-request')) return '';
        if (code.includes('popup-blocked')) return 'Your browser blocked the Google sign-in window. Allow pop-ups for this site and try again.';
        if (code.includes('requires-recent-login')) return 'For security, please sign out, sign back in, and try again.';
        return 'Something went wrong. Please try again.';
    }

    // With a password to type, Delete my account stays off until something is typed.
    function updateConfirmEnabled(usesPassword = !passwordSection.classList.contains('hidden')) {
        confirmBtn.disabled = busy || (usesPassword && !passwordInput.value);
    }
    async function openModal() {
        const { auth } = await waitForFirebase();
        const user = auth.currentUser;
        if (!user) return;
        const providers = user.providerData.map(p => p.providerId);
        const usesPassword = providers.includes('password');
        passwordSection.classList.toggle('hidden', !usesPassword);
        googleNote.classList.toggle('hidden', usesPassword || !providers.includes('google.com'));
        passwordInput.value = '';
        showError('');
        setBusy(false);
        updateConfirmEnabled(usesPassword);
        modal.classList.remove('hidden');
        // The password field has focus when there is one, otherwise the safe button (Cancel).
        ModalDialogs.open(modal, {
            initialFocus: usesPassword ? passwordInput : cancelBtn,
            returnTo: () => $('delete-account-btn')
        });
    }

    function closeModal() {
        if (busy) return;
        modal.classList.add('hidden');
        ModalDialogs.close(modal);
        passwordInput.value = '';
        showError('');
    }

    async function confirmDelete() {
        if (busy) return;
        const { auth, authFns } = await waitForFirebase();
        const user = auth.currentUser;
        if (!user) return;
        const providers = user.providerData.map(p => p.providerId);

        if (providers.includes('password') && !passwordInput.value) {
            showError('Enter your password to confirm.');
            return;
        }

        showError('');
        setBusy(true);
        try {
            // 1) Re-confirm identity.
            if (providers.includes('password')) {
                const credential = authFns.EmailAuthProvider.credential(user.email, passwordInput.value);
                await authFns.reauthenticateWithCredential(user, credential);
            } else if (providers.includes('google.com')) {
                if (RackNative.isNative()) {
                    await authFns.reauthenticateWithCredential(user, await RackNative.googleCredential(authFns));
                } else {
                    await authFns.reauthenticateWithPopup(user, new authFns.GoogleAuthProvider());
                }
            }

            // 2) Delete everything stored for this user.
            await Store.deleteAllUserData();

            // Leave a note for the sign-in screen and clear this device's saved
            // location/cache. Set BEFORE deleting the login: signing out reloads the page.
            sessionStorage.setItem('rack_account_deleted', '1');
            Object.keys(localStorage).filter(k => k.startsWith('rack_')).forEach(k => localStorage.removeItem(k));

            // 3) Delete the login. The app reloads to the sign-in screen after this.
            try {
                await RackNative.signOutOfGoogle();       // does nothing on the website
                await authFns.deleteUser(user);
            } catch (err) {
                sessionStorage.removeItem('rack_account_deleted');
                throw err;
            }
        } catch (err) {
            setBusy(false);
            showError(friendlyError(err));
        }
    }

    $('delete-account-btn').addEventListener('click', openModal);
    cancelBtn.addEventListener('click', closeModal);
    confirmBtn.addEventListener('click', confirmDelete);
    passwordInput.addEventListener('input', () => updateConfirmEnabled());
    passwordInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); confirmDelete(); } });
    closeOnBackdrop(modal, closeModal);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !modal.classList.contains('hidden')) closeModal();
    });

    // ---- Your data: export a copy, or clear the closet (account and settings stay) ----
    const dataStatus = $('data-status');
    const setDataStatus = (text, isError = false) => {
        dataStatus.textContent = text;
        dataStatus.classList.toggle('is-error', isError);
    };
    const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

    $('export-data-btn').addEventListener('click', async () => {
        setDataStatus('Preparing your download…');
        try {
            const { auth } = await waitForFirebase();
            const data = await Store.exportAllUserData(auth.currentUser && auth.currentUser.email);
            const fileName = `the-rack-export-${isoDateKey(new Date())}.json`;
            const json = JSON.stringify(data, null, 2);
            if (RackNative.isNative()) {                   // Android app: the share sheet, since link downloads don't work there
                if (!await RackNative.shareTextFile(fileName, json)) { setDataStatus('Backup cancelled.'); return; }
            } else {
                const blob = new Blob([json], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = fileName;
                document.body.appendChild(link);
                link.click();
                link.remove();
                setTimeout(() => URL.revokeObjectURL(url), 10000);
            }
            setDataStatus(`${RackNative.isNative() ? 'Backed up' : 'Downloaded a backup of'} ${plural(data.closet.length, 'item')}, ${plural(Object.keys(data.schedule).length, 'planned day')}, ${plural(data.savedOutfits.length, 'saved outfit')} and ${plural(data.trips.length, 'trip')}.`);
        } catch (err) {
            console.error(err);
            setDataStatus('Couldn\'t prepare the download. Please try again.', true);
        }
    });

    // Import: add what a Rack export file holds (nothing existing is replaced; see js/data-import.js).
    $('import-data-btn').addEventListener('click', () => $('import-data-input').click());
    $('import-data-input').addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        e.target.value = '';
        if (!file) return;
        setDataStatus('Reading the file…');
        try {
            let data;
            try { data = JSON.parse(await file.text()); } catch (err) { setDataStatus('That file isn’t a readable backup. Choose a .json file made by “Back up my data”.', true); return; }
            const current = { closet: await Store.getCloset(), savedOutfits: await Store.getSavedOutfits(), schedule: await Store.getScheduleDetail(), trips: await Store.getTrips() };
            const plan = planImport(data, current);
            if (!plan.ok) { setDataStatus(plan.error, true); return; }
            const c = plan.counts;
            const total = c.pieces + c.savedOutfits + c.plannedOutfits + c.trips;
            if (!total) { setDataStatus('Nothing new in that file: everything in it is already here.'); return; }
            const go = await confirmDialog({
                title: 'Add this to your closet?',
                message: `The file has ${[c.pieces && plural(c.pieces, 'new piece'), c.savedOutfits && plural(c.savedOutfits, 'saved outfit'), c.plannedOutfits && `${plural(c.plannedOutfits, 'planned outfit')} on ${plural(c.plannedDays, 'day')}`, c.trips && plural(c.trips, 'trip')].filter(Boolean).join(', ')}.`,
                note: 'Nothing you already have is replaced or removed. Pieces, outfits and trips that are already here are skipped.',
                confirmLabel: 'Add them', cancelLabel: 'Cancel', danger: false
            });
            if (!go) { setDataStatus(''); return; }
            setDataStatus('Adding…');
            for (let n = 0; n < plan.closet.length; n += 10) await Store.addClosetItems(plan.closet.slice(n, n + 10));
            for (const o of plan.savedOutfits) await Store.addSavedOutfit(o);
            for (const [date, outfits] of Object.entries(plan.days)) await Store.setScheduleOutfits(date, outfits);
            for (const t of plan.trips) await Store.saveTrip(t);
            setDataStatus(`Added ${plural(c.pieces, 'piece')}, ${plural(c.savedOutfits, 'saved outfit')}, ${plural(c.plannedOutfits, 'planned outfit')} and ${plural(c.trips, 'trip')}.`);
        } catch (err) {
            console.error(err);
            setDataStatus('Couldn’t import that file. Nothing was lost; please try again.', true);
        }
    });

    const clearModal = $('clear-data-modal');
    const clearError = $('clear-data-error');
    const clearConfirmBtn = $('clear-data-confirm-btn');
    const clearCancelBtn = $('clear-data-cancel-btn');
    let clearBusy = false;

    function openClearModal() {
        // Counts come from the live data the app already has on screen.
        const items = liveCloset.length, days = Object.keys(plannerSchedule).length, outfits = plannerSavedOutfits.length;
        const empty = items + days + outfits === 0;
        $('clear-data-summary').textContent = empty
            ? 'Your closet is already empty.'
            : `This permanently removes ${plural(items, 'item')}, ${plural(days, 'planned day')} and ${plural(outfits, 'saved outfit')}.`;
        clearConfirmBtn.disabled = empty;
        clearError.classList.add('hidden');
        clearModal.classList.remove('hidden');
        ModalDialogs.open(clearModal, {            // Cancel has focus first: the safe answer
            initialFocus: clearCancelBtn,
            returnTo: () => $('clear-data-btn')
        });
    }

    function closeClearModal() {
        if (clearBusy) return;
        clearModal.classList.add('hidden');
        ModalDialogs.close(clearModal);
    }

    async function confirmClear() {
        if (clearBusy) return;
        clearBusy = true;
        clearConfirmBtn.disabled = true;
        clearCancelBtn.disabled = true;
        clearConfirmBtn.textContent = 'Clearing…';
        clearError.classList.add('hidden');
        try {
            // Someone who clears their closet on purpose is not walked through setting it up again.
            await Store.markFirstRunSeen().catch(() => {});
            await Store.clearClosetData();
            clearBusy = false;
            clearModal.classList.add('hidden');
            ModalDialogs.close(clearModal);
            setDataStatus('Your closet has been cleared.');
        } catch (err) {
            console.error(err);
            clearBusy = false;
            clearError.textContent = 'Something went wrong. Please try again.';
            clearError.classList.remove('hidden');
            clearConfirmBtn.disabled = false;
        } finally {
            clearCancelBtn.disabled = false;
            clearConfirmBtn.textContent = 'Clear everything';
        }
    }

    $('clear-data-btn').addEventListener('click', openClearModal);
    clearCancelBtn.addEventListener('click', closeClearModal);
    clearConfirmBtn.addEventListener('click', confirmClear);
    closeOnBackdrop(clearModal, closeClearModal);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !clearModal.classList.contains('hidden')) closeClearModal();
    });
});
