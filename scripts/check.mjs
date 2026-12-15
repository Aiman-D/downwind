// Check every site the way another site's browser would, with the organisers' own tools.
//
//   npm run check                       builds and starts the four sites here, then checks them
//   ORIGINS='{...}' npm run check       checks the deployed sites at those origins instead
//
// Downwind checks each neighbour from its own origin, and a neighbour checks Downwind, so
// both directions of every link are tried. It exits with code 1 if anything fails.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { buildAll } from "./build.mjs";
import { startSites } from "./dev.mjs";
import { NEIGHBOURS, origins } from "./sites.mjs";

const run = promisify(execFile);
const all = origins();
const local = !process.env.ORIGINS;

if (local) await buildAll();
const sites = local ? await startSites({ all, extra: { LLM_BASE_URL: undefined } }) : null;

const pairs = [
  ...NEIGHBOURS.map((site) => ({ from: "downwind", to: site })),
  { from: NEIGHBOURS[0], to: "downwind" },
];

let failed = 0;
try {
  for (const { from, to } of pairs) {
    const manifest = await fetch(`${all[to]}/agent-manifest.json`).then((reply) => reply.json());
    const name = manifest.networks[0].name;
    const target = `${all[to]}/${name}`;
    try {
      const { stdout } = await run(process.execPath, ["vendor/agentify/scripts/check_partner.mjs", target, "--origin", all[from]]);
      const warnings = stdout.split("\n").filter((line) => /warn/i.test(line));
      console.log(`ok   ${from} → ${to} (${name})${warnings.length ? `\n     ${warnings.join("\n     ")}` : ""}`);
    } catch (error) {
      failed += 1;
      console.log(`FAIL ${from} → ${to} (${name})\n${(error.stdout || error.message).trim().replace(/^/gm, "     ")}`);
    }
  }
} finally {
  await sites?.close();
}

console.log(failed ? `\n${failed} check${failed === 1 ? "" : "s"} failed.` : "\nEvery site can be called by the others.");
process.exitCode = failed ? 1 : 0;
