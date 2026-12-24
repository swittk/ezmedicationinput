import type {CanonicalEventNoun,EventTiming,FhirPrimitiveElement,FhirR6TimingRepeat} from "./types";
import {wireCoding} from "./instruction-graph-fhir";
import {quantityCodingForWire} from "./fhir-quantity-operator";
import type {FhirCoding} from "./types";
import {buildTranslationPrimitiveElement,getPrimitiveTranslations} from "./fhir-translations";

/** Ordinary metadata on the original Timing.repeat.when primitive. The
 * independent code is authoritative; a changed code cannot revive an old
 * lexical interpretation. This annotation never participates in scheduling. */
const url="urn:ezmedicationinput:StructureDefinition:medication-timing-event-noun";
export function eventNounElements(when:readonly (string|null)[]|undefined,nouns:CanonicalEventNoun[]|undefined){
 if(!when?.length||!nouns?.length)return;
 const byEvent=new Map<string,CanonicalEventNoun>();for(const n of nouns)if(!byEvent.has(n.when))byEvent.set(n.when,n);
 const elements=when.map((code):FhirPrimitiveElement|null=>{
  const n=code&&byEvent.get(code);if(!n)return null;
  const {text,coding,i18n}=n.noun;
  return {extension:[{url,extension:[{url:"when",valueCode:n.when},
   ...(n.relation?[{url:"relation",valueCode:n.relation}]:[]),
   {url:"noun",valueCodeableConcept:{text,...(coding?.length?{coding:coding.map(wireCoding)}:{}),...(i18n?{_text:buildTranslationPrimitiveElement(i18n)}:{})}}]}]};
 });
 return elements.some(Boolean)?elements:undefined;
}
export function eventNounsFromRepeat(repeat:Pick<FhirR6TimingRepeat,"when"|"_when">|undefined):CanonicalEventNoun[]|undefined{
 if(!repeat?._when)return;
 let nouns:CanonicalEventNoun[]|undefined;
 for(const [i,element] of repeat._when.entries()){
  const when=repeat.when?.[i];if(!when)continue;
  const parts=element?.extension?.find(e=>e.url===url)?.extension;
  if(!parts||parts.find(c=>c.url==="when")?.valueCode!==when)continue;
  const relation=parts.find(c=>c.url==="relation")?.valueCode;
  if(relation!==undefined&&relation!=="before"&&relation!=="after"&&relation!=="with")continue;
  const n=parts.find(c=>c.url==="noun")?.valueCodeableConcept;
  if(n?.text)(nouns??=[]).push({when:when as EventTiming,relation,noun:{text:n.text,coding:n.coding?.map(c=>quantityCodingForWire(c,"r5") as FhirCoding),i18n:getPrimitiveTranslations(n._text)}});
 }
 return nouns;
}
