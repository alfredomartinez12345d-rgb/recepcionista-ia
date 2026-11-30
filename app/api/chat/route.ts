import { NextResponse } from "next/server";
import { z } from "zod";
import { getStore, panelBusinessId } from "@/lib/store";
import { handleIncomingMessage, visibleMessages } from "@/lib/agent/run";
import { normalizePhone } from "@/lib/dates";

// Simulador: hace lo mismo que el webhook de WhatsApp, desde el navegador.
// Protegido por proxy.ts igual que el panel.

const Body = z.object({
  phone: z.string(),
  name: z.string().max(80).optional(),
  text: z.string().min(1).max(2000),
});

export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Petición no válida" }, { status: 400 });
  const phone = normalizePhone(parsed.data.phone);
  if (phone.length < 8) return NextResponse.json({ error: "Teléfono no válido" }, { status: 400 });
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) {
    return NextResponse.json({ error: "Falta ANTHROPIC_API_KEY en .env.local" }, { status: 503 });
  }

  const store = getStore();
  const business = await store.getBusiness(panelBusinessId());
  if (!business) return NextResponse.json({ error: "Negocio no encontrado (revisa BUSINESS_ID)" }, { status: 500 });

  const result = await handleIncomingMessage(
    { store },
    { business, phone, contactName: parsed.data.name || null, text: parsed.data.text },
  );
  return NextResponse.json(result);
}

/** Conversación visible y mensajes enviados por el negocio a un teléfono. */
export async function GET(request: Request) {
  const phone = normalizePhone(new URL(request.url).searchParams.get("phone") ?? "");
  const store = getStore();
  const businessId = panelBusinessId();
  const [conv, outbox] = await Promise.all([
    store.getLatestConversation(businessId, phone),
    store.listOutbox(businessId, { phone, limit: 20 }),
  ]);
  return NextResponse.json({
    messages: conv ? visibleMessages(conv) : [],
    needsHuman: conv?.needs_human ?? false,
    notices: outbox
      .filter((o) => o.kind !== "respuesta")
      .reverse()
      .map((o) => ({ id: o.id, text: o.text })),
  });
}
