"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  inputClass,
  labelClass,
  SECONDARY_CTA_CLASS,
} from "@/app/conversation/form-parts";
import { cn } from "@/lib/utils";
import { fill } from "@/lib/webinar-campaign/copy";
import type {
  ActionResult,
  DraftFormModel,
  FieldModel,
  FieldProblem,
  PublishModel,
} from "@/lib/webinar-campaign/manager";
import { MANAGER_COPY } from "@/lib/webinar-campaign/manager-copy";
import {
  ActionAnswer,
  ActionButton,
  ConfirmForm,
  istText,
  useManagerForm,
  type ManagerAction,
} from "./action-form";

/**
 * Sections 2–4 of the Webinar Manager (W3): the webinar's details and words
 * (one form, saved as a draft), then "save, preview and publish".
 *
 * Every field shows its own problem under it (and the first one takes
 * focus); a problem that belongs to no field on the form is listed with the
 * answer. Words with a limit show a counter. The start time shows its IST
 * equivalent as it is typed. The date is shown, never edited: it names the
 * webinar. Values are kept as typed after a refusal; the revision the page
 * shows travels with every save and publish, so a newer save elsewhere is
 * never overwritten.
 */

const FORM_ID = "manager-draft-form";
const CARD = "border-border bg-card mt-8 rounded-xl border p-5 sm:p-8";
const HINT = "text-muted-foreground mt-2 text-sm leading-relaxed";

/** Every input's value, by input id. */
function initialValues(form: DraftFormModel): Record<string, string> {
  const values: Record<string, string> = {};
  const add = (field: FieldModel) => {
    if (field.kind === "list") {
      for (const item of field.items) values[item.id] = item.value;
    } else {
      values[field.id] = field.value;
    }
  };
  form.details.forEach(add);
  for (const group of form.words) group.fields.forEach(add);
  return values;
}

function allFields(form: DraftFormModel): FieldModel[] {
  return [...form.details, ...form.words.flatMap((group) => group.fields)];
}

/** A problem's field matches a form field: exactly, or an item of a list. */
function matches(problemField: string, name: string): boolean {
  return (
    problemField === name ||
    problemField.startsWith(`${name}.`) ||
    problemField.startsWith(`${name}[`)
  );
}

function placeProblems(
  problems: readonly FieldProblem[],
  form: DraftFormModel,
): { byName: Map<string, string[]>; unplaced: string[] } {
  const fields = allFields(form);
  const byName = new Map<string, string[]>();
  const unplaced: string[] = [];
  for (const problem of problems) {
    const field = fields.find((candidate) =>
      matches(problem.field, candidate.name),
    );
    if (!field) {
      unplaced.push(problem.message);
      continue;
    }
    const list = byName.get(field.name) ?? [];
    if (!list.includes(problem.message)) list.push(problem.message);
    byName.set(field.name, list);
  }
  return { byName, unplaced };
}

/** Element ids for aria-describedby; undefined when there are none. */
function ids(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ") || undefined;
}

function focusTarget(field: FieldModel): string {
  return field.kind === "list" ? (field.items[0]?.id ?? field.id) : field.id;
}

