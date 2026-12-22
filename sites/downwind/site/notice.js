// The notice for parents, patients or residents. Code writes it from facts. If an agent
// writes one instead, every number in it must be one of those facts.

const PARTS = {
  hi: [[4, "सुबह"], [12, "दोपहर"], [16, "शाम"], [20, "रात"]],
  mr: [[5, "सकाळी"], [12, "दुपारी"], [16, "संध्याकाळी"], [20, "रात्री"]],
};
const partOfDay = (language, hour) => (PARTS[language].filter(([from]) => hour >= from).at(-1) || PARTS[language].at(-1))[1];
const twelve = (hour) => hour % 12 || 12;

const TIME = {
  en: (hour) => (hour % 24 === 0 ? "midnight" : hour === 12 ? "noon" : `${twelve(hour)} ${hour < 12 ? "am" : "pm"}`),
  hi: (hour) => `${partOfDay("hi", hour)} ${twelve(hour)} बजे`,
  mr: (hour) => `${partOfDay("mr", hour)} ${twelve(hour)} वाजता`,
};
const RANGE = {
  en: (start, end) => `${TIME.en(start)} to ${TIME.en(end)}`,
  // Within one part of the day, people say the part once: "सकाळी 8 ते 11".
  hi: (start, end) => (partOfDay("hi", start) === partOfDay("hi", end) ? `${partOfDay("hi", start)} ${twelve(start)} से ${twelve(end)} बजे तक` : `${TIME.hi(start)} से ${TIME.hi(end)} तक`),
  mr: (start, end) => `${partOfDay("mr", start)} ${twelve(start)} ते ${partOfDay("mr", start) === partOfDay("mr", end) ? "" : `${partOfDay("mr", end)} `}${twelve(end)}`,
};
const LOCALE = { en: "en-GB", hi: "hi-IN-u-nu-latn", mr: "mr-IN-u-nu-latn" };
const lower = (text) => text.charAt(0).toLowerCase() + text.slice(1);

const WORDS = {
  en: {
    outside: "Time outdoors:",
    asked: "We looked at which way the wind will blow and asked our neighbours to help with their dust.",
    shift: (one) => `${one.name} will start ${lower(one.label)} at ${TIME.en(one.start)} instead of ${TIME.en(one.from)}.`,
    damp: (one) => `${one.name} will keep the dust down during ${lower(one.label)}.`,
    school: "There will still be some dust in the air. If your child has asthma or a cough, follow their usual plan and tell their teacher.",
    others: "There will still be some dust in the air. If you have asthma or a cough, follow your usual plan.",
  },
  hi: {
    outside: "बाहर की गतिविधियों का समय:",
    asked: "हमने देखा कि हवा किस तरफ़ से आएगी, और पड़ोसियों से धूल कम रखने का अनुरोध किया।",
    shift: (one) => `${one.name}: ${one.label} का काम ${TIME.hi(one.from)} के बजाय ${TIME.hi(one.start)} शुरू होगा।`,
    damp: (one) => `${one.name}: ${one.label} के दौरान पानी छिड़ककर धूल दबाई जाएगी।`,
    school: "फिर भी हवा में थोड़ी धूल रहेगी। अगर आपके बच्चे को दमा या खाँसी है, तो हमेशा की तरह सावधानी बरतें और शिक्षक को बताएँ।",
    others: "फिर भी हवा में थोड़ी धूल रहेगी। अगर आपको दमा या खाँसी है, तो हमेशा की तरह सावधानी बरतें।",
  },
  mr: {
    outside: "बाहेरील कार्यक्रमांची वेळ:",
    asked: "वारा कोणत्या दिशेने येणार हे पाहून आम्ही शेजाऱ्यांना धूळ कमी ठेवण्याची विनंती केली.",
    shift: (one) => `${one.name}: ${one.label} हे काम ${partOfDay("mr", one.from)} ${twelve(one.from)} वाजण्याऐवजी ${TIME.mr(one.start)} सुरू होईल.`,
    damp: (one) => `${one.name}: ${one.label} सुरू असताना पाणी मारून धूळ कमी ठेवली जाईल.`,
    school: "तरीही हवेत थोडी धूळ असेल. तुमच्या पाल्याला दमा किंवा खोकला असेल, तर नेहमीप्रमाणे काळजी घ्या आणि शिक्षकांना सांगा.",
    others: "तरीही हवेत थोडी धूळ असेल. तुम्हाला दमा किंवा खोकला असेल, तर नेहमीप्रमाणे काळजी घ्या.",
  },
};

export const LANGUAGES = { en: "English", hi: "हिन्दी", mr: "मराठी" };

/** The only facts a notice may use. */
export function noticeFacts(store) {
  const promises = [...store.asks].filter(([, entry]) => entry.status === "promised").map(([id, { receipt: { promise } }]) => ({
    name: store.neighbour(id).name, label: promise.label, change: promise.change, from: promise.from, start: promise.start,
  }));
  return {
    place: store.place.name, kind: store.place.kind, date: store.day.date,
    activities: store.activities.map(({ label, start, end }) => ({ label, start, end })), promises, asked: store.asks.size > 0,
  };
}

/** A complete notice, with no AI. */
export function writeNotice(facts, language = "en") {
  const words = WORDS[language];
  const day = new Date(`${facts.date}T00:00:00Z`).toLocaleDateString(LOCALE[language], { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  return [
    `${facts.place}, ${day}`, "",
    words.outside, ...facts.activities.map((one) => `• ${one.label}: ${RANGE[language](one.start, one.end)}`), "",
    ...(facts.promises.length ? [words.asked, ...facts.promises.map((one) => `• ${words[one.change](one)}`), ""] : []),
    facts.kind === "school" ? words.school : words.others,
  ].join("\n");
}

/** Why an agent's notice can't be used, or "" when it can. */
export function noticeProblem(text, facts) {
  if (!text?.trim()) return "The notice is empty.";
  if (text.length > 1500) return "The notice is too long.";
  const hours = [...facts.activities.flatMap((one) => [one.start, one.end]), ...facts.promises.flatMap((one) => [one.from, one.start])];
  const allowed = new Set([...facts.date.split("-").map(Number), ...hours, ...hours.map(twelve)]);
  for (const found of text.matchAll(/[0-9०-९]+/g)) {
    const number = Number(found[0].replace(/[०-९]/g, (digit) => digit.charCodeAt(0) - 0x966));
    if (!allowed.has(number) && number !== 0) return `The notice has a number that isn't in the plan (${found[0]}).`;
  }
  if (/\b(safe|harmless|no dust|dust[- ]free|guarantee\w*)\b/i.test(text)) return "The notice promises more than anyone can know.";
  return "";
}
