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
        // Say so and let the person choose when: reloading by itself would drop them back at the start of the app.
        if (typeof showUndoToast === 'function') {
            showUndoToast('A new version is ready.', () => location.reload(), { ms: 15000, actionLabel: 'Reload', doneText: '' });
            return;
        }
        const typing = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && document.activeElement.value;
        if (typing) return;
        location.reload();
    });
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js').catch((err) => {
            console.warn('Offline support unavailable:', err);
        });
    });
}
