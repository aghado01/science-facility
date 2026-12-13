// The budget applies to the UTF-8 payload before JSON framing in both dialects.
export const DEFAULT_EXCERPT_BYTES = 512;
export const MAX_EXCERPT_BYTES = 65536;

export function validExcerptBudget(bytes: number) {
  return Number.isSafeInteger(bytes) && bytes >= 4 && bytes <= MAX_EXCERPT_BYTES;
}

/** Readers supply a validated budget and map invalid offsets to their own errors. */
export function excerptBytes(body: Buffer, offset: number, maxBytes: number) {
  const continues = (at: number) => at < body.length && (body[at]! & 0xc0) === 0x80;
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > body.length || continues(offset)) return null;
  let end = Math.min(body.length, offset + maxBytes);
  while (end > offset && continues(end)) end--;
  return {
    text: body.toString("utf8", offset, end),
    offset, bytes: end - offset, total_bytes: body.length,
    next_offset: end < body.length ? end : null,
  };
}
