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
  /** Original hard sentence stop outside physical grouped text. */
  exteriorSentenceStop?:true;
  original: string;
  lower: string;
  index: number;
  kind: SurfaceTokenKind;
  start: number;
  end: number;
}

export interface OriginalDoseUnit {readonly formRoute?:import("../types").RouteCode;readonly unit:string;readonly visitClassifier:boolean;readonly presentation:boolean;readonly dimension:ReturnType<typeof import("../utils/units").measuredUnitDimension>;readonly start:number;readonly end:number}
/** One native numeric occurrence, never its following Unit, amount or owner. */
export type OriginalNumber = {readonly upperPositive:boolean;readonly positive:boolean;readonly integral:"yes"|"no";readonly low:number} & ({readonly precision:"point";readonly numberKind:"whole"|"fraction"|"other";readonly value:number} |
  {readonly precision:"range";readonly numberKind:"other";readonly range:{readonly low:number;readonly high:number}});

export interface LexToken {
  /** Genuine compact or named calendar literal; the numeric quantity reading is independent. */
  originalCalendar?:Partial<Record<string,NonNullable<ReturnType<typeof import("../date-interpretation").resolveOriginalDateLiteral>>>>;
  exteriorSentenceStop?:true;
  /** Original positive numeric positions; no Event or frequency supplied at this lexical boundary. */
  originalUnitQuotient?: import("./quantity-quotient").CompactUnitQuotient;
  originalDoseUnit?: OriginalDoseUnit;
  dottedDoseUnit?: OriginalDoseUnit;
  originalNumber?: OriginalNumber;
  positionalQuantity?: import("./positional-quantity").PositionalQuantity;
  original: string;
  lower: string;
  /** Canonical grammar lexeme when locale-aware normalization has one. */
  canonical?: string;
  /** Paired parenthesis on the first enclosed token. The boundaries
   * identify its complete content and the preceding surface constituent. */
  parenthesis?: { start: number; end: number; previousEnd?: number };
  /** The same balanced group, on its last enclosed token. */
  closingParenthesis?: LexToken["parenthesis"];
  /** Outermost original scope at its opening, and additional nested
   * scope not already nominated by the direct closing. Each
   * orientation stores only its outermost extent. These are local scope
   * witnesses, NOT new functional paired-Series operands. */
  openingScope?: LexToken["parenthesis"];
  closingScope?: LexToken["parenthesis"];
  /** Provider-owned clock suffix extent, starting at this token and retaining all source tokens. */
  clockSuffixLength?: number;
  /** Provider-owned extent of a detached anatomical suffix after a dose. */
  siteSuffixLength?: number;
  /** Provider-owned period denominator, distinct from a frequency adverb with the same canonical lexeme. */
  unitDenominator?: true;
  /** This frequency lexeme states its own count and cannot accept another cardinal. */
  countedFrequency?: true;
  /** The original spelling quantifies a complete civil unit (every day); not a per-unit count. */
  universalPeriod?: true;
  /** A period that distributes a following count or bound, e.g. per day before a maximum. */
  distributivePeriod?: true;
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
  /** The written fraction and any selected unit form one unresolved nominal. */
  invalidFraction?: true;
  low?: number;
  high?: number;
  sourceStart: number;
  sourceEnd: number;
  surfaceIndices: number[];
  sourceText?: string;
  derived?: true;
}
