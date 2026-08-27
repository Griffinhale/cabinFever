# How twelve prototypes became two substrates

This library is the surviving half of a bake-off. Twelve standalone p5 sketches
were built to answer one question — *what is pigment, structurally?* — and this
document is what came of them. The sketches themselves are gone from the tree;
they are in the git history if you want them.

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

## What shipped, and why those two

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

## What the port changed

The library is not a copy of the two winning sketches. Rewriting them behind one
interface forced several things the prototypes could not do:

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

## One thing that did not survive contact

`fluid` confines a comb stroke to the first pigment it touches. That looked like
a prototype workaround worth dropping — advection already refuses to sample
across an ownership boundary, so pigment cannot cross a seam either way.
Removing it and combing a nine-pool composition drained almost every pool to
bare paper in a single pass: without the lock, every pool's density flows toward
its own borders at once with nothing left behind. The lock stayed, and it is now
the clearest behavioural difference between the two substrates.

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
