import {INSTRUCTION_QUANTITY_UNIT_LABELS} from "../../../hpsg/lexical-classes";
import {boundedPort,deriveUnary,deriveBinary,literal,slot,fromLeft,fromRight} from "../../bounded";
import {anatomicalSelections} from "../anatomy/selection-semantics";
import type {CoverResult} from "../../kernel/selection-cover";
import {agree,is,isOneOf,type Port} from "../../kernel";
import type {CompositionMember,CompositionProgram,SelectedTokenSpan,ControlMarker} from "../../domain";
import {keyParts} from "../../domain";
import {addressLayout,copyAddress,flag,type PrescriptionAddress,lexicalMeasuredHead,measuredMemberPort} from "../action/certified-ports";
import type {LocalNominal} from "../action/terms";
import {initialAction} from "../action/initial";
import {discharge} from "../action/discharge";
import {bareDoseUnit,selectedFormUnit} from "../quantity/unit";
import {nominalDeterminer,determined} from "../nominal/determiner";
import {anatomicalPhrase,governedAnatomicalSite} from "../anatomy/certified-nominal";
import {positionalTime} from "../temporal/intersection";
import {timedMeasuredMemberPort} from "../temporal/certified";
import {type SignedAction,withSignedArguments} from "./signed-result";
import {signedTarget,projectDoseReference} from "./dose-reference";
import {guardAttachments,realizeScope,type Governed} from "./scope-attachment";
import {instructionMember} from "./publication";
import {AdviceArgumentRole,AdviceRelation} from "../../../types";
import {clinicalSourceRegion} from "../program/source-region";
import {connectivePort} from "../program/markers";
import {positiveLocalTerm,selectedMember} from "../program/completion";
import {punctuationPort} from "../program/terminal";

/** A drug presentation can be referenced independently of any quantity.
 * A negative frame selects its own presentation and full coded location.
 * These two source values, and whether any actual prior conjunct matched,
 * are the only open dependencies. Ordered warning/positive histories stay
 * in the chosen result; unknown location or form is never a match or a
 * witnessed difference. The source-seam proof cannot cross a third clause. */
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
const positive=boundedPort<PrescriptionAddress,CompositionProgram>("directive-reference.located-prescription",addressLayout);
type Effect={kind:"calendar";warnings:Dated}|{kind:"guard";warning:Governed};
const effect=boundedPort<PrescriptionAddress,Effect>("directive-reference.selected-restriction",addressLayout);
const scoped=boundedPort<PrescriptionAddress,Effect>("directive-reference.scoped-form",addressLayout);
type Demand={effect:Effect;extent:SelectedTokenSpan;member?:CompositionMember;rest?:Demand;mark?:ControlMarker;connector?:ControlMarker;match?:CoverResult};

const matchBit=boundedPort<PrescriptionAddress&{hit:boolean},Demand>("directive-reference.address-bearing-sequence",{...addressLayout,hit:flag});
// An unresolved original target is the same relation at every conjunct. The
// coordinator carries its previous match bit, never an administration list.
const pending=boundedPort<PrescriptionAddress&{hit:boolean},Demand>("directive-reference.original-target-obligation",{...addressLayout,hit:flag});
const carryAddress=copyAddress(fromRight);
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
function build(x:Demand):CompositionProgram{
 const members:CompositionMember[]=[],links:CompositionProgram["links"][number][]=[];
 for(let n:Demand|undefined=x;n?.member;n=n.rest){members.push(n.match==="disjoint"?n.member:n.effect.kind==="calendar"?attach(n.member,n.effect.warnings,n.extent,n.match==="unresolved"):
     projectDoseReference(n.member,n.effect.warning,n.match==="unresolved",n.extent).members[0]);
  if(n.mark)links.push({kind:"coordination",from:members.length-1,to:members.length,sourceRange:n.mark.sourceRange});}
 return {members,links,key:[x]};
}
/** The signed presentation selects all members of the typed form whose
 * actual Site it contains. Incomparable or partially overlapping anatomy
 * stays a selective target; it never silently leaves a full dose eligible. */
function bindTarget(kind:CoverResult|"different-form"){
 const match=kind==="different-form"?"disjoint":kind,hit=match!=="disjoint";
 const ids={contains:"matching",disjoint:"distinct",unresolved:"selective","different-form":"distinct-form"};
 return deriveBinary({id:"directive-reference."+ids[kind]+"-recipient",
  left:positive,right:pending,out:matchBit,fromRegion:clinicalSourceRegion.followingSuffix,...(kind==="different-form"?
   {different:[["prescribedUnit","prescribedUnit"]] as const}:
   {unify:[agree(slot(positive,"prescribedUnit"),slot(pending,"prescribedUnit"))],cover:{table:anatomicalSelections,member:"prescribedSite",selector:"prescribedSite",result:kind}}),
  assign:{...carryAddress,hit:hit?literal(true):fromRight("hit")},selectedInputs:"both",realize:(_f,m,d)=>{
   const r=d.value;return {effect:r.effect,extent:r.extent,member:m.value.members[0],rest:r.member?r:undefined,mark:r.connector,match};}});}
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
 ...[measuredMemberPort,timedMeasuredMemberPort].map(input=>deriveUnary({id:"directive-reference.located-receiver/"+input.id,input,out:positive,
  assign:copyAddress(fromLeft),selectedInputs:"left",realize:(_f,m)=>selectedMember(m)})),
 deriveUnary({id:"directive-reference.seal-calendar",input:series,out:effect,assign:copyAddress(fromLeft),selectedInputs:"left",realize:(_f,w)=>({kind:"calendar" as const,warnings:w.value})}),
 ...guardAttachments(located,scoped,copyAddress,(_f,w,g)=>({kind:"guard" as const,
   warning:realizeScope(instructionMember([w],w.frame.span,[w.frame]),g,"dose-reference")}),"directive-reference.located-scope"),
 deriveUnary({id:"directive-reference.seal-governed",input:scoped,out:effect,fromRegion:suffix,assign:copyAddress(fromLeft),selectedInputs:"left",realize:(_f,x)=>x.value}),
 deriveBinary({id:"directive-reference.open-target-obligation",left:punctuationPort,right:effect,out:pending,
  leftRequires:[isOneOf(slot(punctuationPort,"kind"),"sentence","semicolon")],assign:{...carryAddress,hit:literal(false)},selectedInputs:"right",
  realize:(_f,_p,w)=>({effect:w.value,extent:{start:w.start,end:w.end}})}),
 bindTarget("contains"),bindTarget("disjoint"),bindTarget("unresolved"),bindTarget("different-form"),
 deriveBinary({id:"directive-reference.preceding-conjunct",left:connectivePort,right:matchBit,out:pending,fromRegion:clinicalSourceRegion.followingSuffix,
   leftRequires:[is(slot(connectivePort,"kind"),"and")],assign:{...carryAddress,hit:fromRight("hit")},selectedInputs:"both",
   realize:(_f,c,r)=>({...r.value,connector:c.value})}),
 deriveUnary({id:"directive-reference.discharge-site-group",input:matchBit,out:positiveLocalTerm,requires:[is(slot(matchBit,"hit"),true)],assign:{tail:literal("qualified")},selectedInputs:"left",realize:(_f,x)=>build(x.value)})
];}
