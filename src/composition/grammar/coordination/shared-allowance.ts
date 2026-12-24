import {boundedPort,declaredLexical,deriveUnary,deriveBinary,lexicalVocabulary,literal,slot,tokenText} from "../../bounded";
import {is,requiresComplement} from "../../kernel";
import type {CompositionProgram,CompositionMember,SelectedTokenSpan} from "../../domain";
import type {GrammarFamily} from "../../family";
import {equalStructuredValues} from "../../../stable-structure";
import type {ParseOptions} from "../../../types";
import type {Token} from "../../../parser-state";
import {lexInput as lexVocabulary} from "#stock/spellings";
import {literalSpelling} from "../../lexical-spelling";
import {resolveCourseLanguage} from "../../../localization-registry";
import {clinicalSourceRegion} from "../program/source-region";
import {positiveLocalTerm,completeCourse} from "../program/completion";
import {quantifiedCourseBound,type SelectedBound} from "../temporal/course-bounds";
import type {Source} from "../action/terms";
type Group={program:CompositionProgram;source:Source;same:boolean;span:SelectedTokenSpan};
function sameMeasurement(a:CompositionMember,b:CompositionMember){
 const x=a.administration?.quantity,y=b.administration?.quantity;
 if(!x||!y||x.value!==y.value||x.unit!==y.unit||x.comparator!==y.comparator||x.allocation!==y.allocation||
    !equalStructuredValues(x.range,y.range)||!equalStructuredValues(x.clinicalQuantity,y.clinicalQuantity))return false;
 const l=a.synsem,r=b.synsem,ls=l.valence.site,rs=r.valence.site;
 return a.selectedAction?.definition===b.selectedAction?.definition&&l.head.route?.code===r.head.route?.code&&
    (!!ls===!!rs)&&(!ls||!!rs&&ls.text===rs.text&&equalStructuredValues(ls.coding,rs.coding)&&ls.distributive===rs.distributive&&
    ls.administrationTargetCount===rs.administrationTargetCount&&equalStructuredValues(ls.restrictions,rs.restrictions));
}
const boxedRegimens=boundedPort<{},CompositionProgram>("allowance.enclosed-regimens",{});
const allowance=boundedPort<{},Group>("allowance.original-common-scope",{});
function publish(g:Group,b?:SelectedBound,endToken=g.span.end):CompositionProgram{
 // A shared occurrence is not a conversion between two different quantities.
 // The wire supports one allowance per member; never replace an existing
 // group's independent budget with an outer one. Keep the actual source of
 // an unrepresentable scope for review, not a fabricated or collapsed visit.
 if(g.program.members.some(m=>m.allowance||g.same&&!sameMeasurement(g.program.members[0],m))||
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
 const head=requiresComplement(boundedPort<{},{source:Source;same:boolean}>("allowance.original-scope-heading",{},
  declaredLexical(source,{}, {realize:({match,source:s})=>({source:s as Source,same:match.row.same})},{source:"occurrence",spelling:literalSpelling({mode:"literal",text:["label"],caseFold:true})})));
 return {lexicalPorts:[head],phraseRules:[
  deriveUnary({id:"allowance.enclosed-measured-scope",input:positiveLocalTerm,out:boxedRegimens,fromRegion:clinicalSourceRegion.exact,requires:[is(slot(positiveLocalTerm,"tail"),"group")],assign:{},selectedInputs:"left",realize:(_f,p)=>p.value}),
  deriveBinary({id:"allowance.heading-selects-physical-group",left:head,right:boxedRegimens,out:allowance,assign:{},selectedInputs:"both",realize:(_f,l,r)=>({program:r.value,...l.value,span:{start:l.start,end:r.end}})}),
  deriveUnary({id:"allowance.uncounted-group",input:allowance,out:completeCourse,assign:{tail:literal("nonpositive")},selectedInputs:"left",realize:(_f,p)=>publish(p.value)}),
  deriveBinary({id:"allowance.count-for-selected-group",left:allowance,right:quantifiedCourseBound,out:completeCourse,rightRequires:[is(slot(quantifiedCourseBound,"sort"),"visits")],
   assign:{tail:literal("nonpositive")},selectedInputs:"both",realize:(_f,g,b)=>publish(g.value,b.value,b.end)})
 ]};
}
