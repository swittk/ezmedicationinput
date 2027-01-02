export enum SurfaceTokenKind {
  Text = "TEXT",
  Separator = "SEPARATOR",
  Punctuation = "PUNCTUATION"
}

export enum LexKind {
  Word = "WORD",
  Number = "NUMBER",
  NumberRange = "NUMBER_RANGE",
  Ordinal = "ORDINAL",
  TimeLike = "TIME_LIKE",
  Separator = "SEPARATOR",
  Punctuation = "PUNCTUATION"
}

export interface SurfaceToken {
  original: string;
  lower: string;
  index: number;
  kind: SurfaceTokenKind;
  start: number;
  end: number;
}

export interface LexToken {
  original: string;
  lower: string;
  /** Canonical grammar lexeme when locale-aware normalization has one. */
  canonical?: string;
  /** Provider-owned clock suffix extent, starting at this token and retaining all source tokens. */
  clockSuffixLength?: number;
  /** Registered site particle starting here. Its exclusive source end can span tokens. */
  siteMarker?: { kind: "distributive"; sourceEnd: number } |
    { kind: "bilateral"; sourceEnd: number; nominalSuffix: string };
  /** A complete strength nominal qualifies an explicit amount or its presentation. */
  productStrength?: "attributive" | "complement";
  /** Provider-owned period denominator, distinct from a frequency adverb with the same canonical lexeme. */
  unitDenominator?: true;
  /** Which side of a count owns it when a site and a period meet. */
  countBinding?: "per-target" | "count-before" | "count-after";
  /** This provider phrase states a count, even if it shares an interval's canonical form. */
  explicitFrequency?: true;
  /** Canonical meaning of an explicitly registered adjacent dotted spelling. */
  dottedCanonical?: string;
  /** Provider-owned grammar particle between selected event adjuncts; literal source stays unchanged. */
  eventAdjunctParticle?: true;
  /** Provider license for compact punctuation between typed event daughters. */
  compactEventCoordination?: true;
  index: number;
  kind: LexKind;
  value?: number;
  /** A numeric slash lexeme can supply the proper fractional part of a mixed amount. */
  fractionNumeral?: true;
  low?: number;
  high?: number;
  sourceStart: number;
  sourceEnd: number;
  surfaceIndices: number[];
  sourceText?: string;
  derived?: true;
}
