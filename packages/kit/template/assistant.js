// Starts the agent on this page, and asks before it promises anything.
import { Api } from "./api.js";
import { changeWords, element, longDate } from "./words.js";

const dialog = (title, lines, yes) => new Promise((resolve) => {
  const box = element("dialog", { "aria-labelledby": "confirm-title" },
    element("h2", { id: "confirm-title", tabindex: "-1", autofocus: true }, title),
    ...lines.map((line) => element("p", {}, line)),
    element("div", { class: "buttons" },
      element("button", { type: "button", class: "main", onclick: () => box.close("yes") }, yes),
      element("button", { type: "button", onclick: () => box.close("no") }, "Not now")));
  box.addEventListener("close", () => { box.remove(); resolve(box.returnValue === "yes"); });
  document.body.append(box);
  box.showModal();
});

export async function startAssistant(profile) {
  const status = document.getElementById("assistant-status");
  const base = new URL("./", import.meta.url).href;
  try {
    const { boot } = await import("./runtime/index.js");
    const { engine } = await boot("#agent-app", { originUrl: base, sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", base).href });
    const ask = engine.onActionConfirm;
    engine.onActionConfirm = async (items) => {
      const [item] = items;
      if (items.length > 1 || item.action !== "confirm_change") return ask(items);
      const offer = await Api.offer(item.arguments.offerId);
      if (!offer.ok) throw new Error(offer.reason);
      if (!offer.offer) throw new Error("There is no agreed offer to confirm.");
      return dialog(`${changeWords({ ...offer.offer, label: offer.asked.label, from: offer.asked.from })}?`, [longDate(offer.date), `${profile.name} will change its day and sign a promise.`], "Confirm this change");
    };
    // The site may be set to pay for AI and still have none switched on.
    const paid = engine.publisherFundedLLM && await fetch(new URL("api/llm/status", base)).then((reply) => reply.json()).then((reply) => reply.available).catch(() => false);
    const needsKey = !paid && !engine.mockLLM && (!engine.byokKey || engine.byokKey === "demo");
    status.textContent = needsKey ? "No AI is switched on here, so the agent can't chat. Add your own key in its settings below, or use the buttons above." : "";
    const greeting = document.querySelector("#ns-msgs .ns-msg.bot");
    if (greeting) greeting.textContent = `Ask me what ${profile.name} is doing on any day, or whether something could move.`;
  } catch (error) {
    status.textContent = "The agent couldn't load. Everything above still works.";
    console.error(error);
  }
}
