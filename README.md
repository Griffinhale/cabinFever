# cabinfever

Paper marbling for the browser. Drop pigment onto a floating film, comb it, and
get the patterns that have been on book endpapers since the seventeenth century
— battal through nonpareil and feather, and on to şal, bouquet, bird wing,
hatip, suminagashi and the Italian hair vein. No dependencies, no build step,
one canvas.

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

A drop is not the only exact map. A line of ink poured right across the tray
cuts it in two and shoves each half away bodily — a translation of each
half-plane, Jacobian 1 on both sides — so a poured stripe leaves the pattern
either side of it undistorted where a drop would bulge it into rings. That is
`pourLine`, and it is why striped grounds comb into far cleaner chevrons than
stone ones do.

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

Or drive it by hand — `drop`, `pour`, `pourLine`, `comb`, `tine`, `arcComb`,
`wavyComb`, `vortex`, `wave` and `stylus` are all public, and so is the gesture
layer that maps a pointer onto them.

![A tray filled by held presses and flicked taps, then a single dragged comb stroke](docs/images/gestures.png)

## The rest of the canon

Twelve more, built the same way — a ground, then the passes that name it:

![Twelve traditional patterns: poured stripes, şal, old Dutch, waved nonpareil, chevron, bouquet, bird wing, hatip, suminagashi, Spanish ripple, Italian hair vein and antique spot](docs/images/techniques.png)

```js
patterns.stripes(m.surface, m.palette);   // a ground of poured lines, not drops
patterns.shal(m.surface);                 // a come-and-go, then another across it
patterns.oldDutch(m.surface);             // a wide rake down, then across
patterns.wavedNonpareil(m.surface);       // a comb rolled as it is pulled
patterns.chevron(m.surface);              // the same comb swung, not rolled
patterns.bouquet(m.surface);              // two rows of teeth, half a tooth apart
patterns.birdWing(m.surface);             // a feather whose second comb is an arc
patterns.hatip(m.surface, m.palette);     // rings, then a needle out through them
patterns.suminagashi(m.surface, m.palette);
patterns.spanish(m.surface);              // ripples across a finished sheet
patterns.italianVein(m.surface, m.palette);
patterns.antiqueSpot(m.surface, m.palette);
```

Three of them are worth saying more about, because in each case the pattern is
what the arithmetic does rather than something drawn on top of it.

**Hatip**, the drawn flower, is colours dropped one inside another — so they
compress into concentric rings — and then a needle pulled out through the rings
at even intervals and back in between them. Nothing draws a petal. The petals
are what a radial pull does to a set of nested circles, and because equal drops
compose in quadrature the rings thin out as `√k`, which is why a real rosette's
outer bands are its finest.

**Suminagashi** is the same nesting taken to two dozen rings of ink alternating
with clear, and then the float is nudged. The nudge is two opposed pairs of very
wide, very soft tines: a single push over a tray this size is nearly a uniform
translation, which slides the rosette to one edge and leaves it round, and it is
shearing rather than pushing that draws rings out into contours.

**Italian hair vein** is a last colour carrying far more gall than the rest,
which spreads until what is under it survives only as a network of fine veins.
There is no gall in the model and there needs to be none: a colour that spreads
harder is a colour dropped more often, and the veins are what is left of the
earlier sheet once it has been squeezed between them.

## The kit

A marbler's rack of combs differs in exactly three ways: how far apart the teeth
sit, how sharp each one is, and whether the tooth is a straight line, a
wandering one, or an arc. So a rake here is a plain object, and the named ones
are a catalogue.

![One striped ground, one direction, four tools: straight teeth, a rolled comb, a swung comb, and a curved rake](docs/images/rakes.png)

```js
surface.rake('nonpareil', { ux: 0, uy: 1 });  // a quarter-inch comb, pulled down
surface.rake('wide');                         // teeth an inch apart, pulled across
surface.rake('arc', { curvature: 400 });      // teeth bent round a point off the tray
m.setRake('fine');                            // and this is what a drag uses

import { rakes } from 'cabinfever';           // or read and reshape the specs
surface.rake({ ...rakes.nonpareil, spacing: 40 });
```

`needle`, `wide`, `rake`, `nonpareil`, `fine`, `wavy`, `chevron`, `arc` and
`bouquet` — a single tine through to a comb whose two rows of teeth are half a
spacing out of step and pulled opposite ways. Leave the tooth count out and the
comb is built wide enough to cross the tray, which is what a comb that spans the
tray does.

Every entry obeys the rule that is easiest to get wrong: the decay length has to
stay well under the tooth spacing. Let the two approach and neighbouring teeth
merge into one uniform translation — the surface slides sideways and the comb
leaves no lanes at all. The same bound applies to how far a wavy tooth may
wander: at an amplitude of a full spacing each tooth swings into its neighbour's
lane, the two disagree about which way that lane runs, and waves become
cross-hatch.

### A round tooth

The classic tooth is geometric in the distance from the tine, `λ^(|s|/z)`, and
it has a corner at `s = 0` — the derivative flips sign across the tooth. So
every pass leaves a crease down it, and a comb whose teeth pull against each
other leaves hard cusps where they meet: paper folded rather than marbled.

Squaring the distance, `λ^((s/z)²)`, removes the corner without moving the
tooth. Same two knobs, same displacement exactly one decay length out, smooth
across the peak instead of creased — and it is the more physical of the two,
since a real tine drags the size either side of it continuously. Both depend
only on perpendicular distance, so both are shears and both are exactly
area-preserving. The choice is about the tooth, not the physics.

The catalogue uses the round one. The four patterns the figures above came from
predate it and are tuned against the sharp one, so they keep it, and
`{ profile: 'round' }` is a one-word option on any of them.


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

Then <http://localhost:8123/examples/playground/>. Hold to drop, drag to comb.
The toolbar runs any of the patterns on whatever is already floating, and the
second dropdown picks which rake is in your hand for dragging.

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

The one pattern that costs real time is `italianVein`, and it costs it for a
reason that is not going away: a vein is what survives between a great many
small drops, every drop displaces every boundary already floating, and by then
there are a lot of both. It is about 2,300 drops and 2.4 seconds on a full
sheet, against 380ms for a feather. Everything else in the canon lands between
50 and 600ms.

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
  no lifting step here. `spanish` ripples the floating film instead, with a
  sinusoidal shear: the banding comes out the same, the mechanism is not.
- **A finite poured line is a run of drops, not one map.** There is a closed-form
  area-preserving map for a stripe poured all the way across the tray, and none
  for a stripe that stops. So `pour` walks the path laying discs, which is
  exactly what a marbler trailing a loaded brush is doing, and every step of it
  is exact. It costs a drop every 0.85 of the stripe's half-width; below about
  0.64 the construction inverts rather than merely coarsening, so the spacing has
  a floor and the floor is enforced.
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
