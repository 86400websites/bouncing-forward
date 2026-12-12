"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";

const primaryClass =
  "bg-primary text-primary-foreground hover:bg-brand-primary-hover focus-visible:outline-ring inline-flex min-h-11 items-center justify-center rounded-full px-6 py-3 font-[family-name:var(--font-display)] text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2";
const linkClass =
  "text-brand-accent-text font-semibold underline underline-offset-4";

export function WorkbookAccessForm({
  slug,
  pdfFilename,
  initiallyUnlocked,
  marketingEnabled,
  previewMode,
}: {
  slug: string;
  pdfFilename: string;
  initiallyUnlocked: boolean;
  marketingEnabled: boolean;
  previewMode: "mock" | "disabled" | null;
}) {
  const [unlocked, setUnlocked] = useState(initiallyUnlocked);
  const [pending, setPending] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const successHeading = useRef<HTMLHeadingElement>(null);
  const endpoint = `/webinar/workbooks/${slug}`;

  useEffect(() => {
    if (unlocked && !initiallyUnlocked) successHeading.current?.focus();
  }, [unlocked, initiallyUnlocked]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const fallback =
      "We couldn’t record your request right now. Please try again shortly.";
    setError("");
    setPending(true);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: form.get("email"),
          company: form.get("company"),
          marketing: form.get("marketing") === "on",
        }),
      });
      const result = await response.json();
      if (response.ok && result.ok === true) setUnlocked(true);
      else setError(result.message || fallback);
    } catch {
      setError(fallback);
    } finally {
      setPending(false);
    }
  }

  async function downloadPdf() {
    setError("");
    setDownloading(true);
    try {
      const response = await fetch(`${endpoint}/pdf?delivery=bytes`);
      if (!response.ok) {
        if (response.status === 401) {
          setUnlocked(false);
          setError(
            "Your access has expired. Enter your email to open the workbook again.",
          );
          return;
        }
        throw new Error("PDF unavailable.");
      }
      const data = await response.arrayBuffer();
      if (!data.byteLength) throw new Error("PDF unavailable.");
      const url = URL.createObjectURL(
        new Blob([data], { type: "application/pdf" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = pdfFilename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError("We couldn’t download the PDF. Please try again.");
    } finally {
      setDownloading(false);
    }
  }

  return (
    <section
      id={`workbook-${slug}`}
      aria-labelledby={`workbook-heading-${slug}`}
      className="border-border bg-card mt-6 scroll-mt-24 rounded-xl border p-5 sm:p-8"
    >
      {previewMode === "disabled" ? (
        <>
          <h3
            id={`workbook-heading-${slug}`}
            className="text-2xl font-extrabold"
          >
            Webinar workbook
          </h3>
          <p className="text-muted-foreground mt-2">
            Workbook registration is disabled on this deployment.
          </p>
        </>
      ) : unlocked ? (
        <>
          <h3
            id={`workbook-heading-${slug}`}
            ref={successHeading}
            tabIndex={-1}
            className="text-2xl font-extrabold"
          >
            Your workbook is ready!
          </h3>
          <p className="text-muted-foreground mt-2">
            Choose the interactive version or download your PDF copy.
          </p>
          {previewMode === "mock" && (
            <p className="text-muted-foreground mt-2 text-sm">
              This Preview request was simulated. It created no Mailchimp
              contact.
            </p>
          )}
          <div className="mt-5 flex flex-col gap-3 sm:flex-row">
            <a href={`${endpoint}/interactive`} className={primaryClass}>
              Open Interactive Workbook
            </a>
            <button
              type="button"
              onClick={downloadPdf}
              disabled={downloading}
              className="border-border hover:bg-muted focus-visible:outline-ring inline-flex min-h-11 items-center justify-center rounded-full border px-6 py-3 font-[family-name:var(--font-display)] text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-70"
            >
              {downloading ? "Downloading…" : "Download PDF Workbook"}
            </button>
          </div>
          {error && (
            <p role="alert" className="text-destructive mt-3 text-sm">
              {error}
            </p>
          )}
        </>
      ) : (
        <>
          <h3
            id={`workbook-heading-${slug}`}
            className="text-2xl font-extrabold"
          >
            Webinar workbook
          </h3>
          <p className="text-muted-foreground mt-2">
            To access your copy of the workbook, please provide your email
            address.
          </p>
          <form
            onSubmit={submit}
            method="post"
            action={endpoint}
            className="mt-5 max-w-md space-y-3"
          >
            <div>
              <label
                htmlFor={`email-${slug}`}
                className="block text-sm font-semibold"
              >
                Email address
              </label>
              <input
                id={`email-${slug}`}
                name="email"
                type="email"
                autoComplete="email"
                aria-describedby={`privacy-${slug}`}
                maxLength={254}
                required
                className="border-border bg-background focus-visible:outline-ring mt-1.5 min-h-11 w-full rounded-md border px-3 py-2 focus-visible:outline-2 focus-visible:outline-offset-2"
              />
            </div>
            <div hidden>
              <label>
                Leave this field blank
                <input name="company" tabIndex={-1} autoComplete="off" />
              </label>
            </div>
            {marketingEnabled && (
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  name="marketing"
                  className="accent-primary mt-1 size-4 shrink-0"
                />
                <span>
                  If I’m new to the mailing list, I’d like to receive Bouncing
                  Forward’s notes and updates.
                </span>
              </label>
            )}
            <p id={`privacy-${slug}`} className="text-muted-foreground text-sm">
              {previewMode === "mock"
                ? "Preview only. Use a test email address. This form simulates workbook registration. "
                : "We use Mailchimp to record your workbook request. Marketing emails are optional. "}
              <Link href="/privacy" className={linkClass}>
                Privacy policy
              </Link>
            </p>
            <button
              type="submit"
              disabled={pending}
              className={`${primaryClass} disabled:opacity-70`}
            >
              {pending ? "Requesting access…" : "Access My Workbook"}
            </button>
            <p role="status" className="sr-only">
              {pending ? "Requesting workbook access." : ""}
            </p>
            {error && (
              <p role="alert" className="text-destructive text-sm">
                {error}
              </p>
            )}
          </form>
        </>
      )}
    </section>
  );
}
