// Builds every site into dist/<site>. Set ORIGINS to build for real addresses.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildDownwind } from "../sites/downwind/build.mjs";
import { profileProblems, tokensFor } from "../packages/kit/fill.js";
import { at, buildNeighbourSite } from "./build-lib.mjs";
import { LOCAL_KIT, NEIGHBOURS, origins } from "./sites.mjs";

const read = (...parts) => readFileSync(at(...parts), "utf8");

/** In local builds, pages may also talk to the other local sites over http. */
const connect = (all) => (Object.values(all)[0].startsWith("http:") ? `https: ${Object.values(all).join(" ")} ${LOCAL_KIT} http://localhost:11434 http://127.0.0.1:8409` : "https:");

/**
 * Whether the sites offer a model they pay for. The challenge expects visitors to bring
 * their own key, so a deployment without a model of its own says so in its manifest:
 * SITE_MODEL=off. Local runs keep the route, for trying a local model.
 */
const siteModel = (env = process.env) => env.SITE_MODEL !== "off";

export function buildNeighbour(site, all) {
  const profile = JSON.parse(read("sites", site, "neighbour.json"));
  const problems = profileProblems(profile);
  if (problems.length) throw new Error(`${site}: ${problems.join(" ")}`);
  const tokens = tokensFor(profile, { origin: all[site], callers: [all.downwind], downwind: all.downwind, paysForAi: siteModel() });
  const pictures = Object.fromEntries(["art.svg", "icon.svg", "favicon.ico"].map((file) => [file, at("sites", site, file)]));
  return buildNeighbourSite({ out: at("dist", site), profile, tokens, connect: connect(all), pictures });
}

export function buildAll(all = origins()) {
  for (const site of NEIGHBOURS) {
    const report = buildNeighbour(site, all);
    console.log(`${site} → ${all[site]}`);
    for (const line of report.split("\n").filter((text) => /warning|error/i.test(text))) console.log(`  ${line.trim()}`);
  }
  console.log(`downwind → ${all.downwind}`);
  for (const line of buildDownwind(all, connect(all), { paysForAi: siteModel() })) console.log(`  ${line}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) buildAll();
