import {boundedPort,declaredLexical,deriveUnary,deriveBinary,lexicalVocabulary,literal,slot,tokenText,oneOf,fromLeft,lexRead} from "../../bounded";
import {is,requiresComplement} from "../../kernel";
import type {CompositionProgram,CompositionMember,SelectedTokenSpan} from "../../domain";
import type {GrammarFamily} from "../../family";
import {equalStructuredValues} from "../../../stable-structure";
import {AdviceArgumentRole as Role,type AdviceArgument,type ParseOptions} from "../../../types";
import type {Token} from "../../../parser-state";
import {lexInput as lexVocabulary} from "#stock/spellings";
import {literalSpelling} from "../../lexical-spelling";
import {resolveCourseLanguage} from "../../../localization-registry";
import {adjacentEnclosure} from "../program/source-region";
import {positiveLocalTerm,completeCourse,positiveMeasuredTerm} from "../program/completion";
import {quantifiedCourseBound,type SelectedBound} from "../temporal/course-bounds";
import type {Source} from "../action/terms";
type Group={program:CompositionProgram;source:Source;same:boolean;span:SelectedTokenSpan};
/** A printed one-administration heading asserts an identity; it cannot make
 * clinically different original operands equal. Compare the selected drug,
 * material, dose, route, site, safety scope and adjuncts. Only the original
 * positional Time and its source coordinates may vary. The same constructor
 * does not apply to an explicitly pooled allowance. */
function argumentMeaning({span:_span,...arg}:AdviceArgument){return arg;}
function administrationMeaning(m:CompositionMember){
 const s=m.synsem,quantity=m.administration?.quantity;if(!quantity||m.uncoded||m.residual)return;
 const {actionBinding:_binding,...dose}=quantity;
 const {schedule,route,method}=s.head;
 const {sourceRange:_r,sourceRanges:_rs,...routeMeaning}=route??{};
 const {sourceRanges:_timeRanges,when:_when,timeOfDay:_clocks,dayOfWeek:_weekdays,calendarEvents:_dates,
   offset:_offset,offsetMin:_low,offsetMax:_high,...nonpositionalTime}=schedule??{};
 const {nominalArgument,instructionActions,instructionDirectives:_directives,instructionOnlyActions,temporal:_selectedTime,site,prn,...otherValence}=s.valence;
 // Another instruction is not the same single medicine. Comparing its time
 // after erasing the main positions would lose the independent instruction.
 if(instructionOnlyActions?.length||(instructionActions?.length??0)>1)return;
 const {range:_siteRange,nominalRange:_nounRange,restatedAt:_restated,...target}=site??{};
 const {clinicalAdjunct,...content}=s.cont;
 const {localRanges:_ranges,evidence:_evidence,...clinical}=clinicalAdjunct??{};
 const {sourceRange:_prnRange,authoredNeed:_need,observedFrequency, instructionArguments,...reason}=prn??{};
 const f=instructionActions?.[0];
 // Do not equate the original measurement of a preparation with an ordinary
 // measured drug solely because the administered physical Amount matches.
 const binding=quantity.actionBinding;
 return {head:m.selectedAction?.definition,method:method?.verb,methodCoding:method?.coding,route:routeMeaning,target,
  dose,product:m.selectedAction?.selectedQuantity?.productForm?argumentMeaning(m.selectedAction.selectedQuantity.productForm.argument):undefined,
  nominal:nominalArgument?argumentMeaning(nominalArgument):undefined,preparation:binding?.preparation,
  boundNominal:binding?.nominal?argumentMeaning(binding.nominal):undefined,
  action:f&&{predicate:f.predicate,force:f.force,polarity:f.polarity,modality:f.modality,relation:f.relation,
  args:f.args.filter(a=>a.role!==Role.Time).map(argumentMeaning)},nonpositionalTime,
  prn:prn&&{...reason,observedFrequency:!!observedFrequency,instructionArguments:instructionArguments?.map(argumentMeaning)},
  clinical,content,otherValence,nonlocal:s.nonlocal};
}
const boxedRegimens=boundedPort<{},CompositionProgram>("allowance.enclosed-regimens",{});
const identity={same:oneOf(true,false)};
const allowance=boundedPort<{same:boolean},Group>("allowance.original-common-scope",identity);
const selectedScope=boundedPort<{same:boolean},CompositionProgram>("allowance.selected-scope",identity);
function publish(g:Group,b?:SelectedBound,endToken=g.span.end):CompositionProgram{
 // A shared occurrence is not a conversion between two different quantities.
 // The wire supports one allowance per member; never replace an existing
 // group's independent budget with an outer one. Keep the actual source of
 // an unrepresentable scope for review, not a fabricated or collapsed visit.
 const first=g.same?administrationMeaning(g.program.members[0]):undefined;
 if(g.program.members.some((m,i)=>m.allowance||g.same&&(!first||i>0&&!equalStructuredValues(first,administrationMeaning(m))))||
    b?.mode==="upper"&&b.q.high!==undefined){
   const members=g.program.members,sourceRange={start:g.source.range.start,end:b?.q.source.range.end??members[members.length-1].sourceRange.end};
   return {key:g.program.key,members:[{key:g.program.key,uncoded:true,sourceRange,tokenSpans:[{start:g.span.start,end:endToken}],
     synsem:{head:{},valence:{},cont:{}}}],links:[]};
 }

 const key="allowance-"+g.source.range.start+"-"+g.source.range.end,upper=b?.mode==="upper",
  budget={groupId:key,...(g.same?{sameAdministration:true as const}:{}),
  ...(b?upper?{countMax:b.q.high??b.q.n}:{count:b.q.n,...(b.q.high!==undefined?{countMax:b.q.high}:{})}:{})};
 return {...g.program,members:g.program.members.map(m=>({...m,allowance:budget}))};
}
/** The source heading, not repeated doses that happen to look alike,
 * distinguishes one dose's visit positions from independent regimens.
 * The following shared count selects an original Number-of-visits phrase
 * and cannot absorb a physical quantity or a window from a member. */
