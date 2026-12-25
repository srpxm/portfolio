'use strict';

// An explicit preference takes precedence over the operating system setting.
const root = document.documentElement;
const theme = document.querySelector('#theme');
const dark = matchMedia('(prefers-color-scheme: dark)');
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
let preference = root.dataset.savedTheme;

function setTheme() {
  const choice = preference || (dark.matches ? 'dark' : 'light');
  root.dataset.theme = choice;
  theme.value = choice;
  document.querySelector('meta[name="theme-color"]').content =
    getComputedStyle(root).getPropertyValue('--paper').trim();
}

theme.addEventListener('change', () => {
  preference = theme.value;
  setTheme();
  try { localStorage.setItem('sp-theme', preference); } catch { /* Private browsing. */ }
});
dark.addEventListener('change', setTheme);
setTheme();
theme.hidden = false;

// Keep the anchor links functional without JS. Scroll tracking only changes the indicator.
const links = [...document.querySelectorAll('.memory-rail a')];
const segments = links.map(link => document.querySelector(link.hash));
const header = document.querySelector('.site-header');
let current = links[0];
let pendingFrame = false;

function trackSection() {
  pendingFrame = false;
  const top = header.getBoundingClientRect().bottom;
  const marker = top + (innerHeight - top) * 0.32;
  const atEnd = scrollY + innerHeight >= root.scrollHeight - 2;
  let visible = links[0];
  segments.forEach((section, i) => {
    if (atEnd || section.getBoundingClientRect().top <= marker) visible = links[i];
  });
  if (visible !== current) {
    current.removeAttribute('aria-current');
    visible.setAttribute('aria-current', 'location');
    current = visible;
  }
}

function scheduleTracking() {
  if (pendingFrame) return;
  pendingFrame = true;
  requestAnimationFrame(trackSection);
}

addEventListener('scroll', scheduleTracking, { passive: true });
addEventListener('resize', scheduleTracking);
addEventListener('pageshow', scheduleTracking);
document.fonts.ready.then(scheduleTracking);
trackSection();

// A hover can be denied audio before a visitor interacts. A click, tap or
// keyboard activation always retries playback directly inside the user gesture.
function enableHandwriting() {
  const nameButton = document.querySelector('#sign-name');
  const pen = document.querySelector('#pen-sound');
  pen.volume = .6;
  let hoverTimer;
  let restoreTimer;
  let attempt = 0;
  let hovering = false;

  function clearName() {
    attempt++;
    clearTimeout(hoverTimer);
    clearTimeout(restoreTimer);
    pen.pause();
    nameButton.classList.remove('writing');
    nameButton.classList.remove('needs-sound');
  }

  function sign(fromHover) {
    clearName();
    const thisAttempt = attempt;
    // Commit the resting state before replaying the same CSS animations.
    void nameButton.offsetWidth;
    nameButton.classList.add('writing');

    if (!fromHover || !reduceMotion.matches) {
      pen.currentTime = 0;
      pen.play().catch(error => {
        if (thisAttempt !== attempt) return;
        if (fromHover && error.name === 'NotAllowedError') {
          nameButton.classList.add('needs-sound');
        }
      });
    }
    if (!hovering) restoreTimer = setTimeout(clearName, 4200);
  }

  nameButton.addEventListener('pointerenter', event => {
    if (event.pointerType === 'touch') return;
    hovering = true;
    // Ignore accidental pointer crossings.
    hoverTimer = setTimeout(() => sign(true), 105);
  });
  nameButton.addEventListener('pointerleave', event => {
    if (event.pointerType === 'touch') return;
    hovering = false;
    clearName();
  });
  nameButton.addEventListener('click', () => sign(false));
  nameButton.addEventListener('blur', clearName);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearName();
  });
  nameButton.disabled = false;
}

enableHandwriting();

