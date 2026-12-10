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

export function registerMedicationSurfaceSegmenter(segmenter: MedicationSurfaceSegmenter): void {
  // Stateless script tests can safely reuse the registered expression.
  // Only /g or /y must lose their mutation-prone lastIndex behavior.
  const normalized: MedicationSurfaceSegmenter = Object.assign({}, segmenter);
  const script = segmenter.script;
  normalized.script = script.global || script.sticky
    ? new RegExp(script.source, script.flags.replace(/[gy]/g, "")) : script;
  const wordCharacter = segmenter.wordCharacter;
  if (wordCharacter) normalized.wordCharacter = wordCharacter.global || wordCharacter.sticky
    ? new RegExp(wordCharacter.source, wordCharacter.flags.replace(/[gy]/g, "")) : wordCharacter;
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

function scriptClass(char: string, segmenter: MedicationSurfaceSegmenter | undefined): string | undefined {
  if (segmenter) return `locale:${segmenter.locale}`;
  if (/[A-Za-z]/u.test(char)) return "latin";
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
    if (previous && current && previous !== current) {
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
