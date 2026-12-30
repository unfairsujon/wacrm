import { AiError } from './types';
import { providerHttpError, toNetworkError } from './providers/shared';
import { GEMINI_LIVE_TRANSCRIPTION_SETUP } from './live-transcription-config';

interface GeminiEphemeralTokenResponse {
  name?: string;
}

export async function createGeminiLiveTranscriptionToken(
  apiKey: string
): Promise<string> {
  let response: Response;
  const now = Date.now();

  try {
    response = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/auth_tokens',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          uses: 1,
          expireTime: new Date(now + 10 * 60_000).toISOString(),
          newSessionExpireTime: new Date(now + 60_000).toISOString(),
          bidiGenerateContentSetup: GEMINI_LIVE_TRANSCRIPTION_SETUP,
        }),
        signal: AbortSignal.timeout(10_000),
      }
    );
  } catch (error) {
    throw toNetworkError(error);
  }

  if (!response.ok) throw await providerHttpError('Gemini', response);

  const data = (await response
    .json()
    .catch(() => null)) as GeminiEphemeralTokenResponse | null;
  if (!data?.name) {
    throw new AiError('Gemini returned an invalid live session token.', {
      code: 'invalid_live_token',
    });
  }
  return data.name;
}