export function sharedAllowance(options?:ParseOptions):GrammarFamily{
 const s=resolveCourseLanguage(options?.locale??"en",options?.i18n).allowanceScope;
 const rows=s?[{label:s.one,same:true},{label:s.pooled,same:false}]:[];
 const source=lexicalVocabulary(rows,r=>lexVocabulary(r.label,options).map(t=>t.lower),tokenText<Token>("lower"));
 const head=requiresComplement(boundedPort<{same:boolean},{source:Source;same:boolean}>("allowance.original-scope-heading",identity,
  declaredLexical(source,{same:lexRead("row","same")}, {realize:({match,source:s})=>({source:s as Source,same:match.row.same})},{source:"occurrence",spelling:literalSpelling({mode:"literal",text:["label"],caseFold:true})})));
 return {lexicalPorts:[head],phraseRules:[
  deriveUnary({id:"allowance.enclosed-measured-scope",input:positiveLocalTerm,out:boxedRegimens,fromRegion:adjacentEnclosure,requires:[is(slot(positiveLocalTerm,"tail"),"group")],assign:{},selectedInputs:"left",realize:(_f,p)=>p.value}),
  deriveBinary({id:"allowance.heading-selects-physical-group",left:head,right:boxedRegimens,out:allowance,assign:{same:fromLeft("same")},selectedInputs:"both",realize:(_f,l,r)=>({program:r.value,...l.value,span:{start:l.start,end:r.end}})}),
  deriveUnary({id:"allowance.uncounted-group",input:allowance,out:selectedScope,assign:{same:fromLeft("same")},selectedInputs:"left",realize:(_f,p)=>publish(p.value)}),
  deriveBinary({id:"allowance.count-for-selected-group",left:allowance,right:quantifiedCourseBound,out:selectedScope,rightRequires:[is(slot(quantifiedCourseBound,"sort"),"visits")],
   assign:{same:fromLeft("same")},selectedInputs:"both",realize:(_f,g,b)=>publish(g.value,b.value,b.end)}),
  deriveUnary({id:"allowance.single-administration-scope",input:selectedScope,out:completeCourse,requires:[is(slot(selectedScope,"same"),true)],assign:{tail:literal("nonpositive")},selectedInputs:"left",realize:(_f,g)=>g.value}),
  deriveUnary({id:"allowance.pooled-regimen-group",input:selectedScope,out:positiveMeasuredTerm,requires:[is(slot(selectedScope,"same"),false)],assign:{plural:literal(true),singularImmediate:literal(false),qualified:literal(false)},selectedInputs:"left",realize:(_f,g)=>g.value})
 ]};
}
