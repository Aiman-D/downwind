// The map: the neighbourhood, the wind moving over it, dust drifting from each job, and a
// line to every neighbour who is upwind this hour.
//
// Dust is drawn from the same plume the numbers come from. Each speck sets off from a site,
// drifts with the wind, and wanders sideways by as much as the plume spreads.

import { CALM_BELOW, blowsTowards, compassName } from "./dustline/wind.js";
import { spread, stabilityClass } from "./dustline/plume.js";
import { emissionRate } from "./dustline/emissions.js";
import { clock, element } from "./words.js";

const LAND = { width: 3600, height: 2400 };
const ART = 240;
const SPECKS = 1100;
const STREAKS = 260;
const SVG = "http://www.w3.org/2000/svg";
// Metres a speck drifts each second for 1 m/s of wind. Real time would look still.
const HURRY = 62;

/** The colour of the light over the map through the day. */
const LIGHT = [[0, "#5d6f9e"], [5, "#6b78a6"], [6, "#b9a7c4"], [7, "#f6cfc0"], [8.5, "#fff3e2"], [11, "#ffffff"], [15, "#fffaf0"], [17, "#ffdcae"], [18, "#f2ae9c"], [19, "#9a8dba"], [20.5, "#6676a6"], [24, "#5d6f9e"]];

function mix(a, b, t) {
  const part = (hex, at) => parseInt(hex.slice(at, at + 2), 16);
  return `rgb(${[1, 3, 5].map((at) => Math.round(part(a, at) + (part(b, at) - part(a, at)) * t)).join(" ")})`;
}
export function lightAt(hour) {
  const next = LIGHT.findIndex(([at]) => at > hour);
  if (next < 1) return LIGHT.at(-1)[1];
  const [from, to] = [LIGHT[next - 1], LIGHT[next]];
  return mix(from[1], to[1], (hour - from[0]) / (to[0] - from[0]));
}

const bell = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

export class WindMap {
  constructor(root, store) {
    this.root = root;
    this.store = store;
    this.still = matchMedia("(prefers-reduced-motion: reduce)");
    this.land = document.createElementNS(SVG, "svg");
    this.land.setAttribute("aria-hidden", "true");
    this.light = element("div", { class: "light" });
    this.canvas = element("canvas", { "aria-hidden": "true" });
    this.links = document.createElementNS(SVG, "svg");
    this.links.setAttribute("class", "links");
    this.links.setAttribute("aria-hidden", "true");
    this.labels = element("ul", { class: "labels" });
    this.rose = element("div", { class: "rose" });
    root.append(this.land, this.light, this.canvas, this.links, this.labels, this.rose);
    this.specks = [];
    this.streaks = [];
    new ResizeObserver(() => this.layout()).observe(root);
    store.addEventListener("change", (event) => (event.detail === "hour" ? this.draw() : this.layout()));
    this.still.addEventListener("change", () => this.layout());
    document.addEventListener("visibilitychange", () => this.run());
    this.layout();
  }

  /** Choose the part of the world to show: every site, with room for its drawing. */
  layout() {
    const { clientWidth: width, clientHeight: height } = this.root;
    if (!width || !height) return;
    const { store } = this;
    const spots = [{ x: 0, y: 0 }, ...store.neighbours.map((one) => one.at)];
    const reach = Math.max(260, ...spots.map((at) => Math.hypot(at.x, at.y)));
    this.art = store.place.fictional ? ART : reach * .3;
    const pad = this.art * .62;
    const west = Math.min(...spots.map((at) => at.x)) - pad, east = Math.max(...spots.map((at) => at.x)) + pad;
    const south = Math.min(...spots.map((at) => at.y)) - pad, north = Math.max(...spots.map((at) => at.y)) + pad * 1.15;
    this.scale = Math.min(width / (east - west), height / (north - south));
    this.centre = { x: (west + east) / 2, y: (south + north) / 2 };
    this.size = { width, height };
    const ratio = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = width * ratio;
    this.canvas.height = height * ratio;
    this.paint = this.canvas.getContext("2d");
    this.paint.setTransform(ratio, 0, 0, ratio, 0, 0);
    const span = { width: width / this.scale, height: height / this.scale };
    const box = `${this.centre.x - span.width / 2} ${-this.centre.y - span.height / 2} ${span.width} ${span.height}`;
    this.land.setAttribute("viewBox", box);
    this.links.setAttribute("viewBox", `0 0 ${width} ${height}`);
    this.drawLand(span);
    this.specks = [];
    this.streaks = Array.from({ length: Math.round(STREAKS * Math.min(1, (width * height) / 700_000)) }, () => ({ x: Math.random() * width, y: Math.random() * height, age: Math.random() * 3 }));
    this.draw();
  }

