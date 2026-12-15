// Makes the key this site signs its promises with, and prints its private half once.
// Pipe it straight into a secret:  node make-key.mjs | npx wrangler secret put SIGNING_KEY
import { newSigningKeys } from "../dustline/receipts.js";

const { privateKey } = await newSigningKeys();
process.stdout.write(JSON.stringify(privateKey));
