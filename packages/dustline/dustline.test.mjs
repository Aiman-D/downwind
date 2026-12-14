import test from "node:test";
import assert from "node:assert/strict";
import * as d from "./index.js";

const SUNNY = { sun: 500, cloud: 0 };
const close = (actual, expected, within) => assert.ok(Math.abs(actual - expected) <= within * expected, `${actual} is not within ${within * 100}% of ${expected}`);
const weather = (hour) => Array.from({ length: 24 }, (_, index) => ({ speed: 2, from: 90, ...SUNNY, ...(typeof hour === "function" ? hour(index) : hour) }));

test("a wind from the east reaches places to the west only", () => {
  const source = { x: 0, y: 0 };
  const hour = { speed: 3, from: 90, ...SUNNY };
  assert.ok(d.reach(source, { x: -400, y: 0 }, hour).upwind);
  assert.equal(d.reach(source, { x: 400, y: 0 }, hour).share, 0);
  assert.equal(d.reach(source, { x: 0, y: 900 }, hour).upwind, false);
});

test("bearings and direction names follow the compass", () => {
  assert.equal(d.bearing({ x: 0, y: 0 }, { x: 0, y: 10 }), 0);
  assert.equal(d.bearing({ x: 0, y: 0 }, { x: 10, y: 0 }), 90);
  assert.equal(d.angleBetween(350, 10), 20);
  assert.equal(d.compassName(44), "north-east");
  assert.equal(d.compassName(359), "north");
});

test("a kilometre north by latitude is a kilometre on the grid", () => {
  const place = d.toLocal({ lat: 19, lon: 73 }, { lat: 19 + 1 / 111.32, lon: 73 });
  close(place.y, 1000, 0.001);
  assert.ok(Math.abs(place.x) < 1e-6);
});

test("the plume carries all the dust that was released", () => {
  // Add up concentration × wind speed over a slice through the plume, above ground only.
  const { y, z } = d.spread("D", 800);
  let flux = 0;
  const step = 4;
  for (let across = -6 * y; across < 6 * y; across += step) {
    for (let up = step / 2; up < 6 * z; up += step) {
      flux += d.groundLevel({ q: 5, speed: 3, sigmaY: y, sigmaZ: z, crosswind: across })
        * Math.exp(-(up ** 2) / (2 * z ** 2)) * 3 * step * step;
    }
  }
  close(flux, 5, 0.01);
});

test("matches a hand-worked example and an independent set of curves", () => {
  // 3 g/s, 3 km away, 7 m/s, neutral air. By hand: 3 / (pi × 7 × 190 × 65) = 1.1e-5.
  close(d.groundLevel({ q: 3, speed: 7, sigmaY: 190, sigmaZ: 65 }), 1.1e-5, 0.02);
  // Martin (1976): sigma-y = 68 x^0.894, sigma-z = 44.5 x^0.516 - 13, with x in km.
  const martin = { y: 68 * 3 ** 0.894, z: 44.5 * 3 ** 0.516 - 13 };
  const ours = d.spread("D", 3000, "open");
  close(ours.y, martin.y, 0.25);
  close(ours.z, martin.z, 0.25);
});

test("dust thins with distance, and a light wind spreads it wider", () => {
  const hour = { speed: 2, from: 90, ...SUNNY };
  const shares = [100, 200, 400, 800, 1600].map((x) => d.reach({ x: 0, y: 0 }, { x: -x, y: 0 }, hour).share);
  shares.slice(1).forEach((share, index) => assert.ok(share < shares[index]));
  const off = { x: -400, y: 260 };
  const ratio = (speed) => d.reach({ x: 0, y: 0 }, off, { ...hour, speed, sun: 100 }).share / d.reach({ x: 0, y: 0 }, { x: -400, y: 0 }, { ...hour, speed, sun: 100 }).share;
  assert.ok(ratio(1) > ratio(6));
});

