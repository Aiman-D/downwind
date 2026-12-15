// Small helpers for words and page elements, shared by every site.

/** 14 as "2 pm". */
export function clock(hour) {
  if (hour === 0 || hour === 24) return "midnight";
  if (hour === 12) return "noon";
  return hour < 12 ? `${hour} am` : `${hour - 12} pm`;
}

/** 2026-12-15 as "Tuesday 15 December". */
export function longDate(date) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}

/** One change in words: "Basement digging: start at 11 am instead of 8 am". */
export function changeWords({ change, label, from, start }) {
  return change === "damp" ? `${label}: damp it down, start to finish` : `${label}: start at ${clock(start)} instead of ${clock(from)}`;
}

/** Make an element with text and children, without ever parsing HTML. */
export function element(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === false || value === null || value === undefined) continue;
    if (name.startsWith("on")) node.addEventListener(name.slice(2), value);
    else if (name === "class") node.className = value;
    else node.setAttribute(name, value === true ? "" : value);
  }
  node.append(...children.filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

/** A time of day in hours: "11:00" is 11, "8:30" is 8.5, "4 pm" is 16. NaN if it isn't one. */
export function hoursFrom(text) {
  const [, hour, minute = "0", half] = /^\s*(\d{1,2})(?::([0-5]\d))?(?::00)?\s*(am|pm)?\s*$/i.exec(text) || [];
  if (hour === undefined || (half && (hour < 1 || hour > 12)) || hour > 24) return NaN;
  const hours = half ? (hour % 12) + (half.toLowerCase() === "pm" ? 12 : 0) : Number(hour);
  return hours + minute / 60 > 24 ? NaN : hours + minute / 60;
}
