// Registers the service worker (see /sw.js) so the app can be installed and
// opens offline. Only on the website: inside the Android app the files are
// already bundled on the device (the app is served from https://localhost) and
// this does nothing.
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !RackNative.isNative()) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js').catch((err) => {
            console.warn('Offline support unavailable:', err);
        });
    });
}