test("nobody is upwind in still air", () => {
  const still = d.reach({ x: 0, y: 0 }, { x: -200, y: 0 }, { speed: 0.3, from: 90, ...SUNNY });
  assert.deepEqual(still, { share: 0, upwind: false, calm: true });
  assert.equal(d.reach({ x: 0, y: 0 }, { x: -200, y: 0 }, { speed: NaN, from: 90, ...SUNNY }).calm, true);
});

test("stability follows sun, cloud and wind", () => {
  assert.equal(d.stabilityClass({ speed: 1, sun: 950, cloud: 0 }), "A");
  assert.equal(d.stabilityClass({ speed: 7, sun: 500, cloud: 0 }), "D");
  assert.equal(d.stabilityClass({ speed: 2, sun: 0, cloud: 0 }), "F");
  assert.equal(d.stabilityClass({ speed: 2, sun: 0, cloud: 90 }), "E");
});

test("emission rates match the published factors", () => {
  // 0.22 short tons over 173.3 hours is 0.32 g/s. 18 t/h of cement at 0.310 lb/ton is 0.775 g/s.
  close(d.emissionRate({ kind: "building", size: 1 }), 0.32, 0.01);
  close(d.emissionRate({ kind: "batching", size: 18 }), 0.775, 0.01);
  close(d.emissionRate({ kind: "batching", size: 18, damped: true }), 0.0658, 0.01);
  assert.throws(() => d.emissionRate({ kind: "fireworks", size: 1 }));
});

const job = (extra) => ({ id: "dig", label: "Digging", kind: "earthworks", size: 1, start: 8, end: 11, damped: false, can: ["shift", "damp"], ...extra });
const neighbour = (id, x, y, jobs, open = [7, 19]) => ({ id, at: { x, y }, diary: d.readDiary({ version: 1, site: id, name: id, width: 60, open, jobs }) });

test("a diary from another site is checked and stripped", () => {
  const good = { version: 1, site: "a", name: "A", width: 10, open: [7, 19], jobs: [job({ secret: "x" })], extra: 1 };
  assert.equal("extra" in d.readDiary(good), false);
  assert.equal("secret" in d.readDiary(good).jobs[0], false);
  for (const bad of [null, [], { ...good, version: 2 }, { ...good, open: [19, 7] }, { ...good, jobs: [job({ kind: "x" })] },
    { ...good, jobs: [job({ start: 3 })] }, { ...good, jobs: [job(), job()] }, { ...good, jobs: [job({ size: 1e9 })] },
    { ...good, jobs: [job({ kind: "constructor" })] }, { ...good, name: "x".repeat(61) }]) {
    assert.throws(() => d.readDiary(bad), /cannot be used/);
  }
});

test("the fewest favours are exactly as good as trying every combination", () => {
  let seed = 7;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let round = 0; round < 60; round += 1) {
    const place = { x: 0, y: 0 };
    const sky = weather(() => ({ speed: 0.3 + random() * 5, from: random() * 360, sun: random() * 900, cloud: random() * 100 }));
    const around = ["a", "b", "c", "d"].map((id) => {
      const start = 7 + Math.floor(random() * 8);
      const can = [["shift", "damp"], ["shift"], ["damp"], []][Math.floor(random() * 4)];
      return neighbour(id, random() * 1600 - 800, random() * 1600 - 800, [job({ start, end: start + 1 + Math.floor(random() * 4), can })]);
    });
    const activities = [{ start: 8, end: 11 }];
    const links = d.windLinks({ place, neighbours: around, weather: sky });
    const result = d.fewestFavours({ neighbours: around, links, activities });
    const total = (list) => d.addedDust({ neighbours: list, links }).reduce((sum, one) => sum + d.average(activities[0], one.hours), 0);
    result.plans.forEach((plan, count) => {
      // Applying the plan for real leaves what the planner said it would.
      const changed = around.map((one) => {
        const ask = plan.asks.find((item) => item.neighbour === one.id);
        return ask ? { ...one, diary: d.applyChange(one.diary, ask) } : one;
      });
      assert.ok(Math.abs(total(changed) - plan.added) < 1e-6 * (1 + result.now));
      // No other set of `count` neighbours, each doing its own best ask, clears more.
      const all = result.plans.at(-1).asks;
      for (let mask = 0; mask < 2 ** all.length; mask += 1) {
        const set = all.filter((_, index) => mask & (1 << index));
        if (set.length !== count) continue;
        assert.ok(set.reduce((sum, ask) => sum + ask.clears, 0) <= plan.cleared + 1e-9);
      }
    });
  }
});

