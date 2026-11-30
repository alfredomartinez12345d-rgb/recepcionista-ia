import { SlotTakenError, type Store } from "./store/types";
import type { Appointment, Business, OutboxMessage, Professional, Service } from "./types";
import { addDays, formatDate, isoWeekday, isValidDate, isValidTime, minutesToTime, timeToMinutes, type Now } from "./dates";

export class DomainError extends Error {}

/** Envía (o simula) un mensaje y lo registra en la bandeja de salida. */
export type Notify = (msg: {
  business: Business;
  phone: string;
  kind: OutboxMessage["kind"];
  text: string;
  ref?: string;
}) => Promise<void>;

export interface Slot {
  date: string;
  start_time: string;
  end_time: string;
  professional: Professional;
}

export function getService(business: Business, serviceId: string): Service {
  const service = business.config.services.find((s) => s.id === serviceId);
  if (!service) throw new DomainError(`No existe el servicio "${serviceId}".`);
  return service;
}

export function getProfessional(business: Business, professionalId: string): Professional {
  const pro = business.config.professionals.find((p) => p.id === professionalId);
  if (!pro) throw new DomainError(`No existe el profesional "${professionalId}".`);
  return pro;
}

const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number) => aStart < bEnd && bStart < aEnd;

/**
 * Huecos libres para un servicio entre dos fechas. Tiene en cuenta el horario,
 * la duración del servicio, qué profesionales lo hacen, sus citas y la
 * antelación mínima. Si a la misma hora hay varios profesionales libres,
 * devuelve uno (el primero de la lista) salvo que se pida uno concreto.
 */
export async function findSlots(
  store: Store,
  business: Business,
  args: { serviceId: string; fromDate: string; toDate: string; professionalId?: string; period?: "mañana" | "tarde"; now: Now },
): Promise<Slot[]> {
  const { config } = business;
  const service = getService(business, args.serviceId);
  let pros = config.professionals.filter((p) => p.service_ids.includes(service.id));
  if (args.professionalId) {
    const pro = getProfessional(business, args.professionalId);
    if (!pro.service_ids.includes(service.id)) throw new DomainError(`${pro.name} no hace ${service.name}.`);
    pros = [pro];
  }
  if (!isValidDate(args.fromDate) || !isValidDate(args.toDate)) throw new DomainError("Fecha no válida (usa YYYY-MM-DD).");

  const from = args.fromDate < args.now.date ? args.now.date : args.fromDate;
  const lastBookable = addDays(args.now.date, config.booking_horizon_days);
  const to = args.toDate > lastBookable ? lastBookable : args.toDate;
  if (from > to) return [];

  const appointments = (await store.listAppointments(business.id, from, to)).filter((a) => a.status === "confirmada");
  const earliestToday = timeToMinutes(args.now.time) + config.min_notice_minutes;

  const slots: Slot[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    for (const opening of config.hours[isoWeekday(date) - 1] ?? []) {
      const close = timeToMinutes(opening.close);
      for (let t = timeToMinutes(opening.open); t + service.duration_min <= close; t += config.slot_minutes) {
        if (date === args.now.date && t < earliestToday) continue;
        if (args.period === "mañana" && t >= 14 * 60) continue;
        if (args.period === "tarde" && t < 14 * 60) continue;
        const end = t + service.duration_min;
        const free = pros.find(
          (p) =>
            !appointments.some(
              (a) =>
                a.professional_id === p.id &&
                a.date === date &&
                overlaps(t, end, timeToMinutes(a.start_time), timeToMinutes(a.end_time)),
            ),
        );
        if (free) slots.push({ date, start_time: minutesToTime(t), end_time: minutesToTime(end), professional: free });
      }
    }
  }
  return slots;
}

