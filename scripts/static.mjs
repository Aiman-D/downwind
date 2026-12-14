// Serves a built site with its _headers file, the way Cloudflare and Netlify do, so local
// runs meet the same security policy as the real thing.
import { readFile, stat } from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";

const TYPES = {
  html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8",
  json: "application/json", svg: "image/svg+xml", woff2: "font/woff2", png: "image/png", ico: "image/x-icon", jpg: "image/jpeg", txt: "text/plain; charset=utf-8", webmanifest: "application/manifest+json",
};

function readRules(folder) {
  const rules = [];
  for (const line of readFileSync(path.join(folder, "_headers"), "utf8").split("\n")) {
    if (/^\S/.test(line)) rules.push({ pattern: new RegExp(`^${line.trim().replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`), headers: [] });
    else if (line.trim()) rules.at(-1).headers.push(line.trim());
  }
  return rules;
}

export function staticSite(folder) {
  const rules = readRules(folder);
  return async (request) => {
    const url = new URL(request.url);
    let file = path.normalize(path.join(folder, decodeURIComponent(url.pathname)));
    if (!file.startsWith(folder) || path.basename(file) === "_headers") return new Response("Not found", { status: 404 });
    try {
      if ((await stat(file)).isDirectory()) file = path.join(file, "index.html");
      const headers = new Headers({ "Content-Type": TYPES[file.split(".").pop()] || "application/octet-stream", "Cache-Control": "no-cache" });
      for (const rule of rules.filter((one) => one.pattern.test(url.pathname))) {
        for (const line of rule.headers) {
          if (line.startsWith("! ")) headers.delete(line.slice(2));
          else headers.append(line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 1).trim());
        }
      }
      return new Response(await readFile(file), { headers });
    } catch {
      return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain" } });
    }
  };
}
