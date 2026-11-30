# Recepcionista IA

Asistente de WhatsApp con IA para negocios con citas (fisioterapia, estética, peluquerías, clínicas…). Responde a los clientes a cualquier hora, da y cambia citas con la agenda real y pasa al equipo lo que no debe resolver solo.

**Incluye:**
- **El asistente.** Responde dudas (precios, horarios, servicios), busca huecos libres, reserva, cambia y cancela citas, y pasa las quejas, pagos y urgencias a una persona.
- **El panel del negocio.** Muestra la agenda por días (las citas que reserva el asistente aparecen resaltadas), envía recordatorios de cita con un botón y recoge las conversaciones que necesitan respuesta del equipo.
- **El chat de prueba.** Una pantalla igual que WhatsApp, pensada para el móvil, con mensajes de ejemplo de un toque. Es la que se enseña en las visitas comerciales.

## Probar la demo

Requisitos: Node.js 20 o superior y una clave de API de Anthropic (console.anthropic.com).

```bash
npm install
```

```bash
cp .env.example .env.local
```

Pon tu `ANTHROPIC_API_KEY` en `.env.local` y arranca:

```bash
npm run dev
```

Abre http://localhost:3000. Sin Supabase funciona en **modo demo**: una clínica de fisioterapia inventada («Fisio Ejemplo») con su agenda medio llena.

**Guion para enseñarlo en 2 minutos:**
1. En el **chat**, pulsa «Me duele la espalda… ¿Tenéis hueco mañana por la tarde?». El asistente ofrece huecos reales.
2. Elige uno y da tu nombre. Ve a **Agenda → Mañana**: la cita aparece resaltada como «Asistente».
3. Pregunta «¿Trabajáis con Sanitas?»: responde con la información del negocio, sin inventar.
4. Cambia a «Sofía Ruiz (ya tiene cita)» y escribe «Necesito cambiar mi cita».
5. Escribe «Quiero hablar con alguien»: la conversación pasa al panel para que la responda el equipo.
6. En la agenda, pulsa «Enviar recordatorios de este día». Si entras como Sofía el día de su cita, verás el recordatorio.

«Reiniciar demo», en el panel, deja todo como al principio.

## Configurar un cliente nuevo

Cada negocio es un registro con su configuración: tipo de negocio, información (dirección, pagos, normas…), horario por día, servicios (duración y precio), profesionales (qué servicios hace cada uno) y reglas de reserva (antelación mínima, días vista).

- **Demo:** edita `lib/store/seed.ts`.
- **Supabase:** copia el `insert` de `supabase/seed.sql`, cambia los datos y ejecútalo.

No hace falta tocar el código del asistente.

## Datos reales (Supabase)

1. Crea un proyecto en supabase.com (elige una región de la UE).
2. En el **SQL Editor**, ejecuta `supabase/migrations/0001_init.sql` y después tu `insert` del negocio.
3. En `.env.local`, pon `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` y `BUSINESS_ID`.

La base de datos impide citas solapadas del mismo profesional, aunque dos clientes reserven a la vez.

## Conectar WhatsApp (Meta)

Igual que en cualquier integración con la WhatsApp Cloud API:
1. Crea una app *Business* en developers.facebook.com y añade WhatsApp.
2. Guarda el *Phone number ID* en la columna `whatsapp_phone_number_id` del negocio.
3. Rellena las variables `WHATSAPP_*`.
4. Configura el webhook en `https://tu-dominio/api/whatsapp`.

Para los recordatorios, Meta exige una plantilla aprobada (tipo *Utility*, con cuerpo `{{1}}`). Para usar el número real del negocio, Meta pide verificarlo.

## Costes

Cada mensaje de un cliente supone 2–3 llamadas al modelo. Por defecto se usa Claude Opus 5.5, el más capaz. Para un negocio real, prueba `ANTHROPIC_MODEL=claude-haiku-5-5`: suele bastar para esta tarea y cuesta una pequeña fracción. Pon un límite de gasto en console.anthropic.com.

## RGPD

En una clínica hay **datos de salud**, que son una categoría especial (art. 9 RGPD). Por eso el asistente solo pide un motivo breve y no guarda detalles médicos. Antes de instalarlo en un cliente:
- Firma un contrato de encargado del tratamiento.
- Aloja los datos en la UE.
- Informa en la política de privacidad del negocio de que un asistente automático atiende el WhatsApp.

## Código

```
app/                Agenda (page.tsx), chat de prueba (chat/), API (api/chat, api/whatsapp)
lib/agent/          Asistente: instrucciones, herramientas y bucle con Claude
lib/domain.ts       Reglas de citas: huecos libres, reservar, cancelar, recordatorios
lib/store/          Datos: demo en memoria o Supabase
supabase/           Esquema SQL y negocio de ejemplo
tests/              npm test
```

Las reglas (horario, solapes, antelación, quién puede ver o cancelar cada cita) las comprueba el código, no la IA.
