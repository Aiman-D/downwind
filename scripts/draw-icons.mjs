// Turns each site's icon.svg into a favicon.ico, for the windows browsers open without one.
// Needs Chrome; run it only when an icon changes.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { openBrowser } from "../tests/browser-lib.mjs";

const SIZE = 48;
const { browser, context } = await openBrowser({ width: SIZE, height: SIZE });
for (const folder of ["downwind/site", "tern-tower", "mudflat-readymix", "palm-row"]) {
  const at = (file) => fileURLToPath(new URL(`../sites/${folder}/${file}`, import.meta.url));
  const page = await context.newPage();
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${SIZE}px;height:${SIZE}px}</style>${readFileSync(at("icon.svg"), "utf8")}`);
  const png = await page.screenshot({ omitBackground: true, scale: "css" });
  const head = Buffer.alloc(22);
  [[2, 1], [4, 1], [10, 1], [12, 32]].forEach(([offset, value]) => head.writeUInt16LE(value, offset));
  head.writeUInt8(SIZE, 6);
  head.writeUInt8(SIZE, 7);
  head.writeUInt32LE(png.length, 14);
  head.writeUInt32LE(22, 18);
  writeFileSync(at("favicon.ico"), Buffer.concat([head, png]));
}
await browser.close();
