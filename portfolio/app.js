/* ============================================================================
 *  AJEET RAWAT · SCROLL-DRIVEN 3D DRAGON PORTFOLIO CONTROLLER
 *  - Starting loading screen plays the live opening animation of the 3D film
 *    (t = 0.0s -> 4.5s) as WebGL compiles shaders & textures.
 *  - Scroll position smoothly scrubs the entire 60-second Sculta-Pipe 3D film
 *    with eased inertia, act-based section transitions, and HUD synchronization.
 * ========================================================================== */
(function () {
  'use strict';

  const bgCanvas = document.getElementById('bg-canvas');
  const dragonCanvas = document.getElementById('dragon-canvas');
  const loader = document.getElementById('loader');
  const loaderBar = document.getElementById('loader-bar');
  const loaderPct = document.getElementById('loader-pct');
  const loaderStatus = document.getElementById('loader-status');
  const loaderTime = document.getElementById('loader-time');
  const loaderEnter = document.getElementById('loader-enter');

  const actLabel = document.getElementById('act-label');
  const actTime = document.getElementById('act-time');
  const flightFill = document.getElementById('flight-fill');
  const transitionMist = document.getElementById('transition-mist');

  const btnAudio = document.getElementById('btn-audio');
  const iconAudioOff = document.getElementById('icon-audio-off');
  const iconAudioOn = document.getElementById('icon-audio-on');
  const btnReplayIntro = document.getElementById('btn-replay-intro');
  const btnCopyEmail = document.getElementById('btn-copy-email');
  const copyEmailText = document.getElementById('copy-email-text');

  const navLinks = Array.from(document.querySelectorAll('.hud-nav__links a'));
  const railDots = Array.from(document.querySelectorAll('.rail-dot'));
  const sections = Array.from(document.querySelectorAll('.story-section'));
  const reveals = Array.from(document.querySelectorAll('.reveal'));

  // Keep all explicitly requested cinematic animations, spring physics & Z-depth transitions active
  // even when Windows "Animation effects" (prefers-reduced-motion) is toggled off.
  const prefersReducedMotion = false;
  const INTRO_END = 5.5; // Slow-motion opening window played over 14s real-time
  const INTRO_REAL_SECONDS = 14.0;
  const FILM_DURATION = 60.0;

  let film = null;
  let state = 'loading'; // 'loading' | 'portfolio'
  let introElapsed = 0;
  let lastFrameNow = null;
  let introProgress = 0;
  let displayTime = 0;
  let targetTime = 0;
  let scrollVel = 0; // Spring physics velocity for natural momentum & settle
  let lastRenderedTime = -1;
  let lastDragonScreen = { x: 0.5, y: 0.55, visible: true };
  let lastChestScreen = { x: 0.38, y: 0.62, visible: true };

  // Real damped spring physics parameters (mass, stiffness, damping)
  const SCROLL_SPRING = { mass: 2.4, stiffness: 10.5, damping: 9.2, maxVel: 5.2 };

  // Mathematical cubic-bezier(p1x, p1y, p2x, p2y) slow-in / slow-out solver
  function cubicBezier(p1x, p1y, p2x, p2y, x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const cx = 3 * p1x, bx = 3 * (p2x - p1x) - cx, ax = 1 - cx - bx;
    const cy = 3 * p1y, by = 3 * (p2y - p1y) - cy, ay = 1 - cy - by;
    let t = x;
    for (let i = 0; i < 6; i++) {
      const xt = ((ax * t + bx) * t + cx) * t - x;
      const dxdt = (3 * ax * t + 2 * bx) * t + cx;
      if (Math.abs(dxdt) < 1e-5) break;
      t = Math.max(0, Math.min(1, t - xt / dxdt));
    }
    return ((ay * t + by) * t + cy) * t;
  }
  let lastActKey = '';
  let mistTimer = null;
  let autoDismissTimer = null;
  let roarFired = false;

  // Procedural Web Audio (wind + soft chime + optional sunset roar)
  const audio = {
    ctx: null,
    enabled: false,
    windGain: null,
    init() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        return;
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      const len = this.ctx.sampleRate * 2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 320;
      filter.Q.value = 1.1;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0.045;
      src.connect(filter);
      filter.connect(this.windGain);
      this.windGain.connect(this.ctx.destination);
      src.start();
    },
    setEnabled(on) {
      this.enabled = on;
      if (on) {
        try { this.init(); } catch (e) {}
      }
      if (this.windGain && this.ctx) {
        this.windGain.gain.setTargetAtTime(on ? 0.048 : 0.0, this.ctx.currentTime, 0.25);
      }
      iconAudioOff.hidden = on;
      iconAudioOn.hidden = !on;
      btnAudio.setAttribute('aria-pressed', String(on));
    },
    playTransitionChime() {
      if (!this.enabled || !this.ctx) return;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(293.66, t);
      osc.frequency.exponentialRampToValueAtTime(440.0, t + 0.32);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.055, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 1.15);
    },
    playRoar() {
      if (!this.enabled || !this.ctx) return;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const f = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(112, t);
      osc.frequency.exponentialRampToValueAtTime(58, t + 1.4);
      osc.frequency.exponentialRampToValueAtTime(138, t + 2.6);
      osc.frequency.exponentialRampToValueAtTime(42, t + 4.4);
      f.type = 'lowpass';
      f.frequency.setValueAtTime(280, t);
      f.frequency.linearRampToValueAtTime(1250, t + 1.9);
      f.frequency.exponentialRampToValueAtTime(160, t + 4.4);
      g.gain.setValueAtTime(0.005, t);
      g.gain.linearRampToValueAtTime(0.28, t + 0.6);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 4.5);
      osc.connect(f);
      f.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 4.6);
    }
  };

  function formatFilmTime(t, includeTenths) {
    const clamped = Math.max(0, Math.min(FILM_DURATION, t));
    const mins = Math.floor(clamped / 60);
    const secs = Math.floor(clamped % 60);
    const base = String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
    if (!includeTenths) return base;
    const tenths = Math.floor((clamped % 1) * 10);
    return base + '.' + tenths;
  }

  function flashMist() {
    if (prefersReducedMotion || state !== 'portfolio') return;
    transitionMist.classList.add('is-flashing');
    clearTimeout(mistTimer);
    mistTimer = setTimeout(() => {
      transitionMist.classList.remove('is-flashing');
    }, 380);
  }

  function updateHudForTime(t) {
    const pct = Math.max(0, Math.min(100, (t / FILM_DURATION) * 100));
    flightFill.style.height = pct + '%';
    actTime.textContent = formatFilmTime(t, false) + ' / 01:00';

    let label = 'SCENE I // THE SEA OF CLOUDS';
    if (t >= 51.5) label = 'SCENE IV // SKYWARD ROAR OVER THE HEAVENS';
    else if (t >= 42.0) label = 'SCENE III → IV // ASCENT TO THE SUMMIT';
    else if (t >= 29.0) label = 'SCENE III // ORBITING THE SACRED KARST SUMMIT';
    else if (t >= 18.0) label = 'SCENE II // WATERFALLS & CLIFF PAGODAS';
    else if (t >= 9.0) label = 'SCENE I → II // ABOVE THE RIDGE';

    if (label !== lastActKey) {
      if (lastActKey && state === 'portfolio') {
        flashMist();
        audio.playTransitionChime();
      }
      lastActKey = label;
      actLabel.textContent = label;
    }

    if (state === 'portfolio' && t >= 49.0 && !roarFired) {
      roarFired = true;
      audio.playRoar();
    } else if (t < 46.0) {
      roarFired = false;
    }
  }

  function computeScrollTargetTime() {
    const doc = document.documentElement;
    const maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight);
    const frac = Math.max(0, Math.min(1, window.scrollY / maxScroll));
    // Seamless forward handoff from opening loader flight (INTRO_END -> 60s)
    return INTRO_END + frac * (FILM_DURATION - INTRO_END);
  }

  function setActiveNav(id) {
    navLinks.forEach((a) => {
      a.classList.toggle('is-active', a.getAttribute('data-jump') === id);
    });
    railDots.forEach((d) => {
      d.classList.toggle('is-active', d.getAttribute('data-jump') === id);
    });
  }

  function enterPortfolio() {
    if (state === 'portfolio') return;
    clearTimeout(autoDismissTimer);
    state = 'portfolio';
    loader.classList.add('is-done');
    document.body.classList.remove('is-loading');
    targetTime = computeScrollTargetTime();
    updateHudForTime(displayTime);
  }

  function replayIntro() {
    clearTimeout(autoDismissTimer);
    autoDismissTimer = null;
    window.scrollTo({ top: 0, behavior: 'auto' });
    state = 'loading';
    introElapsed = 0;
    lastFrameNow = null;
    introProgress = 0;
    displayTime = 0;
    scrollVel = 0;
    loaderBar.style.width = '0%';
    loaderPct.textContent = '0%';
    loaderStatus.textContent = 'Replaying Scene I cloud-sea emergence…';
    loaderTime.textContent = 'INTRO 00:00.0 / ' + formatFilmTime(INTRO_END, true);
    loaderEnter.classList.remove('is-ready');
    loader.classList.remove('is-done');
    document.body.classList.add('is-loading');
  }

  function initThreeFilm() {
    try {
      film = window.createDragonFilm(bgCanvas, {
        width: window.innerWidth,
        height: window.innerHeight,
        maxPixelRatio: Math.min(window.devicePixelRatio || 1, 1.5),
        dragonOverlayCanvas: dragonCanvas,
        onFrame(t, ds) {
          if (state === 'portfolio') updateHudForTime(t);
          if (ds && ds.headScreen) lastDragonScreen = ds.headScreen;
          if (ds && ds.chestScreen) lastChestScreen = ds.chestScreen;
        }
      });
      window.__portfolioFilm = film;
      window.addEventListener('resize', () => {
        if (film) film.resize(window.innerWidth, window.innerHeight);
      });
    } catch (err) {
      loaderStatus.textContent = 'WebGL unavailable — displaying portfolio in static mode.';
      loaderBar.style.width = '100%';
      loaderPct.textContent = '100%';
      loaderEnter.classList.add('is-ready');
      console.error('Dragon film init failed:', err);
    }
  }

  // Fixed Z-depth stage centers with STRICT non-overlapping halfSpan (0.095 < 0.20/2 = 0.100):
  // mathematically guarantees ONLY ONE section is ever visible at a time (ZERO overlap!).
  const SECTION_STOPS = [
    { id: 'hero', center: 0.00, halfSpan: 0.095 },
    { id: 'about', center: 0.20, halfSpan: 0.095 },
    { id: 'skills', center: 0.40, halfSpan: 0.095 },
    { id: 'projects', center: 0.60, halfSpan: 0.095 },
    { id: 'experience', center: 0.80, halfSpan: 0.095 },
    { id: 'contact', center: 1.00, halfSpan: 0.095 }
  ];
  const SECTION_BY_ID = {};
  SECTION_STOPS.forEach((st) => {
    st.el = document.getElementById(st.id);
    SECTION_BY_ID[st.id] = st;
  });

  function scrollFracForSection(id) {
    const st = SECTION_BY_ID[id];
    return st ? st.center : 0;
  }

  function updatePinnedSections(filmTime) {
    // Derive section progress directly from the spring-smoothed 3D film time so cards & dragon move in perfect unison!
    const frac = Math.max(0, Math.min(1, (filmTime - INTRO_END) / Math.max(0.01, FILM_DURATION - INTRO_END)));
    let bestId = 'hero';
    let bestDist = Infinity;

    SECTION_STOPS.forEach((st) => {
      if (!st.el) return;
      // Signed distance: negative = ahead (deep inside screen), 0 = crisp center, positive = past camera!
      const signed = (frac - st.center) / st.halfSpan;
      const absD = Math.abs(signed);
      if (absD < bestDist) {
        bestDist = absD;
        bestId = st.id;
      }

      if (prefersReducedMotion) {
        const show = absD < 0.7;
        st.el.classList.toggle('is-stage-active', show);
        st.el.style.visibility = show ? 'visible' : 'hidden';
        st.el.style.opacity = show ? '1' : '0';
        st.el.style.transform = 'none';
        st.el.style.filter = 'none';
        return;
      }

      if (absD >= 1.0) {
        st.el.classList.remove('is-stage-active');
        st.el.style.visibility = 'hidden';
        st.el.style.opacity = '0';
        return;
      }

      let secZ, secScale, secOp, secBlur;
      if (signed < 0) {
        // Calibrated for parent perspective(1400px):
        // At signed=-0.98, 1400/(1400+720) * 0.36 ≈ 0.24x clearly readable small card,
        // growing steadily to 1.00x at signed=0 (ZERO overlap with previous section!).
        const enter = smooth01(-0.98, -0.06, signed);
        const growth = Math.pow(enter, 1.45);
        secZ = -720 * (1 - growth);
        secScale = 0.36 + 0.64 * growth;
        secOp = smooth01(-0.98, -0.68, signed);
        secBlur = (1 - growth) * 3.8;
      } else {
        // Expands smoothly past the camera lens and fades cleanly to 0 before next section enters!
        const exit = smooth01(0.10, 0.98, signed);
        const surge = Math.pow(exit, 1.3);
        secZ = 480 * surge;
        secScale = 1.0 + 0.42 * surge;
        secOp = 1 - smooth01(0.28, 0.96, signed);
        secBlur = surge * 6.5;
      }

      const active = absD < 0.72 && secOp > 0.15;
      st.el.classList.toggle('is-stage-active', active);
      st.el.style.visibility = secOp > 0.015 ? 'visible' : 'hidden';
      st.el.style.opacity = secOp.toFixed(3);
      st.el.style.transform = `translate3d(0, 0, ${secZ.toFixed(1)}px) scale(${secScale.toFixed(4)})`;
      st.el.style.filter = secBlur > 0.15 ? `blur(${secBlur.toFixed(1)}px)` : 'none';
    });

    if (state === 'portfolio') {
      setActiveNav(bestId);
    }
  }

  // Smooth scroll navigation mapped directly to fixed Z-depth section stops
  document.querySelectorAll('[data-jump]').forEach((el) => {
    el.addEventListener('click', (e) => {
      const id = el.getAttribute('data-jump');
      if (!SECTION_BY_ID[id]) return;
      e.preventDefault();
      if (state === 'loading') enterPortfolio();
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const top = scrollFracForSection(id) * maxScroll;
      window.scrollTo({ top, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
      setActiveNav(id);
    });
  });

  // Mark reveal nodes immediately ready (pinned Z-depth stage drives visibility)
  reveals.forEach((el) => el.classList.add('is-visible'));

  window.addEventListener(
    'scroll',
    () => {
      if (state === 'portfolio') {
        targetTime = computeScrollTargetTime();
      }
    },
    { passive: true }
  );

  // Button controls
  loaderEnter.addEventListener('click', enterPortfolio);
  btnReplayIntro.addEventListener('click', replayIntro);
  btnAudio.addEventListener('click', () => audio.setEnabled(!audio.enabled));

  btnCopyEmail.addEventListener('click', async () => {
    const email = 'rawatajeet287@gmail.com';
    try {
      await navigator.clipboard.writeText(email);
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = email;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    copyEmailText.textContent = 'Copied! rawatajeet287@gmail.com';
    setTimeout(() => {
      copyEmailText.textContent = 'Copy Email Address';
    }, 2400);
  });

  // Hover-on-column reveal + 3D dragon proximity growth & pass-through sheen + spring tilt
  const hoverCards = Array.from(document.querySelectorAll('.glass-panel'));
  const cardSprings = new Map();
  let activeHoverCard = null;
  let maskTargetX = window.innerWidth * 0.5;
  let maskTargetY = window.innerHeight * 0.5;
  let maskX = maskTargetX;
  let maskY = maskTargetY;

  function smooth01(e0, e1, x) {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  }

  hoverCards.forEach((card) => {
    cardSprings.set(card, {
      rx: 0, ry: 0, vx: 0, vy: 0, tx: 0, ty: 0,
      z: 0, vZ: 0, tZ: 0,
      scale: 0.96, vScale: 0, tScale: 0.96,
      op: 0.84, tOp: 0.84
    });
    if (!prefersReducedMotion) {
      card.style.opacity = '0.84';
      card.style.transform = 'perspective(1400px) translate3d(0, 0, 0px) scale(0.96)';
    }
    card.addEventListener('pointerenter', () => {
      activeHoverCard = card;
      document.body.classList.add('is-hovering-card');
      const rect = card.getBoundingClientRect();
      maskTargetX = rect.left + rect.width * 0.5;
      maskTargetY = rect.top + rect.height * 0.5;
      cardSprings.get(card).tZ = 48;
    });
    card.addEventListener('pointermove', (e) => {
      const rect = card.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
      const ny = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
      maskTargetX = e.clientX;
      maskTargetY = e.clientY;
      const s = cardSprings.get(card);
      s.tx = -ny * 4.5;
      s.ty = nx * 5.2;
    });
    card.addEventListener('pointerleave', () => {
      const s = cardSprings.get(card);
      s.tx = 0; s.ty = 0; s.tZ = 0;
      if (activeHoverCard === card) {
        activeHoverCard = null;
        document.body.classList.remove('is-hovering-card');
      }
    });
    // Touch/keyboard accessibility: focus highlights column cleanly
    card.addEventListener('focusin', () => {
      activeHoverCard = card;
      document.body.classList.add('is-hovering-card');
      const rect = card.getBoundingClientRect();
      maskTargetX = rect.left + rect.width * 0.5;
      maskTargetY = rect.top + rect.height * 0.5;
      cardSprings.get(card).tZ = 36;
    });
    card.addEventListener('focusout', () => {
      cardSprings.get(card).tZ = 0;
      if (activeHoverCard === card) {
        activeHoverCard = null;
        document.body.classList.remove('is-hovering-card');
      }
    });
  });

  // Main animation loop: cubic-bezier slow-motion intro + damped spring physics scroll & dragon-reactive cards
  function frame(now) {
    if (lastFrameNow === null) lastFrameNow = now;
    const dt = Math.min(0.033, Math.max(0.001, (now - lastFrameNow) / 1000));
    lastFrameNow = now;

    // Smoothly track radial dragon cutout mask around hovered column
    maskX += (maskTargetX - maskX) * (1 - Math.exp(-dt * 10.0));
    maskY += (maskTargetY - maskY) * (1 - Math.exp(-dt * 10.0));
    document.documentElement.style.setProperty('--hx', maskX.toFixed(1) + 'px');
    document.documentElement.style.setProperty('--hy', maskY.toFixed(1) + 'px');

    // Dragon-reactive info boxes: start SMALL (0.78x), GROW BIGGER (up to 1.05x) as dragon moves towards them,
    // and ripple with an energy sheen as the dragon passes RIGHT THROUGH them on the topmost layer!
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const dhx = lastDragonScreen.x * vw;
    const dhy = lastDragonScreen.y * vh;
    const dcx = lastChestScreen.x * vw;
    const dcy = lastChestScreen.y * vh;

    cardSprings.forEach((s, card) => {
      const parentSec = card.closest('.story-section');
      if (!parentSec || !parentSec.classList.contains('is-stage-active')) {
        if (!prefersReducedMotion) {
          s.tScale = 0.96;
          s.tOp = 0.84;
          s.scale = 0.96;
          s.op = 0.84;
          s.z = 0;
          s.tZ = 0;
          card.style.opacity = '0.84';
          card.style.transform = 'perspective(1400px) translate3d(0, 0, 0px) scale(0.96)';
        }
        return;
      }
      const rect = card.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const isHovered = activeHoverCard === card;

      // Closest 2D distance from dragon head OR chest to the card center
      const dHead = lastDragonScreen.visible ? Math.hypot(dhx - cx, dhy - cy) : 9999;
      const dChest = lastChestScreen.visible ? Math.hypot(dcx - cx, dcy - cy) : 9999;
      const minDist = Math.min(dHead, dChest);
      const useHead = dHead <= dChest;
      const hitX = useHead ? dhx : dcx;
      const hitY = useHead ? dhy : dcy;

      // Proximity ramps 0 (far) -> 1 (dragon directly approaching / slicing through box!)
      const farPx = Math.max(vw, vh) * 0.62;
      const nearPx = Math.max(rect.width, rect.height) * 0.30;
      const dragonProx = 1.0 - smooth01(nearPx, farPx, minDist);

      const insideCard =
        (lastDragonScreen.visible && dhx >= rect.left - 45 && dhx <= rect.right + 45 && dhy >= rect.top - 45 && dhy <= rect.bottom + 45) ||
        (lastChestScreen.visible && dcx >= rect.left - 45 && dcx <= rect.right + 45 && dcy >= rect.top - 45 && dcy <= rect.bottom + 45);

      // Update local sheen position right where the dragon slices through the glass box!
      const localX = ((hitX - rect.left) / Math.max(1, rect.width)) * 100;
      const localY = ((hitY - rect.top) / Math.max(1, rect.height)) * 100;
      card.style.setProperty('--dx', localX.toFixed(1) + '%');
      card.style.setProperty('--dy', localY.toFixed(1) + '%');
      card.style.setProperty('--pass-op', insideCard ? '1' : (dragonProx * 0.45).toFixed(2));
      card.classList.toggle('is-dragon-near', dragonProx > 0.42 && !insideCard);
      card.classList.toggle('is-dragon-passing', insideCard);

      if (prefersReducedMotion) {
        card.style.opacity = isHovered ? '1' : '0.92';
        card.style.transform = 'none';
        return;
      }

      if (isHovered) {
        s.tScale = 1.03;
        s.tZ = 36;
        s.tOp = 1.0;
      } else {
        // Keep individual cards crisp so the section's big 0.16x -> 1.00x Z-depth zoom reads unmistakably!
        s.tScale = 0.94 + dragonProx * 0.07 + (insideCard ? 0.03 : 0.0);
        s.tZ = -24 + dragonProx * 24 + (insideCard ? 20 : 0);
        s.tOp = 0.66 + dragonProx * 0.26 + (insideCard ? 0.08 : 0.0);
      }

      // Second-order damped springs for weighty Z-depth surge & organic scale bloom
      s.vScale += ((s.tScale - s.scale) * 68 - s.vScale * 11.5) * dt;
      s.scale += s.vScale * dt;
      s.vZ += ((s.tZ - s.z) * 62 - s.vZ * 11.2) * dt;
      s.z += s.vZ * dt;
      s.op += (s.tOp - s.op) * (1 - Math.exp(-dt * 5.6));

      s.vx += ((s.tx - s.rx) * 140 - s.vx * 16) * dt;
      s.vy += ((s.ty - s.ry) * 140 - s.vy * 16) * dt;
      s.rx += s.vx * dt;
      s.ry += s.vy * dt;

      card.style.opacity = s.op.toFixed(3);
      card.style.filter = 'none';
      card.style.transform = `perspective(1400px) translate3d(0, 0, ${s.z.toFixed(1)}px) scale(${s.scale.toFixed(4)}) rotateX(${s.rx.toFixed(2)}deg) rotateY(${s.ry.toFixed(2)}deg)`;
    });

    if (state === 'loading') {
      const introDuration = prefersReducedMotion ? 1.0 : INTRO_REAL_SECONDS;
      introElapsed = Math.min(introDuration, introElapsed + dt);
      introProgress = Math.min(1, introElapsed / introDuration);
      // True slow-in, slow-out cubic-bezier(0.65, 0, 0.35, 1) inertia curve
      const eased = cubicBezier(0.65, 0.0, 0.35, 1.0, introProgress);

      // Update loading screen progress & labels synchronized with live opening flight
      const pct = Math.round(eased * 100);
      loaderBar.style.width = pct + '%';
      loaderPct.textContent = pct + '%';
      if (pct < 34) loaderStatus.textContent = 'Compiling Sculta-Pipe 3D meshes & shaders…';
      else if (pct < 72) loaderStatus.textContent = 'Baking PBR environment & cloud sea…';
      else if (pct < 98) loaderStatus.textContent = 'Gliding slowly through the cloud rift…';
      else loaderStatus.textContent = 'Ready — entering Ajeet Rawat’s portfolio';

      displayTime = eased * INTRO_END;
      loaderTime.textContent = 'INTRO ' + formatFilmTime(displayTime, true) + ' / ' + formatFilmTime(INTRO_END, true);

      if (film && Math.abs(displayTime - lastRenderedTime) > 0.002) {
        film.updateFrame(displayTime);
        lastRenderedTime = displayTime;
      }

      if (introProgress >= 1) {
        loaderEnter.classList.add('is-ready');
        if (!autoDismissTimer) {
          autoDismissTimer = setTimeout(enterPortfolio, 2000);
        }
      }
    } else {
      // Second-order damped spring physics (F = -k*dx - c*v; a = F/m) with velocity drag cap
      targetTime = computeScrollTargetTime();
      if (prefersReducedMotion) {
        displayTime = targetTime;
        scrollVel = 0;
      } else {
        const disp = displayTime - targetTime;
        const force = -SCROLL_SPRING.stiffness * disp - SCROLL_SPRING.damping * scrollVel;
        const accel = force / SCROLL_SPRING.mass;
        scrollVel += accel * dt;
        // Soft velocity ceiling so fast scroll jumps stay silky & weighty
        scrollVel = Math.max(-SCROLL_SPRING.maxVel, Math.min(SCROLL_SPRING.maxVel, scrollVel));
        displayTime += scrollVel * dt;
        if (Math.abs(targetTime - displayTime) < 0.005 && Math.abs(scrollVel) < 0.01) {
          displayTime = targetTime;
          scrollVel = 0;
        }
      }
      if (film && Math.abs(displayTime - lastRenderedTime) > 0.002) {
        film.updateFrame(displayTime);
        lastRenderedTime = displayTime;
      }
      updatePinnedSections(displayTime);
    }
    requestAnimationFrame(frame);
  }

  // Boot sequence: mount 3D engine after first paint so loader frame appears instantly
  setActiveNav('hero');
  updatePinnedSections(INTRO_END);
  requestAnimationFrame(() => {
    initThreeFilm();
    lastFrameNow = null;
    requestAnimationFrame(frame);
  });

  // Expose tiny debug handle for deterministic verification
  window.__portfolioApp = {
    getState: () => ({ state, displayTime, targetTime, introProgress }),
    enterPortfolio,
    replayIntro,
    debugUpdateSections: (t) => updatePinnedSections(t),
    snapToFrac: (frac) => {
      const f = Math.max(0, Math.min(1, frac));
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      window.scrollTo({ top: f * max, behavior: 'auto' });
      targetTime = INTRO_END + f * (FILM_DURATION - INTRO_END);
      displayTime = targetTime;
      scrollVel = 0;
      if (film) { film.updateFrame(displayTime); lastRenderedTime = displayTime; }
      updatePinnedSections(displayTime);
    }
  };

  // Portfolio mode slider: Particle (Main) <-> 3D Portfolio
  document.querySelectorAll('.portfolio-switch').forEach((sw) => {
    sw.querySelectorAll('a[data-target-mode]').forEach((link) => {
      link.addEventListener('click', (event) => {
        const targetMode = link.getAttribute('data-target-mode');
        const currentMode = sw.getAttribute('data-mode');
        if (targetMode === currentMode) {
          event.preventDefault();
          return;
        }
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
          return;
        }
        event.preventDefault();
        sw.setAttribute('data-mode', targetMode);
        sw.querySelectorAll('.portfolio-switch__opt').forEach((opt) => {
          opt.classList.toggle('is-active', opt === link);
        });
        document.body.classList.add('is-switching-portfolio');
        const href = link.getAttribute('href');
        setTimeout(() => {
          window.location.href = href;
        }, 260);
      });
    });
  });

  // Mobile 3-line burger menu toggle for #hud-nav
  const hudNav = document.getElementById('hud-nav');
  const hudBurger = document.getElementById('btn-nav-burger');
  const hudLinks = document.getElementById('hud-nav-links');
  function setHudMenuOpen(open) {
    if (!hudNav || !hudBurger) return;
    hudNav.classList.toggle('is-menu-open', open);
    hudBurger.setAttribute('aria-expanded', String(open));
  }
  hudBurger?.addEventListener('click', (e) => {
    e.stopPropagation();
    setHudMenuOpen(!hudNav.classList.contains('is-menu-open'));
  });
  hudLinks?.querySelectorAll('a').forEach((a) => {
    a.addEventListener('click', () => setHudMenuOpen(false));
  });
  document.addEventListener('click', (e) => {
    if (hudNav?.classList.contains('is-menu-open') && !hudNav.contains(e.target)) {
      setHudMenuOpen(false);
    }
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') setHudMenuOpen(false);
  });
  window.addEventListener('resize', () => {
    if (window.innerWidth > 960) setHudMenuOpen(false);
  }, { passive: true });
})();
