import type { Appointment, Business } from "../types";
import { addDays, isoWeekday, minutesToTime, timeToMinutes, type Now } from "../dates";

// Negocio de ejemplo para la demo. Todo es inventado.

export const DEMO_BUSINESS_ID = "00000000-0000-0000-0000-0000000000f1";

export const demoBusiness: Business = {
  id: DEMO_BUSINESS_ID,
  name: "Fisio Ejemplo",
  kind: "clínica de fisioterapia",
  whatsapp_phone_number_id: null,
  info: `Dirección: Calle de Ejemplo 10, Majadahonda (a 5 minutos andando del centro). Hay parking público gratuito en la calle de al lado.
Pago: tarjeta, Bizum o efectivo, al terminar la sesión.
Bonos: 5 sesiones de fisioterapia por 200 € (válidos 6 meses).
Seguros: no trabajamos con aseguradoras, pero damos factura para que el paciente pida el reembolso a su seguro si su póliza lo cubre.
Cancelaciones: se pueden cancelar o cambiar las citas sin coste hasta 24 horas antes. Si no se avisa, se cobra la sesión.
Qué traer: ropa cómoda y, si los hay, informes médicos o pruebas (resonancias, radiografías).
Primera vez: la primera cita es siempre una valoración, en la que el fisioterapeuta evalúa el caso y ya empieza el tratamiento.
No hacemos tratamientos a domicilio.`,
  config: {
    hours: [
      [{ open: "09:00", close: "14:00" }, { open: "16:00", close: "21:00" }], // lunes
      [{ open: "09:00", close: "14:00" }, { open: "16:00", close: "21:00" }],
      [{ open: "09:00", close: "14:00" }, { open: "16:00", close: "21:00" }],
      [{ open: "09:00", close: "14:00" }, { open: "16:00", close: "21:00" }],
      [{ open: "09:00", close: "14:00" }, { open: "16:00", close: "20:00" }], // viernes
      [{ open: "10:00", close: "14:00" }], // sábado
      [], // domingo
    ],
    slot_minutes: 15,
    min_notice_minutes: 120,
    booking_horizon_days: 21,
    services: [
      { id: "valoracion", name: "Primera valoración", duration_min: 60, price_eur: 50, description: "Primera visita: evaluación del caso y primera sesión de tratamiento." },
      { id: "sesion", name: "Sesión de fisioterapia", duration_min: 45, price_eur: 45, description: "Tratamiento para pacientes que ya han hecho la valoración." },
      { id: "deportiva", name: "Fisioterapia deportiva", duration_min: 45, price_eur: 50, description: "Lesiones deportivas, sobrecargas y readaptación." },
      { id: "suelo-pelvico", name: "Suelo pélvico", duration_min: 60, price_eur: 55, description: "Fisioterapia de suelo pélvico, embarazo y posparto." },
      { id: "masaje", name: "Masaje descontracturante", duration_min: 45, price_eur: 40, description: "Masaje para contracturas y tensión muscular." },
      { id: "pilates", name: "Pilates terapéutico individual", duration_min: 50, price_eur: 40, description: "Ejercicio guiado individual para espalda y postura." },
    ],
    professionals: [
      { id: "laura", name: "Laura", service_ids: ["valoracion", "sesion", "deportiva", "masaje", "pilates"] },
      { id: "carlos", name: "Carlos", service_ids: ["valoracion", "sesion", "deportiva", "masaje"] },
      { id: "marta", name: "Marta", service_ids: ["valoracion", "sesion", "suelo-pelvico", "pilates"] },
    ],
  },
};

/** Clienta de ejemplo que ya tiene una cita (para probar "mis citas"). */
export const DEMO_CLIENT = { phone: "34600000101", name: "Sofía Ruiz" };

const FAKE_NAMES = ["Pablo M.", "Lucía G.", "Javier R.", "Elena S.", "Andrés P.", "Carmen L.", "Diego F.", "Nuria B."];

/**
 * Citas de ejemplo para que la agenda parezca la de una clínica real:
 * ocupa más o menos la mitad de los huecos de los próximos días.
 */
export function demoAppointments(now: Now): Appointment[] {
  const out: Appointment[] = [];
  const { hours, professionals } = demoBusiness.config;
  let n = 0;
  for (let d = 0; d < 7; d++) {
    const date = addDays(now.date, d);
    const slots = hours[isoWeekday(date) - 1];
    professionals.forEach((pro, p) => {
      for (const slot of slots) {
        for (let t = timeToMinutes(slot.open); t + 45 <= timeToMinutes(slot.close); t += 60) {
          if ((t / 60 + d + p) % 2 !== 0) continue; // una de cada dos horas ocupada
          if (d === 0 && minutesToTime(t) <= now.time) continue;
          n++;
          out.push({
            id: `demo-${n}`,
            business_id: DEMO_BUSINESS_ID,
            service_id: pro.service_ids[n % pro.service_ids.length] === "valoracion" ? "sesion" : pro.service_ids[n % pro.service_ids.length],
            professional_id: pro.id,
            date,
            start_time: minutesToTime(t),
            end_time: minutesToTime(t + 45),
            customer_name: FAKE_NAMES[n % FAKE_NAMES.length],
            phone: `34600000${String(200 + (n % 50)).padStart(3, "0")}`,
            notes: null,
            status: "confirmada",
            source: "panel",
            created_at: now.iso,
          });
        }
      }
    });
  }
  // La cita de la clienta de ejemplo: dentro de 2 días hábiles, por la tarde.
  let day = addDays(now.date, 2);
  while (isoWeekday(day) >= 6) day = addDays(day, 1);
  const clash = out.findIndex((a) => a.date === day && a.professional_id === "carlos" && a.start_time === "17:00");
  if (clash >= 0) out.splice(clash, 1);
  out.push({
    id: "demo-sofia",
    business_id: DEMO_BUSINESS_ID,
    service_id: "sesion",
    professional_id: "carlos",
    date: day,
    start_time: "17:00",
    end_time: "17:45",
    customer_name: DEMO_CLIENT.name,
    phone: DEMO_CLIENT.phone,
    notes: null,
    status: "confirmada",
    source: "asistente",
    created_at: now.iso,
  });
  return out;
}
