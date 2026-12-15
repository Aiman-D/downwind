// The scripted model from Downwind's site, served over HTTP in the OpenAI chat format, for
// browser tests. Messages to the second neighbour are made to say too much (options.leak),
// so the tests can check the page puts that right.
import { createServer } from "node:http";
import { decide } from "../../sites/downwind/site/scripted-model.js";

/** Every request the model was sent, for tests to look through. */
export const heard = [];

function stream(reply) {
  const chunk = (delta, finish = null) => `data: ${JSON.stringify({ id: "stand-in", object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  if (reply.text) return chunk({ role: "assistant", content: reply.text }) + chunk({}, "stop") + "data: [DONE]\n\n";
  const calls = reply.calls.map(([name, args], index) => ({ index, id: `call_${index}_${Math.random().toString(36).slice(2, 8)}`, type: "function", function: { name, arguments: JSON.stringify(args) } }));
  return chunk({ role: "assistant", content: null, tool_calls: calls }) + chunk({}, "tool_calls") + "data: [DONE]\n\n";
}

export function startStandIn(port = 8409) {
  const server = createServer(async (incoming, outgoing) => {
    let body = "";
    for await (const part of incoming) body += part;
    // Like a real provider: a model list, CORS for a visitor's browser, and a polite 400.
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
    if (incoming.method === "OPTIONS") return outgoing.writeHead(204, cors).end();
    if (incoming.method === "GET" && incoming.url.endsWith("/models")) {
      return outgoing.writeHead(200, { ...cors, "Content-Type": "application/json" }).end(JSON.stringify({ object: "list", data: [{ id: "stand-in", object: "model" }] }));
    }
    if (incoming.method === "GET") return outgoing.writeHead(404, cors).end();
    let request;
    try { request = JSON.parse(body || "{}"); } catch { request = {}; }
    if (!Array.isArray(request.messages) || !request.messages.length) {
      return outgoing.writeHead(400, { ...cors, "Content-Type": "application/json" }).end(JSON.stringify({ error: { message: "messages is required" } }));
    }
    heard.push({ ...request, authorization: incoming.headers.authorization || "" });
    outgoing.writeHead(200, { ...cors, "Content-Type": "text/event-stream" });
    outgoing.end(stream(decide(request, { leak: true })));
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${port}/v1`, close: () => new Promise((done) => server.close(done)) })));
}
