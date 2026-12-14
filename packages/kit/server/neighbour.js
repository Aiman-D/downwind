// The server behind one neighbour's website. It is a plain (Request, env) => Response
// function, so it runs on Cloudflare Workers with D1 and in Node with the local shim.
//
// env: DB (D1 or the shim), SIGNING_KEY (private JWK as text), and either DEMO="1" or
// OWNER_TOKEN. With DEMO, every visitor gets their own copy of the day for 24 hours and can
// open its inbox, and DEMO_DAY names a saved day that can be replayed at any time. Without
// DEMO there is one real day, and the inbox needs the token.

import { applyChange, readDiary } from "../../dustline/diary.js";
import { publicPart, signReceipt } from "../../dustline/receipts.js";
import { clock } from "../template/words.js";
import { decide, startsAt } from "./rules.js";

const DAY = 86_400_000;
const MOST_BODY = 4096;
const MOST_OFFERS_PER_VISIT = 60;
const MOST_OFFERS_PER_DAY = 5000;
const VISIT = /^[A-Za-z0-9-]{16,64}$/;

class Refused extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers },
});

function checkDate(date) {
  const time = Date.parse(`${date}T00:00:00Z`);
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(time)
    || new Date(time).toISOString().slice(0, 10) !== date) throw new Refused(400, "Give the date as YYYY-MM-DD.");
  return date;
}

async function readBody(request) {
  // Only this site's own pages write here. Other sites go through the action bridge.
  if (request.headers.get("Origin") !== new URL(request.url).origin) throw new Refused(403, "Requests must come from this site.");
  const text = await request.text();
  if (text.length > MOST_BODY) throw new Refused(413, "That request is too long.");
  try {
    const body = JSON.parse(text);
    if (body && typeof body === "object" && !Array.isArray(body)) return body;
  } catch { /* handled below */ }
  throw new Refused(400, "That request could not be read.");
}

function sameText(a, b) {
  let difference = a.length ^ b.length;
  for (let index = 0; index < b.length; index += 1) difference |= (a.charCodeAt(index) || 0) ^ b.charCodeAt(index);
  return difference === 0;
}

