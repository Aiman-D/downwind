// Builds every site into dist/<site>. Set ORIGINS to build for real addresses.
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildDownwind } from "../sites/downwind/build.mjs";
import { headersFile, profileProblems, tokensFor } from "../packages/kit/fill.js";
import { at, buildNetwork, copyRuntime, copyTemplate } from "./build-lib.mjs";
import { NEIGHBOURS, origins } from "./sites.mjs";

const read = (...parts) => readFileSync(at(...parts), "utf8");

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
  for (const file of ["art.svg", "icon.svg", "favicon.ico"]) cpSync(at("sites", site, file), path.join(out, file));
  writeFileSync(path.join(out, "_headers"), headersFile({ network: tokens.NETWORK, connect: connect(all) }));
  return buildNetwork(out, tokens.NETWORK);
}

export function buildAll(all = origins()) {
  for (const site of NEIGHBOURS) {
    const report = buildNeighbour(site, all);
    console.log(`${site} → ${all[site]}`);
    for (const line of report.split("\n").filter((text) => /warning|error/i.test(text))) console.log(`  ${line.trim()}`);
  }
  console.log(`downwind → ${all.downwind}`);
  for (const line of buildDownwind(all, connect(all))) console.log(`  ${line}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) buildAll();
