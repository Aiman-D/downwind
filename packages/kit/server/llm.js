// The site pays for visitors' model calls, within limits. The key stays on the server and
// the browser never chooses the model. Works with any OpenAI-compatible provider.
//
// env: LLM_BASE_URL, LLM_API_KEY and LLM_MODEL, plus optional LLM_PER_VISITOR and
// LLM_PER_DAY (requests in 24 hours). With no LLM_BASE_URL there is no AI, and the site
// says so.

const MOST_BODY = 100_000;
const MOST_TOKENS = 900;
const OWN_KEY = "You can add your own key in AI model settings.";

const say = (status, text) => new Response(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
const available = (env) => Boolean(env.LLM_BASE_URL && env.LLM_MODEL);

/** A visitor's address as a short code that changes every day, so no address is stored. */
async function visitorCode(request, env, day) {
  const address = request.headers.get("CF-Connecting-IP") || "local";
  const salt = env.SIGNING_KEY || env.LLM_API_KEY || "";
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${day}|${address}|${salt}`));
  return [...new Uint8Array(hash)].slice(0, 12).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Count one request and return the new total. */
async function count(env, day, who) {
  const row = await env.DB.prepare("INSERT INTO usage (day, who, n) VALUES (?, ?, 1) ON CONFLICT (day, who) DO UPDATE SET n = n + 1 RETURNING n").bind(day, who).first();
  return row.n;
}

/** Handle /api/llm/*, or return null when the path is something else. */
export async function handleLlm(request, env, now = Date.now(), fetchModel = fetch) {
  const url = new URL(request.url);
  if (url.pathname === "/api/llm/status" && request.method === "GET") {
    return Response.json({ available: available(env) }, { headers: { "Cache-Control": "no-store" } });
  }
  if (url.pathname !== "/api/llm/v1/chat/completions") return null;
  if (request.method !== "POST") return say(405, "Send a POST request.");
  // The runtime always calls from this site's own page, even for a partner's agents.
  if (request.headers.get("Origin") !== url.origin) return say(403, "This model is only for visitors to this site.");
  if (!available(env)) return say(503, `No AI is set up on this site right now. The page works without it. ${OWN_KEY}`);

  const text = await request.text();
  if (text.length > MOST_BODY) return say(413, "That conversation is too long. Start a new chat.");
  let asked;
  try { asked = JSON.parse(text); } catch { return say(400, "That request could not be read."); }
  if (!Array.isArray(asked?.messages) || !asked.messages.length) return say(400, "That request has no messages.");

  const day = new Date(now).toISOString().slice(0, 10);
  await env.DB.prepare("DELETE FROM usage WHERE day < ?").bind(day).run();
  if (await count(env, day, await visitorCode(request, env, day)) > Number(env.LLM_PER_VISITOR || 200)) return say(429, `You've used today's free AI on this site. ${OWN_KEY}`);
  if (await count(env, day, "everyone") > Number(env.LLM_PER_DAY || 4000)) return say(429, `Today's free AI on this site is used up. ${OWN_KEY}`);

  // Only these fields go on, so a caller cannot pick a model or raise the limits.
  const body = { model: env.LLM_MODEL, messages: asked.messages, stream: true, max_tokens: MOST_TOKENS, temperature: 0.2 };
  if (Array.isArray(asked.tools) && asked.tools.length) Object.assign(body, { tools: asked.tools, tool_choice: "auto" });
  let reply;
  try {
    reply = await fetchModel(`${env.LLM_BASE_URL.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(env.LLM_API_KEY ? { Authorization: `Bearer ${env.LLM_API_KEY}` } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (error) {
    console.error("Model call failed", error);
    return say(502, "The AI provider did not answer. Try again in a moment.");
  }
  if (!reply.ok) {
    console.error("Model replied", reply.status, (await reply.text()).slice(0, 500));
    return say(reply.status === 429 ? 429 : 502, reply.status === 429 ? `The free AI is busy. Try again in a minute. ${OWN_KEY}` : "The AI provider refused that request. Try again in a moment.");
  }
  return new Response(reply.body, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" } });
}
