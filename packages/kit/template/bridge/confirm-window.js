// The window another site's visitor sees before this site promises anything. What they
// type here stays here: the calling site gets back only the signed promise.
import { Api } from "../api.js";
import { changeWords, clock, element, longDate } from "../words.js";
import { dress } from "../look.js";

const hostOf = (origin) => { try { return new URL(origin).host; } catch { return "another site"; } };

export async function confirmInWindow({ offerId }, context) {
  const [profile, offer] = await Promise.all([Api.profile(), Api.offer(offerId)]);
  if (!offer.ok) return offer;
  if (!["accept", "counter"].includes(offer.verdict)) return { ok: false, reason: offer.say };
  dress(profile);
  document.title = `Confirm with ${profile.name}`;
  document.body.className = "window";
  return new Promise((resolve) => {
    const { asked } = offer;
    const agreed = { ...offer.offer, label: asked.label, from: asked.from };
    const problem = element("p", { class: "problem", role: "alert" });
    const name = element("input", { id: "made-to", maxlength: "80", autocomplete: "organization", placeholder: "Such as your school or society" });
    const confirm = element("button", { type: "submit", class: "main" }, "Confirm this change");
    const cancel = element("button", { type: "button", onclick: () => done("Nothing was changed.", { ok: false, reason: "The visitor closed the request. Nothing was changed." }) }, "Not now");
    const main = element("main", { class: "board" },
      element("p", { class: "eyebrow" }, `${hostOf(context?.callerOrigin)} is asking for someone near us`),
      element("h1", { tabindex: "-1" }, changeWords(agreed)),
      element("p", { class: "when" }, `${longDate(offer.date)}, ${clock(agreed.start)} to ${clock(agreed.end)}`),
      element("p", {}, offer.verdict === "counter" ? offer.say : "We can do this. Confirm it and we'll change our day."),
      element("form", { novalidate: true, onsubmit: submit },
        element("label", { for: "made-to" }, "Who is this for? (optional)"), name,
        element("p", { class: "hint" }, `Only ${profile.name} sees this. The site that asked doesn't.`),
        problem, element("div", { class: "buttons" }, confirm, cancel)));
    const done = (text, result) => { main.replaceChildren(element("h1", {}, text)); resolve(result); };
    async function submit(event) {
      event.preventDefault();
      confirm.disabled = true;
      problem.textContent = "";
      const result = await Api.commit(offerId, name.value).catch(() => ({ ok: false, status: 0, reason: "We couldn't reach our server. Check your connection and try again." }));
      if (result.ok) return done("Done. You can close this window.", result);
      // 409 and 404 can never succeed on a second try; anything else might.
      if ([404, 409].includes(result.status)) return done(result.reason, { ok: false, reason: result.reason });
      problem.textContent = result.reason;
      confirm.disabled = false;
    }
    document.body.append(element("header", { class: "strip" }, element("strong", {}, profile.name), element("span", {}, location.host)), main);
    main.querySelector("h1").focus();
  });
}
