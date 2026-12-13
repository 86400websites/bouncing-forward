"use client";

import { useEffect, useRef, useState } from "react";
import { inputClass, labelClass } from "@/app/conversation/form-parts";
import type {
  ActionResult,
  NewWebinarModel,
} from "@/lib/webinar-campaign/manager";
import { MANAGER_COPY } from "@/lib/webinar-campaign/manager-copy";
import {
  ActionAnswer,
  ActionButton,
  istText,
  useManagerForm,
  type ManagerAction,
} from "./action-form";

/**
 * Section 6 of the Webinar Manager (W3): a new webinar from a date, a start
 * time and a Zoom link (the words are copied; nothing goes live until it is
 * published), and — while the manager is still empty — "bring in the
 * current webinar" from the site as it is. A created webinar is offered as
 * a link; the page itself refreshes with it in the list.
 */

const NEW_FIELDS = ["date", "time", "zoomUrl"] as const;
type NewField = (typeof NEW_FIELDS)[number];

function problemsFor(state: ActionResult) {
  const byField: Partial<Record<NewField, string[]>> = {};
  const other: string[] = [];
  if (!state.ok) {
    for (const problem of state.problems ?? []) {
      const field = NEW_FIELDS.find((name) => name === problem.field);
      if (field) (byField[field] ??= []).push(problem.message);
      else other.push(problem.message);
    }
  }
  return { byField, other };
}

function openLink(state: ActionResult) {
  return state.ok && state.href
    ? { href: state.href, label: MANAGER_COPY.newWebinar.open }
    : null;
}

export function NewWebinarForm({
  model,
  action,
}: {
  model: NewWebinarModel;
  action: ManagerAction;
}) {
  const n = MANAGER_COPY.newWebinar;
  const form = useManagerForm(action);
  const [values, setValues] = useState<Record<NewField, string>>({
    date: "",
    time: model.time,
    // Never a saved link: an empty box keeps the shown webinar's.
    zoomUrl: "",
  });
  const { byField, other } = problemsFor(form.state);
  const focused = useRef<ActionResult | null>(null);

  useEffect(() => {
    if (focused.current === form.state) return;
    focused.current = form.state;
    const first = NEW_FIELDS.find((name) => byField[name]);
    if (first) document.getElementById(`manager-new-${first}`)?.focus();
  }, [form.state, byField]);

  const field = (
    name: NewField,
    label: string,
    type: "date" | "time" | "url",
    hint: string | null = null,
  ) => {
    const id = `manager-new-${name}`;
    const problems = byField[name] ?? [];
    const ist = name === "time" ? istText(values.date, values.time) : null;
    const describedBy =
      [
        ist ? `${id}-ist` : "",
        hint ? `${id}-hint` : "",
        problems.length > 0 ? `${id}-error` : "",
      ]
        .filter(Boolean)
        .join(" ") || undefined;
    return (
      <div className={type === "url" ? "sm:col-span-2" : undefined}>
        <label htmlFor={id} className={labelClass}>
          {label}
        </label>
        <input
          id={id}
          name={name}
          type={type}
          value={values[name]}
          readOnly={!form.ready}
          onChange={(event) =>
            setValues((current) => ({
              ...current,
              [name]: event.target.value,
            }))
          }
          step={type === "time" ? 900 : undefined}
          inputMode={type === "url" ? "url" : undefined}
          autoCapitalize={type === "url" ? "none" : undefined}
          spellCheck={type === "url" ? false : undefined}
          autoComplete="off"
          required={type !== "url"}
          aria-invalid={problems.length > 0 || undefined}
          aria-describedby={describedBy}
          className={inputClass(problems.length > 0)}
        />
        {ist ? (
          <p
            id={`${id}-ist`}
            className="mt-2 text-sm leading-relaxed font-semibold"
          >
            {ist}
          </p>
        ) : null}
        {hint ? (
          <p
            id={`${id}-hint`}
            className="text-muted-foreground mt-2 text-sm leading-relaxed"
          >
            {hint}
          </p>
        ) : null}
        {problems.length > 0 ? (
          <ul
            id={`${id}-error`}
            className="text-destructive mt-2 space-y-1 text-sm"
          >
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        ) : null}
      </div>
    );
  };

  return (
    <form method="post" noValidate onSubmit={form.onSubmit} className="mt-5">
      <input type="hidden" name="source" value={model.source} />
      <div className="grid gap-6 sm:grid-cols-2">
        {field("date", n.date, "date")}
        {field("time", n.time, "time")}
        {field("zoomUrl", n.zoom, "url", model.zoomHint)}
      </div>
      <div className="mt-5">
        <ActionButton
          label={n.submit}
          pendingLabel={n.pending}
          pending={form.pending}
          ready={form.ready}
        />
      </div>
      <ActionAnswer
        id="manager-new-answer"
        state={form.state}
        extraProblems={other}
        link={openLink(form.state)}
      />
    </form>
  );
}

/**
 * "Bring in the current webinar": only while the manager is empty. Its Zoom
 * link box is for a site without one yet (Production before its first
 * webinar): a typed link wins, an empty box keeps the site's own, and a
 * missing link is reported next to the box.
 */
export function BringInForm({
  action,
  source,
}: {
  action: ManagerAction;
  /** The "site" source value (manager.ts SITE_SOURCE). */
  source: string;
}) {
  const s = MANAGER_COPY.start;
  const form = useManagerForm(action);
  const [zoomUrl, setZoomUrl] = useState("");
  const { byField, other } = problemsFor(form.state);
  const zoomProblems = byField.zoomUrl ?? [];
  const focused = useRef<ActionResult | null>(null);

  useEffect(() => {
    if (focused.current === form.state) return;
    focused.current = form.state;
    if (zoomProblems.length > 0) {
      document.getElementById("manager-bring-in-zoomUrl")?.focus();
    }
  }, [form.state, zoomProblems.length]);

  const id = "manager-bring-in-zoomUrl";
  const describedBy =
    [`${id}-hint`, zoomProblems.length > 0 ? `${id}-error` : ""]
      .filter(Boolean)
      .join(" ") || undefined;
  return (
    <form method="post" noValidate onSubmit={form.onSubmit} className="mt-5">
      <input type="hidden" name="source" value={source} />
      <div>
        <label htmlFor={id} className={labelClass}>
          {s.zoom}
        </label>
        <input
          id={id}
          name="zoomUrl"
          type="url"
          value={zoomUrl}
          readOnly={!form.ready}
          onChange={(event) => setZoomUrl(event.target.value)}
          inputMode="url"
          autoCapitalize="none"
          spellCheck={false}
          autoComplete="off"
          aria-invalid={zoomProblems.length > 0 || undefined}
          aria-describedby={describedBy}
          className={inputClass(zoomProblems.length > 0)}
        />
        <p
          id={`${id}-hint`}
          className="text-muted-foreground mt-2 text-sm leading-relaxed"
        >
          {s.zoomHint}
        </p>
        {zoomProblems.length > 0 ? (
          <ul
            id={`${id}-error`}
            className="text-destructive mt-2 space-y-1 text-sm"
          >
            {zoomProblems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="mt-5">
        <ActionButton
          label={s.submit}
          pendingLabel={s.pending}
          pending={form.pending}
          ready={form.ready}
        />
      </div>
      <ActionAnswer
        id="manager-bring-in-answer"
        state={form.state}
        extraProblems={[
          ...other,
          ...(byField.date ?? []),
          ...(byField.time ?? []),
        ]}
        link={openLink(form.state)}
      />
    </form>
  );
}
