# Twelve prototypes, one gesture

Every prototype in this repo answers the same question — *press and hold to drop
pigment; what happens next?* — with a different internal model. This document is
the map: what each one does, what it is good at, what it costs, and what the
figures in the README actually show.

**It is not a ranking.** The weighted rubric below was written before any code
existed and has never been scored. No architecture has been chosen.

## The rubric, unscored

[`architecture-options.md`](architecture-options.md) defines six dimensions and
their weights:

| Dimension | Weight | The question |
| --- | --- | --- |
| Beauty now | 30% | Does the settled image read as pigment on paper, or as a p5 blob demo? |
| Interaction feel | 25% | Does a quick tap satisfy? Does a long hold clearly mean more paint? |
| Collision / boundary correctness | 20% | Do neighbours share one seam, or overlap, gap, and flicker? |
| Mobile viability | 10% | Does it survive a phone? |
| Future displacement path | 10% | Can new pigment learn to push old pigment, without a rewrite? |
| Implementation simplicity | 5% | Can it be understood, debugged, and later ported? |

Running the scoring means opening each prototype at the same viewport, playing
the same interaction script, and filling in 1–5 per dimension. That has not been
done. The figures were built partly to make it cheap to do.

## Round one: six architectures

The six candidates were built in parallel worktrees from a common interaction
contract. The one-line verdicts are the ones written *before* implementation, in
`architecture-options.md`; the observations are what the current figures show.

| Prototype | The model | Good at | Costs |
| --- | --- | --- | --- |
| [radial-boundary](../prototypes/marbling-radial-boundary/) | Each drop stores sampled boundary rays and grows each ray until it hits a neighbour or an edge | Simple direct manipulation | True displacement — old pigment is a passive obstacle, never material |
| [raster-ownership](../prototypes/marbling-raster-ownership/) | A low-res grid where every cell is empty or owned by exactly one drop; hold duration is an area budget | Exact paint amount as area budget | Looks pixelated if the rendering pass is weak |
| [shader-sdf](../prototypes/marbling-shader-sdf/) | Drops are an implicit signed-distance field evaluated per-pixel in a fragment shader | Immediate beauty | Honest collision semantics — the field blends, it does not negotiate |
| [particle-displacement](../prototypes/marbling-particle-displacement/) | Pigment is tracer particles; new drops emit radial pressure impulses that push existing particles | Future displacement | Clean bounded regions — this is the model least able to hold an edge |
| [metaball-pools](../prototypes/marbling-metaball-pools/) | Pools of summed metaball lobes, with ownership resolved on a field grid | Smooth organic edges | Collision correctness — merging is the default, not the exception |
| [boundary-relaxation](../prototypes/marbling-boundary-relaxation/) | Area-budgeted raster ownership plus a local seam-relaxation pass | Hybrid correctness and beauty | Algorithm ambiguity — "relax the seam" has many defensible definitions |

### What the figures show

- **radial-boundary** and **boundary-relaxation** produce the cleanest shared
  seams. Neighbouring drops meet along a single line instead of overlapping,
  which is what the design spec asks for and what the other four struggle with.
  They differ in surface: radial-boundary is smooth and washed, boundary-relaxation
  is heavily stippled.
- **raster-ownership** never reaches contact under this gesture script. The same
  hold durations that fill the frame elsewhere produce drops less than half the
  size here, so the nine stay isolated and the collision behaviour — the thing
  this architecture is supposed to be best at — is not exercised at all. Either
  the hold-to-area mapping is calibrated differently from its siblings, or the
  budget cap is binding. Worth resolving before the rubric is scored, because as
  it stands the figure cannot be compared to the others.
- **shader-sdf** blends rather than negotiates. The drops are visibly transparent
  where they overlap, with no shared seam anywhere — beautiful, and the least
  faithful to the spec. It is also captured on its 2D fallback renderer, because
  the capture browser has no WebGL, so the figure understates it. See
  [`images/README.md`](images/README.md).
