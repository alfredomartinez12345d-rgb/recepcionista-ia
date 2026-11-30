import { describe, expect, it } from "vitest";
import { MemoryStore } from "../lib/store/memory";
import { DEMO_BUSINESS_ID, DEMO_CLIENT, demoBusiness } from "../lib/store/seed";
import { bookAppointment, cancelAppointment, DomainError, findSlots, sendReminders, upcomingForPhone, type Notify } from "../lib/domain";
import type { Now } from "../lib/dates";

// Martes 1 de diciembre de 2026, 9:00 en Madrid.
const NOW: Now = { date: "2026-12-01", time: "09:00", iso: "2026-12-01T08:00:00.000Z" };
const b = demoBusiness;

const book = (store: MemoryStore, over: Partial<Parameters<typeof bookAppointment>[2]> = {}) =>
  bookAppointment(store, b, {
    serviceId: "sesion", professionalId: "laura", date: "2026-12-02", time: "10:00",
    customerName: "Ana García", phone: "34611111111", source: "asistente", now: NOW, ...over,
  });

describe("huecos libres", () => {
  it("respeta horario, duración y paso de 15 minutos", async () => {
    const store = new MemoryStore({ now: NOW, empty: true });
    const slots = await findSlots(store, b, { serviceId: "sesion", fromDate: "2026-12-02", toDate: "2026-12-02", professionalId: "laura", now: NOW });
    const times = slots.map((s) => s.start_time);
    expect(times[0]).toBe("09:00");
    expect(times[1]).toBe("09:15");
    expect(times).toContain("13:15"); // 13:15 + 45 min = 14:00, justo al cierre
    expect(times).not.toContain("13:30");
    expect(times).not.toContain("15:00"); // cerrado a mediodía
    expect(times.at(-1)).toBe("20:15");
  });

  it("no da huecos en domingo ni con menos de 2 horas de antelación", async () => {
    const store = new MemoryStore({ now: NOW, empty: true });
    const sunday = await findSlots(store, b, { serviceId: "sesion", fromDate: "2026-12-06", toDate: "2026-12-06", now: NOW });
    expect(sunday).toHaveLength(0);
    const today = await findSlots(store, b, { serviceId: "sesion", fromDate: NOW.date, toDate: NOW.date, now: NOW });
    expect(today[0].start_time).toBe("11:00");
  });

  it("filtra por franja", async () => {
    const store = new MemoryStore({ now: NOW, empty: true });
    const tarde = await findSlots(store, b, { serviceId: "sesion", fromDate: "2026-12-02", toDate: "2026-12-02", period: "tarde", now: NOW });
    expect(tarde.every((s) => s.start_time >= "14:00")).toBe(true);
  });

  it("solo ofrece profesionales que hacen el servicio", async () => {
    const store = new MemoryStore({ now: NOW, empty: true });
    const slots = await findSlots(store, b, { serviceId: "suelo-pelvico", fromDate: "2026-12-02", toDate: "2026-12-02", now: NOW });
    expect(new Set(slots.map((s) => s.professional.id))).toEqual(new Set(["marta"]));
    await expect(
      findSlots(store, b, { serviceId: "suelo-pelvico", fromDate: "2026-12-02", toDate: "2026-12-02", professionalId: "carlos", now: NOW }),
    ).rejects.toThrow(/no hace/);
  });

  it("no ofrece huecos más allá del plazo de reserva", async () => {
    const store = new MemoryStore({ now: NOW, empty: true });
    const far = await findSlots(store, b, { serviceId: "sesion", fromDate: "2027-02-01", toDate: "2027-02-05", now: NOW });
    expect(far).toHaveLength(0);
  });
});

