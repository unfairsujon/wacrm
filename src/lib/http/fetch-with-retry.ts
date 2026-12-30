export interface FetchWithRetryOptions {
  attempts?: number
  timeoutMs?: number
  retryDelayMs?: number
}

const RETRYABLE_STATUS = new Set([500, 502, 503, 504])

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function fetchWithRetry(
  input: RequestInfo | URL,
  init: RequestInit = {},
  options: FetchWithRetryOptions = {},
): Promise<Response> {
  const attempts = Math.max(1, options.attempts ?? 3)
  const timeoutMs = options.timeoutMs ?? 8_000
  const retryDelayMs = options.retryDelayMs ?? 300

  let lastError: unknown

  for (let attempt = 1; attempt <= attempts; attempt++) {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), timeoutMs)

    try {
      const response = await fetch(input, {
        ...init,
        signal: controller.signal,
        cache: 'no-store',
      })
      if (!RETRYABLE_STATUS.has(response.status) || attempt === attempts) {
        return response
      }
      lastError = new Error(`HTTP ${response.status}`)
    } catch (error) {
      lastError = error
      if (attempt === attempts) throw error
    } finally {
      clearTimeout(timeout)
    }

    await wait(retryDelayMs * attempt)
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Request failed')
}
