// Two small changes to Downwind's copy of the organisers' runtime, made at build time so
// vendor/ stays exactly as published. Each one names the text it replaces and fails loudly
// if that text ever moves.
//
// 1. The wind draws the links. engine.peerGate(url) may return {closed: "why"}. A closed
//    partner is never offered to a model, and a call to one is refused. For an open partner
//    it may return {words}, the request code worked out, which the model sees with the tool.
// 2. The page has the last word on wording. engine.peerRequest(url, text) returns the text to
//    show the visitor and then send, so a message that says too much or too little is put
//    right before anyone is asked to approve it.

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const CHANGES = {
  "engine.js": [[
    "      requestConsent: (info) => self.requestConsent(info, composition),\n",
    "      requestConsent: (info) => self.requestConsent(info, composition),\n      peerGate: (ref) => self.peerGate?.(ref) || {},\n      peerRequest: (ref, text) => self.peerRequest?.(ref, text) ?? text,\n",
  ]],
  "runner.js": [[
    "    } else if (c.kind === \"remote\") {\n",
    "    } else if (c.kind === \"remote\") {\n      const { closed, words } = ctx.peerGate?.(ref) || {};\n      if (closed) {\n        ctx.trace?.note(\"peer_gate\", { parent: parentSpan, origin: ctx.displayOrigin, target: ref, reason: closed });\n        continue;\n      }\n",
  ], [
    "{ description: `Hand off to the ${label} network. Provide a natural-language request.` }",
    "{ description: `Hand off to the ${label} network. ${words ? `Send this request: ${words}` : \"Provide a natural-language request.\"}` }",
  ], [
    "  if (entry.kind === \"remote\") {\n    const requestText = argsToText(args);\n    const host = hostOfUrl(entry.url);\n",
    "  if (entry.kind === \"remote\") {\n    const asked = argsToText(args);\n    const requestText = ctx.peerRequest?.(entry.url, asked) ?? asked;\n    const host = hostOfUrl(entry.url);\n    const { closed } = ctx.peerGate?.(entry.url) || {};\n    if (closed) {\n      ctx.trace?.note(\"peer_gate\", { parent: parentSpan, origin: ctx.displayOrigin, target: entry.url, reason: closed });\n      return `Skipped ${entry.label || host}: ${closed}. Do not retry it.`;\n    }\n",
  ]],
};

export function changeRuntime(folder) {
  for (const [file, changes] of Object.entries(CHANGES)) {
    const at = path.join(folder, file);
    let text = readFileSync(at, "utf8");
    for (const [before, after] of changes) {
      if (text.split(before).length !== 2) throw new Error(`runtime/${file} no longer has exactly one copy of the text this change replaces:\n${before}`);
      text = text.replace(before, () => after);
    }
    writeFileSync(at, `// Changed for Downwind by scripts/runtime-changes.mjs.\n${text}`);
  }
}