describe("reservar", () => {
  it("reserva y quita el hueco y los que se solapan", async () => {
    const store = new MemoryStore({ now: NOW, empty: true });
    const a = await book(store);
    expect(a).toMatchObject({ start_time: "10:00", end_time: "10:45", status: "confirmada" });
    const slots = await findSlots(store, b, { serviceId: "sesion", fromDate: "2026-12-02", toDate: "2026-12-02", professionalId: "laura", now: NOW });
    const times = slots.map((s) => s.start_time);
    expect(times).not.toContain("09:30"); // 9:30-10:15 se solaparía
    expect(times).not.toContain("10:30");
    expect(times).toContain("09:15"); // 9:15-10:00 acaba justo a tiempo
    expect(times).toContain("10:45");
  });

  it("no deja reservar dos veces el mismo hueco", async () => {
    const store = new MemoryStore({ now: NOW, empty: true });
    await book(store);
    await expect(book(store, { phone: "34622222222", time: "10:30" })).rejects.toThrow(DomainError);
  });

  it("otro profesional sí puede tener cita a la misma hora", async () => {
    const store = new MemoryStore({ now: NOW, empty: true });
    await book(store);
    await expect(book(store, { professionalId: "carlos" })).resolves.toBeDefined();
  });

  it("rechaza horas fuera de horario o mal escritas", async () => {
    const store = new MemoryStore({ now: NOW, empty: true });
    await expect(book(store, { time: "15:00" })).rejects.toThrow(/no está disponible/);
    await expect(book(store, { time: "10:07" })).rejects.toThrow(/no está disponible/);
    await expect(book(store, { time: "25:00" })).rejects.toThrow(/Hora no válida/);
  });
});

describe("cancelar", () => {
  it("solo el dueño de la cita puede cancelarla y avisa si es con menos de 24 h", async () => {
    const store = new MemoryStore({ now: NOW, empty: true });
    const a = await book(store);
    await expect(cancelAppointment(store, b, { appointmentId: a.id, phone: "34699999999", now: NOW })).rejects.toThrow(/No encuentro/);
    const res = await cancelAppointment(store, b, { appointmentId: a.id, phone: "34611111111", now: NOW });
    expect(res.lateCancellation).toBe(false); // mañana a las 10:00 son 25 horas
    expect(await upcomingForPhone(store, b, "34611111111", NOW)).toHaveLength(0);

    const late = await book(store, { date: NOW.date, time: "12:00" });
    const res2 = await cancelAppointment(store, b, { appointmentId: late.id, phone: "34611111111", now: NOW });
    expect(res2.lateCancellation).toBe(true);
  });
});

describe("datos de la demo", () => {
  it("la agenda de ejemplo no tiene citas solapadas e incluye la de la clienta de ejemplo", async () => {
    const store = new MemoryStore({ now: NOW });
    const all = (await store.listAppointments(DEMO_BUSINESS_ID, NOW.date, "2026-12-10")).filter((a) => a.status === "confirmada");
    expect(all.length).toBeGreaterThan(20);
    for (const x of all) {
      const clash = all.some(
        (y) => y !== x && y.professional_id === x.professional_id && y.date === x.date && y.start_time < x.end_time && x.start_time < y.end_time,
      );
      expect(clash).toBe(false);
    }
    expect(await upcomingForPhone(store, b, DEMO_CLIENT.phone, NOW)).toHaveLength(1);
  });
});

describe("recordatorios", () => {
  it("envía uno por cita y no repite", async () => {
    const store = new MemoryStore({ now: NOW, empty: true });
    await book(store);
    await book(store, { professionalId: "carlos", phone: "34622222222", customerName: "Luis Pérez" });
    const sent: string[] = [];
    const notify: Notify = async (m) => {
      sent.push(m.text);
      await store.addOutbox({ business_id: m.business.id, phone: m.phone, kind: m.kind, text: m.text, ref: m.ref ?? null, status: "simulado", error: null });
    };
    expect((await sendReminders(store, notify, b, { date: "2026-12-02", now: NOW })).sent).toBe(2);
    expect((await sendReminders(store, notify, b, { date: "2026-12-02", now: NOW })).sent).toBe(0);
    expect(sent[0]).toContain("Hola Ana");
    expect(sent[0]).toContain("miércoles 2 de diciembre a las 10:00 con Laura");
  });
});
