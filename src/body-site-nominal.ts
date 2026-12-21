import type { BodySiteObjectWording } from "./body-site-grammar";
import { BODY_SITE_POSTPOSITIVE_MODIFIERS } from "./hpsg/lexical-classes";

// English site-nominal word order is shared: site grammar composes it and the
// English provider registers this same function as its hook.

/** Reuse the registered nominal classes for both site and action realization. */
export function applyBodySiteNominalModifiersEnglish(text: string, modifiers: readonly string[]): string {
  const before: string[] = [], after: string[] = [];
  for (const modifier of modifiers)
    (BODY_SITE_POSTPOSITIVE_MODIFIERS.has(modifier) ? after : before).push(modifier);
  return [...before, text, ...after].join(" ");
}

const BODY_SITE_PLURALS: Record<string, string> = {
  foot: "feet",
  goosefoot: "goosefeet",
  index: "indices",
  tooth: "teeth"
};

export function pluralizeBodySiteText(text: string): string {
  const normalized = text.trim();
  const irregular = BODY_SITE_PLURALS[normalized];
  if (irregular) {
    return irregular;
  }
  if (/[^aeiou]y$/i.test(normalized)) {
    return `${normalized.slice(0, -1)}ies`;
  }
  if (/(s|x|z|ch|sh)$/i.test(normalized)) {
    return `${normalized}es`;
  }
  return `${normalized}s`;
}

/** A selected anatomical noun can have several surface forms for the same
 * code. An explicit plural fills the number and determiner of this original
 * lexical daughter; it does not assert laterality or multiply a dose. */
export function selectedNumberedSiteObject(
  wording: BodySiteObjectWording, source: string
): BodySiteObjectWording {
  if (wording.length !== 1) return wording;
  const part = wording[0];
  if (typeof part === "string" || !("kind" in part) || part.kind !== "site-object" ||
      part.features.kind !== "nominal" || part.features.qualifier) return wording;
  const features = part.features;
  const lower = source.toLowerCase(), definite = lower.startsWith("the ");
  const nominal = definite ? lower.slice(4) : lower;
  if (nominal === features.text || nominal !== pluralizeBodySiteText(features.text)) return wording;
  return [{ kind: "site-object", features: { ...features, text: nominal, article: definite ? "definite" : "bare" } }];
}
