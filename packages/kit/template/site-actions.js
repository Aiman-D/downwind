// Registers this site's operations for the assistant on this page.
import { sharedActions } from "./actions.js";

export async function registerActions(actions) {
  for (const action of await sharedActions(() => ({ availability: "local-only" }))) {
    actions.register({
      ...action,
      execute: async (...call) => {
        const result = await action.execute(...call);
        // The page redraws its day and inbox, so it never disagrees with the chat.
        if (action.name !== "get_dust_diary") window.dispatchEvent(new Event("dustline-changed"));
        return result;
      },
    });
  }
}
