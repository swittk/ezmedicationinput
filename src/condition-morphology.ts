/** Lexical morphology wraps one nominal; it does not select its clinical meaning. */
export interface MedicationConditionAffix {
  prefix?: RegExp;
  suffix?: RegExp;
  nominal?: RegExp;
}
export interface MedicationConditionAspects {
  persists?: MedicationConditionAffix;
  worsens?: MedicationConditionAffix;
}

/** The same declared affix selects a whole body and supplies its lexical extent. */
export function conditionAspectBody(body: string, affix?: MedicationConditionAffix): string | undefined {
  if (!affix) return undefined;
  let first = 0, last = body.length;
  if (affix.prefix) {
    const match = affix.prefix.exec(body);
    if (!match || match.index !== 0) return undefined;
    first = match[0].length;
  }
  if (affix.suffix) {
    const match = affix.suffix.exec(body.slice(first));
    if (!match) return undefined;
    last = first + match.index;
  }
  const nominal = body.slice(first, last);
  return !affix.nominal || affix.nominal.test(nominal) ? nominal.trim() : undefined;
}

const conditionAffixViews = new WeakMap<RegExp, RegExp>();
/** A lexical edge is matched at its selected origin, without scanning the suffix. */
export function conditionAffixEnd(pattern: RegExp, source: string, start: number): number | undefined {
  let matcher = conditionAffixViews.get(pattern);
  if (!matcher) {
    matcher = new RegExp(pattern.source.replace(/^\^/u, "").replace(/\$$/u, ""),
      pattern.flags.replace(/[gy]/gu, "") + "y");
    conditionAffixViews.set(pattern, matcher);
  }
  matcher.lastIndex = start;
  const match = matcher.exec(source);
  return match ? matcher.lastIndex : undefined;
}
