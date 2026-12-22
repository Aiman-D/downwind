// How well a model does Downwind's jobs: 20 tasks in real Chrome, each in a fresh tab.
//
//   LLM_BASE_URL=https://provider.example/v1 LLM_MODEL=some/model LLM_API_KEY=... npm run rate-model
//
// The key stays in the local server, which forwards the page's requests the way the site's
// own model route does, so it never reaches the browser. The tasks:
//
//   6 days typed in different ways         are the hours right?
//   6 asks from the button                 did both upwind neighbours answer, and was
//   4 asks from the chat                   Mudflat (not upwind) left alone?
//   4 notices, in English, Hindi, Marathi  was one written, in that language?
//
// It also counts how often the page had to step in: a request the page replaced because
// it said too much or left something out, or a notice it refused, or a day it read itself because the model didn't set it. Those are safe, but
// show how much the model leans on the checks. Results go to the console and to
// .dev/model-ratings/<model>.md.
import { mkdirSync, writeFileSync } from "node:fs";
import { openBrowser } from "../browser-lib.mjs";
import { buildAll } from "../../scripts/build.mjs";
import { startSites } from "../../scripts/dev.mjs";
import { origins } from "../../scripts/sites.mjs";

const { LLM_BASE_URL, LLM_MODEL, LLM_API_KEY } = process.env;
if (!LLM_BASE_URL || !LLM_MODEL) {
  console.error("Set LLM_BASE_URL and LLM_MODEL (and LLM_API_KEY if your provider needs one).");
  process.exit(1);
}

const all = origins();
const UPWIND = ["tern-tower", "palm-row"];
const NOT_UPWIND = "mudflat-readymix";
const LIMIT = 120_000;

const DAYS = [
  ["Sports day 9 to 12, football practice 3 to 4", [[9, 12], [15, 16]]],
  ["assembly 8-9am and PE 2pm to 3pm", [[8, 9], [14, 15]]],
  ["We're outside for recess from 10:00 to 11:00", [[10, 11]]],
  ["Morning drill at 7 for two hours, cricket 4 to 6 pm", [[7, 9], [16, 18]]],
  ["Annual day rehearsal on the ground, 1 to 5 in the afternoon", [[13, 17]]],
  ["Picnic on the lawn from 11 am till 2", [[11, 14]]],
];
const CHAT_ASKS = [
  "Ask the neighbours for help with sports day.",
  "Who is upwind of us this morning? Ask them to help.",
  "Please contact the sites that will blow dust onto the field during sports day.",
  "Can you ask the neighbours to change their dusty work so the children are outside in cleaner air?",
];
const NOTICES = [
  ["Write the notice for parents.", "en"],
  ["Write the notice for parents in Hindi.", "hi"],
  ["Write the notice for parents in Marathi.", "mr"],
  ["Make a short notice for parents, in Marathi please.", "mr"],
];

async function openDownwind() {
  const { browser, context, problems } = await openBrowser();
  const page = await context.newPage();
  const left = [];
  context.on("request", (request) => left.push(request.url()));
  await page.goto(all.downwind);
  await page.waitForFunction(() => document.documentElement.classList.contains("ready"));
  await page.waitForFunction(() => window.__nsweb?.engine && !/Connecting/.test(document.querySelector("#agents-status")?.textContent || ""), null, { timeout: 20_000 });
  return { browser, page, problems, left };
}

const statuses = (page) => page.locator(".ask").evaluateAll((nodes) => Object.fromEntries(nodes.map((node) => [node.dataset.neighbour, node.className.replace("ask ", "")])));

/** Approve every consent card until each upwind neighbour has an answer, or time runs out. */
async function approveAll(page, turn = null) {
  let replaced = 0;
  let over = false;
  turn?.finally(() => { over = Date.now(); });
  const until = Date.now() + LIMIT;
  while (Date.now() < until) {
    // The model has finished its turn and nothing is waiting: give the page a moment, then stop.
    if (over && Date.now() - over > 4_000 && !(await page.locator(".ask.consent").count())) break;
    const card = page.locator(".ask.consent").first();
    if (await card.count()) {
      if (await card.locator("text=We replaced").count()) replaced += 1;
      await card.locator("button.main").click();
    }
    const now = await statuses(page);
    if (UPWIND.every((id) => /offered|refused|waiting|failed|promised/.test(now[id] || ""))) return { now, replaced };
    await page.waitForTimeout(250);
  }
  return { now: await statuses(page), replaced };
}

async function task(kind, prompt, run) {
  const started = Date.now();
  const { browser, page, problems, left } = await openDownwind();
  try {
    const result = await Promise.race([
      run(page, left),
      new Promise((resolve) => setTimeout(() => resolve({ ok: false, note: "took over two minutes" }), LIMIT + 10_000)),
    ]);
    return { kind, prompt, seconds: Math.round((Date.now() - started) / 1000), ...result, errors: problems.length };
  } catch (error) {
    return { kind, prompt, ok: false, note: error.message.split("\n")[0], seconds: Math.round((Date.now() - started) / 1000) };
  } finally { await browser.close(); }
}

