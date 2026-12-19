import { normalizeLocaleTag } from "./localization";
import type { CanonicalInstructionCondition } from "./types";

/** Prefer the exact authored locale, else the first compatible authored tag. */
export function measurementTextTranslation(condition: CanonicalInstructionCondition, locale: string): string | undefined {
  if ("operator" in condition || !condition.measurement || !condition.measurementLabels) return undefined;
  const target = normalizeLocaleTag(locale);
  if (!target) return undefined;
  let compatible: string | undefined;
  for (const key of Object.keys(condition.measurementLabels)) {
    const tag = normalizeLocaleTag(key);
    const label = condition.measurementLabels[key]?.trim();
    if (!tag || !label) continue;
    if (tag === target) return label;
    if (compatible === undefined && (tag.startsWith(target + "-") || target.startsWith(tag + "-"))) compatible = label;
  }
  return compatible;
}
