// Everything that leaves this site for a neighbour goes through here. Nothing is fetched
// from a neighbour, not even its public files, before the visitor has agreed to it.

import { verifyReceipt } from "./dustline/receipts.js";
import { plainRequest, whyBlocked } from "./guard.js";
import { ActionBridgeClient, sameOriginAsset } from "./runtime/action-transport.js";

/** The neighbour's window opens in the visitor's own click, so browsers allow it. */
const WINDOW = "popup,width=560,height=760";
const uuid = () => crypto.randomUUID();

export class Contact {
  /** askConsent: async ({id, text}) => boolean, from the page. */
  constructor({ store, visit, secrets, askConsent }) {
    Object.assign(this, { store, visit, secrets, askConsent });
    this.known = new Map();
  }

  /** The request a neighbour needs, and nothing else. */
  request(ask) {
    const { date } = this.store.day;
    return { date, jobId: ask.jobId, change: ask.change, ...(ask.change === "shift" ? { start: `${String(ask.start).padStart(2, "0")}:00` } : {}) };
  }

  /** What the outgoing check needs to know about one ask. */
  subject(ask) {
    return { ...ask, date: this.store.day.date, end: ask.start + ask.hours };
  }

  words(ask) { return plainRequest(this.subject(ask)); }

  whyBlocked(text, ask) { return whyBlocked(text, this.subject(ask), this.secrets()); }

