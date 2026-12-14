// Wind and geometry. Places are metres on a flat local grid: x east, y north.
// Wind directions are meteorological: the direction the wind blows FROM, in degrees
// clockwise from north. A 90° wind blows from the east towards the west.

const RAD = Math.PI / 180;

/** Below this the direction means little, so nobody is called "upwind". */
export const CALM_BELOW = 0.5;

/** Metres on a local grid centred on `origin`, from latitude and longitude. */
export function toLocal(origin, point) {
  const metresPerDegree = 111_320;
  return {
    x: (point.lon - origin.lon) * metresPerDegree * Math.cos(origin.lat * RAD),
    y: (point.lat - origin.lat) * metresPerDegree,
  };
}

export function distance(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Compass bearing from a to b, in degrees from north. */
export function bearing(a, b) {
  return (Math.atan2(b.x - a.x, b.y - a.y) / RAD + 360) % 360;
}

/** Smallest angle between two directions, 0 to 180. */
export function angleBetween(a, b) {
  const difference = Math.abs(a - b) % 360;
  return difference > 180 ? 360 - difference : difference;
}

/** The direction the air moves towards, given where it comes from. */
export function blowsTowards(from) {
  return (from + 180) % 360;
}

/**
 * Where the receptor sits in the source's plume.
 *
 * downwind is the distance along the wind (negative when the receptor is upwind of the
 * source), crosswind the distance off the centre line.
 */
export function plumeCoordinates(source, receptor, windFrom) {
  const towards = blowsTowards(windFrom) * RAD;
  const dx = receptor.x - source.x;
  const dy = receptor.y - source.y;
  return {
    downwind: dx * Math.sin(towards) + dy * Math.cos(towards),
    crosswind: dx * Math.cos(towards) - dy * Math.sin(towards),
  };
}

const NAMES = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];

/** A direction in words, such as "north-east". */
export function compassName(degrees) {
  return NAMES[Math.round((((degrees % 360) + 360) % 360) / 45) % 8];
}
