# Where these images come from

Nothing in this directory is hand-cropped. Every file is produced by
[`tools/figures.mjs`](../../tools/figures.mjs):

```bash
node tools/figures.mjs                 # all twelve, plus the contact sheet
node tools/figures.mjs density-fluid   # just the ones whose name matches
```

The tool has no npm dependencies. Node 22 ships a WebSocket client and Firefox
ships a WebDriver BiDi endpoint, which between them are enough to drive a real
browser: launch it headless, seed it, play a gesture script, screenshot.

## What the gesture script does

Every prototype gets exactly the same treatment, so the twelve figures are
comparable rather than twelve separate flattering portraits:

1. Viewport pinned to 1280×800 at `devicePixelRatio: 1`.
2. `Math.random` replaced, before any page script runs, with a seeded xorshift.
   p5's `random()` and `noise()` both draw from it.
3. Nine press-and-hold drops at fixed fractional coordinates with fixed hold
   durations, each tracing a 7px circle of pointer drift — a held pointer is
   never perfectly still, and at least one prototype behaves very differently
   when it is.
4. Wait until two consecutive frames are byte-identical, or 25 seconds.
5. For the seven prototypes that document combing, two overlapping shift-drag
   rake passes in opposite directions, then settle again.
6. Screenshot.

Coordinates stay clear of the top toolbar and of the corner hit zones, which
cycle the palette and reset the surface.

`gallery.png` is the contact sheet. It is rendered in the browser from the
twelve figures that were just captured, so it cannot disagree with them.

## How reproducible this actually is

Reruns are visually equivalent, not byte-identical. The seed fixes the random
draws, but the sketches are frame-timed and a browser does not deliver frames on
a fixed schedule, so growth advances by slightly different amounts between one
run and the next. Compositions, palettes, and boundary structure repeat;
individual cells do not.

`manifest.json` records the seed, viewport, browser version, drop and rake
counts, and any caveats for the run that produced the current files.

## Known caveat: shader-sdf

`marbling-shader-sdf` prefers a p5 `WEBGL` canvas with an inline fragment
shader, and falls back to a 2D canvas renderer when WebGL is unavailable. The
capture machine has no GPU and no software GL driver, so **the committed
`marbling-shader-sdf.png` is the 2D fallback, not the shader path.** The hint
text in the corner of the figure says `2D fallback`, and `manifest.json` records
`"webgl": false`.

That figure therefore understates the prototype it is supposed to represent. To
capture the real one, regenerate on a machine with working WebGL:

```bash
node tools/figures.mjs shader-sdf
```

The tool prints a warning and sets the manifest note when it detects the
fallback condition, so this cannot silently become wrong.

## Changing the script

`DROPS`, `RAKES`, `SEED`, and the per-prototype `rake` flags are all at the top
of `tools/figures.mjs`. If you change any of them, regenerate **all twelve** —
a mixed set is worse than no set, because the figures stop being a comparison.
