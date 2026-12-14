// Two small changes to Downwind's copy of the organisers' runtime, made at build time so
// vendor/ stays exactly as published. Each one names the text it replaces and fails loudly
// if that text ever moves.
//
// 1. The wind draws the links. engine.peerGate(url) can say why a partner is closed right
//    now. A closed partner is never offered to a model, and a call to one is refused.
// 2. The page can stop a message. engine.onConsent may return "blocked" when a check finds
//    something private in it. The agent hears that the page stopped it, not the visitor.

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const CHANGES = {
  "engine.js": [[
    "      requestConsent: (info) => self.requestConsent(info, composition),\n",
    "      requestConsent: (info) => self.requestConsent(info, composition),\n      peerGate: (ref) => self.peerGate?.(ref) || \"\",\n",
  ]],
  "runner.js": [[
    "    } else if (c.kind === \"remote\") {\n",
    "    } else if (c.kind === \"remote\") {\n      const closed = ctx.peerGate?.(ref);\n      if (closed) {\n        ctx.trace?.note(\"peer_gate\", { parent: parentSpan, origin: ctx.displayOrigin, target: ref, reason: closed });\n        continue;\n      }\n",
  ], [
    "  if (entry.kind === \"remote\") {\n    const requestText = argsToText(args);\n    const host = hostOfUrl(entry.url);\n",
    "  if (entry.kind === \"remote\") {\n    const requestText = argsToText(args);\n    const host = hostOfUrl(entry.url);\n    const closed = ctx.peerGate?.(entry.url);\n    if (closed) {\n      ctx.trace?.note(\"peer_gate\", { parent: parentSpan, origin: ctx.displayOrigin, target: entry.url, reason: closed });\n      return `Skipped ${entry.label || host}: ${closed}. Do not retry it.`;\n    }\n",
  ], [
    "      if (decision === \"decline\") {\n        releaseRemoteBudget(ctx.composition, budgetKey);\n",
    "      if (decision === \"blocked\") {\n        releaseRemoteBudget(ctx.composition, budgetKey);\n        ctx.trace.note(\"consent\", { parent: parentSpan, origin: ctx.displayOrigin, peerOrigin: host, decision: \"blocked\" });\n        return `This page stopped that message to ${host} before it was sent, because it held something the neighbour doesn't need. Nothing was sent.`;\n      }\n      if (decision === \"decline\") {\n        releaseRemoteBudget(ctx.composition, budgetKey);\n",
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
