// The neighbour's own page: the day's work, a form to ask for a change, and the inbox.
import { Api } from "./api.js";
import { changeWords, clock, element, longDate } from "./words.js";
import { dress } from "./look.js";

const at = (id) => document.getElementById(id);
const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const VERDICTS = { accept: "Agreed", counter: "Offered something else", person: "Waiting for you", refuse: "Said no" };

class Page {
  /** The day to show: the one in the link, or tomorrow at the site. */
  static firstDate(profile, params) {
    const given = params.get("date");
    if (/^\d{4}-\d{2}-\d{2}$/.test(given || "") && !Number.isNaN(Date.parse(given))) return given;
    return addDays(new Date(Date.now() + profile.utcOffset * 3_600_000).toISOString().slice(0, 10), 1);
  }

  static async start() {
    const profile = await Api.profile();
    Page.profile = profile;
    dress(profile);
    // Downwind links here with the visitor's copy of the demo day. The part after "#" is
    // never sent to a server.
    const params = new URLSearchParams(location.hash.slice(1));
    Api.keepVisit(params.get("visit"));
    Page.date = Page.firstDate(profile, params);
    at("what").textContent = profile.what;
    at("about").textContent = profile.about;
    at("fictional").hidden = !profile.fictional;
    at("inbox-note").textContent = profile.fictional
      ? `You're looking over the ${profile.contact.toLowerCase()}'s shoulder. This is your own copy for 24 hours, so try it. On a real site this needs the owner's code.`
      : "Requests that need a person wait here.";
    at("owner-form").hidden = profile.fictional === true;
    at("date").addEventListener("change", () => at("date").value && Page.go(at("date").value));
    at("day-before").addEventListener("click", () => Page.go(addDays(Page.date, -1)));
    at("day-after").addEventListener("click", () => Page.go(addDays(Page.date, 1)));
    at("ask-form").addEventListener("submit", Page.ask);
    at("ask-form").addEventListener("change", () => { at("start").disabled = at("ask-form").elements.change.value !== "shift"; });
    at("ask-close").addEventListener("click", () => Page.closeAsk());
    at("owner-form").addEventListener("submit", (event) => { event.preventDefault(); Page.owner = at("owner").value; Page.drawInbox(); });
    window.addEventListener("dustline-changed", () => Page.refresh());
    // Another tab, or Downwind's window, may have changed the day.
    window.addEventListener("focus", () => Page.refresh());
    await Page.go(Page.date);
  }

  static async go(date) {
    Page.date = date;
    at("date").value = date;
    Page.closeAsk(false);
    await Page.refresh();
  }

  static async refresh() {
    const day = await Api.diary({ date: Page.date }).catch(() => ({ ok: false, reason: "The diary could not be read. Check your connection and reload." }));
    Page.drawDay(day);
    if (Page.profile.fictional || Page.owner) await Page.drawInbox();
  }

  static drawDay(day) {
    const { profile } = Page;
    if (!day.ok) {
      at("day-words").textContent = day.reason;
      at("chart").replaceChildren();
      at("jobs").replaceChildren();
      return;
    }
    const { jobs, open } = day.diary;
    const planned = new Map(profile.jobs.map((job) => [job.id, job]));
    at("day-words").textContent = jobs.length
      ? `${longDate(Page.date)}. Open ${clock(open[0])} to ${clock(open[1])}.`
      : `${longDate(Page.date)}. We're closed, so no dusty work.`;
    const span = open[1] - open[0];
    const place = (start, end) => `left:${((start - open[0]) / span) * 100}%;width:${((end - start) / span) * 100}%`;
    at("chart").setAttribute("aria-label", jobs.map((job) => `${job.label}, ${clock(job.start)} to ${clock(job.end)}${job.damped ? ", damped down" : ""}`).join(". ") || "No work");
    at("chart").replaceChildren(
      ...Array.from({ length: span + 1 }, (_, index) => element("span", { class: "tick", style: `left:${(index / span) * 100}%` }, (open[0] + index) % 3 ? "" : clock(open[0] + index))),
      ...jobs.flatMap((job) => {
        const before = planned.get(job.id);
        return [
          before && before.start !== job.start ? element("span", { class: "was", style: place(before.start, before.end) }) : null,
          element("span", { class: `block ${job.damped ? "damped" : ""}`, style: place(job.start, job.end) }, element("span", {}, job.label)),
        ].filter(Boolean);
      }));
    at("jobs").replaceChildren(...jobs.map((job) => {
      const before = planned.get(job.id);
      const moved = before && before.start !== job.start;
      const changed = moved ? `Moved from ${clock(before.start)} for a neighbour` : job.damped && !before?.damped ? "Damped down for a neighbour" : "";
      return element("li", {},
        element("div", {}, element("strong", {}, job.label), element("span", {}, `${clock(job.start)} to ${clock(job.end)}`),
          changed ? element("span", { class: "promise" }, changed) : null),
        job.can.length && !changed ? element("button", { type: "button", onclick: () => Page.openAsk(job) }, "Ask us to change this") : null);
    }));
  }

