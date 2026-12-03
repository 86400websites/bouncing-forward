"use client";

import { CheckIcon, CopyIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/**
 * One tracked link's copy button on /report. Copies the link with the
 * Clipboard API and says "Copied" for a moment (announced politely). When
 * the browser refuses (no permission, an insecure context, an old browser),
 * it selects the link's text instead, so a keyboard shortcut or a long press
 * copies it, and says so. The link itself is always shown as text next to
 * the button, so nothing depends on this script running.
 *
 * Its accessible name is its own label plus the platform's (labelId), so
 * seven buttons never read as seven identical "Copy link"s. Every word comes
 * from the server page as props (REPORT_COPY.links), so no copy module is
 * bundled for the browser.
 */

type Status = "idle" | "copied" | "failed";

/** How long "Copied" (or the failure line) stays before the label returns. */
const RESET_AFTER_MS = 4000;

function selectText(elementId: string): void {
  try {
    const element = document.getElementById(elementId);
    const selection = window.getSelection();
    if (!element || !selection) return;
    const range = document.createRange();
    range.selectNodeContents(element);
    selection.removeAllRanges();
    selection.addRange(range);
  } catch {
    // Selection is a convenience only: the link stays visible to copy.
  }
}

export function CopyLinkButton({
  url,
  urlId,
  labelId,
  copyLabel,
  copiedLabel,
  failedLabel,
}: {
  /** The tracked link to copy. */
  url: string;
  /** Element id of the visible link text (selected when copying fails). */
  urlId: string;
  /** Element id of the platform's label (part of the button's name). */
  labelId: string;
  copyLabel: string;
  copiedLabel: string;
  failedLabel: string;
}) {
  const [status, setStatus] = useState<Status>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const textId = `${urlId}-copy`;

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  async function copy() {
    let copied = false;
    try {
      if (window.isSecureContext && navigator.clipboard) {
        await navigator.clipboard.writeText(url);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) selectText(urlId);
    setStatus(copied ? "copied" : "failed");
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => setStatus("idle"), RESET_AFTER_MS);
  }

  const announcement =
    status === "copied" ? copiedLabel : status === "failed" ? failedLabel : "";

  return (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      <button
        type="button"
        onClick={copy}
        aria-labelledby={`${textId} ${labelId}`}
        className="border-primary text-primary hover:bg-muted focus-visible:outline-ring inline-flex min-h-11 min-w-[8.5rem] items-center justify-center gap-2 rounded-full border px-5 py-2 font-[family-name:var(--font-display)] text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        {status === "copied" ? (
          <CheckIcon aria-hidden="true" className="size-4" strokeWidth={3} />
        ) : (
          <CopyIcon aria-hidden="true" className="size-4" />
        )}
        <span id={textId}>{status === "copied" ? copiedLabel : copyLabel}</span>
      </button>
      {/* Always present, so the change is announced: "Copied" for screen
          readers only (the button says it too), the failure for everyone. */}
      <p
        aria-live="polite"
        className={
          status === "failed"
            ? "text-destructive text-sm sm:text-right"
            : "sr-only"
        }
      >
        {announcement}
      </p>
    </div>
  );
}
