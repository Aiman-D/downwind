// What Downwind's own agents can do on this page. Each one uses the same code as the
// buttons, so the chat and the page can't disagree.
import { app } from "./app.js";
import { noticeFacts, noticeProblem } from "./notice.js";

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
    description: "Set the outdoor activities on this page from what the visitor said. It replaces all of them, so include the ones to keep. Use whole hours from 0 to 24 and round outwards: 8:30 to 10:15 is 8 to 11. Set fixed to true unless the visitor says it could move. Do not include numbers of people or anything about health.",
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
              start: { type: "integer", minimum: 0, maximum: 23 }, end: { type: "integer", minimum: 1, maximum: 24 },
              fixed: { type: "boolean", description: "True when it can't move." },
            },
          },
        },
      },
    },
    execute: ({ activities }) => app.setActivities(activities.map((one) => ({ ...one, fixed: one.fixed !== false }))),
  });
  actions.register({
    name: "get_ask_list",
    description: "Read the requests to make, worked out from the wind: for each neighbour, its tool name and the exact words to send. Only these neighbours may be contacted today. Call it first.",
    effect: "read",
    inputSchema: NOTHING,
    execute: () => ({
      requests: app.openAsks().map((ask) => ({ tool: ask.neighbour.replace(/-/g, "_"), words: app.contact.words(ask) })),
      note: "Nobody else is upwind at the hours that matter, so nobody else may be contacted.",
    }),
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
