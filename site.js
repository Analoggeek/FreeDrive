/* FreeDrive marketing site — dependency-free interactions.
 *
 * Everything degrades: no IntersectionObserver → content is shown immediately,
 * no pointer (touch) or reduced-motion → 3D tilt and parallax stay off, and the
 * CSS alone still produces a complete page.
 */
'use strict';

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
const motionOn = () => !reduceMotion.matches;

/* ------------------------------------------------------------- marquee dup */
/* the strip is written once in the HTML; duplicating it here gives the CSS
   animation a seamless -50% loop without doubling the markup by hand. */
for (const track of document.querySelectorAll('.marquee-track[data-dup]')) {
  for (const el of Array.from(track.children)) {
    const clone = el.cloneNode(true);
    clone.setAttribute('aria-hidden', 'true');
    track.appendChild(clone);
  }
}

/* ------------------------------------------------------------------- nav */
const nav = document.getElementById('nav');
const progress = document.getElementById('progress-bar');

const onScroll = () => {
  const y = window.scrollY;
  nav.classList.toggle('scrolled', y > 12);
  if (progress) {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    progress.style.width = `${max > 0 ? Math.min(100, (y / max) * 100) : 0}%`;
  }
};
onScroll();
window.addEventListener('scroll', onScroll, { passive: true });
window.addEventListener('resize', onScroll, { passive: true });

/* ---------------------------------------------------------------- drawer */
const burger = document.getElementById('burger');
const drawer = document.getElementById('drawer');

function setDrawer(open) {
  if (!burger || !drawer) return;
  burger.setAttribute('aria-expanded', String(open));
  burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  drawer.hidden = !open;
  document.body.style.overflow = open ? 'hidden' : '';
}

burger?.addEventListener('click', () => setDrawer(burger.getAttribute('aria-expanded') !== 'true'));
drawer?.addEventListener('click', (event) => {
  if (event.target.closest('a')) setDrawer(false);
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') setDrawer(false);
});
window.addEventListener('resize', () => {
  if (window.innerWidth > 900) setDrawer(false);
});

/* ----------------------------------------------------------- scroll reveal */
const revealables = document.querySelectorAll('.reveal');
if ('IntersectionObserver' in window && motionOn()) {
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('in');
        io.unobserve(entry.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
  );
  revealables.forEach((el) => io.observe(el));
} else {
  revealables.forEach((el) => el.classList.add('in'));
}

/* ---------------------------------------------------------------- counters */
const counters = document.querySelectorAll('[data-count]');
const runCounter = (el) => {
  const target = Number(el.dataset.count) || 0;
  if (!motionOn() || target === 0) {
    el.textContent = String(target);
    return;
  }
  const start = performance.now();
  const duration = 1000;
  const tick = (now) => {
    const p = Math.min(1, (now - start) / duration);
    el.textContent = String(Math.round(target * (1 - (1 - p) ** 3)));
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};
if ('IntersectionObserver' in window) {
  const co = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      runCounter(entry.target);
      co.unobserve(entry.target);
    }
  }, { threshold: 0.4 });
  counters.forEach((el) => co.observe(el));
} else {
  counters.forEach(runCounter);
}

/* ------------------------------------------------------- hero orbit field (3D)
 *
 * A tiny perspective renderer on a 2D canvas: three rings of nodes on different planes, projected
 * with a real camera (yaw/pitch/depth), depth-sorted and drawn with additive glow. No WebGL, no
 * libraries, ~40 nodes — it stays smooth on integrated graphics and works offline.
 *
 * Motion rules: pointer steers the camera, scroll pushes the camera in, a single static frame is drawn
 * when the user asks for reduced motion, and the loop stops when the hero is off-screen or the tab is
 * hidden, so it never burns battery in the background.
 */
