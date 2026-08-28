# How twelve prototypes became two substrates, and then neither

This library has had two engines. Twelve standalone p5 sketches were built to
answer one question — *what is pigment, structurally?* — two of them became a
grid-based engine, and that engine was then thrown away for a third answer that
none of the twelve had considered. This document is the account of both, because
the second rebuild is the more useful story.

**The short version:** all twelve prototypes, and the engine built from them,
modelled pigment as regions that stop at each other. Real marbling is pigment
that *displaces* other pigment. Nothing in the bake-off tested for that, so
nothing in the bake-off found it.

The sketches and the first engine are in the git history.

![Contact sheet of all twelve prototypes given the same nine drops and the same two comb passes: six round-one architectures on top, six finite-density variants below](images/prototypes-contact-sheet.png)

## Round one: six ways to represent pigment

Each was built in its own worktree from a shared interaction contract — press
and hold to drop pigment, longer holds mean more paint, drops grow until they
meet a neighbour, the image goes static once it settles.

| Prototype | The model | What it proved |
| --- | --- | --- |
| radial boundary | Sampled boundary rays growing until blocked | Clean shared seams, but old pigment is a passive obstacle and can never be pushed |
| raster ownership | A grid where each cell is empty or owned by one drop | The one-owner rule is right, and it is the ancestor of this library's ownership field |
| shader / SDF | An implicit distance field evaluated per pixel | The highest visual ceiling, and the least faithful: fields blend, they do not negotiate |
| particle displacement | Tracer particles pushed by pressure impulses | Displacement is possible, but a press-and-hold evacuates its own centre and settles as a ring |
| metaball pools | Summed implicit lobes per pool | The best growth behaviour by a distance — it is the growth model this library still uses |
| boundary relaxation | Raster ownership plus a local seam-relaxation pass | Beautiful seams for a lot of algorithmic ambiguity |

Round one ended on a wall. The pools were lovely and they could not be combed:
an implicit field has no persistent material inside it to move, so dragging
through one either failed to break the shape or destroyed its silhouette
outright. The diagnosis is in
[`process/metaball-to-raster-raking-spike.md`](process/metaball-to-raster-raking-spike.md).

## Round two: six ways to store pigment so it can be combed

Round two fixed the drop-and-growth behaviour — metaball pools, which had won
that part outright — and varied only how the pigment *inside* a settled pool is
stored, so that combing has to conserve it.

| Variant | Pigment stored as | Outcome |
| --- | --- | --- |
| density · eulerian | A density value per cell | Worked, but the comb read as hard banding |
| density · particles | A finite cloud of splatted particles | **Became `grains`** |
| density · hybrid | Ownership field plus a density overlay | Worked; strictly less interesting than either neighbour |
| density · fluid | Density and velocity grids, advected | **Became `fluid`** |
| density · voronoi | Seed points carrying mass | Strongest contrast; the same idea as particles, folded into `grains` |
| density · sdf | Material coordinates warped by the comb | Cloth-like interiors, too regular to read as marbling |

## The first engine

*The next three sections describe the grid-based engine built from the bake-off.
It no longer exists; it is here because what it got wrong is the point.*

### What shipped, and why those two

`grains` and `fluid` are not the two best scores — the weighted rubric was never
scored, and this was decided by looking. They are the two that answer the
question *differently*, and both answers are worth having:

- **`grains`** stores pigment as discrete mass-carrying points. Cost scales with
  how much pigment is on the page, the comb crosses the whole composition, and
  conservation is structural — you can count the grains before and after a
  stroke and get the same number. Voronoi's seeds and particles' splats turned
  out to be the same idea with different reconstruction, so they merged.
- **`fluid`** stores pigment as a continuous density carried on a velocity
  field. Cost scales with canvas area, the comb drags one colour rather than
  crossing the tray, and it is the only one where a second pass drags and
  feathers the first pass's marks instead of overwriting them.

The four that did not ship were not failures. Eulerian and hybrid are points on
the line between grains and fluid; sdf answers a slightly different question
about material coordinates; the round-one six each isolated one property that
the final model kept or deliberately dropped.

### What the port changed

That engine was not a copy of the two winning sketches. Rewriting them behind one
interface forced several things the prototypes could not do, and four of the five
survived into the engine that replaced it:

- **p5 is gone.** The sketches used it for `random`, `noise`, canvas creation,
  and per-cell `rect` calls. All of that is now a few dozen lines of local code,
  and the library has no dependencies.
