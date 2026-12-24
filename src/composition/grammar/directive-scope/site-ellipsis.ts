import {qualifiedAction} from "../action/slot-projection";
import {AdviceForce,AdvicePolarity,type AdviceFrame} from "../../../types";
import {DIRECTIVES_BY_FIRST} from "../../../hpsg/lexical-classes";
import type {Token} from "../../../parser-state";
import type {GrammarFamily} from "../../family";
import type {CompositionMember,ControlMarker,SelectedTokenSpan} from "../../domain";
import {boundedPort,declaredLexical,deriveBinary,deriveUnary,lexRead,lexicalVocabulary,fromLeft,literal,slot,tokenText} from "../../bounded";
import {is,isOneOf,requiresComplement} from "../../kernel";
import {actionSlots,completedOrdinaryAmount,flag,measuredMemberPort} from "../action/certified-ports";
import {originalMedicationSite,unmeasuredTreatment} from "../action/undosed";
import {heldPrescription} from "../temporal/held-prescription";
import {publishActionMember} from "../action/member";
import type {Source,LocalNominal,ClinicalAction} from "../action/terms";
import {governedAnatomicalSite} from "../anatomy/certified-nominal";

import {clinicalSourceRegion} from "../program/source-region";
import {punctuationPort} from "../program/terminal";
import {connectivePort} from "../program/markers";
const rows:{parts:readonly string[]}[]=[];
for(const ds of DIRECTIVES_BY_FIRST.values())for(const p of ds)if(p.requiresCoordination&&p.polarity===AdvicePolarity.Negate&&!p.complement)rows.push(p);
const table=lexicalVocabulary<typeof rows[number],Token>(rows,x=>x.parts,tokenText<Token>("canonical","lower"));
export const negativeLocativeMarker=requiresComplement(boundedPort<{},Source>("directive-scope.coordinated-negative-marker",{},
 declaredLexical(table,{},lexRead("source"),{source:"occurrence"})));
const link=boundedPort<{},ControlMarker>("directive-scope.site-exclusion-link",{});
const held={measured:flag,timed:flag,qualified:flag};
interface Held {readonly measured:boolean;readonly timed:boolean;readonly qualified:boolean}
const marked=boundedPort<Held, {action:ClinicalAction;span:SelectedTokenSpan;link:ControlMarker}>("directive-scope.site-bearing-governor",held);
const result=boundedPort<Held,CompositionMember>("directive-scope.contrasted-medication-site",held);
type Exclusion={marker:Source;site:LocalNominal};
const loc=boundedPort<{},Exclusion>("directive-scope.negative-locative-operand",{});
const complement=boundedPort<{}, Exclusion>("directive-scope.negative-location",{});
/** The omitted verb observes only the actual antecedent's predicate. It
 * does not reuse its frame, quantity, target, route, clock or disposition. */
