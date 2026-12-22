# Downwind

**An agentic web whose links are drawn by the wind.**

A forecast can tell a school that tomorrow's air will be bad. It can't tell them that the
building site and the concrete plant upwind are the ones who could change it, and nobody
asks them.

Downwind works out who is upwind of a school, clinic or housing society, hour by hour,
from the real forecast. Then its agent asks those neighbours' own agentic sites for the
smallest change that helps, such as "could the cutting start at 11 instead of 8?". A
neighbour who isn't upwind is never contacted. When the wind turns, the links between
sites change.

Built for the Open Agentic Web Challenge, on the organisers' Agentic Web runtime.

**Try it: [downwind.aiman008.workers.dev](https://downwind.aiman008.workers.dev)**. No key or sign-up needed. The
[Proof page](https://downwind.aiman008.workers.dev/proof.html) runs the profile's seven checks live.

![Downwind's map: the wind from the north-east carries a building site's dust towards a school's sports day, and a 24-hour strip shows the day's dust.](docs/screenshots/01-the-day.png)

More screenshots: [asking with consent](docs/screenshots/02-ask-with-consent.png),
[confirming in the neighbour's window](docs/screenshots/03-confirm-in-their-window.png),
[signed promises](docs/screenshots/04-promised-and-signed.png),
[the notice in Marathi](docs/screenshots/05-notice-in-marathi.png),
[the Proof page](docs/screenshots/06-proof-seven-checks.png),
[the neighbour kit](docs/screenshots/07-neighbour-kit.png) and
[on a phone](docs/screenshots/08-phone.png).

## What it does

1. **Shows the day.** A map with the real wind, and a 24-hour strip of background PM10
   plus an estimate of what each neighbour adds while people are outdoors.
2. **Asks yourself first.** If moving your own activity fixes it, Downwind says so and
   asks nobody.
3. **Finds the fewest favours.** It shows what asking nobody, one, two or three
   neighbours would leave, and suggests the smallest set that clears most of it.
4. **Asks, with your consent.** A card per neighbour shows the exact words before anything
   is sent. The neighbour's agent answers from limits only its owner can see: yes, another
   offer, or "a person decides".
5. **Confirms in the neighbour's own window.** Nothing changes until it's confirmed there.
   Both sides keep a receipt signed with the neighbour's key.
6. **Writes the notice** for parents or residents, in English, Hindi or Marathi, using only
   facts from the page.

It works without any AI, with fixed wording, and with a visitor's own key or the model the
site pays for.

## The pages

| Page | For |
|---|---|
| `index.html` | The demo day: a made-up school and three made-up neighbours, on a real day's weather. |
| `own.html` | Your own place and neighbours, on tomorrow's live forecast. Neighbours without a site get a message to send yourself. |
| `kit.html` | For anyone who makes dust: fill in a form, download a ready-to-host agentic site. |
| `proof.html` | Runs the agentic web profile's seven interoperability checks live in your browser. |
| `method.html` | How the estimate works, its sources, and what it can't tell you. |

## How it fits the agentic web profile

- Every site publishes `agent-manifest.json`, its network as `<name>.network.json`, and
  `links.json`, all readable by other sites.
- The organisers' runtime runs each network in the visitor's browser, including a
  neighbour's network when Downwind calls it.
- Nothing reaches another site before the visitor approves the exact words. Private details
  stay in the page: only a visit id is allowed to go on to a neighbour.
- **Code decides, the model talks.** The wind sums, who to ask, each neighbour's limits and
  the receipts are plain tested code. The model reads the day from plain words, words the
  requests, talks to the neighbours' agents and writes the notice.

Two small hooks are added to the runtime at build time (`scripts/runtime-changes.mjs`):
one so that a neighbour who isn't upwind is never offered to the agents as a tool, and one
so the page can replace a message that says too much or leaves something out before the
visitor sees it. Each fails the build if the code it changes moves.

## Folders

| Folder | What's in it |
|---|---|
| `packages/dustline` | Wind, plume, emissions, planner and receipts, with no dependencies. |
| `packages/kit` | The neighbour site template, its server and its Cloudflare worker. |
| `sites/downwind` | Downwind's pages, agents and build. |
| `sites/tern-tower`, `mudflat-readymix`, `palm-row` | The three made-up neighbours. |
| `vendor/agentify` | The organisers' runtime and scripts, pinned (see its README). |
| `scripts` | Build, run locally, check, deploy. |
| `deploy` | Cloudflare Workers entries and the deploy guide. |
| `tests` | Unit tests and browser tests. |

## Run it

Node 22 or later.

```bash
npm install
npm run dev
```

Downwind is at http://localhost:8400 and the neighbours at http://127.0.0.1:8401 to 8403,
each on its own origin. To try the agents, point it at any OpenAI-compatible model, for
example a local one:

```bash
LLM_BASE_URL=http://localhost:11434/v1 LLM_MODEL=llama3.1 npm run dev
```

## Check it

```bash
npm test
```

```bash
npm run e2e
```

```bash
npm run check
```

`npm test` runs the unit tests. `npm run e2e` drives the sites in your installed Chrome, with and without
AI: consent before contact, only upwind neighbours, the kit's site end to end, the Proof
page, phone layout and keyboard use. `npm run check` runs the organisers' partner check
between every pair of sites.

### How well does a model do?

```bash
LLM_BASE_URL=https://provider.example/v1 LLM_MODEL=some/model LLM_API_KEY=your-key npm run rate-model
```

This gives a model 20 of Downwind's jobs in Chrome, each in a fresh tab: six days typed
in different ways, ten asks from the button and the chat, and four notices in three
languages. It reports what the model got right, how often the page had to step in, and how
long each took, and saves the table in `.dev/model-ratings/`. The key stays in the local
server and never reaches the browser. Any OpenAI-compatible provider works.

## Deploy

See [deploy/README.md](deploy/README.md). Each site is a Cloudflare Worker on its own
address, within the free plan.

## Credits

- Agentic Web runtime and scripts: Cognizant AI Labs, Apache-2.0 (`vendor/agentify`).
- Weather: [Open-Meteo](https://open-meteo.com/), CC BY 4.0. Background PM10: the
  [Copernicus Atmosphere Monitoring Service](https://atmosphere.copernicus.eu/).
- Emission factors: California Air Resources Board and US EPA AP-42; full sources on the
  method page.
- Font: Anek by Ek Type, SIL Open Font License (`shared/fonts/OFL.txt`).

Tern Tower, Mudflat Ready-Mix, Palm Row Redevelopment and Khadi Lane School are made up.
The weather is real. The demo neighbours' limits (`sites/*/rules.json`) are in this
repository so you can run them yourself; they are bundled into each neighbour's server and
never published with its site. On a site made with the kit they are only read by its owner's
server.

## Licence

Apache-2.0. See [LICENSE](LICENSE).
