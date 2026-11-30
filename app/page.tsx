import Link from "next/link";
import { connection } from "next/server";
import { getStore, panelBusinessId, usingDemoData } from "@/lib/store";
import { addDays, formatDate, isValidDate, nowInMadrid } from "@/lib/dates";
import { visibleMessages } from "@/lib/agent/run";
import { whatsappConfigured } from "@/lib/whatsapp";
import { AutoRefresh } from "./auto-refresh";
import {
  cancelAppointmentAction,
  replyAction,
  resetDemoAction,
  resolveHandoffAction,
  sendRemindersAction,
} from "./actions";

export default async function PanelPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string; dia?: string }>;
}) {
  await connection();
  const { ok, error, dia } = await searchParams;
  const store = getStore();
  const now = nowInMadrid();
  const business = await store.getBusiness(panelBusinessId());
  if (!business) {
    return (
      <div className="card">
        <h1>Negocio no encontrado</h1>
        <p>Revisa BUSINESS_ID: debe ser el id de un negocio de la tabla <code>businesses</code>.</p>
      </div>
    );
  }

  const day = dia && isValidDate(dia) ? dia : now.date;
  const [appointments, handoffs, outbox] = await Promise.all([
    store.listAppointments(business.id, day, day),
    store.listConversations(business.id, { needsHuman: true }),
    store.listOutbox(business.id, { limit: 10 }),
  ]);
  const confirmed = appointments.filter((a) => a.status === "confirmada");
  const byAssistant = confirmed.filter((a) => a.source === "asistente").length;
  const serviceName = (id: string) => business.config.services.find((s) => s.id === id)?.name ?? id;
  const proName = (id: string) => business.config.professionals.find((p) => p.id === id)?.name ?? id;
  const days = Array.from({ length: 7 }, (_, i) => addDays(now.date, i));

  return (
    <>
      <AutoRefresh seconds={8} />
      <h1>{business.name}</h1>
      <p className="muted">
        {formatDate(now.date)}, {now.time}
      </p>

      {usingDemoData() && (
        <div className="notice">
          <strong>Modo demo:</strong> negocio y citas inventados, en memoria.{" "}
          <form action={resetDemoAction} style={{ display: "inline" }}>
            <button type="submit" className="link">
              Reiniciar demo
            </button>
          </form>
        </div>
      )}
      {!whatsappConfigured() && (
        <div className="notice">
          WhatsApp no conectado: los mensajes se simulan. Pruébalo en el <Link href="/chat">chat</Link>.
        </div>
      )}
      {ok && <div className="notice">{ok}</div>}
      {error && <div className="notice error">{error}</div>}

      {handoffs.length > 0 && (
        <section className="card highlight">
          <h2>Necesitan respuesta del equipo ({handoffs.length})</h2>
          {handoffs.map((c) => (
            <div key={c.id} className="handoff">
              <strong>{c.contact_name ?? c.phone}</strong> <span className="muted small">+{c.phone}</span>
              <p>
                <span className="badge red">Motivo</span> {c.handoff_reason}
              </p>
              <div className="transcript small">
                {visibleMessages(c)
                  .slice(-6)
                  .map((m, i) => (
                    <p key={i}>
                      <strong>{m.role === "user" ? "Cliente" : "Asistente"}:</strong> {m.text}
                    </p>
                  ))}
              </div>
              <form action={replyAction} className="inline">
                <input type="hidden" name="conversationId" value={c.id} />
                <input name="text" placeholder="Escribe tu respuesta…" style={{ flex: 1, minWidth: 180 }} />
                <button type="submit">Responder</button>
              </form>
              <form action={resolveHandoffAction} className="inline" style={{ marginTop: 6 }}>
                <input type="hidden" name="conversationId" value={c.id} />
                <button type="submit" className="secondary">
                  Resuelto: devolver al asistente
                </button>
              </form>
            </div>
          ))}
        </section>
      )}

      <section className="card">
        <div className="row-between">
          <h2>Agenda</h2>
          <form action={sendRemindersAction}>
            <input type="hidden" name="day" value={day} />
            <button type="submit" className="secondary">
              Enviar recordatorios de este día
            </button>
          </form>
        </div>
        <nav className="days">
          {days.map((d) => (
            <Link key={d} href={`/?dia=${d}`} className={d === day ? "active" : ""}>
              {d === now.date ? "Hoy" : d === addDays(now.date, 1) ? "Mañana" : formatDate(d).split(" ").slice(0, 2).join(" ")}
            </Link>
          ))}
        </nav>
        <p className="muted small">
          {formatDate(day)} · {confirmed.length} citas
          {byAssistant > 0 && (
            <>
              {" "}
              · <span className="badge green">{byAssistant} reservadas por el asistente</span>
            </>
          )}
        </p>
        {confirmed.length === 0 ? (
          <p className="muted">No hay citas este día.</p>
        ) : (
          <ul className="agenda">
            {confirmed.map((a) => (
              <li key={a.id} className={a.source === "asistente" ? "by-assistant" : ""}>
                <span className="time">
                  {a.start_time}
                  <span className="muted small">–{a.end_time}</span>
                </span>
                <span className="what">
                  <strong>{a.customer_name}</strong>
                  <span className="muted small">
                    {serviceName(a.service_id)} · {proName(a.professional_id)}
                    {a.notes ? ` · ${a.notes}` : ""}
                  </span>
                  {a.source === "asistente" && <span className="badge green">Asistente</span>}
                </span>
                <form action={cancelAppointmentAction}>
                  <input type="hidden" name="appointmentId" value={a.id} />
                  <input type="hidden" name="day" value={day} />
                  <button type="submit" className="secondary small-btn" aria-label={`Cancelar cita de ${a.customer_name}`}>
                    Cancelar
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card">
        <h2>Últimos mensajes enviados por el negocio</h2>
        {outbox.length === 0 ? (
          <p className="muted">Todavía no se ha enviado ningún recordatorio ni respuesta del equipo.</p>
        ) : (
          <ul className="plain">
            {outbox.map((o) => (
              <li key={o.id} className="small">
                <span className="badge">{o.kind}</span> <span className="muted">+{o.phone}</span> {o.text}{" "}
                <span className={`badge ${o.status === "error" ? "red" : o.status === "enviado" ? "green" : ""}`}>
                  {o.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
