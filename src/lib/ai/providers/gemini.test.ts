import { afterEach, describe, expect, it, vi } from 'vitest';
import { transcribeGeminiAudio } from './gemini';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('transcribeGeminiAudio', () => {
  it('sends audio to Gemini and returns the transcript and usage', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'বাংলা কথা' }] } }],
          usageMetadata: {
            promptTokenCount: 12,
            candidatesTokenCount: 4,
            totalTokenCount: 16,
          },
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await transcribeGeminiAudio({
      apiKey: 'server-key',
      model: 'gemini-test',
      mimeType: 'audio/webm',
      audio: new Uint8Array([0, 1, 2]),
    });

    expect(result).toEqual({
      text: 'বাংলা কথা',
      usage: { promptTokens: 12, completionTokens: 4, totalTokens: 16 },
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-test:generateContent'
    );
    expect(new Headers(init.headers).get('x-goog-api-key')).toBe('server-key');
    const body = JSON.parse(String(init.body));
    expect(body.contents[0].parts[1].inlineData).toEqual({
      mimeType: 'audio/webm',
      data: 'AAEC',
    });
  });

  it('returns a typed provider error when Gemini rejects transcription', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { message: 'invalid audio' } }), {
          status: 400,
        })
      )
    );

    await expect(
      transcribeGeminiAudio({
        apiKey: 'server-key',
        model: 'gemini-test',
        mimeType: 'audio/webm',
        audio: new Uint8Array([1]),
      })
    ).rejects.toMatchObject({
      code: 'provider_error',
      status: 502,
    });
  });
});
