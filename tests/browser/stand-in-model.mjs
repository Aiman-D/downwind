// A stand-in for an AI model, for browser tests. It speaks the OpenAI chat format and makes
// the tool calls a capable model would, the same way every time, so a test checks Downwind's
// wiring rather than a model's mood.
//
// One thing it does on purpose: its message to the second neighbour mentions the children
// outside, so the test can check that the page replaces that wording before anyone sees it.
import { createServer } from "node:http";

const LEAK = " There will be 200 children on the field.";

/** Every request the model was sent, for tests to look through. */
export const heard = [];

function decide({ messages, tools = [] }) {
  const names = tools.map((tool) => tool.function.name);
  const last = messages.at(-1);
  const asked = messages.findLast((message) => message.role === "user")?.content || "";
  const call = (...calls) => ({ calls });
  if (last.role === "tool" && names.includes("website_set_notice")) {
    // Its first notice has a number that isn't in the facts, to check the page refuses it.
    const facts = JSON.parse(messages.findLast((message) => message.name === "website_get_notice_facts")?.content || "{}").result;
    const tries = messages.filter((message) => message.name === "website_set_notice").length;
    if (facts && tries < 2 && !/"ok":true/.test(last.content)) {
      const lines = [`${facts.place}, ${facts.date}`, ...facts.activities.map((one) => `${one.label}: ${one.start}:00 to ${one.end}:00`), ...facts.promises.map((one) => `${one.name} will help with ${one.label}.`)];
      if (!tries) lines.push("All 200 children will be safe.");
      else lines.push("Some dust will remain. Anyone with asthma should follow their usual plan.");
      return call(["website_set_notice", { language: /"mr"|Marathi/.test(JSON.stringify(messages)) ? "mr" : "en", text: lines.join("\n") }]);
    }
  }
  if (last.role === "tool") {
    // After its tools answer, say what they said.
    const said = messages.filter((message) => message.role === "tool").map((message) => {
      try {
        const reply = JSON.parse(message.content);
        return reply.result?.say || reply.text || reply.result?.reason || "";
      } catch { return message.content; }
    });
    return { text: said.filter(Boolean).join(" ") || "Done." };
  }
  if (names.includes("neighbour_desk") && /^Ask the neighbours/.test(asked)) return call(["neighbour_desk", { request: asked }]);
  const partners = tools.filter((tool) => /Send this request: /.test(tool.function.description));
  if (partners.length) {
    return call(...partners.map((tool, index) => [tool.function.name, { request: tool.function.description.split("Send this request: ")[1] + (index === 1 ? LEAK : "") }]));
  }
  if (names.includes("notice_writer") && /notice/i.test(asked)) return call(["notice_writer", { request: /marathi/i.test(asked) ? "mr" : "en" }]);
  if (names.includes("website_get_notice_facts")) return call(["website_get_notice_facts", {}]);
  if (names.includes("website_consider_change")) {
    const date = /\d{4}-\d{2}-\d{2}/.exec(asked)?.[0];
    const [, jobId] = /job (\w+)/.exec(asked) || [];
    const [, change] = /change (\w+)/.exec(asked) || [];
    const [, start] = /at (\d{1,2}):00/.exec(asked) || [];
    return call(["website_consider_change", { date, jobId, change, ...(change === "shift" ? { start: `${start}:00` } : {}) }]);
  }
  if (names.includes("website_set_day")) {
    // Like a person, it takes small hours to be afternoon ones.
    const time = (hour) => `${Number(hour) < 7 ? Number(hour) + 12 : hour}:00`;
    const found = [...asked.matchAll(/([A-Za-z][A-Za-z ]+?) (\d{1,2}) to (\d{1,2})/g)].map(([, label, start, end]) => ({ label: label.trim(), start: time(start), end: time(end) }));
    if (found.length) return call(["website_set_day", { activities: found }]);
  }
  return { text: "I can help with that." };
}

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
    outgoing.end(stream(decide(request)));
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${port}/v1`, close: () => new Promise((done) => server.close(done)) })));
}
