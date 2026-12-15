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
    const request = JSON.parse(body || "{}");
    heard.push(request);
    outgoing.writeHead(200, { "Content-Type": "text/event-stream" });
    outgoing.end(stream(decide(request, { leak: true })));
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${port}/v1`, close: () => new Promise((done) => server.close(done)) })));
}
