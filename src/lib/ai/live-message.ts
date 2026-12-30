export async function decodeGeminiLiveMessageData(
  data: unknown
): Promise<string> {
  if (typeof data === 'string') return data;
  if (ArrayBuffer.isView(data)) {
    return new TextDecoder().decode(
      new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    );
  }
  if (data instanceof ArrayBuffer) return new TextDecoder().decode(data);

  if (data && typeof data === 'object') {
    const blobLike = data as { text?: () => Promise<string> };
    if (typeof blobLike.text === 'function') return blobLike.text();

    if (Object.prototype.toString.call(data) === '[object ArrayBuffer]') {
      return new TextDecoder().decode(data as ArrayBuffer);
    }
  }

  const type =
    data === null
      ? 'null'
      : data === undefined
        ? 'undefined'
        : Object.prototype.toString.call(data);
  throw new Error(`Gemini returned an unsupported message format (${type}).`);
}