function excludedSite(a:ClinicalAction,marker:Source,site:LocalNominal):AdviceFrame{
 const span={start:marker.range.start,end:site.source.range.end};
 return {predicate:a.frame.predicate,force:AdviceForce.Warning,polarity:AdvicePolarity.Negate,origin:"grammar",
  relation:site.argument.relation,args:[site.argument],span,sourceText:marker.input.slice(span.start,span.end)};
}
export const negativeSiteEllipsis:GrammarFamily={lexicalPorts:[negativeLocativeMarker],phraseRules:[
 deriveUnary({id:"directive-scope.site-contrast",input:connectivePort,out:link,requires:[is(slot(connectivePort,"kind"),"and")],assign:{},selectedInputs:"left",realize:(_f,o)=>o.value}),
 deriveUnary({id:"directive-scope.site-list",input:punctuationPort,out:link,requires:[is(slot(punctuationPort,"kind"),"comma")],assign:{},selectedInputs:"left",realize:(_f,o):ControlMarker=>({kind:"and",listDelimiter:true,sourceRange:{start:o.value.sourceStart,end:o.value.sourceEnd},key:[o.value]})}),
 ...([true,false] as const).map(measured=>deriveBinary({id:measured?"directive-scope.retain-applied-predicate":"directive-scope.retain-unquantified-site",left:actionSlots,right:link,out:marked,fromRegion:clinicalSourceRegion.prefix,
  leftRequires:[...originalMedicationSite,...(measured?completedOrdinaryAmount:[is(slot(actionSlots,"selectedAmount"),false),is(slot(actionSlots,"guard"),"none")])],
  assign:{measured:literal(measured),timed:fromLeft("selectedTime"),qualified:qualifiedAction},selectedInputs:"both",realize:(_f,a,c)=>({action:a.value,link:c.value,span:{start:a.start,end:a.end}})})),
 deriveBinary({id:"directive-scope.excluded-locative",left:negativeLocativeMarker,right:governedAnatomicalSite,out:loc,assign:{},selectedInputs:"both",
  realize:(_f,m,n)=>({marker:m.value,site:n.value})}),
 deriveUnary({id:"directive-scope.simple-locative-exclusion",input:loc,out:complement,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 // A closing comma separates the inserted locative contrast from the remaining
 // arguments of the original prescription; it does not create a second Action.
 deriveBinary({id:"directive-scope.punctuated-locative-exclusion",left:loc,right:punctuationPort,out:complement,rightRequires:[is(slot(punctuationPort,"kind"),"comma")],assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"directive-scope.shared-predicate-site",left:marked,right:complement,out:result,assign:{measured:fromLeft("measured"),timed:fromLeft("timed"),qualified:fromLeft("qualified")},selectedInputs:"both",
  realize:(f,h,c):CompositionMember=>{const {action,span,link}=h.value,{marker,site}=c.value,m=publishActionMember(action,f.measured?undefined:"unmeasured-medication");
    const frame=excludedSite(action,marker,site),v=m.synsem.valence;
    const member:CompositionMember={...m,key:[action,link,marker,site],sourceRange:{start:m.sourceRange.start,end:frame.span.end},
     tokenSpans:[{start:span.start,end:c.end}],synsem:{...m.synsem,valence:{...v,
      instructionActions:[...v.instructionActions??[],frame],instructionOnlyActions:[...v.instructionOnlyActions??[],frame],
      instructions:[...v.instructions??[],{frames:[frame],attachment:"independent",text:frame.sourceText,wordingIntent:"selected-action"}],instructionCoordinations:[...v.instructionCoordinations??[],{
       left:action.frame,right:frame,coordination:"conjunction",sourceRange:link.sourceRange,...(link.listDelimiter?{implicit:true as const}:{})}]}}};
    return member;}}),
 ...([false,true] as const).map(timed=>deriveUnary({id:"directive-scope.selected-site-contrast/"+(timed?"timed":"open-time"),input:result,out:measuredMemberPort,
  requires:[is(slot(result,"measured"),true),is(slot(result,"timed"),timed)],assign:{methodIdentity:literal(null),prescribedUnit:literal(null),prescribedSite:literal(null),basis:literal("ordinary"),singularImmediate:literal(false),kind:literal("measured"),qualified:fromLeft("qualified"),negative:literal("none"),timeAuthority:literal("external-member"),before:literal(!timed),after:literal(!timed)},
  selectedInputs:"left",realize:(_f,r)=>r.value})),
 deriveUnary({id:"directive-scope.unmeasured-site-contrast",input:result,out:unmeasuredTreatment,requires:[is(slot(result,"measured"),false)],assign:{},selectedInputs:"left",realize:(_f,r)=>r.value}),
 deriveUnary({id:"directive-scope.expose-unmeasured-site-owner",input:result,out:heldPrescription,
  requires:[is(slot(result,"measured"),false),is(slot(result,"timed"),false)],
  assign:{methodIdentity:literal(null),prescribedUnit:literal(null),prescribedSite:literal(null),temporal:literal(false),activity:literal("external-member"),changed:literal(false),state:literal("unmeasured"),before:literal(true),after:literal(true),negative:literal("none"),qualified:fromLeft("qualified")},
  selectedInputs:"left",realize:(_f,r)=>({member:r.value,owner:r.value.selectedAction!.frame})})
]};
