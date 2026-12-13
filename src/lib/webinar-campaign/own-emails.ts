import { fill } from "./copy";
import type { EmailId } from "./timing";

/**
 * W4 — the owner's own emails. For any of the seven webinar emails the owner
 * may give the whole HTML (chosen as a file or pasted in the Webinar
 * Manager) and a subject line; each replaces the standard one
 * (docs/content/webinar-emails/) for that webinar only. An email left empty
 * goes out as the standard one.
 *
 * They belong to the webinar's draft (manager-model.ts ManagerDraft.emails,
 * absent while there are none), so they are saved, previewed and published
 * with the rest of it. Three places check them:
 * - manager-model.ts validateDraft: their shape and size, on every write and
 *   every read of a stored draft. Nothing here depends on what an email says.
 * - email-render.ts ownEmailProblems and ownSubjectProblems: what an email
 *   holds (its links, pictures, unsubscribe link, no placeholder or Mailchimp
 *   tag left open), when the owner saves and again whenever the emails are
 *   made. A rule added later can therefore never make a stored webinar
 *   unreadable: its page and joining link keep working, and only the emails
 *   report the problem.
 * - mailchimp-manager.ts unreadableLine: markup that the read-back from
 *   Mailchimp could not compare.
 *
 * Pure and browser-safe: no Node APIs, settings or secrets.
 */

export const OWN_EMAIL_IDS = [
  "01",
  "02",
  "03",
  "04",
  "05",
  "06",
  "07",
] as const satisfies readonly EmailId[];

/** "" for the part that keeps the standard one; never both empty. */
export type OwnEmail = { readonly subject: string; readonly html: string };

/** Only the emails the owner changed. */
export type OwnEmails = { readonly [id in EmailId]?: OwnEmail };

export type OwnEmailPart = "subject" | "html";

/** The form field that holds an email's subject or HTML. */
export function ownEmailField(id: EmailId, part: OwnEmailPart): string {
  return `emails.${id}.${part}`;
}

/** Every own-email form field, in form order. */
export const OWN_EMAIL_FIELDS: readonly string[] = OWN_EMAIL_IDS.flatMap(
  (id) => [ownEmailField(id, "subject"), ownEmailField(id, "html")],
);

/** Mailchimp's limit for a subject line, in characters. */
export const OWN_SUBJECT_MAX = 150;
/** Gmail cuts an email off at about 102 KB; this many bytes stay under it. */
export const OWN_HTML_MAX_KB = 100;
export const OWN_HTML_MAX_BYTES = OWN_HTML_MAX_KB * 1000;

/**
 * Every problem message, `{placeholders}` filled with fill(). Shown next to
 * the email's box, so none of them repeats which email it is. Proposed
 * wording (the owner reviews the manager's own words).
 */
export const OWN_EMAIL_TEXT = {
  tooBig:
    "Keep this email to {max} KB or less (it has {count} KB): Gmail cuts off longer emails.",
  characters:
    "This HTML has hidden control characters, so part of it would not show. Save the file as UTF-8 and choose it again.",
  broken:
    "Some letters didn’t come through (they show as �). Save the file as UTF-8 and choose it again.",
  notWhole:
    "This isn’t a whole email: it needs its <body>, </body> and </html> tags. Choose the whole file, or paste all of it.",
  placeholder:
    "Replace the {{…}} placeholder with the real words: your own HTML is sent exactly as written.",
  pending: "Replace the “[… pending …]” placeholder with the real words.",
  noUnsubscribe:
    "Add the unsubscribe link: a link whose address is *|UNSUB|*, with a word such as Unsubscribe to click. Every email needs one.",
  mainLink:
    "This email needs a link to {url}, with words or a picture to click. Check that you chose the right file for this email.",
  outlookLink:
    "In Outlook for Windows, a button to {url} is missing or leads to another page. Give the button in the HTML’s <!--[if mso]> part that same address.",
  rule: "Fix this in the HTML{where}: {problem}.",
  picture:
    "Fix this in the HTML{where}: {problem}. Host the email’s pictures in Mailchimp: their addresses then start with https://mcusercontent.com/.",
  mergeTag:
    "A Mailchimp tag isn’t complete: it starts with *| and ends with |*, like *|FNAME|*, all on one line and with no HTML inside it.",
  condition:
    "A Mailchimp condition isn’t complete: every *|{kind}:…|* needs its own *|END:{kind}|* straight after the words it covers, with any *|ELSE:|* in between. Otherwise part of the email may not show.",
  hiddenLink:
    "A Mailchimp condition hides this email’s main link or its unsubscribe link from some people. Put the condition’s end (*|END:IF|* or *|END:INTERESTED|*) straight after the words it covers, before the links.",
  unreadable:
    "Fix line {line} of the HTML: it has a stray “<”, a tag or comment that isn’t closed, or something emails can’t use (such as a script, an iframe or an SVG picture).",
  twin: "This is the same HTML as email {email}. Check that you chose the right file for each email.",
  together:
    "Your emails are too big to save together, and this one is the largest. Make it smaller, or leave it empty to send the standard email.",
} as const;

/** "02", "02 and 05", "02, 05 and 07". */
export function wordList(items: readonly string[]): string {
  return items.length < 2
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** The HTML as it is stored: no byte-order mark, "\n" line ends, trimmed. */
export function normaliseOwnHtml(value: string): string {
  return value.replace(/\r\n?/g, "\n").trim();
}

/** The size that counts for an email: its UTF-8 bytes. */
export function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).length;
}

/** Whole kilobytes, rounded up, for the messages ("101 KB", never "100"). */
export function kilobytes(bytes: number): number {
  return Math.ceil(bytes / 1000);
}

/** The problem with an email over the limit (`html` normalised), or null. */
export function tooBigProblem(html: string): string | null {
  const bytes = utf8Bytes(html);
  return bytes > OWN_HTML_MAX_BYTES
    ? fill(OWN_EMAIL_TEXT.tooBig, {
        max: String(OWN_HTML_MAX_KB),
        count: String(kilobytes(bytes)),
      })
    : null;
}

/**
 * The emails over the limit in a form about to be sent, each with the
 * server's own answer. The manager's page asks this first: a very big paste
 * would never arrive (Next.js refuses a request over 1 MB), and the page
 * could only say that it couldn't reach the site.
 */
export function tooBigEmails(
  form: Pick<FormData, "get">,
): { field: string; message: string }[] {
  return OWN_EMAIL_IDS.flatMap((id) => {
    const field = ownEmailField(id, "html");
    const value = form.get(field);
    const message =
      typeof value === "string" ? tooBigProblem(normaliseOwnHtml(value)) : null;
    return message === null ? [] : [{ field, message }];
  });
}

/**
 * True when the HTML holds a control character other than a line break or a
 * tab, or half of a surrogate pair: signs of a file saved in another text
 * format, which no mail program shows as meant.
 */
export function hasHiddenCharacter(html: string): boolean {
  for (let i = 0; i < html.length; i += 1) {
    const code = html.charCodeAt(i);
    if (code === 0x09 || code === 0x0a) continue;
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) return true;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = html.charCodeAt(i + 1); // NaN past the end
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i += 1; // a valid pair: skip its low half
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}
