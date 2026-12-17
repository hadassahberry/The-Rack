// Sign-in gate: shows #auth-screen until signed in, then shows #app-shell.
// Store.setUid() is called here once, and window.waitForAuth() lets other
// files (closet.js, calendar.js) defer their first Firestore read/subscribe
// until a uid actually exists.
let authReadyUid = null;
let authReadyResolvers = [];

window.waitForAuth = function () {
    if (authReadyUid) return Promise.resolve(authReadyUid);
    return new Promise((resolve) => authReadyResolvers.push(resolve));
};

// isInfo = a neutral notice (e.g. "reset email sent") rather than an error.
function showAuthError(message, isInfo = false) {
    const el = document.getElementById('auth-error');
    el.textContent = message;
    el.classList.toggle('is-info', isInfo);
    el.classList.toggle('hidden', !message);
}

// The page opens on a neutral "Loading" screen (#auth-loading). It's replaced by the
// app or the sign-in form only once the first sign-in check has answered, so someone
// who is already signed in never sees the form flash by. If the check never answers,
// the sign-in form appears after this long, with a note, instead of an endless spinner.
const AUTH_CHECK_TIMEOUT_MS = 8000;
let authCheckDone = false;

function showSignedOutScreen(notice) {
    document.getElementById('auth-loading').classList.add('hidden');
    document.getElementById('auth-screen').classList.remove('hidden');
    document.getElementById('app-shell').classList.add('hidden');
    document.getElementById('account-menu').classList.add('hidden');
    // Never replace a notice that's already showing (e.g. "your account was deleted").
    if (notice && !document.getElementById('auth-error').textContent) showAuthError(notice, true);
}

const CANT_REACH_SIGN_IN = 'We can’t reach the sign-in service right now. Check your internet connection and reload the page.';

// The buttons wait for Firebase; if it failed to load, say so instead of doing nothing.
function signInServiceAvailable() {
    if (!window.firebaseFailed) return true;
    showAuthError(CANT_REACH_SIGN_IN);
    return false;
}

// The shortest password the sign-in service accepts. Said up front when creating an account, so it never comes as a surprise.
const MIN_PASSWORD_LENGTH = 6;

// What is wrong with what was typed, before anything is sent: blank fields get a plain "enter..." message, and the
// "looks invalid" message is only for an email that was really entered. '' = nothing wrong.
// minPassword: when creating an account, a password shorter than this is caught here (never when signing in: an
// existing account's password is whatever it is).
function authInputProblem(email, password, { needPassword = true, minPassword = 0 } = {}) {
    const e = String(email || '').trim(), p = String(password || '');
    if (!e && needPassword && !p) return 'Enter your email and password.';
    if (!e) return 'Enter your email.';
    if (needPassword && !p) return 'Enter your password.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return 'That email address looks invalid.';
    if (needPassword && minPassword && p.length < minPassword) return `Choose a password with at least ${minPassword} characters.`;
    return '';
}

// What the sign-in card says in each of its two modes.
const AUTH_MODES = {
    signin: { subtitle: 'Sign in to your wardrobe', explainer: 'Welcome back. Sign in to see your closet and outfit plans.', google: 'Sign in with Google', switchText: 'New here?', switchBtn: 'Create an account', autocomplete: 'current-password' },
    signup: { subtitle: 'Create your account', explainer: 'It’s free. Your closet and outfit plans are saved to your account, so you can open them on any device.', google: 'Sign up with Google', switchText: 'Already have an account?', switchBtn: 'Sign in', autocomplete: 'new-password' }
};

function friendlyAuthError(err) {
    const code = err && err.code ? err.code : '';
    if (code.includes('wrong-password') || code.includes('invalid-credential') || code.includes('invalid-login-credentials')) return 'Incorrect email or password. Forgot it? Use “Forgot password?” below.';
    if (code.includes('user-not-found')) return 'No account found with that email.';
    if (code.includes('email-already-in-use')) return 'An account with that email already exists — try signing in instead.';
    if (code.includes('weak-password')) return 'Password should be at least 6 characters.';
    if (code.includes('invalid-email')) return 'That email address looks invalid.';
    if (code.includes('missing-email') || code.includes('missing-password')) return 'Enter your email and password.';
    if (code.includes('popup-closed-by-user')) return '';
    return 'Something went wrong — please try again.';
}

