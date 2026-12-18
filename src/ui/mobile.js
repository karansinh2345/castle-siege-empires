/* mobile.js -- GKMobile: mobile/PWA helpers (settings, haptics, fullscreen, pinch-zoom, auto-pause, audio unlock, battery saver, install prompt, service worker).
 * KYA KARTA HAI: phone par game ko smooth + installable banata hai. Koi gameplay logic nahi; sim ko nahi chhoota (determinism safe).
 * KAISE KAAM KARTA HAI:
 *   - settings = {haptics, saver} localStorage mein (try/catch -- private mode mein bhi crash nahi). change() callback se save.
 *   - vibrate(ms): navigator.vibrate chhota pulse, settings.haptics off ho ya API na ho to no-op; 80 ms throttle (motor spam nahi).
 *   - applySaver(game): Phaser 3.90 loop ka fps limit 30 par (hasFpsLimit/_limitRate) + sleep()/wake() taaki naya step function bind ho.
 *     NOTE DPR: Phaser 3.90 canvas CSS-px size ka banata hai (devicePixelRatio ignore) => render resolution already <= 1x, 1.5 cap ki zaroorat nahi
 *     (3x phone par bhi GPU load kam hi rehta hai). Isliye koi extra resolution code nahi jodha -- sirf ye comment.
 *   - attachPinch(scene,get,set): do ungli ka distance ratio -> zoom (caller 1..3 clamp karta hai, desktop wheel jaisi limits).
 *   - onHidden(cb): visibilitychange par cb (battle auto-pause, joystick reset).
 *   - unlockAudio(game): pehle touch/click par AudioContext resume (Phaser sound + GKAudio synth dono). FIX Phase 7: placeholder flag ab asli audio chalata hai.
 *   - PWA: beforeinstallprompt pakadta hai (Install button), service worker register (sirf https ya localhost?pwa -- dev mein stale cache nahi). */
const GKMobile = (function () {
  const KEY = 'gk-settings-v1';
  const settings = { haptics: true, saver: false, sound: true, volume: 0.7, speed: 1 };      // sound/volume = GKAudio (procedural Web Audio, Phase 7), speed = Campaign default time-speed (1/2/4/8)
  try { const o = JSON.parse(localStorage.getItem(KEY) || '{}'); if (typeof o.haptics === 'boolean') settings.haptics = o.haptics; if (typeof o.saver === 'boolean') settings.saver = o.saver; if (typeof o.sound === 'boolean') settings.sound = o.sound; if (typeof o.volume === 'number' && o.volume >= 0 && o.volume <= 1) settings.volume = o.volume; if ([1, 2, 4, 8].indexOf(o.speed) >= 0) settings.speed = o.speed; } catch (e) { /* storage band -- defaults */ }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ } }

  let lastVib = 0;
  function vibrate(p) {                                         // p = ms ya [on,off,on]; yeh badlo to haptic ka feel badlega
    if (!settings.haptics || !navigator.vibrate) return;
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;      // FIX: pehle tap se pehle vibrate() Chrome console mein 'Blocked call' intervention log karta tha
    const t = performance.now(); if (t - lastVib < 80) return; lastVib = t;
    try { navigator.vibrate(p); } catch (e) { /* kuch browsers block karte hain */ }
  }

  function applySaver(game) {
    const L = game && game.loop; if (!L) return;
    const on = settings.saver;
    L.hasFpsLimit = on; L.fpsLimit = on ? 30 : 0; L._limitRate = on ? 1000 / 30 : 0;      // Phaser fps.limit ka runtime roop
    if (L.running) { L.sleep(); L.wake(); }                    // wake() sahi (limit/non-limit) step function bind karta hai
    if (window.GKAudio && GKAudio.refreshAmbient) GKAudio.refreshAmbient();   // Phase 8: saver ON = ambient band, OFF = wapas
  }
  function bootFps() { return settings.saver ? { limit: 30 } : {}; }                     // Phaser config 'fps' ke liye (main.js)

  const fsEl = () => document.documentElement;
  const fsSupported = !!(fsEl().requestFullscreen || fsEl().webkitRequestFullscreen);
  const inFs = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  function toggleFullscreen() {
    try {
      if (inFs()) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
      const p = (fsEl().requestFullscreen || fsEl().webkitRequestFullscreen).call(fsEl());
      const lock = () => { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); };    // landscape lock (Android Chrome); fail ho to chalta rahe
      if (p && p.then) p.then(lock).catch(() => {}); else lock();
    } catch (e) { /* user gesture na ho to throw -- ignore */ }
  }

  function attachPinch(scene, get, set) {
    const inp = scene.input; inp.addPointer(1); let d0 = 0, z0 = 1;
    inp.on('pointermove', () => {
      const a = inp.pointer1, b = inp.pointer2; if (!a || !b || !a.isDown || !b.isDown) { d0 = 0; return; }
      const d = Math.hypot(a.x - b.x, a.y - b.y); if (d < 12) return;
      if (!d0) { d0 = d; z0 = get(); return; }
      set(z0 * d / d0);                                          // ungli faile -> zoom in
    });
    inp.on('pointerup', () => { d0 = 0; });
  }

  const hiddenCbs = [];
  function onHidden(cb) { hiddenCbs.push(cb); }
  document.addEventListener('visibilitychange', () => { if (document.hidden) for (let i = 0; i < hiddenCbs.length; i++) hiddenCbs[i](); });
  window.addEventListener('pagehide', () => { for (let i = 0; i < hiddenCbs.length; i++) hiddenCbs[i](); });

  function unlockAudio(game) {
    const f = () => { const s = game.sound; if (s && s.context && s.context.state === 'suspended') s.context.resume(); if (window.GKAudio) GKAudio.unlock(); };
    document.addEventListener('pointerdown', f, { once: true, passive: true });
  }

  let deferred = null, installCb = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; if (installCb) installCb(true); });
  window.addEventListener('appinstalled', () => { deferred = null; if (installCb) installCb(false); });
  function onInstallAvail(cb) { installCb = cb; cb(!!deferred); }
  function canInstall() { return !!deferred; }
  function install() { if (!deferred) return; deferred.prompt(); deferred.userChoice.finally(() => { deferred = null; if (installCb) installCb(false); }); }

  function registerSW() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return;                  // http://LAN-IP par SW allowed nahi (browser rule)
    const dev = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (dev && !/[?&]pwa\b/.test(location.search)) return;                                  // localhost par sirf ?pwa se (warna code edit karte waqt stale cache)
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  document.addEventListener('contextmenu', e => e.preventDefault());                         // long-press menu band (touch)
  return { settings, save, vibrate, applySaver, bootFps, fsSupported, toggleFullscreen, inFs, attachPinch, onHidden, unlockAudio, onInstallAvail, install, canInstall, registerSW };
})();
window.GKMobile = GKMobile;   // FIX Phase 7: top-level const window par nahi hota -- 'window.GKMobile' checks (Esc router, save.js) ke liye zaroori
// end of mobile.js -- naya mobile feature: yahan helper, UI wiring ui.js mein. SW file = tools/build_pwa.py se auto-generate (sw.js).