test("asks nobody when the dust is slight, downwind, or the neighbour must be left alone", () => {
  const place = { x: 0, y: 0 };
  const activities = [{ start: 8, end: 11 }];
  const run = (around, sky, avoid) => d.fewestFavours({ neighbours: around, activities, avoid, links: d.windLinks({ place, neighbours: around, weather: sky }) });
  const east = [neighbour("east", 400, 0, [job()])];
  assert.equal(run(east, weather({ from: 90 })).pick, 1);
  assert.equal(run(east, weather({ from: 270 })).pick, 0);
  assert.equal(run([neighbour("east", 400, 0, [job({ size: 0.01 })])], weather({ from: 90 })).pick, 0);
  assert.equal(run(east, weather({ from: 90 }), ["east"]).plans.length, 1);
});

test("suggests moving your own activity first, unless it is fixed or the air is worse", () => {
  const place = { x: 0, y: 0 };
  const around = [neighbour("east", 400, 0, [job({ start: 8, end: 11 })])];
  const links = d.windLinks({ place, neighbours: around, weather: weather({ from: 90 }) });
  const activity = { start: 8, end: 10 };
  const flat = Array(24).fill(60);
  assert.equal(d.moveYourself({ activity, neighbours: around, links, background: flat }).start, 11);
  assert.equal(d.moveYourself({ activity: { ...activity, fixed: true }, neighbours: around, links, background: flat }), null);
  const worseLater = flat.map((value, hour) => (hour >= 11 ? 400 : value));
  assert.equal(d.moveYourself({ activity, neighbours: around, links, background: worseLater }), null);
});

test("never moves anything into still air", () => {
  const place = { x: 0, y: 0 };
  const around = [neighbour("east", 400, 0, [job({ start: 8, end: 10, can: ["shift"] })], [8, 12])];
  const sky = weather((hour) => ({ from: 90, speed: hour >= 10 ? 0.2 : 2 }));
  const links = d.windLinks({ place, neighbours: around, weather: sky });
  const activities = [{ start: 8, end: 10 }, { start: 11, end: 12 }];
  // 10 to 12 would reach the second activity in still air, and 9 to 11 stays in the first.
  const { plans } = d.fewestFavours({ neighbours: around, links, activities });
  assert.equal(plans.at(-1).asks[0].start, 9);
  assert.equal(d.moveYourself({ activity: { start: 8, end: 10 }, neighbours: around, links, background: Array(24).fill(50) }), null);
});

test("a receipt fails when a word, the key or the signature changes", async () => {
  const keys = await d.newSigningKeys();
  const receipt = await d.signReceipt({ to: "school", start: 14, job: { id: "dig" } }, keys.privateKey);
  assert.equal(await d.verifyReceipt(receipt, keys.publicKey), true);
  assert.equal(await d.verifyReceipt({ ...receipt, promise: { job: { id: "dig" }, start: 14, to: "school" } }, keys.publicKey), true);
  assert.equal(await d.verifyReceipt({ ...receipt, promise: { ...receipt.promise, start: 15 } }, keys.publicKey), false);
  assert.equal(await d.verifyReceipt(receipt, (await d.newSigningKeys()).publicKey), false);
  assert.equal(await d.verifyReceipt({ ...receipt, signature: "nonsense" }, keys.publicKey), false);
  assert.equal("d" in keys.publicKey, false);
});