(() => {
  const canvas = document.getElementById('hero-field');
  if (!canvas) return;
  let ctx = null;
  try {
    ctx = canvas.getContext('2d', { alpha: true });
  } catch {
    ctx = null; // environments without canvas (jsdom): the CSS hero is already complete
  }
  if (!ctx || typeof ctx.createRadialGradient !== 'function') return;

  const rings = [
    { radius: 1.00, tilt: -0.32, roll: 0.18, count: 13, speed: 0.28, hue: 0 },
    { radius: 1.52, tilt: 0.42, roll: -0.22, count: 17, speed: -0.19, hue: 1 },
    { radius: 2.08, tilt: -0.12, roll: 0.34, count: 21, speed: 0.13, hue: 2 },
  ];
  const palette = ['rgba(124, 108, 255, ', 'rgba(56, 189, 248, ', 'rgba(167, 139, 250, '];

  /* One soft glow per palette colour, rendered once. Creating a radial gradient for every node on
     every frame is the usual reason these fields stutter on integrated GPUs. */
  const glowSprites = palette.map((color) => {
    const sprite = document.createElement('canvas');
    sprite.width = 96;
    sprite.height = 96;
    const g = sprite.getContext('2d');
    if (!g || typeof g.createRadialGradient !== 'function') return sprite;
    const grad = g.createRadialGradient(48, 48, 0, 48, 48, 48);
    grad.addColorStop(0, `${color}0.95)`);
    grad.addColorStop(0.28, `${color}0.35)`);
    grad.addColorStop(1, `${color}0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 96, 96);
    return sprite;
  });
  const spriteReady = glowSprites.every((sprite) => sprite.width > 1);
  const nodes = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.count; i += 1) {
      nodes.push({
        ring,
        angle: (i / ring.count) * Math.PI * 2,
        jitter: 0.86 + Math.random() * 0.28,
        size: 0.9 + Math.random() * 1.5,
        drift: 0.6 + Math.random() * 0.8,
      });
    }
  }
  const dust = Array.from({ length: 46 }, () => ({
    x: Math.random() * 2 - 1,
    y: Math.random() * 2 - 1,
    z: Math.random() * 2 - 1,
    s: 0.4 + Math.random() * 0.9,
  }));

  let width = 0;
  let height = 0;
  let dpr = 1;
  let time = 0;
  let last = 0;
  let visible = true;
  let pointerX = 0;
  let pointerY = 0;
  let goalX = 0;
  let goalY = 0;
  let scrollPush = 0;
  let raf = 0;

  let topOffset = 0;
  const measure = () => {
    // one layout read per resize/scroll, never per frame
    const rect = canvas.getBoundingClientRect();
    topOffset = rect.top + (window.scrollY || 0);
    dpr = Math.min(2, window.devicePixelRatio || 1);
    width = Math.max(1, Math.round(rect.width));
    height = Math.max(1, Math.round(rect.height));
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  const resize = () => {
    measure();
  };

  /* Camera: rotate a world point, then project it. Returns screen x/y, depth and scale. */
  const project = (x, y, z, yaw, pitch, focal, cx, cy) => {
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const xr = x * cosY - z * sinY;
    const zr = x * sinY + z * cosY;
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);
    const yr = y * cosP - zr * sinP;
    const zd = y * sinP + zr * cosP;
    const depth = 6.2 - zd - scrollPush;
    if (depth < 0.35) return null;
    const scale = focal / depth;
    return { x: cx + xr * scale, y: cy + yr * scale, depth: zd, scale };
  };

  const ringPoint = (ring, angle) => {
    const x = Math.cos(angle) * ring.radius;
    const z = Math.sin(angle) * ring.radius;
    // tilt around X, then roll around Y: each ring sits on its own plane
    const yt = -z * Math.sin(ring.tilt);
    const zt = z * Math.cos(ring.tilt);
    return {
      x: x * Math.cos(ring.roll) + zt * Math.sin(ring.roll),
      y: yt,
      z: -x * Math.sin(ring.roll) + zt * Math.cos(ring.roll),
    };
  };

  const draw = () => {
    const accent = getComputedStyle(document.documentElement);
    const focal = Math.min(width, height) * (0.82 + scrollPush * 0.05);
    // centred on the app window (62%), matching the CSS mask, so the field reads as depth behind
    // the product shot instead of drifting under the headline
    const cx = width * 0.62;
    const cy = height * 0.5;
    const yaw = time * 0.16 + pointerX * 0.45;
    const pitch = -0.22 + pointerY * 0.3;

    ctx.clearRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'lighter';

    // dust: slow drifting points, drawn first (farthest layer)
    for (const p of dust) {
      const drift = time * 0.05 * p.s;
      const x = p.x + Math.sin(drift + p.z * 3) * 0.18;
      const y = p.y + Math.cos(drift * 0.8 + p.x * 3) * 0.14;
      const proj = project(x, y, p.z, yaw, pitch, focal, cx, cy);
      if (!proj) continue;
      const alpha = Math.max(0, Math.min(0.5, (proj.scale - 0.5) * 0.22));
      ctx.fillStyle = `rgba(180, 200, 255, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      // 0.012 keeps a dust mote around a pixel; the old 0.7 factor made 45 px white blobs
      ctx.arc(proj.x, proj.y, Math.min(2, Math.max(0.3, p.s * proj.scale * 0.012)), 0, Math.PI * 2);
      ctx.fill();
    }

    // ring paths + nodes
    rings.forEach((ring, ringIndex) => {
      const color = palette[ringIndex % palette.length];
      const segments = [];
      const step = Math.PI / 40;
      let previous = null;
      for (let a = 0; a <= Math.PI * 2 + step; a += step) {
        const angle = a + time * ring.speed;
        const point = ringPoint(ring, angle);
        const proj = project(point.x, point.y, point.z, yaw, pitch, focal, cx, cy);
        if (previous && proj) {
          const depth = (proj.depth + previous.depth) / 2;
          segments.push({
            x1: previous.x,
            y1: previous.y,
            x2: proj.x,
            y2: proj.y,
            depth,
          });
        }
        previous = proj;
      }
      segments.sort((a, b) => a.depth - b.depth);
      for (const seg of segments) {
        const alpha = Math.max(0.02, Math.min(0.26, 0.1 + seg.depth * 0.08));
        ctx.strokeStyle = `${color}${alpha.toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(seg.x1, seg.y1);
        ctx.lineTo(seg.x2, seg.y2);
        ctx.stroke();
      }
    });

    const projected = nodes
      .map((node) => {
        const angle = node.angle + time * node.ring.speed;
        const point = ringPoint(node.ring, angle);
        const proj = project(point.x, point.y, point.z, yaw, pitch, focal, cx, cy);
        return proj ? { proj, node } : null;
      })
      .filter(Boolean)
      .sort((a, b) => a.proj.depth - b.proj.depth);

    for (const { proj, node } of projected) {
      const hue = palette[rings.indexOf(node.ring) % palette.length];
      const depthAlpha = Math.max(0.12, Math.min(0.95, 0.42 + proj.depth * 0.2));
      // `node.size` is a world-space size: multiply by the projection, then scale into pixels and cap
      // it. Without the 0.03 factor the glow box reached ~1500 px per node and the additive pass
      // turned the whole hero white.
      const radius = Math.min(7, Math.max(0.8, node.size * proj.scale * 0.03));
      const sprite = glowSprites[rings.indexOf(node.ring) % glowSprites.length];
      if (spriteReady) {
        const size = radius * 7;
        ctx.globalAlpha = Math.min(0.7, depthAlpha * 0.55);
        ctx.drawImage(sprite, proj.x - size / 2, proj.y - size / 2, size, size);
        ctx.globalAlpha = 1;
      } else {
        const glow = ctx.createRadialGradient(proj.x, proj.y, 0, proj.x, proj.y, radius * 4.5);
        glow.addColorStop(0, `${hue}${(depthAlpha * 0.85).toFixed(3)})`);
        glow.addColorStop(1, `${hue}0)`);
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(proj.x, proj.y, radius * 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = `${hue}${Math.min(0.95, depthAlpha).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(proj.x, proj.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // a few cross-links between the two inner rings: "the drives talk to each other"
    ctx.lineWidth = 0.8;
    for (let i = 0; i < projected.length; i += 1) {
      for (let j = i + 1; j < projected.length; j += 1) {
        if (j > i + 26) break; // only compare spatial neighbours, not every pair
        const a = projected[i];
        const b = projected[j];
        if (a.node.ring === b.node.ring) continue;
        const dx = a.proj.x - b.proj.x;
        const dy = a.proj.y - b.proj.y;
        const dist = Math.hypot(dx, dy);
        const limit = Math.min(width, height) * 0.16;
        if (dist > limit) continue;
        const alpha = (1 - dist / limit) * 0.12;
        ctx.strokeStyle = `rgba(150, 190, 255, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(a.proj.x, a.proj.y);
        ctx.lineTo(b.proj.x, b.proj.y);
        ctx.stroke();
      }
    }

    ctx.globalCompositeOperation = 'source-over';
    void accent; // palette is fixed to the site accent, kept for future theming
  };

  const tick = (now) => {
    raf = 0;
    const dt = Math.min(64, now - (last || now));
    last = now;
    // ease the pointer and scroll values so nothing snaps
    pointerX += (goalX - pointerX) * 0.06;
    pointerY += (goalY - pointerY) * 0.06;
    const scrolled = (window.scrollY || 0) - topOffset;
    const progress = Math.min(1, Math.max(0, scrolled / Math.max(1, height)));
    scrollPush = progress * 1.35;
    if (motionOn()) time += dt * 0.001;
    draw();
    if (motionOn() && visible && !document.hidden) raf = requestAnimationFrame(tick);
  };

  const start = () => {
    if (!raf && motionOn() && visible && !document.hidden) raf = requestAnimationFrame(tick);
  };

  resize();
  if (motionOn()) {
    // render a couple of frames so the field is never blank when the hero enters the viewport
    time = 0.6;
    draw();
  } else {
    draw();
  }

  window.addEventListener('resize', () => {
    resize();
    if (!raf) draw();
  }, { passive: true });
  window.addEventListener('scroll', () => {
    if (!raf) measure();
  }, { passive: true, capture: true });

  window.addEventListener('pointermove', (event) => {
    goalX = (event.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    goalY = (event.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
  }, { passive: true });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) start();
  });

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
      visible = entries.some((entry) => entry.isIntersecting);
      if (visible) start();
    }, { rootMargin: '120px' });
    observer.observe(canvas);
  }
  reduceMotion.addEventListener?.('change', start);
  start();
})();

/* ------------------------------------------------------- scroll-driven depth
 *
 * Publishes one value per frame (`--sp`, 0→1 across the first screen) and lets CSS do the 3D work:
 * the hero window tips away from the camera while the copy drifts up slower. Also gives sections a
 * depth-aware reveal so the page reads as one continuous space instead of stacked blocks.
 */
(() => {
  const root = document.documentElement;
  let raf = 0;

  const apply = () => {
    raf = 0;
    const y = window.scrollY || 0;
    const vh = window.innerHeight || 1;
    const progress = Math.min(1, y / vh);
    root.style.setProperty('--sp', progress.toFixed(4));
    root.style.setProperty('--sp-y', `${(progress * -46).toFixed(2)}px`);
    root.style.setProperty('--sp-rx', `${(progress * 7).toFixed(2)}deg`);
    root.style.setProperty('--sp-scale', (1 - progress * 0.04).toFixed(4));
    const layers = document.querySelectorAll('[data-depth]');
    // read all geometry first, then write all styles: mixing the two forces a layout per element
    const measurements = [];
    for (const el of layers) {
      const rect = el.getBoundingClientRect();
      const center = rect.top + rect.height / 2 - vh / 2;
      measurements.push([el, Math.max(-1, Math.min(1, center / vh)), Number(el.dataset.depth) || 1]);
    }
    for (const [el, shift, depth] of measurements) {
      el.style.setProperty('--depth-shift', `${(shift * depth * -26).toFixed(2)}px`);
      el.style.setProperty('--depth-rot', `${(shift * depth * 1.6).toFixed(2)}deg`);
    }
  };

  window.addEventListener('scroll', () => {
    if (!raf) raf = requestAnimationFrame(apply);
  }, { passive: true });
  window.addEventListener('resize', () => {
    if (!raf) raf = requestAnimationFrame(apply);
  }, { passive: true });
  apply();
})();

/* ---------------------------------------------------------------- cursor aura
 *
 * A soft light that trails the pointer across the whole page. Ignored for touch and reduced motion.
 */
if (finePointer.matches && motionOn()) {
  const aura = document.getElementById('cursor-aura');
  if (aura) {
    let targetX = window.innerWidth / 2;
    let targetY = window.innerHeight / 3;
    let x = targetX;
    let y = targetY;
    let raf = 0;
    const step = () => {
      x += (targetX - x) * 0.14;
      y += (targetY - y) * 0.14;
      aura.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
      if (Math.abs(targetX - x) > 0.4 || Math.abs(targetY - y) > 0.4) {
        raf = requestAnimationFrame(step);
      } else {
        raf = 0;
      }
    };
    window.addEventListener('pointermove', (event) => {
      targetX = event.clientX;
      targetY = event.clientY;
      if (!raf) raf = requestAnimationFrame(step);
    }, { passive: true });
    document.addEventListener('pointerdown', () => aura.classList.add('lit'));
    document.addEventListener('pointerup', () => aura.classList.remove('lit'));
  }
}

/* ------------------------------------------------------------- hero 3D tilt */
const scene = document.getElementById('scene');
const sceneInner = document.getElementById('scene-inner');

if (scene && sceneInner && finePointer.matches && motionOn()) {
  let raf = 0;
  let tx = 0;
  let ty = 0;

  const apply = () => {
    raf = 0;
    sceneInner.style.setProperty('--ry', `${(-16 + tx * 14).toFixed(2)}deg`);
    sceneInner.style.setProperty('--rx', `${(8 - ty * 9).toFixed(2)}deg`);
  };

  scene.addEventListener('pointermove', (event) => {
    const rect = scene.getBoundingClientRect();
    tx = (event.clientX - rect.left) / rect.width - 0.5;
    ty = (event.clientY - rect.top) / rect.height - 0.5;
    if (!raf) raf = requestAnimationFrame(apply);
  });
  scene.addEventListener('pointerleave', () => {
    tx = 0;
    ty = 0;
    if (!raf) raf = requestAnimationFrame(apply);
  });
}

/* ------------------------------------------------------ card tilt + spotlight */
if (finePointer.matches && motionOn()) {
  const MAX = 6.5;
  document.querySelectorAll('[data-tilt]').forEach((card) => {
    let raf = 0;
    card.addEventListener('pointermove', (event) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const rect = card.getBoundingClientRect();
        const px = (event.clientX - rect.left) / rect.width;
        const py = (event.clientY - rect.top) / rect.height;
        card.style.setProperty('--ty', `${((px - 0.5) * MAX * 2).toFixed(2)}deg`);
        card.style.setProperty('--tx', `${((0.5 - py) * MAX * 2).toFixed(2)}deg`);
        card.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
        card.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
      });
    });
    card.addEventListener('pointerleave', () => {
      card.style.setProperty('--ty', '0deg');
      card.style.setProperty('--tx', '0deg');
    });
  });
}

/* --------------------------------------------------------- active nav link */
const sections = Array.from(document.querySelectorAll('main section[id]'));
const navLinks = Array.from(document.querySelectorAll('.nav-links a'));
if ('IntersectionObserver' in window && sections.length && navLinks.length) {
  const spy = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const id = entry.target.id;
        navLinks.forEach((link) => link.classList.toggle('active', link.getAttribute('href') === `#${id}`));
      }
    },
    { rootMargin: '-45% 0px -50% 0px' },
  );
  sections.forEach((section) => spy.observe(section));
}

/* --------------------------------------------------------------- copy SHA */
const copyButton = document.getElementById('copy-sha');
if (copyButton) {
  copyButton.addEventListener('click', async () => {
    const text = copyButton.dataset.sha || '';
    const original = copyButton.innerHTML;
    try {
      await navigator.clipboard.writeText(text);
      copyButton.textContent = 'SHA-256 copied';
      setTimeout(() => {
        copyButton.innerHTML = original;
      }, 1800);
    } catch {
      window.open('https://github.com/Analoggeek/FreeDrive/releases/latest', '_blank', 'noreferrer');
    }
  });
}

/* ------------------------------------------------------ one open FAQ at a time */
const faqItems = Array.from(document.querySelectorAll('.faq details'));
faqItems.forEach((item) => {
  item.addEventListener('toggle', () => {
    if (!item.open) return;
    faqItems.forEach((other) => {
      if (other !== item) other.open = false;
    });
  });
});

/* ------------------------------------------- pause heavy motion when hidden */
document.addEventListener('visibilitychange', () => {
  document.documentElement.classList.toggle('is-hidden', document.hidden);
});
