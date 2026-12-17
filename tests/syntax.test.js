// Every script in js/ must at least parse: a stray character in one file silently breaks everything after it in the page.
const { check, done, assert } = require('./_harness');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const dir = path.join(__dirname, '..', 'js');
const MODULES = ['firebase-config.js', 'firebase-init.js'];       // ES modules: not classic scripts
for (const f of fs.readdirSync(dir).filter(n => n.endsWith('.js') && !MODULES.includes(n))) {
    check('js/' + f + ' parses', () => {
        try { new vm.Script(fs.readFileSync(path.join(dir, f), 'utf8'), { filename: f }); }
        catch (e) { assert(false, f + ': ' + e.message); }
    });
}
done();
