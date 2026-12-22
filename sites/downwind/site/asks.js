// "The smallest favour": how far 0, 1, 2 or 3 requests would go, and a card for each one.
import { changeWords, clock, element } from "./words.js";

const NUMBERS = ["nobody", "one neighbour", "two neighbours", "three neighbours", "four neighbours", "five neighbours"];
const amount = (value) => (value < 1 ? "under 1" : `${Math.round(value)}`);
async function copy(button, text) {
  try { await navigator.clipboard.writeText(text); button.textContent = "Copied"; }
  catch { button.textContent = "Select the text and copy it"; }
}
const list = (names) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

export class AsksPanel {
  /** start(asks) begins asking; contact does the rest. */
  constructor({ root, store, contact, start, usesAi }) {
    Object.assign(this, { root, store, contact, start, usesAi });
    this.waiting = new Map();
    // One live region outside the panel, which is redrawn on every change, so a screen
    // reader hears each request's news once, in a few words.
    this.heard = new Map();
    this.voice = element("p", { class: "hidden", role: "status" });
    root.after(this.voice);
    store.addEventListener("change", (event) => event.detail !== "hour" && this.draw());
    this.draw();
  }

  /** Show the exact words on the neighbour's card and wait for the visitor's choice. */
  consent({ id }) {
    return new Promise((resolve) => {
      this.waiting.set(id, resolve);
      this.draw();
      // Cards asked for together each wait their turn: focus stays on the first one open.
      if (!document.activeElement?.closest?.(".ask.consent")) this.focusCard(this.root.querySelector(".ask.consent"));
    });
  }

  choose(id, yes) {
    const resolve = this.waiting.get(id);
    this.waiting.delete(id);
    resolve?.(yes);
    // The card redraws once the request moves on. Then go to the next card waiting for an
    // answer, or stay on this one, so keyboard users aren't dropped at the top of the page.
    setTimeout(() => this.focusCard(this.root.querySelector(".ask.consent") || this.root.querySelector(`[data-neighbour="${CSS.escape(id)}"]`)));
  }

  focusCard(card) {
    card?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    card?.querySelector("h3")?.focus({ preventScroll: true });
  }

