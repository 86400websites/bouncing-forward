"use client";

import { ChevronDownIcon } from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from "react";
import {
  inputClass,
  labelClass,
  SECONDARY_CTA_CLASS,
} from "@/app/conversation/form-parts";
import { cn } from "@/lib/utils";
import { fill } from "@/lib/webinar-campaign/copy";
import type {
  OwnEmailModel,
  OwnEmailsModel,
  TextFieldModel,
} from "@/lib/webinar-campaign/manager";
import { MANAGER_COPY } from "@/lib/webinar-campaign/manager-copy";
import {
  ownEmailNotes,
  readChosenFile,
} from "@/lib/webinar-campaign/own-email-help";
import { utf8Bytes } from "@/lib/webinar-campaign/own-emails";
import type { ProblemsByField, Values } from "./draft-state";

/**
 * "The emails" in section 3 of the Webinar Manager (W4): one closed row per
 * email, with the one line about its links, its subject box and its HTML box.
 *
 * The HTML is pasted, or read from a file the owner chooses. The file itself
 * is never sent: its text goes into the box (so the file input has no name),
 * and the box is saved with the rest of the draft. A file can take a while to
 * open (one that is only in the cloud): until then it counts as not saved and
 * its box waits for it, read-only; only another choice, or going back to the
 * standard email, takes its place. A closed row still says what is in it,
 * whether that is saved, and whether it needs fixing
 * (editor.tsx opens the rows a refused save is about). The server decides
 * what is wrong with an email (manager.ts ownEmailFindings); here a file is
 * only checked for being a readable one that fits (own-email-help.ts).
 */

const HINT = "text-muted-foreground mt-2 text-sm leading-relaxed";
/** Long addresses and file names: they break rather than widen the page. */
const ANYWHERE = "[overflow-wrap:anywhere]";
const CHIP = "rounded-full px-3 py-1 text-xs font-semibold";
const NONE: readonly string[] = [];

/** "14.2": kilobytes of 1,000 bytes, to one decimal. */
function sizeText(bytes: number): string {
  return bytes === 0 ? "0" : Math.max(0.1, bytes / 1000).toFixed(1);
}

export function OwnEmailBoxes({
  model,
  values,
  saved,
  offerCode,
  reading,
  ready,
  onChange,
  onReading,
  problems,
  earlier,
  textBox,
}: {
  model: OwnEmailsModel;
  /** Every input's value, by input id (editor.tsx holds them). */
  values: Values;
  /** What was last saved, by input id. */
  saved: Values;
  /** The promo code as typed, "" for none. */
  offerCode: string;
  /** The name of the file now being read for a box, by the box's id. */
  reading: Values;
  /** Whether the page's script has loaded. */
  ready: boolean;
  onChange: (id: string, value: string) => void;
  /** A file is being read for a box; "" once it no longer is. */
  onReading: (id: string, fileName: string) => void;
  /** The last answer's problems, by field name. */
  problems: ProblemsByField;
  /** Those of boxes changed since that answer. */
  earlier: ProblemsByField;
  /** The editor's own box for a one-line field (the subject). */
  textBox: (field: TextFieldModel) => ReactNode;
}) {
  return (
    // min-w-0: a fieldset is otherwise never narrower than its longest word.
    <fieldset
      id={model.id}
      className="border-border mt-8 min-w-0 border-t pt-6"
    >
      <legend className="float-left w-full font-[family-name:var(--font-display)] text-lg font-extrabold">
        {model.heading}
      </legend>
      <p className={cn(HINT, "clear-left pt-1")}>{model.intro}</p>
      <div className="clear-left grid gap-3 pt-4">
        {model.emails.map((email) => (
          <OwnEmailBox
            key={email.id}
            email={email}
            maxKb={model.maxKb}
            values={values}
            saved={saved}
            offerCode={offerCode}
            reading={reading[email.html.id] ?? ""}
            ready={ready}
            onChange={onChange}
            onReading={onReading}
            problems={problems.get(email.html.name) ?? NONE}
            earlier={earlier.get(email.html.name) ?? NONE}
            subjectHasProblem={problems.has(email.subject.name)}
            textBox={textBox}
          />
        ))}
      </div>
    </fieldset>
  );
}

