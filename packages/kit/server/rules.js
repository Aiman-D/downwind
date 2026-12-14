// How a neighbour answers a request. The rules stay on the neighbour's server: a caller
// only ever sees the answer and the sentence that goes with it.
//
// rules = {
//   "noticeHours": 12,
//   "jobs": {
//     "dig": {
//       "shift": {"earliest": 7, "latest": 13, "costPerHour": 6500, "mostCost": 25000},
//       "damp": "yes",                       "yes", "person" or "no"
//       "shiftNeeds": "person",              optional: a person decides every shift
//       "note": "The digger is hired by the day."    optional, said aloud with a "no"
//     }
//   }
// }

const HOUR = 3_600_000;

/** 14 as "2 pm". */
export function clock(hour) {
  if (hour === 0 || hour === 24) return "midnight";
  if (hour === 12) return "noon";
  return hour < 12 ? `${hour} am` : `${hour - 12} pm`;
}

const lower = (label) => label.charAt(0).toLowerCase() + label.slice(1);

/** The starts this job could take, judged by the site's hours and its private limits. */
function possibleStarts(job, rule, open) {
  if (!rule?.shift) return [];
  const { earliest = open[0], latest = open[1], costPerHour = 0, mostCost = Infinity } = rule.shift;
  const length = job.end - job.start;
  const starts = [];
  for (let start = Math.max(open[0], earliest); start <= latest && start + length <= open[1]; start += 1) {
    if (start !== job.start && Math.abs(start - job.start) * costPerHour <= mostCost) starts.push(start);
  }
  return starts;
}

/** When a job starts, as a timestamp, from the site's date, hour and offset from UTC. */
export function startsAt(date, hour, utcOffset) {
  return Date.parse(`${date}T00:00:00Z`) + (hour - utcOffset) * HOUR;
}

/**
 * Answer one request. Returns {verdict, offer, say}.
 *
 * verdict is "accept", "counter", "person" or "refuse". offer is the change the site would
 * make, or null. `promised` is true when this job already moved for someone that day.
 */
export function decide({ profile, rules, job, change, start, date, now, promised = false, rehearsal = false }) {
  const label = lower(job.label);
  const rule = rules.jobs?.[job.id];
  const note = rule?.note ? ` ${rule.note}` : "";
  const shiftTo = (hour) => ({ jobId: job.id, change: "shift", start: hour, end: hour + job.end - job.start });
  const damp = { jobId: job.id, change: "damp", start: job.start, end: job.end };
  const refuse = (say) => ({ verdict: "refuse", offer: null, say });

  if (promised) return refuse(`We already changed ${label} for someone that day, so it has to stay put now.`);
  if (change === "shift" && start === job.start) return refuse(`We already start ${label} at ${clock(start)}.`);
  if (!rehearsal) {
    const left = (startsAt(date, job.start, profile.utcOffset) - now) / HOUR;
    if (left < 0) return refuse("That day's work has already started.");
    if (left < (rules.noticeHours || 0)) return refuse(`We need ${rules.noticeHours} hours' notice to change ${label}.`);
  }
  if (change === "damp") {
    if (job.damped) return refuse(`We already damp down ${label}.`);
    if (rule?.damp === "person") return { verdict: "person", offer: damp, say: `Our ${lower(profile.contact)} decides this one. Your request is in their inbox.` };
    if (rule?.damp === "yes") return { verdict: "accept", offer: damp, say: `Yes. We'll keep the dust down for all of ${label}.` };
    return refuse(`We can't damp down ${label}.${note}`);
  }
  const starts = possibleStarts(job, rule, profile.open);
  if (starts.includes(start)) {
    const offer = shiftTo(start);
    if (rule.shiftNeeds === "person") return { verdict: "person", offer, say: `Our ${lower(profile.contact)} decides this one. Your request is in their inbox.` };
    return { verdict: "accept", offer, say: `Yes. We can do ${label} from ${clock(offer.start)} to ${clock(offer.end)}.` };
  }
  if (rule?.damp === "yes" && !job.damped) {
    return { verdict: "counter", offer: damp, say: `We can't do ${label} at ${clock(start)}, but we can damp it down from start to finish.${note}` };
  }
  const nearest = starts.sort((a, b) => Math.abs(a - start) - Math.abs(b - start))[0];
  if (nearest !== undefined && rule.shiftNeeds !== "person") {
    return { verdict: "counter", offer: shiftTo(nearest), say: `We can't start ${label} at ${clock(start)}. We could start at ${clock(nearest)}.${note}` };
  }
  return refuse(`We can't move ${label} that day.${note}`);
}
