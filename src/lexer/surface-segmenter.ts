export interface MedicationSurfaceSegment {
  segment: string;
  index: number;
}

export interface MedicationSurfaceSegmenter {
  locale: string;
  script: RegExp;
  /** One complete letter or combining mark owned by this provider, excluding numerals and punctuation.
   * Omission leaves mid-token numeric-boundary refinement unlicensed. */
  wordCharacter?: RegExp;
  segment(input: string): Iterable<MedicationSurfaceSegment>;
}

const SEGMENTERS: MedicationSurfaceSegmenter[] = [];
const SEGMENTER_INDEX=new Map<string,number>();

function statelessScript(script: RegExp): RegExp {
  return script.global || script.sticky
    ? new RegExp(script.source, script.flags.replace(/[gy]/g, "")) : script;
}

// Only active lexer-pack boundaries enter the scan, in registration order.
const SCRIPT_BOUNDARIES: RegExp[] = [];
const ABBREVIATION_LETTERS: RegExp[] = [];
export function setMedicationScriptBoundaries(
  packs: Iterable<{ scriptBoundary?: RegExp; dottedAbbreviationLetter?: RegExp }>
): void {
  SCRIPT_BOUNDARIES.length = 0;
  ABBREVIATION_LETTERS.length = 0;
  for (const pack of packs) {
    if (pack.scriptBoundary) SCRIPT_BOUNDARIES.push(statelessScript(pack.scriptBoundary));
    if (pack.dottedAbbreviationLetter) ABBREVIATION_LETTERS.push(statelessScript(pack.dottedAbbreviationLetter));
  }
}

/** Both initials must belong to the same provider. A period between
 * complete multi-letter words remains visible to the clause grammar. */
export function isMedicationAbbreviationPeriod(input: string, index: number): boolean {
  for (const letter of ABBREVIATION_LETTERS) {
    if (index === 0 || !letter.test(input[index - 1])) continue;
    if (index + 1 < input.length && letter.test(input[index + 1])) {
      if ((index < 2 || !letter.test(input[index - 2])) &&
          (index + 2 >= input.length || !letter.test(input[index + 2]))) return true;
    } else if (index >= 3 && input[index - 2] === "." && letter.test(input[index - 3])) return true;
  }
  return false;
}

export function registerMedicationSurfaceSegmenter(segmenter: MedicationSurfaceSegmenter): void {
  const normalized: MedicationSurfaceSegmenter = Object.assign({}, segmenter);
  normalized.script = statelessScript(segmenter.script);
  if (segmenter.wordCharacter) normalized.wordCharacter = statelessScript(segmenter.wordCharacter);
  const locale = normalized.locale;
  const existing=SEGMENTER_INDEX.get(locale);
  if(existing!==undefined)SEGMENTERS[existing]=normalized;
  else{SEGMENTER_INDEX.set(locale,SEGMENTERS.length);SEGMENTERS.push(normalized);}
}

export function listMedicationSurfaceSegmenters(): Readonly<MedicationSurfaceSegmenter>[] {
  // The list is a registry snapshot; its entries are immutable-by-contract
  // providers. Recopying every provider object adds no clinical meaning.
  return SEGMENTERS.slice();
}

interface IntlWordSegment {
  segment: string;
  index: number;
}
interface IntlWordSegmenter {
  segment(input: string): Iterable<IntlWordSegment>;
}
type IntlWordSegmenterConstructor = new (
  locales?: string | string[],
  options?: { granularity: "word" }
) => IntlWordSegmenter;

/** ICU segmenters are pure per-locale services. Re-registering a known
 * locale should replace its script association, not rebuild the expensive
 * ICU service. Constructor identity also handles runtime polyfill replacement. */
let intlConstructor:IntlWordSegmenterConstructor|undefined;
const intlSegmenters=new Map<string,IntlWordSegmenter>();
export function registerIntlMedicationSurfaceSegmenter(
  locale: string, script: RegExp, wordCharacter: RegExp | undefined = undefined
): void {
  const Segmenter = (Intl as unknown as { Segmenter?: IntlWordSegmenterConstructor }).Segmenter;
  if (!Segmenter) return;
  try {
    if(intlConstructor!==Segmenter){intlConstructor=Segmenter;intlSegmenters.clear();}
    let segmenter=intlSegmenters.get(locale);
    if(!segmenter){segmenter=new Segmenter(locale,{granularity:"word"});intlSegmenters.set(locale,segmenter);}
    const resolved=segmenter;
    const provider: MedicationSurfaceSegmenter = {locale,script,segment:(input)=>resolved.segment(input)};
    if (wordCharacter) provider.wordCharacter = wordCharacter;
    registerMedicationSurfaceSegmenter(provider);
  } catch {
    // Locale segmentation is optional; lexical parsing still has a non-segmented fallback.
  }
}

function segmenterForChar(char: string): MedicationSurfaceSegmenter | undefined {
  return SEGMENTERS.find((segmenter) => segmenter.script.test(char));
}

function scriptClass(char: string, segmenter: MedicationSurfaceSegmenter | undefined) {
  if (segmenter) return segmenter;
  for (let i = 0; i < SCRIPT_BOUNDARIES.length; i++) {
    const boundary = SCRIPT_BOUNDARIES[i];
    if (boundary.test(char)) return boundary;
  }
  return undefined;
}

export function splitMedicationScriptRuns(value: string): Array<{
  text: string;
  offset: number;
  segmenter?: MedicationSurfaceSegmenter;
}> {
  if (!value) return [];
  const runs: Array<{ text: string; offset: number; segmenter?: MedicationSurfaceSegmenter }> = [];
  let start = 0;
  let segmenter = segmenterForChar(value[0]);
  let previous = scriptClass(value[0], segmenter);
  for (let index = 1; index < value.length; index += 1) {
    const provider = segmenterForChar(value[index]);
    const current = scriptClass(value[index], provider);
    // Different first matches can still share a registered alphabet.
    // A segmenter retains priority over a plain script boundary.
    if (previous && current && previous !== current &&
        (!(previous instanceof RegExp && current instanceof RegExp) ||
          !SCRIPT_BOUNDARIES.some(rule => rule.test(value[index - 1]) && rule.test(value[index])))) {
      runs.push({ text: value.slice(start, index), offset: start, segmenter });
      start = index;
      segmenter = provider;
    }
    // A neutral character interrupts adjacency but keeps the run's original provider.
    previous = current;
  }
  runs.push({ text: value.slice(start), offset: start, segmenter });
  return runs;
}
