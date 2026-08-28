// The tools, as a catalogue.
//
// A marbler's kit is a rack of combs, and which one is in your hand is most of
// what decides how the sheet comes out. They differ in exactly three ways: how
// far apart the teeth sit, how sharp each tooth is, and whether the tooth is a
// straight line, a wandering one, or an arc. Everything else is how hard you
// pull and which way you walk.
//
// So a rake here is a plain object, and `Surface.rake()` reads it. Naming them
// is not decoration: `surface.rake('nonpareil')` is the sentence a marbler would
// actually say, and it keeps hosts from having to rediscover that a comb only
// leaves lanes when its decay length is well under its tooth spacing.
//
// Spacings are in pixels, sized for a tray a few hundred to a couple of thousand
// pixels across. Real combs are quoted in inches — a nonpareil is an eighth to a
// quarter, a wide rake a half to a full inch — and the ratios here are those.

/**
 * `kind` picks the tooth shape, and so which map runs:
 *
 *   'comb'    straight teeth        → tine
 *   'wavy'    teeth that wander     → wavyTine, sine or triangle
 *   'arc'     teeth bent into arcs  → arcTine
 *   'bouquet' two combs, the second offset half a tooth and pulled back
 *
 * `alpha` is the pull on a tooth in pixels, `lambda` the decay per `z` pixels of
 * perpendicular distance, and `z` the decay length. `z` must stay well under
 * `spacing`: let them approach and neighbouring teeth merge into one uniform
 * translation, the whole surface slides sideways, and the comb leaves no lanes
 * at all. A quarter of the spacing is the rule of thumb every entry here obeys.
 */
export const rakes = {
  /** A single needle, the tool for gel-git and for drawing. */
  needle: { kind: 'comb', teeth: 1, spacing: 0, alpha: 120, lambda: 0.22, z: 26 },

  /** A wide rake, teeth about an inch apart. Old Dutch, and the second pass of a feather. */
  wide: { kind: 'comb', spacing: 88, alpha: 46, lambda: 0.30, z: 26 },

  /** The everyday rake, half an inch. Broad lanes with visible structure between them. */
  rake: { kind: 'comb', spacing: 52, alpha: 58, lambda: 0.28, z: 15 },

  /** A nonpareil comb, a quarter inch. The one that makes endpapers. */
  nonpareil: { kind: 'comb', spacing: 28, alpha: 70, lambda: 0.25, z: 7 },

  /** Finer still, an eighth. Hair-thin lanes; slow, because every one is resampled. */
  fine: { kind: 'comb', spacing: 14, alpha: 34, lambda: 0.25, z: 3.4 },

  /**
   * Wiggled side to side as it is pulled: waved nonpareil, moire, shell.
   *
   * Wide, like every shaping pass. Waving a comb as fine as the ground it is
   * being drawn over does not wave that ground, it replaces it — the second
   * pass has to be coarse enough to bend the first pass's lanes rather than cut
   * new ones. That is why a feather's second comb is wide too.
   *
   * Amplitude is bounded by the spacing, and not loosely: at an amplitude of a
   * full tooth spacing each tooth swings into its neighbour's lane, the two
   * disagree about which way that lane is going, and the pattern stops being
   * waves and becomes cross-hatch. A third of the spacing rolls; a half swings.
   */
  wavy: {
    kind: 'wavy', spacing: 84, alpha: 44, lambda: 0.30, z: 24,
    amplitude: 28, wavelength: 280, waveform: 'sine',
  },

  /** The same wiggle, swung hard rather than rolled: chevron and zigzag. */
  chevron: {
    kind: 'wavy', spacing: 84, alpha: 46, lambda: 0.30, z: 24,
    amplitude: 38, wavelength: 145, waveform: 'triangle',
  },

  /** Teeth bent into concentric arcs: bird wing, gothic arch, petals. */
  arc: { kind: 'arc', spacing: 80, alpha: 74, lambda: 0.30, z: 24 },

  /**
   * A bouquet comb: two rows of teeth half a spacing out of step, the second
   * drawn back the way the first came. The offset is the whole trick — each
   * lane is pulled one way and then, half a tooth over, the other, and the
   * pattern folds into paired curls.
   */
  bouquet: { kind: 'bouquet', spacing: 76, alpha: 30, lambda: 0.34, z: 22 },
};

/** Resolve a rake by name, or pass an object straight through. */
export function resolveRake(rake, overrides = {}) {
  const base = typeof rake === 'string' ? rakes[rake] : rake;
  if (!base) throw new Error(`unknown rake: ${rake}`);
  return { kind: 'comb', lambda: 0.25, profile: 'round', ...base, ...overrides };
}

export const rakeNames = Object.keys(rakes);
