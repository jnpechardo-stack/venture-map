'use strict';
// Offline cache and the "Add to Home Screen" button.
if ('serviceWorker' in navigator) window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
(() => {
  const bar = document.getElementById('installbar'), btn = document.getElementById('install'), help = document.getElementById('installhelp');
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (!bar || standalone) return;
  bar.hidden = false;
  // Where the browser offers its own install window, the button opens it; elsewhere it shows the steps.
  function steps() {
    const ua = navigator.userAgent;
    if (/FBAN|FBAV|FB_IAB|Instagram|Messenger|Line\/|GSA\/|; wv\)/.test(ua)) return 'This app’s built-in browser cannot add it. Open this page in Safari (iPhone) or Chrome (Android) first.';
    if (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'Tap the Share button (it may be inside the ⋯ menu), scroll down, then tap Add to Home Screen. If it is not listed, open this page in Safari.';
    if (/Android/.test(ua)) return 'Tap the ⋮ menu at the top right, then Add to Home screen (or Install app).';
    if (/Macintosh/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua)) return 'In the Safari menu bar, click File, then Add to Dock.';
    return 'Click the install icon at the right end of the address bar. In Chrome you can also use the ⋮ menu, then Cast, save and share, then Install page as app. If neither is there, the app may already be installed, or this browser cannot install it.';
  }
  let prompt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; help.hidden = true; });
  btn.addEventListener('click', () => {
    if (prompt) { const p = prompt; prompt = null; p.prompt(); return; }
    help.textContent = steps(); help.hidden = false;
  });
  window.addEventListener('appinstalled', () => { bar.hidden = true; });
})();
