// What Downwind's own agents can do on this page. Each one uses the same code as the
// buttons, so the chat and the page can't disagree.
import { page } from "./page.js";
import { noticeFacts, noticeProblem } from "./notice.js";
import { hoursFrom } from "./words.js";

// The app is looked up on each use, so this file can load before the page has made it.
const app = new Proxy({}, {
  get: (_, name) => (typeof page.app[name] === "function" ? page.app[name].bind(page.app) : page.app[name]),
});
const NOTHING = { type: "object", additionalProperties: false, properties: {} };
const rounded = (value) => Math.round(value * 10) / 10;

export function registerActions(actions) {
  actions.register({
    name: "get_day",
    description: "Read the day on this page: the date, who it's for, the outdoor activities, the estimated dust neighbours add, who is upwind, the suggested requests and the answers so far. Call it before answering about the day, and again after neighbour_desk finishes.",
    effect: "read",
    inputSchema: NOTHING,
    execute: () => {
      const { store } = app;
      const { view } = store;
      return {
        place: store.place.name, date: store.day.date, forecast: store.day.live ? "live" : "saved real day",
        activities: store.activities.map(({ label, start, end, fixed }) => ({ label, start, end, canMove: !fixed })),
        addedByNeighbours: { unit: "µg/m³ of PM10, a rough estimate", asPlanned: rounded(view.now), withPromisesSoFar: rounded(view.left) },
        alreadyInTheAir: rounded(view.background), stillAir: view.calm,
        couldMoveYourself: view.moves.map(({ activity, to }) => ({ activity: activity.label, start: to.start })),
        suggestedRequests: view.asks.map((ask) => ({ neighbour: store.neighbour(ask.neighbour).name, job: ask.label, change: ask.change, from: ask.from, start: ask.start, clears: rounded(ask.clears) })),
        answers: [...store.asks].map(([id, entry]) => ({ neighbour: store.neighbour(id).name, status: entry.status, say: entry.say || entry.note || "" })),
      };
    },
  });
  actions.register({
    name: "set_day",
    description: "Set the outdoor activities on this page from what the visitor said. It replaces all of them, so include the ones to keep. Use the 24-hour clock. The page rounds times out to whole hours. Set fixed to true unless the visitor says it could move. Do not include numbers of people or anything about health.",
    effect: "write",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["activities"],
      properties: {
        activities: {
          type: "array", minItems: 1, maxItems: 6,
          items: {
            type: "object", additionalProperties: false, required: ["label", "start", "end"],
            properties: {
              label: { type: "string", minLength: 1, maxLength: 40, description: "A short name, such as Sports day." },
              start: { type: "string", maxLength: 8, description: "Such as 08:30." }, end: { type: "string", maxLength: 8, description: "Such as 16:00." },
              fixed: { type: "boolean", description: "True when it can't move." },
            },
          },
        },
      },
    },
    execute: ({ activities }) => app.setActivities(activities.map((one) => ({ ...one, start: Math.floor(hoursFrom(one.start)), end: Math.ceil(hoursFrom(one.end)), fixed: one.fixed !== false }))),
  });
  actions.register({
    name: "get_notice_facts",
    description: "Read the only facts a notice may use: the place, date, activities and promises made.",
    effect: "read",
    inputSchema: NOTHING,
    execute: () => noticeFacts(app.store),
  });
  actions.register({
    name: "set_notice",
    description: "Put a finished notice in the notice box on this page, where the visitor can edit it. Refused if it has a number that isn't in website_get_notice_facts or promises that the air is safe.",
    effect: "write",
    inputSchema: {
      type: "object", additionalProperties: false, required: ["language", "text"],
      properties: { language: { type: "string", enum: ["en", "hi", "mr"] }, text: { type: "string", minLength: 20, maxLength: 1500 } },
    },
    execute: ({ language, text }) => {
      const problem = noticeProblem(text, noticeFacts(app.store));
      if (problem) return { ok: false, reason: problem };
      app.showNotice(language, text, true);
      return { ok: true };
    },
  });
}