// A rippling field of points behind the intro. Coordinates follow the actual
// diagram and text so the wave can flow around them even when columns stack.
function drawBackground(canvas) {
  const pen = canvas.getContext('2d');
  if (!pen) return;

  const toggle = document.querySelector('#motion');
  const diagram = document.querySelector('.memory');
  const copy = document.querySelector('.intro-copy');
  const labels = [...document.querySelectorAll('.legend')];
  const smooth = x => {
    const t = Math.max(0, Math.min(1, x));
    return t * t * (3 - 2 * t);
  };
  let width, height, scale, amplitude, base, rise, step, rows;
  let waveColor, accent, protections;
  let paused = reduceMotion.matches;
  let visible = true;
  let frame = 0;
  let time = 0;
  let last = 0;

  function measure() {
    const bounds = canvas.getBoundingClientRect();
    const art = diagram.getBoundingClientRect();
    const bio = copy.getBoundingClientRect();
    const stacked = art.top >= bio.bottom;
    width = bounds.width;
    height = bounds.height;
    if (!width || !height) return;
    const ratio = Math.min(devicePixelRatio || 1, 2, Math.sqrt(3500000 / (width * height)));
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);

    scale = Math.min(1.35, Math.max(.82, width / 1440));
    amplitude = Math.min(art.height * .23, height * .16);
    base = art.bottom - bounds.top - art.height * (stacked ? .27 : .04);
    rise = art.height * (stacked ? .45 : .79);
    step = scale * 10.5;
    rows = stacked ? 17 : 25;
    const palette = getComputedStyle(root);
    waveColor = palette.getPropertyValue('--wave').trim();
    accent = palette.getPropertyValue('--accent').trim();

    // Reduce contrast near foreground text, including the diagram links.
    protections = [copy, ...labels, document.querySelector('.scroll-cue')].map(node => {
      const rect = node.getBoundingClientRect();
      return {
        x: rect.left - bounds.left + rect.width / 2,
        y: rect.top - bounds.top + rect.height / 2,
        w: rect.width / 2,
        h: rect.height / 2
      };
    });
    paint();
  }

  function paint() {
    if (!width || !height) return;
    pen.clearRect(0, 0, width, height);
    for (let row = 0; row < rows; row++) {
      const depth = row * 2 / (rows - 1) - 1;
      const phase = time * .61 + depth * 2.2;
      const strength = .48 - .32 * Math.abs(depth);
      const bright = row % 8 === 3;
      const scroll = (time * (13 + 4 * depth) + row * .55) % step;
      for (let x = scroll - step; x < width + step; x += step) {
        const u = x / width;
        const lift = smooth((u - .42) / .6);
        const ripple = Math.sin(u * 9 - phase - .85)
          + .28 * Math.cos(u * 16 - time * .42 + depth * 2.5);
        const y = base - rise * lift + amplitude * (ripple * .62 + depth * (.83 + lift * .38));
        if (y < 0 || y > height) continue;
        let opacity = strength * smooth(y / 70) * smooth((height - y) / 64);
        for (const rect of protections) {
          const gap = Math.max(Math.abs(x - rect.x) - rect.w, Math.abs(y - rect.y) - rect.h);
          opacity *= .08 + .92 * smooth((gap + 4) / 42);
        }
        if (opacity < .018) continue;
        const highlight = bright && Math.cos(u * 11 - time * .84 + row) > .78;
        const size = (highlight ? 3.35 : 1.95 + .32 * depth) * scale;
        pen.fillStyle = highlight ? accent : waveColor;
        pen.globalAlpha = opacity * (highlight ? 1.78 : 1);
        pen.fillRect(x - size / 2, y - size / 2, size, size);
      }
    }
  }

  function animate(now) {
    if (now - last >= 1000 / 30 - 1) {
      time += last ? Math.min(now - last, 75) / 1000 : 0;
      last = now;
      paint();
    }
    frame = requestAnimationFrame(animate);
  }

  function syncMotion() {
    root.dataset.motion = paused ? 'paused' : 'playing';
    toggle.setAttribute('aria-pressed', String(paused));
    toggle.title = paused ? 'Resume background animation' : 'Pause background animation';
    cancelAnimationFrame(frame);
    last = 0;
    if (!paused && visible && !document.hidden) frame = requestAnimationFrame(animate);
  }

  toggle.addEventListener('click', () => {
    paused = !paused;
    syncMotion();
  });
  reduceMotion.addEventListener('change', () => {
    paused = reduceMotion.matches;
    syncMotion();
  });
  toggle.hidden = false;
  document.addEventListener('visibilitychange', syncMotion);
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      syncMotion();
    });
    observer.observe(canvas);
  }
  if ('ResizeObserver' in window) {
    const size = new ResizeObserver(measure);
    size.observe(canvas);
    size.observe(diagram);
  } else {
    addEventListener('resize', measure);
  }
  theme.addEventListener('change', measure);
  dark.addEventListener('change', measure);
  document.fonts.ready.then(measure);
  measure();
  syncMotion();
}

drawBackground(document.querySelector('#wave'));
