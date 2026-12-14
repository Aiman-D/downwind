import test from "node:test";
import assert from "node:assert/strict";
import { readDay } from "../sites/downwind/site/read-day.js";
import { plainRequest, whyBlocked } from "../sites/downwind/site/guard.js";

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

test("the plain wording always passes the outgoing check", () => {
  assert.equal(whyBlocked(plainRequest(ask), ask, secrets), "");
  assert.equal(whyBlocked(plainRequest({ ...ask, change: "damp", start: 8, end: 12 }), ask, secrets), "");
  assert.equal(whyBlocked("Could basement digging on 15 December begin at 11 am, not 8 am?", ask, secrets), "");
});

test("nothing about the people here gets out", () => {
  for (const leak of [
    "Could you start at 11? We have 200 children outside.", "Could you start at 11? Two pupils have asthma.", "Please start at 11 for Khadi Lane School.",
    "Please move it, it's our sports day.", "Start at 11? Call 98200 12345", "Start at 11? Write to a@b.in", "Could you start at 11? There are 43 of us.", "", "x".repeat(281),
  ]) assert.notEqual(whyBlocked(leak, ask, secrets), "", leak);
});
