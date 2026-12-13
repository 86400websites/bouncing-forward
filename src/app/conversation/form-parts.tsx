import { cn } from "@/lib/utils";
import { COPY } from "@/lib/webinar-campaign/copy";
import { HONEYPOT_FIELD } from "@/lib/webinar-campaign/validation";

/**
 * Shared parts of the /conversation registration form and the pages' link
 * buttons. No hooks and no "use client": the client form uses all of it;
 * the server pages use only AnchorCta and the class names. From the campaign library it imports only copy.ts and
 * validation.ts — the server's own form rules, which hold no settings and
 * whose only other import is type-only (erased at build time) — so nothing
 * that reads settings can reach the browser through this file, and the
 * browser's checks can never drift from the server's.
 */

/** The sign-up address the form posts to (JSON). */
export const SIGNUP_ENDPOINT = "/api/conversation";

/** A stalled request ends as a network failure instead of hanging forever. */
const SIGNUP_TIMEOUT_MS = 30_000;

// The server's rules, shared rather than copied.
export {
  EMAIL_MAX_LENGTH,
  HONEYPOT_FIELD,
  isValidEmail,
  isValidName,
  NAME_MAX_LENGTH,
} from "@/lib/webinar-campaign/validation";

// ── Posting a form ─────────────────────────────────────────────────────────

/**
 * A form field that the API can name in a refusal. The API also still takes
 * `last_name` and `country`, for a page opened before W4 took them off the
 * form; this form never sends them.
 */
export type SignupField = "email" | "first_name" | "session";

export type SignupOutcome =
  /**
   * 200: saved. `emailable`: Mailchimp can email the address. The API never
   * says whether the seat was saved before (one neutral confirmation).
   */
  | { readonly kind: "accepted"; readonly emailable: boolean }
  /** 400 for one field: the form shows its own message next to that field. */
  | { readonly kind: "field"; readonly field: SignupField }
  /** 409: the chosen session has started (the form picks the wording). */
  | { readonly kind: "closed" }
  /** Anything else: one message for the form's status line. */
  | { readonly kind: "failed"; readonly message: string };

const FIELDS: readonly SignupField[] = ["email", "first_name", "session"];

const FIELD_CODES: readonly string[] = [
  "invalid_email",
  "invalid_name",
  "invalid_session",
];

function failed(message: string): SignupOutcome {
  return { kind: "failed", message };
}

/**
 * What an answer from the sign-up address means for the form. Success needs
 * a 200 whose body confirms it (`ok`, `accepted` and a boolean `emailable`)
 * — never the status alone. 409 → closed, or with the code "changed" (W3:
 * the webinar changed while the page was open) → "reload the page"; 429 →
 * rate-limited, or the provider's own limit; 404 (switched off since the
 * page loaded) and 503 → not configured; a 400 that names a field → that
 * field; any other 400 → "check the form"; 502 and anything unexpected →
 * "try again".
 */
export function readSignupResponse(
  status: number,
  body: unknown,
): SignupOutcome {
  const data: Record<string, unknown> =
    typeof body === "object" && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  const code = typeof data.code === "string" ? data.code : "";

  if (status === 200) {
    return data.ok === true &&
      data.accepted === true &&
      typeof data.emailable === "boolean"
      ? { kind: "accepted", emailable: data.emailable }
      : failed(COPY.errors.upstream);
  }
  if (status === 400) {
    const field = FIELDS.find((name) => name === data.field);
    return field && FIELD_CODES.includes(code)
      ? { kind: "field", field }
      : failed(COPY.errors.invalidRequest);
  }
  // W3: the webinar changed while the page was open (reload, then retry).
  if (status === 409) {
    return code === "changed"
      ? failed(COPY.errors.changed)
      : { kind: "closed" };
  }
  if (status === 429) {
    return failed(
      code === "provider_limited"
        ? COPY.errors.providerLimited
        : COPY.errors.rateLimited,
    );
  }
  if (status === 404 || status === 503) {
    return failed(COPY.errors.notConfigured);
  }
  return failed(COPY.errors.upstream);
}

/** Posts one form as JSON. Never throws: a failed request is "network". */
export async function postSignup(
  body: Readonly<Record<string, string>>,
): Promise<SignupOutcome> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SIGNUP_TIMEOUT_MS);
  try {
    const response = await fetch(SIGNUP_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    let data: unknown = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    return readSignupResponse(response.status, data);
  } catch {
    return failed(COPY.errors.network);
  } finally {
    clearTimeout(timer);
  }
}

/** The honeypot's value; read it before the first `await` of a submit. */
export function readHoneypot(form: HTMLFormElement): string {
  const value = new FormData(form).get(HONEYPOT_FIELD);
  return typeof value === "string" ? value : "";
}

// ── Fields ─────────────────────────────────────────────────────────────────

export const labelClass = "text-sm font-semibold";

/** The style-guide input, with its error state (border + message). */
export function inputClass(invalid: boolean): string {
  return cn(
    "border-input bg-background focus-visible:border-ring focus-visible:ring-ring/40 mt-2 w-full scroll-mt-24 rounded-md border px-4 py-2.5 text-base transition-colors outline-none focus-visible:ring-2",
    invalid &&
      "border-destructive focus-visible:border-destructive focus-visible:ring-destructive/40",
  );
}

