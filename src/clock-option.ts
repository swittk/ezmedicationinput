import type { AdviceArgument } from "./types";

/** A retained limit with no clock cannot be treated as an open endpoint. */
export function completeClockWindow(option: NonNullable<AdviceArgument["clockAlternatives"]>[number]): boolean {
  return !option.windowExtensions?.some(field =>
    field.url === "beforeClockOption" || field.url === "afterClockOption");
}

/** A present offset without a numeric bound still needs review in the label.
 * Keep this distinct from the wire check for a missing clock primitive. */
export function completeClockWindowWording(option: NonNullable<AdviceArgument["clockAlternatives"]>[number]): boolean {
  const hasLead = (limit: typeof option) => !limit.quantity || limit.quantity.value !== undefined ||
    limit.quantity.range?.low !== undefined || limit.quantity.range?.high !== undefined;
  return completeClockWindow(option) && hasLead(option) && (!option.and || option.and.every(hasLead));
}
