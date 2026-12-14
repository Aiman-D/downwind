// Builds every site into dist/<site>. Set ORIGINS to build for real addresses.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fill, headersFile, profileProblems, tokensFor } from "../packages/kit/fill.js";
import { NEIGHBOURS, origins } from "./sites.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const at = (...parts) => path.join(ROOT, ...parts);
const read = (...parts) => readFileSync(at(...parts), "utf8");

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

/** In local builds, pages may also talk to the other local sites over http. */
const connect = (all) => (Object.values(all)[0].startsWith("http:") ? `https: ${Object.values(all).join(" ")} http://localhost:11434` : "https:");

export function buildNeighbour(site, all) {
  const profile = JSON.parse(read("sites", site, "neighbour.json"));
  const problems = profileProblems(profile);
  if (problems.length) throw new Error(`${site}: ${problems.join(" ")}`);
  const out = at("dist", site);
  const tokens = tokensFor(profile, { origin: all[site], callers: [all.downwind], downwind: all.downwind, paysForAi: true });
  rmSync(out, { recursive: true, force: true });
  copyTemplate(at("packages/kit/template"), out, tokens);
  cpSync(path.join(out, "neighbour.hocon"), path.join(out, `${tokens.NETWORK}.hocon`));
  rmSync(path.join(out, "neighbour.hocon"));
  copyRuntime(out);
  writeFileSync(path.join(out, "neighbour.json"), JSON.stringify(profile, null, 2));
  for (const file of ["art.svg", "icon.svg"]) cpSync(at("sites", site, file), path.join(out, file));
  writeFileSync(path.join(out, "_headers"), headersFile({ network: tokens.NETWORK, connect: connect(all) }));
  return buildNetwork(out, tokens.NETWORK);
}

export async function buildAll(all = origins()) {
  for (const site of NEIGHBOURS) {
    const report = buildNeighbour(site, all);
    console.log(`${site} → ${all[site]}`);
    for (const line of report.split("\n").filter((text) => /warning|error/i.test(text))) console.log(`  ${line.trim()}`);
  }
  if (existsSync(at("sites/downwind/build.mjs"))) {
    const { buildDownwind } = await import("../sites/downwind/build.mjs");
    await buildDownwind(all, connect(all));
    console.log(`downwind → ${all.downwind}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await buildAll();
