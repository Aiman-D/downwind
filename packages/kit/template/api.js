// Talks to this site's own server, and keeps the visitor's copy of the demo day.
// Both the page and the action bridge use it, so they share one set of rules.

const BASE = new URL("./", import.meta.url);
const VISIT_KEY = "dustline-visit";
const VISIT = /^[A-Za-z0-9-]{16,64}$/;

export class Api {
  /** This site's public profile. */
  static async profile() {
    Api.loaded ||= fetch(new URL("neighbour.json", BASE)).then((response) => {
      if (!response.ok) throw new Error("This site's details could not be read.");
      return response.json();
    });
    return Api.loaded;
  }

  /**
   * The visit id to use: the one given, or this browser's own. It only picks which copy of
   * the demo day to show. A real site ignores it.
   */
  static visit(given) {
    if (VISIT.test(given || "")) return given;
    try {
      const saved = localStorage.getItem(VISIT_KEY);
      if (VISIT.test(saved || "")) return saved;
    } catch { /* storage can be turned off */ }
    Api.own ||= crypto.randomUUID();
    Api.keepVisit(Api.own);
    return Api.own;
  }

  static keepVisit(visit) {
    if (!VISIT.test(visit || "")) return;
    try { localStorage.setItem(VISIT_KEY, visit); } catch { /* the visit lasts for this page */ }
  }

  static async call(path, { body, owner } = {}) {
    const response = await fetch(new URL(`api/${path}`, BASE), {
      method: body ? "POST" : "GET",
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(owner ? { Authorization: `Bearer ${owner}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return { ok: false, status: response.status, reason: data.reason || "This site's server did not answer. Nothing was changed." };
    return { ok: true, ...data };
  }

  static diary({ date, visit }) {
    return Api.call(`diary?${new URLSearchParams({ date, visit: Api.visit(visit) })}`);
  }

  static consider({ visit, caller, ...request }) {
    return Api.call("consider", { body: { ...request, visit: Api.visit(visit), caller } });
  }

  static offer(id) {
    return Api.call(`offer?${new URLSearchParams({ id })}`);
  }

  static commit(offerId, madeTo) {
    return Api.call("commit", { body: { offerId, madeTo } });
  }

  static inbox(owner) {
    return Api.call(`inbox?${new URLSearchParams({ visit: Api.visit() })}`, { owner });
  }

  static answer(offerId, answer, owner) {
    return Api.call("answer", { body: { offerId, answer }, owner });
  }
}
