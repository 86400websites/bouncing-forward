"use client";

import Link from "next/link";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from "react";
import { cn } from "@/lib/utils";
import { readTabSource } from "@/lib/webinar-campaign/arrival-tab";
import { COPY, fill } from "@/lib/webinar-campaign/copy";
import type { SeatFormView, SessionView } from "@/lib/webinar-campaign/view";
import {
  AnchorCta,
  FieldError,
  HONEYPOT_FIELD,
  Honeypot,
  NAME_MAX_LENGTH,
  SIGNUP_ENDPOINT,
  StatusMessage,
  SubmitButton,
  TEXT_LINK_CLASS,
  TextField,
  errorId,
  inputClass,
  isValidEmail,
  isValidName,
  labelClass,
  postSignup,
  readHoneypot,
  type SignupField,
} from "./form-parts";

/**
 * The webinar's registration form (W1): first name, email, an optional last
 * name and country and, when the campaign has several sessions, the
 * session — only sessions that have not started are offered. The checks
 * are the server's own (validation.ts); a refusal appears next to its field
 * (or in the status line) and every typed value is kept. One request at a
 * time. The confirmation links only to BF addresses (the joining link and
 * calendar file) and Google Calendar, whose entry also carries the BF
 * joining link — never a meeting address. W2: the body also carries the
 * tab's source key when one is stored (arrival-tab.ts), and only the key.
 * W3: with `previewNote` (the Webinar Manager's preview of a draft) the
 * submit button is disabled, that one-line note says so, and nothing is ever
 * sent. The note comes in as a prop, so the public form never imports the
 * manager's words (which would ship them in /conversation's script).
 */

type Values = {
  readonly firstName: string;
  readonly lastName: string;
  readonly email: string;
  readonly country: string;
  readonly sessionId: string;
};

type Errors = Partial<Record<SignupField, string>>;

type Confirmed = {
  readonly session: SessionView;
  readonly emailable: boolean;
  readonly firstName: string;
  readonly email: string;
};

const FORM_HEADING_ID = "seat-form-heading";
const CONFIRMED_HEADING_ID = "seat-confirmed-heading";

const IDS = {
  first_name: "seat-first-name",
  last_name: "seat-last-name",
  email: "seat-email",
  country: "seat-country",
  session: "seat-session",
} as const satisfies Record<SignupField, string>;

/** The order the fields appear in: the first invalid one takes focus. */
const FIELD_ORDER: readonly SignupField[] = [
  "first_name",
  "last_name",
  "email",
  "country",
  "session",
];

/** Shown next to a field the server refuses (a 400 that names it). */
const SERVER_MESSAGES: Readonly<Record<SignupField, string>> = {
  first_name: COPY.seat.hintFirstName,
  last_name: COPY.seat.hintLastName,
  email: COPY.errors.invalidEmail,
  country: COPY.api.invalid_country,
  session: COPY.seat.hintSession,
};

function check(values: Values, view: SeatFormView): Errors {
  const errors: Errors = {};
  if (!isValidName(values.firstName, true)) {
    errors.first_name = COPY.seat.hintFirstName;
  }
  if (!isValidName(values.lastName, false)) {
    errors.last_name = COPY.seat.hintLastName;
  }
  if (!isValidEmail(values.email)) errors.email = COPY.seat.hintEmail;
  if (values.country !== "" && !view.countries.includes(values.country)) {
    errors.country = COPY.api.invalid_country;
  }
  if (!view.sessions.some((session) => session.id === values.sessionId)) {
    errors.session = COPY.seat.hintSession;
  }
  return errors;
}

function sessionInputId(sessionId: string): string {
  return `${IDS.session}-${sessionId}`;
}

/** The element that takes focus for a field (a session: its radio). */
function focusId(
  field: SignupField,
  values: Values,
  view: SeatFormView,
): string {
  if (field !== "session") return IDS[field];
  const chosen =
    view.sessions.find((session) => session.id === values.sessionId) ??
    view.sessions[0];
  return chosen ? sessionInputId(chosen.id) : IDS.session;
}

