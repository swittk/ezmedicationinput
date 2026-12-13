import type { AdviceArgument } from "./types";

/** A retained limit with no clock cannot be treated as an open endpoint. */
export function completeClockWindow(option: NonNullable<AdviceArgument["clockAlternatives"]>[number]): boolean {
  return !option.windowExtensions?.some(field =>
    field.url === "beforeClockOption" || field.url === "afterClockOption");
}
