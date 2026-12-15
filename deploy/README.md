# Putting the four sites online

Downwind and its three demo neighbours each run as a Cloudflare Worker on its own
workers.dev address, so each one is a separate web origin, as the agentic web profile
expects. Everything fits in Cloudflare's free plan.

## What you need

- A Cloudflare account. Log in once from this folder: `npx wrangler login`.
- Your workers.dev subdomain. It's on the Workers & Pages page of the Cloudflare
  dashboard: for `https://anything.example.workers.dev` it is `example`.

## Try it first

```bash
node scripts/deploy.mjs example --dry-run
```

This builds every site for its real address and bundles each worker. Nothing is sent to
Cloudflare.

## Deploy

```bash
node scripts/deploy.mjs example
```

For each site this creates its D1 database if it's missing, sets up its tables, gives it
its own signing key (made on this computer and sent straight to Cloudflare as a secret,
never written to disk), and deploys it. Running it again updates the sites and keeps
their keys.

Then check that every site can call the others, the way a browser would:

```bash
ORIGINS='{"downwind":"https://downwind.example.workers.dev","tern-tower":"https://tern-tower.example.workers.dev","mudflat-readymix":"https://mudflat-readymix.example.workers.dev","palm-row":"https://palm-row.example.workers.dev"}' npm run check
```

## The model Downwind pays for (optional, off by default)

The challenge expects visitors to bring their own key, and Downwind works fully without
any AI, so leave this off unless you want to pay for visitors' requests. To switch it on,
choose an OpenAI-compatible provider and model, deploy with them set, then add the
provider's key as a secret:

```bash
LLM_BASE_URL=https://provider.example/v1 LLM_MODEL=some/model node scripts/deploy.mjs example
npx wrangler secret put LLM_API_KEY --config deploy/downwind.wrangler.jsonc
```

`LLM_PER_VISITOR` (default 200) and `LLM_PER_DAY` (default 4000) cap the number of
requests in a day. The key stays on Cloudflare; the browser never sees it.

## What's where

- `downwind.js`: the model route, then Downwind's files.
- `tern-tower.js`, `mudflat-readymix.js`, `palm-row.js`: each neighbour's API, with its
  private limits bundled into the worker, then its files. The limits are never published.
- `*.wrangler.jsonc`: written by the deploy script for your account, and not kept in git.
