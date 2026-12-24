import {addressedRestriction,guardedRestriction,type Effect} from "./addressed-restriction";
import {INSTRUCTION_QUANTITY_UNIT_LABELS} from "../../../hpsg/lexical-classes";
import {boundedPort,deriveUnary,deriveBinary,literal,slot,fromLeft,fromRight} from "../../bounded";
import {agree,is,type Port} from "../../kernel";
import type {CompositionMember,SelectedTokenSpan,ControlMarker} from "../../domain";
import {keyParts} from "../../domain";
import {addressLayout,copyAddress,type PrescriptionAddress,lexicalMeasuredHead} from "../action/certified-ports";
import type {LocalNominal} from "../action/terms";
import {initialAction} from "../action/initial";
import {discharge} from "../action/discharge";
import {bareDoseUnit,selectedFormUnit} from "../quantity/unit";
import {nominalDeterminer,determined} from "../nominal/determiner";
import {anatomicalPhrase,governedAnatomicalSite} from "../anatomy/certified-nominal";
import {positionalTime} from "../temporal/intersection";
import {type SignedAction,withSignedArguments} from "./signed-result";
import {signedTarget} from "./dose-reference";
import {guardAttachments,realizeScope} from "./scope-attachment";
import {instructionMember} from "./publication";
import {AdviceArgumentRole,AdviceRelation} from "../../../types";
import {clinicalSourceRegion} from "../program/source-region";
import {connectivePort} from "../program/markers";

/** A drug presentation can be referenced independently of any quantity.
 * A negative frame selects its own presentation and full coded location.
 * Publish its original address, not a preselected medication. Where and
 * whether that address binds are the shared restriction relation’s concern. */
