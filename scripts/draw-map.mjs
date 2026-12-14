// Draws the made-up neighbourhood under Downwind's map, and the four places on it. One unit
// is one metre, north is up, and the school is at the centre. The results are committed;
// run this again only to change the drawing: node scripts/draw-map.mjs
import { mkdirSync, writeFileSync } from "node:fs";

const W = 3600, H = 2400, CX = W / 2, CY = H / 2;
let seed = 29;
const random = (from = 0, to = 1) => { seed = (seed * 16807) % 2147483647; return from + (seed / 2147483647) * (to - from); };
const pick = (list) => list[Math.floor(random(0, list.length))];
const n = (value) => Math.round(value);
const rect = (x, y, w, h, fill) => `<path fill="${fill}" d="M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${-n(w)}z"/>`;
/** Many shapes of one colour as a single path, which keeps the file small. */
const paths = new Map();
const add = (layer, fill, d) => { const key = `${layer}|${fill}`; paths.set(key, (paths.get(key) || "") + d); };
const box = (x, y, w, h) => `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${-n(w)}z`;
const disc = (x, y, r) => `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0z`;
const flush = (layer) => [...paths].filter(([key]) => key.startsWith(`${layer}|`)).map(([key, d]) => `<path fill="${key.split("|")[1]}" d="${d}"/>`).join("");

// Where the creek bank runs: the land lies to the right of it.
const bank = (y) => CX - 980 + Math.sin(y / 260) * 90 + (y - CY) * 0.22;
const keepClear = [[0, 0, 146], [334, -301, 124], [268, 33, 112], [-503, -245, 126]];
const isClear = (x, y, w, d) => keepClear.every(([kx, ky, r]) => Math.max(Math.abs(x + w / 2 - CX - kx) - w / 2, Math.abs(y + d / 2 - CY - ky) - d / 2) > r);

let land = rect(0, 0, W, H, "#DFE5DB");
// Water, with a paler channel where it runs shallow.
let shore = `M0 0H${n(bank(0))}`;
for (let y = 60; y <= H; y += 60) shore += `L${n(bank(y))} ${y}`;
land += `<path fill="#A8C4CC" d="${shore}H0z"/>`;
for (const [shift, width] of [[-190, 46], [-360, 30], [-560, 60]]) {
  let d = "";
  for (let y = -40; y <= H + 40; y += 60) d += `${d ? "L" : "M"}${n(bank(y) + shift + Math.sin(y / 150) * 34)} ${y}`;
  land += `<path fill="none" stroke="#BCD3D8" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" d="${d}"/>`;
}

// Salt pans: a worked grid of shallow ponds between the creek and the town.
const PANS = ["#C6D9DF", "#D5E3E6", "#B5CDD6", "#E7EDEC", "#EAD0CF", "#DDBFC3", "#CFDDE0"];
for (let row = 0; row < 21; row += 1) {
  const y = 40 + row * 112;
  for (let column = 0; column < 10; column += 1) {
    const x = bank(y) + 96 + column * 92, right = CX - 250 - (row % 5) * 14;
    if (x + 84 > right || !isClear(x, y, 84, 104)) continue;
    if (random() < .16) { add("pans", pick(PANS), box(x, y, 84, 50)); add("pans", pick(PANS), box(x, y + 54, 84, 50)); } else add("pans", pick(PANS), box(x, y, 84, 104));
    if (random() < .14) for (let k = 0; k < 6; k += 1) add("salt", "#FFFFFF", disc(x + 12 + k * 12, y + random(80, 96), random(3, 6)));
  }
}
land += flush("pans") + flush("salt");

// Roads and the railway, then everything that stands up, back to front.
const road = (d, width, color = "#F7F6F0") => `<path fill="none" stroke="${color}" stroke-width="${width}" stroke-linejoin="round" d="${d}"/>`;
land += road(`M${CX - 205} 0V${H}`, 30) + road(`M${CX - 205} ${CY + 170}H${W}`, 22) + road(`M${CX - 205} ${CY - 150}H${W}`, 18) + road(`M${CX + 150} 0V${H}`, 16)
  + road(`M${CX + 520} 0V${H}`, 22) + road(`M${CX - 205} ${CY - 520}H${W}M${CX - 205} ${CY + 560}H${W}M${CX + 900} 0V${H}M${CX - 205} ${CY - 860}H${W}M${CX - 205} ${CY + 900}H${W}`, 14)
  + road(`M${CX - 205} ${CY - 190}H${CX - 660}`, 14) + road(`M${CX + 700} 0L${CX + 740} ${H}`, 16, "#B9BEB4")
  + `<path fill="none" stroke="#F7F6F0" stroke-width="10" stroke-dasharray="4 14" d="M${CX + 700} 0L${CX + 740} ${H}"/>`;

