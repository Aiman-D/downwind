// Put the four sites on Cloudflare Workers, each on its own workers.dev address.
//
//   node scripts/deploy.mjs <account subdomain> --dry-run   build and bundle; nothing is sent
//   node scripts/deploy.mjs <account subdomain>             create what's missing and deploy
//
// The subdomain is the part of your workers.dev addresses after the site's name: for
// https://downwind.example.workers.dev it is "example". Log in first with
// `npx wrangler login`. The model route is off unless LLM_BASE_URL and LLM_MODEL are set
// when you run this; its key is a secret you add yourself (see deploy/README.md).
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { newSigningKeys } from "../packages/dustline/receipts.js";
import { DEMO_DAY, SITES } from "./sites.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const [subdomain, ...flags] = process.argv.slice(2);
const dry = flags.includes("--dry-run");
if (!/^[a-z0-9-]+$/.test(subdomain || "")) {
  console.error("Usage: node scripts/deploy.mjs <account subdomain> [--dry-run]");
  process.exit(1);
}

const ORIGINS = Object.fromEntries(SITES.map((site) => [site, `https://${site}.${subdomain}.workers.dev`]));
const wrangler = (args, options = {}) => execFileSync(path.join(ROOT, "node_modules/.bin/wrangler"), args, { cwd: ROOT, encoding: "utf8", ...options });

console.log("Building for", Object.values(ORIGINS).join(", "));
// Without a model of its own, the manifests ask visitors for their own key.
const SITE_MODEL = process.env.LLM_BASE_URL && process.env.LLM_MODEL ? "on" : "off";
console.log(SITE_MODEL === "on" ? `Downwind offers ${process.env.LLM_MODEL}, within limits.` : "No model of the site's own: visitors bring their own key, or use Downwind without AI.");
execFileSync(process.execPath, ["scripts/build.mjs"], { cwd: ROOT, stdio: "inherit", env: { ...process.env, ORIGINS: JSON.stringify(ORIGINS), SITE_MODEL } });

const databases = dry ? [] : JSON.parse(wrangler(["d1", "list", "--json"]));
for (const site of SITES) {
  const name = `${site}-diary`;
  let id = databases.find((one) => one.name === name)?.uuid;
  if (!id && !dry) {
    wrangler(["d1", "create", name], { stdio: "ignore" });
    id = JSON.parse(wrangler(["d1", "list", "--json"])).find((one) => one.name === name).uuid;
  }
  const vars = { DEMO: "1", DEMO_DAY };
  if (site === "downwind") {
    for (const name of ["LLM_BASE_URL", "LLM_MODEL", "LLM_PER_VISITOR", "LLM_PER_DAY"]) if (process.env[name]) vars[name] = process.env[name];
  }
  const config = path.join(ROOT, "deploy", `${site}.wrangler.jsonc`);
  writeFileSync(config, `${JSON.stringify({
    name: site,
    main: `./${site}.js`,
    compatibility_date: "2026-12-01",
    workers_dev: true,
    assets: { directory: `../dist/${site}`, binding: "ASSETS", run_worker_first: ["/api/*"], html_handling: "none" },
    d1_databases: [{ binding: "DB", database_name: name, database_id: id || "00000000-0000-0000-0000-000000000000" }],
    vars,
  }, null, 2)}\n`);

  if (dry) {
    wrangler(["deploy", "--dry-run", "--config", config, "--outdir", path.join(ROOT, ".wrangler", "dry-run", site)], { stdio: "ignore" });
    console.log(`bundled ${site}`);
    continue;
  }
  wrangler(["d1", "execute", name, "--remote", "--file", "packages/kit/server/schema.sql", "--config", config], { stdio: "ignore" });
  // The site has to exist before it can hold a secret.
  wrangler(["deploy", "--config", config], { stdio: "inherit" });
  // Each site signs its promises with its own key, made here and sent straight to Cloudflare.
  const secrets = JSON.parse(wrangler(["secret", "list", "--format", "json", "--config", config]).trim() || "[]").map((one) => one.name);
  if (!secrets.includes("SIGNING_KEY")) {
    const { privateKey } = await newSigningKeys();
    wrangler(["secret", "put", "SIGNING_KEY", "--config", config], { input: JSON.stringify(privateKey), stdio: ["pipe", "ignore", "inherit"] });
  }
}

console.log(dry ? "\nDry run: every worker bundled, nothing was sent." : `\nDone. Check the links between sites with:\n  ORIGINS='${JSON.stringify(ORIGINS)}' npm run check`);
