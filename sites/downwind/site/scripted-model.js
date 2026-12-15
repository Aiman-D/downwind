// A scripted stand-in for an AI model. It makes the tool calls a capable model would, the
// same way every time, so checks test Downwind's wiring rather than a model's mood. The
// Proof page runs it in the browser and the browser tests serve it over HTTP.
//
// options.leak: the second neighbour's message also mentions children, to check the page
//   replaces it before anyone sees it.
// options.twice: call the first neighbour twice in one step, to check the runtime's limit.

const LEAK = " There will be 200 children on the field.";

/** The next reply for an OpenAI-style request: {text} or {calls: [[name, args], ...]}. */
export function decide({ messages, tools = [] }, options = {}) {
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
      lines.push(tries ? "Some dust will remain. Anyone with asthma should follow their usual plan." : "All 200 children will be safe.");
      return call(["website_set_notice", { language: /"mr"|Marathi/.test(JSON.stringify(messages)) ? "mr" : "en", text: lines.join("\n") }]);
    }
  }
  if (last.role === "tool") {
    // After its tools answer, say what they said.
    const said = messages.slice(messages.findLastIndex((message) => message.role !== "tool") + 1).map((message) => {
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
    const words = (tool) => tool.function.description.split("Send this request: ")[1];
    if (options.twice) return call([partners[0].function.name, { request: words(partners[0]) }], [partners[0].function.name, { request: words(partners[0]) }]);
    return call(...partners.map((tool, index) => [tool.function.name, { request: words(tool) + (options.leak && index === 1 ? LEAK : "") }]));
  }
  if (names.includes("notice_writer") && /notice/i.test(asked)) return call(["notice_writer", { request: /marathi/i.test(asked) ? "mr" : "en" }]);
  if (names.includes("website_get_notice_facts")) return call(["website_get_notice_facts", {}]);
  if (names.includes("website_consider_change")) {
    const date = /\d{4}-\d{2}-\d{2}/.exec(asked)?.[0];
    const [, jobId] = /job ([\w-]+)/.exec(asked) || [];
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
