// The neighbour kit: a form that becomes a ready-to-host site, zipped in the browser.
import { JOBS } from "./dustline/emissions.js";
import { profileProblems } from "./kit/fill.js";
import { clock, element } from "./words.js";
import { makeZip } from "./zip.js";

const form = document.getElementById("kit");
const field = (name) => form.elements[name];
const SCENES = { tower: "Building site", plant: "Plant or yard", rubble: "Demolition" };
const OFFSETS = [-8, -5, 0, 1, 2, 3, 4, 5, 5.5, 5.75, 6, 7, 8, 9, 10];
const slug = (text) => text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
const hours = (select, from, to, chosen) => select.replaceChildren(...Array.from({ length: to - from + 1 }, (_, index) => element("option", { value: from + index, selected: from + index === chosen }, clock(from + index))));

let jobs = [
  { label: "Digging the foundations", kind: "earthworks", size: 0.5, start: 8, end: 12, move: true, earliest: 7, latest: 14, costPerHour: 3000, mostCost: 12000, damp: "yes", person: false },
  { label: "Cutting blocks", kind: "building", size: 0.5, start: 13, end: 17, move: false, earliest: 7, latest: 17, costPerHour: 0, mostCost: 0, damp: "person", person: false },
];

function setUp() {
  hours(field("open"), 0, 23, 7);
  hours(field("close"), 1, 24, 19);
  field("utcOffset").replaceChildren(...OFFSETS.map((hours) => element("option", { value: hours, selected: hours === 5.5 }, `UTC ${hours < 0 ? "−" : "+"}${Math.floor(Math.abs(hours))}:${String(Math.round((Math.abs(hours) % 1) * 60)).padStart(2, "0")}${hours === 5.5 ? " (India)" : ""}`)));
  form.querySelector(".scenes").append(...Object.entries(SCENES).map(([value, label], index) => element("label", { class: "check" }, element("input", { type: "radio", name: "scene", value, checked: index === 0 }), label)));
  field("name").addEventListener("input", () => { if (!form.dataset.siteTouched) field("site").value = slug(field("name").value); });
  field("site").addEventListener("input", () => { form.dataset.siteTouched = "1"; });
  form.addEventListener("input", () => check());
  form.addEventListener("change", () => check());
  form.addEventListener("submit", (event) => { event.preventDefault(); download(); });
  document.getElementById("add-job").addEventListener("click", () => { jobs.push({ label: "", kind: "building", size: 0.5, start: 9, end: 12, move: true, earliest: 7, latest: 15, costPerHour: 2000, mostCost: 8000, damp: "yes", person: false }); drawJobs(); check(); });
  drawJobs();
  check();
}

function drawJobs() {
  const open = Number(field("open").value), close = Number(field("close").value);
  const set = (index, values) => { Object.assign(jobs[index], values); check(); };
  const number = (index, key, attributes) => element("input", { type: "number", value: jobs[index][key], ...attributes, oninput: (event) => set(index, { [key]: Number(event.target.value) }) });
  const time = (index, key, from, to, label) => {
    const select = element("select", { "aria-label": label, onchange: (event) => { set(index, { [key]: Number(event.target.value) }); } });
    hours(select, from, to, jobs[index][key]);
    return select;
  };
  document.getElementById("jobs").replaceChildren(...jobs.map((job, index) => element("fieldset", { class: "job" },
    element("legend", {}, `Job ${index + 1}`),
    element("div", { class: "fields" },
      element("label", { class: "wide" }, "What it's called", element("input", { value: job.label, maxlength: 60, oninput: (event) => set(index, { label: event.target.value }) })),
      element("label", {}, "Kind of work", element("select", { onchange: (event) => { set(index, { kind: event.target.value }); drawJobs(); } },
        ...Object.entries(JOBS).map(([kind, about]) => element("option", { value: kind, selected: kind === job.kind }, about.label)))),
      element("label", {}, `How big, in ${JOBS[job.kind].per}`, number(index, "size", { min: 0, max: 1000, step: 0.1 })),
      element("label", {}, "Usually starts", time(index, "start", open, close - 1, "Usually starts")),
      element("label", {}, "And ends", time(index, "end", open + 1, close, "And ends")),
      element("label", {}, "Damping it down", element("select", { onchange: (event) => set(index, { damp: event.target.value }) },
        ...[["yes", "We can, just ask"], ["person", "Someone decides"], ["no", "We can't"]].map(([value, label]) => element("option", { value, selected: value === job.damp }, label)))),
      element("label", { class: "check wide" }, element("input", { type: "checkbox", checked: job.move, onchange: (event) => { set(index, { move: event.target.checked }); drawJobs(); } }), "It could start at another time")),
    job.move ? element("div", { class: "fields private-part" },
      element("p", { class: "wide" }, element("span", { class: "private" }, "private"), " Your limits for moving it. Callers only ever see yes, no or another offer."),
      element("label", {}, "No earlier than", time(index, "earliest", open, close - 1, "No earlier than")),
      element("label", {}, "No later than", time(index, "latest", open, close - 1, "No later than")),
      element("label", {}, "What each hour moved costs you", number(index, "costPerHour", { min: 0, step: 500 })),
      element("label", {}, "Most you'd take on in a day", number(index, "mostCost", { min: 0, step: 500 })),
      element("label", { class: "check wide" }, element("input", { type: "checkbox", checked: job.person, onchange: (event) => set(index, { person: event.target.checked }) }), "A person decides every time")) : null,
    jobs.length > 1 ? element("button", { type: "button", class: "quiet", onclick: () => { jobs = jobs.filter((_, place) => place !== index); drawJobs(); check(); } }, "Remove this job") : null)));
}

