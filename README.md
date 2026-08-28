# cabinfever

Paper marbling for the browser. Drop pigment onto a floating film, comb it, and
get the patterns that have been on book endpapers since the seventeenth century.
No dependencies, no build step, one canvas.

![The four traditional patterns, each built from the one before it: battal, gel-git, nonpareil and feather](docs/images/sequence.png)

```js
import { marble, attachPointer } from 'cabinfever';

const m = marble(document.querySelector('canvas'));
attachPointer(m);
m.run();
```

Tap or hold to drop pigment — hold longer for more of it — and drag to comb.

## Ink displaces ink

Marbling floats pigment on a thickened size, and each colour is cut with ox
gall, a surfactant. The gall is the whole mechanism: a new drop spreads, and
because the floating film does not compress, spreading means physically shoving
every earlier colour outward. Drop into an existing drop and it does not cover
it — it squeezes it into a ring.

So every tool here is an **area-preserving map of the plane**, applied to every
boundary on the surface at once. Adding a disc of radius `r` at `C` sends each
point to `C + (P−C)·√(1 + r²/‖P−C‖²)`; in polar terms `ρ′ = √(ρ² + r²)`, so
`ρ′dρ′ = ρdρ` and area is conserved exactly rather than approximately. A comb
tooth displaces parallel to its own line by an amount depending only on
perpendicular distance, which is a shear — Jacobian 1, area conserved again.

![Battal: nothing but drops, each one compressing its predecessors into nested rings](docs/images/stone.png)

That is `battal`, the stone ground, and it is nothing but drops. The nested
rings are not drawn; they are what happens when later ink pushes earlier ink out
of the way while nothing is allowed to compress.

Two things follow that are hard to get any other way:

- **Boundaries stay exact under any amount of stretching.** A filament pulled to
  a hair is still a polygon edge, not a sampled field, so it stays a hair. This
  is why the comb patterns hold up.
- **A held press is exactly one big drop.** Radii compose in quadrature —
  injecting `r₁` then `r₂` lands every point precisely where a single injection
  of `√(r₁²+r₂²)` would — so pigment can be injected one small increment per
  frame while you hold, and the growth is an animation of the arithmetic rather
  than an approximation of it. `test/engine.test.mjs` asserts this to 1e-6.

## The patterns are the operations

Each traditional pattern is the one before it plus one pass of a tool, which is
exactly how it works in a tray:

```js
import { patterns } from 'cabinfever/patterns';

patterns.stone(m.surface, m.palette, { seed: 20260508 });  // drops
patterns.gelGit(m.surface);      // a needle down, then up, working across
patterns.nonpareil(m.surface);   // one fine comb straight across
patterns.feather(m.surface);     // and a wide comb at right angles
```

Or drive it by hand — `drop`, `comb`, `tine`, `vortex` and `stylus` are all
public, and so is the gesture layer that maps a pointer onto them.

![A tray filled by held presses and flicked taps, then a single dragged comb stroke](docs/images/gestures.png)

## Pigment, not vector art

Exact polygons rendered flat look like vector art, and marbled paper does not.
So the renderer has a second stage: a per-pixel pass over the finished fills
that puts the pigment back in — grain, a darker concentrated rim along every
boundary, and a wet rather than a cut edge.

![The same nonpareil with the texture pass off and on](docs/images/texture.png)

It is a fragment shader in all but name, run on the CPU over an `ImageData`, so
the library still needs no WebGL and still works in a headless browser. All four
knobs are live:

```js
m.setTexture({ granulation: 0.5, wash: 0.35, edge: 0.7, softness: 1.1 });
m.setTexture({ granulation: 0, wash: 0, edge: 0, softness: 0 });  // flat
```

![The same feather in four palettes](docs/images/palettes.png)

## Three ways in

### 1. Open the playground

```bash
git clone https://github.com/Griffinhale/cabinFever
cd cabinFever
node tools/serve.mjs        # or: python3 -m http.server 8123
```

