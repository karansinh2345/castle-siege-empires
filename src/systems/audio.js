/* audio.js -- GKAudio: zero-dependency PROCEDURAL sound (Web Audio API synth). Koi .ogg/.mp3 file nahi => 0 KB download, 0 MB RAM sample cache.
 * KYA KARTA HAI: sword clash, arrow volley, fire arrow, cavalry hooves, trample (hathi), horn, bell (Relic of Dawn), keep collapse, UI click,
 *   aur ambient loops (wind / rain) seedha oscillators + noise buffer se banata hai. Mute + volume (GKMobile.settings.sound/volume, HUD speaker button).
 * KAISE KAAM KARTA HAI:
 *   - Ek AudioContext (pehle user tap par unlock -- browser rule). master gain -> destination; sfx bus + ambient bus alag (ambient aadha volume).
 *   - Noise = 1 s white-noise AudioBuffer EK baar banta hai, har sound usi ko BufferSource se bajata hai (naya buffer nahi => GC nahi).
 *   - VOICE CAP 8 (CLAUDE.md audio rule) + per-kind THROTTLE 80 ms: 100 talwaarein ek saath chalein to bhi max ~8 nodes chain. Har voice onended par free.
 *   - Sound = chhota envelope (attack/decay) wala graph: noise -> biquad filter -> gain, ya oscillator(s) -> gain. Distance -> volume (pan/vol args).
 *   - Ambient: noise loop -> lowpass/bandpass + slow LFO (wind gust). setAmbient('none') stop karta hai. Tab hidden => context suspend (battery).
 *   - Game logic (sim) ise kabhi nahi chhoota -- sirf renderer/UI events se bajta hai (determinism safe).
 * Naya sound = SYN mein ek function (ctx, t, out, v) + play('naam'). */