export async function bookAppointment(
  store: Store,
  business: Business,
  args: {
    serviceId: string;
    professionalId: string;
    date: string;
    time: string;
    customerName: string;
    phone: string;
    notes?: string | null;
    source: Appointment["source"];
    now: Now;
  },
): Promise<Appointment> {
  if (!isValidTime(args.time)) throw new DomainError("Hora no válida (usa HH:MM).");
  const service = getService(business, args.serviceId);
  const slots = await findSlots(store, business, {
    serviceId: args.serviceId,
    fromDate: args.date,
    toDate: args.date,
    professionalId: args.professionalId,
    now: args.now,
  });
  if (!slots.some((s) => s.start_time === args.time)) {
    throw new DomainError("Ese hueco no está disponible. Busca huecos de nuevo y ofrece otros.");
  }
  try {
    return await store.addAppointment({
      business_id: business.id,
      service_id: service.id,
      professional_id: args.professionalId,
      date: args.date,
      start_time: args.time,
      end_time: minutesToTime(timeToMinutes(args.time) + service.duration_min),
      customer_name: args.customerName.trim(),
      phone: args.phone,
      notes: args.notes?.trim() || null,
      status: "confirmada",
      source: args.source,
    });
  } catch (err) {
    if (err instanceof SlotTakenError) throw new DomainError("Ese hueco se acaba de ocupar. Busca huecos de nuevo.");
    throw err;
  }
}

/** Próximas citas confirmadas de un teléfono. */
export async function upcomingForPhone(store: Store, business: Business, phone: string, now: Now): Promise<Appointment[]> {
  return (await store.listAppointmentsByPhone(business.id, phone, now.date)).filter(
    (a) => a.status === "confirmada" && (a.date > now.date || a.start_time > now.time),
  );
}

/**
 * Cancela una cita. Si se pasa `phone`, solo puede cancelar el dueño de la
 * cita (así lo usa el asistente). Devuelve si se cancela con menos de 24 h.
 */
export async function cancelAppointment(
  store: Store,
  business: Business,
  args: { appointmentId: string; phone: string; now: Now },
): Promise<{ appointment: Appointment; lateCancellation: boolean }> {
  const appointment = (await upcomingForPhone(store, business, args.phone, args.now)).find((a) => a.id === args.appointmentId);
  if (!appointment) throw new DomainError("No encuentro esa cita entre las próximas citas de este teléfono.");
  await store.updateAppointmentStatus(appointment.id, "cancelada");
  const minutesUntil =
    (Date.parse(`${appointment.date}T${appointment.start_time}:00Z`) - Date.parse(`${args.now.date}T${args.now.time}:00Z`)) / 60000;
  return { appointment: { ...appointment, status: "cancelada" }, lateCancellation: minutesUntil < 24 * 60 };
}

export function describeAppointment(business: Business, a: Appointment): string {
  const service = business.config.services.find((s) => s.id === a.service_id)?.name ?? a.service_id;
  const pro = business.config.professionals.find((p) => p.id === a.professional_id)?.name ?? a.professional_id;
  return `${service} el ${formatDate(a.date)} a las ${a.start_time} con ${pro}`;
}

/** Envía un recordatorio a cada cita confirmada de un día (una sola vez por cita). */
export async function sendReminders(
  store: Store,
  notify: Notify,
  business: Business,
  args: { date: string; now: Now },
): Promise<{ sent: number }> {
  const appointments = (await store.listAppointments(business.id, args.date, args.date)).filter((a) => a.status === "confirmada");
  const already = await store.listOutbox(business.id, { limit: 500 });
  let sent = 0;
  for (const a of appointments) {
    if (already.some((o) => o.kind === "recordatorio" && o.ref === a.id)) continue;
    const firstName = a.customer_name.split(" ")[0];
    await notify({
      business,
      phone: a.phone,
      kind: "recordatorio",
      ref: a.id,
      text:
        `Hola ${firstName}, te recordamos tu cita de ${describeAppointment(business, a)} en ${business.name}. ` +
        `Si no puedes venir, responde a este mensaje y te ayudamos a cambiarla.`,
    });
    sent++;
  }
  return { sent };
}
