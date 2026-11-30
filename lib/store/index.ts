import { MemoryStore } from "./memory";
import { SupabaseStore } from "./supabase";
import { DEMO_BUSINESS_ID } from "./seed";
import type { Store } from "./types";

export type { Store } from "./types";

// Un único store por proceso (en desarrollo Next recarga módulos, así que lo
// guardamos en globalThis para no perder los datos en memoria).
const g = globalThis as unknown as { __store?: Store };

export function getStore(): Store {
  if (!g.__store) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    g.__store = url && key ? new SupabaseStore(url, key) : new MemoryStore();
  }
  return g.__store;
}

/** Reinicia los datos de ejemplo (solo en modo demo). */
export function resetDemoData(): void {
  if (usingDemoData()) g.__store = new MemoryStore();
}

export function usingDemoData(): boolean {
  return !(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

/** Negocio que gestiona el panel. Sin Supabase, el de la demo. */
export function panelBusinessId(): string {
  return process.env.BUSINESS_ID || DEMO_BUSINESS_ID;
}
