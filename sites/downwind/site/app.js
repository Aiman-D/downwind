// Downwind's page. It holds the day in a Store, draws it, and lets neighbours be asked with
// or without AI. The agents load last, and nothing depends on them.
import { AsksPanel } from "./asks.js";
import { page } from "./page.js";
import { Contact } from "./contact.js";
import { WindMap } from "./map.js";
import { LANGUAGES, noticeFacts, writeNotice } from "./notice.js";
import { readDay } from "./read-day.js";
import { Store, spot } from "./store.js";
import { DayStrip } from "./strip.js";
import { OWN, loadOwn } from "./own.js";
import { liveDay, localDate, savedDay } from "./weather.js";
import { clock, element, longDate } from "./words.js";

const at = (id) => document.getElementById(id);
const list = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const json = async (path) => (await fetch(new URL(path, import.meta.url))).json();

/** Once a neighbour has answered, or the visitor has said not to ask, agents leave it alone. */
const DONE = new Set(["offered", "waiting", "promised", "confirming", "refused", "declined"]);

class App {
  async start() {
    // The first-visit hint jumps to the requests and puts focus on the Ask button.
    document.querySelector(".try a")?.addEventListener("click", (event) => {
      const ask = document.querySelector('#asks [data-focus="start"]') || document.querySelector("#asks h2");
      if (!ask) return;
      event.preventDefault();
      ask.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      ask.focus({ preventScroll: true });
    });
    this.own = new URLSearchParams(location.search).has("own");
    const { place, neighbours, day } = this.own ? await this.ownPlace() : await this.demoPlace();
    if (!place) return;
    this.visit = this.newVisit();
    this.language = "en";
    this.store = new Store({ place, day, activities: place.activities, neighbours });
    if (this.own) this.store.addEventListener("change", () => this.keepOwn());
    this.contact = new Contact({ store: this.store, visit: this.visit, secrets: () => this.secrets(), askConsent: (info) => this.askConsent(info) });
    this.panel = new AsksPanel({ root: at("asks"), store: this.store, contact: this.contact, start: (asks) => this.startAsking(asks), usesAi: () => Boolean(this.agents?.ready) });
    this.map = new WindMap(at("map"), this.store);
    this.strip = new DayStrip(at("strip"), this.store);
    this.store.addEventListener("change", (event) => event.detail !== "hour" && this.draw());
    at("say").addEventListener("submit", (event) => this.say(event));
    at("saved").addEventListener("click", () => this.useSaved());
    at("live").addEventListener("click", () => this.useLive());
    at("add-activity").addEventListener("click", () => this.setActivities([...this.store.activities, { label: "Time outdoors", start: 9, end: 10, fixed: false }]));
    at("language").addEventListener("change", () => { this.language = at("language").value; this.notice = null; this.drawNotice(); });
    at("notice").addEventListener("input", () => { this.notice = at("notice").value; });
    at("copy").addEventListener("click", () => this.copyNotice());
    for (const [code, name] of Object.entries(LANGUAGES)) at("language").append(element("option", { value: code, lang: code }, name));
    this.draw();
    document.documentElement.classList.add("ready");
    import("./agents.js").then(({ Agents }) => Agents.start(this)).then((agents) => { this.agents = agents; this.panel.draw(); this.drawHow(); })
      .catch((error) => { console.error(error); at("agents-status").textContent = "The agents couldn't load. Everything else on this page still works."; });
  }

  /** A fresh copy of the demo neighbours for each visit, kept for this tab. */
  newVisit() {
    try {
      const saved = sessionStorage.getItem("downwind-visit");
      if (saved) return saved;
      const visit = crypto.randomUUID();
      sessionStorage.setItem("downwind-visit", visit);
      return visit;
    } catch { return crypto.randomUUID(); }
  }

  async demoPlace() {
    const [place, directory, day] = await Promise.all([json("data/place.json"), json("data/neighbours.json"), savedDay()]);
    return { place, day, neighbours: directory.map((one) => ({ ...one, at: spot(place.neighbours[one.id]) })) };
  }

