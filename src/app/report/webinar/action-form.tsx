"use client";

import {
  CircleAlertIcon,
  CircleCheckIcon,
  InfoIcon,
  TriangleAlertIcon,
} from "lucide-react";
import {
  startTransition,
  useActionState,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  PRIMARY_CTA_CLASS,
  SECONDARY_CTA_CLASS,
} from "@/app/conversation/form-parts";
import { cn } from "@/lib/utils";
import { fill } from "@/lib/webinar-campaign/copy";
import type { ActionResult, ReportLine } from "@/lib/webinar-campaign/manager";
import { MANAGER_COPY } from "@/lib/webinar-campaign/manager-copy";

/**
 * The Webinar Manager's form kit (W3): runs one server action per form and
 * shows its answer.
 *
 * - One request at a time: a second submit while one is running is
 *   ignored, so a double click never saves twice (the second save would
 *   only find its revision stale).
 * - The submit button stays disabled until the page has loaded its script,
 *   so the form can never be sent the browser's own way (which would put
 *   the typed values in the address).
 * - The form is never reset by React, so typed values survive a refusal.
 * - A request that fails on the way (no connection, a new deployment) is an
 *   answer too, never a crashed page.
 * - The answer sits in a polite live region that is always present, so
 *   screen readers announce each new one.
 *
 * The server actions arrive as props from the server page; this file never
 * imports them (and imports the manager module's types only).
 */

export type ManagerAction = (
  previous: ActionResult,
  formData: FormData,
) => Promise<ActionResult>;

export const IDLE: ActionResult = { ok: false, tone: "info", message: "" };

export function useManagerForm(action: ManagerAction) {
  const run = useCallback(
    async (
      previous: ActionResult,
      formData: FormData,
    ): Promise<ActionResult> => {
      try {
        return await action(previous, formData);
      } catch {
        // A fresh object each time, so the answer always counts as new.
        return {
          ok: false,
          tone: "error",
          message: MANAGER_COPY.errors.network,
        };
      }
    },
    [action],
  );
  const [state, dispatch, pending] = useActionState(run, IDLE);
  const [ready, setReady] = useState(false);
  const busy = useRef(false);

  useEffect(() => setReady(true), []);
  // Every answer is a new object: the form may send again.
  useEffect(() => {
    busy.current = false;
  }, [state]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    busy.current = true;
    const data = new FormData(event.currentTarget);
    startTransition(() => dispatch(data));
  }

  return { state, pending, ready, onSubmit };
}

// ── Times ─────────────────────────────────────────────────────────────────

/** SAST is UTC+02:00 and IST UTC+05:30, neither with daylight saving. */
const IST_AHEAD_MINUTES = 210;

/** "That’s 11:30 IST." for a SAST "HH:MM"; null while it isn't one. */
export function istText(time: string): string | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]) + IST_AHEAD_MINUTES;
  const day = minutes % 1440;
  const pad = (value: number) => String(value).padStart(2, "0");
  return fill(
    minutes >= 1440
      ? MANAGER_COPY.details.timeIstNextDay
      : MANAGER_COPY.details.timeIst,
    { time: `${pad(Math.floor(day / 60))}:${pad(day % 60)}` },
  );
}

// ── Buttons and fields ────────────────────────────────────────────────────

const BUSY =
  "justify-center aria-disabled:cursor-not-allowed aria-disabled:opacity-60 disabled:cursor-not-allowed disabled:opacity-60";

export const BUTTON_CLASS = {
  primary: cn(PRIMARY_CTA_CLASS, BUSY),
  secondary: cn(SECONDARY_CTA_CLASS, BUSY),
  destructive: cn(
    "bg-destructive text-destructive-foreground hover:bg-destructive/90 focus-visible:outline-ring inline-flex min-h-11 scroll-mt-24 items-center rounded-full px-6 py-3 font-[family-name:var(--font-display)] text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2",
    BUSY,
  ),
} as const;

/**
 * A submit button: disabled until the script has loaded (or when the
 * action can't run here); while its request runs it is aria-disabled, not
 * disabled, so keyboard focus stays on it and the answer is easy to reach.
 */
export function ActionButton({
  label,
  pendingLabel,
  pending,
  ready,
  blocked = false,
  variant = "primary",
  form,
  describedBy,
}: {
  label: string;
  pendingLabel: string;
  pending: boolean;
  ready: boolean;
  blocked?: boolean;
  variant?: keyof typeof BUTTON_CLASS;
  form?: string;
  describedBy?: string;
}) {
  return (
    <button
      type="submit"
      form={form}
      disabled={!ready || blocked}
      aria-disabled={pending || undefined}
      aria-describedby={describedBy}
      className={BUTTON_CLASS[variant]}
    >
      {pending ? pendingLabel : label}
    </button>
  );
}

