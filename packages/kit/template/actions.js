// The three things this site can do for an agent, its own or another site's. The page
// (site-actions.js) and the bridge (bridge/bridge-actions.js) both register these.

import { Api } from "./api.js";
import { hoursFrom } from "./words.js";

const DATE = { type: "string", format: "date", description: "The day, as YYYY-MM-DD." };

/** Definitions shared by the page and the bridge. `place` adds who may call each one. */
export async function sharedActions(place) {
  const profile = await Api.profile();
  const jobs = profile.jobs.map((job) => job.id);
  const given = (context) => ({ visit: context?.slyData?.visit_id, caller: context?.callerOrigin || "" });
  return [
    {
      name: "get_dust_diary",
      description: `Read ${profile.name}'s dusty jobs on one day: hours, kind of work, whether it is damped down, and what it is open to changing. Changes nothing. Call it before answering about the day's work.`,
      effect: "read",
      inputSchema: { type: "object", additionalProperties: false, required: ["date"], properties: { date: DATE } },
      slyData: { reads: ["visit_id"] },
      execute: async ({ date }, context) => {
        const day = await Api.diary({ date, ...given(context) });
        return day.ok ? { ok: true, date, name: profile.name, diary: day.diary, promises: day.promises } : day;
      },
      ...place("read"),
    },
    {
      name: "consider_change",
      description: "Ask whether one job could change that day, and get the site's answer: accept, counter (a different offer), person (someone must decide) or refuse, with an offerId. It agrees to nothing yet. Use change \"shift\" with a new start time, or \"damp\" to keep the dust down with water or covers. Asking the same thing again gives the same answer.",
      effect: "read",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["date", "jobId", "change"],
        properties: {
          date: DATE,
          jobId: { type: "string", enum: jobs, description: "The job's id from get_dust_diary." },
          change: { type: "string", enum: ["shift", "damp"], description: "What to ask for." },
          start: { type: "string", maxLength: 8, description: "For a shift, the new start time on the 24-hour clock and on the hour, such as 14:00." },
        },
      },
      slyData: { reads: ["visit_id"] },
      execute: async (request, context) => {
        const start = request.change === "shift" ? hoursFrom(request.start) : undefined;
        if (request.change === "shift" && !(Number.isInteger(start) && start < 24)) return { ok: false, reason: "Give the new start time on the hour, such as 14:00." };
        return Api.consider({ ...request, start, ...given(context) });
      },
      ...place("read"),
    },
    {
      name: "confirm_change",
      description: "Turn an accepted or counter offer into a signed promise. Only call it when the person asking has seen the offer and agreed to it. They check and confirm it in this site's own window or dialog, so never ask for their details. Returns the signed receipt, or ok false with a reason.",
      effect: "irreversible",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["offerId"],
        properties: { offerId: { type: "string", minLength: 8, maxLength: 64, description: "The offerId from consider_change." } },
      },
      execute: ({ offerId }) => Api.commit(offerId, ""),
      ...place("write"),
    },
  ];
}
