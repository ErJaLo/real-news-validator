// Minimal background service worker placeholder for MV3
// Currently only logs startup -- reserved for future functionality.
self.addEventListener('install', (ev) => {
  console.log('Real News Validator service worker installed');
});

self.addEventListener('activate', (ev) => {
  console.log('Real News Validator service worker activated');
});
