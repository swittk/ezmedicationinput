import {boundedPort,declaredLexical,deriveBinary,lexicalVocabulary,lexRead,tokenText} from "../../bounded";
import {literalSpelling} from "../../lexical-spelling";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import {AdviceArgumentRole,type ParseOptions,type MedicationInstructionConceptDefinition} from "../../../types";
import {originalInstructionConceptForms,argumentFromConceptDefinition,isFirstAdministrationReference} from "../../../instruction-concept-terminology";
import type {LocalNominal,Source} from "../action/terms";
import {originalDuration} from "./period-port";
import {TimeSlot,type TimeValue} from "./values";
import {displacementQuantity} from "./elapsed-displacement";

/** Unlike an order-relative start this anchor is another administration,
 * not a known clock. Its true magnitude and reference stay together on the
 * selected dependent Action. A planned visit is not evidence of ingestion. */
export const administrationReference=boundedPort<{},TimeValue>("time.measured-administration-reference",{});
function link(n:LocalNominal,t:TimeValue,front:boolean):TimeValue {
 const m=t.magnitude!,l=front?m.source:n.source,r=front?n.source:m.source,range={start:l.range.start,end:r.range.end};
 const source={...l,last:r.last,range,text:l.input.slice(range.start,range.end)};
 return {range,origins:[l.first,r.last],lexicalSource:source,slots:TimeSlot.Reference,schedule:{},magnitude:m,
  daughters:[{value:{},sourceRange:range,argument:{...n.argument,text:source.text,span:range,quantity:displacementQuantity(m)}}]};
}
export function originalAdministrationReference(options?:ParseOptions){
 const rows:{surface:string;words:string[];definition:MedicationInstructionConceptDefinition}[]=[];
 for(const {surface,definition} of originalInstructionConceptForms(options)){
   if(definition.role!==AdviceArgumentRole.Time||!isFirstAdministrationReference({role:definition.role,text:surface,conceptId:definition.code}))continue;
   const words=lexVocabulary(surface).map(t=>t.lower);if(words.length)rows.push({surface,definition,words});
 }
 const vocab=lexicalVocabulary<typeof rows[number],Token>(rows,x=>x.words,tokenText<Token>("lower"));
 const p=boundedPort<{},LocalNominal>("time.administration-reference",{},declaredLexical<typeof vocab,{},Source,LocalNominal>(vocab,{},
  {realize:({match,source})=>({source,argument:{...argumentFromConceptDefinition(match.row.definition,source.text),span:source.range}})},
  {source:"occurrence",spelling:literalSpelling({text:["surface"],mode:"fold-whitespace",caseFold:true}),preference:lexRead("row","definition","code")}));
 return {lexicalPorts:[p],phraseRules:[
  deriveBinary({id:"time.reference-after-measure",left:originalDuration,right:p,out:administrationReference,assign:{},selectedInputs:"both",realize:(_f,t,n)=>link(n.value,t.value,true)}),
  deriveBinary({id:"time.reference-before-measure",left:p,right:originalDuration,out:administrationReference,assign:{},selectedInputs:"both",realize:(_f,n,t)=>link(n.value,t.value,false)})
 ]};
}