- **particle-displacement** evacuates its own centre. A press-and-hold pushes
  pigment outward faster than it deposits, so a discrete drop settles as a ring,
  not a pool. Adding realistic pointer drift during the hold thickened the rings
  but did not fill them. The prototype was tuned for continuous painting; the
  shared script is discrete drops, and the mismatch shows.
- **metaball-pools** is the smoothest while growing and the worst under a comb.
  The two rake passes strip the band nearly back to paper and drag long streaks
  well past where the stroke ended, hollowing out the pool at the right edge.
  The silhouette does not survive. This is the failure that caused round two.

## Round two: six finite-density variants

Round one produced beautiful pools that could not be combed. Raking a metaball
field either failed to break the blob or destroyed its silhouette, because the
field has no persistent internal material to move — the diagnosis is in
[`process/metaball-to-raster-raking-spike.md`](process/metaball-to-raster-raking-spike.md)
and [`process/metaball-raking-panel-synthesis.md`](process/metaball-raking-panel-synthesis.md).

So round two holds the metaball drop/growth frontend fixed and varies one thing:
how the pigment inside a settled pool is stored, such that raking *conserves* it.
Bunched pigment should darken; stretched pigment should pale and show paper.

| Variant | Pigment is stored as | The bet |
| --- | --- | --- |
| [density-eulerian](../prototypes/marbling-density-eulerian/) | A density value per field cell | Rake teeth subtract density from their path and deposit it downstream and sideways |
| [density-particles](../prototypes/marbling-density-particles/) | A finite cloud of particles, splatted into a density field | Clusters make saturated veins; sparse regions fade to wash |
| [density-hybrid](../prototypes/marbling-density-hybrid/) | The round-one ownership field plus a conservative density overlay | Smallest change that stops raking reading as paint-override |
| [density-fluid](../prototypes/marbling-density-fluid/) | Density and velocity grids, advected stable-fluid style | Repeated passes leave real tine traces that later passes drag and feather |
| [density-voronoi](../prototypes/marbling-density-voronoi/) | Many seed points carrying mass inside a soft pool boundary | Raking moves seeds directly, so mass is conserved by construction |
| [density-sdf](../prototypes/marbling-density-sdf/) | Material coordinates `(u, v)` and a stripe density per cell | Raking warps material space, so bands compress into veins and stretch into washes |

### What the figures show

The thesis holds. All six keep their outer silhouettes through the same two rake
passes that tore metaball-pools open, and all six confine the disturbance to the
combed band instead of letting it bleed across the composition. Beyond that they
diverge sharply, and the divergence is the interesting part:

- **density-voronoi** gives the strongest dark/pale contrast — the comb leaves
  bold saturated bars against near-paper gaps. It is the most obviously *finite*
  of the six, and arguably overshoots into stripes.
- **density-particles** carries its material story in the render as well as the
  data model: the pools are grainy everywhere, not only where combed, so the
  comb reads as a continuation of the surface rather than an effect applied to it.
- **density-eulerian** and **density-hybrid** land in between, with fine coloured
  tines and pale lanes where the teeth passed.
- **density-sdf** produces regular, cloth-like striping across whole interiors.
  Whether that is the most convincing material or the least convincing marbling
  is exactly the sort of question the rubric's "beauty now" dimension exists to
  settle.
- **density-fluid** leaves the least evidence of the six at this stroke speed.
  Its borders are immaculate and its comb is nearly invisible, which is the
  opposite failure from metaball-pools and just as disqualifying if it holds up
  under a slower stroke.

None of that is a score. It is what one gesture script at one seed at one
viewport produced, and it is the input to the scoring session, not a substitute
for it.

## What is still open

1. The rubric has not been scored, so no architecture is accepted.
2. Nothing has been promoted out of `prototypes/`. There is no shared library,
   no TypeScript port, and no application consuming any of this.
3. The likely answer may be a hybrid rather than one pure prototype — the four
   plausible combinations are listed at the end of
   [`architecture-options.md`](architecture-options.md).
4. Raking is documented for seven of the twelve prototypes. The other five
   predate it, so the comparison is uneven anywhere combing matters.