export function ManagerEditor({
  form,
  publish,
  saveAction,
  publishAction,
}: {
  form: DraftFormModel;
  publish: PublishModel;
  saveAction: ManagerAction;
  publishAction: ManagerAction;
}) {
  const save = useManagerForm(saveAction);
  const [values, setValues] = useState(() => initialValues(form));
  const focused = useRef<ActionResult | null>(null);
  const savedRevision =
    save.state.ok && typeof save.state.revision === "number"
      ? save.state.revision
      : 0;
  const revision = Math.max(form.revision, savedRevision);
  const { byName, unplaced } = useMemo(
    () => placeProblems(save.state.ok ? [] : (save.state.problems ?? []), form),
    [save.state, form],
  );

  // After a refusal, the first field with a problem takes focus (once).
  useEffect(() => {
    if (focused.current === save.state) return;
    focused.current = save.state;
    const first = allFields(form).find((field) => byName.has(field.name));
    if (first) document.getElementById(focusTarget(first))?.focus();
  }, [save.state, form, byName]);

  const change = (id: string, value: string) =>
    setValues((current) => ({ ...current, [id]: value }));

  const d = MANAGER_COPY.details;
  const w = MANAGER_COPY.words;
  return (
    <>
      <form
        id={FORM_ID}
        method="post"
        noValidate
        onSubmit={save.onSubmit}
        aria-describedby="manager-save-answer"
      >
        <input type="hidden" name="event" value={form.eventId} />
        <input type="hidden" name="revision" value={String(revision)} />

        <section aria-labelledby="manager-details-heading" className={CARD}>
          <h2
            id="manager-details-heading"
            className="text-2xl leading-tight font-extrabold"
          >
            {d.heading}
          </h2>
          <p className={HINT}>{form.intro}</p>

          <dl className="mt-6">
            <dt className={labelClass}>{d.date}</dt>
            <dd className="mt-1 font-[family-name:var(--font-display)] text-lg font-bold">
              {form.dateText}
            </dd>
            <dd className={HINT}>{d.dateHint}</dd>
            {form.timeLocked ? (
              <>
                <dt className={cn(labelClass, "mt-5")}>{d.time}</dt>
                <dd className="bg-muted mt-2 rounded-lg p-4 text-sm leading-relaxed font-semibold">
                  {form.timeLocked}
                </dd>
              </>
            ) : null}
          </dl>

          <div className="mt-6 grid gap-6 sm:grid-cols-2">
            {form.details.map((field) => (
              <Field
                key={field.id}
                field={field}
                values={values}
                onChange={change}
                problems={byName.get(field.name) ?? []}
              />
            ))}
          </div>
        </section>

        <section aria-labelledby="manager-words-heading" className={CARD}>
          <h2
            id="manager-words-heading"
            className="text-2xl leading-tight font-extrabold"
          >
            {w.heading}
          </h2>
          <p className={HINT}>{w.intro}</p>
          {form.words.map((group) => (
            <fieldset
              key={group.id}
              className="border-border mt-8 border-t pt-6 first-of-type:mt-6"
            >
              <legend className="float-left w-full font-[family-name:var(--font-display)] text-lg font-extrabold">
                {group.heading}
              </legend>
              {group.intro ? (
                <p className={cn(HINT, "clear-left pt-1")}>{group.intro}</p>
              ) : null}
              <div className="clear-left grid gap-6 pt-4">
                {group.fields.map((field) => (
                  <Field
                    key={field.id}
                    field={field}
                    values={values}
                    onChange={change}
                    problems={byName.get(field.name) ?? []}
                  />
                ))}
              </div>
            </fieldset>
          ))}
        </section>
      </form>

      <section aria-labelledby="manager-save-heading" className={CARD}>
        <h2
          id="manager-save-heading"
          className="text-2xl leading-tight font-extrabold"
        >
          {MANAGER_COPY.save.heading}
        </h2>
        <div className="mt-5">
          <ActionButton
            form={FORM_ID}
            label={MANAGER_COPY.save.submit}
            pendingLabel={MANAGER_COPY.save.pending}
            pending={save.pending}
            ready={save.ready}
          />
        </div>
        <ActionAnswer
          id="manager-save-answer"
          state={save.state}
          extraProblems={unplaced}
        />

        <div className="border-border mt-6 border-t pt-6">
          <a
            href={publish.previewHref}
            target="_blank"
            rel="noopener noreferrer"
            className={SECONDARY_CTA_CLASS}
          >
            {MANAGER_COPY.preview.link}
            <span className="sr-only"> {MANAGER_COPY.page.newTab}</span>
          </a>
          <p className={HINT}>{MANAGER_COPY.preview.hint}</p>
        </div>

        <div className="border-border mt-6 border-t pt-6">
          <p className="leading-relaxed font-semibold">{publish.stateText}</p>
          {publish.replaces ? (
            <p className="bg-muted mt-3 rounded-lg p-4 text-sm leading-relaxed">
              {publish.replaces}
            </p>
          ) : null}
          <ConfirmForm
            id="manager-publish"
            action={publishAction}
            hidden={{ event: publish.eventId, revision: String(revision) }}
            confirmLabel={MANAGER_COPY.publish.confirm}
            submitLabel={MANAGER_COPY.publish.submit}
            pendingLabel={MANAGER_COPY.publish.pending}
          />
        </div>
      </section>
    </>
  );
}

const INPUT_TYPES = {
  text: "text",
  url: "url",
  time: "time",
  number: "number",
  date: "date",
  datetime: "datetime-local",
} as const;

