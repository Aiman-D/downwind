// A screening estimate of how much dust from one place reaches another.
//
// It is the standard ground-level Gaussian plume: emission rate divided by wind speed and
// by how wide and tall the plume has grown. It ignores buildings, trees, hills and rain,
// so it is good for "who matters most, and when", and not for "how much exactly".

import { CALM_BELOW, plumeCoordinates } from "./wind.js";

/**
 * Sideways wander of a light wind, in m/s. Over an hour a light wind swings about, which
 * spreads the plume far more than turbulence does. 0.5 m/s is the floor the US EPA tested
 * in AERMOD's LOWWIND1 option for low winds.
 */
const WANDER = 0.5;
/** Nearer than this the curves below do not apply. */
const NEAREST = 50;
/** Further than this the estimate is too weak to act on. */
const FURTHEST = 10_000;

// Briggs (1973) growth curves, metres. "town" is for built-up areas, "open" for fields.
const CURVES = {
  town: {
    A: [(x) => 0.32 * x * (1 + 0.0004 * x) ** -0.5, (x) => 0.24 * x * (1 + 0.001 * x) ** 0.5],
    B: [(x) => 0.32 * x * (1 + 0.0004 * x) ** -0.5, (x) => 0.24 * x * (1 + 0.001 * x) ** 0.5],
    C: [(x) => 0.22 * x * (1 + 0.0004 * x) ** -0.5, (x) => 0.2 * x],
    D: [(x) => 0.16 * x * (1 + 0.0004 * x) ** -0.5, (x) => 0.14 * x * (1 + 0.0003 * x) ** -0.5],
    E: [(x) => 0.11 * x * (1 + 0.0004 * x) ** -0.5, (x) => 0.08 * x * (1 + 0.0015 * x) ** -0.5],
    F: [(x) => 0.11 * x * (1 + 0.0004 * x) ** -0.5, (x) => 0.08 * x * (1 + 0.0015 * x) ** -0.5],
  },
  open: {
    A: [(x) => 0.22 * x * (1 + 0.0001 * x) ** -0.5, (x) => 0.2 * x],
    B: [(x) => 0.16 * x * (1 + 0.0001 * x) ** -0.5, (x) => 0.12 * x],
    C: [(x) => 0.11 * x * (1 + 0.0001 * x) ** -0.5, (x) => 0.08 * x * (1 + 0.0002 * x) ** -0.5],
    D: [(x) => 0.08 * x * (1 + 0.0001 * x) ** -0.5, (x) => 0.06 * x * (1 + 0.0015 * x) ** -0.5],
    E: [(x) => 0.06 * x * (1 + 0.0001 * x) ** -0.5, (x) => 0.03 * x * (1 + 0.0003 * x) ** -1],
    F: [(x) => 0.04 * x * (1 + 0.0001 * x) ** -0.5, (x) => 0.016 * x * (1 + 0.0003 * x) ** -1],
  },
};

/** How wide and tall the plume is after x metres: {y, z} in metres. */
export function spread(stability, x, ground = "town") {
  const [y, z] = CURVES[ground][stability];
  return { y: y(x), z: z(x) };
}

/**
 * Pasquill stability class, A (air mixes strongly) to F (air is still and layered), from
 * wind speed (m/s), sunshine (W/m²) and cloud cover (%).
 */
export function stabilityClass({ speed, sun, cloud }) {
  if (sun > 20) {
    const column = sun >= 925 ? 0 : sun >= 675 ? 1 : sun >= 175 ? 2 : 3;
    const row = speed < 2 ? "AABD" : speed < 3 ? "ABCD" : speed < 5 ? "BBCD" : speed < 6 ? "CCDD" : "CDDD";
    return row[column];
  }
  const clear = cloud < 40;
  if (speed < 3) return clear ? "F" : "E";
  if (speed < 5) return clear ? "E" : "D";
  return "D";
}

/** Concentration under the plume, from its spread. q in g/s gives g/m³. */
export function groundLevel({ q, speed, sigmaY, sigmaZ, crosswind = 0 }) {
  return (q / (Math.PI * speed * sigmaY * sigmaZ)) * Math.exp(-(crosswind ** 2) / (2 * sigmaY ** 2));
}

/**
 * Micrograms per cubic metre reaching `receptor` for each gram per second released at
 * `source`, for one hour of weather {speed, from, sun, cloud}. `width` is how wide the
 * dusty area is, in metres.
 *
 * Returns {share, upwind, calm}. upwind is true when the receptor is properly under the
 * plume, whether or not anything is being released.
 */
export function reach(source, receptor, hour, { width = 0, ground = "town" } = {}) {
  if (!(hour.speed >= CALM_BELOW)) return { share: 0, upwind: false, calm: true };
  const { downwind, crosswind } = plumeCoordinates(source, receptor, hour.from);
  if (downwind <= 0 || downwind > FURTHEST) return { share: 0, upwind: false, calm: false };
  const x = Math.max(downwind, NEAREST);
  const grown = spread(stabilityClass(hour), x, ground);
  // Three independent spreads add in squares: turbulence, the site's own width, and the
  // hour-long wander of a light wind.
  const wander = x * Math.min(1, WANDER / hour.speed);
  const sigmaY = Math.hypot(grown.y, width / 4.3, wander);
  const share = groundLevel({ q: 1, speed: hour.speed, sigmaY, sigmaZ: grown.z, crosswind }) * 1e6;
  // 0.1 is the usual edge of a plume: a tenth of what the centre line gets.
  const upwind = Math.exp(-(crosswind ** 2) / (2 * sigmaY ** 2)) >= 0.1;
  return { share, upwind, calm: false };
}
