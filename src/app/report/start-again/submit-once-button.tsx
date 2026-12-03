"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The start-again form's submit button, which sends the form once. As soon
 * as the form really submits (the browser's own checks have passed), the
 * button is disabled, so a double click sends one reset, not two: a second
 * request would carry the same period marker, find the numbers already
 * cleared and land on "the numbers changed" after a reset that worked. A
 * repeat submit by any other route (the Enter key, a script) is cancelled
 * too.
 *
 * Without JavaScript, or before it loads, it is a plain submit button and
 * the form works as it always did. A page restored from the back/forward
 * cache gets a working button back. The label and the look come from the
 * server page as props, so no copy module is bundled for the browser.
 */

export function SubmitOnceButton({
  label,
  className,
}: {
  label: string;
  className: string;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    const form = button.current?.form;
    if (!form) return;
    let submitted = false;
    const onSubmit = (event: SubmitEvent) => {
      if (submitted) {
        event.preventDefault();
        return;
      }
      // Disabled only after this event, so this submission goes ahead.
      submitted = true;
      setSent(true);
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      submitted = false;
      setSent(false);
    };
    form.addEventListener("submit", onSubmit);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      form.removeEventListener("submit", onSubmit);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  return (
    <button ref={button} type="submit" disabled={sent} className={className}>
      {label}
    </button>
  );
}
