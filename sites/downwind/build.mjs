// Builds Downwind's own site into dist/downwind.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { headersFile } from "../../packages/kit/fill.js";
import { ROOT, buildNetwork, copyRuntime, copyTemplate } from "../../scripts/build-lib.mjs";
import { changeRuntime } from "../../scripts/runtime-changes.mjs";
import { NEIGHBOURS } from "../../scripts/sites.mjs";
import { kitBundle } from "./kit-bundle.mjs";

const networkOf = (site) => site.replace(/-/g, "_");

/**
 * The list of neighbours Downwind ships with. The first estimate uses this copy of each
 * public diary, so no neighbour is contacted before the visitor agrees.
 */
function directory(all) {
  return NEIGHBOURS.map((site) => {
    const { what, fictional, name, width, open, jobs } = JSON.parse(readFileSync(path.join(ROOT, "sites", site, "neighbour.json"), "utf8"));
    return { id: site, name, what, fictional, art: site, url: all[site], network: `${all[site]}/${networkOf(site)}`, diary: { version: 1, site, name, width, open, jobs: jobs.map((job) => ({ damped: false, ...job })) } };
  });
}

export function buildDownwind(all, connect, { paysForAi = true } = {}) {
  const out = path.join(ROOT, "dist/downwind");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const [tern, mudflat, palm] = NEIGHBOURS.map((site) => all[site]);
  const byok = "https://api.otari.ai/api/v1";
  copyTemplate(path.join(ROOT, "sites/downwind/site"), out, {
    MODEL: "alibaba/qwen3.8-flash", ROUTER: paysForAi ? { base_url: `${all.downwind}/api/llm/v1`, publisher_funded: true, mock: false, byok_router: byok } : { base_url: byok, mock: false, byok_router: byok },
    TERN: `${tern}/tern_tower`, MUDFLAT: `${mudflat}/mudflat_readymix`, PALM: `${palm}/palm_row`,
    TERNORIGIN: tern, MUDFLATORIGIN: mudflat, PALMORIGIN: palm,
  });
  cpSync(path.join(ROOT, "packages/dustline"), path.join(out, "dustline"), { recursive: true, filter: (from) => !from.endsWith(".test.mjs") });
  cpSync(path.join(ROOT, "packages/kit/template/words.js"), path.join(out, "words.js"));
  writeFileSync(path.join(out, "data/neighbours.json"), JSON.stringify(directory(all), null, 1));
  mkdirSync(path.join(out, "kit"), { recursive: true });
  writeFileSync(path.join(out, "kit/bundle.json"), JSON.stringify(kitBundle(all.downwind)));
  cpSync(path.join(ROOT, "packages/kit/fill.js"), path.join(out, "kit/fill.js"));
  copyRuntime(out);
  changeRuntime(path.join(out, "runtime"));
  writeFileSync(path.join(out, "_headers"), headersFile({ network: "downwind", connect }));
  return buildNetwork(out, "downwind").split("\n").filter((text) => /warning|error/i.test(text)).map((text) => text.trim());
}
