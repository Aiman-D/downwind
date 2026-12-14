// What this site shares with other agent sites. Reads run in a hidden frame on this
// site's origin. The one write opens this site's own window, where a person confirms it.
import { sharedActions } from "../actions.js";
import { confirmInWindow } from "./confirm-window.js";

/** The only sites whose agents may start a promise here, as exact origins. */
const MAY_CONFIRM = "%%CALLERS%%";

export async function registerActions(actions) {
  const place = (kind) => (kind === "read"
    // Anyone may read the diary or ask. Neither changes anything here.
    ? { availability: "bridge", callerOrigins: ["*"] }
    : { availability: "bridge", callerOrigins: MAY_CONFIRM.split(" ").filter(Boolean), confirmsInWindow: true, execute: confirmInWindow });
  for (const action of await sharedActions(place)) actions.register(action);
}
