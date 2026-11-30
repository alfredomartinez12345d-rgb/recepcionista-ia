import type { Appointment, Business, Conversation, OutboxMessage } from "../types";

type New<T> = Omit<T, "id" | "created_at">;

/**
 * Acceso a datos. Dos implementaciones:
 * - MemoryStore: negocio y citas de ejemplo en memoria (demo).
 * - SupabaseStore: base de datos real.
 */
export interface Store {
  getBusiness(id: string): Promise<Business | null>;
  getBusinessByWhatsappNumber(phoneNumberId: string): Promise<Business | null>;

  /** Citas (confirmadas y canceladas) entre dos fechas, ambas incluidas */
  listAppointments(businessId: string, fromDate: string, toDate: string): Promise<Appointment[]>;
  listAppointmentsByPhone(businessId: string, phone: string, fromDate: string): Promise<Appointment[]>;
  /** Lanza SlotTakenError si el profesional ya tiene una cita que se solapa */
  addAppointment(a: New<Appointment>): Promise<Appointment>;
  updateAppointmentStatus(id: string, status: Appointment["status"]): Promise<void>;

  getLatestConversation(businessId: string, phone: string): Promise<Conversation | null>;
  createConversation(c: Omit<Conversation, "id">): Promise<Conversation>;
  updateConversation(
    id: string,
    patch: Partial<Pick<Conversation, "messages" | "last_message_at" | "needs_human" | "handoff_reason" | "contact_name">>,
  ): Promise<void>;
  listConversations(businessId: string, opts?: { needsHuman?: boolean; limit?: number }): Promise<Conversation[]>;

  addOutbox(o: New<OutboxMessage>): Promise<OutboxMessage>;
  updateOutbox(id: string, patch: Partial<Pick<OutboxMessage, "status" | "error">>): Promise<void>;
  listOutbox(businessId: string, opts?: { phone?: string; since?: string; limit?: number }): Promise<OutboxMessage[]>;
}

export class SlotTakenError extends Error {
  constructor() {
    super("Ese hueco se acaba de ocupar.");
  }
}
