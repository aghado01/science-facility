/** Structured JSON result, plus optional raw text as a second block. */
export function reply(meta: object, rawText?: string | null) {
  const content: { type: "text"; text: string }[] = [{ type: "text", text: JSON.stringify(meta, null, 2) }];
  if (rawText !== undefined && rawText !== null && rawText !== "") {
    content.push({ type: "text", text: rawText });
  }
  return { content };
}
