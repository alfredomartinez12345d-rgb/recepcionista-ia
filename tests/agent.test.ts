import { describe, expect, it } from "vitest";
import type Anthropic from "@anthropic-ai/sdk";
import { MemoryStore } from "../lib/store/memory";
import { DEMO_BUSINESS_ID, DEMO_CLIENT, demoBusiness } from "../lib/store/seed";
import { runTool, toolDefinitions, type ToolContext } from "../lib/agent/tools";
import { buildSystemPrompt } from "../lib/agent/prompt";
import { handleIncomingMessage, HANDOFF_REPLY, visibleMessages, type CreateMessage } from "../lib/agent/run";
import type { Now } from "../lib/dates";

const NOW: Now = { date: "2026-12-01", time: "09:00", iso: "2026-12-01T08:00:00.000Z" };
const ctx = (store: MemoryStore, phone: string): ToolContext => ({ store, business: demoBusiness, phone, conversationId: "c1", now: NOW });

describe("instrucciones", () => {
  it("incluyen horario, servicios con precio e información del negocio", () => {
    const p = buildSystemPrompt(demoBusiness);
    expect(p).toContain("domingo: cerrado");
    expect(p).toContain("Primera valoración (id: valoracion): 60 min, 50 €");
    expect(p).toContain("no trabajamos con aseguradoras");
    expect(p).not.toMatch(/2026/); // nada que cambie cada día (caché)
  });
});

describe("herramientas", () => {
  it("tienen esquemas de tipo objeto", () => {
    expect(toolDefinitions.map((t) => t.name)).toEqual(["buscar_huecos", "reservar_cita", "mis_citas", "cancelar_cita", "pasar_a_humano"]);
    for (const t of toolDefinitions) expect(t.input_schema.type).toBe("object");
  });

  it("buscar_huecos devuelve pocas opciones por día y como mucho 7 días", async () => {
    const store = new MemoryStore({ now: NOW, empty: true });
    const r = await runTool("buscar_huecos", { servicio_id: "sesion", desde: "2026-12-02", hasta: "2026-12-31" }, ctx(store, "34611111111"));
    const data = JSON.parse(r.content);
    expect(data.dias.length).toBeLessThanOrEqual(5);
    for (const d of data.dias) {
      expect(d.huecos.length).toBeLessThanOrEqual(4);
      expect(d.fecha <= "2026-12-08").toBe(true);
    }
  });

  it("flujo completo: buscar, reservar, ver y cancelar", async () => {
    const store = new MemoryStore({ now: NOW, empty: true });
    const c = ctx(store, "34611111111");
    const huecos = JSON.parse((await runTool("buscar_huecos", { servicio_id: "valoracion", desde: "2026-12-02", hasta: "2026-12-02", franja: "tarde" }, c)).content);
    const h = huecos.dias[0].huecos[0];
    const reserva = await runTool(
      "reservar_cita",
      { servicio_id: "valoracion", profesional_id: h.profesional_id, fecha: "2026-12-02", hora: h.hora, nombre_cliente: "Ana García", motivo: "dolor de espalda" },
      c,
    );
    expect(reserva.isError).toBe(false);
    const { cita_id } = JSON.parse(reserva.content);

    const mis = JSON.parse((await runTool("mis_citas", {}, c)).content);
    expect(mis.citas).toHaveLength(1);
    expect(mis.citas[0].cita).toContain("Primera valoración");

    // Otro teléfono no ve ni cancela la cita
    expect(JSON.parse((await runTool("mis_citas", {}, ctx(store, "34699999999"))).content).citas).toHaveLength(0);
    expect((await runTool("cancelar_cita", { cita_id }, ctx(store, "34699999999"))).isError).toBe(true);

    const cancel = await runTool("cancelar_cita", { cita_id }, c);
    expect(JSON.parse(cancel.content)).toMatchObject({ cancelada: true });
  });

  it("mis_citas encuentra la cita de la clienta de ejemplo", async () => {
    const store = new MemoryStore({ now: NOW });
    const r = JSON.parse((await runTool("mis_citas", {}, ctx(store, DEMO_CLIENT.phone))).content);
    expect(r.citas[0]).toMatchObject({ a_nombre_de: "Sofía Ruiz" });
  });

  it("errores legibles para el modelo", async () => {
    const store = new MemoryStore({ now: NOW, empty: true });
    expect((await runTool("buscar_huecos", { servicio_id: "yoga", desde: "2026-12-02", hasta: "2026-12-02" }, ctx(store, "34611111111"))).content).toMatch(/No existe el servicio/);
    expect((await runTool("reservar_cita", { servicio_id: "sesion" }, ctx(store, "34611111111"))).content).toMatch(/Parámetros no válidos/);
  });
});