/** Make the server for one neighbour from its public profile and private rules. */
export function createNeighbour({ profile, rules }) {
  const site = profile.site;

  /** The day as planned, before anything was promised. No work on closed days. */
  function plannedDay(date) {
    const closed = (profile.closed || []).includes(new Date(`${date}T00:00:00Z`).getUTCDay());
    return readDiary({ version: 1, site, name: profile.name, width: profile.width, open: profile.open, jobs: closed ? [] : profile.jobs });
  }

  function visitOf(env, visit) {
    if (env.DEMO !== "1") return "live";
    if (typeof visit !== "string" || !VISIT.test(visit)) throw new Refused(400, "This demo needs a visit id.");
    return visit;
  }

  function checkOwner(request, env) {
    if (env.DEMO === "1") return;
    const given = (request.headers.get("Authorization") || "").replace(/^Bearer /, "");
    if (!env.OWNER_TOKEN || !sameText(given, env.OWNER_TOKEN)) throw new Refused(401, "Enter the owner's code to open the inbox.");
  }

  async function promises(env, visit, date) {
    const { results } = await env.DB.prepare("SELECT receipt FROM promises WHERE site = ? AND visit = ? AND date = ? ORDER BY created")
      .bind(site, visit, date).all();
    return results.map((row) => JSON.parse(row.receipt));
  }

  async function diary(env, visit, date) {
    const made = await promises(env, visit, date);
    const day = made.reduce((so_far, { promise }) => applyChange(so_far, promise), plannedDay(date));
    return { date, diary: day, promises: made };
  }

  // A demo can replay its saved day, or any past day, whatever the clock says now.
  const rehearsing = (env, date, now) => env.DEMO === "1" && (date === env.DEMO_DAY || Date.parse(`${date}T23:59:59Z`) < now);

  const answer = (row) => {
    const job = profile.jobs.find((one) => one.id === row.job);
    return {
      offerId: row.id, verdict: row.verdict, offer: row.offer ? JSON.parse(row.offer) : null, say: row.say, date: row.date,
      asked: { jobId: row.job, label: job?.label || row.job, change: row.change, from: job?.start ?? row.start, start: row.start },
    };
  };

  // An offer id is random and only its asker has it, so holding it is enough to use it.
  async function findOffer(env, id) {
    const row = await env.DB.prepare("SELECT * FROM offers WHERE id = ? AND site = ?").bind(String(id || ""), site).first();
    if (!row) throw new Refused(404, "We can't find that request. It may have run out.");
    return row;
  }

  /** Answer a request to change one job. Asking the same thing again gets the same answer. */
  async function consider(env, body, now) {
    const visit = visitOf(env, body.visit);
    const date = checkDate(body.date);
    const job = plannedDay(date).jobs.find((one) => one.id === body.jobId);
    if (!job) throw new Refused(400, "We have no such job that day.");
    if (!["shift", "damp"].includes(body.change)) throw new Refused(400, "You can ask us to shift or damp a job.");
    const start = body.change === "shift" ? body.start : job.start;
    if (!Number.isInteger(start) || start < 0 || start > 23) throw new Refused(400, "Give the new start as a whole hour, 0 to 23.");

    if (env.DEMO === "1") {
      await env.DB.batch(["offers", "promises"].map((table) => env.DB.prepare(`DELETE FROM ${table} WHERE created < ?`).bind(now - DAY)));
    }
    const asked = [site, visit, date, job.id, body.change, start];
    const find = env.DB.prepare("SELECT * FROM offers WHERE site = ? AND visit = ? AND date = ? AND job = ? AND change = ? AND start = ?");
    const before = await find.bind(...asked).first();
    if (before) return answer(before);
    const mine = await env.DB.prepare("SELECT COUNT(*) AS n FROM offers WHERE site = ? AND visit = ?").bind(site, visit).first();
    const today = await env.DB.prepare("SELECT COUNT(*) AS n FROM offers WHERE site = ? AND created > ?").bind(site, now - DAY).first();
    if ((env.DEMO === "1" && mine.n >= MOST_OFFERS_PER_VISIT) || today.n >= MOST_OFFERS_PER_DAY) throw new Refused(429, "We've had too many requests today. Please try tomorrow.");

    const promised = (await promises(env, visit, date)).some(({ promise }) => promise.jobId === job.id);
    const { verdict, offer, say } = decide({ profile, rules, job, change: body.change, start, date, now, promised, rehearsal: rehearsing(env, date, now) });
    const caller = typeof body.caller === "string" ? body.caller.slice(0, 120) : "";
    await env.DB.prepare("INSERT INTO offers (id, site, visit, date, job, change, start, verdict, offer, say, asked_by, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING")
      .bind(crypto.randomUUID(), ...asked, verdict, offer ? JSON.stringify(offer) : null, say, caller, now).run();
    // Read it back, so two requests at once both get the one that was stored.
    return answer(await find.bind(...asked).first());
  }

  /** Turn an accepted offer into a signed promise. Safe to send twice. */
  async function commit(env, body, now, origin) {
    const row = await findOffer(env, body.offerId);
    const { visit } = row;
    if (!["accept", "counter"].includes(row.verdict)) throw new Refused(409, "We haven't agreed to that change.");
    const stored = () => env.DB.prepare("SELECT offer, receipt FROM promises WHERE site = ? AND visit = ? AND date = ? AND job = ?").bind(site, visit, row.date, row.job).first();
    const already = await stored();
    if (already && already.offer !== row.id) throw new Refused(409, "We already changed that job for someone that day.");
    if (already) return { receipt: JSON.parse(already.receipt) };
    if (!env.SIGNING_KEY) throw new Refused(503, "We can't sign promises right now, so nothing was changed.");
    const offer = JSON.parse(row.offer);
    const job = plannedDay(row.date).jobs.find((one) => one.id === offer.jobId);
    if (!rehearsing(env, row.date, now) && startsAt(row.date, Math.min(job.start, offer.start), profile.utcOffset) < now) throw new Refused(409, "That day's work has already started.");
    const receipt = await signReceipt({
      version: 1, id: row.id, site, name: profile.name, origin, date: row.date,
      jobId: offer.jobId, label: job.label, change: offer.change, from: job.start, start: offer.start, end: offer.end,
      promisedAt: new Date(now).toISOString(),
    }, JSON.parse(env.SIGNING_KEY));
    const madeTo = typeof body.madeTo === "string" ? body.madeTo.trim().slice(0, 80) : "";
    await env.DB.prepare("INSERT INTO promises (offer, site, visit, date, job, made_to, receipt, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING")
      .bind(row.id, site, visit, row.date, row.job, madeTo, JSON.stringify(receipt), now).run();
    const kept = await stored();
    if (kept.offer !== row.id) throw new Refused(409, "We already changed that job for someone that day.");
    return { receipt: JSON.parse(kept.receipt) };
  }

  /** What the owner sees: every request, with who it was for once confirmed. */
  async function inbox(env, visit) {
    const { results } = await env.DB.prepare("SELECT offers.*, promises.made_to FROM offers LEFT JOIN promises ON promises.offer = offers.id WHERE offers.site = ? AND offers.visit = ? ORDER BY offers.created DESC LIMIT 100")
      .bind(site, visit).all();
    return {
      requests: results.map((row) => ({
        ...answer(row), caller: row.asked_by, created: row.created, promised: row.made_to !== null, madeTo: row.made_to || "",
      })),
    };
  }

  /** The owner decides a request that was waiting for a person. */
  async function decideByHand(env, body) {
    const row = await findOffer(env, body.offerId);
    if (!["yes", "no"].includes(body.answer)) throw new Refused(400, "Answer yes or no.");
    if (row.verdict !== "person") throw new Refused(409, "That request already has an answer.");
    const offer = JSON.parse(row.offer);
    const say = body.answer === "no" ? "Sorry, we can't do that one."
      : offer.change === "damp" ? "Yes. We'll keep the dust down all the way through."
      : `Yes. We can do it from ${clock(offer.start)} to ${clock(offer.end)}.`;
    await env.DB.prepare("UPDATE offers SET verdict = ?, say = ? WHERE id = ? AND verdict = 'person'").bind(body.answer === "yes" ? "accept" : "refuse", say, row.id).run();
    return answer(await findOffer(env, row.id));
  }

  /** Handle one request, or return null when the path is not the server's. */
  return async function handle(request, env, now = Date.now()) {
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname}`;
    try {
      switch (route) {
        case "GET /api/diary":
          return json(await diary(env, visitOf(env, url.searchParams.get("visit") || undefined), checkDate(url.searchParams.get("date"))));
        case "POST /api/consider": return json(await consider(env, await readBody(request), now));
        case "POST /api/commit": return json(await commit(env, await readBody(request), now, url.origin));
        case "GET /api/offer": return json(answer(await findOffer(env, url.searchParams.get("id"))));
        case "GET /api/inbox":
          checkOwner(request, env);
          return json(await inbox(env, visitOf(env, url.searchParams.get("visit") || undefined)));
        case "POST /api/answer":
          checkOwner(request, env);
          return json(await decideByHand(env, await readBody(request)));
        case "GET /api/key":
          if (!env.SIGNING_KEY) throw new Refused(503, "This site has no signing key yet.");
          // Public, so whoever holds a receipt can check it from anywhere.
          return json(publicPart(JSON.parse(env.SIGNING_KEY)), 200, { "Access-Control-Allow-Origin": "*" });
        default:
          return url.pathname.startsWith("/api/") ? json({ reason: "There is nothing here." }, 404) : null;
      }
    } catch (error) {
      if (error instanceof Refused) return json({ reason: error.message }, error.status);
      console.error(error);
      return json({ reason: "Something went wrong here. Nothing was changed." }, 500);
    }
  };
}
