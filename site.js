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
