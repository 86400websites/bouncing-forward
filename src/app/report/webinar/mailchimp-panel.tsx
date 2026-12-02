"use client";

import { InfoIcon } from "lucide-react";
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
  useManagerForm,
  type ManagerAction,
} from "./action-form";

/**
 * Section 5 of the Webinar Manager (W3): Mailchimp. Prepare, schedule and
 * check are one button each; unschedule takes the emails to stop. Only one
 * Mailchimp request runs at a time, and the latest answer — what happened,
 * step by step — shows under the buttons. The table lists each planned
 * email (subject, audience, planned time in SAST and IST); its last column
 * fills in from Mailchimp's answers.
 *
 * Why a button can't be used here (not the live site, not published, …)
 * is said in words above the buttons, which are then disabled. The server
 * checks every one of these rules again.
 */

const MAILCHIMP_ANSWER_ID = "manager-mailchimp-answer";
const TABLE_CAPTION_ID = "manager-mailchimp-caption";

function Notice({ text }: { text: string }) {
  return (
    <p className="bg-muted mt-4 flex items-start gap-3 rounded-lg p-4 text-sm leading-relaxed font-semibold">
      <InfoIcon
        aria-hidden="true"
        className="text-brand-accent-text mt-0.5 size-5 shrink-0"
      />
      <span>{text}</span>
    </p>
  );
}

/** Keeps the newest answer and every email state it carried. */
function useLatest(
  state: ActionResult,
  setLatest: (state: ActionResult) => void,
  setStatuses: (
    update: (current: Record<string, string>) => Record<string, string>,
  ) => void,
) {
  useEffect(() => {
    if (state === IDLE) return;
    setLatest(state);
    const statuses = state.statuses;
    if (statuses) setStatuses((current) => ({ ...current, ...statuses }));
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
  const [statuses, setStatuses] = useState<Record<string, string>>({});
  const [chosen, setChosen] = useState<readonly string[]>([]);
  useLatest(prepare.state, setLatest, setStatuses);
  useLatest(schedule.state, setLatest, setStatuses);
  useLatest(unschedule.state, setLatest, setStatuses);
  useLatest(check.state, setLatest, setStatuses);

  const running =
    prepare.pending || schedule.pending || unschedule.pending || check.pending;
  const planBlocked = model.unavailable !== null || model.blocked !== null;
  const readBlocked = model.unavailable !== null || model.readBlocked !== null;
  const notice = model.unavailable ?? model.blocked;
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

      {model.campaignIds.length > 0 ? (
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
              {model.campaignIds.map((id) => {
                const row = model.rows.find((item) => item.id === id);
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
                    <span>{row ? row.label : id}</span>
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
