export function lookupThaiLocaleLexeme(
  value: string, aliases: Record<string, string>, thai: Record<string, string>, other: Record<string, string>
): string | undefined {
  return aliases[value] ?? thai[value] ?? other[value];
}
