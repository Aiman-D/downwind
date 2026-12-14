import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createNeighbour } from "../packages/kit/server/neighbour.js";
import { localDb } from "../packages/kit/server/local-db.js";
import { newSigningKeys, verifyReceipt } from "../packages/dustline/receipts.js";

const load = (site, file) => JSON.parse(readFileSync(new URL(`../sites/${site}/${file}.json`, import.meta.url)));
const ORIGIN = "https://neighbour.test";
const NOW = Date.parse("2026-12-14T10:00:00Z");
const DATE = "2026-12-15";
const VISIT = "visit-0000000000000001";

async function start(site, env = {}) {
  const keys = await newSigningKeys();
  const handle = createNeighbour({ profile: load(site, "neighbour"), rules: load(site, "rules") });
  const world = { DB: localDb(), SIGNING_KEY: JSON.stringify(keys.privateKey), DEMO: "1", ...env };
  const call = async (method, path, body, { origin = ORIGIN, now = NOW, headers = {} } = {}) => {
    const response = await handle(new Request(ORIGIN + path, {
      method, headers: { ...(body ? { Origin: origin } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined,
    }), world, now);
    return { status: response.status, ...(await response.json()) };
  };
  return { call, keys, handle, world };
}
const ask = (extra) => ({ visit: VISIT, date: DATE, jobId: "dig", change: "shift", start: 11, caller: "https://downwind.test", ...extra });

test("a neighbour accepts, signs once, and shows the change only to that visitor", async () => {
  const { call, keys } = await start("tern-tower");
  const offer = await call("POST", "/api/consider", ask());
  assert.equal(offer.verdict, "accept");
  assert.equal(offer.say, "Yes. We can do basement digging from 11 am to 3 pm.");
  const first = await call("POST", "/api/commit", { visit: VISIT, offerId: offer.offerId, madeTo: "Khadi Lane School" });
  const again = await call("POST", "/api/commit", { visit: VISIT, offerId: offer.offerId, madeTo: "Someone else" });
  assert.deepEqual(again.receipt, first.receipt);
  assert.equal(await verifyReceipt(first.receipt, keys.publicKey), true);
  assert.equal(JSON.stringify(first.receipt).includes("Khadi"), false, "the receipt never repeats what the visitor typed");
  const mine = await call("GET", `/api/diary?visit=${VISIT}&date=${DATE}`);
  assert.equal(mine.diary.jobs[0].start, 11);
  assert.equal(mine.promises.length, 1);
  const theirs = await call("GET", `/api/diary?visit=visit-0000000000000002&date=${DATE}`);
  assert.equal(theirs.diary.jobs[0].start, 8);
  const other = await call("POST", "/api/consider", ask({ start: 12 }));
  assert.equal(other.verdict, "refuse");
});

test("private limits shape the answer and never appear in it", async () => {
  const { call } = await start("tern-tower");
  // 13 is the latest start, but five hours at the private cost is over the private limit.
  const offer = await call("POST", "/api/consider", ask({ start: 13 }));
  assert.equal(offer.verdict, "counter");
  assert.equal(offer.offer.change, "damp");
  assert.doesNotMatch(JSON.stringify(offer), /6500|26000|cost/i);
  const palm = await start("palm-row");
  const counter = await palm.call("POST", "/api/consider", ask({ jobId: "demolish" }));
  assert.equal(counter.verdict, "counter");
  assert.match(counter.say, /can't do wall demolition at 11 am, but we can damp/);
});

test("a person decides when the rules say so, and asking again gets their answer", async () => {
  const { call } = await start("mudflat-readymix");
  const request = ask({ jobId: "pour-load", change: "damp", start: undefined });
  const waiting = await call("POST", "/api/consider", request);
  assert.equal(waiting.verdict, "person");
  assert.equal((await call("POST", "/api/commit", { visit: VISIT, offerId: waiting.offerId })).status, 409);
  assert.equal((await call("GET", `/api/inbox?visit=${VISIT}`)).requests[0].caller, "https://downwind.test");
  assert.equal((await call("POST", "/api/answer", { visit: VISIT, offerId: waiting.offerId, answer: "yes" })).verdict, "accept");
  assert.equal((await call("POST", "/api/answer", { visit: VISIT, offerId: waiting.offerId, answer: "no" })).status, 409);
  const decided = await call("POST", "/api/consider", request);
  assert.equal(decided.verdict, "accept");
  assert.equal((await call("POST", "/api/commit", { visit: VISIT, offerId: decided.offerId })).receipt.promise.change, "damp");
});

test("two people confirming at once still make one promise", async () => {
  const { call } = await start("tern-tower");
  const a = await call("POST", "/api/consider", ask({ start: 11 }));
  const b = await call("POST", "/api/consider", ask({ start: 12 }));
  const results = await Promise.all([a, b, a, b].map((offer) => call("POST", "/api/commit", { visit: VISIT, offerId: offer.offerId })));
  const ids = new Set(results.filter((one) => one.receipt).map((one) => one.receipt.promise.id));
  assert.equal(ids.size, 1);
  assert.equal(results.filter((one) => one.status === 409).length, 2);
});

test("bad, foreign and late requests are refused without changing anything", async () => {
  const { call } = await start("tern-tower");
  assert.equal((await call("POST", "/api/consider", ask(), { origin: "https://evil.test" })).status, 403);
  for (const bad of [{ date: "2026-02-31" }, { date: 5 }, { jobId: "nope" }, { change: "stop" }, { start: 11.5 }, { start: 99 }, { visit: "short" }, { jobId: "x'; DROP TABLE offers" }]) {
    assert.equal((await call("POST", "/api/consider", ask(bad))).status, 400, JSON.stringify(bad));
  }
  assert.equal((await call("POST", "/api/consider", { ...ask(), caller: "x".repeat(5000) })).status, 413);
  assert.equal((await call("GET", "/api/nothing")).status, 404);
  assert.equal((await call("GET", "/api/offer?id=guess")).status, 404);
  const late = await call("POST", "/api/consider", ask(), { now: Date.parse("2026-12-15T01:00:00Z") });
  assert.match(late.say, /10 hours' notice/);
  assert.equal((await call("GET", `/api/inbox?visit=${VISIT}`)).requests.length, 1);
  const sunday = await call("GET", `/api/diary?visit=${VISIT}&date=2026-12-20`);
  assert.deepEqual(sunday.diary.jobs, []);
});

test("an offer cannot be confirmed once the work has started", async () => {
  const { call } = await start("tern-tower");
  const offer = await call("POST", "/api/consider", ask());
  const late = await call("POST", "/api/commit", { visit: VISIT, offerId: offer.offerId }, { now: Date.parse("2026-12-15T03:00:00Z") });
  assert.equal(late.status, 409);
});

test("a demo day can be replayed later, and old visits are cleared", async () => {
  const { call } = await start("tern-tower");
  const tooLate = Date.parse(`${ask().date}T01:00:00Z`);
  assert.equal((await call("POST", "/api/consider", ask(), { now: tooLate })).verdict, "refuse");
  const replay = await start("tern-tower", { DEMO_DAY: ask().date });
  assert.equal((await replay.call("POST", "/api/consider", ask(), { now: tooLate })).verdict, "accept");
  const january = Date.parse("2027-01-12T10:00:00Z");
  assert.equal((await call("POST", "/api/consider", ask(), { now: january })).verdict, "accept");
  await call("POST", "/api/consider", ask({ visit: "visit-0000000000000003" }), { now: january + 90_000_000 });
  assert.equal((await call("GET", `/api/inbox?visit=${VISIT}`)).requests.length, 0);
});

test("a real site keeps its inbox behind the owner's code and signs nothing without a key", async () => {
  const { call } = await start("tern-tower", { DEMO: undefined, OWNER_TOKEN: "correct horse", SIGNING_KEY: undefined });
  assert.equal((await call("GET", "/api/inbox")).status, 401);
  assert.equal((await call("GET", "/api/inbox", null, { headers: { Authorization: "Bearer wrong horse!" } })).status, 401);
  const offer = await call("POST", "/api/consider", ask());
  assert.equal((await call("GET", "/api/inbox", null, { headers: { Authorization: "Bearer correct horse" } })).requests.length, 1);
  assert.equal((await call("POST", "/api/commit", { offerId: offer.offerId })).status, 503);
  assert.equal((await call("GET", `/api/diary?date=${DATE}`)).diary.jobs[0].start, 8);
  const open = await start("tern-tower", { DEMO: undefined, OWNER_TOKEN: undefined });
  assert.equal((await open.call("GET", "/api/inbox", null, { headers: { Authorization: "Bearer undefined" } })).status, 401);
});

test("the public key is readable from anywhere and holds nothing private", async () => {
  const { handle, world } = await start("tern-tower");
  const response = await handle(new Request(`${ORIGIN}/api/key`), world, NOW);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "*");
  assert.deepEqual(Object.keys(await response.json()).sort(), ["crv", "kty", "x", "y"]);
});
