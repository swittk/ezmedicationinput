import type {CourseLanguage} from "../../../localization";
import {getRegisteredSigLocalizations} from "../../../localization-registry";
import {bareInstructionActionVocabulary} from "../../../instruction-action-terminology";
import {lexInput} from "../../../lexer/lex";
import {hardBoundaryPort} from "../program/terminal";
import {keyParts} from "../../domain";
import type {ClinicalAction} from "../action/terms";
import {boundedPort,deriveUnary,deriveBinary,lexicalVocabulary,tokenText,declaredLexical,lexRead,slot,literal,fromLeft,oneOf} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import type {GrammarFamily} from "../../family";
import {actionSlots,bareMeasure,unmarkedQuantifiedNominal} from "../action/certified-ports";
import {publishActionMember} from "../action/member";
import {publishMeasuredMember} from "../program/completion";
import {measuredDuration} from "../temporal/certified";
import type {TimeValue} from "../temporal/values";
import type {LocalNominal,Source} from "../action/terms";
import type {CompositionMember} from "../../domain";
import {getAdviceRelationSurfaceForms} from "../../../relation-terminology";
import {AdviceRelation,type FhirPeriodUnit} from "../../../types";
import {INFUSION_DURATION_LEADS} from "../../../hpsg/lexical-classes";
import type {Token} from "../../../parser-state";
import type {HpsgClinicalQuantityFeature as Clinical} from "../../../hpsg/signature";
import {clinicalMassTerm} from "../../../hpsg/quantity-lexicon";

type Empty=Record<never,never>;
function word(id:string,surfaces:readonly string[]){
 const table=lexicalVocabulary<string,Token>([...new Set(surfaces.filter(Boolean))],w=>lexInput(w.trim()).map(t=>t.lower),tokenText<Token>("lower"));
 return boundedPort<Empty,object>(id,{},declaredLexical(table,{},lexRead("source"),{source:"match"}));
}
const inWord=word("dimensional.in",getAdviceRelationSurfaceForms(AdviceRelation.In));
const languages:CourseLanguage[]=[];for(const l of getRegisteredSigLocalizations())if(l.course)languages.push(l.course);
const durationWords=[...INFUSION_DURATION_LEADS].filter(x=>x[1].unheaded).map(x=>x[0]);
for(const l of languages)if(l.occurrenceRuntimePrefix)durationWords.push(l.occurrenceRuntimePrefix);
for(const {definition:d} of bareInstructionActionVocabulary())if(d.administrationDurationIntroducers?.length)
 for(const key in d.realizerConfig?.locales){const lang=d.realizerConfig!.locales![key];if(lang?.administrationDurationPrefix)durationWords.push(lang.administrationDurationPrefix); }
const overWord=word("dimensional.runtime-governor",durationWords),label=word("dimensional.rate-label",languages.map(l=>l.rateLabel)),slash=word("dimensional.rate-per",["/"]);

const vehicle=boundedPort<Empty,LocalNominal>("dimensional.carrier-complement",{});
type Fluid={readonly drug:LocalNominal;readonly volume?:LocalNominal};
const fluid=boundedPort<Empty,Fluid>("dimensional.fluid-amount",{});
const runtime=boundedPort<Empty,TimeValue>("dimensional.occurrence-duration",{});
const done=boundedPort<{qualified:boolean},CompositionMember>("dimensional.measured-infusion",{qualified:oneOf(false,true)});
const rateMeasure=boundedPort<Empty,LocalNominal>("dimensional.labelled-fluid",{});
const rateDivider=boundedPort<Empty,TimeValue>("dimensional.rate-period",{});
type Rate={volume:LocalNominal;denominator:TimeValue};
const rate=boundedPort<Empty,Rate>("dimensional.rate-ratio",{}),appendRate=boundedPort<Empty,Rate>("dimensional.marked-rate",{});
const lexicalPorts=[inWord,overWord,label,slash];
/** A mass in a carrier is not a single scalar fluid dose. The original active
 * Amount remains the head. Only the carrier supplies a rate numerator and only
 * the separately governed occurrence duration supplies its denominator. */
function infusate({drug,volume}:Fluid,elapsed:TimeValue):LocalNominal{
 const d=drug.dose!,v=volume?.dose,s=elapsed.schedule;
 const active=doseUnit(d.unit!),carrier=v?{value:v.value!,unit:v.unit!,...(v.comparator?{comparator:v.comparator}:{})}:undefined;
 const denominator={value:s.period!,unit:s.periodUnit! as FhirPeriodUnit,dimension:"time" as const};
 const clinical:Clinical={status:"resolved",representation:carrier?"dose-with-rate-ratio":"dose",
   numerator:carrier?{...carrier,dimension:"volume"}:d.range?{range:d.range,unit:active,dimension:clinicalMassTerm(1,active)?.dimension??"mass"}:{value:d.value!,unit:active,dimension:clinicalMassTerm(1,active)?.dimension??"mass"},denominators:carrier?[denominator]:[],
   ...(d.range?{}:{projectedDose:{value:d.value!,unit:active,...(d.comparator?{comparator:d.comparator}:{})}}),
   ...(carrier&&drug!==volume?{rateNumerator:carrier}:{}),administrationDuration:{value:denominator.value,unit:denominator.unit}};
 const source:Source={...drug.source,last:elapsed.origins[elapsed.origins.length-1] as Token,
   range:{start:drug.source.range.start,end:elapsed.range.end},get text(){return this.input.slice(this.range.start,this.range.end)}};
 return {source,argument:drug.argument,dose:{...d,unit:active,clinicalQuantity:clinical}};
}
/** A labelled rate states a ratio, NOT the actual occurrence duration. Only
 * a separately attached runtime can supply the latter, even if numbers match. */