function Field({
  field,
  values,
  onChange,
  problems,
}: {
  field: FieldModel;
  values: Readonly<Record<string, string>>;
  onChange: (id: string, value: string) => void;
  problems: readonly string[];
}) {
  const errorId = `${field.id}-error`;
  const hintId = `${field.id}-hint`;
  const invalid = problems.length > 0;
  const error = invalid ? (
    <ul id={errorId} className="text-destructive mt-2 space-y-1 text-sm">
      {problems.map((problem) => (
        <li key={problem}>{problem}</li>
      ))}
    </ul>
  ) : null;

  if (field.kind === "list") {
    const limit = fill(MANAGER_COPY.words.counterHint, {
      max: String(field.max),
    });
    return (
      <fieldset
        aria-describedby={ids(hintId, invalid && errorId)}
        className="sm:col-span-2"
      >
        <legend className={labelClass}>{field.label}</legend>
        <p id={hintId} className={HINT}>
          {field.hint} {limit}
        </p>
        <div className="mt-3 grid gap-4">
          {field.items.map((item) => (
            <div key={item.id}>
              <label htmlFor={item.id} className="text-sm">
                {item.label}
              </label>
              <input
                id={item.id}
                name={field.name}
                type="text"
                value={values[item.id] ?? ""}
                onChange={(event) => onChange(item.id, event.target.value)}
                maxLength={field.max}
                autoComplete="off"
                aria-describedby={invalid ? errorId : undefined}
                className={inputClass(invalid)}
              />
              <Counter value={values[item.id] ?? ""} max={field.max} />
            </div>
          ))}
        </div>
        {error}
      </fieldset>
    );
  }

  const value = values[field.id] ?? "";
  const ist = field.ist ? istText(value) : null;
  const limit =
    field.max !== null
      ? fill(MANAGER_COPY.words.counterHint, { max: String(field.max) })
      : null;
  const hint = [field.hint, limit].filter(Boolean).join(" ");
  const describedBy = ids(
    hint && hintId,
    ist && `${field.id}-ist`,
    invalid && errorId,
  );
  const wide = field.kind === "textarea" || field.kind === "url";
  const common = {
    id: field.id,
    name: field.name,
    value,
    autoComplete: "off",
    "aria-invalid": invalid || undefined,
    "aria-describedby": describedBy,
    className: inputClass(invalid),
  } as const;

  return (
    <div className={cn(wide && "sm:col-span-2")}>
      <label htmlFor={field.id} className={labelClass}>
        {field.label}
      </label>
      {field.kind === "textarea" ? (
        <textarea
          {...common}
          rows={3}
          maxLength={field.max ?? undefined}
          onChange={(event) => onChange(field.id, event.target.value)}
        />
      ) : (
        <input
          {...common}
          type={INPUT_TYPES[field.kind]}
          onChange={(event) => onChange(field.id, event.target.value)}
          maxLength={field.max ?? undefined}
          step={
            field.kind === "time" || field.kind === "datetime"
              ? 900
              : field.kind === "number"
                ? 5
                : undefined
          }
          min={field.kind === "number" ? 15 : undefined}
          max={field.kind === "number" ? 480 : undefined}
          inputMode={
            field.kind === "number"
              ? "numeric"
              : field.kind === "url"
                ? "url"
                : undefined
          }
          spellCheck={
            field.kind === "url" || field.name === "offerCode"
              ? false
              : undefined
          }
          autoCapitalize={field.kind === "url" ? "none" : undefined}
        />
      )}
      {field.max !== null ? <Counter value={value} max={field.max} /> : null}
      {ist ? (
        <p
          id={`${field.id}-ist`}
          className="mt-2 text-sm leading-relaxed font-semibold"
        >
          {ist}
        </p>
      ) : null}
      {hint ? (
        <p id={hintId} className={HINT}>
          {hint}
        </p>
      ) : null}
      {error}
    </div>
  );
}

/** "12/90" under a box (the limit itself is in the field's hint). */
function Counter({ value, max }: { value: string; max: number }) {
  const over = value.length > max;
  return (
    <p
      aria-hidden="true"
      className={cn(
        "mt-1 text-right text-xs tabular-nums",
        over ? "text-destructive font-bold" : "text-muted-foreground",
      )}
    >
      {fill(MANAGER_COPY.words.counter, {
        count: String(value.length),
        max: String(max),
      })}
    </p>
  );
}
