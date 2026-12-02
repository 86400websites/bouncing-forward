"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import {
  clearPreviousNumbersAction,
  mailchimpStatusAction,
  MANAGER_PATH,
  prepareMailchimpAction,
  publishAction,
  readManagerAccess,
  saveDraftAction,
  scheduleMailchimpAction,
  signedOutResult,
  startNewWebinarAction,
  switchOffAction,
  unscheduleMailchimpAction,
  type ActionResult,
  type FormFields,
  type ManagerDeps,
} from "@/lib/webinar-campaign/manager";

/**
 * The Webinar Manager's server actions (W3): one per change the page can
 * make. Next.js checks each request's Origin before it runs an action. Each
 * action then checks the report session itself — the same signed cookie and
 * the same rules as /report — and does no work without a valid one; only
 * then does it call its pure function in src/lib/webinar-campaign/manager.ts,
 * which re-reads the store and enforces every rule. After a change that the
 * page shows, the page is read again.
 *
 * Wiring only: no rule lives here. Client components never import this
 * file: the server page passes each action to them as a prop.
 */

/** Largest number of fields read from one form (the draft has about 40). */
const MAX_FIELDS = 200;

function deps(): ManagerDeps {
  return { env: process.env, fetch, now: () => new Date() };
}

async function signedIn(): Promise<boolean> {
  const cookie = (await headers()).get("cookie");
  return (
    readManagerAccess(process.env, cookie, new Date()).kind === "signed-in"
  );
}

/** The form's text fields (React's own `$ACTION…` fields and files left out). */
function fieldsOf(formData: FormData): FormFields {
  const fields: Record<string, string[]> = Object.create(null);
  let count = 0;
  for (const [name, value] of formData.entries()) {
    if (typeof value !== "string" || name.startsWith("$ACTION")) continue;
    if (++count > MAX_FIELDS) break;
    (fields[name] ??= []).push(value);
  }
  return fields;
}

async function run(
  formData: FormData,
  work: (fields: FormFields) => Promise<ActionResult>,
  refresh: (result: ActionResult) => boolean,
): Promise<ActionResult> {
  if (!(await signedIn())) return signedOutResult();
  const result = await work(fieldsOf(formData));
  if (refresh(result)) revalidatePath(MANAGER_PATH);
  return result;
}

const whenDone = (result: ActionResult) => result.ok;
const never = () => false;

export async function saveDraft(
  _previous: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  return run(formData, (fields) => saveDraftAction(deps(), fields), whenDone);
}

export async function publish(
  _previous: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  return run(formData, (fields) => publishAction(deps(), fields), whenDone);
}

export async function startNewWebinar(
  _previous: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  return run(
    formData,
    (fields) => startNewWebinarAction(deps(), fields),
    whenDone,
  );
}

export async function switchOff(
  _previous: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  return run(formData, (fields) => switchOffAction(deps(), fields), whenDone);
}

export async function clearPreviousNumbers(
  _previous: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  return run(
    formData,
    (fields) => clearPreviousNumbersAction(deps(), fields),
    whenDone,
  );
}

export async function prepareMailchimp(
  _previous: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  // Prepare locks the start time even when Mailchimp reports a problem.
  return run(
    formData,
    (fields) => prepareMailchimpAction(deps(), fields),
    () => true,
  );
}

export async function scheduleMailchimp(
  _previous: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  return run(
    formData,
    (fields) => scheduleMailchimpAction(deps(), fields),
    never,
  );
}

export async function unscheduleMailchimp(
  _previous: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  return run(
    formData,
    (fields) => unscheduleMailchimpAction(deps(), fields),
    never,
  );
}

export async function checkMailchimp(
  _previous: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  return run(
    formData,
    (fields) => mailchimpStatusAction(deps(), fields),
    never,
  );
}
