"use client";

import {
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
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
  PublishModel,
} from "@/lib/webinar-campaign/manager";
import { MANAGER_COPY } from "@/lib/webinar-campaign/manager-copy";
import { tooBigEmails } from "@/lib/webinar-campaign/own-emails";
import {
  ActionAnswer,
  ActionButton,
  ConfirmForm,
  gmtText,
  IDLE,
  istText,
  useManagerForm,
  type ManagerAction,
} from "./action-form";
import {
  allFields,
  answerStands,
  firstBox,
  hasUnsaved,
  initialValues,
  isHalfTyped,
  placeProblems,
  type Kept,
  type Values,
} from "./draft-state";
import { OwnEmailBoxes } from "./own-email-boxes";
import { useReportUnsaved } from "./unsaved";

/**
 * Sections 2–4 of the Webinar Manager (W3): the webinar's details, words and
 * own emails (W4: own-email-boxes.tsx), one form saved as a draft, then
 * "save, preview and publish".
 *
 * Every field shows its own problem under it (and the first one takes
 * focus); a problem that belongs to no field on the form is listed with the
 * answer. Words with a limit show a counter. The start time shows its IST
 * equivalent and the offer's end its GMT one as they are typed. The date is
 * shown, never edited: it names the webinar.
 *
 * Values are kept as typed after a refusal. The page always knows whether
 * they are saved (draft-state.ts): while they aren't, it says so, nothing
 * can be published, and the rest of the page is told (unsaved.tsx). A file
 * still being read counts as not saved, and so does a date or time with a
 * part missing, which isn't sent either: the browser says what is missing.
 * The revision the boxes' values came from travels with every save and
 * publish, so a newer save elsewhere is never overwritten.
 */

const FORM_ID = "manager-draft-form";
const CARD = "border-border bg-card mt-8 rounded-xl border p-5 sm:p-8";
const HINT = "text-muted-foreground mt-2 text-sm leading-relaxed";

const UNSAVED_ID = "manager-unsaved";

/** Element ids for aria-describedby; undefined when there are none. */
function ids(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ") || undefined;
}

/** What is typed in a detail's box, by the field's name ("" for none). */
function typedIn(form: DraftFormModel, values: Values, name: string): string {
  const field = form.details.find((detail) => detail.name === name);
  return field ? (values[field.id] ?? "") : "";
}