/** The line under the file chooser: what came of the last choice there. */
type Note = {
  readonly text: string;
  readonly error: boolean;
  /** It asks to save the draft, so it goes once that is done. */
  readonly asksToSave: boolean;
  /** The boxes it speaks about: it goes when one of them changes. */
  readonly html: string;
  readonly subject: string;
  /** The last save it knew of. */
  readonly saved: Values;
};

function OwnEmailBox({
  email,
  maxKb,
  values,
  saved,
  offerCode,
  reading,
  ready,
  onChange,
  onReading,
  problems,
  earlier,
  subjectHasProblem,
  textBox,
}: {
  email: OwnEmailModel;
  maxKb: number;
  values: Values;
  saved: Values;
  offerCode: string;
  reading: string;
  ready: boolean;
  onChange: (id: string, value: string) => void;
  onReading: (id: string, fileName: string) => void;
  problems: readonly string[];
  earlier: readonly string[];
  subjectHasProblem: boolean;
  textBox: (field: TextFieldModel) => ReactNode;
}) {
  const e = MANAGER_COPY.emails;
  const [opened, setOpened] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const html = values[email.html.id] ?? "";
  const subject = values[email.subject.id] ?? "";
  const savedHtml = saved[email.html.id] ?? "";
  const unsaved =
    reading !== "" ||
    html !== savedHtml ||
    subject !== (saved[email.subject.id] ?? "");
  const invalid = problems.length > 0;
  const hasOwn = html.trim() !== "" || subject.trim() !== "";
  const state =
    html.trim() !== ""
      ? e.stateOwn
      : subject.trim() !== ""
        ? e.stateSubject
        : e.stateStandard;
  const shownNote =
    note !== null &&
    note.html === html &&
    note.subject === subject &&
    (note.asksToSave ? unsaved : note.saved === saved)
      ? note
      : null;
  const status =
    reading !== ""
      ? { text: fill(e.fileReading, { name: reading }), error: false }
      : shownNote;
  // A newly chosen file, or an emptied box: what was wrong with the old
  // email says nothing about this one. An edited one keeps it as a list.
  const found = invalid ? problems : shownNote?.asksToSave ? NONE : earlier;
  const advice = useMemo(
    () => ownEmailNotes(email.id, html, offerCode),
    [email.id, html, offerCode],
  );

  // What the boxes hold once a file has been read, not when it was chosen.
  const held = useRef({ html, subject, saved });
  useEffect(() => {
    held.current = { html, subject, saved };
  }, [html, subject, saved]);
  // The last choice wins: a file that was still being read then is dropped.
  const turn = useRef(0);
  function takeTurn(fileName = ""): number {
    onReading(email.html.id, fileName);
    return ++turn.current;
  }

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    const mine = takeTurn(file.name);
    const chosen = await readChosenFile(file);
    if (mine !== turn.current) return;
    takeTurn();
    const now = held.current;
    if (chosen.kind === "refused") {
      const text = chosen.message;
      setNote({ text, error: true, asksToSave: false, ...now });
      return;
    }
    const same = chosen.html === (now.saved[email.html.id] ?? "");
    onChange(email.html.id, chosen.html);
    setNote({
      text: fill(same ? e.fileSame : e.fileAdded, { name: file.name }),
      error: false,
      asksToSave: !same,
      ...now,
      html: chosen.html,
    });
  }

  function clearBoxes() {
    takeTurn();
    onChange(email.html.id, "");
    onChange(email.subject.id, "");
    if (fileInput.current) {
      fileInput.current.value = "";
      // The button goes away with the boxes' contents: the focus moves to
      // the file chooser, beside the note, instead of being lost.
      fileInput.current.focus();
    }
    setNote({
      text: e.resetDone,
      error: false,
      asksToSave: true,
      html: "",
      subject: "",
      saved,
    });
  }

  const ids = {
    title: `${email.html.id}-title`,
    file: `${email.html.id}-file`,
    hint: `${email.html.id}-hint`,
    links: `${email.html.id}-links`,
    error: `${email.html.id}-error`,
  };
  const bytes = utf8Bytes(html);
  return (
    <details
      open={opened}
      onToggle={(event) => setOpened(event.currentTarget.open)}
      className="group border-border rounded-lg border"
    >
      <summary className="focus-visible:outline-ring flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-4 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden">
        <ChevronDownIcon
          aria-hidden="true"
          className="text-brand-accent-text size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
        />
        <span
          id={ids.title}
          className="font-[family-name:var(--font-display)] text-sm font-bold"
        >
          {email.title}
        </span>
        <span className="ml-auto flex flex-wrap justify-end gap-2">
          {invalid || subjectHasProblem ? (
            <span
              className={cn(CHIP, "bg-destructive text-destructive-foreground")}
            >
              {e.needsFixing}
            </span>
          ) : null}
          <span
            className={cn(
              CHIP,
              hasOwn
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground",
            )}
          >
            {unsaved ? fill(e.stateUnsaved, { state }) : state}
          </span>
        </span>
      </summary>

      <div
        role="group"
        aria-labelledby={ids.title}
        className="border-border grid gap-6 border-t p-4 sm:p-5"
      >
        <div>
          <p
            id={ids.links}
            className={cn(
              "bg-muted rounded-lg p-4 text-sm leading-relaxed font-semibold",
              ANYWHERE,
            )}
          >
            {email.links}
          </p>
          {email.note ? <p className={HINT}>{email.note}</p> : null}
        </div>

        {textBox(email.subject)}

        <div>
          <label htmlFor={ids.file} className={labelClass}>
            {e.file}
          </label>
          {/* Emptied on the way in, not after reading: the browser keeps
              showing the chosen file's name, and the same file, corrected,
              can be chosen again. autoComplete off: after "Back" the browser
              would show a file that is no longer in the box. */}
          <input
            ref={fileInput}
            id={ids.file}
            type="file"
            accept=".html,.htm,text/html"
            autoComplete="off"
            disabled={!ready}
            onClick={(event) => {
              event.currentTarget.value = "";
            }}
            onChange={readFile}
            className="file:border-border file:bg-card focus-visible:outline-ring mt-2 block w-full cursor-pointer rounded-md text-sm file:mr-4 file:min-h-11 file:cursor-pointer file:rounded-full file:border file:px-5 file:text-sm file:font-semibold focus-visible:outline-2 focus-visible:outline-offset-2"
          />
          <p
            role="status"
            className={cn(
              status ? "mt-2 text-sm leading-relaxed font-semibold" : "sr-only",
              status?.error && "text-destructive",
              ANYWHERE,
            )}
          >
            {status?.text ?? ""}
          </p>
        </div>

        <div>
          <label htmlFor={email.html.id} className={labelClass}>
            {email.html.label}
          </label>
          <textarea
            id={email.html.id}
            name={email.html.name}
            value={html}
            readOnly={!ready || reading !== ""}
            onChange={(event) => onChange(email.html.id, event.target.value)}
            rows={8}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-invalid={invalid || undefined}
            aria-describedby={[
              ids.links,
              ids.hint,
              found.length > 0 ? ids.error : "",
            ]
              .filter(Boolean)
              .join(" ")}
            className={cn(inputClass(invalid), "font-mono text-xs")}
          />
          <p
            aria-hidden="true"
            className={cn(
              "mt-1 text-right text-xs tabular-nums",
              bytes > maxKb * 1000
                ? "text-destructive font-bold"
                : "text-muted-foreground",
            )}
          >
            {fill(e.size, { count: sizeText(bytes), max: String(maxKb) })}
          </p>
          <p id={ids.hint} className={HINT}>
            {email.html.hint}
          </p>
          {found.length > 0 ? (
            <div
              id={ids.error}
              className={cn(
                "mt-2 text-sm",
                ANYWHERE,
                invalid ? "text-destructive" : "text-muted-foreground",
              )}
            >
              {invalid ? null : <p>{e.foundBefore}</p>}
              <ul className="space-y-1">
                {found.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {advice.map((text) => (
            <p
              key={text}
              className={cn(
                "bg-muted mt-3 rounded-lg p-4 text-sm leading-relaxed",
                ANYWHERE,
              )}
            >
              {text}
            </p>
          ))}
        </div>

        {hasOwn ? (
          <div>
            <button
              type="button"
              onClick={clearBoxes}
              className={SECONDARY_CTA_CLASS}
            >
              {e.reset}
            </button>
          </div>
        ) : null}
      </div>
    </details>
  );
}
