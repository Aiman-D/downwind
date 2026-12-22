// Set up "my own place": where it is and the dusty work around it. All of it is kept in
// this browser's storage and nowhere else.
import { readDiary } from "./dustline/diary.js";
import { JOBS } from "./dustline/emissions.js";
import { findPlace } from "./place-search.js";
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
/** What the visitor chose, in words, for as long as it matches the position. */
let where = "";

function setUp() {
  const saved = loadOwn();
  if (saved) {
    for (const name of ["name", "kind", "lat", "lon"]) form.elements[name].value = saved.place[name];
    neighbours = saved.neighbours.map((one) => ({ ...blank(), ...one.form }));
    where = saved.place.where || "";
    if (where) say(`Using ${where}.`); else document.getElementById("exact").open = true;
  } else neighbours = [blank()];
  document.getElementById("add-neighbour").addEventListener("click", () => { neighbours.push(blank()); draw(); });
  document.getElementById("here").addEventListener("click", here);
  document.getElementById("find").addEventListener("click", find);
  document.getElementById("area").addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); find(); } });
  for (const name of ["lat", "lon"]) form.elements[name].addEventListener("input", () => { where = ""; say(""); });
  document.getElementById("forget").addEventListener("click", () => { localStorage.removeItem(OWN); location.reload(); });
  form.addEventListener("submit", (event) => { event.preventDefault(); save(); });
  draw();
}

const say = (words) => { document.getElementById("here-status").textContent = words; };

function setPlace(lat, lon, words) {
  form.elements.lat.value = lat.toFixed(4);
  form.elements.lon.value = lon.toFixed(4);
  where = words;
  document.getElementById("found").replaceChildren();
  say(`Using ${words}.`);
}

function here() {
  if (!navigator.geolocation) { say("This browser can't tell where you are. Search for your area instead."); return; }
  say("Asking your browser…");
  navigator.geolocation.getCurrentPosition(({ coords }) => setPlace(coords.latitude, coords.longitude, "where you are now"),
    () => say("Your browser didn't share your location. Search for your area instead."), { timeout: 15_000 });
}

/** Look an area up by name. The visitor picks from the matches, since many places share one. */
async function find() {
  const text = document.getElementById("area").value.trim();
  const button = document.getElementById("find");
  if (!text) { say("Type a town or area first."); return; }
  document.getElementById("found").replaceChildren();
  say("Looking…");
  button.disabled = true;
  try {
    const { exact, places } = await findPlace(text);
    if (!places.length) { say(`Nothing found for "${text}". Try the town or a bigger area nearby, spelled in English.`); return; }
    say(`${exact ? "Which one is it?" : "No exact match. Is one of these right?"} The middle of your area is close enough, because the forecast covers several kilometres. If yours isn't here, try the nearest big town.`);
    document.getElementById("found").replaceChildren(...places.map((place) => element("li", {}, element("button", { type: "button", onclick: () => { setPlace(place.lat, place.lon, place.label); document.getElementById("area").focus(); } }, place.label))));
  } catch (error) {
    console.error(error);
    say("The place search didn't answer. Try again, or type the exact position.");
  } finally { button.disabled = false; }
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
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || !form.elements.lat.value || !form.elements.lon.value) problems.push("Say where your place is: find your town or area, or use where you are.");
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
    place: { name: form.elements.name.value.trim(), kind: form.elements.kind.value, lat, lon, where, fictional: false, activities: old?.place.activities || [{ id: "outdoors", label: "Time outdoors", start: 10, end: 12, fixed: false }] },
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
