// Builds and runs every site on this computer, each on its own origin.
//
//   npm run dev                                   no AI; everything else works
//   LLM_BASE_URL=http://localhost:11434/v1 LLM_MODEL=llama3.1 npm run dev
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { newSigningKeys } from "../packages/dustline/receipts.js";
import { handleLlm } from "../packages/kit/server/llm.js";
import { localDb } from "../packages/kit/server/local-db.js";
import { createNeighbour } from "../packages/kit/server/neighbour.js";
import { buildAll } from "./build.mjs";
import { DEMO_DAY, NEIGHBOURS, SITES, origins } from "./sites.mjs";
import { staticSite } from "./static.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const read = (...parts) => JSON.parse(readFileSync(path.join(ROOT, ...parts), "utf8"));

/** One signing key per neighbour, kept in .dev so receipts survive a restart. */
async function localKeys() {
  const file = path.join(ROOT, ".dev", "keys.json");
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  const keys = {};
  for (const site of NEIGHBOURS) keys[site] = (await newSigningKeys()).privateKey;
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(keys), { mode: 0o600 });
  return keys;
}

/** Start one site and return its server. `extra` adds environment values for tests. */
export async function startSites({ all = origins(), extra = {}, only = SITES } = {}) {
  const keys = await localKeys();
  const servers = [];
  for (const site of only) {
    const folder = path.join(ROOT, "dist", site);
    if (!existsSync(folder)) continue;
    const { LLM_BASE_URL, LLM_API_KEY, LLM_MODEL, LLM_PER_VISITOR, LLM_PER_DAY } = process.env;
    const env = { DB: localDb(), DEMO: "1", DEMO_DAY, SIGNING_KEY: JSON.stringify(keys[site] || null), LLM_BASE_URL, LLM_API_KEY, LLM_MODEL, LLM_PER_VISITOR, LLM_PER_DAY, ...extra };
    const neighbour = NEIGHBOURS.includes(site) ? createNeighbour({ profile: read("sites", site, "neighbour.json"), rules: read("sites", site, "rules.json") }) : null;
    const files = staticSite(folder);
    const origin = new URL(all[site]);
    const server = createServer(async (incoming, outgoing) => {
      const chunks = [];
      for await (const chunk of incoming) chunks.push(chunk);
      const request = new Request(new URL(incoming.url, origin), {
        method: incoming.method, headers: Object.entries(incoming.headers).filter(([, value]) => typeof value === "string"),
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      });
      const response = await handleLlm(request, env) || (neighbour && await neighbour(request, env)) || await files(request);
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) for await (const chunk of response.body) outgoing.write(chunk);
      outgoing.end();
    });
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(Number(origin.port), origin.hostname.replace(/^\[|\]$/g, ""), resolve);
    });
    servers.push(server);
  }
  return { close: () => Promise.all(servers.map((server) => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }))) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  buildAll();
  await startSites();
  for (const [site, origin] of Object.entries(origins())) console.log(`${site.padEnd(18)} ${origin}`);
}
