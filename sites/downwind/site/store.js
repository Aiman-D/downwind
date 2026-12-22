// Everything the page knows about the day, and what follows from it. Nothing here touches
// the page or the network, so tests can run it as it is.

import { WORTH_ASKING, addedDust, average, fewestFavours, moveYourself, windLinks } from "./dustline/planner.js";
import { applyChange } from "./dustline/diary.js";

const PLACE = { x: 0, y: 0 };

/** A neighbour's spot in metres from the place, from a compass bearing and a distance. */
export function spot({ bearing, metres }) {
  const angle = (bearing * Math.PI) / 180;
  return { x: Math.round(metres * Math.sin(angle)), y: Math.round(metres * Math.cos(angle)) };
}

export class Store extends EventTarget {
  constructor({ place, day, activities, neighbours }) {
    super();
    this.place = place;
    this.day = day;
    this.activities = activities;
    this.neighbours = neighbours;
    this.hour = null;
    this.forget();
    this.hour = this.firstHour();
  }

  /** Drop every request. Used whenever the day, the place or the activities change. */
  forget() {
    /** Requests by neighbour id: {ask, status, offer, receipt, checked, note, worded}. */
    this.asks = new Map();
    /** How many neighbours to ask, or null for the suggestion. */
    this.count = null;
  }

  changed(what = "all") {
    this.cache = null;
    this.dispatchEvent(new CustomEvent("change", { detail: what }));
  }

  set(values) {
    Object.assign(this, values);
    this.forget();
    if (values.day || values.place || values.activities) this.hour = this.firstHour();
    this.changed();
  }

  setHour(hour) {
    this.hour = hour;
    this.dispatchEvent(new CustomEvent("change", { detail: "hour" }));
  }

  setCount(count) {
    this.count = count;
    this.changed("asks");
  }

  updateAsk(id, values) {
    this.asks.set(id, { ...this.asks.get(id), ...values });
    this.changed("asks");
  }

  firstHour() {
    return this.activities[0]?.start ?? 9;
  }

  /** Neighbours with every promise so far applied to their day. */
  after() {
    return this.neighbours.map((neighbour) => {
      const ask = this.asks.get(neighbour.id);
      return ask?.status === "promised" ? { ...neighbour, diary: applyChange(neighbour.diary, ask.receipt.promise) } : neighbour;
    });
  }

  /** All the numbers the page shows. Worked out once per change. */
  get view() {
    if (this.cache) return this.cache;
    const { neighbours, activities } = this;
    const links = windLinks({ place: PLACE, neighbours, weather: this.day.hours });
    const no = [...this.asks].filter(([, ask]) => ask.status === "refused" && ask.skip).map(([id]) => id);
    const { now, plans, pick } = fewestFavours({ neighbours, links, activities, avoid: no });
    const before = addedDust({ neighbours, links });
    const after = addedDust({ neighbours: this.after(), links });
    const sum = (list) => Array.from({ length: 24 }, (_, hour) => list.reduce((total, one) => total + one.hours[hour], 0));
    const totals = { before: sum(before), after: sum(after) };
    const span = activities.reduce((total, one) => total + one.end - one.start, 0);
    const mean = (hours) => (span ? activities.reduce((total, one) => total + average(one, hours) * (one.end - one.start), 0) / span : 0);
    const count = Math.min(this.count ?? pick, plans.length - 1);
    this.cache = {
      links, before, after, totals, plans, pick, count, now, left: mean(totals.after), background: mean(this.day.background),
      asks: plans[count].asks,
      worthAsking: now >= WORTH_ASKING && plans.length > 1,
      calm: activities.some((one) => links[0]?.hours.slice(one.start, one.end).some((link) => link.calm)),
      moves: activities.map((activity) => ({ activity, to: moveYourself({ activity, neighbours: this.after(), links, background: this.day.background }) })).filter((one) => one.to),
    };
    return this.cache;
  }

  /** Average neighbours' dust during the activities if these changes, {neighbourId: change}, were made too. */
  wouldLeave(changes) {
    const changed = this.after().map((one) => (changes[one.id] ? { ...one, diary: applyChange(one.diary, changes[one.id]) } : one));
    const dust = addedDust({ neighbours: changed, links: this.view.links });
    let total = 0, span = 0;
    for (const activity of this.activities) {
      for (let hour = activity.start; hour < activity.end; hour += 1) { total += dust.reduce((sum, one) => sum + one.hours[hour], 0); span += 1; }
    }
    return span ? total / span : 0;
  }

  /** Who is upwind in one hour, dustiest first: [{id, share, adds}]. */
  upwind(hour = this.hour) {
    const { links, after } = this.view;
    return links.filter((link) => link.hours[hour].upwind)
      .map((link) => ({ id: link.id, share: link.hours[hour].share, adds: after.find((one) => one.id === link.id).hours[hour] }))
      .sort((a, b) => b.adds - a.adds);
  }

  neighbour(id) { return this.neighbours.find((one) => one.id === id); }
}
