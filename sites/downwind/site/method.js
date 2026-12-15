// Fills the method page's table straight from the emission factors the estimate uses, so
// the page can't drift from the code.
import { JOBS } from "./dustline/emissions.js";
import { element } from "./words.js";

const rate = (gps) => `${gps < 0.1 ? gps.toPrecision(2) : gps.toFixed(2)} g/s`;
const sources = new Map();

document.getElementById("factors").replaceChildren(...Object.values(JOBS).map((job) => {
  sources.set(job.source.url, job.source);
  return element("tr", {},
    element("th", { scope: "row" }, job.label),
    element("td", { "data-label": "PM10, as usual" }, `${rate(job.gps)} per ${job.per.replace(/s\b/, "").replace("tonnes of", "tonne of")}`),
    element("td", { "data-label": "With dust control" }, `${rate(job.damped)}: ${job.control.toLowerCase()}`),
    element("td", { "data-label": "Source" }, element("a", { href: job.source.url }, job.source.name.split(",")[0])));
}));

document.getElementById("sources").append(...[...sources.values()].map((source) => element("li", {}, element("a", { href: source.url }, source.name))));
