// A dust diary: what a neighbour publishes about tomorrow's dusty work, as plain JSON.
//
// {
//   "version": 1,
//   "site": "tern-tower", "name": "Tern Tower",
//   "width": 90,                    how wide the dusty area is, in metres
//   "open": [7, 19],                hours it may work, local time
//   "jobs": [{
//     "id": "dig", "label": "Basement digging",
//     "kind": "earthworks", "size": 1.2,     see JOBS in emissions.js
//     "start": 8, "end": 11, "damped": false,
//     "can": ["shift", "damp"]               what it is open to being asked
//   }]
// }
//
// A diary comes from someone else's website, so it is checked before anything uses it.

import { JOBS } from "./emissions.js";

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const CHANGES = ["shift", "damp"];

function text(value, longest) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= longest;
}

function hour(value) {
  return Number.isInteger(value) && value >= 0 && value <= 24;
}

/** Everything wrong with a diary, as sentences. An empty list means it is usable. */
export function diaryProblems(diary) {
  if (!diary || typeof diary !== "object" || Array.isArray(diary)) return ["The diary is not a JSON object."];
  const problems = [];
  if (diary.version !== 1) problems.push("version must be 1.");
  if (!ID.test(diary.site || "")) problems.push("site must be a short id in lower case, such as tern-tower.");
  if (!text(diary.name, 60)) problems.push("name must be 1 to 60 characters.");
  if (!(Number.isFinite(diary.width) && diary.width >= 0 && diary.width <= 2000)) problems.push("width must be 0 to 2000 metres.");
  const open = Array.isArray(diary.open) ? diary.open : [];
  const opens = open.length === 2 && hour(open[0]) && hour(open[1]) && open[0] < open[1];
  if (!opens) problems.push("open must be two hours, such as [7, 19].");
  if (!Array.isArray(diary.jobs) || diary.jobs.length > 12) return [...problems, "jobs must be a list of at most 12."];
  const seen = new Set();
  diary.jobs.forEach((job, index) => {
    const name = `Job ${index + 1}`;
    if (!job || typeof job !== "object") return problems.push(`${name} is not an object.`);
    if (!ID.test(job.id || "") || seen.has(job.id)) problems.push(`${name} needs its own short id.`);
    seen.add(job.id);
    if (!text(job.label, 60)) problems.push(`${name} needs a label of 1 to 60 characters.`);
    if (!Object.hasOwn(JOBS, job.kind)) problems.push(`${name} has an unknown kind. Use ${Object.keys(JOBS).join(", ")}.`);
    if (!(Number.isFinite(job.size) && job.size >= 0 && job.size <= 1000)) problems.push(`${name} needs a size from 0 to 1000.`);
    if (!hour(job.start) || !hour(job.end) || job.start >= job.end) problems.push(`${name} needs whole start and end hours, start first.`);
    else if (opens && (job.start < open[0] || job.end > open[1])) problems.push(`${name} is outside the opening hours.`);
    if (!Array.isArray(job.can) || job.can.some((change) => !CHANGES.includes(change))) problems.push(`${name}'s "can" must list shift, damp or nothing.`);
  });
  return problems;
}

/** The diary with only the fields above, or an error naming the first problem. */
export function readDiary(raw) {
  const problems = diaryProblems(raw);
  if (problems.length) throw new Error(`This dust diary cannot be used. ${problems[0]}`);
  return {
    version: 1, site: raw.site, name: raw.name, width: raw.width, open: [raw.open[0], raw.open[1]],
    jobs: raw.jobs.map((job) => ({
      id: job.id, label: job.label, kind: job.kind, size: job.size,
      start: job.start, end: job.end, damped: job.damped === true, can: [...new Set(job.can)],
    })),
  };
}

/** The same diary after a change: {jobId, change: "shift", start} or {jobId, change: "damp"}. */
export function applyChange(diary, change) {
  return {
    ...diary,
    jobs: diary.jobs.map((job) => {
      if (job.id !== change.jobId) return job;
      if (change.change === "damp") return { ...job, damped: true };
      return { ...job, start: change.start, end: change.start + (job.end - job.start) };
    }),
  };
}