// In the Android app, a Google sign-in that doesn't finish gets a short note rather than nothing: Android also answers
// "cancelled" when something is set up wrong, so staying silent would hide that.
function showAppGoogleProblem(err) {
    console.warn('Google sign-in:', err && err.code, err && err.message);
    if (err && err.code === 'auth/popup-closed-by-user') showAuthError('Google sign-in wasn’t completed. Please try again.', true);
    else showAuthError('Google sign-in didn’t work. Please try again.');
}

document.addEventListener('DOMContentLoaded', () => {
    const emailInput = document.getElementById('auth-email');
    const passwordInput = document.getElementById('auth-password');

    // Set by js/account.js just before the page reloads after account deletion.
    try {
        if (sessionStorage.getItem('rack_account_deleted')) {
            sessionStorage.removeItem('rack_account_deleted');
            showAuthError('Your account and all of its data have been deleted.', true);
        }
    } catch (e) { /* sessionStorage unavailable: just skip the notice */ }

    // If Firebase never answers (or its script can't load), don't leave the spinner up.
    const authTimer = setTimeout(() => {
        if (!authCheckDone) showSignedOutScreen('We couldn’t restore your session. Please sign in again.');
    }, AUTH_CHECK_TIMEOUT_MS);
    const onFirebaseFailed = () => {
        if (!authCheckDone) { clearTimeout(authTimer); showSignedOutScreen(CANT_REACH_SIGN_IN); }
    };
    window.addEventListener('firebase-failed', onFirebaseFailed);
    if (window.firebaseFailed) onFirebaseFailed();

    // ---- Sign in / Create account: two modes of one card ----
    let authMode = 'signin';
    const passwordHint = document.getElementById('auth-password-hint');
    function showPasswordHint(problem) {
        passwordHint.textContent = problem || `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
        passwordHint.classList.toggle('is-error', !!problem);
        passwordHint.classList.toggle('hidden', authMode !== 'signup');
        if (problem) passwordInput.setAttribute('aria-invalid', 'true'); else passwordInput.removeAttribute('aria-invalid');
    }
    function setAuthMode(mode) {
        authMode = mode;
        const m = AUTH_MODES[mode], signup = mode === 'signup';
        document.getElementById('auth-subtitle').textContent = m.subtitle;
        document.getElementById('auth-explainer').textContent = m.explainer;
        document.getElementById('auth-google-btn').textContent = m.google;
        document.getElementById('auth-switch-text').textContent = m.switchText;
        document.getElementById('auth-switch-btn').textContent = m.switchBtn;
        document.getElementById('auth-signin-btn').classList.toggle('hidden', signup);
        document.getElementById('auth-signup-btn').classList.toggle('hidden', !signup);
        document.getElementById('auth-reset-btn').classList.toggle('hidden', signup);
        const openReset = document.getElementById('auth-reset-panel'); if (openReset) openReset.classList.add('hidden');    // a reset in progress doesn't follow you to the other form       // nothing to reset on a new account
        [['signin', 'auth-mode-signin'], ['signup', 'auth-mode-signup']].forEach(([name, id]) => {
            const b = document.getElementById(id);
            b.classList.toggle('active', name === mode);
            b.setAttribute('aria-pressed', String(name === mode));
        });
        passwordInput.setAttribute('autocomplete', m.autocomplete);
        showAuthError('');
        showPasswordHint('');
    }
    document.getElementById('auth-mode-signin').addEventListener('click', () => setAuthMode('signin'));
    document.getElementById('auth-mode-signup').addEventListener('click', () => setAuthMode('signup'));
    document.getElementById('auth-switch-btn').addEventListener('click', () => { setAuthMode(authMode === 'signin' ? 'signup' : 'signin'); emailInput.focus(); });
    document.getElementById('auth-show-password').addEventListener('click', (e) => {
        const show = passwordInput.type === 'password';
        passwordInput.type = show ? 'text' : 'password';
        e.currentTarget.textContent = show ? 'Hide' : 'Show';
        e.currentTarget.setAttribute('aria-pressed', String(show));
        e.currentTarget.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    });
    passwordInput.addEventListener('input', () => { if (passwordHint.classList.contains('is-error')) showPasswordHint(''); });
    // Enter in either field does what the main button does.
    [emailInput, passwordInput].forEach(input => input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); document.getElementById(authMode === 'signup' ? 'auth-signup-btn' : 'auth-signin-btn').click(); }
    }));

    waitForFirebase().then(({ auth, authFns }) => {
        authFns.onAuthStateChanged(auth, (user) => {
            authCheckDone = true;
            clearTimeout(authTimer);
            document.getElementById('auth-loading').classList.add('hidden');
            if (user) {
                Store.setUid(user.uid);
                document.getElementById('auth-screen').classList.add('hidden');
                document.getElementById('app-shell').classList.remove('hidden');
                document.getElementById('account-menu').classList.remove('hidden');
                document.getElementById('account-email').textContent = user.email || '';

                if (authReadyUid === null) {
                    authReadyUid = user.uid;
                    authReadyResolvers.forEach(r => r(user.uid));
                    authReadyResolvers = [];
                } else if (authReadyUid !== user.uid) {
                    // signed in as a different user mid-session — cleanest
                    // reset is a reload rather than unwinding every live
                    // subscription by hand.
                    location.reload();
                }
            } else {
                showSignedOutScreen();
                if (authReadyUid !== null) location.reload();
            }
        }, (err) => {
            // The check itself failed: show sign-in rather than hang.
            console.error('Sign-in check failed', err);
            authCheckDone = true;
            clearTimeout(authTimer);
            showSignedOutScreen('We couldn’t restore your session. Please sign in again.');
        });
    });

    document.getElementById('auth-signin-btn').addEventListener('click', async () => {
        showAuthError('');
        const problem = authInputProblem(emailInput.value, passwordInput.value);
        if (problem) { showAuthError(problem); return; }
        if (!signInServiceAvailable()) return;
        try {
            const { auth, authFns } = await waitForFirebase();
            await authFns.signInWithEmailAndPassword(auth, emailInput.value.trim(), passwordInput.value);
        } catch (err) {
            showAuthError(friendlyAuthError(err));
        }
    });

    document.getElementById('auth-signup-btn').addEventListener('click', async () => {
        showAuthError('');
        const problem = authInputProblem(emailInput.value, passwordInput.value, { minPassword: MIN_PASSWORD_LENGTH });
        if (problem) {
            if (/password/i.test(problem) && !/email/i.test(problem)) { showPasswordHint(problem); passwordInput.focus(); }   // next to the field it is about
            else showAuthError(problem);
            return;
        }
        if (!signInServiceAvailable()) return;
        try {
            const { auth, authFns } = await waitForFirebase();
            await authFns.createUserWithEmailAndPassword(auth, emailInput.value.trim(), passwordInput.value);
        } catch (err) {
            showAuthError(friendlyAuthError(err));
        }
    });

    document.getElementById('auth-google-btn').addEventListener('click', async () => {
        showAuthError('');
        if (!signInServiceAvailable()) return;
        try {
            const { auth, authFns } = await waitForFirebase();
            if (RackNative.isNative()) {
                await authFns.signInWithCredential(auth, await RackNative.googleCredential(authFns));   // Android app: native account picker
            } else {
                await authFns.signInWithPopup(auth, new authFns.GoogleAuthProvider());
            }
        } catch (err) {
            if (RackNative.isNative()) showAppGoogleProblem(err);
            else showAuthError(friendlyAuthError(err));
        }
    });

    // Forgot password: nothing is sent by the first click. It shows the address and asks; after sending it says so, how long the
    // link lasts, where to look, and lets the person send it again (after a short wait, so it isn't sent a dozen times).
    const resetPanel = document.getElementById('auth-reset-panel');
    const resetText = document.getElementById('auth-reset-text');
    const resetHelp = document.getElementById('auth-reset-help');
    const resetSend = document.getElementById('auth-reset-send');
    const resetResend = document.getElementById('auth-reset-resend');
    let resetEmail = '', resetTimer = null;
    const stopResetTimer = () => { if (resetTimer) { clearInterval(resetTimer); resetTimer = null; } };
    function closeResetPanel() {
        stopResetTimer();
        resetPanel.classList.add('hidden');
    }
    function showResetConfirm() {
        stopResetTimer();
        resetText.textContent = '';
        const lead = document.createElement('span'); lead.textContent = 'Send a password reset email to ';
        const who = document.createElement('strong'); who.textContent = resetEmail;
        const tail = document.createElement('span'); tail.textContent = '?';
        resetText.append(lead, who, tail);
        resetHelp.classList.add('hidden');
        resetSend.classList.remove('hidden'); resetSend.disabled = false; resetSend.textContent = 'Send reset email';
        resetResend.classList.add('hidden');
        resetPanel.classList.remove('hidden');
        document.getElementById('auth-reset-btn').classList.add('hidden');
        resetSend.focus();
    }
    function showResetSent() {
        resetText.textContent = '';
        const who = document.createElement('strong'); who.textContent = resetEmail;
        resetText.append('Reset email sent to ', who, '. Open it and follow the link to choose a new password.');
        resetHelp.classList.remove('hidden');
        resetSend.classList.add('hidden');
        resetResend.classList.remove('hidden');
        let wait = 30;
        const tick = () => {
            resetResend.disabled = wait > 0;
            resetResend.textContent = wait > 0 ? `Resend email (in ${wait}s)` : 'Resend email';
            if (wait <= 0) stopResetTimer();
            wait--;
        };
        stopResetTimer(); tick(); resetTimer = setInterval(tick, 1000);
    }
    async function sendResetEmail(button, onDone) {
        showAuthError('');
        if (!signInServiceAvailable()) return;
        button.disabled = true;
        try {
            const { auth, authFns } = await waitForFirebase();
            await authFns.sendPasswordResetEmail(auth, resetEmail);
            onDone();
        } catch (err) {
            button.disabled = false;
            showAuthError(friendlyAuthError(err));
        }
    }
    document.getElementById('auth-reset-btn').addEventListener('click', () => {
        showAuthError('');
        if (!signInServiceAvailable()) return;
        if (!emailInput.value.trim()) { showAuthError('Enter your email above first, then click this again.'); return; }
        const resetProblem = authInputProblem(emailInput.value, '', { needPassword: false });
        if (resetProblem) { showAuthError(resetProblem); return; }
        resetEmail = emailInput.value.trim();
        passwordInput.value = '';                        // a password typed for signing in has no place in this step
        showResetConfirm();
    });
    resetSend.addEventListener('click', () => sendResetEmail(resetSend, showResetSent));
    resetResend.addEventListener('click', () => sendResetEmail(resetResend, showResetSent));
    document.getElementById('auth-reset-cancel').addEventListener('click', () => {
        closeResetPanel();
        if (authMode === 'signin') document.getElementById('auth-reset-btn').classList.remove('hidden');
        emailInput.focus();
    });

    document.getElementById('sign-out-btn').addEventListener('click', async () => {
        const { auth, authFns } = await waitForFirebase();
        try { if (auth.currentUser && auth.currentUser.email) localStorage.setItem('rack_last_email', auth.currentUser.email); } catch (e) { /* storage off: no prefill */ }
        await RackNative.signOutOfGoogle();       // does nothing on the website
        await authFns.signOut(auth);
    });
    // After signing out, the sign-in form already has the email last used on this device (kept only here; deleting the account removes it).
    try { const last = localStorage.getItem('rack_last_email'); if (last && !emailInput.value) emailInput.value = last; } catch (e) { /* ignore */ }
});
