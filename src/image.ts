export function pngSize(data: Uint8Array): { width: number; height: number } {
  const v = new DataView(data.buffer, data.byteOffset);
  return { width: v.getUint32(16), height: v.getUint32(20) };
}