const standing = [];
const ROOFS = [["#F3EFE4", "#D6CFBE"], ["#E9E4D6", "#CBC3B0"], ["#F0E2D4", "#D8C2AD"], ["#E3E7E4", "#C3CBC7"], ["#EBD9CB", "#CFB7A4"]];
/** A building seen from the south and above: a roof, and the wall that faces us. */
function building(x, y, w, d, h, [roof, wall] = pick(ROOFS)) {
  standing.push([y + d, `<path fill="#9FB0A6" opacity=".35" d="${box(x + w, y - h * .2, h * .35, d + h * .2)}"/>${rect(x, y - h, w, d, roof)}${rect(x, y + d - h, w, h, wall)}`]);
}
const tree = (x, y, r, fill) => standing.push([y + r, `<path fill="${fill}" d="${disc(x, y, r)}"/>`]);

// Town blocks on a loose grid, left open around roads and the places that matter.
const COLUMNS = [[-180, 135], [172, 505], [545, 690], [755, 885], [920, 1300], [1330, 1780]];
const ROWS = [[-1190, -872], [-846, -532], [-508, -164], [-138, 156], [186, 546], [574, 888], [916, 1190]];
for (const [x0, x1] of COLUMNS) for (const [y0, y1] of ROWS) {
  for (let y = y0 + 22; y < y1 - 30; y += random(54, 70)) for (let x = x0 + 8; x < x1 - 30; x += random(46, 74)) {
    const w = random(26, 44), d = random(22, 36);
    if (x + w > x1 || y + d > y1 || !isClear(CX + x, CY + y, w, d)) continue;
    const roll = random();
    if (roll < .1) for (let k = 0; k < 4; k += 1) tree(CX + x + random(0, 36), CY + y + random(0, 28), random(7, 13), pick(["#7FA38C", "#92B39B", "#6C957D"]));
    else if (roll < .95) building(CX + x, CY + y, w, d, random(10, 34));
  }
}
// The mangrove belt along the bank, and loose trees beside the roads.
const GREENS = ["#2F5D4D", "#3C6E5A", "#4B7F69", "#274F42"];
for (let y = -10; y < H + 20; y += 13) for (let k = 0; k < 5; k += 1) {
  const x = bank(y) + random(-46, 62);
  if (isClear(x, y, 1, 1)) tree(x, y + random(-6, 6), random(9, 19), pick(GREENS));
}
for (let y = 0; y < H; y += 46) if (random() < .72 && isClear(CX - 186, y, 8, 8)) tree(CX - 182, y, random(7, 11), pick(["#7FA38C", "#6C957D"]));
// The school's open ground has a ring of trees.
for (let k = 0; k < 26; k += 1) { const a = (k / 26) * Math.PI * 2; tree(CX + Math.cos(a) * 138, CY + 6 + Math.sin(a) * 118, random(8, 13), pick(["#7FA38C", "#6C957D", "#92B39B"])); }
standing.sort((a, b) => a[0] - b[0]);
land += standing.map((one) => one[1]).join("");
// A flock of flamingos on two of the pans.
for (const [fx, fy] of [[-480, 60], [-560, 330], [-420, -560]]) for (let k = 0; k < 22; k += 1) {
  const x = CX + fx + random(-70, 70), y = CY + fy + random(-32, 32);
  add("flock", "#E8688A", `M${n(x)} ${n(y)}q5-7 11-2l-3 5q-5 2-8-3z`);
}
land += flush("flock");