/** The confirm tick: a 44 px row with its label. */
export function ConfirmTick({
  id,
  label,
  checked,
  onChange,
  invalid,
  describedBy,
}: {
  id: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  invalid: boolean;
  describedBy?: string;
}) {
  return (
    <label
      htmlFor={id}
      className="flex min-h-11 cursor-pointer items-center gap-3 font-semibold"
    >
      <input
        id={id}
        type="checkbox"
        name="confirm"
        value="yes"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className="accent-destructive focus-visible:outline-ring size-5 shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2"
      />
      <span>{label}</span>
    </label>
  );
}

// ── Answers ───────────────────────────────────────────────────────────────

const LINE_ICON = {
  ok: CircleCheckIcon,
  warn: TriangleAlertIcon,
  problem: CircleAlertIcon,
  info: InfoIcon,
} as const;

/**
 * An action's answer: its message (never colour alone: an icon and words),
 * any problems that belong to no single field, and a Mailchimp report's
 * lines. Always rendered, so the region exists before the first answer.
 */
export function ActionAnswer({
  id,
  state,
  extraProblems = [],
  link,
}: {
  id: string;
  state: ActionResult;
  /** Problems no field on the form shows (each field shows its own). */
  extraProblems?: readonly string[];
  link?: { href: string; label: string } | null;
}) {
  const hasMessage = state.message !== "";
  const error = state.tone === "error";
  const Icon = error
    ? CircleAlertIcon
    : state.tone === "success"
      ? CircleCheckIcon
      : InfoIcon;
  const lines: readonly ReportLine[] = state.lines ?? [];
  return (
    <div id={id} aria-live="polite" className={hasMessage ? "mt-4" : "sr-only"}>
      {hasMessage ? (
        <div
          className={cn(
            "bg-card rounded-xl border-2 p-4 sm:p-5",
            error ? "border-destructive" : "border-brand-accent",
          )}
        >
          <p className="flex items-start gap-3">
            <Icon
              aria-hidden="true"
              className={cn(
                "mt-0.5 size-5 shrink-0",
                error ? "text-destructive" : "text-brand-accent-text",
              )}
            />
            <span
              className={cn(
                "leading-relaxed font-semibold",
                error && "text-destructive",
              )}
            >
              {state.message}
            </span>
          </p>
          {extraProblems.length > 0 ? (
            <ul className="mt-3 list-disc space-y-1 pl-12 text-sm leading-relaxed">
              {extraProblems.map((problem, index) => (
                <li key={`${index}-${problem}`}>{problem}</li>
              ))}
            </ul>
          ) : null}
          {lines.length > 0 ? (
            <ul className="mt-3 space-y-2 text-sm leading-relaxed">
              {lines.map((line, index) => {
                const LineIcon = LINE_ICON[line.tone] ?? InfoIcon;
                return (
                  <li
                    key={`${index}-${line.text}`}
                    className="flex items-start gap-2 break-words"
                  >
                    <LineIcon
                      aria-hidden="true"
                      className={cn(
                        "mt-0.5 size-4 shrink-0",
                        line.tone === "problem"
                          ? "text-destructive"
                          : "text-brand-accent-text",
                      )}
                    />
                    <span>{line.text}</span>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {link ? (
            <p className="mt-3">
              <a
                href={link.href}
                className="text-brand-accent-text hover:text-foreground focus-visible:outline-ring inline-flex min-h-11 items-center rounded-sm font-[family-name:var(--font-display)] text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                {link.label}
              </a>
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// ── A form with one confirm tick ──────────────────────────────────────────

/**
 * Publish, switch off and clear the numbers: hidden fields, one confirm
 * tick and one button. The tick clears after a change went through.
 */
export function ConfirmForm({
  id,
  action,
  hidden,
  confirmLabel,
  submitLabel,
  pendingLabel,
  variant = "primary",
  blocked = false,
}: {
  id: string;
  action: ManagerAction;
  hidden: Readonly<Record<string, string>>;
  confirmLabel: string;
  submitLabel: string;
  pendingLabel: string;
  variant?: keyof typeof BUTTON_CLASS;
  blocked?: boolean;
}) {
  const { state, pending, ready, onSubmit } = useManagerForm(action);
  const [checked, setChecked] = useState(false);
  const answerId = `${id}-answer`;
  const missingTick = !state.ok && (state.problems ?? []).length > 0;

  useEffect(() => {
    if (state.ok) setChecked(false);
  }, [state]);

  return (
    <form method="post" noValidate onSubmit={onSubmit} className="mt-4">
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <ConfirmTick
        id={`${id}-confirm`}
        label={confirmLabel}
        checked={checked}
        onChange={setChecked}
        invalid={missingTick}
        describedBy={missingTick ? answerId : undefined}
      />
      <div className="mt-4">
        <ActionButton
          label={submitLabel}
          pendingLabel={pendingLabel}
          pending={pending}
          ready={ready}
          blocked={blocked}
          variant={variant}
        />
      </div>
      <ActionAnswer id={answerId} state={state} />
    </form>
  );
}
