// Connects Downwind's agents to the page. The page works the same without them.
import { setActionWindowPrompt } from "./runtime/action-transport.js";

export class Agents {
  /** Boot the runtime. Returns null when it can't load. */
  static async start(app) {
    const base = new URL("./", import.meta.url).href;
    const { boot } = await import("./runtime/index.js");
    const { engine } = await boot("#agent-app", { originUrl: base, sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", base).href });
    // The runtime's chat box has only a placeholder, which screen readers may not announce.
    document.querySelector("#agent-app .ns-input")?.setAttribute("aria-label", "Ask Downwind's agents");
    const agents = new Agents(app, engine);
    agents.funded = await fetch(new URL("api/llm/status", base)).then((reply) => reply.json()).then((reply) => reply.available === true).catch(() => false);
    agents.greet();
    return agents;
  }

  constructor(app, engine) {
    this.app = app;
    this.engine = engine;
    this.keepVisit();
    // Wind draws the links: an agent is never even offered a neighbour who isn't upwind at
    // the hours that matter, and a call to one is refused. The others come with their words.
    engine.peerGate = (url) => {
      const ask = app.openAsks().find((one) => app.store.neighbour(one.neighbour).network === url);
      return ask ? { words: app.contact.words(ask) } : { closed: "that neighbour isn't on today's list" };
    };
    engine.peerRequest = (url, text) => this.wording(url, text);
    engine.onConsent = (info) => this.consent(info);
    this.watchAnswers();
    // Downwind opens a neighbour's window itself, in the visitor's click.
    setActionWindowPrompt(({ origin }) => {
      const { opened } = app.contact;
      if (opened && app.store.neighbours.some((one) => one.url && new URL(one.url).origin === origin)) return Promise.resolve(opened);
      return Promise.reject(new Error("Confirm this from the neighbour's card on the page."));
    });
  }

  /** The visit id is the only private field, and a new chat must not lose it. */
  keepVisit() {
    const { engine, app } = this;
    const reset = engine.resetHistory.bind(engine);
    engine.slyData.visit_id = app.visit;
    engine.resetHistory = () => { reset(); engine.slyData.visit_id = app.visit; };
  }

  /** Whether there's a model to talk to: the site's own, or the visitor's key. */
  get ready() {
    const { engine } = this;
    const ownKey = Boolean(engine.byokKey) && engine.byokKey !== "demo";
    return engine.publisherFundedLLM ? this.funded : ownKey;
  }

  greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) first.textContent = this.ready
      ? "Tell me when people will be outdoors, ask who's upwind, or ask for a notice in Hindi or Marathi."
      : "No AI is switched on here, and the page works without it. To chat, add your own key in AI model settings.";
  }

  /**
   * Every message an agent wants to send is checked by code first. One that gives something
   * away, or leaves out what the neighbour needs, is swapped for the plain wording, and the
   * card says so.
   */
  wording(url, text) {
    const { app } = this;
    const ask = app.openAsks().find((one) => app.store.neighbour(one.neighbour).network === url);
    if (!ask) return text;
    const problem = app.contact.whyBlocked(text, ask);
    const sent = problem ? app.contact.words(ask) : text;
    app.store.updateAsk(ask.neighbour, { ask, status: "consent", text: sent, byAgent: true, note: "", swapped: problem });
    return sent;
  }

  /** Show the visitor the exact message and wait for their choice. */
  async consent(info) {
    const { app } = this;
    const ask = app.openAsks().find((one) => new URL(app.store.neighbour(one.neighbour).url).host === info.peerOrigin);
    if (!ask || app.store.asks.get(ask.neighbour)?.text !== info.requestText) return "decline";
    const yes = await app.askConsent({ id: ask.neighbour });
    app.store.updateAsk(ask.neighbour, { status: yes ? "asking" : "declined" });
    return yes ? "allow" : "decline";
  }

  /** Read answers from the neighbour's own action, never from what a model says about it. */
  watchAnswers() {
    const { engine, app } = this;
    const execute = engine.actions.execute.bind(engine.actions);
    engine.actions.execute = async (plan, ...rest) => {
      const receipts = await execute(plan, ...rest);
      plan.forEach(({ entry }, index) => {
        const neighbour = entry.name === "consider_change" && app.store.neighbours.find((one) => one.url?.replace(/\/$/, "") === entry.base);
        const ask = neighbour && app.store.asks.get(neighbour.id)?.ask;
        if (ask && receipts?.[index]?.status === "succeeded") app.contact.answered(ask, receipts[index].result);
      });
      return receipts;
    };
  }

  /** Give the agents one message and wait for the turn to end. */
  async turn(text) {
    const stream = this.engine.streamTurn(text);
    let answer = "";
    for await (const event of stream) if (event.type === "turn.completed") answer = event.result.text;
    return answer;
  }

  /**
   * Have the agents ask. A model that skips a neighbour gets another, narrower turn. Anyone
   * still not reached gets a button to ask without AI.
   */
  async ask(asks) {
    const { app } = this;
    const status = (ask) => app.store.asks.get(ask.neighbour)?.status;
    const left = () => asks.filter((ask) => !status(ask));
    let trouble = "";
    for (let turn = 0; turn < asks.length && left().length && !trouble; turn += 1) {
      const tools = left().map((ask) => ask.neighbour.replace(/-/g, "_")).join(" and ");
      try { await this.turn(`Ask the neighbours on the list: ${tools}.`); }
      catch (error) { trouble = error.message; }
    }
    for (const ask of asks) {
      if (status(ask) === "consent") app.panel.choose(ask.neighbour, false);
      if (!status(ask) || ["asking", "consent"].includes(status(ask))) {
        app.store.updateAsk(ask.neighbour, { ask, status: "failed", note: trouble || "The agents didn't get an answer this time." });
      }
      // The confirm button opens the neighbour's window straight from the click, so learn
      // where that window is now.
      else if (status(ask) === "offered") await app.contact.describe(app.store.neighbour(ask.neighbour)).catch(() => null);
    }
  }
}
