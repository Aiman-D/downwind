// Browser checks of all four sites in the installed Chrome: `npm run e2e`.
// Stop `npm run dev` first, since these use the same ports.
import assert from "node:assert/strict";
import { buildAll } from "../../scripts/build.mjs";
import { startSites } from "../../scripts/dev.mjs";
import { origins } from "../../scripts/sites.mjs";
import { openBrowser } from "../browser-lib.mjs";
import { heard, startStandIn } from "./stand-in-model.mjs";

const all = origins();
const results = [];
async function check(name, run) {
  try { await run(); results.push(`ok   ${name}`); }
  catch (error) { results.push(`FAIL ${name}\n     ${error.message.split("\n").join("\n     ")}`); }
}

/** Open Downwind and note every request that leaves it. */
async function openDownwind(options = {}) {
  const { browser, context, problems } = await openBrowser(options);
  const page = await context.newPage();
  const left = [];
  context.on("request", (request) => { const { origin } = new URL(request.url()); if (origin !== all.downwind && origin !== "null") left.push(request.url()); });
  await page.goto(all.downwind);
  await page.waitForFunction(() => document.documentElement.classList.contains("ready"));
  await page.waitForFunction(() => !/Connecting/.test(document.querySelector("#agents-status")?.textContent || ""), null, { timeout: 15_000 });
  return { browser, context, page, problems, left };
}

const cards = (page) => page.locator(".ask").evaluateAll((nodes) => Object.fromEntries(nodes.map((node) => [node.dataset.neighbour, node.className.replace("ask ", "")])));

/** Agree to every card as it appears, until each ask has an answer. */
async function agreeToAll(page, ids) {
  const shown = {};
  for (const until = Date.now() + 60_000; Date.now() < until;) {
    const card = page.locator(".ask.consent").first();
    if (await card.count()) {
      const id = await card.getAttribute("data-neighbour");
      shown[id] = { words: await card.locator("blockquote").innerText(), swapped: await card.locator("text=We replaced").count() > 0 };
      await card.locator("button.main").click();
    }
    const now = await cards(page);
    if (ids.every((id) => /offered|refused|waiting|failed/.test(now[id] || ""))) return { shown, now };
    await page.waitForTimeout(150);
  }
  throw new Error(`Not every neighbour answered: ${JSON.stringify(await cards(page))}`);
}

/** Confirm an offer in the neighbour's own window. */
async function confirm(context, page, id) {
  const [window] = await Promise.all([context.waitForEvent("page"), page.locator(`.ask[data-neighbour="${id}"] button.main`).click()]);
  await window.locator("button", { hasText: "Confirm this change" }).click();
  await page.locator(`.ask.promised[data-neighbour="${id}"]`).waitFor({ timeout: 15_000 });
}

async function withoutAi() {
  const sites = await startSites({ all, extra: { LLM_BASE_URL: undefined } });
  try {
    await check("Without AI: nothing is contacted before the visitor agrees, and only those upwind are asked", async () => {
      const { browser, context, page, problems, left } = await openDownwind();
      try {
        assert.match(await page.locator("#agents-status").innerText(), /No AI is switched on/);
        await page.waitForTimeout(500);
        assert.deepEqual(left, [], "Downwind contacted another site on load");
        await page.locator('button[data-focus="start"]').click();
        await page.locator(".ask.consent").first().waitFor();
        assert.deepEqual(left, [], "Downwind contacted a neighbour while the cards were open");
        const { shown, now } = await agreeToAll(page, ["tern-tower", "palm-row"]);
        assert.ok(Object.values(shown).every((one) => !one.swapped && /\(job \w+, change \w+\)/.test(one.words)));
        assert.deepEqual(Object.keys(now).sort(), ["palm-row", "tern-tower"]);
        assert.ok(!left.some((url) => url.startsWith(all["mudflat-readymix"])), "Mudflat was contacted though it isn't upwind");
        await confirm(context, page, "tern-tower");
        await confirm(context, page, "palm-row");
        assert.match(await page.locator("#headline").innerText(), /changed their days/);
        assert.match(await page.locator("#notice").inputValue(), /Tern Tower will start basement digging at 11 am instead of 8 am/);
        for (const language of ["hi", "mr"]) {
          await page.locator("#language").selectOption(language);
          assert.match(await page.locator("#notice").inputValue(), /Tern Tower/);
        }
        assert.deepEqual(problems, []);
      } finally { await browser.close(); }
    });

    await check("Without AI: a visitor who says no sends nothing", async () => {
      const { browser, page, problems, left } = await openDownwind();
      try {
        await page.locator('button[data-focus="start"]').click();
        await page.locator(".ask.consent").first().waitFor();
        while (await page.locator(".ask.consent").count()) await page.locator(".ask.consent button", { hasText: "Don't send" }).first().click();
        await page.waitForTimeout(800);
        assert.deepEqual(left, []);
        assert.deepEqual(Object.values(await cards(page)), ["declined", "declined"]);
        assert.deepEqual(problems, []);
      } finally { await browser.close(); }
    });

    await check("Without AI: a phone gets the whole page with nothing off the side", async () => {
      const { browser, page, problems } = await openDownwind({ phone: true });
      try {
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
        const order = await page.evaluate(() => ["#headline", "#map", "#strip", "#activities"].map((one) => document.querySelector(one).getBoundingClientRect().top));
        assert.deepEqual([...order].sort((a, b) => a - b), order, "headline, map, strip, then the day");
        assert.deepEqual(problems, []);
      } finally { await browser.close(); }
    });
  } finally { await sites.close(); }
}

