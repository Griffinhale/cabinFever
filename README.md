# cabinfever

Paper marbling for the browser. Press and hold to drop pigment, watch it spread
until it meets its neighbours, then drag a comb through it. No dependencies, no
build step, one canvas.

![Nine pigment pools meeting along shared organic seams, with comb lanes pulled through the middle band](docs/images/grains.png)

```js
import { marble } from 'cabinfever';

const m = marble(document.querySelector('canvas'));
m.run();
```

That is the whole setup. `attachPointer(m)` wires press, drag, and keys if you
do not want to do it yourself.

## Two ways to be pigment

The interesting part of marbling is not how a drop is drawn, it is what the drop
is made of — because that is what decides what happens when you drag a comb
through it. This library ships two answers, and you can swap between them on a
live composition.

![Left: grains, granular pigment with comb lanes pulled through every pool it crosses. Right: fluid, smooth continuous pigment where the comb has dragged one colour into a directional smear](docs/images/substrates.png)

```js
import { marble, grains, fluid } from 'cabinfever';

const m = marble(canvas, { substrate: grains() });
m.setSubstrate(fluid());   // same composition, different material underneath
```

**`grains`** stores pigment as a fixed number of mass-carrying points, scattered
inside a pool the moment it settles. Conservation is structural: you can count
the grains before and after a stroke and get the same number. The comb shoulders
them aside, so lanes open where a tooth passed and ridges heap either side. Cost
scales with how much pigment is on the page, and a stroke combs every pool it
crosses.

**`fluid`** stores pigment as a continuous density carried on a velocity field.
A tooth injects velocity and semi-Lagrangian advection carries the density along
it; convergence darkens, divergence pales. It is the only one where a second
pass drags and feathers the first pass's marks rather than overwriting them.
Cost scales with canvas area, and a stroke drags one colour rather than crossing
the tray — [that constraint is real, and load-bearing](docs/prototypes.md#one-thing-that-did-not-survive-contact).

Neither is a fluid solver and neither claims to be. See
[Scope](#scope-honestly).

## Three ways in

### 1. Open the playground

No install, no build:

```bash
git clone https://github.com/Griffinhale/cabinFever
cd cabinFever
node tools/serve.mjs        # or: python3 -m http.server 8123
```

Then <http://localhost:8123/examples/playground/>. Hold to drop pigment — longer
holds mean more paint. Shift-drag combs, `S` swaps the substrate under whatever
you have already painted, `P` cycles the palette, `R` resets.

### 2. Put it in something

```bash
npm install cabinfever
```

```js
import { marble, fluid, palettes, attachPointer } from 'cabinfever';

const m = marble(canvas, {
  substrate: fluid({ viscosity: 0.9 }),
  palette: palettes[2],
  seed: 20260508,          // same seed, same gestures, same image
});
attachPointer(m);
m.run();
```

It is plain ESM with no dependencies and no build step, so a `<script type="module">`
pointing at `src/index.js` works as well as a bundler does.
[`examples/minimal/`](examples/minimal/index.html) is about a dozen lines.

For hosts that own their own event loop, `step(dt)` and `render()` are separate
and neither reads a clock:

```js
m.drop(x, y, { holdMs: 900 });
m.settle();                 // fixed timestep until static, then paint once
```

### 3. Regenerate the figures

Every image in this README is generated, not captured:

```bash
node tools/figures.mjs
npm test
```

The figure tool drives headless Firefox over WebDriver BiDi — no npm
dependencies there either. Because the engine takes an explicit timestep and
seeds every pool individually, the same script at the same seed produces the
same pixels on any machine; the test suite asserts that rather than assuming it.
[`docs/images/README.md`](docs/images/README.md) has the details.

## How it works

Pigment lives on a coarse grid — 4 to 8 CSS pixels per cell — and every cell is
empty or owned by exactly one pool. That single rule is what makes two colours
meet along one shared seam instead of overlapping into a third colour, and
everything else is built on it.

- **A press becomes a pool.** Hold duration is eased into a target area, split
  across three to nine metaball lobes that grow outward from a shared centre.
  Summing lobes inside a pool is what gives an organic silhouette; keeping each
  pool's field separate from every other pool's is what stops two colours
  merging.
- **A settled pool commits to the substrate.** While it is growing it renders
  from its metaball field, because that is what makes a drop feel like it is
  spreading. Once it stops, its area is converted into grains or density, and
  from then on there is no more pigment in it than the press paid for.
- **The comb is gesture, not physics.** [`src/model/rake.js`](src/model/rake.js)
  turns a drag into smoothed, evenly spaced tooth segments. What those segments
  *do* is entirely the substrate's business, which is why the same stroke feels
  different in each.
- **Rendering is per-pixel.** The substrate writes colour per cell; the renderer
  resolves it bilinearly, in premultiplied alpha, straight into one `ImageData`.
  No `fillRect` per cell, no visible grid, one `putImageData` per dirty region.

Four curated palettes come with it. Pigments are defined as `base`, `rim`, and
`wash` triples, because marbling reads as marbling largely because those three
move together:

![The same composition in four palettes: traditional marbling, bright playful, subdued, and monochrome ink](docs/images/palettes.png)

## Scope, honestly

- **This is a comb simulator, not a fluid solver.** `fluid` has no
  pressure-projection step, so its velocity field is not divergence-free; the
  compression term stands in for the real thing. A full solver was an explicit
  non-goal from the start.
- **There is no true displacement between pools.** New pigment cannot push its
  neighbour aside. It can take ownership of contested cells, and it can move its
  own material around inside its silhouette, and that is all.
- **It came out of a bake-off that was never formally scored.** Twelve
  prototypes were built and two became these substrates, chosen by looking
  rather than by filling in the weighted rubric that was written for the job.
  [`docs/prototypes.md`](docs/prototypes.md) says which twelve, which two, and
  why — including the four that lost narrowly.
- **Version 0.1.** The substrate interface is the part most likely to change;
  the gesture API is not.

## Documentation

- What the interaction is meant to feel like: [`docs/design-spec.md`](docs/design-spec.md)
- How twelve prototypes became two substrates: [`docs/prototypes.md`](docs/prototypes.md)
- Where the images come from, and why they reproduce: [`docs/images/README.md`](docs/images/README.md)
- The plans, review notes, and adversarial panels behind all of it: [`docs/process/README.md`](docs/process/README.md)
- A minimal embed and the full toy: [`examples/`](examples/)

## License

[MIT](LICENSE).
