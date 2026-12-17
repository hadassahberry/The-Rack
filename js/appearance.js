// Appearance: light/dark/device theme, one of a few accent palettes, text size, and the colorblind-safe marks.
// Loaded in <head> so the saved look is on the page before it paints (a device-level copy, "rack_appearance").
// The choices themselves are settings of the account (Settings → Appearance, js/settings-more.js).
const THEMES = ['light', 'dark', 'auto'];
const ACCENTS = ['burgundy', 'plum', 'teal', 'navy'];
const TEXT_SIZES = ['small', 'default', 'large', 'xlarge'];

// Which look is on, given the saved choices and whether the device is in dark mode. Pure (tests/appearance.test.js).
function resolveAppearance(p = {}, deviceDark = false) {
    const theme = THEMES.includes(p.theme) ? p.theme : 'auto';       // nothing chosen: follow the device
    return {
        dark: theme === 'dark' || (theme === 'auto' && !!deviceDark),
        accent: ACCENTS.includes(p.accent) ? p.accent : 'burgundy',
        text: TEXT_SIZES.includes(p.textSize) ? p.textSize : 'default',
        colorblind: p.colorblind === true
    };
}

function applyAppearance(p) {
    if (typeof document === 'undefined') return;
    let dark = false;
    try { dark = window.matchMedia('(prefers-color-scheme: dark)').matches; } catch (e) { /* no media queries */ }
    const a = resolveAppearance(p, dark);
    const root = document.documentElement;
    root.dataset.theme = a.dark ? 'dark' : 'light';
    root.dataset.accent = a.accent;
    root.dataset.text = a.text;
    root.classList.toggle('colorblind', a.colorblind);
    try { localStorage.setItem('rack_appearance', JSON.stringify({ theme: p.theme, accent: p.accent, textSize: p.textSize, colorblind: p.colorblind })); } catch (e) { /* storage off */ }
}

if (typeof document !== 'undefined') {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem('rack_appearance')) || {}; } catch (e) { /* none yet */ }
    applyAppearance(saved);
    try { window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyAppearance(saved = (JSON.parse(localStorage.getItem('rack_appearance')) || {}))); } catch (e) { /* ignore */ }
}
if (typeof module !== 'undefined') module.exports = { resolveAppearance, THEMES, ACCENTS, TEXT_SIZES };