  /** The visitor's own place, from this browser's storage, on tomorrow's forecast. */
  async ownPlace() {
    const saved = loadOwn();
    if (!saved) { location.replace("own.html"); return {}; }
    document.documentElement.classList.add("own");
    document.querySelector('nav a[href="own.html"]').setAttribute("aria-current", "page");
    const { place } = saved;
    at("headline").textContent = `Tomorrow at ${place.name}`;
    at("detail").textContent = "Getting tomorrow's forecast…";
    try {
      const day = await liveDay({ lat: place.lat, lon: place.lon, date: localDate(Math.round(place.lon / 15), 1) });
      return { place: { ...place, utcOffset: day.utcOffset }, day, neighbours: saved.neighbours.map(({ form, bearing, metres, ...one }) => ({ ...one, fictional: false, at: spot({ bearing, metres }) })) };
    } catch (error) {
      console.error(error);
      at("detail").replaceChildren("Tomorrow's forecast didn't load, so there's nothing to show yet. ", element("a", { href: "./?own" }, "Try again"), ".");
      return {};
    }
  }

  /** Keep the visitor's changes to their own activities. */
  keepOwn() {
    const saved = loadOwn();
    if (!saved) return;
    saved.place.activities = this.store.activities;
    localStorage.setItem(OWN, JSON.stringify(saved));
  }

  /** Every phrase that must never appear in a message to a neighbour. */
  secrets() {
    return [this.store.place.name, ...this.store.activities.map((one) => one.label)];
  }

  /** The requests still to make: the only neighbours an agent may contact. */
  openAsks() {
    const { store } = this;
    return store.view.asks.filter((ask) => !DONE.has(store.asks.get(ask.neighbour)?.status));
  }

  askConsent(info) { return this.panel.consent(info); }

  async startAsking(asks) {
    const { store } = this;
    // A neighbour with no site of its own gets a message the visitor sends themselves.
    for (const ask of asks.filter((one) => !store.neighbour(one.neighbour).url)) store.updateAsk(ask.neighbour, { ask, status: "writing", text: this.letter(ask) });
    const contactable = asks.filter((ask) => store.neighbour(ask.neighbour).url);
    // The agents know the demo neighbours. A visitor's own neighbours are asked directly.
    if (!this.own && this.agents?.ready) return this.agents.ask(contactable);
    return Promise.all(contactable.map((ask) => this.contact.ask(ask)));
  }

  /** A friendly message for a neighbour with no agent, for the visitor to send. */
  letter(ask) {
    const { store } = this;
    const job = ask.label.charAt(0).toLowerCase() + ask.label.slice(1);
    const change = ask.change === "damp" ? `keep the dust down with water during ${job}` : `start ${job} at ${clock(ask.start)} instead of ${clock(ask.from)}`;
    return `Hello from ${store.place.name}. On ${longDate(store.day.date)} the wind is forecast to carry dust from your ${job} towards us while people are outdoors. Could you ${change}? It would make a real difference to us. Thank you.`;
  }

  /** Check and set the activities, from the form, the sentence box or an agent. */
  setActivities(activities) {
    const good = activities.slice(0, 6).filter((one) => Number.isInteger(one.start) && Number.isInteger(one.end) && one.start >= 0 && one.end <= 24 && one.start < one.end)
      .map((one, index) => ({ id: one.id || `activity-${index}-${one.start}`, label: String(one.label || "Time outdoors").trim().slice(0, 40) || "Time outdoors", start: one.start, end: one.end, fixed: one.fixed !== false }))
      .sort((a, b) => a.start - b.start);
    if (good.length !== Math.min(activities.length, 6)) return { ok: false, reason: "An activity has to end after it starts, on the same day." };
    this.notice = null;
    this.store.set({ activities: good });
    const { view } = this.store;
    return { ok: true, activities: good.map(({ label, start, end }) => ({ label, start, end })), addedByNeighbours: Math.round(view.now), upwind: view.asks.map((ask) => this.store.neighbour(ask.neighbour).name) };
  }

