'use strict';
// Offline cache and the "Install this app" button.
if ('serviceWorker' in navigator) window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
// When an update takes over a page that was already open from the old cache, reload once so the new version shows. Drafts autosave, so nothing is lost.
if ('serviceWorker' in navigator) { const hadWorker = !!navigator.serviceWorker.controller; navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadWorker) window.location.reload(); }); }
(() => {
  const btn = document.getElementById('install'), hint = document.getElementById('ioshint');
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (standalone) return;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios && hint) hint.hidden = false;
  let prompt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; if (btn) btn.hidden = false; });
  if (btn) btn.addEventListener('click', async () => { if (!prompt) return; const p = prompt; prompt = null; btn.hidden = true; p.prompt(); });
  window.addEventListener('appinstalled', () => { if (btn) btn.hidden = true; });
})();
