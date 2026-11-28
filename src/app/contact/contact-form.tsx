"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { trackFunnelEvent } from "@/lib/analytics/funnel";

export function ContactForm({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<"idle" | "submitting" | "sent" | "fallback">("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const project = params.get("project")?.trim();
    const field = formRef.current?.elements.namedItem("city");
    if (project && field instanceof HTMLInputElement && !field.value) field.value = project.slice(0, 120);
  }, []);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setStatus("submitting");
    setErrorMsg("");
    trackFunnelEvent("enquiry_started", { surface: "services", via: "cta" });

    const data = new FormData(e.currentTarget);
    const get = (k: string) => String(data.get(k) ?? "").trim();
    const name = get("name");
    const email = get("email");
    const phone = get("phone");
    const city = get("city");
    const message = get("message");

    try {
      const res = await fetch("/api/inquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name || "Website visitor",
          email,
          phone: phone || undefined,
          message: [city ? `Project/Area: ${city}` : "", message].filter(Boolean).join("\n\n") || "General enquiry",
        }),
      });
      if (res.ok) {
        trackFunnelEvent("enquiry_submitted", { surface: "services", via: "cta" });
        setStatus("sent");
        formRef.current?.reset();
        return;
      }
      const err = await res.json().catch(() => ({}));
      setErrorMsg(typeof err?.error === "string" ? err.error : "Could not record enquiry in-app right now.");
      setStatus("fallback");
    } catch {
      setErrorMsg("Network error while submitting your enquiry.");
      setStatus("fallback");
    }
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} className="mt-[var(--s-6)] grid gap-[var(--s-4)]">
      {children}

      <Button type="submit" size="lg" disabled={status === "submitting"} className="w-full sm:w-auto sm:justify-self-start">
        {status === "submitting" ? "Sending enquiry…" : "Send in-app enquiry"}
      </Button>

      {status === "sent" && (
        <p role="status" className="text-[13px] leading-relaxed text-ink">
          Your enquiry has been recorded in-app. Our advisory team will follow up with you shortly.
        </p>
      )}

      {status === "fallback" && (
        <p role="status" className="text-[13px] leading-relaxed text-ink">
          {errorMsg} You can also sign in or reach us at{" "}
          <a href="mailto:contact@aarvasa.com" className="underline underline-offset-2">
            contact@aarvasa.com
          </a>
          .
        </p>
      )}
    </form>
  );
}
