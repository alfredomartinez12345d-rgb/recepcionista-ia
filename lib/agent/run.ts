import Anthropic from "@anthropic-ai/sdk";
import type { Store } from "../store/types";
import type { Business, Conversation } from "../types";
import { formatDate, nowInMadrid, type Now } from "../dates";
import { buildSystemPrompt } from "./prompt";
import { runTool, toolDefinitions, type ToolContext } from "./tools";

type MessageParam = Anthropic.Beta.BetaMessageParam;
type CreateParams = Anthropic.Beta.MessageCreateParamsNonStreaming;
export type CreateMessage = (params: CreateParams) => Promise<Anthropic.Beta.BetaMessage>;

export const DEFAULT_MODEL = "claude-opus-5-5";
/** Pasado este tiempo sin mensajes, empieza una conversación nueva. */
const CONVERSATION_TTL_MS = 24 * 60 * 60 * 1000;
/** Máximo de llamadas al modelo por mensaje recibido. */
const MAX_STEPS = 8;

export const HANDOFF_REPLY =
  "Ahora mismo no puedo resolverlo yo. Le he pasado tu mensaje al equipo y te responderán por este chat lo antes posible.";

// Modelos que aceptan `fallbacks: "default"`: si el filtro de seguridad
// rechaza una petición legítima, la API la repite con otro modelo.
const SERVER_FALLBACK_MODELS = new Set([
  "claude-opus-5-5",
  "claude-opus-5",
  "claude-sonnet-5-5",
  "claude-fable-5-2",
  "claude-fable-5-1",
]);

let sdkClient: Anthropic | null = null;
const defaultCreate: CreateMessage = (params) => {
  sdkClient ??= new Anthropic();
  return sdkClient.beta.messages.create(params);
};

export interface AgentDeps {
  store: Store;
  createMessage?: CreateMessage;
  now?: Now;
  model?: string;
}

export interface IncomingText {
  business: Business;
  phone: string;
  contactName: string | null;
  text: string;
}

export interface AgentResult {
  /** Texto a enviar, o null si la conversación está en manos del equipo. */
  reply: string | null;
  conversationId: string;
}

// Procesa los mensajes de un mismo teléfono de uno en uno, para que dos
// mensajes seguidos no pisen la conversación. Vale para un solo servidor.
const queues = new Map<string, Promise<unknown>>();
function serialize<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = queues.get(key) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  queues.set(key, next);
  void next.finally(() => {
    if (queues.get(key) === next) queues.delete(key);
  }).catch(() => {});
  return next;
}

export function handleIncomingMessage(deps: AgentDeps, msg: IncomingText): Promise<AgentResult> {
  return serialize(`${msg.business.id}:${msg.phone}`, () => handle(deps, msg));
}

async function getOrStartConversation(store: Store, msg: IncomingText, now: Now): Promise<Conversation> {
  const latest = await store.getLatestConversation(msg.business.id, msg.phone);
  const fresh = latest && Date.parse(now.iso) - Date.parse(latest.last_message_at) < CONVERSATION_TTL_MS;
  // Una conversación pendiente del equipo sigue abierta aunque pase el plazo.
  if (latest && (fresh || latest.needs_human)) return latest;
  return store.createConversation({
    business_id: msg.business.id,
    phone: msg.phone,
    contact_name: msg.contactName,
    messages: [],
    needs_human: false,
    handoff_reason: null,
    started_at: now.iso,
    last_message_at: now.iso,
  });
}

/** Contexto que acompaña a cada mensaje: fecha, nombre y avisos recientes. */
async function contextBlock(store: Store, msg: IncomingText, conv: Conversation, now: Now): Promise<string> {
  const since = conv.messages.length
    ? conv.last_message_at
    : new Date(Date.parse(now.iso) - 7 * 24 * 60 * 60 * 1000).toISOString();
  const notices = (await store.listOutbox(msg.business.id, { phone: msg.phone, since, limit: 10 }))
    .filter((n) => n.kind !== "respuesta")
    .slice(0, 5);
  const lines = [
    `Fecha y hora: ${formatDate(now.date)} (${now.date}), ${now.time}, hora de Madrid.`,
    msg.contactName ? `Nombre de perfil de WhatsApp: ${msg.contactName}` : null,
    ...(notices.length
      ? ["Mensajes que el negocio ha enviado a este número recientemente:", ...notices.reverse().map((n) => `- ${n.text}`)]
      : []),
  ].filter(Boolean);
  return `<contexto>\n${lines.join("\n")}\n</contexto>`;
}