/** The typed moment in the other zone people read it in, or null. */
function elsewhereText(
  field: FieldModel,
  form: DraftFormModel,
  values: Values,
): string | null {
  if (field.kind === "list") return null;
  const time = values[field.id] ?? "";
  if (field.ist) return istText(form.date, time);
  return field.gmt
    ? gmtText(typedIn(form, values, "offerEndsDate"), time)
    : null;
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
  const [values, setValues] = useState(() => initialValues(form));
  const [kept, setKept] = useState<Kept>(() => ({
    revision: form.revision,
    values: initialValues(form),
  }));
  // What the last answer was about.
  const [answered, setAnswered] = useState<Values>(kept.values);
  const submitted = useRef<Values>(kept.values);
  const checkedSave = useCallback<ManagerAction>(
    async (previous, formData) => {
      const sent = submitted.current;
      const problems = tooBigEmails(formData);
      const answer: ActionResult =
        problems.length > 0
          ? {
              ok: false,
              tone: "error",
              message: MANAGER_COPY.save.invalid,
              problems,
            }
          : await saveAction(previous, formData);
      // React shows these together with the answer itself.
      startTransition(() => {
        setAnswered(sent);
        if (answer.ok && typeof answer.revision === "number") {
          setKept({ revision: answer.revision, values: sent });
        }
      });
      return answer;
    },
    [saveAction],
  );
  const save = useManagerForm(checkedSave);
  // Two things the boxes' values can't tell: a file still being read (its
  // name, by the box's id), and the boxes that are only partly typed.
  const [reading, setReading] = useState<Values>({});
  const [halfTyped, setHalfTyped] = useState<readonly string[]>([]);
  const unsaved = useMemo(
    () =>
      Object.values(reading).some((name) => name !== "") ||
      hasUnsaved(form, kept.values, values, halfTyped),
    [form, kept.values, values, reading, halfTyped],
  );
  useReportUnsaved(unsaved);
  const refusal = useMemo(
    () => placeProblems(form, save.state, answered, values),
    [form, save.state, answered, values],
  );
  const { marked } = refusal;

  // After a refusal every closed email row with a wrong box opens, and the
  // first wrong box on the page takes the focus (once for each answer).
  const focused = useRef<ActionResult | null>(null);
  useEffect(() => {
    if (focused.current === save.state) return;
    focused.current = save.state;
    const wrong = allFields(form)
      .filter((field) => marked.has(field.name))
      .map((field) => document.getElementById(firstBox(field)));
    for (const box of wrong) {
      const row = box?.closest("details");
      if (row) row.open = true;
    }
    wrong[0]?.focus();
  }, [save.state, form, marked]);

  const change = (id: string, value: string) =>
    setValues((current) => ({ ...current, [id]: value }));
  const readingFile = (id: string, fileName: string) =>
    setReading((current) =>
      (current[id] ?? "") === fileName
        ? current
        : { ...current, [id]: fileName },
    );
  // The browser reports no change while a box stays half typed, so each box is
  // looked at when it is left.
  function checkBox(box: Element) {
    const { id } = box;
    const half = isHalfTyped(box);
    setHalfTyped((current) => {
      if (half === current.includes(id)) return current;
      return half ? [...current, id] : current.filter((item) => item !== id);
    });
  }

  const d = MANAGER_COPY.details;
  const w = MANAGER_COPY.words;
  return (
    <>
      <form
        id={FORM_ID}
        method="post"
        noValidate
        onBlur={(event) => checkBox(event.target)}
        onSubmit={(event) => {
          const half = [...event.currentTarget.elements].find(isHalfTyped);
          if (half) {
            event.preventDefault();
            checkBox(half);
            // The browser says at the box what is missing.
            half.reportValidity();
            return;
          }
          // None is now: Enter sends the form from inside the box just
          // completed, which was never left.
          setHalfTyped([]);
          // The same values the browser is about to read from the boxes.
          if (!save.pending) submitted.current = values;
          save.onSubmit(event);
        }}
        aria-describedby="manager-save-answer"
      >
        <input type="hidden" name="event" value={form.eventId} />
        <input type="hidden" name="revision" value={String(kept.revision)} />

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
                ready={save.ready}
                onChange={change}
                problems={marked.get(field.name) ?? []}
                elsewhere={elsewhereText(field, form, values)}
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
                    ready={save.ready}
                    onChange={change}
                    problems={marked.get(field.name) ?? []}
                  />
                ))}
              </div>
            </fieldset>
          ))}
          <OwnEmailBoxes
            model={form.emails}
            values={values}
            saved={kept.values}
            offerCode={typedIn(form, values, "offerCode")}
            reading={reading}
            ready={save.ready}
            onChange={change}
            onReading={readingFile}
            problems={marked}
            earlier={refusal.earlier}
            textBox={(field) => (
              <Field
                field={field}
                values={values}
                ready={save.ready}
                onChange={change}
                problems={marked.get(field.name) ?? []}
              />
            )}
          />
        </section>
      </form>

      <section aria-labelledby="manager-save-heading" className={CARD}>
        <h2
          id="manager-save-heading"
          className="text-2xl leading-tight font-extrabold"
        >
          {MANAGER_COPY.save.heading}
        </h2>
        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3">
          <ActionButton
            form={FORM_ID}
            label={MANAGER_COPY.save.submit}
            pendingLabel={MANAGER_COPY.save.pending}
            pending={save.pending}
            ready={save.ready}
            describedBy={unsaved ? UNSAVED_ID : undefined}
          />
          {unsaved ? (
            <p
              id={UNSAVED_ID}
              className="text-sm leading-relaxed font-semibold"
            >
              {MANAGER_COPY.save.unsaved}
            </p>
          ) : null}
        </div>
        <ActionAnswer
          id="manager-save-answer"
          state={answerStands(save.state, unsaved, refusal) ? save.state : IDLE}
          extraProblems={refusal.unplaced}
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
          {publish.reminder ? <p className={HINT}>{publish.reminder}</p> : null}
          {/* About this very draft: its tick says that the preview of it was
              checked, and an answer from before a save speaks of another. */}
          <ConfirmForm
            id="manager-publish"
            about={String(kept.revision)}
            action={publishAction}
            hidden={{
              event: publish.eventId,
              revision: String(kept.revision),
            }}
            confirmLabel={MANAGER_COPY.publish.confirm}
            submitLabel={MANAGER_COPY.publish.submit}
            pendingLabel={MANAGER_COPY.publish.pending}
            blocked={unsaved || save.pending}
            reason={unsaved ? MANAGER_COPY.publish.unsaved : null}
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
  ready,
  onChange,
  problems,
  elsewhere = null,
}: {
  field: FieldModel;
  values: Values;
  /** Whether the page's script has loaded (action-form.tsx). */
  ready: boolean;
  onChange: (id: string, value: string) => void;
  problems: readonly string[];
  /** The typed time in another zone, shown under the box. */
  elsewhere?: string | null;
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
                readOnly={!ready}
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
  const limit =
    field.max !== null
      ? fill(MANAGER_COPY.words.counterHint, { max: String(field.max) })
      : null;
  const hint = [field.hint, limit].filter(Boolean).join(" ");
  const describedBy = ids(
    hint && hintId,
    elsewhere && `${field.id}-elsewhere`,
    invalid && errorId,
  );
  const wide = field.kind === "textarea" || field.kind === "url";
  const common = {
    id: field.id,
    name: field.name,
    value,
    readOnly: !ready,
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
      {elsewhere ? (
        <p
          id={`${field.id}-elsewhere`}
          className="mt-2 text-sm leading-relaxed font-semibold"
        >
          {elsewhere}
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
