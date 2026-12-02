/* FreeDrive marketing site — tiny, dependency-free interactions. */
'use strict';

const nav = document.getElementById('nav');
const onScroll = () => nav.classList.toggle('scrolled', window.scrollY > 12);
onScroll();
window.addEventListener('scroll', onScroll, { passive: true });

/* Reveal cards as they enter the viewport. */
const revealables = document.querySelectorAll('.reveal');
if ('IntersectionObserver' in window) {
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in');
          io.unobserve(entry.target);
        }
      }
    },
    { rootMargin: '-40px 0px -10% 0px', threshold: 0.08 },
  );
  revealables.forEach((el, index) => {
    el.style.transitionDelay = `${Math.min(index * 45, 240)}ms`;
    io.observe(el);
  });
} else {
  revealables.forEach((el) => el.classList.add('in'));
}

/* Animated numbers in the stat band. */
const counters = document.querySelectorAll('[data-count]');
if ('IntersectionObserver' in window && counters.length) {
  const countObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const el = entry.target;
      const target = Number(el.dataset.count) || 0;
      const start = performance.now();
      const duration = 900;
      const tick = (now) => {
        const progress = Math.min(1, (now - start) / duration);
        const eased = 1 - (1 - progress) ** 3;
        el.textContent = String(Math.round(target * eased));
        if (progress < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      countObserver.unobserve(el);
    }
  });
  counters.forEach((el) => countObserver.observe(el));
}

/* Copy the release checksum hint. */
const copyButton = document.getElementById('copy-sha');
if (copyButton) {
  copyButton.addEventListener('click', async () => {
    const text = copyButton.dataset.sha || '';
    try {
      await navigator.clipboard.writeText(text);
      const original = copyButton.textContent;
      copyButton.textContent = 'Copied';
      setTimeout(() => {
        copyButton.textContent = original;
      }, 1600);
    } catch {
      window.open('https://github.com/Analoggeek/FreeDrive/releases/latest', '_blank', 'noreferrer');
    }
  });
}

/* Only one FAQ item open at a time. */
document.querySelectorAll('.faq details').forEach((item) => {
  item.addEventListener('toggle', () => {
    if (!item.open) return;
    document.querySelectorAll('.faq details').forEach((other) => {
      if (other !== item) other.open = false;
    });
  });
});