const formLayout={unit:selectedFormUnit};
const form=boundedPort<{unit:string},LocalNominal>("nominal.medication-presentation",formLayout);
const formNP=boundedPort<{unit:string},LocalNominal>("nominal.determined-presentation",formLayout);
type LocatedForm={form:LocalNominal;site:LocalNominal};
const siteComplement=boundedPort<Pick<PrescriptionAddress,"prescribedSite">,LocalNominal>("nominal.presentation-location",{prescribedSite:addressLayout.prescribedSite});
const addressedForm=boundedPort<PrescriptionAddress,LocatedForm>("nominal.situated-presentation",addressLayout);
const located=boundedPort<PrescriptionAddress,SignedAction>("directive-reference.located-presentation",addressLayout);
const dated=boundedPort<PrescriptionAddress,SignedAction>("directive-reference.dated-presentation",addressLayout);
type Dated={action:SignedAction;next?:Dated;link?:ControlMarker};
const series=boundedPort<PrescriptionAddress,Dated>("directive-reference.same-address-warnings",addressLayout);
const next=boundedPort<PrescriptionAddress,{link:ControlMarker;chain:Dated}>("directive-reference.weekday-successor",addressLayout);
const suffix=clinicalSourceRegion.suffix;
const scoped=boundedPort<PrescriptionAddress,Effect>("directive-reference.scoped-form",addressLayout);
function attach(m:CompositionMember,chain:Dated,span:SelectedTokenSpan,partial:boolean):CompositionMember{
 const v=m.synsem.valence,c=m.synsem.cont,adj=c.clinicalAdjunct;
 const actions=[...v.instructionActions??[]],directives=[...v.instructionDirectives??[]],targets=[...v.instructionWithholding??[]],relations=[...c.instructionRelations??[]];
 const days=new Set<NonNullable<NonNullable<typeof adj>["excludedWeekdays"]>[number]>(),ranges=[...adj?.localRanges??[]],evidence=[...adj?.evidence??[]],key=[...keyParts(m.key)];
 let start=m.sourceRange.start,end=m.sourceRange.end;
 for(let n:Dated|undefined=chain;n;n=n.next){
  const a=n.action,f=a.frame,w=a.target!;actions.push(f);directives.push(a.directive);targets.push(w);key.push(f);ranges.push(f.span);
  for(const day of w.target.excludedWeekdays!) days.add(day);
  evidence.push({kind:"calendar-exclusion",rule:"directive-reference.agree-located",ranges:[f.span]});
  start=Math.min(start,f.span.start);end=Math.max(end,f.span.end);
  if(n.next&&n.link){const nextFrame=n.next.action.frame;relations.push({kind:AdviceRelation.Then,from:{action:f,sourceRange:f.span},to:{action:nextFrame,sourceRange:nextFrame.span},sourceRange:n.link.sourceRange});}
 }
 const restriction=partial?
   {conditionTarget:{...chain.action.target!.target,excludedWeekdays:[...days],allocationUnresolved:true as const}}:
   {excludedWeekdays:[...new Set([...(adj?.excludedWeekdays??[]),...days])]};
 return {...m,key,sourceRange:{start,end},tokenSpans:[...m.tokenSpans??[],span],synsem:{...m.synsem,
  valence:{...v,instructionActions:actions,instructionDirectives:directives,instructionWithholding:targets},
  cont:{...c,instructionRelations:relations,clinicalAdjunct:{...adj,...restriction,localRanges:ranges,evidence}}}};
}
export function formReferenceRules(signedMember:Port<{},CompositionMember>){return [
 deriveUnary({id:"nominal.medication-as-presentation",input:bareDoseUnit,out:form,
  requires:[is(slot(bareDoseUnit,"presentation"),true),is(slot(bareDoseUnit,"visitClassifier"),false)],assign:{unit:fromLeft("formUnit")},selectedInputs:"left",realize:(_v,n)=>{
   const {source,unit}=n.value;
   const labels=INSTRUCTION_QUANTITY_UNIT_LABELS.get(unit)?.locales,i18n:Record<string,string>={};
   if(labels)for(const language in labels)i18n[language]=labels[language].other??labels[language].one;
   return {source,argument:{role:AdviceArgumentRole.Object,text:source.text,normalized:unit,i18n,span:source.range}};}}),
 deriveUnary({id:"nominal.bare-presentation",input:form,out:formNP,assign:{unit:fromLeft("unit")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"nominal.determined-presentation",left:nominalDeterminer,right:form,out:formNP,leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{unit:fromRight("unit")},
  selectedInputs:"both",realize:(_f,d,n)=>determined(d.value,n.value)}),
 // The presentation is the nominal head in both constituent orders. An
 // attributive Site and a governed postmodifier name the same referent;
 // neither can remove a dose or turn a standalone body part into a drug.
 ...[anatomicalPhrase,governedAnatomicalSite].map(input=>deriveUnary({id:"nominal.presentation-site/"+input.id,input,out:siteComplement,assign:{prescribedSite:fromLeft("siteIdentity")},selectedInputs:"left",realize:(_f,n)=>n.value})),
 deriveBinary({id:"nominal.presentation-with-site",left:formNP,right:siteComplement,out:addressedForm,
  assign:{prescribedUnit:fromLeft("unit"),prescribedSite:fromRight("prescribedSite")},selectedInputs:"both",realize:(_f,n,s)=>({form:n.value,site:s.value})}),
 deriveBinary({id:"nominal.site-attributed-presentation",left:anatomicalPhrase,right:form,out:addressedForm,
  assign:{prescribedUnit:fromRight("unit"),prescribedSite:fromLeft("siteIdentity")},selectedInputs:"both",realize:(_f,s,n)=>({form:n.value,site:s.value})}),
 deriveBinary({id:"directive-reference.original-presentation",left:lexicalMeasuredHead,right:addressedForm,out:located,
  leftRequires:[is(slot(lexicalMeasuredHead,"use"),"withholding")],assign:copyAddress(fromRight),selectedInputs:"both",
  realize:(_f,h,n)=>{const {form,site}=n.value,base=discharge({action:initialAction(h.value)},form,AdviceArgumentRole.Object).action;
   const {action:a}=discharge({action:base},site,AdviceArgumentRole.Site),frame=a.frame,s=site.site!;
   return signedTarget(a,{frame,targetComplete:true,targetSource:frame.args.map(arg=>arg.span!).filter(Boolean),
    target:{site:{text:s.text,administrationTargetCount:s.administrationTargetCount,coding:s.coding?.code?{...s.coding,code:s.coding.code}:undefined,i18n:s.i18n,range:s.range,spatialRelation:s.spatialRelation},sourceActionRanges:[frame.span]}});}}),
 deriveBinary({id:"directive-reference.located-weekday",left:located,right:positionalTime,out:dated,
  rightRequires:[is(slot(positionalTime,"kind"),"weekday")],assign:copyAddress(fromLeft),selectedInputs:"both",realize:(_f,h,t)=>withSignedArguments(h.value,t.value)}),
 ...[located,dated].map(input=>deriveUnary({id:"directive-reference.standalone/"+input.id,input,out:signedMember,
   assign:{},selectedInputs:"left",realize:(_f,n)=>{const a=n.value;return instructionMember([a],{start:a.start,end:a.end},[a.frame]);}})),
 deriveUnary({id:"directive-reference.terminal-dated-target",input:dated,out:series,fromRegion:suffix,assign:copyAddress(fromLeft),selectedInputs:"left",realize:(_f,a)=>({action:a.value})}),
 deriveBinary({id:"directive-reference.dated-successor-link",left:connectivePort,right:series,out:next,fromRegion:suffix,leftRequires:[is(slot(connectivePort,"kind"),"then")],
  assign:copyAddress(fromRight),selectedInputs:"both",realize:(_f,l,r)=>({link:l.value,chain:r.value})}),
 deriveBinary({id:"directive-reference.combine-same-address",left:dated,right:next,out:series,fromRegion:suffix,
  unify:[agree(slot(dated,"prescribedUnit"),slot(next,"prescribedUnit")),agree(slot(dated,"prescribedSite"),slot(next,"prescribedSite"))],assign:copyAddress(fromRight),
  selectedInputs:"both",realize:(_f,a,b)=>({action:a.value,next:b.value.chain,link:b.value.link})}),
 deriveUnary({id:"directive-reference.seal-calendar",input:series,out:addressedRestriction,assign:{...copyAddress(fromLeft),methodIdentity:literal(null)},selectedInputs:"left",realize:(_f,w)=>{const chain=w.value;return (m,partial,span)=>attach(m,chain,span,partial);}}),
 ...guardAttachments(located,scoped,copyAddress,(_f,w,g)=>guardedRestriction(realizeScope(instructionMember([w],w.frame.span,[w.frame]),g,"dose-reference")),"directive-reference.located-scope"),
 deriveUnary({id:"directive-reference.seal-governed",input:scoped,out:addressedRestriction,fromRegion:suffix,assign:{...copyAddress(fromLeft),methodIdentity:literal(null)},selectedInputs:"left",realize:(_f,x)=>x.value}),

];}
