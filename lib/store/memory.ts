import { randomUUID } from "node:crypto";
import { SlotTakenError, type Store } from "./types";
import type { Appointment, Business, Conversation, OutboxMessage } from "../types";
import { timeToMinutes, nowInMadrid, type Now } from "../dates";
import { demoAppointments, demoBusiness } from "./seed";

const clone = <T>(v: T): T => structuredClone(v);

interface Data {
  businesses: Business[];
  appointments: Appointment[];
  conversations: Conversation[];
  outbox: OutboxMessage[];
}

/** Datos en memoria: se pierden al reiniciar el servidor. */
export class MemoryStore implements Store {
  private d: Data;

  constructor(opts: { now?: Now; empty?: boolean } = {}) {
    this.d = {
      businesses: [clone(demoBusiness)],
      appointments: opts.empty ? [] : demoAppointments(opts.now ?? nowInMadrid()),
      conversations: [],
      outbox: [],
    };
  }

  async getBusiness(id: string) {
    return clone(this.d.businesses.find((b) => b.id === id) ?? null);
  }
  async getBusinessByWhatsappNumber(phoneNumberId: string) {
    return clone(this.d.businesses.find((b) => b.whatsapp_phone_number_id === phoneNumberId) ?? null);
  }

  async listAppointments(businessId: string, fromDate: string, toDate: string) {
    return clone(
      this.d.appointments
        .filter((a) => a.business_id === businessId && a.date >= fromDate && a.date <= toDate)
        .sort((a, b) => (a.date + a.start_time).localeCompare(b.date + b.start_time)),
    );
  }
  async listAppointmentsByPhone(businessId: string, phone: string, fromDate: string) {
    return clone(
      this.d.appointments
        .filter((a) => a.business_id === businessId && a.phone === phone && a.date >= fromDate)
        .sort((a, b) => (a.date + a.start_time).localeCompare(b.date + b.start_time)),
    );
  }
  async addAppointment(a: Omit<Appointment, "id" | "created_at">) {
    // Misma regla que la restricción de la base de datos: un profesional no
    // puede tener dos citas confirmadas que se solapen.
    const start = timeToMinutes(a.start_time);
    const end = timeToMinutes(a.end_time);
    const clash = this.d.appointments.some(
      (x) =>
        x.status === "confirmada" &&
        x.business_id === a.business_id &&
        x.professional_id === a.professional_id &&
        x.date === a.date &&
        timeToMinutes(x.start_time) < end &&
        start < timeToMinutes(x.end_time),
    );
    if (clash) throw new SlotTakenError();
    const row: Appointment = { ...a, id: randomUUID(), created_at: new Date().toISOString() };
    this.d.appointments.push(row);
    return clone(row);
  }
  async updateAppointmentStatus(id: string, status: Appointment["status"]) {
    const a = this.d.appointments.find((x) => x.id === id);
    if (a) a.status = status;
  }

  async getLatestConversation(businessId: string, phone: string) {
    const list = this.d.conversations
      .filter((c) => c.business_id === businessId && c.phone === phone)
      .sort((a, b) => b.started_at.localeCompare(a.started_at));
    return clone(list[0] ?? null);
  }
  async createConversation(c: Omit<Conversation, "id">) {
    const row: Conversation = { ...clone(c), id: randomUUID() };
    this.d.conversations.push(row);
    return clone(row);
  }
  async updateConversation(id: string, patch: Partial<Conversation>) {
    const c = this.d.conversations.find((x) => x.id === id);
    if (c) Object.assign(c, clone(patch));
  }
  async listConversations(businessId: string, opts: { needsHuman?: boolean; limit?: number } = {}) {
    return clone(
      this.d.conversations
        .filter((c) => c.business_id === businessId && (opts.needsHuman === undefined || c.needs_human === opts.needsHuman))
        .sort((a, b) => b.last_message_at.localeCompare(a.last_message_at))
        .slice(0, opts.limit ?? 50),
    );
  }

  async addOutbox(o: Omit<OutboxMessage, "id" | "created_at">) {
    const row: OutboxMessage = { ...o, id: randomUUID(), created_at: new Date().toISOString() };
    this.d.outbox.push(row);
    return clone(row);
  }
  async updateOutbox(id: string, patch: Partial<OutboxMessage>) {
    const o = this.d.outbox.find((x) => x.id === id);
    if (o) Object.assign(o, patch);
  }
  async listOutbox(businessId: string, opts: { phone?: string; since?: string; limit?: number } = {}) {
    return clone(
      this.d.outbox
        .filter(
          (o) =>
            o.business_id === businessId &&
            (!opts.phone || o.phone === opts.phone) &&
            (!opts.since || o.created_at > opts.since),
        )
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, opts.limit ?? 50),
    );
  }
}
