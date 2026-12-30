import { describe, expect, it } from 'vitest';
import { decodeGeminiLiveMessageData } from './live-message';

describe('decodeGeminiLiveMessageData', () => {
  const message = JSON.stringify({ setupComplete: {} });

  it('passes text websocket frames through', async () => {
    await expect(decodeGeminiLiveMessageData(message)).resolves.toBe(message);
  });

  it('decodes Blob-like and ArrayBuffer websocket frames', async () => {
    const bytes = new TextEncoder().encode(message);
    const blob = new Blob([bytes]);
    await expect(decodeGeminiLiveMessageData(blob)).resolves.toBe(message);
    await expect(
      decodeGeminiLiveMessageData({ text: () => blob.text() })
    ).resolves.toBe(message);
    await expect(decodeGeminiLiveMessageData(bytes.buffer)).resolves.toBe(
      message
    );
  });

  it('decodes typed-array views and rejects unsupported frame types', async () => {
    const bytes = new TextEncoder().encode(message);
    await expect(decodeGeminiLiveMessageData(bytes)).resolves.toBe(message);
    await expect(decodeGeminiLiveMessageData(42)).rejects.toThrow(
      'Gemini returned an unsupported message format ([object Number]).'
    );
  });
});