/** The public profile and the private rules, from the form. */
function read() {
  const ids = new Set();
  const idFor = (label) => { let id = slug(label).slice(0, 30) || "job"; while (ids.has(id)) id += "-2"; ids.add(id); return id; };
  const withIds = jobs.map((job) => ({ ...job, id: idFor(job.label) }));
  const profile = {
    site: field("site").value.trim(), name: field("name").value.trim(), what: field("what").value.trim(), fictional: false,
    about: field("about").value.trim(), contact: field("contact").value.trim(), utcOffset: Number(field("utcOffset").value),
    width: Number(field("width").value), open: [Number(field("open").value), Number(field("close").value)], closed: [],
    theme: { main: field("main").value }, art: form.elements.scene.value,
    jobs: withIds.map((job) => ({ id: job.id, label: job.label.trim(), kind: job.kind, size: job.size, start: job.start, end: job.end, can: [...(job.move ? ["shift"] : []), ...(job.damp !== "no" ? ["damp"] : [])] })),
  };
  const rules = {
    noticeHours: Number(field("noticeHours").value) || 0,
    jobs: Object.fromEntries(withIds.map((job) => [job.id, {
      ...(job.move ? { shift: { earliest: job.earliest, latest: job.latest, costPerHour: job.costPerHour, mostCost: job.mostCost } } : {}),
      damp: job.damp, ...(job.person ? { shiftNeeds: "person" } : {}),
    }])),
  };
  return { profile, rules };
}

function check() {
  const { profile } = read();
  const problems = profileProblems(profile);
  if (!profile.jobs.length) problems.push("Add at least one job.");
  jobs.forEach((job, index) => { if (job.move && job.earliest > job.latest) problems.push(`Job ${index + 1}: "no earlier than" is after "no later than".`); });
  document.getElementById("problems").replaceChildren(...problems.map((problem) => element("li", {}, problem)));
  document.getElementById("download").disabled = problems.length > 0;
  return problems;
}