  static openAsk(job) {
    Page.job = job;
    const [from, to] = Page.profile.open;
    const form = at("ask-form");
    at("ask-job").textContent = `${job.label}, ${clock(job.start)} to ${clock(job.end)}`;
    at("shift-choice").hidden = !job.can.includes("shift");
    at("damp-choice").hidden = !job.can.includes("damp");
    form.elements.change.value = job.can[0];
    at("start").replaceChildren();
    for (let hour = from; hour + job.end - job.start <= to; hour += 1) {
      if (hour !== job.start) at("start").append(element("option", { value: hour, selected: hour === job.start + 3 }, clock(hour)));
    }
    at("start").disabled = job.can[0] !== "shift";
    at("answer").replaceChildren();
    at("ask").hidden = false;
    at("ask-title").focus();
    at("ask").scrollIntoView({ block: "nearest" });
  }

  static closeAsk(focus = true) {
    at("ask").hidden = true;
    if (focus) at("diary-title").scrollIntoView({ block: "nearest" });
  }

  static async ask(event) {
    event.preventDefault();
    const change = event.target.elements.change.value;
    const offer = await Api.consider({ date: Page.date, jobId: Page.job.id, change, start: change === "shift" ? Number(at("start").value) : undefined })
      .catch(() => ({ ok: false, reason: "We couldn't reach our server. Nothing was changed." }));
    Page.showAnswer(offer);
    Page.refresh();
  }

  static showAnswer(offer) {
    if (!offer.ok) return at("answer").replaceChildren(element("p", { class: "problem" }, offer.reason));
    const agreed = ["accept", "counter"].includes(offer.verdict);
    at("answer").replaceChildren(element("p", { class: "says" }, offer.say), agreed
      ? element("button", {
        type: "button", class: "main", onclick: async (event) => {
          event.target.disabled = true;
          const done = await Api.commit(offer.offerId, "").catch(() => ({ ok: false, reason: "We couldn't reach our server. Check the diary before trying again." }));
          at("answer").replaceChildren(element("p", { class: done.ok ? "says" : "problem" }, done.ok ? "Done. The diary above has changed." : done.reason));
          Page.refresh();
        },
      }, "Confirm this change") : null);
    return undefined;
  }

  static async drawInbox() {
    const inbox = await Api.inbox(Page.owner).catch(() => ({ ok: false, reason: "The inbox could not be read." }));
    const list = at("requests");
    if (!inbox.ok) return list.replaceChildren(element("li", { class: "problem" }, inbox.reason));
    at("owner-form").hidden = true;
    if (!inbox.requests.length) return list.replaceChildren(element("li", { class: "empty" }, "Nobody has asked for anything yet."));
    list.replaceChildren(...inbox.requests.map((request) => element("li", { class: request.verdict },
      element("div", {},
        element("strong", {}, changeWords(request.promised ? { ...request.offer, label: request.asked.label, from: request.asked.from } : request.asked)),
        element("span", {}, `${longDate(request.date)}${request.madeTo ? `, for ${request.madeTo}` : ""}`),
        element("span", { class: "promise" }, request.promised ? "Promised" : VERDICTS[request.verdict])),
      request.verdict === "person" ? element("div", { class: "buttons" },
        element("button", { type: "button", class: "main", onclick: () => Page.decide(request, "yes") }, "Yes, we can"),
        element("button", { type: "button", onclick: () => Page.decide(request, "no") }, "No, sorry")) : null)));
    return undefined;
  }

  static async decide(request, answer) {
    const result = await Api.answer(request.offerId, answer, Page.owner);
    if (!result.ok) at("inbox-note").textContent = result.reason;
    await Page.refresh();
    at("inbox-title").tabIndex = -1;
    at("inbox-title").focus();
  }
}

await Page.start();
// The page works without the assistant, so it loads last and may fail on its own.
import("./assistant.js").then(({ startAssistant }) => startAssistant(Page.profile)).catch((error) => console.error(error));
