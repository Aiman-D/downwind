// Signed receipts for promises between two sites. ECDSA P-256 through Web Crypto, so the
// same code runs in a browser, in Node and on an edge server.

const ALGORITHM = { name: "ECDSA", namedCurve: "P-256" };
const SIGNATURE = { name: "ECDSA", hash: "SHA-256" };

/** JSON with keys in a fixed order, so both sides sign and check the same bytes. */
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

const bytes = (value) => new TextEncoder().encode(canonical(value));
const toBase64 = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer)));
const fromBase64 = (text) => Uint8Array.from(atob(text), (character) => character.charCodeAt(0));

/** A new signing key pair, as JWKs: {privateKey, publicKey}. */
export async function newSigningKeys() {
  const pair = await crypto.subtle.generateKey(ALGORITHM, true, ["sign", "verify"]);
  return {
    privateKey: await crypto.subtle.exportKey("jwk", pair.privateKey),
    publicKey: publicPart(await crypto.subtle.exportKey("jwk", pair.publicKey)),
  };
}

/** The half of a key that is safe to publish. */
export function publicPart(jwk) {
  return { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
}

/** Sign a promise. Returns {promise, signature}. */
export async function signReceipt(promise, privateJwk) {
  const key = await crypto.subtle.importKey("jwk", privateJwk, ALGORITHM, false, ["sign"]);
  return { promise, signature: toBase64(await crypto.subtle.sign(SIGNATURE, key, bytes(promise))) };
}

/** True only when the receipt was signed by this key and nothing in it has changed. */
export async function verifyReceipt(receipt, publicJwk) {
  try {
    const key = await crypto.subtle.importKey("jwk", publicPart(publicJwk), ALGORITHM, false, ["verify"]);
    return await crypto.subtle.verify(SIGNATURE, key, fromBase64(receipt.signature), bytes(receipt.promise));
  } catch {
    return false;
  }
}
