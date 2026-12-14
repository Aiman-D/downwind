import test from "node:test";
import assert from "node:assert/strict";
import { handleLlm } from "../packages/kit/server/llm.js";
import { localDb } from "../packages/kit/server/local-db.js";

const ORIGIN = "https://downwind.test";
const NOW = Date.parse("2026-12-14T10:00:00Z");
const env = (extra) => ({ DB: localDb(), LLM_BASE_URL: "https://model.test/v1/", LLM_API_KEY: "secret", LLM_MODEL: "small", LLM_PER_VISITOR: "3", LLM_PER_DAY: "5", ...extra });
const ask = (world, { body = { model: "huge", max_tokens: 1e6, messages: [{ role: "user", content: "hi" }] }, origin = ORIGIN, ip = "1.1.1.1", now = NOW, reply } = {}) => {
  const sent = [];
  const request = new Request(`${ORIGIN}/api/llm/v1/chat/completions`, {
    method: "POST", headers: { Origin: origin, "CF-Connecting-IP": ip, Authorization: "Bearer visitor-key" }, body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return handleLlm(request, world, now, async (url, options) => { sent.push({ url, ...options }); return reply || new Response("data: [DONE]\n\n"); }).then((response) => ({ response, sent }));
};

test("the server picks the model, caps the reply and keeps keys apart", async () => {
  const { response, sent } = await ask(env());
  assert.equal(response.status, 200);
  assert.equal(sent[0].url, "https://model.test/v1/chat/completions");
  const body = JSON.parse(sent[0].body);
  assert.equal(body.model, "small");
  assert.equal(body.max_tokens, 900);
  assert.equal(sent[0].headers.Authorization, "Bearer secret");
});

test("each visitor and each day has a limit, and the day resets", async () => {
  const world = env();
  for (let i = 0; i < 3; i += 1) assert.equal((await ask(world)).response.status, 200);
  const fourth = await ask(world);
  assert.equal(fourth.response.status, 429);
  assert.equal(fourth.sent.length, 0);
  assert.match(await fourth.response.text(), /today's free AI/);
  for (let i = 0; i < 2; i += 1) assert.equal((await ask(world, { ip: "2.2.2.2" })).response.status, 200);
  assert.match(await (await ask(world, { ip: "3.3.3.3" })).response.text(), /used up/);
  assert.equal((await ask(world, { now: NOW + 86_400_000 })).response.status, 200);
  const rows = (await world.DB.prepare("SELECT who FROM usage").all()).results.map((row) => row.who).join(" ");
  assert.doesNotMatch(rows, /1\.1\.1\.1/);
});

test("refuses other sites, bad bodies and a missing model, in words a visitor can read", async () => {
  assert.equal((await ask(env(), { origin: "https://evil.test" })).response.status, 403);
  assert.equal((await ask(env(), { body: "{" })).response.status, 400);
  assert.equal((await ask(env(), { body: { messages: [] } })).response.status, 400);
  assert.equal((await ask(env(), { body: "x".repeat(100_001) })).response.status, 413);
  const none = await ask(env({ LLM_BASE_URL: "" }));
  assert.equal(none.response.status, 503);
  assert.match(none.response.headers.get("Content-Type"), /^text\/plain/);
  const down = await ask(env(), { reply: new Response("provider secret detail", { status: 500 }) });
  assert.equal(down.response.status, 502);
  assert.doesNotMatch(await down.response.text(), /secret/);
});
