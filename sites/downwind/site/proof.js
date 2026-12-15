// The Proof page: the profile's seven interoperability checks (section 6), run live against
// Downwind's real runtime and network and Tern Tower's real site. The page only watches the
// runtime from outside; the one stand-in is the scripted model.
import { Contact } from "./contact.js";
import { decide } from "./scripted-model.js";
import { page } from "./page.js";
import { noticeFacts } from "./notice.js";
import { Engine, AgentNetwork, validateNetwork } from "./runtime/index.js";
import { selectTopRouter } from "./runtime/engine.js";
import { LlmClient } from "./runtime/llm.js";
import { Store, spot } from "./store.js";
import { savedDay } from "./weather.js";
import { element } from "./words.js";

const base = new URL("./", import.meta.url).href.replace(/\/$/, "");
const json = async (path) => (await fetch(new URL(path, import.meta.url))).json();
const at = (id) => document.getElementById(id);

const CHECKS = [
  ["publish", "Publishes a network of agents, and a manifest", "Downwind's manifest and its network of three agents load from this site with the open headers other sites need, and the runtime finds nothing wrong with them."],
  ["router", "Runs on your own key, or with no AI at all", "Bring your own key and it goes only to the provider you choose. Without one, every part of Downwind still works with fixed wording. A site may also offer a model it pays for, within limits."],
  ["internal", "One agent calls another, and a grounded capability", "The day desk hands the notice to the notice writer, which reads the real day from this page and writes it back. The page refuses a notice with a number that isn't in the facts."],
  ["remote", "Loads a neighbour's exact network after you approve, and runs it here", "Nothing is fetched from Tern Tower until you say yes. Then Downwind loads the network it named, from Tern Tower's own site, and runs it in this browser."],
  ["boundary", "The neighbour never gets your key and can't choose the model", "Tern Tower's manifest names a model route of its own. Its agents still run on the route this page chose, and nothing goes to Tern Tower's."],
  ["private", "Private details reach a neighbour only when allowed", "This chat holds the place's name as a private detail. Only the visit id is allowed to go on, so that is all Tern Tower's agents get."],
  ["stops", "Stops what it must, and says why", "A broken network, two networks calling each other in a loop, a request over its limit and a site that isn't allowed are all stopped, each with a clear reason."],
];

class Proof {
  async start() {
    at("checks").replaceChildren(...CHECKS.map(([id, title, about], index) => element("li", { id: `check-${id}`, class: "check-item waiting" },
      element("div", { class: "check-head" }, element("span", { class: "number" }, String(index + 1)), element("h2", {}, title), element("span", { class: "status" }, "Not run yet")),
      element("p", {}, about), element("dl", { class: "evidence" }))));
    at("run").addEventListener("click", () => this.run());
  }

