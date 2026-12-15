// Checks every message before it leaves for a neighbour. A neighbour needs the date, the
// job and the change, and nothing about who is asking or why.

/** Words that would tell a neighbour who is outdoors, or about anyone's health. */
const PERSONAL = /\b(child(?:ren)?|kids?|pupils?|students?|infants?|babies|bab(?:y|ies)|toddlers?|patients?|residents?|elderly|asthma\w*|inhalers?|allerg\w*|wheez\w*|pregnan\w*|ill(?:ness)?|sick\w*|disease|medical|health|doctor|hospital|teacher|principal|parents?|mother|father)\b/i;
const CONTACT = /[^\s@]+@[^\s@]+\.[^\s@]+|\+?\d[\d\s-]{7,}\d/;
const LONGEST = 280;

const words = (text) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];

/** What a neighbour would be missing, or "". It can't see the page, so the words must do. */
function whatIsMissing(message, ask) {
  if (!message.includes(ask.date)) return "The message leaves out the date.";
  // An id may hold hyphens, such as digging-the-foundations, so look for it whole.
  const id = ask.jobId.replace(/[^a-z0-9-]/g, "");
  if (!new RegExp(`(^|[^a-z0-9-])${id}($|[^a-z0-9-])`, "i").test(message)) return "The message leaves out the job's id.";
  if (ask.change === "shift" && !new RegExp(`\\b${ask.start}(:00|\\b)`).test(message.replaceAll(ask.date, " "))) return "The message leaves out the new start time.";
  return "";
}

/**
 * Why a message may not be sent, or "" when it may.
 *
 * ask is what the page worked out: {date, jobId, label, change, from, start, end, width}.
 * secrets is every private phrase on the page: the place's name, activities and notes.
 */
export function whyBlocked(text, ask, secrets = []) {
  const message = String(text || "");
  if (!message.trim()) return "The message is empty.";
  if (message.length > LONGEST) return "The message is too long.";
  // The date is the one long run of digits a message may hold.
  const withoutDate = message.replaceAll(ask.date, " ");
  if (CONTACT.test(withoutDate)) return "The message holds contact details.";
  if (PERSONAL.test(message)) return "The message says something about the people here.";
  const said = ` ${words(message).join(" ")} `;
  for (const secret of secrets) {
    const phrase = words(String(secret || "")).join(" ");
    if (phrase.length > 2 && said.includes(` ${phrase} `) && !words(ask.label).join(" ").includes(phrase)) return `The message mentions "${secret}".`;
  }
  // Every number must be one the request needs, so a headcount cannot slip through.
  const day = Number(ask.date.slice(8));
  const hours = [ask.from, ask.start, ask.end, ask.end - ask.start, ask.start - ask.from, ask.from + ask.end - ask.start].map(Math.abs);
  const allowed = new Set([Number(ask.date.slice(0, 4)), day, Number(ask.date.slice(5, 7)), 0, ...hours, ...hours.map((hour) => hour % 12 || 12)]);
  for (const number of withoutDate.match(/\d+/g) || []) {
    if (!allowed.has(Number(number))) return `The message holds a number the request doesn't need (${number}).`;
  }
  return whatIsMissing(message, ask);
}

/** The plain wording of a request. Used without AI, and whenever the agent's won't do. */
export function plainRequest(ask) {
  const job = ask.label.charAt(0).toLowerCase() + ask.label.slice(1);
  return ask.change === "damp"
    ? `On ${ask.date}, could you damp down ${job} from start to finish? (job ${ask.jobId}, change damp)`
    : `On ${ask.date}, could you start ${job} at ${ask.start}:00 instead of ${ask.from}:00? (job ${ask.jobId}, change shift)`;
}
