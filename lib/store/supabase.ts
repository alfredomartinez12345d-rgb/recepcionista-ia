import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SlotTakenError, type Store } from "./types";
import type { Appointment, Business, Conversation, OutboxMessage } from "../types";

type DbError = { message: string; code?: string };

function must<T>(res: { data: T | null; error: DbError | null }): T {
  if (res.error) throw new Error(`Supabase: ${res.error.message}`);
  return res.data as T;
}

/** Postgres devuelve las horas como "09:30:00"; nos quedamos con "09:30". */
function toAppointment(row: Appointment): Appointment {
  return { ...row, start_time: row.start_time.slice(0, 5), end_time: row.end_time.slice(0, 5) };
}

/**
 * Implementación sobre Supabase. Solo en el servidor, con la service role
 * key, así que todas las consultas filtran por business_id explícitamente.
 */
export class SupabaseStore implements Store {
  private db: SupabaseClient;

  constructor(url: string, serviceRoleKey: string) {
    this.db = createClient(url, serviceRoleKey, { auth: { persistSession: false } });
  }

  async getBusiness(id: string) {
    return must(await this.db.from("businesses").select("*").eq("id", id).maybeSingle()) as Business | null;
  }
  async getBusinessByWhatsappNumber(phoneNumberId: string) {
    return must(
      await this.db.from("businesses").select("*").eq("whatsapp_phone_number_id", phoneNumberId).maybeSingle(),
    ) as Business | null;
  }

  async listAppointments(businessId: string, fromDate: string, toDate: string) {
    const rows = must(
      await this.db
        .from("appointments")
        .select("*")
        .eq("business_id", businessId)
        .gte("date", fromDate)
        .lte("date", toDate)
        .order("date")
        .order("start_time"),
    ) as Appointment[];
    return rows.map(toAppointment);
  }
  async listAppointmentsByPhone(businessId: string, phone: string, fromDate: string) {
    const rows = must(
      await this.db
        .from("appointments")
        .select("*")
        .eq("business_id", businessId)
        .eq("phone", phone)
        .gte("date", fromDate)
        .order("date")
        .order("start_time"),
    ) as Appointment[];
    return rows.map(toAppointment);
  }
  async addAppointment(a: Omit<Appointment, "id" | "created_at">) {
    const res = await this.db.from("appointments").insert(a).select().single();
    // 23P01: la restricción de la base de datos impide citas solapadas
    if (res.error?.code === "23P01") throw new SlotTakenError();
    return toAppointment(must(res) as Appointment);
  }
  async updateAppointmentStatus(id: string, status: Appointment["status"]) {
    must(await this.db.from("appointments").update({ status }).eq("id", id));
  }

  async getLatestConversation(businessId: string, phone: string) {
    return must(
      await this.db
        .from("conversations")
        .select("*")
        .eq("business_id", businessId)
        .eq("phone", phone)
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ) as Conversation | null;
  }
  async createConversation(c: Omit<Conversation, "id">) {
    return must(await this.db.from("conversations").insert(c).select().single()) as Conversation;
  }
  async updateConversation(id: string, patch: Partial<Conversation>) {
    must(await this.db.from("conversations").update(patch).eq("id", id));
  }
  async listConversations(businessId: string, opts: { needsHuman?: boolean; limit?: number } = {}) {
    let q = this.db.from("conversations").select("*").eq("business_id", businessId);
    if (opts.needsHuman !== undefined) q = q.eq("needs_human", opts.needsHuman);
    return must(await q.order("last_message_at", { ascending: false }).limit(opts.limit ?? 50)) as Conversation[];
  }

  async addOutbox(o: Omit<OutboxMessage, "id" | "created_at">) {
    return must(await this.db.from("outbox").insert(o).select().single()) as OutboxMessage;
  }
  async updateOutbox(id: string, patch: Partial<OutboxMessage>) {
    must(await this.db.from("outbox").update(patch).eq("id", id));
  }
  async listOutbox(businessId: string, opts: { phone?: string; since?: string; limit?: number } = {}) {
    let q = this.db.from("outbox").select("*").eq("business_id", businessId);
    if (opts.phone) q = q.eq("phone", opts.phone);
    if (opts.since) q = q.gt("created_at", opts.since);
    return must(await q.order("created_at", { ascending: false }).limit(opts.limit ?? 50)) as OutboxMessage[];
  }
}
