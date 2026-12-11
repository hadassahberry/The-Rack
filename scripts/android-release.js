// "npm run android:release": copy the web files into the app, build the release bundle and sign it with the upload key.
// jarsigner asks for the keystore password itself, in this terminal: no password is read, stored or logged by this script.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { buildWww } = require('./build-www.js');

const root = path.join(__dirname, '..');
const android = path.join(root, 'android');
const keystore = process.env.RACK_KEYSTORE || path.join(root, 'signing', 'android.keystore');
const alias = process.env.RACK_KEY_ALIAS || 'android';
const windows = process.platform === 'win32';

const fail = (message) => { console.error('\n' + message); process.exit(1); };

// Capacitor 8 needs Java 21.
function findJdk() {
    const parents = [path.join(os.homedir(), '.jdks'), path.join(os.homedir(), '.bubblewrap', 'jdk'),
        'C:\\Program Files\\Eclipse Adoptium', 'C:\\Program Files\\Java'];
    const found = [process.env.JAVA_HOME];
    for (const parent of parents) {
        if (fs.existsSync(parent)) found.push(...fs.readdirSync(parent).map(n => path.join(parent, n)));
    }
    return found.filter(Boolean).find(dir => {
        const release = path.join(dir, 'release');
        return fs.existsSync(release) && /JAVA_VERSION="2[1-9]/.test(fs.readFileSync(release, 'utf8'));
    });
}

function run(command, args, options = {}) {
    const r = spawnSync(command, args, { stdio: 'inherit', cwd: root, ...options });
    if (r.status !== 0) fail(`Stopped: "${path.basename(command)} ${args[0] || ''}" did not finish.`);
}

const jdk = findJdk();
if (!jdk) fail('No Java 21 (or newer) JDK found. Install one, or set JAVA_HOME to it.');
const sdk = process.env.ANDROID_HOME || path.join(os.homedir(), '.bubblewrap', 'android_sdk');
if (!fs.existsSync(sdk)) fail('No Android SDK found. Set ANDROID_HOME.');
if (!fs.existsSync(keystore)) fail('Signing key not found at ' + keystore + ' (set RACK_KEYSTORE if it lives elsewhere).');
if (!fs.existsSync(path.join(android, 'app', 'google-services.json'))) {
    fail('android/app/google-services.json is missing. Download it from the Firebase console: Google sign-in cannot work without it.');
}

const env = { ...process.env, JAVA_HOME: jdk, ANDROID_HOME: sdk };
if (windows) env.JAVA_TOOL_OPTIONS = ((env.JAVA_TOOL_OPTIONS || '') + ' -Djavax.net.ssl.trustStoreType=Windows-ROOT').trim();

buildWww();
run(process.execPath, [path.join(root, 'node_modules', '@capacitor', 'cli', 'bin', 'capacitor'), 'sync', 'android'], { env });
// The full path: some Windows setups (NoDefaultCurrentDirectoryInExePath) won't run a script by name from its own folder.
if (windows) run('cmd.exe', ['/c', path.join(android, 'gradlew.bat'), 'bundleRelease'], { env, cwd: android });
else run('./gradlew', ['bundleRelease'], { env, cwd: android });

const gradle = fs.readFileSync(path.join(android, 'app', 'build.gradle'), 'utf8');
const versionCode = (gradle.match(/versionCode\s+(\d+)/) || [])[1];
const unsigned = path.join(android, 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab');
const signed = path.join(root, `the-rack-v${versionCode}.aab`);

console.log('\nSigning with your upload key. Type the keystore password when asked.');
const jarsigner = path.join(jdk, 'bin', windows ? 'jarsigner.exe' : 'jarsigner');
run(jarsigner, ['-sigalg', 'SHA256withRSA', '-digestalg', 'SHA-256', '-keystore', keystore, '-signedjar', signed, unsigned, alias], { env });
console.log('\nDone. Upload this file to Google Play:\n  ' + signed);