const escapeHtml = (text) => text.replace(/[&<>"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[character]);

/** Swap the build's placeholders for this business's details, escaped for each kind of file. */
function personalise(name, text, swaps) {
  const html = /\.(html|svg)$/.test(name);
  return swaps.reduce((so_far, [from, to]) => so_far.split(from).join(html ? escapeHtml(to) : JSON.stringify(to).slice(1, -1)), text);
}

function iconSvg(profile) {
  const initial = [...profile.name][0]?.toUpperCase() || "D";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${profile.theme.main}"/><text x="16" y="22.5" font-family="system-ui, sans-serif" font-size="18" font-weight="700" text-anchor="middle" fill="#fff">${escapeHtml(initial)}</text></svg>`;
}

/** The icon as a favicon.ico: a PNG inside the smallest ICO header. */
async function favicon(svg) {
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  await image.decode();
  const canvas = Object.assign(document.createElement("canvas"), { width: 48, height: 48 });
  canvas.getContext("2d").drawImage(image, 0, 0, 48, 48);
  const png = new Uint8Array(await (await new Promise((resolve) => canvas.toBlob(resolve, "image/png"))).arrayBuffer());
  const head = new DataView(new ArrayBuffer(22));
  [[2, 1], [4, 1], [10, 1], [12, 32]].forEach(([at, value]) => head.setUint16(at, value, true));
  head.setUint8(6, 48);
  head.setUint8(7, 48);
  head.setUint32(14, png.length, true);
  head.setUint32(18, 22, true);
  return new Uint8Array([...new Uint8Array(head.buffer), ...png]);
}

function readme(profile) {
  const { site, name } = profile;
  return `# ${name}'s dust site

This folder is a complete website with its own agent. Schools, clinics and housing societies near you can ask it whether a dusty job could start at another time or be damped down. It answers from your limits in rules.json, which stay on your server. Nothing changes until someone confirms in your site's own window, and every promise is signed.

## Put it online

You need Node.js 20 or newer and a free Cloudflare account. Open a terminal in this folder, then:

1. Sign in: \`npx wrangler login\`
2. Make the database: \`npx wrangler d1 create ${site}-diary\`. Copy the database_id it prints into wrangler.jsonc.
3. Set it up: \`npx wrangler d1 execute ${site}-diary --remote --file packages/kit/server/schema.sql\`
4. Make the key your promises are signed with: \`node packages/kit/make-key.mjs | npx wrangler secret put SIGNING_KEY\`
5. Choose a code for your inbox, and keep it to yourself: \`npx wrangler secret put OWNER_TOKEN\`
6. Publish: \`npx wrangler deploy\`. It prints your site's address.

Then tell the people near you that address.

## Change your day or your limits

- Your jobs and hours are in public/neighbour.json. Anyone can read them.
- Your limits are in rules.json. Only your server reads them.

Edit either one, then run \`npx wrangler deploy\` again.

## Your inbox

Some requests need a person: open your site, scroll to Inbox and enter your code.

## AI on your site

Visitors who chat with your site's assistant use their own AI key. To pay for them instead, set LLM_BASE_URL, LLM_MODEL and the secret LLM_API_KEY for any OpenAI-compatible provider. Each visitor gets 200 calls a day and the site 4,000, unless you set LLM_PER_VISITOR and LLM_PER_DAY.

## What's inside

- public/: the website. Its runtime, in public/runtime, is the open agentic web runtime, Apache License 2.0.
- packages/: the server and the dust maths, from Downwind, Apache License 2.0.
- worker.js and wrangler.jsonc: how Cloudflare runs it.
`;
}

async function download() {
  if (check().length) return;
  const made = document.getElementById("made");
  made.textContent = "Making your site…";
  try {
    const { profile, rules } = read();
    const bundle = await (await fetch(new URL("kit/bundle.json", import.meta.url))).json();
    const { placeholders: hold } = bundle;
    const network = profile.site.replace(/-/g, "_");
    const swaps = [[hold.origin, "https://example.invalid"], [hold.network, network], [hold.site, profile.site], [hold.name, profile.name], [hold.main, profile.theme.main]];
    const folder = `${profile.site}/`;
    const files = [];
    for (const [name, text] of Object.entries(bundle.files)) {
      if (name.startsWith("scenes/")) continue;
      files.push({ name: folder + name.split(hold.network).join(network), data: name.startsWith("public/") ? personalise(name, text, swaps) : text });
    }
    for (const [name, data] of Object.entries(bundle.binary)) files.push({ name: folder + name, data: Uint8Array.from(atob(data), (character) => character.charCodeAt(0)) });
    const icon = iconSvg(profile);
    files.push(
      { name: `${folder}public/neighbour.json`, data: JSON.stringify(profile, null, 2) },
      { name: `${folder}public/art.svg`, data: bundle.files[`scenes/${profile.art}.svg`] },
      { name: `${folder}public/icon.svg`, data: icon },
      { name: `${folder}public/favicon.ico`, data: await favicon(icon) },
      { name: `${folder}rules.json`, data: JSON.stringify(rules, null, 2) },
      { name: `${folder}worker.js`, data: `// Cloudflare runs this. Your limits come from rules.json, which is never served.\nimport profile from "./public/neighbour.json";\nimport rules from "./rules.json";\nimport { neighbourWorker } from "./packages/kit/worker.js";\n\nexport default neighbourWorker(profile, rules);\n` },
      { name: `${folder}wrangler.jsonc`, data: `{\n  "name": "${profile.site}",\n  "main": "worker.js",\n  "compatibility_date": "2026-12-01",\n  "assets": { "directory": "./public", "binding": "ASSETS", "run_worker_first": ["/api/*"], "html_handling": "none" },\n  "d1_databases": [{ "binding": "DB", "database_name": "${profile.site}-diary", "database_id": "PASTE THE ID FROM wrangler d1 create HERE" }]\n}\n` },
      { name: `${folder}package.json`, data: `${JSON.stringify({ name: profile.site, private: true, type: "module" }, null, 2)}\n` },
      { name: `${folder}README.md`, data: readme(profile) },
    );
    const zip = await makeZip(files);
    const link = element("a", { href: URL.createObjectURL(zip), download: `${profile.site}-site.zip` }, "Download again");
    link.click();
    made.replaceChildren(`Your site is ready (${Math.round(zip.size / 1024)} KB). `, link);
  } catch (error) {
    console.error(error);
    made.textContent = "Something went wrong making your site. Try again.";
  }
}

setUp();
