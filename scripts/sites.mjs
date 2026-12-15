// The sites and where each one lives. Downwind gets its own host name locally, because
// browsers share cookies between ports of one host and Downwind is where a visitor may save
// an AI key.

import { readFileSync } from "node:fs";

export const NEIGHBOURS = ["tern-tower", "mudflat-readymix", "palm-row"];
export const SITES = ["downwind", ...NEIGHBOURS];

/** The real day Downwind ships with. The demo neighbours can replay it at any time. */
export const DEMO_DAY = JSON.parse(readFileSync(new URL("../sites/downwind/site/data/saved-day.json", import.meta.url), "utf8")).date;

const LOCAL = {
  downwind: "http://localhost:8400",
  "tern-tower": "http://127.0.0.1:8401",
  "mudflat-readymix": "http://127.0.0.1:8402",
  "palm-row": "http://127.0.0.1:8403",
};

/** Where a site made with the kit runs in local tests, so Downwind's page may reach it. */
export const LOCAL_KIT = "http://127.0.0.1:8404";

/** Origins by site: local ones, or the ones in ORIGINS, a JSON object like LOCAL. */
export function origins(env = process.env) {
  if (!env.ORIGINS) return LOCAL;
  const given = JSON.parse(env.ORIGINS);
  for (const site of SITES) {
    if (new URL(given[site]).origin !== given[site] || !given[site].startsWith("https://")) throw new Error(`ORIGINS needs an https origin for ${site}.`);
  }
  return given;
}
