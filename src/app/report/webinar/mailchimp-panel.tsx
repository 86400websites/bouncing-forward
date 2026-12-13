"use client";

import { useEffect, useState } from "react";
import type {
  ActionResult,
  MailchimpModel,
} from "@/lib/webinar-campaign/manager";
import { MANAGER_COPY } from "@/lib/webinar-campaign/manager-copy";
import {
  ActionAnswer,
  ActionButton,
  IDLE,
  Notice,
  useManagerForm,
  type ManagerAction,
} from "./action-form";
import { useUnsaved } from "./unsaved";

/**
 * Section 5 of the Webinar Manager (W3): Mailchimp. Prepare, schedule and
 * check are one button each; unschedule takes the emails to stop. Only one
 * Mailchimp request runs at a time, and the latest answer — what happened,
 * step by step — shows under the buttons. The table lists each planned
 * email (subject, audience, planned time in SAST and IST); its last column
 * fills in from "Check Mailchimp", and empties again when another button or a
 * publish may have changed what it says.
 *
 * Why a button can't be used here (not the live site, not published, …)
 * is said in words above the buttons, which are then disabled. The server
 * checks every one of these rules again, except one it can't know: prepare
 * and schedule also wait while something typed on the page isn't saved (W4).
 */

const MAILCHIMP_ANSWER_ID = "manager-mailchimp-answer";
const TABLE_CAPTION_ID = "manager-mailchimp-caption";

/** Each email's state in Mailchimp, by its number. */
type Statuses = Readonly<Record<string, string>>;
const NOT_CHECKED: Statuses = {};

/**
 * Shows the newest answer, with the states it read. Only "Check Mailchimp"
 * reads them: after any other answer the states from before may no longer be
 * true (an email that was just unscheduled, or a request that got lost).
 */
function useLatest(
  state: ActionResult,
  setLatest: (state: ActionResult) => void,
  setStatuses: (statuses: Statuses) => void,
) {
  useEffect(() => {
    if (state === IDLE) return;
    setLatest(state);
    setStatuses(state.statuses ?? NOT_CHECKED);
  }, [state, setLatest, setStatuses]);
}

