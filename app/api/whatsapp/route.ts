import { after, NextResponse } from "next/server";
import { getStore } from "@/lib/store";
import { handleIncomingMessage } from "@/lib/agent/run";
import { parseWebhook, sendText, verifySignature, type IncomingMessage } from "@/lib/whatsapp";

// Webhook de la WhatsApp Cloud API.
// GET: Meta lo llama una vez para verificar la URL.
// POST: Meta envía aquí cada mensaje recibido.

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const token = process.env.WHATSAPP_VERIFY_TOKEN;
  if (token && params.get("hub.mode") === "subscribe" && params.get("hub.verify_token") === token) {
    return new Response(params.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

// Meta reintenta si no respondemos rápido: recordamos los IDs ya procesados.
const seen = new Set<string>();
function alreadySeen(id: string): boolean {
  if (seen.has(id)) return true;
  seen.add(id);
  if (seen.size > 2000) seen.delete(seen.values().next().value as string);
  return false;
}

async function processMessage(m: IncomingMessage) {
  const store = getStore();
  const business = await store.getBusinessByWhatsappNumber(m.phoneNumberId);
  if (!business) {
    console.warn(`[whatsapp] número ${m.phoneNumberId} no asociado a ningún negocio`);
    return;
  }
  if (m.text === null) {
    await sendText(m.phoneNumberId, m.from, "De momento solo puedo leer mensajes de texto. ¿Me lo escribes, por favor?");
    return;
  }
  const { reply } = await handleIncomingMessage(
    { store },
    { business, phone: m.from, contactName: m.contactName, text: m.text },
  );
  if (reply) await sendText(m.phoneNumberId, m.from, reply);
}

export async function POST(request: Request) {
  const raw = await request.text();
  const secret = process.env.WHATSAPP_APP_SECRET;
  if (secret) {
    if (!verifySignature(raw, request.headers.get("x-hub-signature-256"), secret)) {
      return new Response("Invalid signature", { status: 401 });
    }
  } else if (process.env.NODE_ENV === "production") {
    return new Response("WHATSAPP_APP_SECRET not configured", { status: 500 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }

  const messages = parseWebhook(body).filter((m) => !alreadySeen(m.id));
  // Respondemos 200 enseguida y procesamos después (el modelo tarda unos segundos).
  after(async () => {
    for (const m of messages) {
      try {
        await processMessage(m);
      } catch (err) {
        console.error("[whatsapp] error procesando mensaje", err);
      }
    }
  });
  return NextResponse.json({ ok: true });
}
