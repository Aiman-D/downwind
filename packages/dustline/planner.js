// Works out which small change would clear the most dust from one place's day.
//
// Dust from different jobs simply adds up, so each job can be judged on its own and the
// best set of n changes is the n best single ones. That makes the answer exact, and the
// tests check it against trying every combination.

import { emissionRate } from "./emissions.js";
import { reach } from "./plume.js";

/** Added dust below this, in µg/m³, is not worth troubling anyone about. */
export const WORTH_ASKING = 3;
/** A plan is "enough" when it clears this much of what asking everyone would clear. */
const ENOUGH = 0.75;
/** Damping costs a neighbour about as much trouble as moving a job by this many hours. */
const DAMP_EFFORT = 1;

const overlap = (start, end, hour) => hour >= start && hour < end;

/**
 * For every neighbour and hour: how much of what it releases would reach the place.
 *
 * neighbours: [{id, at: {x, y}, diary}], place: {x, y}, weather: 24 hours of
 * {speed, from, sun, cloud}.
 */
export function windLinks({ place, neighbours, weather, ground = "town" }) {
  return neighbours.map((neighbour) => ({
    id: neighbour.id,
    hours: weather.map((hour) => reach(neighbour.at, place, hour, { width: neighbour.diary.width, ground })),
  }));
}

/** µg/m³ one job adds in one hour of work, given that hour's wind link. */
function jobAdds(job, link, damped = job.damped) {
  return link.share * emissionRate({ ...job, damped });
}

/** Added dust by hour for each neighbour: [{id, hours: [µg/m³ × 24], jobs: {jobId: [...]}}]. */
export function addedDust({ neighbours, links }) {
  return neighbours.map((neighbour) => {
    const hours = links.find((link) => link.id === neighbour.id).hours;
    const jobs = {};
    for (const job of neighbour.diary.jobs) {
      jobs[job.id] = hours.map((link, hour) => (overlap(job.start, job.end, hour) ? jobAdds(job, link) : 0));
    }
    const total = hours.map((_, hour) => Object.values(jobs).reduce((sum, list) => sum + list[hour], 0));
    return { id: neighbour.id, hours: total, jobs };
  });
}

/** Average µg/m³ over an activity's hours, for a 24-hour list. */
export function average(activity, hours) {
  let sum = 0;
  for (let hour = activity.start; hour < activity.end; hour += 1) sum += hours[hour] || 0;
  return sum / (activity.end - activity.start);
}

function dose(activities, perHour) {
  let sum = 0;
  for (const activity of activities) {
    for (let hour = activity.start; hour < activity.end; hour += 1) sum += perHour(hour);
  }
  return sum;
}

const hoursOutside = (activities) => activities.reduce((sum, one) => sum + one.end - one.start, 0);

/** Every change one job could make, with the dose it leaves: the job as it is comes first. */
export function jobChoices(job, links, activities, open) {
  const at = (start, damped) => dose(activities, (hour) => (
    overlap(start, start + job.end - job.start, hour) ? jobAdds(job, links[hour], damped) : 0));
  const now = at(job.start, job.damped);
  const choices = [{ change: "none", left: now, effort: 0 }];
  // In still air nobody can say where the dust goes, so never move a job into it.
  const intoStillAir = (start) => activities.some((activity) => links.some((link, hour) => (
    link.calm && overlap(activity.start, activity.end, hour)
    && overlap(start, start + job.end - job.start, hour) && !overlap(job.start, job.end, hour))));
  if (job.can.includes("shift")) {
    for (let start = open[0]; start + (job.end - job.start) <= open[1]; start += 1) {
      if (start === job.start || intoStillAir(start)) continue;
      choices.push({ change: "shift", start, left: at(start, job.damped), effort: Math.abs(start - job.start) });
    }
  }
  if (job.can.includes("damp") && !job.damped) choices.push({ change: "damp", left: at(job.start, true), effort: DAMP_EFFORT });
  return choices;
}

