# The site's 3D layer — how it works, and the rules it follows

The marketing site is a single static page (`index.html`, `styles.css`, `site.js`) with **no build step,
no framework and no external requests**. The depth comes from three pieces that each stay inside their
budget.

## 1. Hero orbit field (`canvas#hero-field`, rendered by `site.js`)

A ~50-node perspective renderer on a 2D canvas:

- **Geometry** — three rings at different radii, tilts and roll angles. Each node gets a stable angle,
  radius jitter and size, so the field is deterministic per page load but never looks gridded.
- **Camera** — yaw/pitch from time plus pointer position, perspective divide at a 6.2-unit camera
  distance. Scroll pushes the camera in (`scrollPush`), so the field grows as the page scrolls away.
- **Draw order** — dust → ring segments sorted by depth → nodes sorted by depth → cross-links between
  nearby nodes of different rings (capped at 26 neighbours, so the link pass is linear, not O(n²)).
- **Sizing** — `node.size` and the dust sizes are *world* units. They are converted to screen pixels
  (`size × projectionScale × 0.03` for nodes, `× 0.012` for dust) and hard-capped (7 px dot, 49 px glow
  box). Skipping that conversion is what made 1.7.0's hero white: a "glow box" of 1500 px per node under
  `lighter` compositing sums to pure white. `test-site` now asserts the drawn radii, so the budget cannot
  regress silently.
- **Glow** — three pre-rendered radial sprites (one per palette colour) drawn with
  `globalCompositeOperation = 'lighter'`. Building a gradient per node per frame is what makes these
  fields stutter on integrated GPUs; the sprites are built once and reused.
- **Layout** — projected around 62 % of the width, matching the CSS mask, so the field sits behind the
  product window rather than under the headline. A left-to-right scrim (`.hero::before`) keeps the copy
  readable.

### Motion rules (non-negotiable)

| Situation | Behaviour |
|---|---|
| `prefers-reduced-motion: reduce` | one static frame, no loop, no cursor aura |
| hero scrolled out of view (`IntersectionObserver`) | loop stops |
| tab hidden (`visibilitychange`) | loop stops, resumes on return |
| touch / coarse pointer | pointer steering and aura disabled; the field still turns slowly |
| no canvas (jsdom, ancient browser) | `getContext` is guarded; the CSS hero is complete on its own |
| device pixel ratio | capped at 2 |

## 2. Scroll depth (`--sp` variables)

One `requestAnimationFrame`-throttled scroll handler publishes `--sp` (0→1 across the first screen),
`--sp-y`, `--sp-rx` and `--sp-scale` on `:root`:

- `.scene` (the hero stage) translates and scales — no transition, so it tracks the scroll exactly.
- `.scene-inner` keeps the pointer tilt and its own smooth 420 ms transition; the two never compete for
  the same property.
- `.hero-copy` drifts at a third of the speed, which is what sells the parallax.

Elements marked `data-depth` (section heads, feature cards, steps) get `--depth-shift`/`--depth-rot` from
their distance to the viewport centre. They use the standalone `translate` and `rotate` properties, not
`transform`, so the entrance animation (`.reveal`) and the pointer tilt on cards keep working.

## 3. Cursor aura and micro-motion

A fixed, blurred radial gradient follows the pointer with easing (`transform: translate3d`, composited
only). Disabled for touch and reduced motion. The hero floor (`.scene-floor`) is a masked repeating grid
rotated 74° into the scene, drifting slowly, which reads as ground rather than decoration.

## Checking it

`node scripts/test-site.mjs` loads the real page in jsdom **with a recording canvas context** and asserts
the field actually draws: node arcs, ring strokes, pre-rendered glow sprites, one clear per frame, and
that only three gradients are built (sprites, not per frame). It also checks the canvas and aura elements
exist and that at least ten depth layers are marked up.

Visual tuning is the browser's job: run `node scripts/serve-site.mjs` and open
<http://localhost:8080>. If the field ever feels heavy, lower the node counts in `rings` or raise the
`IntersectionObserver` `rootMargin`.
