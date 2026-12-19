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