// --- Bucle del agente con un modelo simulado ---

const msg = (content: Anthropic.Beta.BetaContentBlock[], stop_reason: Anthropic.Beta.BetaMessage["stop_reason"]) =>
  ({ id: "m", type: "message", role: "assistant", model: "test", content, stop_reason, stop_sequence: null, usage: {} }) as unknown as Anthropic.Beta.BetaMessage;
const text = (t: string) => ({ type: "text", text: t, citations: null }) as Anthropic.Beta.BetaTextBlock;
const toolUse = (id: string, name: string, input: unknown) => ({ type: "tool_use", id, name, input }) as Anthropic.Beta.BetaToolUseBlock;

function scripted(responses: Anthropic.Beta.BetaMessage[]) {
  const calls: Anthropic.Beta.MessageCreateParamsNonStreaming[] = [];
  const create: CreateMessage = async (params) => {
    calls.push(structuredClone(params));
    const next = responses.shift();
    if (!next) throw new Error("sin más respuestas");
    return next;
  };
  return { create, calls };
}

describe("bucle del agente", () => {
  const incoming = (t: string, phone = "34611111111") => ({ business: demoBusiness, phone, contactName: "Ana", text: t });

  it("reserva una cita a través de las herramientas y guarda la conversación", async () => {
    const store = new MemoryStore({ now: NOW, empty: true });
    const { create, calls } = scripted([
      msg([toolUse("t1", "reservar_cita", { servicio_id: "sesion", profesional_id: "laura", fecha: "2026-12-02", hora: "10:00", nombre_cliente: "Ana García" })], "tool_use"),
      msg([text("¡Listo! Te espero el miércoles a las 10:00 con Laura.")], "end_turn"),
    ]);
    const r = await handleIncomingMessage({ store, createMessage: create, now: NOW }, incoming("el miércoles a las 10 con Laura, soy Ana García"));
    expect(r.reply).toContain("10:00");
    expect(JSON.stringify(calls[1].messages.at(-1))).toContain('\\"reservada\\":true');
    const agenda = await store.listAppointments(DEMO_BUSINESS_ID, "2026-12-02", "2026-12-02");
    expect(agenda).toHaveLength(1);
    expect(agenda[0]).toMatchObject({ phone: "34611111111", source: "asistente" });

    const conv = (await store.getLatestConversation(DEMO_BUSINESS_ID, "34611111111"))!;
    expect(visibleMessages(conv).map((m) => m.role)).toEqual(["user", "assistant"]);
  });

  it("pasar a humano deja al asistente en silencio", async () => {
    const store = new MemoryStore({ now: NOW, empty: true });
    const { create, calls } = scripted([
      msg([toolUse("t1", "pasar_a_humano", { motivo: "Queja por una factura" })], "tool_use"),
      msg([text("Le paso tu mensaje al equipo.")], "end_turn"),
    ]);
    const deps = { store, createMessage: create, now: NOW };
    await handleIncomingMessage(deps, incoming("me habéis cobrado dos veces"));
    expect((await handleIncomingMessage(deps, incoming("¿hola?"))).reply).toBeNull();
    expect(calls).toHaveLength(2);
  });

  it("si el modelo falla, pasa al equipo", async () => {
    const store = new MemoryStore({ now: NOW, empty: true });
    const r = await handleIncomingMessage(
      { store, createMessage: (async () => { throw new Error("caída"); }) as CreateMessage, now: NOW },
      incoming("hola"),
    );
    expect(r.reply).toBe(HANDOFF_REPLY);
  });

  it("incluye en el contexto el recordatorio que recibió el cliente", async () => {
    const store = new MemoryStore({ now: NOW, empty: true });
    await store.addOutbox({ business_id: DEMO_BUSINESS_ID, phone: "34611111111", kind: "recordatorio", text: "Te recordamos tu cita de mañana a las 10:00", ref: "x", status: "simulado", error: null });
    const { create, calls } = scripted([msg([text("Vale")], "end_turn")]);
    await handleIncomingMessage({ store, createMessage: create, now: NOW }, incoming("no puedo ir"));
    expect(JSON.stringify(calls[0].messages[0].content)).toContain("Te recordamos tu cita de mañana");
  });
});
