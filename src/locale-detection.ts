import { changeProvider } from "./native-callbacks";
import { baseLanguageTag } from "./localization";
import { stockMedicationSourceObservations } from "./locales/source-observations";
import type {ParseOptions} from "./types";

/** Optional, finite original-source evidence. Tokens are literal complete
 * words, not search fragments or caller regexes; script ranges are Unicode
 * scalar values. Neither representation invokes a pack on patient input. */
export interface MedicationSourceObservation {
 readonly words?: readonly string[];
 readonly codePointRanges?: readonly (readonly [number,number])[];
 readonly priority?:number;
 readonly joinsAdjacentSourceTokens?:boolean;
 readonly preserveSourceI18n?:boolean;
}
type Descriptor={locale:string;priority:number;order:number;native:boolean;words:readonly string[];ranges:readonly (readonly [number,number])[];join:boolean;preserve:boolean};
const declared=new Map<string,Descriptor>(),words=new Map<string,Descriptor>();
type Interval={start:number;end:number;winner:Descriptor;join?:Descriptor};
let intervals:Interval[]=[],serial=0;
const wordChar=/[\p{L}\p{M}\p{N}_]/u,wholeWord=/^[\p{L}\p{M}\p{N}_]+$/u;
const prefer=(a:Descriptor|undefined,b:Descriptor)=>!a||b.priority>a.priority||b.priority===a.priority&&b.order<a.order?b:a;
function install(locale:string,s:MedicationSourceObservation,native:boolean){
 const lang=baseLanguageTag(locale)??locale.toLowerCase(),forms=[...s.words??[]].map(w=>w.toLowerCase());
 for(const form of forms)if(!wholeWord.test(form))throw TypeError("A locale observation must be one literal word");
 const ranges=(s.codePointRanges??[]).map(([a,b])=>{if(!Number.isInteger(a)||!Number.isInteger(b)||a<0||b>0x10ffff||a>b)throw TypeError("Invalid locale script range");return [a,b] as const;});
 declared.set(lang,{locale:lang,words:forms,ranges,priority:s.priority??0,order:declared.get(lang)?.order??serial++,native,join:s.joinsAdjacentSourceTokens===true,preserve:s.preserveSourceI18n!==false});
 // Registration work only. Subsequent occurrence lookup is one original word
 // hash or a binary search over disjoint frozen intervals, not one whole-input
 // scan per installed language. Replacing a pack removes stale evidence.
 words.clear();const ends=new Set<number>();
 for(const d of declared.values()){for(const w of d.words)words.set(w,prefer(words.get(w),d));for(const [a,b] of d.ranges){ends.add(a);ends.add(b+1);}}
 const sorted=[...ends].sort((a,b)=>a-b),out:Interval[]=[];
 for(let i=0;i+1<sorted.length;i++){const start=sorted[i];let winner:Descriptor|undefined,join:Descriptor|undefined;
  for(const d of declared.values())for(const [a,b] of d.ranges)if(a<=start&&start<=b){winner=prefer(winner,d);if(d.join)join=prefer(join,d);break;}
  if(winner)out.push({start,end:sorted[i+1],winner,join});
 }
 intervals=out;
}
for(const source of stockMedicationSourceObservations)install(source.locale,source,true);
export function registerDeclaredSourceObservation(locale:string,s?:MedicationSourceObservation){
 if(s&&("test" in s||"detect" in s))throw TypeError("A declared locale accepts only finite source observations");
 install(locale,s??{},false);changeProvider();
}
function script(cp:number|undefined){
 if(cp===undefined)return;let lo=0,hi=intervals.length;
 while(lo<hi){const m=(lo+hi)>>>1,it=intervals[m];if(cp<it.start)hi=m;else if(cp>=it.end)lo=m+1;else return it;}
}
function observed(text:string){
 let best:Descriptor|undefined,start=-1;
 const finish=(end:number)=>{if(start>=0){const match=words.get(text.slice(start,end).toLowerCase());if(match)best=prefer(best,match);start=-1;}};
 for(let i=0;i<text.length;){const cp=text.codePointAt(i)!,width=cp>0xffff?2:1,range=script(cp);if(range)best=prefer(best,range.winner);
  if(words.size){if(wordChar.test(text.slice(i,i+width))){if(start<0)start=i;}else finish(i);}
  i+=width;
 }
 finish(text.length);return best;
}
/** Ordinary runtime. Patient input is never handed to a custom detector. */
export function inferMedicationLocale(text:string,fallback="en"):string{
 return observed(text)?.locale??baseLanguageTag(fallback)??fallback.toLowerCase();
}
const sourceLocale=Symbol("resolved-medication-source-locale");
type Resolved=ParseOptions&{readonly [sourceLocale]?:string};
export function resolvedMedicationSourceLocale(input:string,options?:ParseOptions):string{
 return (options as Resolved|undefined)?.[sourceLocale]??baseLanguageTag(options?.locale)??inferMedicationLocale(input);
}
export function withResolvedSourceLocale(input:string,options?:ParseOptions):Resolved{
 if((options as Resolved|undefined)?.[sourceLocale])return options!;
 return {...options,[sourceLocale]:resolvedMedicationSourceLocale(input,options)};
}
export function shouldJoinAdjacentSourceTokens(left:string,right:string):boolean{
 const last=left.length-1,l=left.charCodeAt(last),cp=left.codePointAt(l>=0xdc00&&l<=0xdfff&&last>0?last-1:last);
 const a=script(cp)?.join;return !!a&&a===script(right.codePointAt(0))?.join;
}
export function* medicationSourceLocales(fallback="en"):IterableIterator<string>{
 const lang=baseLanguageTag(fallback)??fallback.toLowerCase();yield lang;for(const k of declared.keys())if(k!==lang)yield k;
}
export function withMedicationSourceI18n(text:string,labels:Record<string,string>|undefined,registeredOnly=false,language?:string){
 const d=language?declared.get(baseLanguageTag(language)??language):observed(text);
 if(!d||!d.preserve||registeredOnly&&d.native)return labels;return {...labels,[d.locale]:text};
}
export function hasRegisteredMedicationLocaleDetector(){for(const d of declared.values())if(!d.native)return true;return false;}

/** Compatibility helper for clients explicitly invoking imperative detection.
 * These callbacks are never installed in the ordinary parser, source labels,
 * token joining, date grammar, cold import or rendering. */
export interface MedicationLocaleDetector{locale:string;test(text:string):boolean;priority?:number;joinsAdjacentSourceTokens?:boolean;preserveSourceI18n?:boolean}
const legacy=new Map<string,{value:MedicationLocaleDetector;order:number}>();
let legacyOrder:readonly {value:MedicationLocaleDetector;order:number}[]=[];
export function registerMedicationLocaleDetector(d:MedicationLocaleDetector){
 const locale=baseLanguageTag(d.locale)??d.locale.toLowerCase();
 legacy.set(locale,{value:{...d,locale},order:legacy.get(locale)?.order??serial++});
 legacyOrder=[...legacy.values()].sort((a,b)=>(b.value.priority??0)-(a.value.priority??0)||a.order-b.order);
}
export function inferMedicationLocaleWithLegacyDetectors(text:string,fallback="en"){
 const current=observed(text);for(const {value,order} of legacyOrder){const p=value.priority??0;
  if(current&&(p<current.priority||p===current.priority&&order>current.order))break;
  if(value.test(text))return value.locale;
 }
 return current?.locale??baseLanguageTag(fallback)??fallback.toLowerCase();
}
