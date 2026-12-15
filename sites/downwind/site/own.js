// Set up "my own place": where it is and the dusty work around it. All of it is kept in
// this browser's storage and nowhere else.
import { readDiary } from "./dustline/diary.js";
import { JOBS } from "./dustline/emissions.js";
import { clock, element } from "./words.js";

export const OWN = "downwind-own";
const COMPASS = ["north", "north-north-east", "north-east", "east-north-east", "east", "east-south-east", "south-east", "south-south-east", "south", "south-south-west", "south-west", "west-south-west", "west", "west-north-west", "north-west", "north-north-west"];

/** The saved place, or null. */
export function loadOwn() {
  try { return JSON.parse(localStorage.getItem(OWN)); } catch { return null; }
}

const form = document.getElementById("own");

function blank() {
  return { name: "", kind: "earthworks", size: 0.5, start: 9, end: 13, width: 60, bearing: 90, metres: 300, url: "", read: null, note: "" };
}

let neighbours = [];

function setUp() {
  const saved = loadOwn();
  if (saved) {
    for (const name of ["name", "kind", "lat", "lon"]) form.elements[name].value = saved.place[name];
    neighbours = saved.neighbours.map((one) => ({ ...blank(), ...one.form }));
  } else neighbours = [blank()];
  document.getElementById("add-neighbour").addEventListener("click", () => { neighbours.push(blank()); draw(); });
  document.getElementById("here").addEventListener("click", here);
  document.getElementById("forget").addEventListener("click", () => { localStorage.removeItem(OWN); location.reload(); });
  form.addEventListener("submit", (event) => { event.preventDefault(); save(); });
  draw();
}

function here() {
  const status = document.getElementById("here-status");
  if (!navigator.geolocation) { status.textContent = "This browser can't tell where you are. Type it in instead."; return; }
  status.textContent = "Asking your browser…";
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    form.elements.lat.value = coords.latitude.toFixed(4);
    form.elements.lon.value = coords.longitude.toFixed(4);
    status.textContent = "";
  }, () => { status.textContent = "Your browser didn't share your location. Type it in instead."; }, { timeout: 15_000 });
}

/** Read a neighbour's public diary from its own site, after the visitor asks for it. */
async function readSite(index) {
  const one = neighbours[index];
  try {
    const base = new URL(one.url.trim());
    if (base.protocol !== "https:" && !/^(localhost|127\.0\.0\.1)$/.test(base.hostname)) throw new Error("The address needs to start with https://.");
    one.note = `Reading ${base.host}…`;
    draw();
    const manifest = await (await fetch(new URL("agent-manifest.json", base.origin + "/"), { signal: AbortSignal.timeout(10_000) })).json();
    const profile = await (await fetch(new URL("neighbour.json", base.origin + "/"), { signal: AbortSignal.timeout(10_000) })).json();
    const diary = readDiary({ version: 1, ...profile });
    const network = manifest.networks?.[0]?.name;
    if (!network || !manifest.actions?.agentTools?.includes("consider_change")) throw new Error("That site doesn't take dust requests.");
    Object.assign(one, { name: diary.name, url: base.origin, read: { network: `${base.origin}/${network}`, diary, what: String(profile.what || "") }, note: "" });
  } catch (error) {
    one.read = null;
    one.note = error.name === "TypeError" ? "That site could not be reached, or it doesn't let other sites read its day." : error.message;
  }
  draw();
}

