import { HAS_DECIMAL } from "../unicode-patterns";
import lexicalVocabulary from "../hpsg/lexical-classes.json";
import { isWhitespaceChar } from "../utils/text";
import { LexKind, SurfaceToken, SurfaceTokenKind, type LexToken } from "./token-types";
import { splitMedicationScriptRuns } from "./surface-segmenter";
import { objectEntries } from "../utils/object";

// A compact comparison still spells an original subject, operator and scalar.
// This is tokenization only: these symbols may qualify a measurement or dose,
// and neither role is assigned here. Match the registered longest operator.
const comparisonByInitial=new Map<string,string[]>();
for(const group of lexicalVocabulary.medicationConditionLexicon.comparisonForms)for(const symbol of group.symbols){
 const xs=comparisonByInitial.get(symbol[0]);if(xs)xs.push(symbol);else comparisonByInitial.set(symbol[0],[symbol]);
}
for(const xs of comparisonByInitial.values())xs.sort((a,b)=>b.length-a.length);
function compactComparator(input:string,i:number):string|undefined{
 const xs=comparisonByInitial.get(input[i]);if(!xs)return;
 // Never turn the suffix of an unsupported symbolic operator into a supported one.
 if(i&&(comparisonByInitial.has(input[i-1])||input[i-1]==="!"))return;
 for(const op of xs)if(input.startsWith(op,i)){
  const after=input[i+op.length];
  if(!after||isWhitespaceChar(after)||HAS_DECIMAL.test(after)||after==="."&&HAS_DECIMAL.test(input[i+op.length+1]??""))return op;
 }
}
const SEPARATOR_CHARS = new Set([",", ";", "(", ")"]);
const PUNCTUATION_CHARS = new Set(["\\", "+", "&"]);

const ORDINAL_TOKEN = new RegExp("^[0-9]+(?:" + lexicalVocabulary.compactLexicalFeatures.ordinalSuffixes.join("|") + ")$", "i");
const ATTACHED_FRACTION_GLYPHS = objectEntries(
  lexicalVocabulary.doseFractionWords as Record<string, number>
).filter(([word]) => word.length === 1 && !/^[a-z]/iu.test(word));