- **Rendering is per-pixel, not per-cell.** The prototypes issued up to ~64,000
  `fillRect` calls for a full repaint at 1280×800; the renderer now resolves the
  cell field bilinearly into an `ImageData`. It is faster, and it is why the
  output no longer looks tiled.
- **Growth is time-based.** The prototypes advanced a fixed fraction per frame,
  so pigment grew faster on faster machines. Growth now takes a `dt`.
- **Randomness is owned, not global.** Every pool has its own seeded generator
  rather than calling a global `randomSeed()` that any other feature could
  disturb. Together with the timestep change, this makes output reproducible:
  the same gestures at the same seed produce the same image anywhere.
- **Grain rendering is smoothed.** Summing a few hundred raw splats is far too
  high-frequency and reads as foam. A one-cell box blur, restricted to a single
  owner so it cannot bleed across a seam, separates the splat noise from the
  comb's signal.

### One thing that did not survive contact

`fluid` confines a comb stroke to the first pigment it touches. That looked like
a prototype workaround worth dropping — advection already refuses to sample
across an ownership boundary, so pigment cannot cross a seam either way.
Removing it and combing a nine-pool composition drained almost every pool to
bare paper in a single pass: without the lock, every pool's density flows toward
its own borders at once with nothing left behind. The lock stayed, and it is now
the clearest behavioural difference between the two substrates.

## The wrong question

The bake-off asked how pigment should be *stored* so that combing conserves it.
Both shipped substrates answered well: grains conserved discrete mass, fluid
conserved an advected density, and a test could count either before and after a
stroke and get the same number.

It was the wrong question, and the figures had been saying so the whole time.
Every one of the twelve produced blobs that grew until they met a neighbour and
then stopped. That is not what a tray does. In real marbling a drop landing
inside an earlier drop does not stop at it and does not cover it — the surfactant
makes the new colour spread, the floating film cannot compress, and the earlier
colour is physically squeezed outward into a ring. Nested rings are the single
most recognisable thing about marbled paper and not one of the twelve could
produce one. The first engine even documented this as a limitation — "no true
displacement between pools" — without registering that displacement *is* the
phenomenon.

Two more things the first engine had backwards:

- **Conservation is of the whole surface, not of each drop.** It conserved mass
  inside each pool independently. A tray conserves the area of the entire film.
- **A comb drags everything.** `fluid` locked a stroke to one colour and
  `grains` rearranged each pool's interior separately. A real rake pulls the
  whole surface, which is precisely how nonpareil and feather arise.

## The third answer

Marbling has a closed-form model, and it is not a fluid simulation: pigment
boundaries as polygons, tools as **area-preserving maps of the plane**. Adding a
disc of radius r at C sends every point to C + (P−C)·√(1 + r²/‖P−C‖²), which in
polar terms is ρ′ = √(ρ² + r²) — area preserved exactly. A comb tooth is a
shear. After Lu, Jaffer, Jin et al.

It is better on every axis that mattered:

| | grid engine | polygon engine |
| --- | --- | --- |
| Displacement | none | exact, and structural |
| Conservation | per pool, approximate | whole surface, exact |
| Boundaries under stretch | blur at 4px cells | stay razor sharp at any scale |
| Full sheet | ~250ms render, no displacement | ~380ms build + ~440ms render |
| Traditional patterns | not reachable | fall out of the operations |

What survived the second rebuild: the seeded RNG, the maths and colour helpers,
the palettes, the hold-to-area mapping, the gesture layer, the paper texture, and
the whole test and figure scaffolding. What went: the metaball growth model, the
ownership field, the quality-tiered grid, the bilinear compositor, and both
substrates — about 1,400 lines.

## What this cost, and what it says

Two engines were built before the right question got asked, and the question was
answerable by reading about the craft for twenty minutes. The bake-off was a good
process pointed at a bad premise: twelve careful implementations of "how should
pigment be stored" could never have surfaced "pigment displaces pigment", because
every prototype inherited the assumption that drops stop at each other.

The rubric was never scored. In hindsight that hardly matters — scoring it would
have picked a winner from twelve variations on the same mistake.

## Still open

- The weighted rubric in
  [`process/architecture-options.md`](process/architecture-options.md) was never
  scored. Nothing here claims to be the winner of a competition that was run.
- Neither substrate implements true pigment displacement between *different*
  pools. New pigment still cannot push its neighbour aside; it can only take
  ownership of contested cells.
- `fluid` has no pressure-projection step, so its velocity field is not
  divergence-free. It is a comb simulator, not a fluid solver, and the
  compression term is a stand-in for the real thing.
