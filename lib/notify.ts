import type { Notify } from "./domain";
import type { Store } from "./store/types";
import { sendTemplate, sendText, whatsappConfigured } from "./whatsapp";

/**
 * Mensajes que envía el negocio por iniciativa propia (recordatorios). Se
 * guardan siempre en la bandeja de salida; sin WhatsApp quedan "simulados".
 */
export function makeNotify(store: Store): Notify {
  return async ({ business, phone, kind, text, ref }) => {
    const row = await store.addOutbox({
      business_id: business.id, phone, kind, text, ref: ref ?? null, status: "pendiente", error: null,
    });
    if (!whatsappConfigured() || !business.whatsapp_phone_number_id) {
      await store.updateOutbox(row.id, { status: "simulado" });
      return;
    }
    try {
      const template = process.env.WHATSAPP_NOTIFY_TEMPLATE;
      if (template) {
        await sendTemplate(business.whatsapp_phone_number_id, phone, template, process.env.WHATSAPP_TEMPLATE_LANG || "es", text);
      } else {
        await sendText(business.whatsapp_phone_number_id, phone, text);
      }
      await store.updateOutbox(row.id, { status: "enviado" });
    } catch (err) {
      await store.updateOutbox(row.id, { status: "error", error: String(err).slice(0, 500) });
    }
  };
}
