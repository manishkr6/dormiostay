/* global document */
// Applies the web fonts once they have loaded, so that they never delay the first paint.
// This is a separate file because the Content Security Policy does not allow inline handlers.
(() => {
  const link = document.querySelector('link[data-font-stylesheet]');
  if (!link) return;
  const apply = () => {
    link.media = 'all';
  };
  // This script is async, so the stylesheet may already have loaded.
  if (link.sheet) apply();
  else link.addEventListener('load', apply, { once: true });
})();