Then <http://localhost:8123/examples/playground/>. Hold to drop, drag to comb,
and the toolbar runs the traditional patterns on whatever is already floating.

### 2. Put it in something

```bash
npm install cabinfever
```

Plain ESM, no dependencies, no build step, so a `<script type="module">` pointing
at `src/index.js` works as well as a bundler does.
[`examples/minimal/`](examples/minimal/index.html) is about a dozen lines.

For hosts that own their own loop, `step(dt)` and `render()` are separate and
neither reads a clock:

```js
m.pressStart(x, y);
for (let t = 0; t < 900; t += 16) m.step(16);   // a 900ms hold
m.pressEnd();
m.render();
```

### 3. Regenerate the figures

Every image above is generated, not captured:

```bash
node tools/figures.mjs
npm test
```

The figure tool drives headless Firefox over WebDriver BiDi — no npm
dependencies there either. Because the engine takes an explicit timestep and
seeds every drop, the same script at the same seed produces the same pixels
anywhere. [`docs/images/README.md`](docs/images/README.md) has the details.

## Cost

The model is cheaper than the grid it replaced. A full sheet at 1280×800 —
246 drops, then gel-git, then two comb passes — is about 410,000 boundary
vertices, built in roughly 380ms and painted in roughly 440ms. A single drop is
one pass over the vertices, so interactive dropping and combing run comfortably
inside a frame.

The only real expense is resampling: stretching lengthens edges, and they are
split so a pulled filament stays smooth. That is spent only where it shows —
edges dragged wholly off the tray are left coarse however far they travel.

## Scope, honestly

- **This is not a fluid solver, and does not want to be.** There is no velocity
  field and no timestepped physics. It is the closed-form geometry of an
  incompressible film, which is what marbling is at the timescale of pulling a
  sheet.
- **Colour does not mix.** Pigment sits in stacked layers and displaces, exactly
  as it does in a tray, so overlapping never produces a third colour. Marblers
  rely on that; if you wanted blending you would want a different model.
- **Paper is never laid down.** A real sheet is finished by laying paper on the
  surface, which lifts the pigment and, in Spanish marbling, ripples it. There is
  no lifting step here.
- **The stylus is very slightly lossy.** Every other operation is exactly
  area-preserving; a local drag is not a pure shear near its endpoints. The error
  is invisible and the tool is worth having.
- **Version 0.1, and this is the second engine.** The first modelled pigment as
  blobs on an ownership grid and could not displace at all.
  [`docs/prototypes.md`](docs/prototypes.md) is the honest account of both.

## Documentation

- Where the model comes from, and what it replaced: [`docs/prototypes.md`](docs/prototypes.md)
- What the interaction is meant to feel like: [`docs/design-spec.md`](docs/design-spec.md)
- Where the images come from, and why they reproduce: [`docs/images/README.md`](docs/images/README.md)
- The plans, review notes, and adversarial panels behind all of it: [`docs/process/README.md`](docs/process/README.md)
- A minimal embed and the full toy: [`examples/`](examples/)

## Prior art

The area-preserving formulation is from Lu, Jaffer, Jin, Gao and Mao,
[*Mathematical Marbling*](https://dl.acm.org/doi/abs/10.1109/MCG.2011.51)
(IEEE Computer Graphics and Applications, 2012), and Aubrey Jaffer's
[marbling notes and pst-marble](https://people.csail.mit.edu/jaffer/Marbling/).
Amanda Ghassaei's [Digital Marbling](https://blog.amandaghassaei.com/2022/10/25/digital-marbling/)
is a good tour of the alternative, fluid-solver approach. On the craft itself,
the Turkish Cultural Foundation's [*Ebru: The Art of Marbling*](https://turkishculturalfoundation.org/education/files/Ebru_The_Art_of_Marbling.pdf)
covers the size, the gall, and the named patterns; ebru is on
[UNESCO's intangible cultural heritage list](https://ich.unesco.org/en/decisions/9.COM/10.44).

## License

[MIT](LICENSE).