  /** Metres to pixels. */
  toScreen({ x, y }) {
    return { x: this.size.width / 2 + (x - this.centre.x) * this.scale, y: this.size.height / 2 - (y - this.centre.y) * this.scale };
  }

  drawLand(span) {
    const image = (href, x, y, width, height) => {
      const node = document.createElementNS(SVG, "image");
      for (const [name, value] of Object.entries({ href, x, y, width, height })) node.setAttribute(name, value);
      return node;
    };
    const art = (name, at) => image(new URL(`map/${name}.svg`, import.meta.url).href, at.x - this.art / 2, -at.y - this.art / 2, this.art, this.art);
    const nodes = [];
    if (this.store.place.fictional) nodes.push(image(new URL("map/land.svg", import.meta.url).href, -LAND.width / 2, -LAND.height / 2, LAND.width, LAND.height));
    else {
      // A real place gets distance rings, not a made-up map.
      const step = [50, 100, 250, 500, 1000, 2500].find((size) => Math.max(span.width, span.height) / size < 9) || 5000;
      for (let ring = 1; ring < 8; ring += 1) {
        const circle = document.createElementNS(SVG, "circle");
        for (const [name, value] of Object.entries({ r: ring * step, fill: "none", stroke: "#b9c9c3", "stroke-width": 1.5 / this.scale })) circle.setAttribute(name, value);
        const text = document.createElementNS(SVG, "text");
        for (const [name, value] of Object.entries({ x: 0, y: ring * step + 16 / this.scale, "font-size": 13 / this.scale, "text-anchor": "middle", fill: "#4c625b" })) text.setAttribute(name, value);
        text.textContent = ring * step >= 1000 ? `${(ring * step) / 1000} km` : `${ring * step} m`;
        nodes.push(circle, text);
      }
    }
    if (!this.store.place.fictional) {
      // A real place gets plain markers: each neighbour as wide as its site, and home.
      const dot = (at, radius, kind) => {
        const circle = document.createElementNS(SVG, "circle");
        for (const [name, value] of Object.entries({ cx: at.x, cy: -at.y, r: radius, class: kind })) circle.setAttribute(name, value);
        return circle;
      };
      const smallest = 9 / this.scale;
      this.land.replaceChildren(...nodes, ...this.store.neighbours.map((one) => dot(one.at, Math.max(smallest, one.diary.width / 2), "marker-site")), dot({ x: 0, y: 0 }, smallest * 1.3, "marker-home"));
      return;
    }
    const places = [...this.store.neighbours.map((one) => ({ name: one.art, at: one.at })), { name: "school", at: { x: 0, y: 0 } }];
    places.sort((a, b) => b.at.y - a.at.y);
    this.land.replaceChildren(...nodes, ...places.map((one) => art(one.name, one.at)));
  }

  /** Everything that depends on the hour: light, links, labels and how the air moves. */
  draw() {
    const { store } = this;
    const hour = store.day.hours[store.hour];
    const upwind = new Map(store.upwind().map((one) => [one.id, one]));
    this.light.style.backgroundColor = lightAt(store.hour + .5);
    this.root.classList.toggle("calm", hour.speed < CALM_BELOW);

    const towards = (blowsTowards(hour.from) * Math.PI) / 180;
    this.flow = { x: Math.sin(towards), y: -Math.cos(towards), speed: hour.speed, calm: hour.speed < CALM_BELOW };
    const stability = stabilityClass(hour);
    const grow = (x, width) => Math.hypot(spread(stability, Math.max(x, 30)).y, width / 4.3, x * Math.min(1, .5 / Math.max(hour.speed, .5)));
    this.sources = store.after().flatMap((neighbour) => neighbour.diary.jobs
      .filter((job) => store.hour >= job.start && store.hour < job.end)
      .map((job) => ({ at: neighbour.at, width: neighbour.diary.width, rate: emissionRate(job), grow })));
    this.specks = [];

    this.drawLinks(upwind);
    this.drawRose(hour);
    this.drawLabels(upwind);
    if (this.still.matches) this.drawStill();
    this.run();
  }

