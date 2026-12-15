// Prepares the neighbour kit: one complete neighbour site built with placeholder values,
// plus the server code, packed into kit/bundle.json. The kit page swaps the placeholders
// for a business's own details in the visitor's browser and zips the result.
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { tokensFor } from "../../packages/kit/fill.js";
import { ROOT, buildNeighbourSite } from "../../scripts/build-lib.mjs";

/** Each placeholder is unlike anything else in the files, so swapping it is safe. */
export const PLACEHOLDERS = {
  origin: "https://kit-site-placeholder.example", network: "kit_site_placeholder", site: "kit-site-placeholder",
  name: "Kitname Placeholder", main: "#1a2b3c",
};

const SCENES = { tower: "tern-tower", plant: "mudflat-readymix", rubble: "palm-row" };
const TEXT = /\.(html|js|mjs|json|css|svg|hocon|txt|md|sql|jsonc)$|_headers$/;

function walk(folder, base = folder) {
  return readdirSync(folder, { withFileTypes: true, recursive: true }).filter((entry) => entry.isFile())
    .map((entry) => path.relative(base, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"));
}

export function kitBundle(downwind) {
  const profile = JSON.parse(readFileSync(path.join(ROOT, "sites/tern-tower/neighbour.json"), "utf8"));
  Object.assign(profile, { site: PLACEHOLDERS.site, name: PLACEHOLDERS.name, theme: { main: PLACEHOLDERS.main }, fictional: false });
  const tokens = tokensFor(profile, { origin: PLACEHOLDERS.origin, callers: [downwind], downwind, paysForAi: false });
  const scratch = mkdtempSync(path.join(os.tmpdir(), "downwind-kit-"));
  const out = path.join(scratch, "public");
  const pictures = { "art.svg": path.join(ROOT, "sites/tern-tower/art.svg") };
  const report = buildNeighbourSite({ out, profile, tokens, connect: "https:", pictures });
  if (/error/i.test(report)) throw new Error(`The kit's site didn't build:\n${report}`);
  const files = {};
  const binary = {};
  const add = (name, file) => {
    if (TEXT.test(name)) files[name] = readFileSync(file, "utf8");
    else binary[name] = readFileSync(file).toString("base64");
  };
  // The page writes neighbour.json and the pictures from the form.
  for (const name of walk(out)) if (!["neighbour.json", "art.svg"].includes(name)) add(`public/${name}`, path.join(out, name));
  for (const [scene, site] of Object.entries(SCENES)) add(`scenes/${scene}.svg`, path.join(ROOT, "sites", site, "art.svg"));
  const server = [
    ...walk(path.join(ROOT, "packages/dustline")).filter((name) => name.endsWith(".js")).map((name) => `packages/dustline/${name}`),
    ...["neighbour.js", "rules.js", "llm.js", "schema.sql"].map((name) => `packages/kit/server/${name}`),
    "packages/kit/template/words.js", "packages/kit/worker.js", "packages/kit/make-key.mjs",
  ];
  for (const name of server) add(name, path.join(ROOT, name));
  rmSync(scratch, { recursive: true, force: true });
  const leftover = Object.entries(files).find(([name, text]) => /%%[A-Z]+%%/.test(text) && name.startsWith("public/"));
  if (leftover) throw new Error(`${leftover[0]} still has an unfilled token.`);
  return { placeholders: PLACEHOLDERS, files, binary };
}
