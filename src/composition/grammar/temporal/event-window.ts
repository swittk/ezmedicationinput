import {stockWindowSurfaces,type NamedWindowSurface} from "../../../locales/administration-window-surfaces";
import {AdviceArgumentRole} from "../../../types";
import type {Token} from "../../../parser-state";
import type {Source} from "../action/terms";
import {boundedPort,declaredLexical,deriveBinary,lexicalVocabulary,tokenText,literal,slot} from "../../bounded";
import {is,type Port} from "../../kernel";
import {literalSpelling} from "../../lexical-spelling";
import type {TimingAtom} from "./intersection";
import {selectedUnion} from "./intersection";
import {TimeSlot,type TimeValue} from "./values";

export const originalWindow=boundedPort<{},TimeValue>("event.original-daily-window",{},declaredLexical(
 lexicalVocabulary<NamedWindowSurface,Token>(stockWindowSurfaces,r=>r.parts,tokenText<Token>("lower")),{}, {realize:({match,source})=>{
  const s=source as Source,range=s.range,schedule={eventWindow:match.row.window,sourceRanges:[range]};
  return {lexicalSource:s,range,slots:TimeSlot.Window,schedule,origins:[s.first,s.last],
   daughters:[{value:schedule,sourceRange:range,argument:{role:AdviceArgumentRole.Time,text:s.text,span:range}}]};
 }},{source:"occurrence",spelling:literalSpelling({text:["surface"],mode:"fold-whitespace",caseFold:true})}));
/** The interval is a restriction on genuine cadence, never a punctual Wake
 * event or a source of frequency. Its exterior position slot cannot then
 * be independently reused for a competing explicit clock. */
export function eventWindowRules(time:Port<{kind:TimingAtom},TimeValue>){
 const cadence=[is(slot(time,"kind"),"cadence")],assign={kind:literal("anchored-cadence")};
 return [deriveBinary({id:"event.cadence-in-daily-window",left:time,right:originalWindow,out:time,leftRequires:cadence,assign,
   selectedInputs:"both",realize:(_f,l,r)=>selectedUnion(l.value,r.value)}),
  deriveBinary({id:"event.daily-window-for-cadence",left:originalWindow,right:time,out:time,rightRequires:cadence,assign,
   selectedInputs:"both",realize:(_f,l,r)=>selectedUnion(l.value,r.value)})];
}
