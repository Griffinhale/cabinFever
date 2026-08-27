# Process archive

These are working documents, not reader documentation. They are the plans,
review notes, and adversarial panels that produced the twelve prototypes, kept
because the method is part of what this repo is evidence of.

If you want to understand the prototypes, read
[`../prototypes.md`](../prototypes.md) instead. If you want to understand how
they were decided on and argued over, read these.

**They have not been rewritten.** File paths, branch names, and worktree
locations inside these documents refer to the layout at the time they were
written, and several of those paths no longer exist. They are left as they were
rather than quietly edited into agreement with the present.

The prototypes these documents plan no longer exist in the tree. Two of them
became the `grains` and `fluid` substrates in `src/`; the rest are in the git
history. [`../prototypes.md`](../prototypes.md) explains which and why.

## Round one: choosing an architecture

The design brief, then six implementation plans, then six feedback passes after
a round of looking at the results together.

- [`architecture-options.md`](architecture-options.md) — the design-space matrix
  and the six-dimension weighted rubric, written before any code. The rubric was
  never scored.
- [`radial-boundary-first-plan.md`](radial-boundary-first-plan.md) — the original
  single-prototype plan, before the comparison was broadened to six.
- Implementation plans:
  [radial-boundary](radial-boundary-implementation-plan.md) ·
  [raster-ownership](raster-ownership-implementation-plan.md) ·
  [shader-sdf](shader-sdf-implementation-plan.md) ·
  [particle-displacement](particle-displacement-implementation-plan.md) ·
  [metaball-pools](metaball-pools-implementation-plan.md) ·
  [boundary-relaxation](boundary-relaxation-implementation-plan.md)
- Feedback-iteration plans, written after round one was looked at:
  [radial-boundary](radial-boundary-feedback-iteration-plan.md) ·
  [raster-ownership](raster-ownership-feedback-iteration-plan.md) ·
  [shader-sdf](shader-sdf-feedback-iteration-plan.md) ·
  [particle-displacement](particle-displacement-feedback-iteration-plan.md) ·
  [metaball-pools](metaball-pools-feedback-iteration-plan.md) ·
  [boundary-relaxation](boundary-relaxation-feedback-iteration-plan.md)
- [`radial-boundary-review-notes.md`](radial-boundary-review-notes.md) — review of
  the control prototype.

## The turn: why round two exists

Round one produced pools that could not be combed. These two documents are the
diagnosis and the decision.

- [`metaball-to-raster-raking-spike.md`](metaball-to-raster-raking-spike.md) —
  the hypothesis that an implicit field has no persistent internal material to
  move, so raking it either fails to break the blob or destroys its border.
- [`metaball-raking-panel-synthesis.md`](metaball-raking-panel-synthesis.md) —
  four adversarial positions on what to do about it, and what was chosen.

## Round two: finite pigment density

Six variants that hold the drop/growth frontend fixed and vary only how pigment
is stored inside a settled pool.

- [`density-eulerian.md`](density-eulerian.md) ·
  [`density-particles.md`](density-particles.md) ·
  [`density-hybrid.md`](density-hybrid.md) ·
  [`density-fluid.md`](density-fluid.md) ·
  [`density-voronoi.md`](density-voronoi.md) ·
  [`density-sdf.md`](density-sdf.md)
- [`density-fluid-comb-iteration.md`](density-fluid-comb-iteration.md) — a
  follow-up pass on the fluid variant's comb behaviour.
