import { createHmac, timingSafeEqual } from "node:crypto";

// Integración con la WhatsApp Cloud API de Meta.
// Docs: https://developers.facebook.com/docs/whatsapp/cloud-api

const API_VERSION = () => process.env.WHATSAPP_API_VERSION || "v23.0";

export function whatsappConfigured(): boolean {
  return !!process.env.WHATSAPP_ACCESS_TOKEN;
}

/**
 * Comprueba que la petición viene de Meta (cabecera X-Hub-Signature-256,
 * HMAC-SHA256 del cuerpo con el App Secret).
 */
export function verifySignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const given = header.slice("sha256=".length);
  if (given.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(given, "hex"), Buffer.from(expected, "hex"));
}

export interface IncomingMessage {
  /** ID del mensaje (para no procesarlo dos veces si Meta reintenta) */
  id: string;
  phoneNumberId: string;
  from: string;
  contactName: string | null;
  /** null si no es un mensaje de texto (audio, foto...) */
  text: string | null;
}

/** Extrae los mensajes entrantes del webhook (ignora estados de entrega). */
export function parseWebhook(body: unknown): IncomingMessage[] {
  const out: IncomingMessage[] = [];
  const entries = (body as { entry?: unknown[] })?.entry ?? [];
  for (const entry of entries as { changes?: { value?: Record<string, unknown> }[] }[]) {
    for (const change of entry.changes ?? []) {
      const value = change.value as {
        metadata?: { phone_number_id?: string };
        contacts?: { wa_id?: string; profile?: { name?: string } }[];
        messages?: { id: string; from: string; type: string; text?: { body?: string } }[];
      };
      const phoneNumberId = value?.metadata?.phone_number_id;
      if (!phoneNumberId) continue;
      for (const m of value.messages ?? []) {
        const contact = value.contacts?.find((c) => c.wa_id === m.from) ?? value.contacts?.[0];
        out.push({
          id: m.id,
          phoneNumberId,
          from: m.from,
          contactName: contact?.profile?.name ?? null,
          text: m.type === "text" ? (m.text?.body ?? "") : null,
        });
      }
    }
  }
  return out;
}

async function post(phoneNumberId: string, payload: Record<string, unknown>): Promise<void> {
  const res = await fetch(`https://graph.facebook.com/${API_VERSION()}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ messaging_product: "whatsapp", ...payload }),
  });
  if (!res.ok) throw new Error(`WhatsApp ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

/** Mensaje de texto libre: solo vale dentro de las 24 h desde el último mensaje del cliente. */
export function sendText(phoneNumberId: string, to: string, text: string) {
  return post(phoneNumberId, { to, type: "text", text: { body: text, preview_url: false } });
}

/**
 * Mensaje de plantilla aprobada por Meta: necesario para escribir primero al
 * cliente (avisos de cancelación, lista de espera). La plantilla debe tener
 * un único parámetro {{1}} en el cuerpo donde va el texto del aviso.
 */
export function sendTemplate(phoneNumberId: string, to: string, template: string, language: string, text: string) {
  return post(phoneNumberId, {
    to,
    type: "template",
    template: {
      name: template,
      language: { code: language },
      components: [{ type: "body", parameters: [{ type: "text", text }] }],
    },
  });
}
