import { NotificationManager } from "react-notifications";

// Collection names follow the server's rules (src/metilda/controllers/controller_firestore.py):
// at most 50 characters, and one account cannot use the same name twice.
export const COLLECTION_NAME_MAX_LENGTH = 50;
export const COLLECTION_NAME_TOO_LONG_MESSAGE =
  "A collection name can have at most 50 characters.";

/**
 * The typed or pasted name, cut to the limit. When the user goes over the limit they are told
 * once (until the name is shorter than the limit again), so the cut is never silent.
 */
export function limitCollectionName(value: string, warned: { current: boolean }): string {
  if (value.length > COLLECTION_NAME_MAX_LENGTH) {
    if (!warned.current) {
      NotificationManager.warning(COLLECTION_NAME_TOO_LONG_MESSAGE);
      warned.current = true;
    }
    return value.slice(0, COLLECTION_NAME_MAX_LENGTH);
  }
  if (value.length < COLLECTION_NAME_MAX_LENGTH) {
    warned.current = false;
  }
  return value;
}

/**
 * Why the server refused a collection request, as a sentence for the user (for example
 * 'You already have a collection named "Class words".'), or the fallback when it gave no reason.
 */
export async function refusalMessage(response: any, fallback: string): Promise<string> {
  if (response.status !== 400 && response.status !== 409) {
    return fallback;
  }
  try {
    const body = await response.json();
    const reason = body && typeof body.result === "string" ? body.result.replace(/^Error: /, "") : "";
    return reason ? reason.charAt(0).toUpperCase() + reason.slice(1) + "." : fallback;
  } catch (error) {
    return fallback;
  }
}