  async say(event) {
    event.preventDefault();
    const text = at("day-text").value.trim();
    if (!text) return;
    const status = at("say-status");
    if (this.agents?.ready) {
      status.textContent = "Reading your day…";
      at("say").querySelector("button").disabled = true;
      const before = this.store.activities;
      try {
        const answer = await this.agents.turn(`Set the outdoor activities on this page with website_set_day, from this: ${text}`);
        // A small model may answer without setting anything. Then the page reads it, below.
        if (this.store.activities !== before || !readDay(text).length) { status.textContent = answer; at("day-text").value = ""; return; }
      } catch (error) { console.error(error); } finally { at("say").querySelector("button").disabled = false; }
    }
    const activities = readDay(text);
    if (!activities.length) { status.textContent = "I couldn't find any times in that. Try \"Sports day 8 to 11\"."; return; }
    this.setActivities(activities);
    at("day-text").value = "";
    status.textContent = `${this.agents?.ready ? "Your agent didn't set the day, so this page read it" : "Read without AI"}: ${list(activities.map((one) => `${one.label}, ${clock(one.start)} to ${clock(one.end)}`))}.`;
  }

  async useSaved() {
    this.notice = null;
    this.store.set({ day: await savedDay() });
    at("day-status").textContent = "";
  }

  async useLive() {
    const { place } = this.store;
    at("day-status").textContent = "Getting tomorrow's forecast…";
    try {
      const day = await liveDay({ lat: place.lat, lon: place.lon, date: localDate(place.utcOffset, 1) });
      this.notice = null;
      this.store.set({ day });
      at("day-status").textContent = "";
    } catch (error) {
      console.error(error);
      at("day-status").textContent = "Tomorrow's forecast didn't load. Your day hasn't changed. Try again in a minute.";
    }
  }

  /** The page's main sentence: what the wind means for this day. */
  headline() {
    const { store } = this;
    const { view } = store;
    const promised = [...store.asks].filter(([, entry]) => entry.status === "promised").map(([id]) => store.neighbour(id).name);
    const name = (ask) => store.neighbour(ask.neighbour).name;
    const about = (value) => (value < 1 ? "under 1" : Math.round(value));
    if (!store.activities.length) return ["When will people be outdoors?", "Add a time below to see whose dust is coming your way."];
    if (promised.length) {
      const cut = view.now ? Math.round((1 - view.left / view.now) * 100) : 0;
      return [`${list(promised)} changed ${promised.length > 1 ? "their days" : "its day"} for you.`, `Neighbours' dust while people are outdoors drops from about ${about(view.now)} to ${about(view.left)} µg/m³, a cut of ${cut}%. The other ${Math.round(view.background)} is already in the air.`];
    }
    if (view.worthAsking) {
      const worst = view.plans.at(-1).asks.slice(0, Math.max(1, view.pick));
      const first = store.activities.find((one) => view.before.some((dust) => dust.id === worst[0].neighbour && dust.hours.slice(one.start, one.end).some((value) => value > 1)));
      return [`${list(worst.map(name))} ${worst.length > 1 ? "are" : "is"} upwind of your ${first ? first.label.charAt(0).toLowerCase() + first.label.slice(1) : "day"}.`,
        `Neighbours would add about ${about(view.now)} µg/m³ of dust to the ${Math.round(view.background)} already in the air. ${view.pick === 1 ? "One favour" : `${["No", "One", "Two", "Three", "Four", "Five"][view.pick]} favours`} would clear most of it.`];
    }
    if (view.calm) return ["The air is too still to say who's upwind.", "In still air dust hangs near where it's made. Keep an eye on any work close by."];
    return ["Nobody's dust is heading your way.", `Neighbours add about ${about(view.now)} µg/m³ while people are outdoors. That isn't worth a favour.`];
  }

