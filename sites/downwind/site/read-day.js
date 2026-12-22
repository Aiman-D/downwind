// Reads a plain sentence about the day without any AI: "Sports day 8 to 11, football 4-5pm".
// It only needs hours, so it looks for time ranges and takes the words around them.

const RANGE = /(?:from\s+|between\s+)?\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|noon)?\s*(?:to|till|until|and|-|–|—)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|noon)?(?![\d:.]*\d)/gi;
const LASTING = /\bat\s+(\d{1,2})(?::00)?\s*(am|pm)?\s+for\s+(an|one|two|three|four|five|six|\d)\s+hours?\b/gi;
const COUNTS = { an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const WHERE = /\b(?:on|in|at)\s+(?:the|our)\s+\w+\b/gi;
const UNNAMED = "Time outdoors";
const FIXED = /\b(can(?:'|’)?t (?:be )?moved?|cannot (?:be )?moved?|fixed|has to be|must be then)\b/i;
const FILLER = /\b(we(?:'|’)?re|we are|we(?:'|’)?ll be|we will be|outside|outdoors|for|we have|we've got|there is|there's|we are having|we're having|our|the|a|an|is|are|runs?|on|at|and|then|with|from|between|tomorrow|today|this|next|monday|tuesday|wednesday|thursday|friday|saturday|sunday|morning|afternoon|evening)\b/gi;

function toHour(number, half, up) {
  let hour = Number(number) % 24;
  if (half === "pm" && hour < 12) hour += 12;
  if (half === "noon") hour = 12;
  if (half === "am" && hour === 12) hour = 0;
  return hour + (up ? 1 : 0);
}

/** "4 to 5" in a school day means the afternoon; "8 to 11" means the morning. */
function settle(start, end, startHalf, endHalf) {
  let [from, to] = [start, end];
  if (!startHalf && endHalf === "pm" && from < 12 && from + 12 < to) from += 12;
  if (!startHalf && !endHalf) {
    if (from >= 1 && from <= 5) { from += 12; if (to <= 12) to += 12; }
  }
  if (to <= from && to <= 12) to += 12;
  return [from, to];
}

function nameFrom(words) {
  const tidy = words.replace(/\d+\s*(kids|children|students|pupils|people|boys|girls)?/gi, " ").replace(/[.,;:()]/g, " ").replace(WHERE, " ").replace(FILLER, " ").replace(FIXED, " ").replace(/\s+/g, " ").trim();
  const name = tidy.split(" ").slice(0, 5).join(" ").slice(0, 40);
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : UNNAMED;
}

/** "at 7 for two hours" as "7 to 9". With no am or pm, a school day's 1 to 5 is the afternoon. */
function spellOut(text) {
  return String(text).replace(LASTING, (_, hour, half, count) => {
    const start = Number(hour) % 12 + (half?.toLowerCase() === "pm" || (!half && hour >= 1 && hour <= 5) || (!half && hour === "12") ? 12 : 0);
    const name = (one) => `${one % 12 || 12} ${one % 24 < 12 ? "am" : "pm"}`;
    return `${name(start)} to ${name(start + (COUNTS[count.toLowerCase()] || Number(count)))}`;
  });
}

/** Returns [{label, start, end, fixed}], in whole hours and at most six of them. */
export function readDay(sentence) {
  const text = spellOut(sentence);
  const found = [];
  let last = 0;
  const matches = [...text.matchAll(RANGE)];
  matches.forEach((match, index) => {
    const [whole, h1, m1, half1, h2, m2, half2] = match;
    if (Number(h1) > 24 || Number(h2) > 24) return;
    const [start, end] = settle(
      toHour(h1, half1?.toLowerCase(), false), toHour(h2, half2?.toLowerCase(), Number(m2) > 0), half1?.toLowerCase(), half2?.toLowerCase());
    if (start >= end || end > 24) return;
    const after = match.index + whole.length;
    const stop = matches[index + 1]?.index ?? text.length;
    // The name usually comes before the time. If nothing does, take what follows.
    const parts = [...text.slice(last, match.index).split(/[.;,\n]/), text.slice(after, stop).split(/[.;,\n]/)[0]];
    const label = parts.map(nameFrom).find((name) => name !== UNNAMED) || UNNAMED;
    found.push({ label, start, end, fixed: FIXED.test(text.slice(last, stop)) });
    last = after;
  });
  return found.slice(0, 6);
}
