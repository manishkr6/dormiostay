/* global document, window */
// Starts the homepage photo download before the app has loaded. Every route shares index.html, so
// a plain preload tag would download the photo on pages that never show it.
// This is a separate file because the Content Security Policy does not allow inline scripts.
(() => {
  if (window.location.pathname !== '/') return;
  for (const [href, media] of [
    ['/assets/hero-bg-mobile.webp', '(max-width: 639px)'],
    ['/assets/hero-bg.webp', '(min-width: 640px)'],
  ]) {
    const link = document.createElement('link');
    link.rel = 'preload';
    link.setAttribute('as', 'image');
    link.type = 'image/webp';
    link.media = media;
    link.setAttribute('fetchpriority', 'high');
    link.href = href;
    document.head.append(link);
  }
})();
