import {boundedPort,deriveBinary,deriveUnary,disjointUnion,fromLeft,fromRight,literal,oneOf,slot,lexicalVocabulary,tokenText} from "../../bounded";
import {is,type Port,type Grammar} from "../../kernel";
import type {GrammarFamily} from "../../family";
import type {TreatmentCycleLexicon} from "../../../lexer/locale";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {ParseOptions} from "../../../types";
import type {Token} from "../../../parser-state";
import {resolveMedicationInstructionConcept,medicationInstructionConceptCodings} from "../../../instruction-concept-terminology";
import type {Source} from "../action/terms";
import {originalTimeWord} from "./word-ports";
import {originalSigned} from "../directive-scope/signed-result";
import {lexicalMeasuredHead} from "../action/certified-ports";
import {punctuationPort} from "../program/terminal";
import type {TimeValue} from "./values";
import type {DurationFacet} from "./treatment-cycle";
import type {Ordinal,Selection,Frame} from "./cycle-days";
const span=(a:Source,b:Source):Source=>{const range={start:a.range.start,end:b.range.end};return {input:a.input,range,first:a.first,last:b.last,provider:a.provider,get text(){return a.input.slice(range.start,range.end);}};};
const words=(id:string,rows:readonly (readonly string[])[]=[])=>originalTimeWord<{},Source,readonly string[]>(id,{},
 lexicalVocabulary(rows,r=>r,tokenText<Token>("lower")),{},(_r,s)=>s).port;
const flag=oneOf(false,true);
const excess=boundedPort<{},Source>("cycle.strict-excess-phrase",{}),upper=boundedPort<{},Source>("cycle.day-ceiling-governor",{}),
 boundedDays=boundedPort<{},{source:Source;n:number}>("cycle.maximum-treatment-days",{});
type Present={ordinal:boolean;ceiling:boolean};
/** A treatment-day allowance requires a duration comparator and an explicitly
 * selected cycle denominator. Neither constituent sets the treatment length. */
export function namedCycleFeatures(lex:TreatmentCycleLexicon,options:ParseOptions|undefined,
 ordinal:Port<{self:boolean;onset:boolean},Ordinal>,out:Port<{},Selection>,op:Port<{mode:"for"|"total"|"upper"},Source>,
 duration:Port<DurationFacet,TimeValue>):GrammarFamily{
 const compared=words("cycle.strict-excess-word",lex.strictExcess),per=words("cycle.period-denominator-word",lex.perDomain);
 const lexicalPorts:Grammar["lexicalPorts"][number][]=[compared,per],phraseRules:Grammar["phraseRules"][number][]=[
  deriveUnary({id:"cycle.direct-day-ceiling",input:op,out:upper,requires:[is(slot(op,"mode"),"upper")],assign:{},selectedInputs:"left",realize:(_f,a)=>a.value}),
  deriveUnary({id:"cycle.strict-excess",input:compared,out:excess,assign:{},selectedInputs:"left",realize:(_f,a)=>a.value}),
  deriveBinary({id:"cycle.governed-strict-excess",left:op,right:compared,out:excess,leftRequires:[is(slot(op,"mode"),"for")],assign:{},selectedInputs:"both",realize:(_f,a,b)=>span(a.value,b.value)}),
  deriveBinary({id:"cycle.signed-medication-ceiling",left:originalSigned,right:excess,out:upper,leftRequires:[is(slot(originalSigned,"bareMedication"),true)],assign:{},selectedInputs:"both",
   realize:(_f,v,c)=>span(v.value.operator as Source,c.value)}),
  deriveBinary({id:"cycle.imperative-day-ceiling",left:lexicalMeasuredHead,right:op,out:upper,leftRequires:[is(slot(lexicalMeasuredHead,"use"),"medication")],
   rightRequires:[is(slot(op,"mode"),"upper")],assign:{},selectedInputs:"both",realize:(_f,h,c)=>span(h.value.source,c.value)}),
  deriveBinary({id:"cycle.upper-selects-civil-duration",left:upper,right:duration,out:boundedDays,
   rightRequires:[is(slot(duration,"precision"),"point"),is(slot(duration,"integral"),"yes"),is(slot(duration,"basis"),"fixed-civil")],assign:{},selectedInputs:"both",
   realize:(_f,a,b)=>{const m=b.value.magnitude!;return {source:span(a.value,m.source),n:m.value*(m.unit==="wk"?7:1)};}})
 ];
 const ids=new Set((lex.domainFrames??[]).map(f=>f.concept).filter((s):s is string=>!!s));
 for(const id of ids){
  const concept=resolveMedicationInstructionConcept(id,options);if(!concept)continue;
  const c=medicationInstructionConceptCodings(concept)[0];if(!c)continue;
  const tag=(s:string)=>"cycle."+s+"/"+id;
  const frame=words(tag("governed-domain"),(lex.domainFrames??[]).filter(f=>f.concept===id).map(f=>f.words));
  const noun=words(tag("domain-noun"),[...new Set([...(concept.aliases??[]),concept.display])].map(s=>lexVocabulary(s,options).map(t=>t.lower)));
  const denom=boundedPort<{},Frame>(tag("denominator"),{}),seed=boundedPort<Present,Selection>(tag("named-field"),{ordinal:flag,ceiling:flag}),
   facts=boundedPort<Present,Selection>(tag("named-fields"),{ordinal:flag,ceiling:flag});
  lexicalPorts.push(frame,noun);
  phraseRules.push(
   deriveBinary({id:tag("denotes-domain"),left:per,right:noun,out:denom,assign:{},selectedInputs:"both",realize:(_f,k,v)=>({source:span(k.value,v.value),concept:c})}),
   deriveBinary({id:tag("selected-ordinal"),left:ordinal,right:frame,out:seed,assign:{ordinal:literal(true),ceiling:literal(false)},selectedInputs:"both",
    realize:(_f,d,f)=>({source:span(d.value.source,f.value),ordinal:d.value,frame:{source:f.value,concept:c}})}),
   deriveBinary({id:tag("selected-day-limit"),left:boundedDays,right:denom,out:seed,assign:{ordinal:literal(false),ceiling:literal(true)},selectedInputs:"both",
    realize:(_f,n,f)=>({source:span(n.value.source,f.value.source),maximum:n.value.n,frame:f.value})}),
   deriveUnary({id:tag("source-field"),input:seed,out:facts,assign:{ordinal:fromLeft("ordinal"),ceiling:fromLeft("ceiling")},selectedInputs:"left",realize:(_f,v)=>v.value}),
   deriveBinary({id:tag("marked-field"),left:punctuationPort,right:seed,out:facts,assign:{ordinal:fromRight("ordinal"),ceiling:fromRight("ceiling")},
    selectedInputs:"right",realize:(_f,_p,v)=>v.value}),
   disjointUnion({id:tag("unify-domain-fields"),port:facts,selectedInputs:"both",realize:(_f,a,b)=>({source:span(a.value.source,b.value.source),
    ordinal:a.value.ordinal??b.value.ordinal,maximum:a.value.maximum??b.value.maximum,frame:a.value.frame??b.value.frame})}),
   deriveUnary({id:tag("qualified-domain"),input:facts,out,assign:{},selectedInputs:"left",realize:(_f,a)=>a.value})
  );
 }
 return {lexicalPorts,phraseRules};
}