const GKAudio = (function () {
  const MAXV = 8, THROTTLE_MS = 80;                    // yeh badlo: MAXV = ek saath max sounds, THROTTLE = ek hi kism ka sound kitni jaldi dobara
  let ctx = null, master = null, sfx = null, ambBus = null, noise = null, voices = 0, amb = null, ambKind = 'none';
  const last = {};
  const S = () => (window.GKMobile ? GKMobile.settings : { sound: true, volume: 0.7 });

  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
    try { ctx = new AC(); } catch (e) { return null; }
    master = ctx.createGain(); master.connect(ctx.destination); sfx = ctx.createGain(); sfx.connect(master); ambBus = ctx.createGain(); ambBus.gain.value = 0.5; ambBus.connect(master);
    const n = ctx.sampleRate | 0; noise = ctx.createBuffer(1, n, ctx.sampleRate); const d = noise.getChannelData(0);
    let s = 1234567; for (let i = 0; i < n; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; d[i] = s / 2147483648 - 1; }   // seeded noise (koi Math.random nahi)
    applyVolume(); return ctx;
  }
  function applyVolume() { if (!master) return; const st = S(); master.gain.value = st.sound ? (typeof st.volume === 'number' ? st.volume : 0.7) : 0; }
  function unlock() { const c = ensure(); if (c && c.state === 'suspended') c.resume(); }
  function suspend() { if (ctx && ctx.state === 'running') ctx.suspend(); }

  /* ---- building blocks (har call naye nodes = Web Audio ka normal tareeka; voice cap se limited) ---- */
  function env(g, t, a, peak, dec) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); }
  function noiseSrc(t, dur, rate) { const b = ctx.createBufferSource(); b.buffer = noise; b.playbackRate.value = rate || 1; b.start(t, (t * 7.31) % 0.5, dur + 0.05); return b; }
  function filt(type, f, q) { const x = ctx.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q || 1; return x; }
  function osc(type, f, t, dur) { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); o.start(t); o.stop(t + dur + 0.05); return o; }
  function track(node) { voices++; node.onended = () => { voices--; }; }

  const SYN = {
    clash(t, out, v) {                                  // talwaar: metallic partials (inharmonic) + chhota noise "chink"
      const g = ctx.createGain(); g.connect(out); env(g, t, 0.003, 0.35 * v, 0.22);
      const fs = [1870, 2630, 3410]; let lastO = null;
      for (let k = 0; k < 3; k++) { const o = osc('triangle', fs[k] * (0.92 + ((t * 13.7 + k) % 0.16)), t, 0.25); o.connect(g); lastO = o; }
      const n = noiseSrc(t, 0.06, 1.4), hp = filt('highpass', 3000, 0.8), ng = ctx.createGain(); env(ng, t, 0.002, 0.25 * v, 0.05); n.connect(hp); hp.connect(ng); ng.connect(out);
      track(lastO);
    },
    arrow(t, out, v) {                                  // teer: bandpass noise whoosh (frequency neeche girti)
      const n = noiseSrc(t, 0.35, 1), bp = filt('bandpass', 2400, 4), g = ctx.createGain();
      bp.frequency.setValueAtTime(3200, t); bp.frequency.exponentialRampToValueAtTime(900, t + 0.3); env(g, t, 0.04, 0.22 * v, 0.28);
      n.connect(bp); bp.connect(g); g.connect(out); track(n);
    },
    volley(t, out, v) { SYN.arrow(t, out, v); SYN.arrow(t + 0.05, out, v * 0.7); },
    fire(t, out, v) {                                   // jalta teer: lowpass rumble + crackle
      const n = noiseSrc(t, 0.5, 0.6), lp = filt('lowpass', 700, 1), g = ctx.createGain(); env(g, t, 0.05, 0.3 * v, 0.45); n.connect(lp); lp.connect(g); g.connect(out);
      const c = noiseSrc(t, 0.4, 2), hp = filt('highpass', 4500, 1), cg = ctx.createGain(); env(cg, t + 0.02, 0.01, 0.12 * v, 0.3); c.connect(hp); hp.connect(cg); cg.connect(out); track(n);
    },
    hooves(t, out, v) {                                 // ghode ke 4 taap (galloping rhythm): low thumps
      let lastO = null;
      for (let k = 0; k < 4; k++) { const tt = t + [0, 0.09, 0.21, 0.3][k], o = osc('sine', 120, tt, 0.09), g = ctx.createGain();
        o.frequency.exponentialRampToValueAtTime(55, tt + 0.08); env(g, tt, 0.004, 0.4 * v, 0.08); o.connect(g); g.connect(out); lastO = o; }
      track(lastO);
    },
    trample(t, out, v) {                                // hathi: bhaari boom + rumble
      const o = osc('sine', 70, t, 0.6), g = ctx.createGain(); o.frequency.exponentialRampToValueAtTime(32, t + 0.5); env(g, t, 0.01, 0.7 * v, 0.55); o.connect(g); g.connect(out);
      const n = noiseSrc(t, 0.5, 0.4), lp = filt('lowpass', 300, 1), ng = ctx.createGain(); env(ng, t, 0.02, 0.4 * v, 0.45); n.connect(lp); lp.connect(ng); ng.connect(out); track(o);
    },
    horn(t, out, v) {                                   // war horn: 2 sawtooth (5th) -> lowpass, slow attack
      const g = ctx.createGain(), lp = filt('lowpass', 900, 2); lp.connect(g); g.connect(out);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3 * v, t + 0.15); g.gain.setValueAtTime(0.3 * v, t + 0.9); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
      const a = osc('sawtooth', 146.8, t, 1.4), b = osc('sawtooth', 220, t, 1.4); a.frequency.setValueAtTime(130, t); a.frequency.linearRampToValueAtTime(146.8, t + 0.2); a.connect(lp); b.connect(lp); track(a);
    },
    bell(t, out, v) {                                   // Relic of Dawn: bell = inharmonic partials, lamba decay
      let lastO = null; const base = 220, P = [0.5, 1, 1.183, 1.506, 2, 2.514, 2.662, 3.011], A = [0.5, 0.35, 0.25, 0.2, 0.18, 0.12, 0.1, 0.06];
      for (let k = 0; k < P.length; k++) { const o = osc('sine', base * P[k], t, 4), g = ctx.createGain(); env(g, t, 0.005, A[k] * v, 3.5 - k * 0.3); o.connect(g); g.connect(out); lastO = o; }
      track(lastO);
    },
    keep(t, out, v) { SYN.trample(t, out, v * 1.2); SYN.trample(t + 0.25, out, v * 0.8); },   // qila gira
    click(t, out, v) { const o = osc('square', 1400, t, 0.04), g = ctx.createGain(); env(g, t, 0.002, 0.12 * v, 0.03); o.connect(g); g.connect(out); track(o); },
    death(t, out, v) { const n = noiseSrc(t, 0.18, 0.7), lp = filt('lowpass', 500, 1), g = ctx.createGain(); env(g, t, 0.005, 0.25 * v, 0.15); n.connect(lp); lp.connect(g); g.connect(out); track(n); },
  };

  /* play(kind, vol 0..1): throttle + voice cap + settings check. Return true agar baja. */
  function play(kind, vol) {
    const st = S(); if (!st.sound) return false; if (!ctx) return false;          // unlock se pehle chup (browser autoplay rule)
    if (ctx.state !== 'running' || voices >= MAXV || !SYN[kind]) return false;
    const now = performance.now(); if (last[kind] && now - last[kind] < THROTTLE_MS) return false; last[kind] = now;
    try { SYN[kind](ctx.currentTime + 0.005, sfx, Math.max(0.05, Math.min(1, vol === undefined ? 1 : vol))); } catch (e) { return false; }
    return true;
  }
  /* ambient loop: 'wind' | 'rain' | 'none'. Ek hi loop chalta hai (purana band). */
  function setAmbient(kind) {
    if (kind === ambKind) return; ambKind = kind; if (amb) { try { amb.src.stop(); amb.lfo.stop(); } catch (e) { /* already */ } amb = null; }
    if (!ensure() || kind === 'none') return;
    if (S().saver) return;                                                                   // Phase 8: battery saver ON => ambient loop band (sirf short SFX); ambKind yaad rehta hai
    const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true; const f = filt(kind === 'rain' ? 'highpass' : 'lowpass', kind === 'rain' ? 1800 : 420, kind === 'rain' ? 0.5 : 0.8), g = ctx.createGain();
    g.gain.value = kind === 'rain' ? 0.18 : 0.22; const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = kind === 'rain' ? 0.3 : 0.12; lg.gain.value = kind === 'rain' ? 0.04 : 0.12;
    lfo.connect(lg); lg.connect(g.gain); if (kind === 'wind') { const lf = ctx.createGain(); lf.gain.value = 160; lfo.connect(lf); lf.connect(f.frequency); }   // jhonke: volume + filter dono ghoomte hain
    src.connect(f); f.connect(g); g.connect(ambBus); src.start(); lfo.start(); amb = { src, lfo };
  }
  function setVolume(v) { const st = S(); st.volume = Math.max(0, Math.min(1, v)); applyVolume(); if (window.GKMobile) GKMobile.save(); }
  function toggleMute() { const st = S(); st.sound = !st.sound; applyVolume(); if (window.GKMobile) GKMobile.save(); if (st.sound) { unlock(); play('click', 0.8); } return st.sound; }
  /* battery saver toggle par ambient dobara lagao/hatao (GKMobile.applySaver se) */
  function refreshAmbient() { const k = ambKind; ambKind = ''; setAmbient(k || 'none'); }
  function stats() { return { voices, state: ctx ? ctx.state : 'none', amb: ambKind }; }

  if (typeof document !== 'undefined') {
    document.addEventListener('pointerdown', unlock, { passive: true }); document.addEventListener('keydown', unlock);   // pehla tap/key = unlock (browser autoplay policy)
    document.addEventListener('visibilitychange', () => { if (document.hidden) suspend(); else if (ctx && S().sound) ctx.resume(); });
  }
  return { play, setAmbient, refreshAmbient, setVolume, toggleMute, applyVolume, unlock, stats, MAXV };
})();
window.GKAudio = GKAudio;   // FIX Phase 7: top-level const window par nahi hota -- 'window.GKAudio' checks (Esc router, save.js) ke liye zaroori
// end of audio.js -- naya sound: SYN mein function + GKAudio.play('naam', vol). Voice cap MAXV=8, throttle 80 ms (CLAUDE.md audio rule). Files = 0.
// Update Phase 8: battery saver mein ambient band (refreshAmbient), window export.
