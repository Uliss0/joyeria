"use client";

import { useState, type FormEvent } from "react";
import { CheckCircle2 } from "lucide-react";

export function NewsletterForm() {
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const trimmed = email.trim();
    if (!trimmed) {
      setFeedback({
        type: "error",
        text: "Ingresá tu correo electrónico para suscribirte.",
      });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/newsletter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: trimmed,
          source: "footer",
          website,
        }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(
          payload?.message || "No pudimos registrar tu suscripción.",
        );
      }
      setFeedback({
        type: "success",
        text:
          payload?.message ||
          "¡Te sumaste con éxito! Vas a recibir nuestras novedades.",
      });
      setEmail("");
    } catch (error) {
      setFeedback({
        type: "error",
        text:
          error instanceof Error
            ? error.message
            : "No pudimos registrar tu suscripción.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-2.5" noValidate>
      {/* Anti-bot honeypot field */}
      <input
        type="text"
        name="website"
        value={website}
        onChange={(e) => setWebsite(e.target.value)}
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className="hidden"
      />
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          type="email"
          name="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Tu email"
          aria-label="Tu email para recibir promociones"
          disabled={submitting}
          required
          className="flex-1 rounded border border-white/12 bg-black/20 px-3 py-2 text-sm text-white placeholder:text-white/35 focus:border-gold-400 focus:outline-none disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={submitting}
          className="rounded bg-gold-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-gold-700 disabled:opacity-60 cursor-pointer whitespace-nowrap"
        >
          {submitting ? "Enviando..." : "Suscribirse"}
        </button>
      </div>
      {feedback && (
        <p
          role={feedback.type === "error" ? "alert" : "status"}
          className={
            feedback.type === "success"
              ? "flex items-center gap-1.5 text-xs text-gold-300"
              : "text-xs text-red-300"
          }
        >
          {feedback.type === "success" && (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </p>
      )}
    </form>
  );
}
