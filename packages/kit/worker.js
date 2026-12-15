// The server for one neighbour's site on Cloudflare Workers: its API, the optional model
// route, and then the static files. The kit's worker.js and Downwind's own deployment both
// use it.
import { handleLlm } from "./server/llm.js";
import { createNeighbour } from "./server/neighbour.js";

export function neighbourWorker(profile, rules) {
  const neighbour = createNeighbour({ profile, rules });
  return {
    async fetch(request, env) {
      const handled = (await handleLlm(request, env)) || (await neighbour(request, env));
      if (handled) return handled;
      // Files are served by their exact names, so pages that load "x.html" aren't redirected.
      // That leaves "/" to point at the front page here.
      const url = new URL(request.url);
      if (url.pathname === "/") return env.ASSETS.fetch(new Request(new URL("/index.html", url), request));
      return env.ASSETS.fetch(request);
    },
  };
}
