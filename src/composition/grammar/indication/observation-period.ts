import {boundedPort,declaredLexical,deriveBinary,deriveUnary,literal,lexRead,slot,tokenText,lexicalVocabulary} from "../../bounded";
import {is,isOneOf,type Port} from "../../kernel";
import {getMedicationLexerLocalePack} from "../../../lexer/locale";
import {storedToken} from "../../vocabulary";
import type {GrammarFamily} from "../../family";
import {OBSERVATION_PERIOD_LEAD_WORDS,OBSERVATION_PERIOD_MODIFIERS} from "../../../hpsg/lexical-classes";
import {AdviceArgumentRole} from "../../../types";
import {clinicalPredicate} from "../finding";
import type {Token} from "../../../parser-state";
import type {Source} from "../action/terms";
import {quantityExtent} from "../quantity/number-ports";
import {nominalDeterminer} from "../nominal/determiner";
import type {TimeValue} from "../temporal/values";
import type {DurationFacet} from "../temporal/treatment-cycle";
const words=tokenText<Token>("canonical","lower");
const pasts=lexicalVocabulary(OBSERVATION_PERIOD_MODIFIERS,r=>r,tokenText<Token>("lower"));
const heads=lexicalVocabulary(OBSERVATION_PERIOD_LEAD_WORDS,r=>[r],words);
const past=boundedPort<{},Source>("finding.retrospective-word",{},declaredLexical(pasts,{},lexRead("source"),{source:"occurrence"}));
const head=boundedPort<{},Source>("finding.window-preposition",{},declaredLexical(heads,{},lexRead("source"),{source:"occurrence"}));
const determinate=boundedPort<{},Source>("finding.named-window-modifier",{});
const governed=boundedPort<{},Source>("finding.retrospective-governor",{});
const observedWindow=boundedPort<{},Source>("finding.measured-observation-window",{});
export const retrospectiveWindow=boundedPort<{},Source>("finding.retrospective-period",{});
const distributed=storedToken<Token,true>("distributivePeriod");
const single=boundedPort<{},Source>("finding.original-distributive-token",{},declaredLexical(distributed,{},lexRead("source"),{source:"occurrence"}));
export const distributivePeriod=boundedPort<{},Source>("finding.frontable-distributive-period",{});
export function distributionForms(locale:string):GrammarFamily{
 const forms=lexicalVocabulary(getMedicationLexerLocalePack(locale)?.distributivePeriodForms??[],r=>r,tokenText<Token>("lower"));
 const split=boundedPort<{},Source>("finding.original-distributive-words",{},declaredLexical(forms,{},lexRead("source"),{source:"occurrence"}));
 return {lexicalPorts:[single,split],phraseRules:[single,split].map(p=>deriveUnary({id:p.id+".period",input:p,out:distributivePeriod,assign:{},selectedInputs:"left",realize:(_f,x)=>x.value}))};
}
const through=(a:Source,b:Source)=>quantityExtent(a,b.last,"retrospective-period");
/** The positive retrospective modifier makes this a window of observations,
 * not a treatment duration. This family never emits an order schedule. */
export function observationPeriods(duration:Port<DurationFacet,TimeValue>):GrammarFamily{return {lexicalPorts:[past,head],phraseRules:[
 // A duration explicitly governed within a clinical comparison describes
 // observations, not a new course. A spot reading cannot prove a time series.
 deriveBinary({id:"finding.observed-period",left:head,right:duration,out:observedWindow,rightRequires:[is(slot(duration,"precision"),"point"),isOneOf(slot(duration,"basis"),"fixed-civil","elapsed")],assign:{},selectedInputs:"both",realize:(_f,h,t)=>through(h.value,t.value.magnitude!.source)}),
 deriveUnary({id:"finding.lookback-observation-period",input:retrospectiveWindow,out:observedWindow,assign:{},selectedInputs:"left",realize:(_f,w)=>w.value}),
 deriveBinary({id:"finding.measurement-observation-window",left:clinicalPredicate,right:observedWindow,out:clinicalPredicate,
  leftRequires:[is(slot(clinicalPredicate,"variable"),true)],assign:{known:literal(true),variable:literal(false)},selectedInputs:"both",
  realize:(_f,p,w)=>{const v=p.value,range={start:v.range.start,end:w.value.range.end},text=v.input.slice(range.start,range.end);
    return {input:v.input,range,text,argument:{role:AdviceArgumentRole.Condition,text,span:range},condition:{kind:"text" as const,text}};}}),
 deriveUnary({id:"finding.unmarked-window-modifier",input:past,out:determinate,assign:{},selectedInputs:"left",realize:(_f,t)=>t.value}),
 deriveBinary({id:"finding.determined-window-modifier",left:nominalDeterminer,right:past,out:determinate,leftRequires:[is(slot(nominalDeterminer,"general"),true)],
 assign:{},selectedInputs:"both",realize:(_f,l,r)=>through(l.value,r.value)}),
 deriveBinary({id:"finding.governed-retrospective-window",left:head,right:determinate,out:governed,assign:{},selectedInputs:"both",realize:(_f,l,r)=>through(l.value,r.value)}),
 deriveBinary({id:"finding.window-selects-period",left:governed,right:duration,out:retrospectiveWindow,rightRequires:[is(slot(duration,"precision"),"point")],
 assign:{},selectedInputs:"both",realize:(_f,h,p)=>through(h.value,p.value.magnitude!.source)})
]};}
