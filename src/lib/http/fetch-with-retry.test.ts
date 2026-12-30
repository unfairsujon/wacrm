import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchWithRetry } from './fetch-with-retry'

describe('fetchWithRetry', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('retries transient status responses and succeeds', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }))

    const response = await fetchWithRetry('/api/test', {}, {
      attempts: 3,
      retryDelayMs: 1,
    })

    expect(response.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not retry a non-transient response', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 401 }))

    const response = await fetchWithRetry('/api/test', {}, {
      attempts: 3,
      retryDelayMs: 1,
    })

    expect(response.status).toBe(401)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
