/** Orthographic terminal signs from the original lexer, not normalized blank tokens. */
export function isTerminalDelimiter(surface:string):boolean {
  return surface==="." || surface==="!" || surface==="?";
}