/** The id of a field's error message (its `aria-describedby` target). */
export function errorId(fieldId: string): string {
  return `${fieldId}-error`;
}

/** A field's error, right under it (style guide: text-destructive). */
export function FieldError({
  id,
  message,
}: {
  id: string;
  message: string | undefined;
}) {
  return message ? (
    <p id={id} className="text-destructive mt-2 text-sm">
      {message}
    </p>
  ) : null;
}

export function TextField({
  id,
  name,
  label,
  value,
  onChange,
  error,
  autoComplete,
  type = "text",
  required = false,
  maxLength,
}: {
  id: string;
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error: string | undefined;
  autoComplete: string;
  type?: "text" | "email";
  required?: boolean;
  maxLength?: number;
}) {
  const isEmail = type === "email";
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <input
        id={id}
        name={name}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete={autoComplete}
        autoCapitalize={isEmail ? "none" : undefined}
        spellCheck={isEmail ? false : undefined}
        required={required}
        maxLength={maxLength}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId(id) : undefined}
        className={inputClass(Boolean(error))}
      />
      <FieldError id={errorId(id)} message={error} />
    </div>
  );
}

/**
 * The bot trap: off screen, hidden from assistive technology, out of the tab
 * order and never autofilled. People leave it empty; the server refuses a
 * filled one without saying why.
 */
export function Honeypot({ id }: { id: string }) {
  return (
    <div
      aria-hidden="true"
      className="absolute top-auto -left-[9999px] h-px w-px overflow-hidden"
    >
      <input
        id={id}
        name={HONEYPOT_FIELD}
        type="text"
        tabIndex={-1}
        autoComplete="off"
      />
    </div>
  );
}

/**
 * The submit button. While a request is in flight it is aria-disabled, not
 * disabled: a disabled button loses focus (the browser moves it to the
 * page), so a refusal shown in the status line would leave keyboard users
 * lost. The form's in-flight guard already stops a second submit.
 */
export function SubmitButton({
  sending,
  label,
  sendingLabel,
}: {
  sending: boolean;
  label: string;
  sendingLabel: string;
}) {
  return (
    <button
      type="submit"
      aria-disabled={sending || undefined}
      className="bg-primary text-primary-foreground hover:bg-brand-primary-hover focus-visible:outline-ring mt-5 inline-flex min-h-12 w-full scroll-mt-24 items-center justify-center rounded-full px-7 py-3 font-[family-name:var(--font-display)] text-base font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
    >
      {sending ? sendingLabel : label}
    </button>
  );
}

/** The form's polite live region: refusals that belong to no single field. */
export function StatusMessage({ message }: { message: string }) {
  return (
    <p
      aria-live="polite"
      className={message ? "text-destructive mt-3 text-sm" : "sr-only"}
    >
      {message}
    </p>
  );
}

// ── Link buttons ───────────────────────────────────────────────────────────

// Every link button scrolls clear of the sticky site header (scroll-mt-24)
// when it takes keyboard focus, and is at least a 44 px tap target.

/** PrimaryCta's look (src/components/site/begin-your-crossing.tsx). */
export const PRIMARY_CTA_CLASS =
  "bg-primary text-primary-foreground hover:bg-brand-primary-hover focus-visible:outline-ring inline-flex min-h-11 scroll-mt-24 items-center rounded-full px-6 py-3 font-[family-name:var(--font-display)] text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2";

/** SecondaryCta's look. */
export const SECONDARY_CTA_CLASS =
  "border-primary text-primary hover:bg-muted focus-visible:outline-ring inline-flex min-h-11 scroll-mt-24 items-center rounded-full border px-6 py-3 font-[family-name:var(--font-display)] text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2";

/** The landing page's large "save my seat" jump button (phones). */
export const JUMP_CTA_CLASS =
  "bg-primary text-primary-foreground hover:bg-brand-primary-hover focus-visible:outline-ring inline-flex min-h-12 w-full scroll-mt-24 items-center justify-center rounded-full px-8 py-3 font-[family-name:var(--font-display)] text-base font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 sm:w-auto";

/** A quiet text link in the brand's accent, still a 44 px tap target. */
export const TEXT_LINK_CLASS =
  "text-brand-accent-text hover:text-foreground focus-visible:outline-ring inline-flex min-h-11 scroll-mt-24 items-center rounded-sm font-[family-name:var(--font-display)] text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2";

/**
 * A link button as a plain <a>, for destinations next/link must not handle:
 * the joining link and calendar file (route handlers — prefetching the join
 * link would follow its redirect to the meeting host), in-page anchors and
 * other sites. `newTab` opens a new tab with a safe `rel` and says so to
 * screen readers. `className` replaces the variant's look.
 */
export function AnchorCta({
  href,
  label,
  variant = "primary",
  newTab = false,
  className,
}: {
  href: string;
  label: string;
  variant?: "primary" | "secondary";
  newTab?: boolean;
  className?: string;
}) {
  return (
    <a
      href={href}
      target={newTab ? "_blank" : undefined}
      rel={newTab ? "noopener noreferrer" : undefined}
      className={
        className ??
        (variant === "primary" ? PRIMARY_CTA_CLASS : SECONDARY_CTA_CLASS)
      }
    >
      {label}
      {newTab ? <span className="sr-only"> {COPY.seat.newTab}</span> : null}
    </a>
  );
}
