// What is different inside the Android app (Capacitor). On the website every function here either says "not native" or
// does nothing, so the website behaves exactly as before. The app talks to native plugins through window.Capacitor,
// which the app injects into the page; there is no bundler and nothing to import.
const RackNative = (function () {
    const cap = () => (typeof window !== 'undefined' ? window.Capacitor : undefined);
    const isNative = () => !!(cap() && cap().isNativePlatform && cap().isNativePlatform());
    const plugin = (name) => cap().Plugins[name];

    // A record of one Google sign-in, shown on screen if it fails (a phone's logs can't be read without a computer).
    // It says whether a token arrived, never what the token is.
    let trail = [];
    function step(text) {
        trail.push(text);
        console.log('[google sign-in] ' + text);
    }
    const describe = (err) => 'code ' + ((err && err.code) || '(none)') + ', message: ' + ((err && err.message) || String(err));

    // Was Google's window closed? Android also says "cancelled" for some set-up failures ("[16] Account reauth
    // failed"), which are not the person closing it. What Android said is kept either way.
    const wasCancelled = (err) => {
        const said = String((err && (err.message || err.code)) || err || '');
        return /cancel|12501/i.test(said) && !/reauth|\[16\]/i.test(said);
    };
    const cancelled = (cause) => Object.assign(new Error('Google sign-in was closed. Android said: ' + ((cause && cause.message) || cause)), { code: 'auth/popup-closed-by-user' });

    // Google's own account picker (no browser involved). Gives back a credential for the Firebase JS SDK, so signing in,
    // saving and everything after it work exactly as on the website. If the newer Android sign-in sheet fails for a
    // reason other than the person closing it, the older Google account picker is tried once.
    async function googleCredential(authFns) {
        const auth = plugin('FirebaseAuthentication');
        let result;
        trail = [];
        try {
            step('opening the Google sign-in sheet');
            result = await auth.signInWithGoogle();
        } catch (err) {
            step('sign-in sheet failed: ' + describe(err));
            if (wasCancelled(err)) throw cancelled(err);
            try {
                step('opening the older account picker');
                result = await auth.signInWithGoogle({ useCredentialManager: false });
            } catch (err2) {
                step('account picker failed: ' + describe(err2));
                if (wasCancelled(err2)) throw cancelled(err2);
                throw err2;
            }
        }
        const idToken = result && result.credential && result.credential.idToken;
        step('picker answered; idToken is ' + (idToken ? 'present' : 'NULL'));
        if (!idToken) throw new Error('Google sign-in returned no ID token');
        return authFns.GoogleAuthProvider.credential(idToken);
    }

    // What to show when Google sign-in fails or never answers: the error, the steps so far, and which version and
    // signing key this installed copy has (the key must be registered in Firebase).
    async function signInReport(err) {
        let version = 'unknown', key = 'unknown';
        try { const info = await plugin('App').getInfo(); version = info.version + ' (' + info.build + ')'; } catch (e) { /* leave unknown */ }
        try { key = (await plugin('AppSignature').get()).sha1; } catch (e) { /* leave unknown */ }
        const report = ['Google sign-in failed', describe(err), '', 'Steps:', ...trail.map((t, i) => (i + 1) + '. ' + t), '',
            'App version: ' + version, 'Signed with SHA-1: ' + key].join('\n');
        console.warn(report);
        return report;
    }

    // Forget the Google account on the device too, so the next sign-in asks which account to use.
    async function signOutOfGoogle() {
        if (!isNative()) return;
        try { await plugin('FirebaseAuthentication').signOut(); } catch (e) { console.warn('Google sign-out:', e && e.message); }
    }

    // A "download" cannot be saved by clicking a link inside the app: the file is written to the app's cache and handed
    // to Android's share sheet (save to Files, Drive, email...). Returns false if the person closed the sheet.
    async function shareTextFile(name, text) {
        const { uri } = await plugin('Filesystem').writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' });
        try {
            await plugin('Share').share({ title: name, files: [uri] });
        } catch (err) {
            if (wasCancelled(err)) return false;
            throw err;
        }
        return true;
    }

    // Is a window, popup or menu showing? (Used by Android's back button.)
    function somethingOpen(doc) {
        if (doc.body.classList.contains('planning-open')) return true;
        const showing = (el) => el.getClientRects().length > 0;
        return Array.from(doc.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-haspopup][aria-expanded="true"]')).some(showing);
    }

    // Android's back button: close what is open (the same thing the Esc key does), else go back a page, else leave the
    // app in the background.
    function onBack({ canGoBack }, doc = document, win = window) {
        if (somethingOpen(doc)) {
            const target = doc.activeElement || doc.body;
            target.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        } else if (canGoBack) {
            win.history.back();
        } else {
            plugin('App').minimizeApp();
        }
    }

    if (isNative()) plugin('App').addListener('backButton', (state) => onBack(state));

    return { isNative, step, signInReport, googleCredential, signOutOfGoogle, shareTextFile, onBack };
})();
