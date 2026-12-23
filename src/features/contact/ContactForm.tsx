"use client";

import { useState, type FormEvent } from "react";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

export function ContactForm() {
  const [form, setForm] = useState({
    name: "",
    email: "",
    subject: "",
    message: "",
    website: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setFeedback(null);

    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(payload?.message || "No pudimos enviar tu mensaje.");
      }
      setFeedback({
        type: "success",
        text:
          payload?.message ||
          "Recibimos tu mensaje. Te responderemos a la brevedad.",
      });
      setForm({ name: "", email: "", subject: "", message: "", website: "" });
    } catch (error) {
      setFeedback({
        type: "error",
        text:
          error instanceof Error
            ? error.message
            : "No pudimos enviar tu mensaje.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-8 space-y-5" noValidate>
      <input
        type="text"
        name="website"
        value={form.website}
        onChange={(e) => setForm((prev) => ({ ...prev, website: e.target.value }))}
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className="hidden"
      />
      <div>
        <label
          htmlFor="contact-name"
          className="mb-2 block text-sm font-medium text-white/80"
        >
          Nombre completo
        </label>
        <Input
          type="text"
          id="contact-name"
          name="name"
          value={form.name}
          onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
          placeholder="Tu nombre"
          disabled={submitting}
          required
          className="admin-input h-11"
        />
      </div>
      <div>
        <label
          htmlFor="contact-email"
          className="mb-2 block text-sm font-medium text-white/80"
        >
          Correo electrónico
        </label>
        <Input
          type="email"
          id="contact-email"
          name="email"
          value={form.email}
          onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
          placeholder="tu.email@ejemplo.com"
          disabled={submitting}
          required
          className="admin-input h-11"
        />
      </div>
      <div>
        <label
          htmlFor="contact-subject"
          className="mb-2 block text-sm font-medium text-white/80"
        >
          Asunto
        </label>
        <Input
          type="text"
          id="contact-subject"
          name="subject"
          value={form.subject}
          onChange={(e) =>
            setForm((prev) => ({ ...prev, subject: e.target.value }))
          }
          placeholder="Sobre qué querés hablar"
          disabled={submitting}
          required
          className="admin-input h-11"
        />
      </div>
      <div>
        <label
          htmlFor="contact-message"
          className="mb-2 block text-sm font-medium text-white/80"
        >
          Tu mensaje
        </label>
        <Textarea
          id="contact-message"
          name="message"
          rows={6}
          value={form.message}
          onChange={(e) =>
            setForm((prev) => ({ ...prev, message: e.target.value }))
          }
          placeholder="Contanos en qué podemos ayudarte..."
          disabled={submitting}
          required
          className="admin-input min-h-36"
        />
      </div>

      {feedback && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={
            feedback.type === "success"
              ? "flex items-center gap-2 rounded-xl border border-gold-500/40 bg-gold-500/10 px-4 py-3 text-sm text-gold-200"
              : "rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"
          }
        >
          {feedback.type === "success" && (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-gold-400" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <Button
        type="submit"
        disabled={submitting}
        className="h-11 w-full bg-gold-600 text-base text-white hover:bg-gold-700 cursor-pointer"
      >
        {submitting ? "Enviando mensaje..." : "Enviar mensaje"}
      </Button>
    </form>
  );
}
