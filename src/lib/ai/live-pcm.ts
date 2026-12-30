const GEMINI_SAMPLE_RATE = 16_000;

export function encodeGeminiPcm(
  samples: Float32Array,
  sampleRate: number
): string {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new Error('Audio sample rate must be a positive number.');
  }

  const outputLength = Math.floor(
    (samples.length * GEMINI_SAMPLE_RATE) / sampleRate
  );
  const pcmBytes = new Uint8Array(outputLength * 2);
  const view = new DataView(pcmBytes.buffer);
  const step = sampleRate / GEMINI_SAMPLE_RATE;

  for (let index = 0; index < outputLength; index += 1) {
    const position = index * step;
    const leftIndex = Math.floor(position);
    const rightIndex = Math.min(leftIndex + 1, samples.length - 1);
    const fraction = position - leftIndex;
    const sample =
      samples[leftIndex] * (1 - fraction) + samples[rightIndex] * fraction;
    const clamped = Math.max(-1, Math.min(1, sample));
    const pcm = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    view.setInt16(index * 2, Math.round(pcm), true);
  }

  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < pcmBytes.length; offset += chunkSize) {
    binary += String.fromCharCode(
      ...pcmBytes.subarray(offset, offset + chunkSize)
    );
  }
  return btoa(binary);
}
