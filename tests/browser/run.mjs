// Browser checks of all four sites in the installed Chrome: `npm run e2e`.
// Stop `npm run dev` first, since these use the same ports.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildAll } from "../../scripts/build.mjs";
import { startSites } from "../../scripts/dev.mjs";
import { LOCAL_KIT, origins } from "../../scripts/sites.mjs";
import { fakeForecast } from "./forecast.mjs";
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
        const together = (await page.locator(".together").innerText()).match(/from about (\d+) to (\d+|under 1) /);
        assert.ok(together, "the answers aren't added up");
        assert.equal(await page.locator(".try").isVisible(), false, "the first-visit hint should go once it's been followed");
        assert.ok(!left.some((url) => url.startsWith(all["mudflat-readymix"])), "Mudflat was contacted though it isn't upwind");
        await confirm(context, page, "tern-tower");
        await confirm(context, page, "palm-row");
        assert.match(await page.locator("#headline").innerText(), /changed their days/);
        assert.ok((await page.locator("#detail").innerText()).includes(`from about ${together[1]} to ${together[2]} µg/m³`), "the result differs from what the cards said it would be");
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
        const crowded = [];
        for (let hour = 0; hour < 24; hour += 1) {
          await page.locator("#hour").fill(String(hour));
          const clashes = await page.evaluate(() => {
            const boxes = [...document.querySelectorAll(".labels li, .rose")].map((node) => node.getBoundingClientRect());
            return boxes.filter((a, i) => boxes.slice(i + 1).some((b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)).length;
          });
          if (clashes) crowded.push(hour);
        }
        assert.deepEqual(crowded, [], "map labels overlap at these hours");
        assert.deepEqual(problems, []);
      } finally { await browser.close(); }
    });

    await check("Keyboard only: the map comes before the day, consent cards take turns, and news is spoken", async () => {
      const { browser, page, problems } = await openDownwind();
      try {
        const reached = [];
        for (let press = 0; press < 10; press += 1) {
          await page.keyboard.press("Tab");
          reached.push(await page.evaluate(() => document.activeElement.id || document.activeElement.textContent.trim()));
        }
        assert.ok(reached.indexOf("hour") >= 0 && reached.indexOf("hour") < reached.indexOf("saved"), `focus order: ${reached.join(", ")}`);
        await page.locator('button[data-focus="start"]').focus();
        await page.keyboard.press("Enter");
        await page.locator(".ask.consent").nth(1).waitFor();
        const focused = () => page.evaluate(() => document.activeElement.closest(".ask")?.dataset.neighbour);
        assert.equal(await focused(), "tern-tower", "the first card should have focus");
        await page.keyboard.press("Tab");
        await page.keyboard.press("Enter");
        await page.waitForFunction(() => document.activeElement.closest(".ask")?.dataset.neighbour === "palm-row");
        await page.waitForFunction(() => /Tern Tower said yes/.test(document.querySelector("#asks + [role=status]").textContent));
        assert.equal(await page.locator("#agent-app .ns-input").getAttribute("aria-label"), "Ask Downwind's agents");
        assert.deepEqual(problems, []);
      } finally { await browser.close(); }
    });

    await check("Proof page: the profile's seven checks pass live, and nothing reaches the neighbour before consent", async () => {
      const { browser, context, problems } = await openBrowser();
      try {
        const page = await context.newPage();
        const neighbour = new URL(all["tern-tower"]).origin;
        const early = [];
        page.on("request", (request) => { if (request.url().startsWith(neighbour) && !page.agreed) early.push(request.url()); });
        await page.goto(`${all.downwind}/proof.html`);
        await page.locator("#run").click();
        await page.locator("#card:not([hidden])").waitFor({ timeout: 30_000 });
        assert.deepEqual(early, [], "the Proof page contacted Tern Tower before consent");
        page.agreed = true;
        await page.locator("#card-yes").click();
        await page.waitForFunction(() => /passed|failed|couldn't/.test(document.querySelector("#summary").textContent), null, { timeout: 90_000 });
        assert.match(await page.locator("#summary").innerText(), /^All 7 checks passed/);
        assert.equal(await page.locator(".check-item.failed").count(), 0);
        assert.deepEqual(problems, []);
      } finally { await browser.close(); }
    });
  } finally { await sites.close(); }
}