  draw() {
    const { store } = this;
    const [title, detail] = this.headline();
    at("headline").textContent = title;
    at("detail").textContent = detail;
    document.querySelector(".try").hidden = store.asks.size > 0;
    at("which-day").textContent = `${longDate(store.day.date)}, ${store.day.live ? "live forecast" : "a real day we saved"}${this.own ? `, at ${store.place.name}` : ""}`;
    at("saved").setAttribute("aria-pressed", String(!store.day.live));
    at("live").setAttribute("aria-pressed", String(store.day.live));
    this.drawActivities();
    this.drawMoves();
    this.drawNotice();
  }

  drawActivities() {
    const { store } = this;
    const hours = (from, to, chosen) => Array.from({ length: to - from + 1 }, (_, index) => element("option", { value: from + index, selected: from + index === chosen }, clock(from + index)));
    const change = (index, values) => {
      const next = store.activities.map((one, place) => (place === index ? { ...one, ...values } : one));
      const result = this.setActivities(next);
      at("say-status").textContent = result.ok ? "" : result.reason;
      if (!result.ok) this.drawActivities();
    };
    const focused = document.activeElement?.dataset?.focus;
    at("activities").replaceChildren(...store.activities.map((one, index) => element("li", {},
      element("input", { value: one.label, maxlength: 40, "aria-label": "What's on", "data-focus": `name-${index}`, onchange: (event) => change(index, { label: event.target.value }) }),
      element("span", { class: "times" },
        element("select", { "aria-label": `${one.label} starts`, "data-focus": `start-${index}`, onchange: (event) => { const start = Number(event.target.value); change(index, { start, end: Math.min(24, Math.max(one.end, start + 1)) }); } }, ...hours(0, 23, one.start)), " to ",
        element("select", { "aria-label": `${one.label} ends`, "data-focus": `end-${index}`, onchange: (event) => change(index, { end: Number(event.target.value) }) }, ...hours(one.start + 1, 24, one.end))),
      element("label", { class: "check" }, element("input", { type: "checkbox", checked: !one.fixed, "data-focus": `move-${index}`, onchange: (event) => change(index, { fixed: !event.target.checked }) }), "Could move"),
      element("button", { type: "button", class: "quiet", "aria-label": `Remove ${one.label}`, onclick: () => this.setActivities(store.activities.filter((_, place) => place !== index)) }, "Remove"))));
    if (focused) at("activities").querySelector(`[data-focus="${focused}"]`)?.focus();
    at("add-activity").hidden = store.activities.length >= 6;
  }

  /** "Ask yourself first": a move of your own that needs nobody's help. */
  drawMoves() {
    const { store } = this;
    const { moves } = store.view;
    at("moves").hidden = !moves.length || store.asks.size > 0;
    at("moves").replaceChildren(element("h2", {}, "Ask yourself first"), ...moves.map(({ activity, to }) => element("div", { class: "move" },
      element("p", {}, `${activity.label} could start at ${clock(to.start)} instead of ${clock(activity.start)}. Neighbours' dust would drop to about ${to.added < 1 ? "nothing" : `${Math.round(to.added)} µg/m³`}, and nobody else has to change.`),
      element("button", { type: "button", onclick: () => this.setActivities(store.activities.map((one) => (one.id === activity.id ? { ...one, start: to.start, end: to.end } : one))) }, `Move it to ${clock(to.start)}`))));
  }

  showNotice(language, text) {
    this.language = language;
    this.notice = text;
    this.drawNotice();
  }

  drawNotice() {
    at("language").value = this.language;
    at("notice").lang = this.language;
    at("notice").value = this.notice ?? writeNotice(noticeFacts(this.store), this.language);
  }

  async copyNotice() {
    try { await navigator.clipboard.writeText(at("notice").value); at("copy-status").textContent = "Copied."; }
    catch { at("notice").select(); at("copy-status").textContent = "Press Ctrl+C or ⌘C to copy."; }
  }

  drawHow() {
    at("agents-status").textContent = this.agents.ready ? "" : "No AI is switched on here. The map, the requests and the notice all work without it.";
    at("say-hint").textContent = this.agents.ready ? "Read by an agent. Messages go to the AI provider named in its settings." : "Read on this page without AI.";
  }
}

export const app = new App();
page.app = app;
await app.start();
