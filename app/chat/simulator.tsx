"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface ChatState {
  messages: { role: "user" | "assistant"; text: string }[];
  notices: { id: string; text: string }[];
  needsHuman: boolean;
}
const EMPTY: ChatState = { messages: [], notices: [], needsHuman: false };

interface Contact {
  phone: string;
  name: string;
  label: string;
}

const SUGGESTIONS = [
  "Hola, me duele la espalda desde hace una semana. ¿Tenéis hueco mañana por la tarde?",
  "¿Cuánto cuesta la primera sesión?",
  "¿Trabajáis con Sanitas?",
  "¿Tenéis bonos?",
  "Necesito cambiar mi cita",
  "Quiero hablar con alguien",
];

function newClient(): Contact {
  const phone = `346${Math.floor(10000000 + Math.random() * 89999999)}`;
  return { phone, name: "", label: "Cliente nuevo" };
}

/** Negritas al estilo WhatsApp: *texto* */
function formatWhatsApp(text: string) {
  return text.split(/(\*[^*\n]+\*)/g).map((part, i) =>
    part.startsWith("*") && part.endsWith("*") && part.length > 2 ? <strong key={i}>{part.slice(1, -1)}</strong> : part,
  );
}

export function WhatsAppSimulator({
  businessName,
  demoClient,
}: {
  businessName: string;
  demoClient: { phone: string; name: string };
}) {
  const contacts: Contact[] = [{ ...demoClient, label: `${demoClient.name} (ya tiene cita)` }];
  const [contact, setContact] = useState<Contact>(() => newClient());
  const [state, setState] = useState<ChatState>(EMPTY);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/chat?phone=${contact.phone}`, { cache: "no-store" });
    if (res.ok) setState(await res.json());
  }, [contact.phone]);

  useEffect(() => {
    setState(EMPTY);
    void refresh();
    const id = setInterval(refresh, 4000);
    return () => clearInterval(id);
  }, [refresh]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [state.messages.length, state.notices.length, sending]);

  async function send(body: string) {
    body = body.trim();
    if (!body || sending) return;
    setText("");
    setError(null);
    setSending(true);
    setState((s) => ({ ...s, messages: [...s.messages, { role: "user", text: body }] }));
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: contact.phone, name: contact.name || undefined, text: body }),
      });
      const data = await res.json();
      if (!res.ok) setError(data.error ?? "Error");
    } catch {
      setError("No se pudo conectar con el servidor.");
    } finally {
      setSending(false);
      await refresh();
    }
  }

  const empty = state.messages.length === 0 && state.notices.length === 0;

  return (
    <div className="wa">
      <header className="wa-header">
        <div className="wa-avatar" aria-hidden>
          {businessName.slice(0, 1)}
        </div>
        <div className="wa-title">
          <strong>{businessName}</strong>
          <span>{sending ? "escribiendo…" : "en línea"}</span>
        </div>
        <select
          aria-label="Escribir como"
          value={contact.phone}
          onChange={(e) => {
            const c = contacts.find((x) => x.phone === e.target.value);
            setContact(c ?? newClient());
          }}
        >
          <option value={contact.label === "Cliente nuevo" ? contact.phone : "nuevo"}>Cliente nuevo</option>
          {contacts.map((c) => (
            <option key={c.phone} value={c.phone}>
              {c.label}
            </option>
          ))}
        </select>
      </header>

      <div className="wa-body">
        {empty && (
          <div className="wa-system">
            Escribe como si fueras un cliente. Prueba a pedir cita: verás cómo aparece en la agenda del panel.
          </div>
        )}
        {state.notices.map((n) => (
          <div key={n.id} className="wa-msg them">
            {formatWhatsApp(n.text)}
          </div>
        ))}
        {state.messages.map((m, i) => (
          <div key={i} className={`wa-msg ${m.role === "user" ? "me" : "them"}`}>
            {formatWhatsApp(m.text)}
          </div>
        ))}
        {sending && <div className="wa-msg them typing">escribiendo…</div>}
        {state.needsHuman && !sending && (
          <div className="wa-system">El asistente ha pasado la conversación al equipo. Respóndela desde el panel.</div>
        )}
        {error && <div className="wa-system error">{error}</div>}
        <div ref={bottomRef} />
      </div>

      {empty && (
        <div className="wa-suggestions">
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" onClick={() => send(s)} disabled={sending}>
              {s}
            </button>
          ))}
        </div>
      )}

      <form
        className="wa-composer"
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Mensaje" aria-label="Mensaje" />
        <button type="submit" disabled={sending || !text.trim()} aria-label="Enviar">
          ➤
        </button>
      </form>
    </div>
  );
}
