import {
  AiError,
  type AiConfig,
  type AiUsage,
  type ChatMessage,
  type GenerateResult,
} from './types'
import {
  HANDOFF_SENTINEL,
  aiRequestTimeoutMs,
  getProviderMeta,
  sanitizeCustomBaseUrl,
} from './defaults'
import { generateGemini } from './providers/gemini'
import { generateOpenAi } from './providers/openai'
import { generateAnthropic } from './providers/anthropic'

export interface GenerateArgs {
  config: AiConfig
  /** Fully-built system prompt (see `buildSystemPrompt`). */
  systemPrompt: string
  /** Recent conversation turns, oldest first. */
  messages: ChatMessage[]
  /** Optional smaller cap for latency-sensitive replies. */
  maxOutputTokens?: number
}

/**
 * Generate the next reply from the account's configured provider.
 * Dispatches to the right adapter, then parses the handoff sentinel out
 * of the raw text. Throws `AiError` on any provider/network failure.
 */
export async function generateReply(args: GenerateArgs): Promise<GenerateResult> {
  const { config, systemPrompt, messages, maxOutputTokens } = args
  const timeoutMs = aiRequestTimeoutMs()
  const meta = getProviderMeta(config.provider)
  if (!meta) {
    throw new AiError(`Unsupported AI provider: ${config.provider}`, {
      code: 'unsupported_provider',
      status: 400,
    })
  }
  const providerArgs = {
    apiKey: config.apiKey,
    providerLabel: meta.label,
    model: config.model,
    maxOutputTokens,
    systemPrompt,
    messages,
    timeoutMs,
  }

  let result: { text: string; usage: AiUsage | null }
  switch (meta.kind) {
    case 'anthropic':
      result = await generateAnthropic(providerArgs)
      break
    case 'gemini':
      result = await generateGemini(providerArgs)
      break
    case 'openai-compatible': {
      const baseUrl =
        config.provider === 'custom'
          ? sanitizeCustomBaseUrl(config.baseUrl)
          : meta.baseUrl
      if (!baseUrl) {
        throw new AiError('A valid https base URL is required for a custom provider.', {
          code: 'invalid_base_url',
          status: 400,
        })
      }
      result = await generateOpenAi({ ...providerArgs, baseUrl })
      break
    }
  }

  return parseGeneration(result.text, result.usage)
}

/**
 * Split the raw model output into `{ text, handoff, usage }`. The
 * sentinel can appear alone or trailing a partial reply; either way we
 * treat the turn as a handoff and strip the marker from any remaining
 * text. `usage` is passed straight through (null when the provider
 * didn't report it).
 */
export function parseGeneration(
  raw: string,
  usage: AiUsage | null = null,
): GenerateResult {
  const handoff = raw.includes(HANDOFF_SENTINEL)
  const text = raw.split(HANDOFF_SENTINEL).join('').trim()
  return { text, handoff, usage }
}