function textOf(message: Anthropic.Beta.BetaMessage): string {
  return message.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text.trim())
    .filter(Boolean)
    .join("\n\n");
}

async function handle(deps: AgentDeps, msg: IncomingText): Promise<AgentResult> {
  const { store } = deps;
  const now = deps.now ?? nowInMadrid();
  const model = deps.model ?? process.env.ANTHROPIC_MODEL ?? DEFAULT_MODEL;
  const createMessage = deps.createMessage ?? defaultCreate;

  const conv = await getOrStartConversation(store, msg, now);
  const userTurn: MessageParam = {
    role: "user",
    content: [
      { type: "text", text: await contextBlock(store, msg, conv, now) },
      { type: "text", text: msg.text },
    ],
  };
  // La transcripción solo crece por el final: no se reescribe nada anterior.
  // Así la caché de prompts funciona y el razonamiento previo sigue siendo válido.
  const added: MessageParam[] = [userTurn];
  const save = (patch: Partial<Conversation> = {}) =>
    store.updateConversation(conv.id, {
      messages: [...conv.messages, ...added],
      last_message_at: now.iso,
      contact_name: msg.contactName ?? conv.contact_name,
      ...patch,
    });

  if (conv.needs_human) {
    await save();
    return { reply: null, conversationId: conv.id };
  }

  const ctx: ToolContext = { store, business: msg.business, phone: msg.phone, conversationId: conv.id, now };
  const system = buildSystemPrompt(msg.business);
  let reply: string | null = null;

  try {
    for (let step = 0; step < MAX_STEPS && reply === null; step++) {
      const response = await createMessage({
        model,
        max_tokens: 16000,
        system: [{ type: "text", text: system }],
        tools: toolDefinitions,
        messages: [...(conv.messages as MessageParam[]), ...added],
        // Caché automática del prefijo (instrucciones + historial).
        cache_control: { type: "ephemeral" },
        thinking: { type: "adaptive" },
        output_config: { effort: "medium" },
        ...(SERVER_FALLBACK_MODELS.has(model)
          ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
          : {}),
      });
      added.push({ role: "assistant", content: response.content });

      if (response.stop_reason === "refusal") {
        await save({ needs_human: true, handoff_reason: "El asistente no pudo responder a este mensaje." });
        return { reply: HANDOFF_REPLY, conversationId: conv.id };
      }

      const toolUses = response.content.filter(
        (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use",
      );
      if (response.stop_reason === "tool_use" && toolUses.length > 0) {
        const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
        for (const use of toolUses) {
          const { content, isError } = await runTool(use.name, use.input, ctx);
          results.push({ type: "tool_result", tool_use_id: use.id, content, is_error: isError });
        }
        added.push({ role: "user", content: results });
        continue;
      }

      reply = textOf(response) || HANDOFF_REPLY;
    }
  } catch (err) {
    console.error("[agent] error llamando al modelo", err);
    await save({ needs_human: true, handoff_reason: "Error técnico del asistente." });
    return { reply: HANDOFF_REPLY, conversationId: conv.id };
  }

  if (reply === null) {
    await save({ needs_human: true, handoff_reason: "El asistente no terminó de resolver la consulta." });
    return { reply: HANDOFF_REPLY, conversationId: conv.id };
  }

  // pasar_a_humano puede haber marcado la conversación durante este turno;
  // `save` solo actualiza los campos que le pasamos, así que no lo pisa.
  await save();
  return { reply, conversationId: conv.id };
}

/** Mensajes visibles (texto) de una conversación, para el panel y el simulador. */
export function visibleMessages(conv: Conversation): { role: "user" | "assistant"; text: string }[] {
  const out: { role: "user" | "assistant"; text: string }[] = [];
  for (const m of conv.messages as MessageParam[]) {
    if (m.role !== "user" && m.role !== "assistant") continue;
    if (typeof m.content === "string") {
      out.push({ role: m.role, text: m.content });
      continue;
    }
    const texts = (m.content ?? [])
      .filter((b): b is Anthropic.Beta.BetaTextBlockParam => b.type === "text")
      .map((b) => b.text)
      .filter((t) => !t.startsWith("<contexto>"));
    if (texts.length) out.push({ role: m.role, text: texts.join("\n\n") });
  }
  return out;
}
