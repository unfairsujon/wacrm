import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGeminiLiveTranscriptionToken } from './live-transcription';
import { GEMINI_LIVE_TRANSCRIPTION_SETUP } from './live-transcription-config';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createGeminiLiveTranscriptionToken', () => {
  it('creates a single-use Bengali live session token with locked config', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ name: 'auth_tokens/short-lived' }), {
        status: 200,
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      createGeminiLiveTranscriptionToken('server-key')
    ).resolves.toBe('auth_tokens/short-lived');

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/auth_tokens'
    );
    expect(new Headers(init.headers).get('x-goog-api-key')).toBe('server-key');
    const body = JSON.parse(String(init.body));
    expect(body.uses).toBe(1);
    expect(body.bidiGenerateContentSetup).toEqual(
      GEMINI_LIVE_TRANSCRIPTION_SETUP
    );
  });
});
