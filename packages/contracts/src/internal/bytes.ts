/** Without counting on a runtime API, because this also runs in the browser. */
export function isWithinBytes(text: string, maximum: number) {
  if (text.length > maximum) return false;
  let bytes = 0;
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes <= maximum;
}
