"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { Notice } from "./action-form";

/**
 * Whether the webinar's form holds something that isn't saved yet (W4).
 * The editor reports it; everything on the page that uses the saved draft
 * instead of what is typed says so or waits (the preview, publishing,
 * Mailchimp, email 01's file and the words a new webinar starts with), and
 * leaving the page asks first. Whole emails are at stake here: one chosen but
 * never saved would go out as the standard email.
 */

const UnsavedContext = createContext<{
  readonly unsaved: boolean;
  readonly report: (unsaved: boolean) => void;
}>({ unsaved: false, report: () => {} });

/**
 * A plain click on a link that would replace this page with another page of
 * the site, in the same tab.
 */
function replacesPage(event: MouseEvent): boolean {
  const modified =
    event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;
  if (event.button !== 0 || modified) return false;
  const link =
    event.target instanceof Element ? event.target.closest("a") : null;
  return (
    link !== null &&
    link.origin === window.location.origin &&
    (link.target === "" || link.target === "_self") &&
    !link.hasAttribute("download")
  );
}

/**
 * While something isn't saved, the browser asks before it leaves the page.
 * It only asks on a full page load, and the site's header and footer change
 * the page without one: their clicks are kept from Next.js, so the browser
 * follows the link itself.
 */
function useLeaveQuestion(unsaved: boolean) {
  useEffect(() => {
    if (!unsaved) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    const loadFully = (event: MouseEvent) => {
      if (replacesPage(event)) event.stopPropagation();
    };
    window.addEventListener("beforeunload", ask);
    window.addEventListener("click", loadFully, true);
    return () => {
      window.removeEventListener("beforeunload", ask);
      window.removeEventListener("click", loadFully, true);
    };
  }, [unsaved]);
}

/** Around everything that belongs to the shown webinar. */
export function UnsavedProvider({ children }: { children: ReactNode }) {
  const [unsaved, report] = useState(false);
  useLeaveQuestion(unsaved);
  const value = useMemo(() => ({ unsaved, report }), [unsaved]);
  return (
    <UnsavedContext.Provider value={value}>{children}</UnsavedContext.Provider>
  );
}

export function useUnsaved(): boolean {
  return useContext(UnsavedContext).unsaved;
}

/** The editor's side: whether its form differs from what was last saved. */
export function useReportUnsaved(unsaved: boolean) {
  const { report } = useContext(UnsavedContext);
  useEffect(() => report(unsaved), [report, unsaved]);
}

/** A line that shows only while something isn't saved. */
export function UnsavedNotice({ text }: { text: string }) {
  return useUnsaved() ? <Notice text={text} /> : null;
}
