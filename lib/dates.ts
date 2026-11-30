// Utilidades de fecha. Todo se calcula en hora de Madrid y las fechas se
// manejan como texto "YYYY-MM-DD" para evitar líos de zonas horarias.

export const TIME_ZONE = "Europe/Madrid";

export interface Now {
  /** "YYYY-MM-DD" en Madrid */
  date: string;
  /** "HH:MM" en Madrid */
  time: string;
  /** Instante real, para timestamps */
  iso: string;
}

export function nowInMadrid(at: Date = new Date()): Now {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
    iso: at.toISOString(),
  };
}

function toUtcNoon(date: string): Date {
  return new Date(`${date}T12:00:00Z`);
}

export function addDays(date: string, days: number): string {
  const d = toUtcNoon(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 1 = lunes ... 7 = domingo */
export function isoWeekday(date: string): number {
  const day = toUtcNoon(date).getUTCDay();
  return day === 0 ? 7 : day;
}

const WEEKDAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

export function weekdayName(weekday: number): string {
  return WEEKDAYS[weekday - 1] ?? "?";
}

/** "martes 3 de diciembre" */
export function formatDate(date: string): string {
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
  })
    .format(toUtcNoon(date))
    .replace(",", "");
}

export function isValidDate(date: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(toUtcNoon(date).getTime())
    && toUtcNoon(date).toISOString().slice(0, 10) === date;
}

/** Deja solo los dígitos: "+34 600 11 12 22" -> "34600111222" */
export function normalizePhone(phone: string): string {
  return phone.replace(/\D/g, "");
}

/** "09:30" -> 570 */
export function timeToMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

/** 570 -> "09:30" */
export function minutesToTime(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function isValidTime(time: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}
