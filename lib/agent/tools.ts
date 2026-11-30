import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { Store } from "../store/types";
import type { Business } from "../types";
import { addDays, formatDate, type Now } from "../dates";
import {
  bookAppointment,
  cancelAppointment,
  describeAppointment,
  DomainError,
  findSlots,
  getService,
  upcomingForPhone,
  type Slot,
} from "../domain";

export interface ToolContext {
  store: Store;
  business: Business;
  /** Teléfono de quien escribe (solo dígitos) */
  phone: string;
  conversationId: string;
  now: Now;
}

interface ToolDef<S extends z.ZodObject> {
  name: string;
  description: string;
  schema: S;
  run: (input: z.infer<S>, ctx: ToolContext) => Promise<unknown>;
}
const tool = <S extends z.ZodObject>(def: ToolDef<S>) => def;

/** Como mucho 4 huecos por día, repartidos, y 5 días: el modelo no necesita más. */
function summarizeSlots(slots: Slot[]) {
  const byDay = new Map<string, Slot[]>();
  for (const s of slots) byDay.set(s.date, [...(byDay.get(s.date) ?? []), s]);
  return [...byDay.entries()].slice(0, 5).map(([date, list]) => {
    const step = Math.max(1, Math.floor(list.length / 4));
    const picked = list.filter((_, i) => i % step === 0).slice(0, 4);
    return {
      fecha: date,
      dia: formatDate(date),
      huecos: picked.map((s) => ({ hora: s.start_time, profesional_id: s.professional.id, profesional: s.professional.name })),
      total_huecos_ese_dia: list.length,
    };
  });
}

const TOOLS = [
  tool({
    name: "buscar_huecos",
    description:
      "Busca huecos libres para un servicio entre dos fechas (máximo 7 días por búsqueda). Devuelve unos pocos huecos por día, ya repartidos. Si la persona quiere una hora concreta que no sale, vuelve a buscar ese día con la franja adecuada.",
    schema: z.object({
      servicio_id: z.string(),
      desde: z.string().describe("YYYY-MM-DD"),
      hasta: z.string().describe("YYYY-MM-DD, como mucho 7 días después de desde"),
      franja: z.enum(["mañana", "tarde"]).optional(),
      profesional_id: z.string().optional().describe("Solo si la persona quiere un profesional concreto"),
    }),
    run: async (input, ctx) => {
      const service = getService(ctx.business, input.servicio_id);
      const hasta = input.hasta > addDays(input.desde, 6) ? addDays(input.desde, 6) : input.hasta;
      const slots = await findSlots(ctx.store, ctx.business, {
        serviceId: service.id,
        fromDate: input.desde,
        toDate: hasta,
        period: input.franja,
        professionalId: input.profesional_id,
        now: ctx.now,
      });
      return {
        servicio: service.name,
        duracion_min: service.duration_min,
        dias: summarizeSlots(slots),
        ...(slots.length === 0 ? { nota: "No hay huecos con esos criterios. Prueba otras fechas o franja." } : {}),
      };
    },
  }),

  tool({
    name: "reservar_cita",
    description:
      "Reserva una cita. Úsala solo cuando la persona haya elegido un hueco concreto de buscar_huecos y sepas su nombre y apellido.",
    schema: z.object({
      servicio_id: z.string(),
      profesional_id: z.string(),
      fecha: z.string().describe("YYYY-MM-DD"),
      hora: z.string().describe("HH:MM"),
      nombre_cliente: z.string().min(2).describe("Nombre y apellido de quien viene a la cita"),
      motivo: z.string().optional().describe("Motivo breve, sin detalles médicos"),
    }),
    run: async (input, ctx) => {
      const appointment = await bookAppointment(ctx.store, ctx.business, {
        serviceId: input.servicio_id,
        professionalId: input.profesional_id,
        date: input.fecha,
        time: input.hora,
        customerName: input.nombre_cliente,
        phone: ctx.phone,
        notes: input.motivo,
        source: "asistente",
        now: ctx.now,
      });
      return { reservada: true, cita_id: appointment.id, cita: describeAppointment(ctx.business, appointment) };
    },
  }),

  tool({
    name: "mis_citas",
    description: "Lista las próximas citas confirmadas del teléfono de quien escribe.",
    schema: z.object({}),
    run: async (_input, ctx) => {
      const list = await upcomingForPhone(ctx.store, ctx.business, ctx.phone, ctx.now);
      return {
        citas: list.map((a) => ({
          cita_id: a.id,
          a_nombre_de: a.customer_name,
          servicio_id: a.service_id,
          profesional_id: a.professional_id,
          cita: describeAppointment(ctx.business, a),
        })),
      };
    },
  }),

  tool({
    name: "cancelar_cita",
    description:
      "Cancela una cita del teléfono de quien escribe. Confirma antes con la persona cuál quiere cancelar. Para cambiar una cita, reserva primero la nueva.",
    schema: z.object({ cita_id: z.string() }),
    run: async (input, ctx) => {
      const { appointment, lateCancellation } = await cancelAppointment(ctx.store, ctx.business, {
        appointmentId: input.cita_id,
        phone: ctx.phone,
        now: ctx.now,
      });
      return {
        cancelada: true,
        cita: describeAppointment(ctx.business, appointment),
        ...(lateCancellation
          ? { aviso: "Se ha cancelado con menos de 24 horas de antelación: recuerda la política de cancelación del negocio." }
          : {}),
      };
    },
  }),

  tool({
    name: "pasar_a_humano",
    description:
      "Avisa al equipo para que una persona continúe la conversación. A partir de aquí el asistente deja de responder en este chat hasta que el equipo lo marque como resuelto.",
    schema: z.object({ motivo: z.string().describe("Resumen breve para el equipo: quién es y qué necesita") }),
    run: async (input, ctx) => {
      await ctx.store.updateConversation(ctx.conversationId, { needs_human: true, handoff_reason: input.motivo });
      return { avisado: true };
    },
  }),
];

/** Definiciones para la API de Claude, generadas a partir de los esquemas Zod. */
export const toolDefinitions: Anthropic.Beta.BetaTool[] = TOOLS.map((t) => {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(t.schema) as Record<string, unknown>;
  return { name: t.name, description: t.description, input_schema: schema as Anthropic.Beta.BetaTool.InputSchema };
});

/** Ejecuta una herramienta. Nunca lanza: los errores vuelven al modelo como texto. */
export async function runTool(name: string, input: unknown, ctx: ToolContext): Promise<{ content: string; isError: boolean }> {
  const def = TOOLS.find((t) => t.name === name);
  if (!def) return { content: `Herramienta desconocida: ${name}`, isError: true };
  const parsed = def.schema.safeParse(input ?? {});
  if (!parsed.success) return { content: `Parámetros no válidos: ${z.prettifyError(parsed.error)}`, isError: true };
  try {
    const result = await (def.run as (i: unknown, c: ToolContext) => Promise<unknown>)(parsed.data, ctx);
    return { content: JSON.stringify(result), isError: false };
  } catch (err) {
    if (err instanceof DomainError) return { content: err.message, isError: true };
    console.error(`[agent] error en ${name}`, err);
    return { content: "Error interno. Ofrece pasar con el equipo.", isError: true };
  }
}