/** The least trouble that gets within a tenth of the best this job could do. */
function bestAsk(neighbour, job, links, activities) {
  const choices = jobChoices(job, links, activities, neighbour.diary.open);
  const now = choices[0].left;
  const best = Math.min(...choices.map((choice) => choice.left));
  if (now - best <= 0) return null;
  const good = choices.filter((choice) => now - choice.left >= 0.9 * (now - best));
  good.sort((a, b) => a.effort - b.effort || a.left - b.left || (a.start ?? 0) - (b.start ?? 0));
  const pick = good[0];
  return {
    neighbour: neighbour.id, jobId: job.id, label: job.label, kind: job.kind,
    change: pick.change, from: job.start, start: pick.change === "shift" ? pick.start : job.start,
    hours: job.end - job.start, clears: now - pick.left,
  };
}

/**
 * The fewest favours that would clear most of the dust neighbours add.
 *
 * activities: [{start, end}] in whole hours, all outdoors. Returns
 * {now, plans: [{asks, added, cleared}], pick}, where `added` is the average µg/m³ left
 * during the activities, plans[n] asks n neighbours, and `pick` is the suggested n.
 * `avoid` lists neighbour ids that must not be asked.
 */
export function fewestFavours({ neighbours, links, activities, avoid = [] }) {
  const span = hoursOutside(activities);
  if (!span) return { now: 0, plans: [{ asks: [], added: 0, cleared: 0 }], pick: 0 };
  const added = addedDust({ neighbours, links });
  const now = dose(activities, (hour) => added.reduce((sum, one) => sum + one.hours[hour], 0)) / span;
  // One request per neighbour: the job of theirs that matters most.
  const asks = [];
  for (const neighbour of neighbours) {
    if (avoid.includes(neighbour.id)) continue;
    const hours = links.find((link) => link.id === neighbour.id).hours;
    const options = neighbour.diary.jobs.map((job) => bestAsk(neighbour, job, hours, activities)).filter(Boolean);
    options.sort((a, b) => b.clears - a.clears);
    if (options.length) asks.push({ ...options[0], clears: options[0].clears / span });
  }
  asks.sort((a, b) => b.clears - a.clears || a.neighbour.localeCompare(b.neighbour));
  const plans = [{ asks: [], added: now, cleared: 0 }];
  let cleared = 0;
  asks.forEach((ask, index) => {
    cleared += ask.clears;
    plans.push({ asks: asks.slice(0, index + 1), added: Math.max(0, now - cleared), cleared });
  });
  const most = cleared;
  const pick = most < WORTH_ASKING ? 0 : plans.findIndex((plan) => plan.cleared >= ENOUGH * most);
  return { now, plans, pick };
}

/**
 * Whether moving the activity itself would fix it, so that nobody needs asking.
 *
 * Returns {start, end, added, background} for the nearest hour that clears most of the
 * neighbours' dust without trading it for worse air overall, or null.
 */
export function moveYourself({ activity, neighbours, links, background, open = [7, 18] }) {
  if (activity.fixed) return null;
  const total = addedDust({ neighbours, links }).reduce(
    (sum, one) => sum.map((value, hour) => value + one.hours[hour]), Array(24).fill(0));
  const length = activity.end - activity.start;
  const now = { added: average(activity, total), background: average(activity, background) };
  if (now.added < WORTH_ASKING) return null;
  const options = [];
  for (let start = open[0]; start + length <= open[1]; start += 1) {
    if (start === activity.start) continue;
    const slot = { start, end: start + length };
    // Still air is unknown air, not clean air.
    if (links[0]?.hours.some((link, hour) => link.calm && overlap(slot.start, slot.end, hour))) continue;
    const added = average(slot, total);
    const behind = average(slot, background);
    const better = added <= (1 - ENOUGH) * now.added && added + behind < now.added + now.background - WORTH_ASKING;
    if (better) options.push({ ...slot, added, background: behind, moved: Math.abs(start - activity.start) });
  }
  options.sort((a, b) => a.moved - b.moved || (a.added + a.background) - (b.added + b.background));
  return options[0] || null;
}
