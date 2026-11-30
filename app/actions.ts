"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getStore, panelBusinessId, resetDemoData, usingDemoData } from "@/lib/store";
import { DomainError, sendReminders } from "@/lib/domain";
import { makeNotify } from "@/lib/notify";
import { isValidDate, nowInMadrid } from "@/lib/dates";
import { sendText, whatsappConfigured } from "@/lib/whatsapp";

function done(message: string, isError: boolean, day?: string): never {
  revalidatePath("/");
  const params = new URLSearchParams({ [isError ? "error" : "ok"]: message });
  if (day) params.set("dia", day);
  redirect(`/?${params}`);
}

async function guard(fn: () => Promise<string>, day?: string): Promise<never> {
  let message: string;
  try {
    message = await fn();
  } catch (err) {
    if (err instanceof DomainError) done(err.message, true, day);
    console.error(err);
    done("Ha ocurrido un error. Revisa los logs del servidor.", true, day);
  }
  done(message, false, day);
}

async function business() {
  const b = await getStore().getBusiness(panelBusinessId());
  if (!b) throw new DomainError("Negocio no encontrado.");
  return b;
}

export async function cancelAppointmentAction(formData: FormData) {
  const day = String(formData.get("day") || "");
  await guard(async () => {
    const b = await business();
    const id = String(formData.get("appointmentId"));
    const list = await getStore().listAppointments(b.id, day, day);
    if (!list.some((a) => a.id === id)) throw new DomainError("Cita no encontrada.");
    await getStore().updateAppointmentStatus(id, "cancelada");
    return "Cita cancelada.";
  }, day);
}

export async function sendRemindersAction(formData: FormData) {
  const day = String(formData.get("day") || "");
  await guard(async () => {
    if (!isValidDate(day)) throw new DomainError("Fecha no válida.");
    const store = getStore();
    const { sent } = await sendReminders(store, makeNotify(store), await business(), { date: day, now: nowInMadrid() });
    return sent ? `Enviados ${sent} recordatorios.` : "No hay recordatorios pendientes para ese día.";
  }, day);
}

/** El equipo responde en una conversación que el asistente le pasó. */
export async function replyAction(formData: FormData) {
  await guard(async () => {
    const store = getStore();
    const b = await business();
    const text = String(formData.get("text") || "").trim();
    if (!text) throw new DomainError("Escribe un mensaje.");
    const conv = (await store.listConversations(b.id, { needsHuman: true })).find(
      (c) => c.id === String(formData.get("conversationId")),
    );
    if (!conv) throw new DomainError("Conversación no encontrada.");

    let status: "enviado" | "simulado" | "error" = "simulado";
    let error: string | null = null;
    if (whatsappConfigured() && b.whatsapp_phone_number_id) {
      try {
        await sendText(b.whatsapp_phone_number_id, conv.phone, text);
        status = "enviado";
      } catch (err) {
        status = "error";
        error = String(err).slice(0, 500);
      }
    }
    await store.addOutbox({ business_id: b.id, phone: conv.phone, kind: "respuesta", text, ref: conv.id, status, error });
    if (status === "error") throw new DomainError(`No se pudo enviar por WhatsApp: ${error}`);

    // Se añade a la conversación para que el asistente sepa qué se ha dicho.
    await store.updateConversation(conv.id, {
      messages: [...conv.messages, { role: "assistant", content: [{ type: "text", text: `[Equipo] ${text}` }] }],
      last_message_at: new Date().toISOString(),
    });
    return status === "enviado" ? "Respuesta enviada." : "Respuesta guardada (WhatsApp no conectado: envío simulado).";
  });
}

/** Devuelve la conversación al asistente. */
export async function resolveHandoffAction(formData: FormData) {
  await guard(async () => {
    await getStore().updateConversation(String(formData.get("conversationId")), { needs_human: false, handoff_reason: null });
    return "Conversación devuelta al asistente.";
  });
}

export async function resetDemoAction() {
  await guard(async () => {
    if (!usingDemoData()) throw new DomainError("Solo disponible con datos de ejemplo.");
    resetDemoData();
    return "Demo reiniciada.";
  });
}