function draw() {
  const hours = (from, to, chosen) => Array.from({ length: to - from + 1 }, (_, index) => element("option", { value: from + index, selected: from + index === chosen }, clock(from + index)));
  const set = (index, key) => (event) => { neighbours[index][key] = event.target.type === "number" || event.target.tagName === "SELECT" && key !== "kind" ? Number(event.target.value) : event.target.value; };
  document.getElementById("neighbours").replaceChildren(...neighbours.map((one, index) => element("fieldset", { class: "job" },
    element("legend", {}, one.name || `Neighbour ${index + 1}`),
    element("div", { class: "fields" },
      element("label", {}, "Name", element("input", { value: one.name, maxlength: 60, oninput: set(index, "name") })),
      element("label", {}, "Which way from you", element("select", { onchange: set(index, "bearing") }, ...COMPASS.map((name, step) => element("option", { value: step * 22.5, selected: Math.abs(one.bearing - step * 22.5) < 1 }, name)))),
      element("label", {}, "How far, in metres", element("input", { type: "number", min: 20, max: 5000, step: 10, value: one.metres, oninput: set(index, "metres") })),
      element("label", { class: "wide" }, "Their site's address, if they have one", element("span", { class: "row" },
        element("input", { type: "url", value: one.url, placeholder: "https://", oninput: set(index, "url") }),
        element("button", { type: "button", onclick: () => readSite(index) }, "Read their site"))),
      one.note ? element("p", { class: "wide hint", role: "status" }, one.note) : null,
      one.read ? element("p", { class: "wide" }, `Read from their site: ${one.read.diary.jobs.map((job) => `${job.label}, ${clock(job.start)} to ${clock(job.end)}`).join("; ") || "no dusty work"}.`) : null),
    one.read ? null : element("div", { class: "fields" },
      element("label", {}, "Kind of work", element("select", { onchange: (event) => { one.kind = event.target.value; draw(); } }, ...Object.entries(JOBS).map(([kind, about]) => element("option", { value: kind, selected: kind === one.kind }, about.label)))),
      element("label", {}, `How big, in ${JOBS[one.kind].per}`, element("input", { type: "number", min: 0, max: 1000, step: 0.1, value: one.size, oninput: set(index, "size") })),
      element("label", {}, "Usually starts", element("select", { onchange: set(index, "start") }, ...hours(0, 23, one.start))),
      element("label", {}, "And ends", element("select", { onchange: set(index, "end") }, ...hours(1, 24, one.end))),
      element("label", {}, "Width of their site, in metres", element("input", { type: "number", min: 0, max: 2000, step: 5, value: one.width, oninput: set(index, "width") }))),
    neighbours.length > 1 ? element("button", { type: "button", class: "quiet", onclick: () => { neighbours.splice(index, 1); draw(); } }, "Remove") : null)));
}

function save() {
  const lat = Number(form.elements.lat.value), lon = Number(form.elements.lon.value);
  const problems = [];
  if (!form.elements.name.value.trim()) problems.push("Give your place a name.");
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || !form.elements.lat.value || !form.elements.lon.value) problems.push("Add where your place is.");
  neighbours.forEach((one, index) => {
    if (!one.name.trim()) problems.push(`Neighbour ${index + 1} needs a name.`);
    if (!one.read && one.start >= one.end) problems.push(`${one.name || `Neighbour ${index + 1}`}: the work has to end after it starts.`);
  });
  document.getElementById("problems").replaceChildren(...problems.map((problem) => element("li", {}, problem)));
  if (problems.length) return;
  const old = loadOwn();
  const ids = new Set();
  const idFor = (name) => { let id = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "neighbour"; while (ids.has(id)) id += "-2"; ids.add(id); return id; };
  const saved = {
    place: { name: form.elements.name.value.trim(), kind: form.elements.kind.value, lat, lon, fictional: false, activities: old?.place.activities || [{ id: "outdoors", label: "Time outdoors", start: 10, end: 12, fixed: false }] },
    neighbours: neighbours.map((one) => {
      const id = idFor(one.name);
      const diary = one.read ? { ...one.read.diary, site: id } : { version: 1, site: id, name: one.name.trim(), width: one.width, open: [Math.min(6, one.start), Math.max(22, one.end)], jobs: [{ id: "work", label: JOBS[one.kind].label, kind: one.kind, size: one.size, start: one.start, end: one.end, damped: false, can: ["shift", "damp"] }] };
      return { id, name: one.name.trim(), what: one.read?.what || JOBS[one.kind].label, bearing: one.bearing, metres: one.metres, url: one.read ? one.url : "", network: one.read?.network || "", diary, form: one };
    }),
  };
  localStorage.setItem(OWN, JSON.stringify(saved));
  location.href = "./?own";
}

// Only the setup page has the form. The main page imports this file for loadOwn.
if (form) setUp();
