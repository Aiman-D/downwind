# dustline

Small, dependency-free JavaScript for one question: **whose dust will the wind bring here, and what is the least we could ask them to change?** It runs in browsers, Node and edge servers.

```js
import { readDiary, windLinks, fewestFavours } from "dustline";

const neighbours = [{ id: "tern-tower", at: { x: 320, y: 320 }, diary: readDiary(json) }];
const links = windLinks({ place: { x: 0, y: 0 }, neighbours, weather }); // 24 × {speed, from, sun, cloud}
const { plans, pick } = fewestFavours({ neighbours, links, activities: [{ start: 8, end: 11 }] });
// plans[0] asks nobody, plans[1] asks one neighbour, and so on. pick is the suggested one.
```

| File | What it does |
|---|---|
| `wind.js` | Places in metres, and who is upwind of whom. Wind is always the direction it blows *from*. |
| `plume.js` | Share of a ground-level dust source that reaches a place (Gaussian plume, Briggs 1973 curves). |
| `emissions.js` | PM10 released by earthworks, building work and concrete batching, with sources. |
| `diary.js` | The dust diary a neighbour publishes, and the checks made before trusting one. |
| `planner.js` | The fewest favours that clear most of the dust, and whether moving yourself is enough. |
| `receipts.js` | Signed promises (ECDSA P-256). |

## What it is not

This is a screening estimate for choosing whom to ask and when. It is not a measurement, a permit calculation or a health assessment.

- Emission factors are averages from US studies. A real site can be several times higher or lower.
- It assumes flat ground and steady wind within each hour. Buildings, trees and road dust are ignored.
- Below 0.5 m/s there is no meaningful "upwind", so it reports calm air and links nobody.

Apache-2.0.
