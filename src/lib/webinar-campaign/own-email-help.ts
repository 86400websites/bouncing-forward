import { fill } from "./copy";
import { MANAGER_COPY } from "./manager-copy";
import {
  hasHiddenCharacter,
  kilobytes,
  normaliseOwnHtml,
  OWN_EMAIL_TEXT,
  OWN_HTML_MAX_BYTES,
  OWN_HTML_MAX_KB,
  utf8Bytes,
} from "./own-emails";

/**
 * W4 — what the Webinar Manager does around the owner's own emails besides
 * checking them: reading a file the owner chose, and the advice beside an
 * email's box and in the preview. Advice never stops a save.
 *
 * Apart from own-emails.ts because it uses the manager's words: the public
 * pages load that module (through the event's draft), and must never carry
 * these. Pure and browser-safe: no Node APIs, settings or secrets.
 */

/** A file bigger than this is never read: no email comes near it. */
const MAX_READ_BYTES = 5_000_000;

export type ChosenFile =
  | { readonly kind: "html"; readonly html: string }
  | { readonly kind: "refused"; readonly message: string };

/**
 * The HTML in a file the owner chose, as it would be stored, or why it can't
 * be used: a Word file, an empty one, one over the limit or one in another
 * text format. A refused file never replaces what is in the box.
 */
export async function readChosenFile(
  file: Pick<File, "name" | "size" | "text">,
): Promise<ChosenFile> {
  const e = MANAGER_COPY.emails;
  const refused = (
    text: string,
    values: Readonly<Record<string, string>> = {},
  ): ChosenFile => ({
    kind: "refused",
    message: fill(text, { name: file.name, ...values }),
  });
  const tooBig = (bytes: number) =>
    refused(e.fileTooBig, {
      count: String(kilobytes(bytes)),
      max: String(OWN_HTML_MAX_KB),
    });
  if (!/\.html?$/i.test(file.name)) return refused(e.fileNotHtml);
  if (file.size > MAX_READ_BYTES) return tooBig(file.size);
  let html: string;
  try {
    html = normaliseOwnHtml(await file.text());
  } catch {
    return refused(e.fileFailed);
  }
  if (html === "") return refused(e.fileEmpty);
  const bytes = utf8Bytes(html);
  if (bytes > OWN_HTML_MAX_BYTES) return tooBig(bytes);
  if (hasHiddenCharacter(html)) return refused(OWN_EMAIL_TEXT.characters);
  // What the browser writes where the bytes are not UTF-8.
  if (html.includes("�")) return refused(OWN_EMAIL_TEXT.broken);
  return { kind: "html", html };
}

/**
 * Comments, styles, the title and every tag: what a reader never sees. Each
 * part also matches when it is never closed, so the work stays in proportion
 * to the HTML's length whatever it holds.
 */
const UNSEEN =
  /<!--[\s\S]*?(?:-->|$)|<(style|title)\b[\s\S]*?(?:<\/\1\s*>|$)|<[^>]*(?:>|$)/gi;

/** The standard emails 05–07 show the promo code (email-templates.ts). */
const CODE_EMAILS: readonly string[] = ["05", "06", "07"];

/**
 * Advice about one of the owner's own emails, in the manager's words; none
 * for an email left empty. The standard emails say both things themselves:
 * email 01 that the session is recorded (nothing else tells the people who
 * register), and 05 to 07 the promo code.
 */
export function ownEmailNotes(
  id: string,
  html: string,
  offerCode: string,
): string[] {
  if (html.trim() === "") return [];
  const words = html.replace(UNSEEN, "").toLowerCase();
  const code = offerCode.trim();
  const notes: string[] = [];
  if (id === "01" && !words.includes("record")) {
    notes.push(MANAGER_COPY.emails.noteRecording);
  }
  if (
    CODE_EMAILS.includes(id) &&
    code !== "" &&
    !words.includes(code.toLowerCase())
  ) {
    notes.push(fill(MANAGER_COPY.emails.noteCode, { code }));
  }
  return notes;
}
