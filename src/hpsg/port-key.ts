/** An opaque provider string cannot alias another component or the sentinel
 * for an absent/multiple port. String lengths are JavaScript code units. */
export function literalPortKey(value: string | true | undefined): string {
  return value === undefined ? "-" : value === true ? "+" : value.length + ":" + value;
}
