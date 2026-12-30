import { describe, expect, it } from 'vitest';
import { encodeGeminiPcm } from './live-pcm';

describe('encodeGeminiPcm', () => {
  it('encodes 16 kHz samples as little-endian PCM16', () => {
    expect(encodeGeminiPcm(new Float32Array([-1, 0, 1]), 16_000)).toBe(
      'AIAAAP9/'
    );
  });

  it('rejects invalid input sample rates', () => {
    expect(() => encodeGeminiPcm(new Float32Array([0]), 0)).toThrow(
      'Audio sample rate must be a positive number.'
    );
  });
});