/** Make a site with the kit page, and run it the way Cloudflare would, on this computer. */
async function kitSite(context) {
  const page = await context.newPage();
  await page.goto(`${all.downwind}/kit.html`);
  await page.locator('[name="noticeHours"]').fill("0");
  const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#download").click()]);
  const folder = mkdtempSync(path.join(os.tmpdir(), "downwind-kit-site-"));
  await download.saveAs(path.join(folder, "site.zip"));
  await page.close();
  execFileSync("unzip", ["-q", "site.zip"], { cwd: folder });
  const site = path.join(folder, "creekside-builders");
  const wrangler = path.join(process.cwd(), "node_modules/.bin/wrangler");
  const key = execFileSync(process.execPath, ["packages/kit/make-key.mjs"], { cwd: site, encoding: "utf8" });
  writeFileSync(path.join(site, ".dev.vars"), `SIGNING_KEY=${key}\nOWNER_TOKEN=test-code\n`);
  execFileSync(wrangler, ["d1", "execute", "creekside-builders-diary", "--local", "--file", "packages/kit/server/schema.sql"], { cwd: site, stdio: "ignore" });
  const { port, hostname } = new URL(LOCAL_KIT);
  const server = spawn(wrangler, ["dev", "--port", port, "--ip", hostname], { cwd: site, stdio: "ignore" });
  for (let tries = 0; tries < 120; tries += 1) {
    if (await fetch(`${LOCAL_KIT}/agent-manifest.json`).then((reply) => reply.ok, () => false)) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return { close: () => { server.kill(); rmSync(folder, { recursive: true, force: true }); } };
}

async function ownPlace() {
  const sites = await startSites({ all, only: ["downwind"], extra: { LLM_BASE_URL: undefined } });
  const { browser, context, problems } = await openBrowser();
  const kit = await kitSite(context);
  try {
    await check("Kit and own place: a site made with the kit is read, asked and confirmed, and a neighbour without one gets a message", async () => {
      const asked = await fakeForecast(context);
      const page = await context.newPage();
      await page.goto(`${all.downwind}/own.html`);
      await page.locator("[name=name]").fill("Sunrise Primary School");
      await page.locator("#area").fill("Kharghar Sector 12");
      await page.locator("#area").press("Enter");
      await page.locator("#found button", { hasText: "Kharghar, Raigad, Maharashtra, India" }).click();
      assert.match(await page.locator("#here-status").innerText(), /^Using Kharghar, Raigad, Maharashtra, India\.$/);
      assert.equal(await page.locator("[name=lat]").inputValue(), "19.0498");
      const first = page.locator("fieldset.job").nth(0);
      await first.locator("input").first().fill("Creekside");
      await first.locator("select").first().selectOption({ label: "north-east" });
      await first.locator("input[type=number]").first().fill("400");
      await first.locator("input[type=url]").fill(LOCAL_KIT);
      await first.locator("button", { hasText: "Read their site" }).click();
      await first.locator("text=Read from their site").waitFor();
      await page.locator("#add-neighbour").click();
      const second = page.locator("fieldset.job").nth(1);
      await second.locator("input").first().fill("Gupta Stone Crushing");
      await second.locator("select").first().selectOption({ label: "east" });
      await second.locator("input[type=number]").first().fill("300");
      await page.locator("button[type=submit]").click();
      await page.waitForURL(/\?own/);
      await page.waitForFunction(() => document.documentElement.classList.contains("ready"));
      await page.locator("input[name=count]").last().check();
      await page.locator('button[data-focus="start"]').click();
      const kitCard = page.locator('.ask[data-neighbour="creekside-builders"]');
      await kitCard.locator("button", { hasText: "Send it" }).click({ timeout: 10_000 })
        .catch(async () => { throw new Error(`The requests said: ${await page.locator("#asks").innerText()}`); });
      await kitCard.locator("button", { hasText: "Confirm with" }).waitFor({ timeout: 15_000 });
      const [window] = await Promise.all([context.waitForEvent("page"), kitCard.locator("button.main").click()]);
      await window.locator("button", { hasText: "Confirm this change" }).click();
      await kitCard.locator("text=the signature checks out").waitFor({ timeout: 15_000 });
      const byHand = page.locator('.ask[data-neighbour="gupta-stone-crushing"]');
      assert.match(await byHand.locator("textarea").inputValue(), /^Hello from Sunrise Primary School\./);
      await byHand.locator("button", { hasText: "They agreed" }).click();
      await byHand.locator("button", { hasText: "Yes" }).click();
      assert.match(await byHand.innerText(), /You noted that it was kept/);
      const notice = await page.locator("#notice").inputValue();
      assert.match(notice, /Creekside Builders will/);
      assert.match(notice, /Gupta Stone Crushing will/);
      assert.match(notice, /^Sunrise Primary School, /);
      assert.ok(asked.some((url) => url.includes("latitude=19.05&longitude=73.07")), "the forecast is for the area found, rounded");
      assert.ok(!asked.some((url) => /Sunrise/i.test(url)), "the place's name went to the forecast service");
      assert.deepEqual(problems, []);
    });
  } finally { kit.close(); await browser.close(); await sites.close(); }
}

/** The deployment judges see: no model of the site's own, so each visitor brings a key. */
async function ownKey() {
  const build = (env) => execFileSync(process.execPath, ["scripts/build.mjs"], { env: { ...process.env, ...env }, stdio: "ignore" });
  build({ SITE_MODEL: "off" });
  const model = await startStandIn();
  const sites = await startSites({ all, extra: { LLM_BASE_URL: undefined } });
  try {
    await check("Own key: the settings ask for one, the agents use it, and it goes only to the visitor's provider", async () => {
      const KEY = "sk-visitor-check-7f3a";
      const { browser, context, page, problems } = await openDownwind();
      const carried = new Set();
      const missing = [];
      context.on("requestfinished", async (request) => { if ((await request.response())?.status() === 404) missing.push(request.url()); });
      context.on("request", (request) => { if ((JSON.stringify(request.headers()) + (request.postData() || "")).includes(KEY)) carried.add(new URL(request.url()).origin); });
      try {
        assert.match(await page.locator("#agents-status").innerText(), /No AI is switched on here/);
        const router = await fetch(`${all.downwind}/agent-manifest.json`).then((reply) => reply.json()).then((manifest) => manifest.llm_router);
        assert.equal(router.publisher_funded, undefined, `the build still offers the site's model: ${JSON.stringify(router)}`);
        await page.evaluate(() => document.querySelectorAll("#agent-app details").forEach((details) => { details.open = true; }));
        const settings = page.locator("#agent-app details", { has: page.locator("summary", { hasText: "AI model settings" }) });
        assert.match(await settings.innerText(), /In use: no key yet/);
        await page.getByRole("textbox", { name: "API key" }).fill(KEY);
        await page.getByRole("textbox", { name: "Provider URL (optional)" }).fill(model.url);
        await page.getByRole("combobox", { name: "Model (optional)" }).fill("stand-in");
        await page.getByRole("button", { name: "Save and start" }).click();
        await page.waitForFunction(() => /Tell me when people will be outdoors/.test(document.querySelector("#ns-msgs .ns-msg.bot")?.textContent));
        const before = heard.length;
        await page.locator('button[data-focus="start"]').click();
        await agreeToAll(page, ["tern-tower", "palm-row"]);
        await page.locator('.ask[data-neighbour="tern-tower"] button', { hasText: "Confirm with" }).waitFor({ timeout: 20_000 });
        assert.ok(heard.length > before, "the agents didn't use the visitor's model");
        assert.ok(heard.slice(before).every((request) => request.authorization === `Bearer ${KEY}`));
        assert.deepEqual([...carried], [new URL(model.url).origin], "the key went somewhere other than the visitor's provider");
        // The runtime asks a new provider for agent-manifest.json, to see if it is a demo
        // router. A real provider answers 404 too, and the browser logs it.
        assert.deepEqual(problems.filter((problem) => !/Failed to load resource: .* 404/.test(problem)), []);
        assert.deepEqual(missing, [`${model.url.replace(/\/v1$/, "")}/agent-manifest.json`]);
      } finally { await browser.close(); }
    });

    await check("Own key: with no model of the site's own, the Proof page still passes all seven checks", async () => {
      const { browser, context, problems } = await openBrowser();
      try {
        const page = await context.newPage();
        await page.goto(`${all.downwind}/proof.html`);
        await page.locator("#run").click();
        await page.locator("#card:not([hidden])").waitFor({ timeout: 30_000 });
        await page.locator("#card-yes").click();
        await page.waitForFunction(() => /passed|failed|couldn't/.test(document.querySelector("#summary").textContent), null, { timeout: 90_000 });
        const said = await page.locator("#summary").innerText();
        assert.equal(said, "All 7 checks passed.", `${said} ${await page.locator(".check-item.failed, .check-item.note").allInnerTexts()}`);
        assert.deepEqual(problems, []);
      } finally { await browser.close(); }
    });
  } finally {
    await sites.close();
    await model.close();
    build({});
  }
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
await ownPlace();
await ownKey();
await withAi();
console.log(results.join("\n"));
process.exitCode = results.some((line) => line.startsWith("FAIL")) ? 1 : 0;