  drawLinks(upwind) {
    const home = this.toScreen({ x: 0, y: 0 });
    this.links.replaceChildren(...this.store.neighbours.filter((one) => upwind.has(one.id)).map((one) => {
      const from = this.toScreen(one.at);
      const bend = { x: (from.x + home.x) / 2 + (home.y - from.y) * .16, y: (from.y + home.y) / 2 - (home.x - from.x) * .16 };
      const { adds } = upwind.get(one.id);
      const path = document.createElementNS(SVG, "path");
      path.setAttribute("d", `M${from.x} ${from.y}Q${bend.x} ${bend.y} ${home.x} ${home.y}`);
      path.setAttribute("stroke-width", Math.min(12, 3 + adds * .4));
      path.setAttribute("class", `${adds >= 1 ? "dusty" : "clear"} ${this.store.asks.get(one.id)?.status || ""}`);
      return path;
    }));
  }

  drawLabels(upwind) {
    const { store } = this;
    const label = (at, name, text, kind) => {
      const spot = this.toScreen({ x: at.x, y: at.y + this.art * .5 });
      return element("li", { class: kind, style: `left:${spot.x}px;top:${spot.y}px` }, element("strong", {}, name), text ? element("span", {}, text) : null);
    };
    const jobNow = (neighbour) => neighbour.diary.jobs.find((job) => store.hour >= job.start && store.hour < job.end);
    const doing = store.activities.find((one) => store.hour >= one.start && store.hour < one.end);
    this.labels.replaceChildren(
      ...store.after().map((one) => {
        const link = upwind.get(one.id), job = jobNow(one);
        const text = this.flow.calm ? (job ? job.label : "Nothing dusty now")
          : !link ? (job ? `${job.label}, blowing away from you` : `Not upwind at ${clock(store.hour)}`)
          : link.adds >= 1 ? `${job?.label || "Dust"}: +${Math.round(link.adds)}\u00a0here` : job ? `${job.label}, little reaches you` : "Upwind, nothing dusty now";
        return label(one.at, one.name, text, link ? (link.adds >= 1 ? "upwind dusty" : "upwind") : "");
      }),
      label({ x: 0, y: 0 }, store.place.name, doing ? doing.label : "", "home"));
    // Keep every label inside the map, clear of the wind badge and of each other, whatever
    // the screen. The place's own label goes first, then the dusty ones; a label in the way
    // tries below its site, then further up or down.
    const badge = { left: this.rose.offsetLeft - 6, right: this.rose.offsetLeft + this.rose.offsetWidth + 6, top: this.rose.offsetTop - 6, bottom: this.rose.offsetTop + this.rose.offsetHeight + 6 };
    const rank = (node) => (node.classList.contains("home") ? 0 : node.classList.contains("dusty") ? 1 : node.classList.contains("upwind") ? 2 : 3);
    const placed = [badge];
    const overlap = (box) => placed.reduce((sum, other) => sum + Math.max(0, Math.min(box.right, other.right) - Math.max(box.left, other.left)) * Math.max(0, Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top)), 0);
    for (const node of [...this.labels.children].sort((a, b) => rank(a) - rank(b))) {
      const width = node.offsetWidth, height = node.offsetHeight;
      const inside = (x) => Math.min(this.size.width - width / 2 - 6, Math.max(width / 2 + 6, x));
      const above = parseFloat(node.style.top);
      const below = above + this.art * this.scale + height + 8;
      const box = ({ x, y }) => ({ left: x - width / 2 - 3, right: x + width / 2 + 3, top: y - height - 3, bottom: y + 3 });
      // Above the site, then below it, then right against the edge of another label or of
      // the map, nearest first, then the same a little to either side.
      const edges = [this.size.height - 6, height + 6, ...placed.flatMap((other) => [other.top - 3, other.bottom + height + 3])]
        .sort((a, b) => Math.abs(a - above) - Math.abs(b - above));
      const tries = [];
      for (const x of [0, -.6, .6, -1.1, 1.1].map((shift) => inside(parseFloat(node.style.left) + shift * width))) {
        for (const y of [above, below, ...edges]) tries.push({ x, y });
      }
      const fit = tries.filter(({ y }) => y - height >= 6 && y <= this.size.height - 6);
      const spot = fit.find((one) => !overlap(box(one))) ?? fit.sort((a, b) => overlap(box(a)) - overlap(box(b)))[0] ?? { x: inside(parseFloat(node.style.left)), y: above };
      const left = spot.x, bottom = spot.y;
      placed.push(box(spot));
      node.style.left = `${left}px`;
      node.style.top = `${bottom}px`;
    }
  }

  drawRose(hour) {
    const calm = hour.speed < CALM_BELOW;
    const arrow = element("span", { class: "arrow", style: `rotate:${blowsTowards(hour.from)}deg`, "aria-hidden": "true" }, "↑");
    this.rose.replaceChildren(calm ? element("span", { class: "arrow", "aria-hidden": "true" }, "○") : arrow,
      element("span", {}, element("strong", {}, clock(this.store.hour)), element("span", {}, calm ? "Still air. Nobody is upwind." : `Wind from the ${compassName(hour.from)}, ${hour.speed.toFixed(1)} m/s`)));
  }

  run() {
    cancelAnimationFrame(this.frame);
    if (this.still.matches || document.hidden) return;
    let last = performance.now();
    const step = (now) => {
      const seconds = Math.min(.05, (now - last) / 1000);
      last = now;
      this.move(seconds);
      this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  /** A new speck, from a site chosen by how much dust it makes. */
  speck(anywhere = false) {
    const total = this.sources.reduce((sum, one) => sum + one.rate, 0);
    if (!total) return null;
    let roll = Math.random() * total;
    const source = this.sources.find((one) => (roll -= one.rate) <= 0) || this.sources[0];
    const far = (Math.max(this.size.width, this.size.height) / this.scale) * .9;
    return { source, along: anywhere ? Math.random() ** 1.6 * far : 0, side: bell(), far: far * (.35 + Math.random() * .65), size: .8 + Math.random() * 1.3, start: (Math.random() - .5) * source.width * .6, behind: (Math.random() - .5) * source.width * .6 };
  }

  place(speck) {
    const { flow } = this;
    const at = this.toScreen(speck.source.at);
    const across = speck.side * speck.source.grow(speck.along, speck.source.width) + (flow.calm ? speck.start : 0);
    // Dust rises from all over a site, so specks don't start from one line.
    const along = speck.along + speck.behind;
    return { x: at.x + (flow.x * along - flow.y * across) * this.scale, y: at.y + (flow.y * along + flow.x * across) * this.scale };
  }

  move(seconds) {
    const { paint, size, flow } = this;
    paint.clearRect(0, 0, size.width, size.height);
    const speed = flow.calm ? 0 : flow.speed;

    // Wind, as short pale streaks whose length is its speed.
    paint.lineCap = "round";
    paint.lineWidth = 1.6;
    paint.strokeStyle = "rgb(255 255 255 / .75)";
    paint.beginPath();
    const length = 8 + speed * 11;
    for (const streak of this.streaks) {
      streak.age += seconds;
      streak.x += flow.x * speed * HURRY * .8 * seconds + (flow.calm ? Math.sin(streak.age * 2) * 5 * seconds : 0);
      streak.y += flow.y * speed * HURRY * .8 * seconds;
      if (streak.age > 4 || streak.x < -60 || streak.y < -60 || streak.x > size.width + 60 || streak.y > size.height + 60) {
        Object.assign(streak, { x: Math.random() * size.width, y: Math.random() * size.height, age: 0 });
      }
      if (flow.calm) continue;
      paint.moveTo(streak.x, streak.y);
      paint.lineTo(streak.x - flow.x * length, streak.y - flow.y * length);
    }
    paint.stroke();

    const rate = this.sources.reduce((sum, one) => sum + one.rate, 0);
    const want = Math.min(SPECKS, Math.round(260 + rate * 420)) * (rate ? 1 : 0);
    while (this.specks.length < want) this.specks.push(this.speck(true));
    this.specks.length = Math.min(this.specks.length, want);
    paint.fillStyle = "#8a5413";
    this.specks.forEach((speck, index) => {
      speck.along += (flow.calm ? 6 : speed * HURRY / this.scale * .55) * seconds;
      if (speck.along > (flow.calm ? 90 : speck.far)) this.specks[index] = this.speck();
      this.dot(speck);
    });
    paint.globalAlpha = 1;
  }

  dot(speck) {
    const { paint } = this;
    const at = this.place(speck);
    paint.globalAlpha = Math.max(.12, .85 * (1 - speck.along / speck.far));
    paint.beginPath();
    paint.arc(at.x, at.y, speck.size, 0, 7);
    paint.fill();
  }

  /** One frame without movement, for people who ask for less of it. */
  drawStill() {
    this.specks = [];
    this.move(0);
  }
}
