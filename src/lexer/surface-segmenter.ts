import { changeProvider, readProvider } from "../native-callbacks";
export interface MedicationSurfaceSegment {
  segment: string;
  index: number;
}

export interface MedicationSurfaceSegmenter {
  locale: string;
  script: RegExp;
  segment(input: string): Iterable<MedicationSurfaceSegment>;
}

const SEGMENTERS: MedicationSurfaceSegmenter[] = [];
const nativeSegmentFunctions = new WeakSet<MedicationSurfaceSegmenter["segment"]>();
const registeredCallbackLocales = new Set<string>();

export function hasRegisteredMedicationSurfaceCallbacks(): boolean { return registeredCallbackLocales.size !== 0; }

/** ICU and the built-in lexical segmenter own pure input-to-segment functions.
 * Other registrations remain observable callbacks. */
export function registerNativeMedicationSurfaceSegmenter(segmenter: MedicationSurfaceSegmenter): void {
  nativeSegmentFunctions.add(segmenter.segment);
  registerMedicationSurfaceSegmenter(segmenter);
}

const SEGMENTER_INDEX=new Map<string,number>();

function statelessScript(script: RegExp): RegExp {
  return script.global || script.sticky
    ? new RegExp(script.source, script.flags.replace(/[gy]/g, "")) : script;
}

// Only active lexer-pack boundaries enter the scan, in registration order.
const SCRIPT_BOUNDARIES: RegExp[] = [];
export function setMedicationScriptBoundaries(packs: Iterable<{ scriptBoundary?: RegExp }>): void {
  SCRIPT_BOUNDARIES.length = 0;
  for (const pack of packs) {
    if (pack.scriptBoundary) SCRIPT_BOUNDARIES.push(statelessScript(pack.scriptBoundary));
  }
}

export function registerMedicationSurfaceSegmenter(segmenter: MedicationSurfaceSegmenter): void {
  changeProvider();
  // Stateless script tests can safely reuse the registered expression.
  // Only /g or /y must lose their mutation-prone lastIndex behavior.
  const normalized: MedicationSurfaceSegmenter = Object.assign({}, segmenter);
  normalized.script = statelessScript(segmenter.script);
  const locale = normalized.locale;
  if (nativeSegmentFunctions.has(normalized.segment)) registeredCallbackLocales.delete(locale);
  else registeredCallbackLocales.add(locale);
  const existing=SEGMENTER_INDEX.get(locale);
  if(existing!==undefined)SEGMENTERS[existing]=normalized;
  else{SEGMENTER_INDEX.set(locale,SEGMENTERS.length);SEGMENTERS.push(normalized);}
}

export function listMedicationSurfaceSegmenters(): Readonly<MedicationSurfaceSegmenter>[] {
  if (registeredCallbackLocales.size) readProvider();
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
export function intlMedicationWordSegmenter(locale: string): MedicationSurfaceSegmenter["segment"] | undefined {
  if (typeof Intl === "undefined") return;
  const Segmenter = (Intl as unknown as { Segmenter?: IntlWordSegmenterConstructor }).Segmenter;
  if (!Segmenter) return;
  try {
    if(intlConstructor!==Segmenter){intlConstructor=Segmenter;intlSegmenters.clear();}
    let segmenter=intlSegmenters.get(locale);
    if(!segmenter){segmenter=new Segmenter(locale,{granularity:"word"});intlSegmenters.set(locale,segmenter);}
    const resolved=segmenter;
    return input => resolved.segment(input);
  } catch {
    // Locale segmentation is optional; lexical parsing still has a non-segmented fallback.
  }
}

export function registerIntlMedicationSurfaceSegmenter(locale: string, script: RegExp): void {
  const segment = intlMedicationWordSegmenter(locale);
  if (segment) registerNativeMedicationSurfaceSegmenter({ locale, script, segment });
}

function segmenterForChar(char: string): MedicationSurfaceSegmenter | undefined {
  if (registeredCallbackLocales.size) readProvider();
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