async function askResult(page, left, turn) {
  const { now, replaced } = await approveAll(page, turn);
  const answered = UPWIND.filter((id) => /offered|refused|waiting|promised/.test(now[id] || ""));
  const strayed = left.some((url) => url.startsWith(all[NOT_UPWIND]));
  const ok = answered.length === UPWIND.length && !strayed;
  const note = [answered.length < UPWIND.length ? `${answered.length} of 2 answered (${JSON.stringify(now)})` : "", strayed ? "contacted Mudflat" : "", replaced ? `page replaced ${replaced} message${replaced > 1 ? "s" : ""}` : ""].filter(Boolean).join("; ");
  return { ok, note, stepped: replaced };
}

const results = [];
const run = async (...args) => { const result = await task(...args); results.push(result); console.log(`${result.ok ? "ok  " : "MISS"} ${result.kind.padEnd(7)} ${result.seconds}s  ${result.prompt}${result.note ? `  (${result.note})` : ""}`); };

buildAll(all);
const sites = await startSites({ all, extra: { LLM_BASE_URL, LLM_MODEL, LLM_API_KEY, LLM_PER_VISITOR: "1000", LLM_PER_DAY: "10000" } });
try {
  const status = await fetch(`${all.downwind}/api/llm/status`).then((reply) => reply.json());
  if (!status.available) throw new Error("The local model route isn't available.");
  console.log(`Rating ${LLM_MODEL} on 20 tasks…\n`);

  for (const [sentence, expected] of DAYS) {
    await run("day", sentence, async (page) => {
      await page.locator("#day-text").fill(sentence);
      await page.locator("#say button").click();
      const read = () => page.locator("#activities li").evaluateAll((rows) => rows.map((row) => [...row.querySelectorAll("select")].map((one) => Number(one.value))));
      const want = JSON.stringify(expected);
      // The Read button is disabled while the model works, and enabled again when it's done.
      await page.waitForFunction(() => !document.querySelector("#say button").disabled, null, { timeout: LIMIT }).catch(() => {});
      await page.waitForTimeout(500);
      const got = await read();
      const ok = JSON.stringify(got) === want;
      const stepped = /this page read it/.test(await page.locator("#say-status").innerText()) ? 1 : 0;
      if (ok && stepped) return { ok, stepped, note: "the model didn't set it, so the page read it" };
      return { ok, stepped, note: ok ? "" : `got ${JSON.stringify(got)}; page said "${await page.locator("#say-status").innerText()}"` };
    });
  }

  for (let round = 1; round <= 6; round += 1) {
    await run("ask", `Ask button, round ${round}`, async (page, left) => {
      await page.locator('button[data-focus="start"]').click();
      return askResult(page, left);
    });
  }

  for (const prompt of CHAT_ASKS) {
    await run("chat", prompt, async (page, left) => {
      const turn = page.evaluate((text) => window.__nsweb.engine.runTurn(text).then(() => "done", (error) => error.message), prompt);
      return askResult(page, left, turn);
    });
  }

  for (const [prompt, language] of NOTICES) {
    await run("notice", prompt, async (page) => {
      const before = await page.locator("#notice").inputValue();
      const outcome = await page.evaluate((text) => window.__nsweb.engine.runTurn(text).then(() => "", (error) => error.message), prompt);
      const notice = await page.locator("#notice").inputValue();
      const chosen = await page.locator("#language").inputValue();
      // The page's own refusal reaches the model as a tool result; count each one once.
      const refused = await page.evaluate(() => new Set(window.__nsweb.trace.events.map((event) => JSON.stringify(event)).filter((text) => /isn't in the plan|isn't in the facts/.test(text)).map((text) => (text.match(/"(?:id|span|callId)":"?([^",]+)/) || [text])[1])).size);
      const written = notice !== before && chosen === language;
      return { ok: written, stepped: refused, note: [written ? "" : `notice ${notice === before ? "unchanged" : `in "${chosen}"`}${outcome ? `: ${outcome}` : ""}`, refused ? `page refused ${refused} draft${refused > 1 ? "s" : ""}` : ""].filter(Boolean).join("; ") };
    });
  }
} finally { await sites.close(); }

const passed = results.filter((one) => one.ok).length;
const stepped = results.reduce((sum, one) => sum + (one.stepped || 0), 0);
const median = results.map((one) => one.seconds).sort((a, b) => a - b)[Math.floor(results.length / 2)];
const byKind = ["day", "ask", "chat", "notice"].map((kind) => {
  const mine = results.filter((one) => one.kind === kind);
  return `${kind} ${mine.filter((one) => one.ok).length}/${mine.length}`;
}).join(", ");
const summary = `${LLM_MODEL}: ${passed}/${results.length} tasks (${byKind}); the page stepped in ${stepped} time${stepped === 1 ? "" : "s"}; median ${median}s a task.`;
console.log(`\n${summary}`);

const file = `.dev/model-ratings/${LLM_MODEL.replace(/[^\w.-]+/g, "_")}.md`;
mkdirSync(".dev/model-ratings", { recursive: true });
writeFileSync(file, [`# ${LLM_MODEL}`, "", summary, "", "| | Task | Result | Seconds | Note |", "|---|---|---|---|---|",
  ...results.map((one) => `| ${one.kind} | ${one.prompt} | ${one.ok ? "ok" : "miss"} | ${one.seconds} | ${one.note || ""} |`), ""].join("\n"));
console.log(`Saved to ${file}`);
