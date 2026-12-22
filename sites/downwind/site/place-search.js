// Finds a town or area by name with Open-Meteo's place search, the same service as the
// forecast. It knows places, not street addresses, so extra words are dropped from the end
// until something matches: "Kharghar Sector 12" finds Kharghar. Many places share a name, so
// the dropped words are looked up as well: "Nerul Navi Mumbai" matches a Nerul in Goa, and
// offers Navi Mumbai beside it.

/** What to look up, longest first, at most four tries. */
export function searchTries(text) {
  const words = String(text).split(",")[0].trim().split(/\s+/).filter(Boolean).slice(0, 4);
  return words.map((_, index) => words.slice(0, words.length - index).join(" ")).filter((one) => one.length > 1);
}

/** The part of the search that `matched` leaves out: after the last comma, or the words dropped. */
export function leftOver(text, matched) {
  const parts = String(text).split(",").map((one) => one.trim()).filter(Boolean);
  return parts.length > 1 ? parts.at(-1) : (parts[0] || "").split(/\s+/).slice(matched.split(" ").length).join(" ");
}

async function lookUp(name, get) {
  const query = new URLSearchParams({ name, count: 5, language: "en", format: "json" });
  const response = await get(`https://geocoding-api.open-meteo.com/v1/search?${query}`, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error("The place search did not answer.");
  const { results = [] } = await response.json();
  return results.filter((one) => Number.isFinite(one.latitude) && Number.isFinite(one.longitude))
    .map((one) => ({ label: [...new Set([one.name, one.admin2, one.admin1, one.country].filter(Boolean))].join(", "), lat: one.latitude, lon: one.longitude }));
}

/** {exact, places: [{label, lat, lon}]}. `exact` is false when some words had to be dropped. */
export async function findPlace(text, get = fetch) {
  for (const name of searchTries(text)) {
    const places = await lookUp(name, get);
    if (!places.length) continue;
    const rest = leftOver(text, name);
    const wider = rest.length > 2 ? await lookUp(rest, get) : [];
    const seen = new Set();
    return { exact: !rest, places: [...places, ...wider].filter((one) => !seen.has(one.label) && seen.add(one.label)) };
  }
  // Nothing starts with a known place, so try what comes after: "Seawoods Navi Mumbai".
  const words = String(text).replace(/,/g, " ").trim().split(/\s+/).slice(-4);
  for (let from = 1; from < words.length; from += 1) {
    const places = await lookUp(words.slice(from).join(" "), get);
    if (places.length) return { exact: false, places };
  }
  return { exact: false, places: [] };
}
