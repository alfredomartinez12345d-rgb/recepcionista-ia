// Tipos del dominio. Los nombres de campo coinciden con las columnas de la
// base de datos (snake_case) para no tener que traducirlos.

export interface Service {
  id: string;
  name: string;
  duration_min: number;
  price_eur: number | null;
  description: string;
}

export interface Professional {
  id: string;
  name: string;
  /** Servicios que hace este profesional */
  service_ids: string[];
}

/** Un tramo de apertura: { open: "09:00", close: "14:00" } */
export interface OpeningSlot {
  open: string;
  close: string;
}

/** Configuración de un negocio: lo único que cambia de un cliente a otro. */
export interface BusinessConfig {
  /** Horario por día: índice 0 = lunes ... 6 = domingo. Lista vacía = cerrado. */
  hours: OpeningSlot[][];
  /** Cada cuántos minutos puede empezar una cita (15, 30...) */
  slot_minutes: number;
  /** Antelación mínima para reservar, en minutos */
  min_notice_minutes: number;
  /** Hasta cuántos días vista se puede reservar */
  booking_horizon_days: number;
  services: Service[];
  professionals: Professional[];
}

export interface Business {
  id: string;
  name: string;
  /** Tipo de negocio en palabras: "clínica de fisioterapia" */
  kind: string;
  /** Información libre que el asistente puede contar (dirección, normas, pagos...) */
  info: string;
  whatsapp_phone_number_id: string | null;
  config: BusinessConfig;
}

export type AppointmentStatus = "confirmada" | "cancelada";

export interface Appointment {
  id: string;
  business_id: string;
  service_id: string;
  professional_id: string;
  /** "YYYY-MM-DD" */
  date: string;
  /** "HH:MM" */
  start_time: string;
  end_time: string;
  customer_name: string;
  /** Solo dígitos, con prefijo de país */
  phone: string;
  notes: string | null;
  status: AppointmentStatus;
  source: "asistente" | "panel";
  created_at: string;
}

export interface Conversation {
  id: string;
  business_id: string;
  phone: string;
  contact_name: string | null;
  /** Transcripción en formato de la API de Claude; solo se añade al final. */
  messages: unknown[];
  needs_human: boolean;
  handoff_reason: string | null;
  started_at: string;
  last_message_at: string;
}

export type OutboxStatus = "pendiente" | "enviado" | "simulado" | "error";

export interface OutboxMessage {
  id: string;
  business_id: string;
  phone: string;
  kind: "recordatorio" | "respuesta";
  text: string;
  /** Cita a la que se refiere (para no mandar dos recordatorios) */
  ref: string | null;
  status: OutboxStatus;
  error: string | null;
  created_at: string;
}