  /** A neighbour's public manifest, read once the visitor has agreed to contact it. */
  async describe(neighbour) {
    if (this.known.has(neighbour.id)) return this.known.get(neighbour.id);
    const base = neighbour.url.replace(/\/$/, "");
    const response = await fetch(`${base}/agent-manifest.json`, { signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`${neighbour.name}'s site answered ${response.status}.`);
    const manifest = await response.json();
    if (manifest.actions?.version !== 1 || !manifest.actions.agentTools?.includes("consider_change")) throw new Error(`${neighbour.name}'s site doesn't take dust requests.`);
    const about = {
      brand: String(manifest.brand || neighbour.name), origin: new URL(base).origin,
      bridge: sameOriginAsset(base, manifest.actions.bridge), key: sameOriginAsset(base, manifest.dustline?.receiptKey || "./api/key"),
    };
    this.known.set(neighbour.id, about);
    return about;
  }

  /** Run one of the neighbour's shared reads, on the neighbour's own origin. */
  async read(neighbour, name, args) {
    const { bridge, brand } = await this.describe(neighbour);
    const client = new ActionBridgeClient(bridge, brand);
    try {
      await client.connect();
      return await client.request("execute", { name, args, requestId: uuid(), slyData: { visit_id: this.visit } });
    } finally { client.dispose(); }
  }

  /** Ask one neighbour without any AI: the visitor sees the words, then they are sent. */
  async ask(ask) {
    const { store } = this;
    const neighbour = store.neighbour(ask.neighbour);
    const text = this.words(ask);
    const blocked = this.whyBlocked(text, ask);
    if (blocked) return store.updateAsk(neighbour.id, { ask, status: "failed", note: `Nothing was sent. ${blocked}` });
    store.updateAsk(neighbour.id, { ask, status: "consent", text, byAgent: false });
    if (!await this.askConsent({ id: neighbour.id, text })) return store.updateAsk(neighbour.id, { status: "declined" });
    return this.send(ask);
  }

  async send(ask) {
    const { store } = this;
    const neighbour = store.neighbour(ask.neighbour);
    store.updateAsk(neighbour.id, { ask, status: "asking", note: "" });
    try { this.answered(ask, await this.read(neighbour, "consider_change", this.request(ask))); }
    catch (error) { store.updateAsk(neighbour.id, { status: "failed", note: `${neighbour.name}'s site could not be reached. ${error.message}` }); }
  }

  /** Record a neighbour's answer, from the direct path or from the agents. */
  answered(ask, result) {
    const { store } = this;
    const id = ask.neighbour;
    if (result?.ok !== true) return store.updateAsk(id, { ask, status: "failed", note: result?.reason || "They sent an answer that couldn't be read." });
    const wanted = this.request(ask), { asked, offer, verdict } = result;
    const same = result.date === wanted.date && asked?.jobId === wanted.jobId && asked.change === wanted.change && (wanted.change === "damp" || asked.start === ask.start);
    if (!same) return store.updateAsk(id, { ask, status: "failed", note: "The answer was about a different change, so it was left out." });
    const usable = offer && offer.jobId === ask.jobId && ["shift", "damp"].includes(offer.change) && Number.isInteger(offer.start);
    const status = verdict === "person" ? "waiting" : ["accept", "counter"].includes(verdict) && usable ? "offered" : "refused";
    return store.updateAsk(id, { ask, status, offer: usable ? offer : null, offerId: String(result.offerId || ""), counter: verdict === "counter", say: String(result.say || "").slice(0, 300), note: "" });
  }

  /** Ask again after a person had to decide. The neighbour returns the decided answer. */
  async checkAgain(id) {
    const { ask } = this.store.asks.get(id);
    try { this.answered(ask, await this.read(this.store.neighbour(id), "consider_change", this.request(ask))); }
    catch (error) { this.store.updateAsk(id, { note: `Their site could not be reached. ${error.message}` }); }
  }

  /**
   * Confirm an offer in the neighbour's own window. Call this straight from a click.
   * The promise counts only when its signature and every detail match the offer.
   */
  async confirm(id) {
    const { store } = this;
    const neighbour = store.neighbour(id), entry = store.asks.get(id), about = this.known.get(id);
    if (!about) return this.checkAgain(id);
    const opened = window.open(about.bridge, "_blank", WINDOW);
    if (!opened) return store.updateAsk(id, { note: "Your browser blocked their window. Allow pop-ups for this page and try again." });
    this.opened = opened;
    store.updateAsk(id, { status: "confirming", note: "" });
    const client = new ActionBridgeClient(about.bridge, about.brand);
    let result;
    try {
      await client.connect(true);
      result = await client.request("execute", { name: "confirm_change", args: { offerId: entry.offerId }, requestId: uuid(), slyData: {} });
    } catch { result = null; } finally { client.dispose(); this.opened = null; }
    // With no reply the promise may or may not exist, so look before saying anything.
    if (!result) result = await this.findPromise(neighbour, entry);
    if (!result.ok) return store.updateAsk(id, { status: result.gone ? "refused" : "offered", note: result.reason });
    const problem = await this.checkReceipt(neighbour, entry, result.receipt);
    if (problem) return store.updateAsk(id, { status: "failed", note: problem });
    return store.updateAsk(id, { status: "promised", receipt: result.receipt, note: "" });
  }

  /** Look in the neighbour's diary for a promise whose reply never arrived. */
  async findPromise(neighbour, entry) {
    try {
      const day = await this.read(neighbour, "get_dust_diary", { date: this.store.day.date });
      const receipt = day.promises?.find?.((one) => one?.promise?.id === entry.offerId);
      return receipt ? { ok: true, receipt } : { ok: false, reason: "Their window closed before anyone confirmed. Nothing was changed." };
    } catch { return { ok: false, reason: `We lost touch with ${neighbour.name}. Open their site to see whether the change went through.` }; }
  }

  async checkReceipt(neighbour, entry, receipt) {
    const { promise } = receipt || {};
    const { offer } = entry;
    const about = this.known.get(neighbour.id);
    const matches = promise && promise.id === entry.offerId && promise.date === this.store.day.date && promise.origin === about.origin
      && promise.jobId === offer.jobId && promise.change === offer.change && promise.start === offer.start;
    if (!matches) return "Their promise doesn't match the offer, so it isn't counted.";
    try {
      const key = await (await fetch(about.key, { signal: AbortSignal.timeout(10_000) })).json();
      if (await verifyReceipt(receipt, key)) return "";
    } catch { /* said below */ }
    return "Their signature could not be checked, so this isn't counted as a promise.";
  }

  /** A link to the neighbour's own page, showing this visitor's copy of the day. */
  link(neighbour) {
    return `${neighbour.url.replace(/\/$/, "")}/#${new URLSearchParams({ date: this.store.day.date, visit: this.visit })}`;
  }
}
