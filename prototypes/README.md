# The twelve prototypes

Each directory is one self-contained prototype: a single `index.html` that pulls
p5.js 1.11.3 from a CDN, plus a README describing its model, controls, and known
limitations. There is no build step, no npm install, and no shared code between
them — that is deliberate, so that a bad idea can be abandoned without taking
anything else with it.

Open any `index.html` directly in a browser, or serve the repo and compare them
side by side:

```bash
node tools/serve.mjs        # or: python3 -m http.server 8123
```

Then <http://localhost:8123/> for the gallery.

## Round one — six architectures

Six ways to represent pigment, built in parallel from a shared interaction
contract.

| | Model |
| --- | --- |
| [`marbling-radial-boundary`](marbling-radial-boundary/) | Sampled boundary rays that grow until blocked. The control. |
| [`marbling-raster-ownership`](marbling-raster-ownership/) | A grid where every cell is empty or owned by exactly one drop. |
| [`marbling-shader-sdf`](marbling-shader-sdf/) | An implicit signed-distance field evaluated per pixel in a fragment shader. |
| [`marbling-particle-displacement`](marbling-particle-displacement/) | Tracer particles pushed by radial pressure impulses. |
| [`marbling-metaball-pools`](marbling-metaball-pools/) | Pools of summed metaball lobes, with ownership resolved on a field grid. |
| [`marbling-boundary-relaxation`](marbling-boundary-relaxation/) | Raster ownership plus a capped local seam-relaxation pass. |

## Round two — six finite-density variants

The same drop-and-growth frontend, varying only how pigment is stored inside a
settled pool so that combing conserves it.

| | Pigment is stored as |
| --- | --- |
| [`marbling-density-eulerian`](marbling-density-eulerian/) | A density value per field cell. |
| [`marbling-density-particles`](marbling-density-particles/) | A finite cloud of particles, splatted into a density field. |
| [`marbling-density-hybrid`](marbling-density-hybrid/) | The round-one ownership field plus a conservative density overlay. |
| [`marbling-density-fluid`](marbling-density-fluid/) | Density and velocity grids, advected stable-fluid style. |
| [`marbling-density-voronoi`](marbling-density-voronoi/) | Seed points carrying mass inside a soft pool boundary. |
| [`marbling-density-sdf`](marbling-density-sdf/) | Material coordinates `(u, v)` and a stripe density per cell. |

For what each one actually produces, see [`../docs/comparison.md`](../docs/comparison.md).

## Two notes on reading these

**"Isolated from the Next.js app."** Several of these READMEs open by promising
not to touch a Next.js app. That app was a `create-next-app` scaffold that lived
in this repo, never gained any marbling code, and has since been removed — the
constraint was real when it was written, and the isolation it produced is the
reason every prototype still runs by double-clicking a file. It is in the git
history if you want to see what was being avoided.

**Round-two variants are copies, not refactors.** Each density variant began as
a copy of `marbling-metaball-pools`, so they share a great deal of code by
duplication. That is the cost of being able to run all six against each other
without a shared abstraction that would have had to be designed before anyone
knew what the variants needed.
