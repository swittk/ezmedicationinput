import {is,type Port} from "../../kernel";
import {deriveBinary,slot} from "../../bounded";
import {hardBoundaryPort} from "../program/terminal";
/** A section owns the explicitly stated boundaries of all of its local prescriptions.
 * Its indexed week/day vocabulary, or named treatment origin, lives in the producer. */
import {declaredLexical,lexRead,lexCase,lexConst,boundedPort} from "../../bounded";
import type {CanonicalBoundary} from "../../../canonical/course";
import {getMedicationLexerLocalePack,type MonthlyCalendarLexicon} from "../../../lexer/locale";
import type {Source} from "../action/terms";
import {lexWindow} from "../../lexical-equations";
import {wordWindow} from "../../../utils/lexical-window";
import {INTERVAL_UNIT_TOKENS_DATA,mapIntervalUnit} from "../../../timing-period";
import {FhirPeriodUnit} from "../../../types";
import {wordTable} from "./word-ports";
export type TreatmentPoint={boundary:CanonicalBoundary;source:Source};
export const sectionDomain=boundedPort<{},{start:TreatmentPoint;end?:TreatmentPoint;source:Source}>("phase.original-section-domain",{});
// A standalone colon is a candidate civil-index edge only in the physical
// footprint of an original indexable period. The numbered-period daughter
// still proves the complete heading. In particular the separate colon in a
// Thai “Choose one:” is not itself a new treatment-section boundary.
const units=Array.from(INTERVAL_UNIT_TOKENS_DATA.keys()).filter(k=>mapIntervalUnit(k)===FhirPeriodUnit.Day||mapIntervalUnit(k)===FhirPeriodUnit.Week);
// Inspect just the original position of the unit and the intervening
// source marker, if declared. Marker width is pack data, not a fixed cap.
function delimiter(pack?:MonthlyCalendarLexicon){
 let where=lexWindow(wordWindow(["grammarText","lower"],"",[-1,-2].map(offset=>[{offset,words:units}])));
 for(const marker of pack?.unitOrdinalMarker??[]){
  const span=marker.length;
  const beforeIndex=lexWindow(wordWindow(["lower"],"",[marker.map((word,i)=>({offset:i-span-1,words:[word]}))]));
  const atUnit=lexWindow(wordWindow(["grammarText","lower"],"",[[{offset:-span-2,words:units}]]));
  where=lexCase(atUnit,[[true,lexCase(beforeIndex,[[true,lexConst(true)]],where)]],where);
 }
 return boundedPort<{},Source>("course.heading-delimiter",{},declaredLexical(wordTable([":","："],s=>s),{},lexRead("source"),{source:"occurrence",where}));
}
const base=delimiter(), edges=new WeakMap<MonthlyCalendarLexicon,typeof base>();
export function indexedHeadingEdge(pack?:MonthlyCalendarLexicon){
 if(!pack)return base;
 let edge=edges.get(pack);if(!edge){edge=delimiter(pack);edges.set(pack,edge);}return edge;
}
export const localizedIndexEdge=(locale?:string)=>indexedHeadingEdge(locale?getMedicationLexerLocalePack(locale)?.monthlyCalendar:undefined);

/** A following original heading can end an earlier one even within the same
 * physical sentence. An ordinary semicolon before another measured member
 * stays inside the first heading; the next full heading still proves itself. */
export const nextSection=boundedPort<{},void>("phase.original-adjacent-section-onset",{});
export function nextHeading<I extends object,T>(head:Port<I,T>){
 return deriveBinary({id:"phase.next-section-after/"+head.id,left:hardBoundaryPort,right:head,out:nextSection,
  leftRequires:[is(slot(hardBoundaryPort,"kind"),"semicolon")],assign:{},selectedInputs:"none",realize:()=>undefined});
}