export function classifyLexKind(value: string): {
  kind: LexKind;
  value?: number;
  low?: number;
  high?: number;
} {
  const lower = value.toLowerCase();

  for (const [glyph, fraction] of ATTACHED_FRACTION_GLYPHS) {
    if (!lower.endsWith(glyph)) continue;
    const whole = lower.slice(0, -glyph.length);
    if (/^[0-9]+$/u.test(whole))
      return { kind: LexKind.Number, value: parseFloat(whole) + fraction };
  }
  if (/^(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$/.test(lower)) {
    return { kind: LexKind.Number, value: parseFloat(value) };
  }

  const rangeMatch = lower.match(/^((?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))[-–—]((?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+))$/);
  if (rangeMatch) {
    return {
      kind: LexKind.NumberRange,
      low: parseFloat(rangeMatch[1]),
      high: parseFloat(rangeMatch[2])
    };
  }

  if (ORDINAL_TOKEN.test(lower)) {
    return { kind: LexKind.Ordinal };
  }

  if (/^@?\d{1,2}([:.]\d{2})?$/.test(lower)) {
    return { kind: LexKind.TimeLike };
  }

  if (lower === "," || lower === ";" || lower === "." || lower === "!" || lower === "?") {
    return { kind: LexKind.Separator };
  }

  if (lower === "@" || lower === "&" || lower === "+") {
    return { kind: LexKind.Punctuation };
  }

  return { kind: LexKind.Word };
}

function pushSingleScriptRun(
  tokens: SurfaceToken[],
  original: string,
  start: number,
  segmenter?: Pick<import("./surface-segmenter").MedicationSurfaceSegmenter,"segment">
): void {
  if (!segmenter) {
    tokens.push({
      original,
      lower: original.toLowerCase(),
      index: tokens.length,
      kind: SurfaceTokenKind.Text,
      start,
      end: start + original.length
    });
    return;
  }

  for (const part of segmenter.segment(original)) {
    if (!part.segment || /^\s+$/u.test(part.segment)) continue;
    const partStart = start + part.index;
    const standaloneKind = part.segment.length === 1
      ? classifySurfaceKind(part.segment)
      : undefined;
    tokens.push({
      original: part.segment,
      lower: part.segment.toLowerCase(),
      index: tokens.length,
      kind: standaloneKind ?? SurfaceTokenKind.Text,
      start: partStart,
      end: partStart + part.segment.length
    });
  }
}

function pushTextRun(tokens: SurfaceToken[], original: string, start: number): void {
  for (const run of splitMedicationScriptRuns(original)) {
    if (run.text) pushSingleScriptRun(tokens, run.text, start + run.offset, run.segmenter);
  }
}

function classifySurfaceKind(char: string): SurfaceTokenKind | undefined {
  if (SEPARATOR_CHARS.has(char)) {
    return SurfaceTokenKind.Separator;
  }
  if (PUNCTUATION_CHARS.has(char)) {
    return SurfaceTokenKind.Punctuation;
  }
  return undefined;
}

function isStandaloneSurfaceChar(char: string): boolean {
  return classifySurfaceKind(char) !== undefined;
}

/** A leading decimal can follow a token boundary or an existing numeric prefix. */
function isNumericTokenBoundary(input: string, index: number): boolean {
  if (index < 0) return true;
  const char = input[index];
  return isWhitespaceChar(char) || char !== ")" && isStandaloneSurfaceChar(char) ||
    char === "/" || char === "@" || char === "~" || char === "≈" ||
    char === "≥" || char === "≤" || char === "<" || char === ">" || char === "=";
}

function isAsciiLetter(char: string): boolean {
  return (char >= "A" && char <= "Z") || (char >= "a" && char <= "z");
}

function asciiLetterRunLength(input: string, start: number, step: -1 | 1): number {
  let length = 0;
  for (let index = start; index >= 0 && index < input.length; index += step) {
    if (!isAsciiLetter(input[index])) break;
    length += 1;
  }
  return length;
}

export function isSentenceBoundaryChar(input: string, index: number): boolean {
  const char = input[index];
  if (char === "!" || char === "?") {
    const before = index > 0 ? input[index - 1] : "";
    const after = index + 1 < input.length ? input[index + 1] : "";
    return before !== char && after !== char;
  }
  if (char !== ".") return false;
  const before = index > 0 ? input[index - 1] : "";
  const after = index + 1 < input.length ? input[index + 1] : "";
  let rangeLeft = index - 2;
  if (/[-–—]/u.test(before)) {
    while (rangeLeft >= 0 && isWhitespaceChar(input[rangeLeft])) rangeLeft--;
  }
  // Keep decimal points inside numeric tokens (e.g. 1.5 mL, .5 tab,
  // or a directly prefixed '~.1mcg/kg/min' / '@.5 mL/h'). Breaking the prefix changes
  // 0.1 into 1, a tenfold dose error. This is a lexical boundary, not a
  // separate clinical grammar or a whole-input repair pass.
  if (HAS_DECIMAL.test(after) &&
      (HAS_DECIMAL.test(before) || isNumericTokenBoundary(input, index - 1) ||
        (before === "-" || before === "+") && isNumericTokenBoundary(input, index - 2) ||
        /[-–—]/u.test(before) && rangeLeft >= 0 && HAS_DECIMAL.test(input[rangeLeft]))) {
    return false;
  }
  // Keep clinical dotted abbreviations intact (O.D., I.U., b.i.d.). A period
  // between complete multi-letter clinical terms remains visible to the
  // clause grammar even without whitespace (e.g. BID.OS).
  if (
    isAsciiLetter(before) &&
    isAsciiLetter(after) &&
    asciiLetterRunLength(input, index - 1, -1) === 1 &&
    asciiLetterRunLength(input, index + 1, 1) === 1
  ) {
    return false;
  }
  const preceding = input.slice(Math.max(0, index - 3), index);
  if (!isAsciiLetter(after) && /[A-Za-z]\.[A-Za-z]$/.test(preceding)) return false;
  return true;
}


/** Grouping is a physical constraint, not a rule to interpret any words.
 * Unmatched opening punctuation protects the rest of the source; unmatched
 * closing punctuation leaves its left boundary unknown, so do not expose it.
 * Iterate original source code units once, including brackets discarded by
 * locale normalization. ASCII apostrophes remain ordinary word characters. */
const physicalEnclosureRight:Record<string,string>={"(":")","[":"]","{":"}","（":"）","［":"］","｛":"｝","「":"」","『":"』","【":"】","“":"”","‘":"’","«":"»"};
const physicalEnclosureClosers=new Set(Object.keys(physicalEnclosureRight).map(k=>physicalEnclosureRight[k]));
function markExteriorSentenceStops(input:string,tokens:SurfaceToken[]){
 const right=physicalEnclosureRight,closers=physicalEnclosureClosers,stack:string[]=[],candidates:SurfaceToken[]=[];
 let position=0,lastForeignClose=-1;
 for(let i=0;i<input.length;i++){
   while(position<tokens.length&&tokens[position].end<=i)position++;
   const c=input[i];
   if(c==="'"||c==="’"){const letter=/[\p{L}\p{N}\p{M}]/u;if(i>0&&i+1<input.length&&letter.test(input[i-1])&&letter.test(input[i+1]))continue;}
   if(c==='"'||c==="'"){if(stack[stack.length-1]===c)stack.pop();else stack.push(c);continue;}
   if(right[c]){stack.push(right[c]);continue;}
   if(closers.has(c)){if(stack[stack.length-1]===c)stack.pop();else lastForeignClose=i;continue;}
   if(stack.length||c!=="."&&c!=="!"&&c!=="?")continue;
   const t=tokens[position];if(t?.kind===SurfaceTokenKind.Separator&&t.start===i&&t.end===i+1)candidates.push(t);
 }
 for(const t of candidates)if(t.start>lastForeignClose)t.exteriorSentenceStop=true;
}
export function scanSurfaceTokens(input: string,declared?:{readonly segment?:import("./surface-segmenter").MedicationSurfaceSegmenter["segment"]}): SurfaceToken[] {
  const tokens: SurfaceToken[] = [];
  let cursor = 0;

  while (cursor < input.length) {
    const char = input[cursor];

    if (isWhitespaceChar(char)) {
      cursor += 1;
      continue;
    }

    const comparison=compactComparator(input,cursor);
    if(comparison){
      tokens.push({original:comparison,lower:comparison,index:tokens.length,kind:SurfaceTokenKind.Text,start:cursor,end:cursor+comparison.length});
      cursor+=comparison.length;continue;
    }
    if (isSentenceBoundaryChar(input, cursor)) {
      tokens.push({
        original: char,
        lower: char.toLowerCase(),
        index: tokens.length,
        kind: SurfaceTokenKind.Separator,
        start: cursor,
        end: cursor + 1
      });
      cursor += 1;
      continue;
    }

    const standaloneKind = classifySurfaceKind(char);
    if (standaloneKind) {
      tokens.push({
        original: char,
        lower: char.toLowerCase(),
        index: tokens.length,
        kind: standaloneKind,
        start: cursor,
        end: cursor + 1
      });
      cursor += 1;
      continue;
    }

    const start = cursor;
    cursor += 1;
    while (cursor < input.length) {
      const next = input[cursor];
      if (isWhitespaceChar(next) || isStandaloneSurfaceChar(next) || compactComparator(input,cursor) || isSentenceBoundaryChar(input, cursor)) {
        break;
      }
      cursor += 1;
    }

    const original = input.slice(start, cursor);
    if(declared)pushSingleScriptRun(tokens,original,start,declared.segment?{segment:declared.segment}:undefined);
    else pushTextRun(tokens,original,start);
  }

  if(tokens.some(t=>t.kind===SurfaceTokenKind.Separator&&(t.original==="."||t.original==="!"||t.original==="?")))markExteriorSentenceStops(input,tokens);
  return tokens;
}

/** Preserve the complete original source when a registered locale phrase is one lexeme. */
export function mergeLexicalSourceSpan(
  tokens: readonly LexToken[],
  start: number,
  endInclusive: number,
  input: string,
  canonical?: string
): LexToken {
  const parts = tokens.slice(start, endInclusive + 1);
  const first = parts[0];
  const last = parts[parts.length - 1];
  const sourceStart = first.sourceStart;
  const sourceEnd = last.sourceEnd;
  const sourceText = input.slice(sourceStart, sourceEnd);
  const surfaceIndices: number[] = [];
  for (const part of parts) {
    for (const surfaceIndex of part.surfaceIndices) {
      if (surfaceIndices.indexOf(surfaceIndex) === -1) {
        surfaceIndices.push(surfaceIndex);
      }
    }
  }
  return {
    original: sourceText,
    lower: sourceText.toLowerCase(),
    canonical,
    index: -1,
    kind: LexKind.Word,
    sourceStart,
    sourceEnd,
    surfaceIndices,
    sourceText,
    derived: true
  };
}