const svg = (box_, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box_}">${body}</svg>\n`;
const out = new URL("../sites/downwind/site/map/", import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(new URL("land.svg", out), svg(`0 0 ${W} ${H}`, land));

// The four places, each 240 m wide, standing on the same ground in the same style.
const block = (x, y, w, d, h, roof, wall) => rect(x, y - h, w, d, roof) + rect(x, y + d - h, w, h, wall);
const windows = (x, y, w, h, fill, gapX = 12, gapY = 12) => { let d = ""; for (let wy = y + 5; wy < y + h - 6; wy += gapY) for (let wx = x + 5; wx < x + w - 6; wx += gapX) d += box(wx, wy, 6, 6); return `<path fill="${fill}" d="${d}"/>`; };
const ground = (fill) => `<path fill="${fill}" d="M10 50h220v180H10z"/>`;

const school = `<path fill="#E6C48F" d="M6 96h228v132H6z"/><path fill="none" stroke="#F6E3C2" stroke-width="3" d="M70 130h100a32 32 0 0 1 0 72H70a32 32 0 0 1 0-72zM84 142h72a22 22 0 0 1 0 48H84a22 22 0 0 1 0-48zM120 142v48"/>`
  + block(14, 34, 150, 40, 34, "#F7D9DE", "#E79BB0") + windows(14, 42, 150, 32, "#9C2E52", 15, 14) + block(168, 46, 54, 34, 26, "#F7D9DE", "#E79BB0") + windows(168, 56, 54, 24, "#9C2E52", 15, 12)
  + `<path fill="none" stroke="#7B2342" stroke-width="3" d="M200 96V22"/><path fill="#D22F5A" d="M201 22h26l-8 8 8 8h-26z"/>`;
const tower = ground("#CDA970") + `<path fill="#A87E42" d="M24 150h110v66H24z"/><path fill="#8D6630" d="M36 160h88v46H36z"/><path fill="#E2B778" d="M30 224q26-24 56-8t44 10z"/>`
  + `<path fill="#2F8F6B" d="M204 34h10v170h-10z"/>` + rect(146, 16, 58, 34, "#EDF1EA") + rect(146, 50, 58, 154, "#B9CFC6") + windows(146, 96, 58, 106, "#1F5C5B", 13, 14)
  + `<path fill="none" stroke="#1F5C5B" stroke-width="2.4" d="M146 58h58M146 70h58M146 82h58M146 94h58M152 50v44M170 50v44M188 50v44"/>`
  + `<path fill="none" stroke="#E39B16" stroke-width="5" d="M128 206V4M128 10H226M128 10H88M128-4L226 10M128-4L88 10"/><path stroke="#E39B16" stroke-width="2" d="M206 10v40"/>`
  + `<path fill="#E39B16" d="M62 176h26v14H62zM70 166h14v12H70z"/><path fill="none" stroke="#E39B16" stroke-width="5" d="M66 176L46 160 34 178"/>`;
const plant = ground("#C2A283") + [[40, 60], [82, 54], [124, 60]].map(([x, y]) => `<path fill="#E9DCC7" d="M${x} ${y}h34v92h-34z"/><path fill="#CDBA9E" d="M${x + 22} ${y}h12v92h-12z"/><path fill="#F7EFE1" d="M${x} ${y}a17 8 0 0 1 34 0a17 8 0 0 1-34 0z"/><path fill="#B0602F" d="M${x} ${y + 20}h34v8h-34z"/>`).join("")
  + block(164, 70, 40, 34, 56, "#D98A52", "#B0602F") + windows(164, 52, 40, 40, "#F7E2BE", 14, 14) + `<path fill="none" stroke="#7A4B2B" stroke-width="7" d="M204 60L228 180"/>`
  + `<path fill="#A9744A" d="M150 220q26-40 52 0z"/><path fill="#D9B27E" d="M188 224q20-34 42 0z"/>`
  + [[30, 176], [84, 190]].map(([x, y]) => `<path fill="#F6E7D3" d="M${x} ${y}q16-12 32 0v14h-32z"/><path fill="#B0602F" d="M${x + 33} ${y + 2}h13v14h-13z"/><path fill="#3A2416" d="${disc(x + 8, y + 17, 5)}${disc(x + 22, y + 17, 5)}${disc(x + 39, y + 17, 5)}"/>`).join("");
const homes = ground("#CBB2A4") + block(16, 70, 56, 40, 52, "#F08A7B", "#F3DCC8") + windows(16, 58, 56, 50, "#4C5A8A", 14, 13) + block(84, 70, 56, 40, 52, "#F08A7B", "#F3DCC8") + windows(84, 58, 56, 50, "#4C5A8A", 14, 13)
  + `<path fill="#F3DCC8" d="M156 122V74l16 2 6 16 16-2 8 18 14 2v12z"/><path fill="#B98D7C" d="M146 132q34-26 62-10t26 14z"/><path fill="#A0705F" d="M40 214q30-36 62-14t40 14z"/>`
  + `<path fill="#E39B16" d="M168 176h28v14h-28zM178 164h15v13h-15z"/><path fill="none" stroke="#E39B16" stroke-width="5" d="M172 176L150 158 134 182"/>`
  + [[78, 128], [150, 150], [22, 150], [216, 206]].map(([x, y]) => `<path fill="none" stroke="#6B5A48" stroke-width="4" d="M${x} ${y + 34}V${y}"/><path fill="#3C6E5A" d="M${x} ${y}q-22-16-28 4q16-8 28-4q-12 6-12 20q12-8 12-20q2 14 14 18q-2-14-14-18q16-6 28 4q-8-20-28-4z"/>`).join("");
for (const [name, body] of Object.entries({ school, "tern-tower": tower, "mudflat-readymix": plant, "palm-row": homes })) writeFileSync(new URL(`${name}.svg`, out), svg("0 -10 240 244", body));
