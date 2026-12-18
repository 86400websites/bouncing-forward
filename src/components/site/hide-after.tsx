"use client";

import { useEffect, useState, type ReactNode } from "react";

/** setTimeout's longest delay (about 24.8 days); longer waits fire at once. */
const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * Renders its children until the given instant, then nothing. The server
 * decides first; this only covers a page that was opened (or cached)
 * before the instant and is still on screen after it.
 */
export function HideAfter({
  until,
  children,
}: {
  until: string;
  children: ReactNode;
}) {
  const [shown, setShown] = useState(true);

  useEffect(() => {
    const end = Date.parse(until);
    if (!(end - Date.now() > 0)) {
      setShown(false);
      return;
    }
    // Timers can stall while a device sleeps or a tab is frozen, so check
    // again whenever the page comes back into view.
    const check = () => {
      if (!(end - Date.now() > 0)) setShown(false);
    };
    const left = end - Date.now();
    const timer = left <= MAX_TIMEOUT_MS ? setTimeout(check, left) : undefined;
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      if (timer !== undefined) clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, [until]);

  return shown ? children : null;
}
