/** Registered hard orthographic boundaries. In particular an ordinary comma
 * is not an independent utterance boundary and cannot terminate a guard. */
export const terminalDelimiters=[".","!","?"] as const;
export function isTerminalDelimiter(surface:string):boolean {
  return terminalDelimiters.some(t=>t===surface);
}
