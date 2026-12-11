// The Android app (Capacitor): what is different inside it, that the website is unchanged, and what gets packed or published.
const { check, done, assert, read, fs, path, root, loadScript } = require('./_harness');
const { buildWww, TAKE } = require('../scripts/build-www.js');

// RackNative in a sandbox: with `plugins` it is "inside the app", without it is the website.
function load(plugins) {
    const calls = [];
    const window = {};
    if (plugins) {
        window.Capacitor = { isNativePlatform: () => true, Plugins: { App: { addListener: (n) => calls.push('listen:' + n), minimizeApp: () => calls.push('minimize') }, ...plugins } };
    }
    const sb = loadScript('js/native.js', { window, console: { ...console, warn() {} } }, ['RackNative']);     // its warnings are expected here
    return { N: sb.RackNative, calls };
}
const authFns = { GoogleAuthProvider: { credential: (idToken) => ({ idToken }) } };

check('on the website: not native, no back-button hook, and signing out of Google does nothing', async () => {
    const { N, calls } = load();
    assert.strictEqual(N.isNative(), false);
    await N.signOutOfGoogle();
    assert.strictEqual(calls.length, 0);
});
check('in the app: the Google ID token from the native picker becomes a Firebase JS credential', async () => {
    const asked = [];
    const { N } = load({ FirebaseAuthentication: { signInWithGoogle: async (o) => { asked.push(o); return { credential: { idToken: 'T1' } }; } } });
    assert.strictEqual(N.isNative(), true);
    assert.strictEqual((await N.googleCredential(authFns)).idToken, 'T1');
    assert.strictEqual(asked.length, 1);
});
check('closing the picker keeps what Android said, and nothing else is opened', async () => {
    let n = 0;
    const { N } = load({ FirebaseAuthentication: { signInWithGoogle: async () => { n++; throw new Error('activity is cancelled by the user.'); } } });
    await assert.rejects(() => N.googleCredential(authFns), (e) => e.code === 'auth/popup-closed-by-user' && /cancelled by the user/.test(e.message));
    assert.strictEqual(n, 1);
});
check('if the new sign-in sheet fails, the older account picker is tried once', async () => {
    const asked = [];
    const { N } = load({ FirebaseAuthentication: { signInWithGoogle: async (o) => { asked.push(o); if (!o) throw new Error('No credentials available'); return { credential: { idToken: 'T2' } }; } } });
    assert.strictEqual((await N.googleCredential(authFns)).idToken, 'T2');
    assert.strictEqual(JSON.stringify(asked[1]), '{"useCredentialManager":false}');
});
check('"[16] Account reauth failed" is a failure, not the person closing the picker: the older picker is tried', async () => {
    let n = 0;
    const { N } = load({ FirebaseAuthentication: { signInWithGoogle: async () => { n++; throw new Error(n === 1 ? '[16] Account reauth failed. canceled' : '10: '); } } });
    await assert.rejects(() => N.googleCredential(authFns), (e) => e.message === '10: ');
    assert.strictEqual(n, 2);
});
check('the failure report has the error, each step, the version and the signing key, and never the token', async () => {
    const { N } = load({
        FirebaseAuthentication: { signInWithGoogle: async () => ({ credential: { idToken: 'SECRET-TOKEN' } }) },
        App: { addListener() {}, getInfo: async () => ({ version: '3.1', build: '4' }) },
        AppSignature: { get: async () => ({ sha1: 'AA:BB' }) }
    });
    await N.googleCredential(authFns);
    N.step('asking Firebase to sign in');
    const report = await N.signInReport(Object.assign(new Error('Bad audience'), { code: 'auth/invalid-credential' }));
    for (const part of ['code auth/invalid-credential', 'Bad audience', 'idToken is present', 'asking Firebase', '3.1 (4)', 'SHA-1: AA:BB']) assert(report.includes(part), part);
    assert(!report.includes('SECRET-TOKEN'));
});
check('both failing, or no token coming back, is an error', async () => {
    const bad = load({ FirebaseAuthentication: { signInWithGoogle: async () => { throw new Error('10: developer error'); } } });
    await assert.rejects(() => bad.N.googleCredential(authFns), /developer error/);
    const empty = load({ FirebaseAuthentication: { signInWithGoogle: async () => ({ credential: {} }) } });
    await assert.rejects(() => empty.N.googleCredential(authFns), /no ID token/);
});
check('export in the app: the file is written to the cache and handed to the share sheet; closing the sheet is not an error', async () => {
    const seen = {};
    const files = { writeFile: async (o) => { seen.write = o; return { uri: 'file:///cache/x.json' }; } };
    const ok = load({ Filesystem: files, Share: { share: async (o) => { seen.share = o; } } });
    assert.strictEqual(await ok.N.shareTextFile('x.json', '{"a":1}'), true);
    assert.deepStrictEqual([seen.write.directory, seen.write.data, seen.share.files[0]], ['CACHE', '{"a":1}', 'file:///cache/x.json']);
    const closed = load({ Filesystem: files, Share: { share: async () => { throw new Error('Share canceled'); } } });
    assert.strictEqual(await closed.N.shareTextFile('x.json', '{}'), false);
});
check('Android back button: closes what is open, else goes back a page, else leaves the app in the background', () => {
    const { N, calls } = load({});
    const events = [];
    const doc = (open) => ({ body: { classList: { contains: () => open } }, querySelectorAll: () => [], activeElement: { dispatchEvent: (e) => events.push(e.key) } });
    const win = { KeyboardEvent: function (type, init) { this.key = init.key; }, history: { back: () => calls.push('back') } };
    N.onBack({ canGoBack: true }, doc(true), win);
    N.onBack({ canGoBack: true }, doc(false), win);
    N.onBack({ canGoBack: false }, doc(false), win);
    assert.deepStrictEqual(events, ['Escape']);
    assert.deepStrictEqual(calls, ['listen:backButton', 'back', 'minimize']);
});

