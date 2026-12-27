import type { DbClient } from '../../db/index.js';
import { runConversationEngine, type ProcessMessageInput } from './engine/conversation-engine.js';
import type { EngineProcessResult } from './engine/types.js';

export type { ProcessMessageInput, EngineProcessResult };

/**
 * Ponto de entrada oficial do Atendente Inteligente de WhatsApp do PedeAí.
 * Delega ao motor conversacional modular em `engine/conversation-engine.ts`.
 */
export async function processWhatsAppIncomingMessage(
  tx: DbClient,
  params: ProcessMessageInput
): Promise<EngineProcessResult> {
  return runConversationEngine(tx, params);
}
