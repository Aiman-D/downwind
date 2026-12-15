// tern-tower on Cloudflare Workers. Its private limits are bundled into the worker and never
// published with its files.
import { neighbourWorker } from "../packages/kit/worker.js";
import profile from "../sites/tern-tower/neighbour.json";
import rules from "../sites/tern-tower/rules.json";

export default neighbourWorker(profile, rules);