export function SeatForm({
  view,
  previewNote,
}: {
  view: SeatFormView;
  /** The manager's preview: its note, shown under the disabled button. */
  previewNote?: string;
}) {
  const preview = previewNote !== undefined;
  const [values, setValues] = useState<Values>(() => ({
    firstName: "",
    lastName: "",
    email: "",
    country: "",
    // One session left to choose from: it is the choice.
    sessionId: view.sessions.length === 1 ? view.sessions[0].id : "",
  }));
  const [attempted, setAttempted] = useState(false);
  const [serverErrors, setServerErrors] = useState<Errors>({});
  const [status, setStatus] = useState("");
  const [sending, setSending] = useState(false);
  const [confirmed, setConfirmed] = useState<Confirmed | null>(null);
  // A fresh object per request, so focusing the same field twice still runs.
  const [focusRequest, setFocusRequest] = useState<{ id: string } | null>(null);
  const inFlight = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Focus moves after the render that adds the message, so it is announced.
  useEffect(() => {
    if (focusRequest) document.getElementById(focusRequest.id)?.focus();
  }, [focusRequest]);

  useEffect(() => {
    if (confirmed) headingRef.current?.focus();
  }, [confirmed]);

  const errors: Errors = {
    ...serverErrors,
    ...(attempted ? check(values, view) : {}),
  };

  function change(field: SignupField, patch: Partial<Values>) {
    setValues((current) => ({ ...current, ...patch }));
    setServerErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (preview || inFlight.current) return;
    // Read the form before the first await (React clears currentTarget).
    const trap = readHoneypot(event.currentTarget);
    const submitted = values;
    const found = check(submitted, view);
    setAttempted(true);
    setStatus("");
    setServerErrors({});
    const firstInvalid = FIELD_ORDER.find((field) => found[field]);
    if (firstInvalid) {
      setFocusRequest({ id: focusId(firstInvalid, submitted, view) });
      return;
    }
    const session = view.sessions.find(
      (option) => option.id === submitted.sessionId,
    );
    if (!session) return;

    inFlight.current = true;
    setSending(true);
    try {
      // W2: where this tab came from; never throws, null when unknown.
      const source = readTabSource(view.campaignId);
      const outcome = await postSignup({
        intent: "seat",
        email: submitted.email.trim(),
        first_name: submitted.firstName.trim(),
        last_name: submitted.lastName.trim(),
        country: submitted.country,
        session: session.id,
        // W3: the webinar this form showed; refused if it has changed since.
        webinar: session.binding,
        [HONEYPOT_FIELD]: trap,
        ...(source === null ? {} : { source }),
      });
      if (outcome.kind === "accepted") {
        setConfirmed({
          session,
          emailable: outcome.emailable,
          firstName: submitted.firstName.trim(),
          email: submitted.email.trim(),
        });
      } else if (outcome.kind === "closed") {
        setStatus(
          view.chooseSession ? COPY.errors.sessionClosed : COPY.errors.closed,
        );
      } else if (
        outcome.kind === "field" &&
        (outcome.field !== "session" || view.chooseSession)
      ) {
        setServerErrors({ [outcome.field]: SERVER_MESSAGES[outcome.field] });
        setFocusRequest({ id: focusId(outcome.field, submitted, view) });
      } else {
        setStatus(
          outcome.kind === "failed"
            ? outcome.message
            : COPY.errors.invalidRequest,
        );
      }
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  return (
    <section
      id={view.elementId}
      aria-labelledby={confirmed ? CONFIRMED_HEADING_ID : FORM_HEADING_ID}
      className="scroll-mt-24"
    >
      {confirmed ? (
        <SeatConfirmation
          confirmed={confirmed}
          registration={view.meetingMode === "registration"}
          headingRef={headingRef}
        />
      ) : (
        <form
          noValidate
          method="post"
          action={SIGNUP_ENDPOINT}
          onSubmit={onSubmit}
          className="border-border bg-card relative rounded-xl border p-6 shadow-sm sm:p-8"
        >
          <h2
            id={FORM_HEADING_ID}
            className="text-2xl leading-tight font-extrabold sm:text-3xl"
          >
            {view.heading}
          </h2>
          <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
            {view.helper}
          </p>

          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            <TextField
              id={IDS.first_name}
              name="first_name"
              label={COPY.seat.firstName}
              autoComplete="given-name"
              required
              maxLength={NAME_MAX_LENGTH}
              value={values.firstName}
              onChange={(firstName) => change("first_name", { firstName })}
              error={errors.first_name}
            />
            <TextField
              id={IDS.last_name}
              name="last_name"
              label={COPY.seat.lastName}
              autoComplete="family-name"
              maxLength={NAME_MAX_LENGTH}
              value={values.lastName}
              onChange={(lastName) => change("last_name", { lastName })}
              error={errors.last_name}
            />
          </div>

          <div className="mt-5">
            <TextField
              id={IDS.email}
              name="email"
              type="email"
              label={COPY.seat.email}
              autoComplete="email"
              required
              value={values.email}
              onChange={(email) => change("email", { email })}
              error={errors.email}
            />
          </div>

          <div className="mt-5">
            <label htmlFor={IDS.country} className={labelClass}>
              {COPY.seat.country}
            </label>
            <select
              id={IDS.country}
              name="country"
              autoComplete="country-name"
              value={values.country}
              onChange={(event) =>
                change("country", { country: event.target.value })
              }
              aria-invalid={errors.country ? true : undefined}
              aria-describedby={
                errors.country ? errorId(IDS.country) : undefined
              }
              className={inputClass(Boolean(errors.country))}
            >
              <option value="">{COPY.seat.countryNone}</option>
              {view.countries.map((country) => (
                <option key={country} value={country}>
                  {country}
                </option>
              ))}
            </select>
            <FieldError id={errorId(IDS.country)} message={errors.country} />
          </div>

          {view.chooseSession ? (
            // ARIA supports aria-invalid on the group, not on each radio.
            <fieldset
              role="radiogroup"
              aria-labelledby={`${IDS.session}-legend`}
              aria-invalid={errors.session ? true : undefined}
              aria-describedby={
                errors.session ? errorId(IDS.session) : undefined
              }
              className="mt-6"
            >
              <legend id={`${IDS.session}-legend`} className={labelClass}>
                {COPY.seat.session}
              </legend>
              <div className="mt-3 grid gap-3">
                {view.sessions.map((session) => {
                  const checked = values.sessionId === session.id;
                  return (
                    <label
                      key={session.id}
                      className={cn(
                        "flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors",
                        checked
                          ? "border-brand-accent bg-brand-accent/10"
                          : errors.session
                            ? "border-destructive"
                            : "border-border hover:border-brand-accent/60",
                      )}
                    >
                      <input
                        id={sessionInputId(session.id)}
                        type="radio"
                        name="session"
                        value={session.id}
                        checked={checked}
                        onChange={() =>
                          change("session", { sessionId: session.id })
                        }
                        required
                        aria-describedby={
                          errors.session ? errorId(IDS.session) : undefined
                        }
                        className="accent-brand-accent focus-visible:outline-ring mt-1 size-4 shrink-0 scroll-mt-24 focus-visible:outline-2 focus-visible:outline-offset-2"
                      />
                      <span className="font-[family-name:var(--font-display)] font-bold">
                        {session.label}
                      </span>
                    </label>
                  );
                })}
              </div>
              <FieldError id={errorId(IDS.session)} message={errors.session} />
            </fieldset>
          ) : null}

          <Honeypot id="seat-bf-trap" />

          <p className="text-muted-foreground mt-6 text-sm leading-relaxed">
            {COPY.seat.purpose}
          </p>
          <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
            {view.recording}
          </p>
          {preview ? (
            <PreviewSubmit label={view.submit} note={previewNote ?? ""} />
          ) : (
            <SubmitButton
              sending={sending}
              label={view.submit}
              sendingLabel={COPY.seat.sending}
            />
          )}
          <StatusMessage message={status} />
        </form>
      )}
    </section>
  );
}

/**
 * The manager's preview: the same button, disabled (so neither a click nor
 * the Enter key can submit), and a one-line note saying so.
 */
function PreviewSubmit({ label, note }: { label: string; note: string }) {
  return (
    <>
      <button
        type="submit"
        disabled
        className="bg-primary text-primary-foreground mt-5 inline-flex min-h-12 w-full items-center justify-center rounded-full px-7 py-3 font-[family-name:var(--font-display)] text-base font-bold opacity-60 disabled:cursor-not-allowed"
      >
        {label}
      </button>
      <p className="text-muted-foreground mt-3 text-sm leading-relaxed">
        {note}
      </p>
    </>
  );
}

/**
 * The seat confirmation. Every emailable sign-up gets the same neutral line,
 * whether or not the address had saved this seat before, so the page never
 * reveals someone else's registration. Not emailable: a different line
 * (never "on their way"). The same links either way, so the visitor can
 * still join and add the event to a calendar. In Zoom-registration mode the
 * second step comes first — register on Zoom now; Zoom emails the personal
 * joining link.
 */
function SeatConfirmation({
  confirmed,
  registration,
  headingRef,
}: {
  confirmed: Confirmed;
  registration: boolean;
  headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const { session, emailable, firstName, email } = confirmed;
  const sentLine = emailable
    ? COPY.seat.confirmedSent
    : COPY.seat.confirmedNotEmailable;
  return (
    <div className="border-brand-accent bg-card rounded-xl border-2 p-6 wrap-anywhere shadow-sm sm:p-8">
      <p
        id="seat-confirmed-eyebrow"
        className="text-brand-accent-text text-xs font-bold tracking-[0.08em] uppercase"
      >
        {COPY.seat.confirmedEyebrow}
      </p>
      <h2
        id={CONFIRMED_HEADING_ID}
        ref={headingRef}
        tabIndex={-1}
        aria-describedby="seat-confirmed-eyebrow seat-confirmed-sent"
        className="mt-3 text-2xl leading-tight font-extrabold outline-none sm:text-3xl"
      >
        {fill(COPY.seat.confirmedHeading, {
          name: firstName,
          date: session.date,
        })}
      </h2>
      <p className="text-muted-foreground mt-3 leading-relaxed">
        {session.label}
      </p>
      <p
        id="seat-confirmed-sent"
        className="text-muted-foreground mt-3 leading-relaxed"
      >
        {fill(sentLine, { email })}
      </p>

      <div className="border-border mt-6 border-t pt-6">
        {registration ? (
          <p className="mb-4 leading-relaxed font-semibold">
            {COPY.seat.registrationStep}
          </p>
        ) : null}
        <AnchorCta
          href={session.joinPath}
          label={
            registration ? COPY.seat.registrationLabel : COPY.seat.joinLabel
          }
          newTab
        />
        {registration ? null : (
          <p className="text-muted-foreground mt-3 text-sm leading-relaxed">
            {COPY.seat.joinHint}
          </p>
        )}
        <div className="mt-6 flex flex-wrap gap-3">
          <AnchorCta
            href={session.icsPath}
            label={COPY.seat.icsLabel}
            variant="secondary"
          />
          {session.googleCalendarUrl ? (
            <AnchorCta
              href={session.googleCalendarUrl}
              label={COPY.seat.googleLabel}
              variant="secondary"
              newTab
            />
          ) : null}
        </div>
      </div>

      <div className="mt-6">
        <Link href="/" className={TEXT_LINK_CLASS}>
          {COPY.seat.secondary}
        </Link>
      </div>
    </div>
  );
}
