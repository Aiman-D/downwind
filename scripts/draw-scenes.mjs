// Draws the three header scenes. The results are committed; run this again only to change
// the drawings: node scripts/draw-scenes.mjs
import { writeFileSync } from "node:fs";

const W = 1600, H = 420;
let seed = 11;
const random = (from = 0, to = 1) => { seed = (seed * 16807) % 2147483647; return from + (seed / 2147483647) * (to - from); };
const r = (n) => Math.round(n * 10) / 10;
const rect = (x, y, w, h, fill, extra = "") => `<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" fill="${fill}"${extra}/>`;
const path = (d, fill, extra = "") => `<path d="${d}" fill="${fill}"${extra}/>`;
const line = (d, stroke, width) => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

/** A long ridge, like the hills behind the creek. */
function hills(y, height, fill, steps = 14) {
  let d = `M0 ${H}V${r(y)}`;
  for (let i = 1; i <= steps; i += 1) d += `Q${r(((i - .5) / steps) * W)} ${r(y - random(height * .3, height))} ${r((i / steps) * W)} ${r(y - random(0, height * .35))}`;
  return path(`${d}V${H}Z`, fill);
}
/** A belt of mangrove: overlapping rounded crowns. */
function mangrove(y, fill, from = 0, to = W) {
  let out = "";
  for (let x = from; x < to; x += random(16, 34)) out += `<ellipse cx="${r(x)}" cy="${r(y)}" rx="${r(random(18, 34))}" ry="${r(random(12, 24))}"/>`;
  return `<g fill="${fill}">${out}${rect(from, y, to - from, H - y, fill)}</g>`;
}
function palm(x, base, height, fill) {
  const lean = random(-18, 18), top = base - height;
  let out = line(`M${r(x)} ${base}Q${r(x + lean * .2)} ${r(base - height * .5)} ${r(x + lean)} ${r(top)}`, fill, 6);
  for (const angle of [-160, -130, -95, -60, -25, 5, 175]) {
    const a = (angle * Math.PI) / 180, length = random(40, 58);
    const ex = x + lean + Math.cos(a) * length, ey = top + Math.sin(a) * length * .7 + 18;
    out += path(`M${r(x + lean)} ${r(top)}Q${r((x + lean + ex) / 2)} ${r(Math.min(top, ey) - 16)} ${r(ex)} ${r(ey)}Q${r((x + lean + ex) / 2)} ${r(Math.min(top, ey) + 2)} ${r(x + lean)} ${r(top)}`, fill);
  }
  return out;
}
const bird = (x, y, s, fill) => line(`M${x - s} ${y - s * .35}Q${x - s * .4} ${y - s * .7} ${x} ${y}Q${x + s * .4} ${y - s * .7} ${x + s} ${y - s * .35}`, fill, 2.6);
const svg = (sky, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMax slice"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs>${rect(0, 0, W, H, "url(#s)")}${body}</svg>\n`;

function tower() {
  const dark = "#123B3B", slab = "#D9E2D8", shade = "#8FB0A6", steel = "#F2B33D";
  let b = `<circle cx="1180" cy="190" r="64" fill="#F8DCA0"/>${hills(300, 90, "#8DB5AC")}${hills(330, 60, "#5F9189")}`;
  for (let i = 0; i < 16; i += 1) { const w = random(40, 80), h = random(40, 130); b += rect(i * 105 + random(0, 40), 360 - h, w, h, "#4A7C76"); }
  // The tower: finished floors below, bare slabs and columns above.
  const x = 690, w = 190, floor = 22;
  for (let i = 0; i < 15; i += 1) {
    const y = 384 - (i + 1) * floor, built = i < 8;
    b += built ? rect(x, y, w, floor, slab) : "";
    if (built) for (let k = 0; k < 6; k += 1) b += rect(x + 12 + k * 30, y + 7, 17, 11, k % 3 === i % 3 ? "#F8DCA0" : "#33605E");
    else for (let k = 0; k < 5; k += 1) b += rect(x + 4 + k * 44.5, y, 4, floor, shade);
    b += rect(x - 4, y, w + 8, 4, shade);
  }
  for (let k = 0; k < 9; k += 1) b += rect(x + 3 + k * 23, 34, 2, 22, dark);
  // Green safety net on one side, then the crane.
  b += path(`M${x + w + 4} 54h26v330h-26z`, "#2F8F6B", ' opacity=".75"');
  for (let y = 70; y < 384; y += 26) b += line(`M${x + w + 4} ${y}l26 13`, "#1F6E51", 1.5);
  const cx = 1010;
  b += rect(cx, 30, 5, 354, steel) + rect(cx + 17, 30, 5, 354, steel);
  for (let y = 40; y < 380; y += 22) b += line(`M${cx + 3} ${y}l16 22`, steel, 2.5);
  b += line(`M${cx - 260} 44H${cx + 110}M${cx - 260} 44L${cx + 11} 8L${cx + 110} 44`, steel, 5) + rect(cx + 78, 44, 32, 26, "#B77F1B") + rect(cx - 8, 48, 24, 24, "#FFF3D6");
  b += line(`M${cx - 190} 44V150`, "#FFF3D6", 2) + rect(cx - 215, 150, 50, 8, steel);
  // The dig: spoil heaps and a digger, with the dust it makes.
  b += path("M180 392q60-62 130-40t90 40z", "#B98B4C") + path("M330 392q50-46 120-30t100 30z", "#A37536");
  b += rect(470, 352, 62, 22, steel) + rect(484, 326, 30, 28, "#D99A22") + rect(464, 374, 78, 16, dark) + line("M476 350L420 300L384 344", steel, 9) + path("M370 340l26-4l4 24q-18 12-30 0z", "#D99A22");
  for (let i = 0; i < 26; i += 1) b += `<circle cx="${r(random(180, 420))}" cy="${r(random(270, 345))}" r="${r(random(2, 7))}" fill="#E7BD7C" opacity="${r(random(.25, .7))}"/>`;
  b += mangrove(398, dark) + bird(330, 92, 20, "#fff") + bird(392, 124, 14, "#fff") + bird(276, 138, 12, "#fff") + bird(1300, 88, 16, "#fff");
  return svg(["#2F7F86", "#F2D3A0"], b);
}

function plant() {
  const dark = "#46291A", white = "#F6E7D3", shade = "#CDAE8C", rust = "#B0602F";
  let b = `<circle cx="360" cy="215" r="56" fill="#FBE3B4"/>${hills(290, 70, "#C08A62")}${hills(322, 46, "#9C6740")}`;
  // Mudflats at low water.
  b += rect(0, 330, W, 90, "#7A4B2B");
  for (let i = 0; i < 26; i += 1) b += `<ellipse cx="${r(random(0, W))}" cy="${r(random(340, 412))}" rx="${r(random(40, 130))}" ry="${r(random(2, 5))}" fill="#E8A15C" opacity=".5"/>`;
  for (const [x, h] of [[700, 230], [778, 250], [856, 230]]) {
    b += rect(x, 372 - h, 66, h - 60, white) + rect(x + 44, 372 - h, 22, h - 60, shade) + path(`M${x} ${372 - h}q33-26 66 0z`, shade) + path(`M${x} ${312}h66l-24 34h-18z`, shade);
    b += line(`M${x + 6} 372V300M${x + 60} 372V300M${x + 6} 340L${x + 60} 312`, dark, 4) + rect(x, 372 - h + 40, 66, 10, rust);
  }
  // Conveyor from the aggregate bins to the mixer tower.
  b += line("M1180 352L952 176", rust, 14) + line("M1180 352L952 176", "#E8A15C", 4) + line("M1060 262V372M1120 308V372", dark, 5);
  b += rect(926, 150, 70, 222, rust) + rect(940, 168, 18, 16, "#FBE3B4") + rect(966, 168, 18, 16, "#FBE3B4") + rect(940, 204, 18, 16, "#FBE3B4") + rect(936, 310, 50, 62, dark);
  for (const [x, fill] of [[1170, "#A9744A"], [1270, "#D2A874"], [1370, "#8B6A55"]]) b += path(`M${x} 374q44-70 98 0z`, fill) + rect(x - 4, 346, 5, 30, dark);
  // Mixer trucks.
  for (const [x, s] of [[470, 1], [250, .78]]) {
    b += `<g transform="translate(${x} ${374 - 78 * s}) scale(${s})">${path("M34 8q52-26 92 10l8 30h-104z", white)}${path("M58 0l26 50M92 2l24 46", "none", ` stroke="${rust}" stroke-width="8"`)}${rect(0, 50, 178, 12, dark)}${path("M134 18h32l14 22v22h-46z", rust)}${path("M146 24h16l10 16h-26z", "#FBE3B4")}<circle cx="32" cy="66" r="13" fill="#22140c"/><circle cx="62" cy="66" r="13" fill="#22140c"/><circle cx="150" cy="66" r="13" fill="#22140c"/></g>`;
  }
  for (let i = 0; i < 24; i += 1) b += `<circle cx="${r(random(600, 800))}" cy="${r(random(270, 350))}" r="${r(random(2, 8))}" fill="#F3D3AC" opacity="${r(random(.25, .65))}"/>`;
  b += bird(1120, 92, 18, "#fff") + bird(1190, 120, 13, "#fff") + mangrove(414, dark);
  return svg(["#C9713F", "#F7D9A6"], b);
}

function homes() {
  const dark = "#2B345A", wall = "#F3DCC8", side = "#D3AE9B", window = "#5A6797", pink = "#F08A7B";
  let b = `<circle cx="1230" cy="160" r="52" fill="#FFE2D2"/>${hills(300, 80, "#8E97C0")}${hills(330, 50, "#6C77A6")}`;
  const block = (x, floors, broken) => {
    const w = 210, h = floors * 48; let out = "";
    const top = 384 - h;
    out += broken ? path(`M${x} 384V${top + 10}l34-4l14 34l40-8l20 46l44 4l14 40l44 6V384z`, wall) : rect(x, top, w, h, wall) + rect(x + w - 34, top, 34, h, side) + rect(x - 8, top - 10, w + 16, 10, pink);
    for (let f = 0; f < floors; f += 1) for (let k = 0; k < 4; k += 1) {
      const wx = x + 16 + k * 42, wy = 384 - (f + 1) * 48 + 12;
      if (broken && wy < top + 20 + k * 44) continue;
      out += rect(wx, wy, 24, 20, window) + rect(wx - 3, wy + 22, 30, 5, pink);
    }
    if (broken) for (let i = 0; i < 6; i += 1) out += line(`M${x + 40 + i * 28} ${r(top + 30 + i * 20)}q6-18 ${r(random(2, 14))}-28`, "#8A4B44", 2.5);
    // Washing on a line: people still live in the next block.
    if (!broken) { out += line(`M${x + 12} ${384 - 108}q80 14 156 0`, dark, 1.6); for (let i = 0; i < 6; i += 1) out += rect(x + 22 + i * 24, 384 - 104, 14, 18, ["#fff", pink, "#F2B33D"][i % 3]); }
    return out;
  };
  b += block(210, 4) + block(470, 4) + block(790, 4, true);
  b += path("M770 388q70-50 150-22t140 22z", "#C79A86") + path("M1010 388q40-34 90-18t70 18z", "#B5826E");
  b += rect(1128, 344, 60, 22, "#F2B33D") + rect(1150, 318, 30, 28, "#D99A22") + rect(1122, 366, 74, 18, dark) + line("M1134 342L1076 286L1034 326", "#F2B33D", 9) + path("M1020 322l26-4l6 24q-18 12-32 2z", "#D99A22");
  for (const [x, h] of [[150, 190], [188, 150], [440, 210], [706, 180], [742, 226], [1290, 196], [1340, 150], [1430, 220]]) b += palm(x, 396, h, dark);
  for (let i = 0; i < 28; i += 1) b += `<circle cx="${r(random(860, 1080))}" cy="${r(random(240, 340))}" r="${r(random(2, 8))}" fill="#FBE3D2" opacity="${r(random(.3, .75))}"/>`;
  b += rect(0, 392, W, 28, dark) + bird(620, 80, 16, "#fff") + bird(676, 108, 12, "#fff");
  return svg(["#6672A8", "#F8CDBB"], b);
}

const icon = (bg, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="${bg}"/>${body}</svg>\n`;
for (const [site, scene, mark] of [
  ["tern-tower", tower(), icon("#1F5C5B", '<path d="M9 27V11h8v16M21 27V5M6 8h20L21 5" fill="none" stroke="#F2B33D" stroke-width="2.6"/>')],
  ["mudflat-readymix", plant(), icon("#7A4B2B", '<path d="M8 8h6v11l-3 4-3-4zM18 8h6v11l-3 4-3-4z" fill="#F6E7D3"/><path d="M5 27h22" stroke="#E8A15C" stroke-width="2.6"/>')],
  ["palm-row", homes(), icon("#4C5A8A", '<path d="M6 27V12h9v15M18 27V18h8v9" fill="#F3DCC8"/><path d="M5 12h11M17 18h10" stroke="#F08A7B" stroke-width="2.6"/>')],
]) {
  writeFileSync(new URL(`../sites/${site}/art.svg`, import.meta.url), scene);
  writeFileSync(new URL(`../sites/${site}/icon.svg`, import.meta.url), mark);
}