export function MailchimpPanel({
  model,
  prepareAction,
  scheduleAction,
  unscheduleAction,
  checkAction,
}: {
  model: MailchimpModel;
  prepareAction: ManagerAction;
  scheduleAction: ManagerAction;
  unscheduleAction: ManagerAction;
  checkAction: ManagerAction;
}) {
  const m = MANAGER_COPY.mailchimp;
  const prepare = useManagerForm(prepareAction);
  const schedule = useManagerForm(scheduleAction);
  const unschedule = useManagerForm(unscheduleAction);
  const check = useManagerForm(checkAction);
  const [latest, setLatest] = useState<ActionResult>(IDLE);
  const [statuses, setStatuses] = useState<Statuses>(NOT_CHECKED);
  const [chosen, setChosen] = useState<readonly string[]>([]);
  // After a publish, what Mailchimp said before it was about the words
  // published then. The answer goes before the new ones are looked at, so one
  // that arrives together with the publish is still shown. The column goes
  // after them: a check already running at that moment compared Mailchimp with
  // the older words.
  useEffect(() => setLatest(IDLE), [model.publishedAt]);
  useLatest(prepare.state, setLatest, setStatuses);
  useLatest(schedule.state, setLatest, setStatuses);
  useLatest(unschedule.state, setLatest, setStatuses);
  useLatest(check.state, setLatest, setStatuses);
  useEffect(() => setStatuses(NOT_CHECKED), [model.publishedAt]);
  // Emails that were just taken back are no longer chosen: a tick left on
  // would take them back again together with the next one.
  useEffect(() => {
    if (unschedule.state.ok) setChosen([]);
  }, [unschedule.state]);

  const running =
    prepare.pending || schedule.pending || unschedule.pending || check.pending;
  const unsaved = useUnsaved();
  const notice =
    model.unavailable ?? model.blocked ?? (unsaved ? m.unsaved : null);
  const planBlocked = notice !== null;
  const readBlocked = model.unavailable !== null || model.readBlocked !== null;
  const hidden = <input type="hidden" name="event" value={model.eventId} />;

  return (
    <section
      aria-labelledby="manager-mailchimp-heading"
      className="border-border bg-card mt-8 rounded-xl border p-5 sm:p-8"
    >
      <h2
        id="manager-mailchimp-heading"
        className="text-2xl leading-tight font-extrabold"
      >
        {m.heading}
      </h2>
      <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
        {m.intro}
      </p>
      {notice ? <Notice text={notice} /> : null}
      {model.problems.length > 0 ? (
        <div className="border-destructive mt-4 rounded-lg border-2 p-4">
          <p className="text-destructive text-sm font-semibold">
            {m.emailsUnavailable}
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed break-words">
            {model.problems.map((problem, index) => (
              <li key={`${index}-${problem}`}>{problem}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-6 grid gap-6 md:grid-cols-3">
        <form method="post" noValidate onSubmit={prepare.onSubmit}>
          {hidden}
          <ActionButton
            label={m.prepare}
            pendingLabel={m.pending}
            pending={prepare.pending}
            ready={prepare.ready}
            blocked={planBlocked || (running && !prepare.pending)}
            describedBy="manager-prepare-hint"
          />
          <p
            id="manager-prepare-hint"
            className="text-muted-foreground mt-2 text-sm leading-relaxed"
          >
            {m.prepareHint}
          </p>
        </form>
        <form method="post" noValidate onSubmit={schedule.onSubmit}>
          {hidden}
          <ActionButton
            label={m.schedule}
            pendingLabel={m.pending}
            pending={schedule.pending}
            ready={schedule.ready}
            blocked={planBlocked || (running && !schedule.pending)}
            describedBy="manager-schedule-hint"
          />
          <p
            id="manager-schedule-hint"
            className="text-muted-foreground mt-2 text-sm leading-relaxed"
          >
            {m.scheduleHint}
          </p>
        </form>
        <form method="post" noValidate onSubmit={check.onSubmit}>
          {hidden}
          <ActionButton
            label={m.check}
            pendingLabel={m.pending}
            pending={check.pending}
            ready={check.ready}
            variant="secondary"
            blocked={readBlocked || (running && !check.pending)}
            describedBy="manager-check-hint"
          />
          <p
            id="manager-check-hint"
            className="text-muted-foreground mt-2 text-sm leading-relaxed"
          >
            {m.checkHint}
          </p>
        </form>
      </div>

      <ActionAnswer id={MAILCHIMP_ANSWER_ID} state={latest} />

      {model.rows.length > 0 ? (
        <div className="border-border mt-8 overflow-hidden rounded-xl border">
          {/* Six columns do not fit a phone: the table scrolls inside its
              card, and the region is named and focusable for the keyboard. */}
          <div
            role="region"
            aria-labelledby={TABLE_CAPTION_ID}
            tabIndex={0}
            className="focus-visible:outline-ring overflow-x-auto rounded-xl focus-visible:outline-2 focus-visible:-outline-offset-2"
          >
            <table className="w-full min-w-[46rem] border-collapse text-sm">
              <caption
                id={TABLE_CAPTION_ID}
                className="px-4 pt-5 pb-2 text-left font-[family-name:var(--font-display)] text-lg font-extrabold sm:px-6"
              >
                {model.caption}
              </caption>
              <thead>
                <tr className="border-border text-muted-foreground border-b text-left font-[family-name:var(--font-display)] text-xs">
                  {[
                    m.colEmail,
                    m.colSubject,
                    m.colAudience,
                    m.colSast,
                    m.colIst,
                    m.colStatus,
                  ].map((label) => (
                    <th key={label} scope="col" className="px-4 py-3 font-bold">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {model.rows.map((row) => (
                  <tr
                    key={row.id}
                    className="border-border border-b align-top last:border-b-0"
                  >
                    <th
                      scope="row"
                      className="px-4 py-3 text-left font-semibold"
                    >
                      {row.label}
                    </th>
                    <td className="px-4 py-3">{row.subject}</td>
                    <td className="px-4 py-3">{row.audience}</td>
                    <td className="px-4 py-3">
                      {row.sast}
                      {row.note ? (
                        <span className="text-muted-foreground block text-xs">
                          {row.note}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">{row.ist}</td>
                    <td className="px-4 py-3 font-semibold">
                      {row.journey
                        ? m.byHand
                        : (statuses[row.id] ?? m.notChecked)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {model.unschedule.length > 0 ? (
        <form
          method="post"
          noValidate
          onSubmit={unschedule.onSubmit}
          className="border-border mt-8 border-t pt-6"
        >
          {hidden}
          <fieldset aria-describedby="manager-unschedule-hint">
            <legend className="font-[family-name:var(--font-display)] text-lg font-extrabold">
              {m.unscheduleHeading}
            </legend>
            <p
              id="manager-unschedule-hint"
              className="text-muted-foreground mt-2 text-sm leading-relaxed"
            >
              {m.unscheduleHint}
            </p>
            <div className="mt-3 grid gap-1 sm:grid-cols-2">
              {model.unschedule.map(({ id, label }) => {
                const inputId = `manager-unschedule-${id}`;
                return (
                  <label
                    key={id}
                    htmlFor={inputId}
                    className="flex min-h-11 cursor-pointer items-center gap-3"
                  >
                    <input
                      id={inputId}
                      type="checkbox"
                      name="emails"
                      value={id}
                      checked={chosen.includes(id)}
                      onChange={(event) =>
                        setChosen((current) =>
                          event.target.checked
                            ? [...current, id]
                            : current.filter((item) => item !== id),
                        )
                      }
                      className="accent-brand-accent focus-visible:outline-ring size-5 shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2"
                    />
                    <span>{label}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          <div className="mt-4">
            <ActionButton
              label={m.unschedule}
              pendingLabel={m.pending}
              pending={unschedule.pending}
              ready={unschedule.ready}
              variant="secondary"
              blocked={readBlocked || (running && !unschedule.pending)}
              describedBy={MAILCHIMP_ANSWER_ID}
            />
          </div>
        </form>
      ) : null}
    </section>
  );
}