// ---- the app's own code takes the native path only inside the app ----
const flat = (f) => read(f).replace(/\r\n/g, '\n');
check('Google sign-in: native credential in the app, the same popup as before on the website', () => {
    assert(/if \(RackNative\.isNative\(\)\) \{\n\s*const credential = await RackNative\.googleCredential\(authFns\);[^\n]*\n[^\n]*\n\s*const result = await authFns\.signInWithCredential\(auth, credential\);\n[^\n]*\n\s*\} else \{\n\s*await authFns\.signInWithPopup\(auth, new authFns\.GoogleAuthProvider\(\)\);/.test(flat('js/auth.js')));
});
check('deleting the account re-confirms with Google the same two ways', () => {
    const a = flat('js/account.js');
    assert(a.includes('reauthenticateWithCredential(user, await RackNative.googleCredential(authFns))'));
    assert(a.includes('reauthenticateWithPopup(user, new authFns.GoogleAuthProvider())'));
});
check('auth starts without popup / iframe handlers only inside the app', () => {
    const f = flat('js/firebase-init.js');
    assert(f.includes('isNativeApp ? initializeAuth(app, { persistence: indexedDBLocalPersistence }) : getAuth(app)'));
});
check('no service worker inside the app', () => {
    assert(flat('js/pwa.js').includes('&& !RackNative.isNative()'));
});
check('native.js loads before the scripts that use it', () => {
    const scripts = [...read('index.html').matchAll(/<script src="(js\/[^"]+)"/g)].map(m => m[1]);
    for (const user of ['js/auth.js', 'js/account.js', 'js/pwa.js']) assert(scripts.indexOf('js/native.js') < scripts.indexOf(user), user);
});

// ---- what is packed into the app ----
check('the app gets every script, style and page the app uses, and nothing private', () => {
    const out = buildWww();
    const html = read('index.html');
    const used = [...html.matchAll(/(?:src|href)="((?:js|css|icons)\/[^"]+)"/g)].map(m => m[1]);
    assert(used.length > 30);
    for (const f of used.concat('index.html', 'privacy.html', 'delete-account.html')) assert(fs.existsSync(path.join(out, f)), f);
    assert.deepStrictEqual(fs.readdirSync(out).sort(), [...TAKE].sort());
    assert(!fs.existsSync(path.join(out, 'sw.js')));
});
check('Capacitor config: the right app, files bundled in it (no live-site server address), sign-in left to the web SDK', () => {
    const c = JSON.parse(read('capacitor.config.json'));
    assert.deepStrictEqual([c.appId, c.appName, c.webDir], ['com.therack', 'The Rack', 'www']);
    assert(!c.server, 'no server.url');
    assert.strictEqual(c.plugins.FirebaseAuthentication.skipNativeAuth, true);
    assert.deepStrictEqual(c.plugins.FirebaseAuthentication.providers, ['google.com']);
});
check('Android: same package, a higher version than the old app, internet / camera / location permissions, Google sign-in included', () => {
    const gradle = read('android/app/build.gradle');
    const old = JSON.parse(read('android-twa-old/twa-manifest.json'));
    assert(/applicationId "com\.therack"/.test(gradle));
    assert(Number(gradle.match(/versionCode (\d+)/)[1]) > old.appVersionCode);
    const manifest = read('android/app/src/main/AndroidManifest.xml');
    for (const p of ['INTERNET', 'CAMERA', 'ACCESS_COARSE_LOCATION']) assert(manifest.includes('android.permission.' + p), p);
    assert(!manifest.includes('READ_MEDIA_IMAGES'), 'the system photo picker needs no media permission');
    assert(manifest.includes('android.media.action.IMAGE_CAPTURE'));
    assert(/rgcfaIncludeGoogle = true/.test(read('android/variables.gradle')));
});
check('the release script never takes or stores a password', () => {
    const s = read('scripts/android-release.js');
    assert(!/storepass|keypass|PASSWORD/.test(s));
});
check('nothing for the Android build is published with the website', () => {
    const ignore = JSON.parse(read('firebase.json')).hosting.ignore;
    for (const p of ['android/**', 'android-twa-old/**', 'signing/**', 'www/**', 'scripts/**', 'package.json', 'package-lock.json', 'capacitor.config.json', '**/node_modules/**']) assert(ignore.includes(p), p);
    for (const p of ['**/*.aab', '**/*.apk']) assert(ignore.includes(p), p);
    assert(read('.gitignore').split(/\r?\n/).includes('*.aab'), 'a built app bundle is never committed');
});

done();
