// Turns the neighbour template into one business's site. The build uses it for the three
// demo neighbours, and the kit page uses it in the browser to make a download.

import { diaryProblems } from "../dustline/diary.js";

const COLOR = /^#[0-9a-f]{6}$/i;
const PLAIN = /^[\p{L}\p{M}\p{N} .,'’&()/-]+$/u;

/** Everything wrong with a site's public profile, as sentences. */
export function profileProblems(profile) {
  const problems = diaryProblems({ version: 1, ...profile });
  for (const [field, longest] of [["name", 60], ["what", 60], ["about", 300], ["contact", 40]]) {
    const value = profile?.[field];
    if (typeof value !== "string" || !value.trim() || value.length > longest) problems.push(`${field} must be 1 to ${longest} characters.`);
  }
  // The name goes into HTML, JSON and the agent's instructions, so keep it to plain text.
  if (typeof profile?.name === "string" && !PLAIN.test(profile.name)) problems.push("name can use letters, numbers, spaces and . , ' & ( ) / - only.");
  if (!Number.isFinite(profile?.utcOffset) || Math.abs(profile.utcOffset) > 14) problems.push("utcOffset must be hours from UTC, such as 5.5.");
  if (Object.values(profile?.theme || {}).some((color) => !COLOR.test(color))) problems.push("Colours must look like #1f5c5b.");
  return problems;
}

/** The values the template needs. `origin` is where the site will live. */
export function tokensFor(profile, { origin, callers, downwind, paysForAi = false, model = "alibaba/qwen3.8-flash" }) {
  const byok = "https://api.otari.ai/api/v1";
  return {
    NAME: profile.name, SITE: profile.site, NETWORK: profile.site.replace(/-/g, "_"), MAIN: profile.theme?.main || "#1f5c5b",
    MODEL: model, CALLERS: callers.join(" "), DOWNWIND: downwind, ORIGIN: origin,
    ROUTER: paysForAi ? { base_url: `${origin}/api/llm/v1`, publisher_funded: true, mock: false, byok_router: byok } : { base_url: byok, mock: false, byok_router: byok },
  };
}

const escapeHtml = (text) => text.replace(/[&<>"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[character]);

/** One template file with its %%TOKENS%% filled in, escaped for the kind of file it is. */
export function fill(path, text, tokens) {
  const html = /\.(html|svg)$/.test(path);
  return text.replace(/"%%ROUTER%%"/g, () => JSON.stringify(tokens.ROUTER)).replace(/%%([A-Z]+)%%/g, (whole, name) => {
    if (typeof tokens[name] !== "string") throw new Error(`${path} uses ${whole}, which has no value.`);
    return html ? escapeHtml(tokens[name]) : JSON.stringify(tokens[name]).slice(1, -1);
  });
}

/** Response headers for a static host, in the _headers format Cloudflare and Netlify read. */
export function headersFile({ network, connect = "https:" }) {
  const open = ["/agent-manifest.json", `/${network}.network.json`, "/links.json", "/neighbour.json", "/agent-mcp.json", "/.well-known/*"];
  const policy = [
    "default-src 'self'", "script-src 'self'", "worker-src 'self' blob:", `connect-src 'self' ${connect}`, `frame-src 'self' ${connect}`,
    "img-src 'self' data:", "style-src 'self' 'unsafe-inline'", "object-src 'none'", "base-uri 'none'", "form-action 'self'",
    "require-trusted-types-for 'script'", "trusted-types agentify-website",
  ].join("; ");
  return [
    "/*", "  X-Content-Type-Options: nosniff", "  Referrer-Policy: strict-origin-when-cross-origin", `  Content-Security-Policy: ${policy}`,
    "/", "  X-Frame-Options: DENY", "/index.html", "  X-Frame-Options: DENY",
    ...open.flatMap((path) => [path, "  Access-Control-Allow-Origin: *"]),
    "/runtime/sandbox-worker.js", "  ! Content-Security-Policy", "  Content-Security-Policy: default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'", "",
  ].join("\n");
}
