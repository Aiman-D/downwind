import assert from "node:assert/strict";
import { mkdtempSync, cpSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

// The page's modules sit beside dustline/ once built, so lay them out the same way here.
const folder = mkdtempSync(path.join(os.tmpdir(), "downwind-store-"));
const root = new URL("../", import.meta.url).pathname;
cpSync(path.join(root, "packages/dustline"), path.join(folder, "dustline"), { recursive: true });
for (const file of ["store.js", "notice.js"]) cpSync(path.join(root, "sites/downwind/site", file), path.join(folder, file));
writeFileSync(path.join(folder, "package.json"), '{"type":"module"}');
const { Store, spot } = await import(pathToFileURL(path.join(folder, "store.js")));
const { noticeFacts, noticeProblem, writeNotice } = await import(pathToFileURL(path.join(folder, "notice.js")));

const read = (file) => JSON.parse(readFileSync(path.join(root, file), "utf8"));
const place = read("sites/downwind/site/data/place.json");
const saved = read("sites/downwind/site/data/saved-day.json");
const neighbours = ["tern-tower", "mudflat-readymix", "palm-row"].map((id) => {
  const { name, width, open, jobs } = read(`sites/${id}/neighbour.json`);
  return { id, name, at: spot(place.neighbours[id]), diary: { version: 1, site: id, name, width, open, jobs: jobs.map((job) => ({ damped: false, ...job })) } };
});
const make = () => new Store({ place, day: saved, activities: place.activities, neighbours });

test("the saved day needs two favours, from the two neighbours upwind of sports day", () => {
  const { view } = make();
  assert.equal(view.pick, 2);
  assert.deepEqual(view.asks.map((ask) => ask.neighbour).sort(), ["palm-row", "tern-tower"]);
  assert.ok(view.plans.every((plan, count) => !count || plan.added <= view.plans[count - 1].added));
});

test("an activity that can move is told about its better hour before anyone is asked", () => {
  const { view } = make();
  assert.deepEqual(view.moves.map((move) => move.activity.label), ["Football practice"]);
});

test("a refusal sends the plan looking for another way, and a promise lowers the dust", () => {
  const store = make();
  const first = store.view.asks[0];
  const same = () => store.view.asks.some((ask) => ask.neighbour === first.neighbour && ask.jobId === first.jobId);
  store.updateAsk(first.neighbour, { ask: first, status: "refused" });
  assert.ok(same(), "the plan waits for the visitor after a no");
  store.updateAsk(first.neighbour, { status: "refused", skip: true });
  assert.ok(!same());
  const other = make();
  const offer = { jobId: first.jobId, change: first.change, start: first.start };
  other.updateAsk(first.neighbour, { ask: first, status: "promised", offer, receipt: { promise: offer } });
  assert.ok(other.view.left < other.view.now);
});

test("what the answers add up to before confirming is what the page shows after", () => {
  const store = make();
  const offers = Object.fromEntries(store.view.asks.map(({ neighbour, jobId, change, start }) => [neighbour, { jobId, change, start }]));
  const together = store.wouldLeave(offers);
  for (const [id, offer] of Object.entries(offers)) assert.ok(store.wouldLeave({ [id]: offer }) > together, "each alone leaves more than both");
  for (const [id, offer] of Object.entries(offers)) {
    store.updateAsk(id, { ask: offer, status: "promised", offer, receipt: { promise: offer } });
  }
  assert.ok(Math.abs(store.view.left - together) < 1e-9);
});

test("a notice names midnight and a changed start the way people say them", () => {
  const facts = { place: "Test", kind: "school", date: "2026-12-15", activities: [{ label: "Fair", start: 20, end: 24 }], promises: [{ name: "Tern Tower", label: "Digging", change: "shift", from: 8, start: 11 }] };
  assert.match(writeNotice(facts, "en"), /Fair: 8 pm to midnight/);
  assert.match(writeNotice(facts, "mr"), /सकाळी 8 वाजण्याऐवजी सकाळी 11 वाजता सुरू होईल/);
  assert.match(writeNotice(facts, "hi"), /सुबह 8 बजे के बजाय सुबह 11 बजे शुरू होगा/);
  for (const language of ["en", "hi", "mr"]) assert.equal(noticeProblem(writeNotice(facts, language), facts), "");
  const day = { ...facts, activities: [{ label: "A", start: 8, end: 11 }, { label: "B", start: 11, end: 14 }] };
  assert.match(writeNotice(day, "hi"), /A: सुबह 8 से 11 बजे तक\n• B: सुबह 11 बजे से दोपहर 2 बजे तक/);
  assert.match(writeNotice(day, "mr"), /A: सकाळी 8 ते 11\n• B: सकाळी 11 ते दुपारी 2/);
});

test("a notice uses only facts, and an agent's notice with a new number is refused", () => {
  const store = make();
  const facts = noticeFacts(store);
  for (const language of ["en", "hi", "mr"]) {
    const text = writeNotice(facts, language);
    assert.equal(noticeProblem(text, facts), "", `${language}: ${text}`);
    assert.ok(text.includes("Khadi Lane School"));
  }
  assert.match(noticeProblem("Sports day is at 7 am for 200 children.", facts), /number/);
  assert.match(noticeProblem("Sports day: 8 to 11. The air is safe.", facts), /more than anyone can know/);
});
