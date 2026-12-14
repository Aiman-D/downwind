// Steps every site's build shares.
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fill } from "../packages/kit/fill.js";

export const ROOT = fileURLToPath(new URL("../", import.meta.url));
export const at = (...parts) => path.join(ROOT, ...parts);

/** Copy the vendored runtime, without the parts only a LangChain host uses. */
export function copyRuntime(out) {
  cpSync(at("vendor/agentify/runtime"), path.join(out, "runtime"), {
    recursive: true, filter: (from) => !/agent-runner\.bundle\.js$|langchain-runner\.mjs$/.test(from),
  });
  cpSync(at("shared/fonts"), path.join(out, "fonts"), { recursive: true });
}

/** Fill every text file of a template folder into `out`. */
export function copyTemplate(from, out, tokens) {
  for (const entry of readdirSync(from, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    const to = path.join(out, path.relative(from, file));
    mkdirSync(path.dirname(to), { recursive: true });
    if (/\.(html|js|json|css|svg|hocon|txt|webmanifest)$/.test(file)) writeFileSync(to, fill(file, readFileSync(file, "utf8"), tokens));
    else cpSync(file, to);
  }
}

/** Run the organisers' own network build, which also checks the result. */
export function buildNetwork(out, network) {
  const report = execFileSync(process.execPath, [
    at("vendor/agentify/scripts/build_network.mjs"), path.join(out, `${network}.hocon`), "--manifest", path.join(out, "agent-manifest.json"),
  ], { encoding: "utf8" });
  rmSync(path.join(out, `${network}.hocon`));
  return report;
}
