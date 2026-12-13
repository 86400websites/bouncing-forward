import type {
  ActionResult,
  DraftFormModel,
  FieldModel,
  FieldProblem,
} from "@/lib/webinar-campaign/manager";

/**
 * What the Webinar Manager's form knows about its boxes (W4), as plain
 * functions: what is typed, what was last saved, and what the last refused
 * save said. editor.tsx keeps the values; everything it shows about them
 * follows from here.
 *
 * Pure and browser-safe (the manager module's types only).
 */

/** What is typed in each box, by the box's id. */
export type Values = Readonly<Record<string, string>>;

/**
 * The saved draft as this page knows it: what its boxes held when the page
 * opened, then whatever this page last saved, with that save's revision.
 *
 * A save or publish always names this revision, never a newer one the page
 * learned of on the way: the boxes hold the values of this one, so a save
 * under a newer revision would silently undo what another tab saved.
 */
export type Kept = { readonly revision: number; readonly values: Values };

/** Every field, in the page's order. */
export function allFields(form: DraftFormModel): readonly FieldModel[] {
  return [
    ...form.details,
    ...form.words.flatMap((group) => group.fields),
    ...form.emails.emails.flatMap((email) => [email.subject, email.html]),
  ];
}

/** A field's boxes: one, or one for each point of a list. */
function boxes(
  field: FieldModel,
): readonly { readonly id: string; readonly value: string }[] {
  return field.kind === "list" ? field.items : [field];
}

/** The box that takes the focus for a field. */
export function firstBox(field: FieldModel): string {
  return boxes(field)[0]?.id ?? field.id;
}

export function initialValues(form: DraftFormModel): Values {
  return Object.fromEntries(
    allFields(form)
      .flatMap(boxes)
      .map((box) => [box.id, box.value]),
  );
}

function differs(field: FieldModel, a: Values, b: Values): boolean {
  return boxes(field).some(({ id }) => (a[id] ?? "") !== (b[id] ?? ""));
}

/**
 * Whether something typed isn't saved, or is only half typed (the ids of such
 * boxes). Only boxes now on the form count: the start time's goes away once
 * Mailchimp is prepared.
 */
export function hasUnsaved(
  form: DraftFormModel,
  saved: Values,
  typed: Values,
  halfTyped: readonly string[] = [],
): boolean {
  return allFields(form).some(
    (field) => halfTyped.includes(field.id) || differs(field, saved, typed),
  );
}

/**
 * A date, time or number only partly typed. The browser shows it, but hands
 * over an empty value, as if the box were empty: such a box must never count
 * as saved, or be sent.
 */
export function isHalfTyped(box: Element): box is HTMLInputElement {
  return "validity" in box && (box as HTMLInputElement).validity.badInput;
}

/** A problem's field matches a form field: exactly, or an item of a list. */
function matches(problemField: string, name: string): boolean {
  return (
    problemField === name ||
    problemField.startsWith(`${name}.`) ||
    problemField.startsWith(`${name}[`)
  );
}

export type ProblemsByField = ReadonlyMap<string, readonly string[]>;

export type Refusal = {
  /** Problems of the boxes that still hold what was refused, by field name. */
  readonly marked: ProblemsByField;
  /** Problems of the boxes changed since then, by field name. */
  readonly earlier: ProblemsByField;
  /** Problems that belong to no box on the form. */
  readonly unplaced: readonly string[];
};

/**
 * The last answer's problems at their fields. A box changed since then (a
 * corrected file chosen, say) no longer counts as wrong: only the next save
 * can tell.
 */
export function placeProblems(
  form: DraftFormModel,
  answer: ActionResult,
  refused: Values,
  typed: Values,
): Refusal {
  const problems: readonly FieldProblem[] = answer.ok
    ? []
    : (answer.problems ?? []);
  const fields = allFields(form);
  const marked = new Map<string, string[]>();
  const earlier = new Map<string, string[]>();
  const unplaced: string[] = [];
  for (const problem of problems) {
    const field = fields.find(({ name }) => matches(problem.field, name));
    if (!field) {
      unplaced.push(problem.message);
      continue;
    }
    const group = differs(field, refused, typed) ? earlier : marked;
    const list = group.get(field.name) ?? [];
    if (!list.includes(problem.message)) list.push(problem.message);
    group.set(field.name, list);
  }
  return { marked, earlier, unplaced };
}

/**
 * Whether the last answer still says something about the form as it is now:
 * "Saved" until something changes; "some details need fixing" while a marked
 * box, or a problem without a box, is left; any other refusal until the next
 * answer.
 */
export function answerStands(
  answer: ActionResult,
  unsaved: boolean,
  { marked, earlier, unplaced }: Refusal,
): boolean {
  if (answer.ok) return !unsaved;
  return marked.size > 0 || unplaced.length > 0 || earlier.size === 0;
}