function attachLabel(a:ClinicalAction,r:Rate):CompositionMember{
 const old=a.amount!,timer=old.clinicalQuantity?.administrationDuration,amount=r.volume.dose!,s=r.denominator.schedule;
 const carrier={value:amount.value!,unit:amount.unit!,...(amount.comparator?{comparator:amount.comparator}:{})},unit=doseUnit(old.unit!);
 const clinical:Clinical={status:"resolved",representation:"dose-with-rate-ratio",numerator:{...carrier,dimension:"volume"},
   denominators:[{value:s.period!,unit:s.periodUnit!,dimension:"time"}],
   ...(old.value!==undefined?{projectedDose:{value:old.value,unit,...(old.comparator?{comparator:old.comparator}:{})}}:{}),
   ...(unit!==carrier.unit?{rateNumerator:carrier}:{}),...(timer?{administrationDuration:timer}:{})};
 const m=complete({...a,amount:{...old,clinicalQuantity:clinical}});return {...m,key:[...keyParts(m.key),r.volume.source.first,r.denominator.origins[r.denominator.origins.length-1]],sourceRange:{start:m.sourceRange.start,end:r.denominator.range.end}};
}
function complete(a:ClinicalAction):CompositionMember{
 const m=publishActionMember(a),authored=m.administration!.quantity.clinicalQuantity?.administrationDuration;
 if(!authored)return m;
 const schedule={...m.synsem.head.schedule,administrationDuration:authored.value,administrationDurationUnit:authored.unit};
 return {...m,synsem:{...m.synsem,head:{...m.synsem.head,schedule}}};
}
const doseUnit=(u:string)=>clinicalMassTerm(1,u)?.unit??u;
export const dimensionalGrammar:GrammarFamily={lexicalPorts,phraseRules:[
 deriveBinary({id:"dimensional.govern-carrier",left:inWord,right:bareMeasure,out:vehicle,
   rightRequires:[is(slot(bareMeasure,"dimension"),"volume"),is(slot(bareMeasure,"precision"),"point")],assign:{},selectedInputs:"right",realize:(_f,_g,v)=>v.value}),
 deriveBinary({id:"dimensional.active-in-vehicle",left:bareMeasure,right:vehicle,out:fluid,
   leftRequires:[isOneOf(slot(bareMeasure,"dimension"),"mass","biologic-activity")],assign:{},selectedInputs:"both",realize:(_f,d,v)=>({drug:d.value,volume:v.value})}),
 deriveUnary({id:"dimensional.direct-volume",input:bareMeasure,out:fluid,
   requires:[is(slot(bareMeasure,"dimension"),"volume"),is(slot(bareMeasure,"precision"),"point")],assign:{},selectedInputs:"left",realize:(_f,v)=>({drug:v.value,volume:v.value})}),
 deriveUnary({id:"dimensional.active-runtime-complement",input:bareMeasure,out:fluid,
   requires:[isOneOf(slot(bareMeasure,"dimension"),"mass","biologic-activity")],assign:{},selectedInputs:"left",realize:(_f,d)=>({drug:d.value})}),
 deriveBinary({id:"dimensional.label-volume",left:label,right:bareMeasure,out:rateMeasure,
   rightRequires:[is(slot(bareMeasure,"dimension"),"volume"),is(slot(bareMeasure,"precision"),"point")],assign:{},selectedInputs:"right",realize:(_f,_l,v)=>v.value}),
 deriveBinary({id:"dimensional.ratio-denominator",left:slash,right:measuredDuration,out:rateDivider,rightRequires:[is(slot(measuredDuration,"precision"),"point")],assign:{},selectedInputs:"right",realize:(_f,_s,t)=>t.value}),
 deriveBinary({id:"dimensional.labelled-ratio",left:rateMeasure,right:rateDivider,out:rate,assign:{},selectedInputs:"both",realize:(_f,v,t)=>({volume:v.value,denominator:t.value})}),
 deriveBinary({id:"dimensional.mark-rate",left:hardBoundaryPort,right:rate,out:appendRate,leftRequires:[is(slot(hardBoundaryPort,"kind"),"semicolon")],assign:{},selectedInputs:"right",realize:(_f,_b,r)=>r.value}),
 deriveBinary({id:"dimensional.select-directed-rate",left:actionSlots,right:appendRate,out:done,
   leftRequires:[is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"carrierRuntime"),true),isOneOf(slot(actionSlots,"basis"),"ordinary","infusion")],assign:{qualified:fromLeft("selectedIndication")},selectedInputs:"both",realize:(_f,a,r)=>attachLabel(a.value,r.value)}),
 deriveBinary({id:"dimensional.runtime",left:overWord,right:measuredDuration,out:runtime,
   rightRequires:[is(slot(measuredDuration,"precision"),"point")],assign:{},selectedInputs:"right",realize:(_f,_g,d)=>d.value}),
 deriveBinary({id:"dimensional.fluid-over-time",left:fluid,right:runtime,out:unmarkedQuantifiedNominal,
   assign:{ocularPermit:literal(false),quantity:literal(true),basis:literal("infusion")},selectedInputs:"both",realize:(_f,x,t)=>infusate(x.value,t.value)}),
 deriveUnary({id:"dimensional.complete-infusion",input:actionSlots,out:done,requires:[is(slot(actionSlots,"basis"),"infusion"),
   is(slot(actionSlots,"selectedAmount"),true),is(slot(actionSlots,"carrierRuntime"),true)],assign:{qualified:fromLeft("selectedIndication")},selectedInputs:"left",realize:(_f,h)=>complete(h.value)}),
 publishMeasuredMember(done,fromLeft("qualified"))
]};