  /** A fresh engine and a demo page state, as a visitor would have. */
  async prepare() {
    const [place, directory, day] = await Promise.all([json("data/place.json"), json("data/neighbours.json"), savedDay()]);
    const neighbours = directory.map((one) => ({ ...one, at: spot(place.neighbours[one.id]) }));
    const store = new Store({ place, day, activities: place.activities, neighbours });
    this.visit = crypto.randomUUID();
    const contact = new Contact({ store, visit: this.visit, secrets: () => [place.name, ...store.activities.map((one) => one.label)], askConsent: async () => true });
    this.notice = null;
    page.app = {
      store, contact,
      openAsks: () => store.view.asks,
      setActivities: (activities) => { store.set({ activities }); return { ok: true }; },
      showNotice: (language, text) => { this.notice = { language, text }; },
    };
    this.tern = neighbours.find((one) => one.id === "tern-tower");
    this.ternOrigin = new URL(this.tern.url).origin;
    this.ternAsk = store.view.asks.find((ask) => ask.neighbour === "tern-tower");

    const engine = new Engine({ originUrl: base, sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", import.meta.url).href });
    this.engine = engine;
    this.options = {};
    this.routers = [];
    this.peerContexts = [];
    this.answers = [];
    // Watch which model route each network gets, then give it the scripted model.
    const compile = engine._compile.bind(engine);
    engine._compile = async (from, manifest, entry, options = {}) => {
      const out = await compile(from, manifest, entry, options);
      this.routers.push({ network: entry.name, isTop: options.isTop === true, used: out.llm.baseUrl, key: Boolean(out.llm.apiKey), declared: manifest.llm_router?.base_url });
      out.llm = this.scripted(out.llm);
      return out;
    };
    // Watch the private details each network's agents are given.
    const makeCtx = engine._makeCtx.bind(engine);
    engine._makeCtx = (options) => {
      if (!options.isTop) this.peerContexts.push({ network: options.network.name, keys: Object.keys(options.slyData || {}) });
      return makeCtx(options);
    };
    engine.peerGate = (url) => (url === this.tern.network ? { words: contact.words(this.ternAsk) } : { closed: "it isn't part of these checks" });
    engine.peerRequest = (url, text) => (url === this.tern.network && contact.whyBlocked(text, this.ternAsk) ? contact.words(this.ternAsk) : text);
    engine.onConsent = (info) => this.consent(info);
    const execute = engine.actions.execute.bind(engine.actions);
    engine.actions.execute = async (plan, ...rest) => {
      const receipts = await execute(plan, ...rest);
      plan.forEach(({ entry }, index) => this.answers.push({ name: entry.name, base: entry.base, receipt: receipts?.[index] }));
      return receipts;
    };
    await engine.loadTop();
  }

  /** The scripted model, keeping the route the runtime chose, so nothing else changes. */
  scripted(real) {
    let sequence = 0;
    return {
      baseUrl: real.baseUrl, apiKey: real.apiKey, mock: real.mock, publisherFunded: real.publisherFunded, trace: real.trace,
      chat: async ({ messages, tools }) => {
        const reply = decide({ messages, tools }, this.options);
        if (reply.text) return { content: reply.text, toolCalls: [] };
        return { content: "", toolCalls: reply.calls.map(([name, args]) => ({ id: `call-${++sequence}`, type: "function", function: { name, arguments: JSON.stringify(args) } })) };
      },
    };
  }

  /** The real consent card. Nothing reaches the neighbour before an answer here. */
  consent(info) {
    return new Promise((resolve) => {
      at("card-where").textContent = `To ${info.peerLabel} at ${info.peerOrigin}:`;
      at("card-words").textContent = info.requestText;
      at("card").hidden = false;
      at("card-title").focus();
      const answer = (yes) => {
        at("card").hidden = true;
        this.approvedAt = performance.now();
        resolve(yes ? "always" : "decline");
      };
      at("card-yes").onclick = () => answer(true);
      at("card-no").onclick = () => answer(false);
    });
  }

  report(id, status, evidence) {
    const item = at(`check-${id}`);
    item.className = `check-item ${status}`;
    item.querySelector(".status").textContent = { passed: "Passed", failed: "Failed", note: "Passed, with a note", running: "Running…" }[status];
    item.querySelector(".evidence").replaceChildren(...evidence.flatMap(([term, detail]) => [element("dt", {}, term), element("dd", {}, detail)]));
  }

  async check(id, run) {
    this.report(id, "running", []);
    try {
      const { status = "passed", evidence } = await run();
      this.report(id, status, evidence);
      return status;
    } catch (error) {
      console.error(error);
      this.report(id, "failed", [["What went wrong", error.message]]);
      return "failed";
    }
  }

  async run() {
    at("run").disabled = true;
    at("summary").textContent = "Running…";
    try {
      await this.prepare();
      const results = [];
      for (const [id] of CHECKS) results.push(await this.check(id, () => this[id]()));
      const failed = results.filter((one) => one === "failed").length;
      at("summary").textContent = failed ? `${failed} of 7 checks failed.` : `All 7 checks passed${results.includes("note") ? ", one with a note" : ""}.`;
    } catch (error) {
      console.error(error);
      at("summary").textContent = `The checks couldn't start: ${error.message}`;
    } finally { at("run").disabled = false; }
  }

  async publish() {
    const files = ["agent-manifest.json", "downwind.network.json", "links.json"];
    const replies = await Promise.all(files.map((file) => fetch(new URL(file, import.meta.url), { cache: "no-store" })));
    const open = replies.map((reply, index) => `${files[index]}: ${reply.status}, Access-Control-Allow-Origin ${reply.headers.get("access-control-allow-origin") || "missing"}`);
    const [manifest, config] = await Promise.all(replies.slice(0, 2).map((reply) => reply.json()));
    const { errors } = validateNetwork(new AgentNetwork(config, "downwind"));
    const agents = config.tools.filter((tool) => tool.instructions).map((tool) => tool.name);
    const ok = replies.every((reply) => reply.ok && reply.headers.get("access-control-allow-origin") === "*") && !errors.length && agents.length >= 2 && manifest.networks[0].front_man === "day_desk";
    if (!ok) throw new Error(errors.join(" ") || "A public file is missing or closed to other sites.");
    return { evidence: [["Files", open.join(". ")], ["Agents", `${agents.join(", ")}, with ${manifest.networks[0].front_man} in front`], ["Runtime's verdict", "No errors"]] };
  }

  async router() {
    const { manifest } = this.engine.top;
    const declared = manifest.llm_router;
    const top = this.routers.find((one) => one.isTop);
    const withKey = selectTopRouter(manifest, "", "a-visitor-key");
    if (top.key || withKey.baseUrl !== declared.byok_router) throw new Error("The routes are not what the manifest says.");
    const evidence = [
      ["With your own key", `${withKey.baseUrl}, or any provider you pick in AI model settings. The key stays in your browser and goes only there.`],
    ];
    if (!declared.publisher_funded) {
      return { evidence: [...evidence,
        ["Without a key", "This site offers no model of its own. Every part of Downwind still works, with fixed wording, and the settings ask for a key before any AI is used."],
        ["These checks ran on", "the scripted model, so they need no key."]] };
    }
    evidence.push(["The site's own model", `${declared.base_url}. It never receives a visitor's key.`]);
    if (top.used !== declared.base_url) throw new Error("This page didn't start on the site's own route.");
    const available = await fetch(new URL("api/llm/status", import.meta.url)).then((reply) => reply.json()).then((reply) => reply.available === true).catch(() => false);
    if (!available) return { status: "note", evidence: [...evidence, ["Live call", "The site's own model is switched off right now. The checks below use the scripted model."]] };
    const llm = new LlmClient({ baseUrl: declared.base_url, apiKey: "", trace: this.engine.trace, mock: false, publisherFunded: true });
    const reply = await llm.chat({ model: this.engine.callerModel(), messages: [{ role: "user", content: "Reply with one word: ready" }], tools: [], origin: new URL(base).host });
    return { evidence: [...evidence, ["Live call", `The site's model answered: "${String(reply.content).slice(0, 60)}"`]] };
  }

  async internal() {
    const from = this.engine.trace.events.length;
    this.options = {};
    await this.engine.runTurn("Write the notice for parents.", { slyData: { visit_id: this.visit } });
    const events = this.engine.trace.events.slice(from);
    const agents = events.filter((event) => event.kind === "agent" && event.phase === "start").map((event) => event.agent);
    const tools = events.filter((event) => event.kind === "tool" && event.phase === "start").map((event) => event.tool);
    const refused = this.answers.find((one) => one.name === "set_notice" && one.receipt?.result?.ok === false);
    if (!agents.includes("day_desk") || !agents.includes("notice_writer") || !tools.includes("website_get_notice_facts") || !this.notice) throw new Error(`Agents that ran: ${agents.join(", ")}. Tools: ${tools.join(", ")}.`);
    const facts = noticeFacts(page.app.store);
    return {
      evidence: [
        ["Agents, in order", agents.join(" → ")],
        ["Grounded capability", `website_get_notice_facts read ${facts.activities.length} activities for ${facts.place} from this page`],
        ["The page's check", refused ? `It refused the first notice: "${refused.receipt.result.reason}"` : "The first notice was accepted"],
        ["Notice written", this.notice.text.split("\n").filter(Boolean).slice(0, 3).join(" · ")],
      ],
    };
  }

  async remote() {
    const before = performance.getEntriesByType("resource").filter((entry) => entry.name.startsWith(this.ternOrigin)).length;
    const start = performance.now();
    this.options = {};
    this.approvedAt = null;
    await this.engine.runTurn("Ask the neighbours on the list: tern_tower.", { slyData: { visit_id: this.visit, place_name: page.app.store.place.name } });
    if (this.approvedAt === null) throw new Error("No consent card was shown.");
    const contacts = performance.getEntriesByType("resource").filter((entry) => entry.name.startsWith(this.ternOrigin) && entry.startTime >= start);
    const early = contacts.filter((entry) => entry.startTime < this.approvedAt);
    const fetched = this.engine.trace.events.find((event) => event.kind === "remote_fetch" && event.phase === "end" && event.fetchedUrls);
    const ran = this.engine.trace.events.filter((event) => event.kind === "agent" && event.phase === "start" && event.network === "tern_tower");
    const answer = this.answers.find((one) => one.name === "consider_change" && one.base === this.ternOrigin)?.receipt?.result;
    let wrongName = "";
    try { await this.engine.resolveRemote(`${this.ternOrigin}/not_tern_tower`, [], null); } catch (error) { wrongName = error.message; }
    if (before || early.length || !fetched || !ran.length || !answer?.ok || !wrongName) throw new Error(`Contacted early: ${early.length}. Loaded: ${Boolean(fetched)}. Ran: ${ran.length}. Answer: ${JSON.stringify(answer)}`);
    return {
      evidence: [
        ["Before you said yes", "No request to Tern Tower's site"],
        ["Then loaded", `${new URL(fetched.fetchedUrls.manifest).href} and ${new URL(fetched.fetchedUrls.hocon).href}`],
        ["Ran here", `Tern Tower's ${[...new Set(ran.map((event) => event.agent))].join(", ")}, in this browser`],
        ["Its answer", `${answer.verdict}: "${answer.say}"`],
        ["A network it didn't name", wrongName],
      ],
    };
  }

  async boundary() {
    const peer = this.routers.find((one) => one.network === "tern_tower");
    const top = this.routers.find((one) => one.isTop);
    const toItsRoute = performance.getEntriesByType("resource").filter((entry) => entry.name.startsWith(`${this.ternOrigin}/api/llm`));
    if (!peer || peer.used !== top.used || peer.key || toItsRoute.length) throw new Error(`Tern Tower ran on ${peer?.used}.`);
    const same = peer.declared === top.used;
    return {
      evidence: [
        ["Tern Tower's manifest names", `${peer.declared}${same ? ", the same default provider as Downwind's" : ""}`],
        ["Its agents ran on", `${peer.used}, the route this page chose${same ? "" : ", not Tern Tower's"}`],
        ["Key sent with them", "None in these checks. A key you save goes only to the provider you pick, for your own agents and the neighbour's alike."],
        ["Requests to Tern Tower's own model route", "None"],
      ],
    };
  }

  async private() {
    const atPeer = this.peerContexts.find((one) => one.network === "tern_tower");
    if (!atPeer || atPeer.keys.join() !== "visit_id") throw new Error(`Tern Tower's agents got: ${atPeer?.keys.join(", ") || "nothing"}`);
    return {
      evidence: [
        ["This chat held", "visit_id and place_name"],
        ["Allowed to go on", "visit_id only, by neighbour_desk's allow.to_downstream rule"],
        ["Tern Tower's agents got", atPeer.keys.join(", ")],
      ],
    };
  }

  async stops() {
    const config = await json("downwind.network.json");
    const broken = structuredClone(config);
    broken.tools[0].tools.push("ghost_desk");
    const invalid = validateNetwork(new AgentNetwork(broken, "downwind")).errors[0];
    const Registry = this.engine.registry.constructor;
    // The runtime's own loop check, on Tern Tower's agents calling back into Downwind.
    let loop = "";
    try { this.engine.registry.checkCycle([Registry.keyOf(base, "downwind"), Registry.keyOf(this.ternOrigin, "tern_tower")], base, "downwind"); } catch (error) { loop = error.message; }
    const from = this.engine.trace.events.length;
    this.options = { twice: true };
    await this.engine.runTurn("Ask the neighbours on the list: tern_tower.", { slyData: { visit_id: this.visit } });
    this.options = {};
    const limit = this.engine.trace.events.slice(from).find((event) => event.kind === "composition_limit")?.reason;
    let denied = "";
    try { await this.engine.resolveRemote("https://not-a-neighbour.example/dust", [], null); } catch (error) { denied = error.message; }
    const asked = performance.getEntriesByType("resource").some((entry) => entry.name.includes("not-a-neighbour.example"));
    if (!invalid || !loop || !limit || !denied || asked) throw new Error(`Invalid: ${invalid}. Loop: ${loop}. Limit: ${limit}. Denied: ${denied}.`);
    return { evidence: [["A broken network", invalid], ["A loop", `Downwind → Tern Tower → Downwind: ${loop}`], ["Over the limit", `Tern Tower asked twice in one message: the second was skipped, because ${limit}.`], ["A site that isn't allowed", `${denied} Nothing was sent to it.`]] };
  }
}

new Proof().start();
