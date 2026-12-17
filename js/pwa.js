// Registers the service worker (see /sw.js) so the app can be installed and
// opens offline. Only on the website: inside the Android app the files are
// already bundled on the device (the app is served from https://localhost) and
// this does nothing.
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !RackNative.isNative()) {
    // A returning browser can open the OLD pages first. When a new service worker takes over, load the new version once
    // (never while something is being typed), so sign-in and everything else run the same code as the page they came with.
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || reloaded) return;
        reloaded = true;
        const typing = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && document.activeElement.value;
        const signedIn = !!(window.Firebase && window.Firebase.auth && window.Firebase.auth.currentUser);
        // Signed out: there is no place to lose, and an old sign-in page that does nothing is the bug this fixes, so load the new version now.
        if (!signedIn && !typing) { location.reload(); return; }
        // Signed in: say so and let the person choose when. Reloading by itself would drop them back at the start of the app.
        if (typeof showUndoToast === 'function') {
            showUndoToast('A new version is ready.', () => location.reload(), { ms: 15000, actionLabel: 'Reload', doneText: '' });
            return;
        }
        if (typing) return;
        location.reload();
    });
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js').catch((err) => {
            console.warn('Offline support unavailable:', err);
        });
    });
}