  draw() {
    const { store } = this;
    const { view } = store;
    const focused = document.activeElement?.closest?.("[data-focus]")?.dataset.focus;
    const onCard = document.activeElement?.matches?.(".ask h3") ? document.activeElement.closest(".ask").dataset.neighbour : null;
    this.root.hidden = !view.worthAsking && !store.asks.size;
    if (this.root.hidden) return this.root.replaceChildren();
    const started = [...store.asks.values()].some((entry) => !["refused", "declined"].includes(entry.status));
    const cards = [...new Set([...store.asks.keys(), ...view.asks.map((ask) => ask.neighbour)])];
    const fresh = view.asks.filter((ask) => !store.asks.has(ask.neighbour));
    const parts = [
      element("h2", {}, "The smallest favour"),
      element("p", {}, `Neighbours would add about ${amount(view.now)} µg/m³ of PM10 while people are outdoors. Each row is what would be left.`),
      element("fieldset", { class: "favours", disabled: started }, element("legend", { class: "hidden" }, "How many neighbours to ask"),
        ...view.plans.map((plan, count) => element("label", { class: count === view.count ? "on" : "" },
          element("input", { type: "radio", name: "count", value: count, checked: count === view.count, "data-focus": `count-${count}`, onchange: () => store.setCount(count) }),
          element("span", { class: "who" }, count ? `Ask ${NUMBERS[count]}` : "Ask nobody", count === view.pick && count ? element("em", {}, "Enough") : null),
          element("span", { class: "left" }, element("i", { style: `width:${view.now ? (plan.added / view.now) * 100 : 0}%` }), element("b", {}, amount(plan.added)))))),
      ...cards.map((id) => this.card(id)),
      this.together(),
      fresh.length ? element("button", { type: "button", class: "main", "data-focus": "start", onclick: () => this.start(fresh) },
        `Ask ${list(fresh.map((ask) => store.neighbour(ask.neighbour).name))}`) : null,
      fresh.length ? element("p", { class: "hint" }, `You'll see the exact words before anything is sent. ${this.usesAi() ? "Your agents write them." : "No AI is used."}`) : null,
    ];
    this.root.replaceChildren(...parts.filter(Boolean));
    this.announce();
    if (focused) this.root.querySelector(`[data-focus="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
    if (onCard) this.root.querySelector(`[data-neighbour="${CSS.escape(onCard)}"] h3`)?.focus({ preventScroll: true });
    return undefined;
  }

  /** What every answer so far adds up to, once there are at least two. */
  together() {
    const { store } = this;
    const offers = [...store.asks].filter(([, entry]) => entry.status === "offered");
    const promised = [...store.asks.values()].filter((entry) => entry.status === "promised").length;
    if (!offers.length || offers.length + promised < 2) return null;
    const left = store.wouldLeave(Object.fromEntries(offers.map(([id, entry]) => [id, entry.offer])));
    return element("p", { class: "together" }, "Confirm ", offers.length > 2 ? "them all" : offers.length > 1 ? "both" : "this one too", ` and neighbours' dust drops from about ${amount(store.view.now)} to `, element("strong", {}, amount(left)), " µg/m³.");
  }

  announce() {
    const news = {
      asking: (name) => `Sent to ${name}. Waiting for their answer.`,
      offered: (name, entry) => (entry.counter ? `${name} offered something else.` : `${name} said yes. Confirm it in their window.`),
      waiting: (name) => `${name} passed it to a person to decide.`,
      confirming: (name) => `Finish in ${name}'s window.`,
      writing: (name) => `${name} has no agentic site. A message to send them yourself is ready.`,
      promised: (name) => `${name} has promised the change.`,
      refused: (name) => `${name} said no.`,
      declined: (name) => `Nothing was sent to ${name}.`,
      failed: (name) => `No answer from ${name} yet.`,
    };
    const lines = [];
    for (const [id, entry] of this.store.asks) {
      if (this.heard.get(id) === entry.status) continue;
      this.heard.set(id, entry.status);
      const say = news[entry.status];
      if (say) lines.push(say(this.store.neighbour(id).name, entry));
    }
    if (lines.length) this.voice.textContent = lines.join(" ");
  }

  card(id) {
    const { store, contact } = this;
    const neighbour = store.neighbour(id);
    const entry = store.asks.get(id);
    const ask = entry?.ask || store.view.asks.find((one) => one.neighbour === id);
    const status = entry?.status || "idle";
    const button = (words, act, main = false) => element("button", { type: "button", class: main ? "main" : "", "data-focus": `${id}-${words}`, onclick: act }, words);
    const buttons = (...all) => element("div", { class: "buttons" }, ...all);
    const says = entry?.say ? element("blockquote", {}, entry.say) : null;
    const clears = (change) => `This clears about ${amount(Math.max(0, store.view.left - store.wouldLeave({ [id]: change })))} of the ${amount(store.view.now)} µg/m³.`;
    const site = neighbour.url ? element("a", { href: contact.link(neighbour), target: "_blank", rel: "noopener" }, `Open ${neighbour.name}'s site`) : null;
    const skip = () => { store.updateAsk(id, { status: "refused", skip: true }); };

    const body = {
      idle: () => [element("p", {}, `Clears about ${amount(ask.clears)} of the ${amount(store.view.now)} µg/m³.`)],
      consent: () => [
        element("p", {}, `Send this to ${neighbour.name}${neighbour.url ? ` (${new URL(neighbour.url).host})` : ""}?`),
        element("blockquote", {}, entry.text),
        entry.swapped ? element("p", { class: "hint" }, `We replaced your agent's wording. ${entry.swapped}`) : null,
        element("p", { class: "hint" }, "That's all they get. Your name, your plans and who'll be there stay here."),
        buttons(button("Send it", () => this.choose(id, true), true), button("Don't send", () => this.choose(id, false))),
      ],
      asking: () => [element("p", { class: "busy" }, "Waiting for their answer…")],
      offered: () => [
        element("p", { class: "verdict" }, entry.counter ? "They offered something else" : "They said yes"), says,
        element("p", {}, clears(entry.offer)),
        element("p", { class: "hint" }, "Nothing changes until you confirm it in their own window."),
        buttons(button(`Confirm with ${neighbour.name}`, () => contact.confirm(id), true), button("No thanks", skip)),
      ],
      confirming: () => [element("p", { class: "busy" }, `Finish in ${neighbour.name}'s window…`)],
      waiting: () => [
        element("p", { class: "verdict" }, "A person has to decide"), says,
        neighbour.fictional ? element("p", { class: "hint" }, `In this demo, that's you. Open their site, answer the request in their inbox, then come back.`) : null,
        buttons(button("Check for an answer", () => contact.checkAgain(id), true), site),
      ],
      writing: () => [
        element("p", {}, `${neighbour.name} has no agentic site yet, so send them this yourself. Change it as you like.`),
        element("textarea", { rows: 6, "aria-label": `Message for ${neighbour.name}`, oninput: (event) => { entry.text = event.target.value; } }, entry.text),
        buttons(button("Copy the message", (event) => copy(event.target, entry.text)), button("They agreed", () => store.updateAsk(id, { status: "promised", receipt: { promise: { ...ask, id: "" }, byHand: true } }), true), button("They said no", skip)),
      ],
      promised: () => [
        element("p", { class: "verdict" }, entry.receipt?.byHand ? "They agreed" : "Promised, and the signature checks out"),
        element("p", {}, entry.receipt?.byHand ? "You noted this yourself, so there's no signed receipt." : `${neighbour.name} changed its day.`, " Downwind can't see whether a promise is kept, so look out of the window too."),
        entry.receipt?.byHand ? null : element("details", {}, element("summary", {}, "Signed receipt"), element("pre", {}, JSON.stringify(entry.receipt, null, 2))),
        entry.kept === undefined
          ? element("div", { class: "buttons" }, element("span", {}, "Afterwards, was it kept?"), button("Yes", () => store.updateAsk(id, { kept: true })), button("No", () => store.updateAsk(id, { kept: false })), site)
          : element("p", { class: "hint" }, entry.kept ? "You noted that it was kept." : "You noted that it wasn't kept. Next time, ask early or talk to them directly.", " ", element("button", { type: "button", class: "quiet", onclick: () => store.updateAsk(id, { kept: undefined }) }, "Change")),
      ],
      refused: () => [element("p", { class: "verdict" }, entry.skip && entry.offer ? "You turned this down" : "They said no"), says,
        !entry.skip ? buttons(button("Look for another way", skip)) : null],
      declined: () => [element("p", { class: "verdict" }, "You didn't send this"), buttons(button("Ask after all", () => contact.ask(ask)))],
      failed: () => [element("p", { class: "verdict" }, "No answer yet"), buttons(button("Try again without AI", () => contact.ask(ask), true))],
    }[status]();
    const shown = entry?.offer && ["offered", "promised", "confirming"].includes(status) ? { ...entry.offer, label: ask.label, from: ask.from } : ask;
    return element("article", { class: `ask ${status}`, "data-neighbour": id, "aria-label": neighbour.name },
      element("h3", { tabindex: "-1" }, neighbour.name),
      element("p", { class: "what" }, changeWords(shown), shown.change === "shift" ? element("span", {}, ` (done by ${clock(shown.start + ask.hours)})`) : null),
      ...body, entry?.note ? element("p", { class: "problem", role: "alert" }, entry.note) : null);
  }
}
