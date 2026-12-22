// The day along the bottom of the map: each hour's wind, the dust already in the air, what
// the neighbours add to it, and when people are outdoors. Drag it, or use the arrow keys.

import { CALM_BELOW, blowsTowards, compassName } from "./dustline/wind.js";
import { clock, element } from "./words.js";

export class DayStrip {
  constructor(root, store) {
    this.root = root;
    this.store = store;
    this.range = element("input", { type: "range", min: 0, max: 23, step: 1, id: "hour", "aria-label": "Hour of the day" });
    this.range.addEventListener("input", () => { this.stop(); store.setHour(Number(this.range.value)); });
    this.play = element("button", { type: "button", class: "play" }, "Play the day");
    this.play.addEventListener("click", () => (this.timer ? this.stop() : this.start()));
    this.words = element("p", { class: "hour-words" });
    this.columns = element("div", { class: "columns", "aria-hidden": "true" });
    this.root.append(element("div", { class: "strip-top" }, this.words, this.play), element("div", { class: "strip-body" }, this.columns, this.range));
    store.addEventListener("change", (event) => (event.detail === "hour" ? this.point() : this.draw()));
    this.draw();
  }

  start() {
    this.play.textContent = "Pause";
    this.timer = setInterval(() => this.store.setHour((this.store.hour + 1) % 24), 900);
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
    this.play.textContent = "Play the day";
  }

  draw() {
    const { store } = this;
    const { totals } = store.view;
    const { hours, background } = store.day;
    const top = Math.max(...background.map((value, hour) => value + Math.max(totals.before[hour], totals.after[hour])), 60) * 1.04;
    const high = (value) => `height:${(value / top) * 100}%`;
    this.columns.replaceChildren(...hours.map((hour, index) => {
      const added = totals.after[index], cleared = Math.max(0, totals.before[index] - added);
      const out = store.activities.find((one) => index >= one.start && index < one.end);
      const next = Math.min(24, ...store.activities.map((one) => one.start).filter((start) => out && start > out.start));
      const calm = hour.speed < CALM_BELOW;
      return element("div", { class: `column ${out ? "out" : ""} ${out?.start === index ? "first" : ""} ${out?.end === index + 1 ? "last" : ""}` },
        element("span", { class: "wind", style: calm ? "" : `rotate:${blowsTowards(hour.from)}deg;scale:${Math.min(1.35, .7 + hour.speed * .2)}` }, calm ? "○" : "↑"),
        element("span", { class: "bars" },
          cleared > .5 ? element("i", { class: "cleared", style: high(cleared) }) : null,
          added > .5 ? element("i", { class: "added", style: high(added) }) : null,
          element("i", { class: "already", style: high(background[index]) })),
        out?.start === index ? element("span", { class: "what", style: `--room:${next - out.start}` }, out.label) : null,
        index % 3 === 0 ? element("span", { class: "time" }, clock(index)) : null);
    }));
    this.point();
  }

  point() {
    const { store } = this;
    const hour = store.day.hours[store.hour];
    const added = Math.round(store.view.totals.after[store.hour]);
    const already = Math.round(store.day.background[store.hour]);
    const wind = hour.speed < CALM_BELOW ? "still air, so dust stays near where it's made" : `wind from the ${compassName(hour.from)}`;
    this.words.replaceChildren(element("strong", {}, clock(store.hour)), `, ${wind}. ${already} µg/m³ of PM10 already in the air${added ? `, plus about ${added} from neighbours` : ""}.`);
    this.range.value = store.hour;
    this.range.setAttribute("aria-valuetext", this.words.textContent);
    [...this.columns.children].forEach((column, index) => column.classList.toggle("now", index === store.hour));
  }
}