async function withAi() {
  const model = await startStandIn();
  const sites = await startSites({ all, extra: { LLM_BASE_URL: model.url, LLM_MODEL: "stand-in", LLM_API_KEY: "test" } });
  try {
    await check("With AI: agents ask both neighbours, and a message that says too much is replaced", async () => {
      heard.length = 0;
      const { browser, context, page, problems, left } = await openDownwind();
      try {
        await page.locator('button[data-focus="start"]').click();
        const { shown, now } = await agreeToAll(page, ["tern-tower", "palm-row"]);
        assert.equal(now["tern-tower"], "offered");
        assert.equal(now["palm-row"], "offered");
        assert.equal(shown["tern-tower"].swapped, false);
        assert.equal(shown["palm-row"].swapped, true, "the leaky message was shown as written");
        assert.doesNotMatch(shown["palm-row"].words, /children|200/);
        // What the neighbours' own agents were given to read.
        const theirs = heard.filter((request) => request.tools?.some((tool) => tool.function.name === "website_consider_change"));
        assert.equal(theirs.length >= 2, true, "both neighbours' agents ran");
        const text = JSON.stringify(theirs);
        for (const secret of ["Khadi", "Sports day", "Football", "children", "200 "]) assert.ok(!text.includes(secret), `a neighbour's agent saw "${secret}"`);
        assert.ok(!left.some((url) => url.startsWith(all["mudflat-readymix"])), "Mudflat was contacted though it isn't upwind");
        // The neighbour got the visit id, and so wrote to this visitor's copy of its day.
        const visit = await page.evaluate(() => sessionStorage.getItem("downwind-visit"));
        const inbox = await (await fetch(`${all["tern-tower"]}/api/inbox?visit=${visit}`)).json();
        assert.equal(inbox.requests.length, 1);
        await confirm(context, page, "tern-tower");
        assert.deepEqual(problems, []);
      } finally { await browser.close(); }
    });

    await check("With AI: a neighbour who isn't upwind is never offered to the agents", async () => {
      heard.length = 0;
      const { browser, page } = await openDownwind();
      try {
        await page.locator('button[data-focus="start"]').click();
        await agreeToAll(page, ["tern-tower", "palm-row"]);
        const offered = new Set(heard.flatMap((request) => (request.tools || []).map((tool) => tool.function.name)));
        assert.ok(offered.has("tern_tower") && offered.has("palm_row"));
        assert.ok(!offered.has("mudflat_readymix"));
      } finally { await browser.close(); }
    });

    await check("With AI: the day can be typed in a sentence", async () => {
      const { browser, page, problems } = await openDownwind();
      try {
        await page.locator("#day-text").fill("Sports day 9 to 12, Football practice 3 to 4");
        await page.locator("#say button").click();
        await page.waitForFunction(() => document.querySelectorAll("#activities li").length === 2 && document.querySelector("#activities select").value === "9", null, { timeout: 15_000 })
          .catch(async () => { throw new Error(`The page says: ${await page.locator("#say-status").innerText()}`); });
        assert.deepEqual(await page.locator("#activities li").evaluateAll((rows) => rows.map((row) => [row.querySelector("input").value, ...[...row.querySelectorAll("select")].map((one) => one.value)])), [["Sports day", "9", "12"], ["Football practice", "15", "16"]]);
        assert.deepEqual(problems, []);
      } finally { await browser.close(); }
    });
    await check("With AI: a notice with a number that isn't in the facts is refused, and the fixed one is used", async () => {
      heard.length = 0;
      const { browser, page, problems } = await openDownwind();
      try {
        await page.evaluate(() => window.__nsweb.engine.runTurn("Write the notice for parents in Marathi."));
        const notice = await page.locator("#notice").inputValue();
        assert.match(notice, /Some dust will remain/);
        assert.doesNotMatch(notice, /200|safe/);
        assert.equal(await page.locator("#language").inputValue(), "mr");
        const refusal = JSON.stringify(heard).match(/number that isn't in the plan \(200\)/);
        assert.ok(refusal, "the first notice was not refused");
        assert.deepEqual(problems, []);
      } finally { await browser.close(); }
    });
  } finally { await sites.close(); await model.close(); }
}

buildAll(all);
await withoutAi();
await withAi();
console.log(results.join("\n"));
process.exitCode = results.some((line) => line.startsWith("FAIL")) ? 1 : 0;
