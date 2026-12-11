// Assembles www/, the web files that are packed INSIDE the Android app (capacitor.config.json "webDir").
// Firebase Hosting serves the repository root, which also holds the Android project, tests and tooling, so the app gets
// its own copy of just the app's files. A list of what to take, not what to leave out: nothing private can slip in.
// The service worker is deliberately not included (see js/pwa.js).
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = path.join(root, 'www');
const TAKE = ['index.html', 'privacy.html', 'delete-account.html', 'manifest.webmanifest', 'css', 'js', 'icons'];

function buildWww() {
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(out);
    for (const name of TAKE) fs.cpSync(path.join(root, name), path.join(out, name), { recursive: true });
    return out;
}

if (require.main === module) console.log('Built ' + path.relative(root, buildWww()) + path.sep);
module.exports = { buildWww, TAKE };
