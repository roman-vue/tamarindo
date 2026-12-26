// Lowercases and removes accents, except the tilde of "ñ": in Spanish it is a
// different letter, so "ano" must not match "año".
export function foldText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/(n\u0303)|\p{M}/gu, (_match, enye: string | undefined) => enye ?? "")
    .normalize("NFC");
}
