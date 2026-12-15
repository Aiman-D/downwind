// palm-row on Cloudflare Workers. Its private limits are bundled into the worker and never
// published with its files.
import { neighbourWorker } from "../packages/kit/worker.js";
import profile from "../sites/palm-row/neighbour.json";
import rules from "../sites/palm-row/rules.json";

export default neighbourWorker(profile, rules);
