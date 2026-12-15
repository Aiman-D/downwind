// Downwind on Cloudflare Workers: the model route the site pays for, then its static files.
import { handleLlm } from "../packages/kit/server/llm.js";

export default {
  async fetch(request, env) {
    const handled = await handleLlm(request, env);
    if (handled) return handled;
    // Files are served by their exact names, so "/" points at the front page here.
    const url = new URL(request.url);
    if (url.pathname === "/") return env.ASSETS.fetch(new Request(new URL("/index.html", url), request));
    return env.ASSETS.fetch(request);
  },
};
