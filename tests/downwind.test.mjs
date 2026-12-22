import test from "node:test";
import assert from "node:assert/strict";
import { readDay } from "../sites/downwind/site/read-day.js";
import { plainRequest, whyBlocked } from "../sites/downwind/site/guard.js";
import { findPlace, leftOver, searchTries } from "../sites/downwind/site/place-search.js";

test("reads times from a plain sentence", () => {
  const cases = [
    ["Sports day Thursday, 200 kids on the east ground, 8 to 11", [["Sports day", 8, 11]]],
    ["Sports day 8 to 11, football practice 4-5pm", [["Sports day", 8, 11], ["Football practice", 16, 17]]],
    ["Assembly from 8:30 to 9:15 am. PE 2 to 3.", [["Assembly", 8, 10], ["PE", 14, 15]]],
    ["yoga 6-7 am and walking club 5 to 6", [["Yoga", 6, 7], ["Walking club", 17, 18]]],
    ["11 am to 1 pm picnic, can't be moved", [["Picnic", 11, 13]]],
    ["nothing planned", []],
    ["Room 101 is free", []],
  ];
  for (const [text, expected] of cases) {
    const found = readDay(text);
    assert.deepEqual(found.map((one) => [one.start, one.end]), expected.map((one) => one.slice(1)), text);
    assert.deepEqual(found.map((one) => one.label), expected.map((one) => one[0]), text);
  }
  assert.equal(readDay("11 am to 1 pm picnic, can't be moved")[0].fixed, true);
});

const ask = { date: "2026-12-15", jobId: "dig", label: "Basement digging", change: "shift", from: 8, start: 11, end: 15 };
const secrets = ["Khadi Lane School", "Sports day", "Football practice"];

test("reads the ways people really say it", () => {
  const read = (text) => readDay(text).map(({ label, start, end }) => [label, start, end]);
  assert.deepEqual(read("We're outside for recess from 10:00 to 11:00"), [["Recess", 10, 11]]);
  assert.deepEqual(read("Morning drill at 7 for two hours, cricket 4 to 6 pm"), [["Drill", 7, 9], ["Cricket", 16, 18]]);
  assert.deepEqual(read("Picnic on the lawn from 11 am till 2"), [["Picnic", 11, 14]]);
  assert.deepEqual(read("Annual day rehearsal on the ground, 1 to 5 in the afternoon"), [["Annual day rehearsal", 13, 17]]);
  assert.deepEqual(read("Football at 4 for an hour"), [["Football", 16, 17]]);
  assert.deepEqual(read("Swimming at 11 am for 3 hours"), [["Swimming", 11, 14]]);
});

test("a place search drops words until something matches, and looks up the dropped ones too", async () => {
  assert.deepEqual(searchTries("Kharghar Sector 12, Navi Mumbai"), ["Kharghar Sector 12", "Kharghar Sector", "Kharghar"]);
  assert.deepEqual(searchTries("  "), []);
  const asked = [];
  const get = async (url) => {
    const name = new URL(url).searchParams.get("name");
    asked.push(name);
    const known = { Nerul: { name: "Nerul", latitude: 15.5, longitude: 73.8, admin1: "Goa", country: "India" }, "Navi Mumbai": { name: "Navi Mumbai", latitude: 19.03, longitude: 73.02, admin1: "Maharashtra", country: "India" } };
    return { ok: true, json: async () => (known[name] ? { results: [known[name]] } : {}) };
  };
  const wanted = ["Nerul, Goa, India", "Navi Mumbai, Maharashtra, India"];
  for (const text of ["Nerul Navi Mumbai", "Nerul, Navi Mumbai", "Nerul Sector 6, Navi Mumbai"]) {
    const { exact, places } = await findPlace(text, get);
    assert.deepEqual([exact, places.map((one) => one.label)], [false, wanted], text);
  }
  assert.deepEqual((await findPlace("Seawoods Navi Mumbai", get)).places.map((one) => one.label), [wanted[1]]);
  assert.equal((await findPlace("Nerul", get)).exact, true);
  assert.equal(leftOver("Kharghar Sector 12", "Kharghar"), "Sector 12");
  assert.ok(asked.every((name) => name.length > 1));
  assert.deepEqual((await findPlace("zzqx", get)).places, []);
  await assert.rejects(findPlace("Nerul", async () => ({ ok: false })), /did not answer/);
});

test("the plain wording always passes the outgoing check", () => {
  assert.equal(whyBlocked(plainRequest(ask), ask, secrets), "");
  const damp = { ...ask, change: "damp", start: 8, end: 12 };
  assert.equal(whyBlocked(plainRequest(damp), damp, secrets), "");
  assert.equal(whyBlocked("Hello neighbours! On 2026-12-15, might basement digging (job dig) begin at 11 am, not 8 am?", ask, secrets), "");
});

test("a job id with hyphens is found whole", () => {
  const long = { ...ask, jobId: "digging-the-foundations", label: "Digging the foundations" };
  assert.equal(whyBlocked(plainRequest(long), long, secrets), "");
  assert.match(whyBlocked("On 2026-12-15, could digging (job digging) start at 11:00 instead of 8:00?", long, secrets), /job's id/);
});

test("a message has to hold what the neighbour needs", () => {
  for (const [text, missing] of [
    ['{"date":"2026-12-15","job_id":"dig","change":"shift"}', /start time/], ["On 2026-12-15, could basement digging start at 11:00?", /job's id/],
    ["Could job dig start at 11:00 instead of 8:00?", /date/],
  ]) assert.match(whyBlocked(text, ask, secrets), missing, text);
});

test("nothing about the people here gets out", () => {
  for (const leak of [
    "Could you start at 11? We have 200 children outside.", "Could you start at 11? Two pupils have asthma.", "Please start at 11 for Khadi Lane School.",
    "Please move it, it's our sports day.", "Start at 11? Call 98200 12345", "Start at 11? Write to a@b.in", "Could you start at 11? There are 43 of us.", "", "x".repeat(281),
  ]) assert.notEqual(whyBlocked(leak, ask, secrets), "", leak);
});

test("clock times are read the way people and models write them", async () => {
  const { hoursFrom } = await import("../packages/kit/template/words.js");
  const read = { "11:00": 11, 11: 11, "8:30": 8.5, "08:00:00": 8, "4 pm": 16, "12 am": 0, "12pm": 12, "24:00": 24 };
  for (const [text, hours] of Object.entries(read)) assert.equal(hoursFrom(text), hours, text);
  for (const text of ["", "soon", "25:00", "13 pm", "24:30", "9:75", undefined]) assert.ok(Number.isNaN(hoursFrom(text)), String(text));
});
