import {originalDaypart,eventGovernor} from "../temporal/events";
import {originalTimingOnsets} from "../temporal/standing-onset";
import {productStrength,presentationMultiplierTokens} from "../../../hpsg/lexical-classes.json";
import {boundedPort,deriveUnary,deriveBinary,fromLeft,fromRight} from "../../bounded";
import {oneOf,slot,literal,lexicalVocabulary,tokenText,declaredLexical,lexRead} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import {lexInput as lexVocabulary} from "#stock/spellings";
import type {Token} from "../../../parser-state";
import type {Source,LocalNominal} from "../action/terms";
import {bareMeasure,unmarkedQuantifiedNominal,lexicalPerDose,routeAtom} from "../action/certified-ports";
import {distinctPresentations} from "./product-compatibility";
import {magnitude,quantityExtent,type NumberValue} from "./number-ports";
import {doseUnitTerm,selectedFormUnit,type Unit} from "./unit";
import {physical} from "./measurement";
import {clinicalSourceRegion} from "../program/source-region";
import type {GrammarFamily} from "../../family";
/** A formulation's strength describes the dispensed presentation, not a
 * second dose. Mass/activity can qualify a counted form; a liquid volume
 * requires an actual concentration with its own physical volume denominator. */
type Kind={kind:"active"|"concentration"};
const axis={kind:oneOf("active","concentration")};
const component=boundedPort<Kind,Source>("product.ingredient-strength",axis);
const qualified=boundedPort<Kind,Source>("product.governed-strength",axis);
function marker(id:string,words:readonly string[]){
 const table=lexicalVocabulary<string,Token>([...new Set(words)],w=>lexVocabulary(w).map(t=>t.lower),tokenText<Token>("lower"));
 return boundedPort<{},Source>(id,{},declaredLexical(table,{},lexRead("source"),{source:"occurrence"}));
}
const connector=marker("product.strength-governor",productStrength.connectors);
const slash=marker("product.concentration-divider",["/"]);
const plus=marker("product.ingredient-plus",["+"]);
type Holder={formUnit:string|null;ocularPermit:boolean;liquid:boolean};
const holderLayout={formUnit:selectedFormUnit,ocularPermit:oneOf(false,true),liquid:oneOf(false,true)};
const holder=boundedPort<Holder,LocalNominal>("product.open-strength-holder",holderLayout);
type Bound={nominal:LocalNominal;content:Source};
const begun=boundedPort<Holder,Bound>("product.first-ingredient-of-holder",holderLayout);
const more=boundedPort<Holder,Bound>("product.continued-ingredients-of-holder",holderLayout);
const extra=boundedPort<{},Source>("product.marked-ingredient",{});

const holderFields={formUnit:fromLeft("formUnit"),ocularPermit:fromLeft("ocularPermit"),liquid:fromLeft("liquid")};
const multiplier=marker("product.presentation-count-marker",presentationMultiplierTokens);
const count=boundedPort<{},NumberValue>("product.presentation-count",{});
const divisor=boundedPort<{},Source>("product.concentration-volume",{});
const formulatedUnit=boundedPort<{formUnit:string|null;ocularPermit:boolean},{unit:Unit;strength:Source}>("product.formulated-unit",{formUnit:selectedFormUnit,ocularPermit:oneOf(false,true)});
const active=[is(slot(bareMeasure,"precision"),"point"),is(slot(bareMeasure,"positive"),true),isOneOf(slot(bareMeasure,"dimension"),"mass","biologic-activity")];
const volume=[is(slot(bareMeasure,"precision"),"point"),is(slot(bareMeasure,"positive"),true),is(slot(bareMeasure,"dimension"),"volume")];
function selected(q:LocalNominal,content:Source,liquid:boolean):LocalNominal{
 const text=content.text,labels=productStrength.labels,coding=liquid?productStrength.concentrationCoding:productStrength.coding;
 return {...q,...(liquid?{volumeMeasure:true as const}:{}),source:quantityExtent(q.source,content.last,"qualified-product"),
  argument:{...q.argument,components:[...(q.argument.components??[]),{role:"qualifier",text,coding}]},productStrength:{
  attachment:"administration",coding,text:labels.en+" "+text,
  i18n:{en:labels.en+" "+text,th:labels.th+" "+text},evidence:[{rule:"product.strength",lexicalCategory:"instruction",spans:[{...content.range,text}]}]}};
}
/** Bind the actual measured holder before its growing list. The original
 * Method/per-dose opening and the next genuine modifier or regional end
 * license opposite endpoints. Never join two independently growing lists. */
export function governedPresentationSeries(heads:readonly import("../../kernel").Port<any,any>[]){
 const rightFringe=clinicalSourceRegion.withEnds(...originalTimingOnsets,routeAtom,originalDaypart,eventGovernor,...heads).suffix;
 const clinicalHolder=clinicalSourceRegion.withStartsAfter(...heads,lexicalPerDose).prefix;
 return [
 ...([false,true] as const).map(liquid=>deriveBinary({id:"product.open-strength-holder/"+liquid,left:bareMeasure,right:connector,out:holder,fromRegion:clinicalHolder,
  leftRequires:liquid?volume:[isOneOf(slot(bareMeasure,"formUnit"),...distinctPresentations),is(slot(bareMeasure,"positive"),true)],assign:{...holderFields,liquid:literal(liquid)},selectedInputs:"left",realize:(_f,n)=>n.value})),
 deriveBinary({id:"product.first-ingredient-on-holder",left:holder,right:bareMeasure,out:begun,fromRegion:clinicalHolder,rightRequires:active,assign:holderFields,selectedInputs:"both",realize:(_f,q,n)=>({nominal:q.value,content:n.value.source})}),
 ...[slash,plus].map(mark=>deriveBinary({id:"product.marked-ingredient/"+mark.id,left:mark,right:bareMeasure,out:extra,rightRequires:active,assign:{},selectedInputs:"right",realize:(_f,_m,n)=>n.value.source})),
 ...[begun,more].map(left=>deriveBinary({id:"product.continued-ingredients/"+left.id,left,right:extra,out:more,fromRegion:clinicalHolder,assign:holderFields,selectedInputs:"both",realize:(_f,q,n)=>({nominal:q.value.nominal,content:quantityExtent(q.value.content,n.value.last,"ingredients")})})),
 deriveUnary({id:"product.complete-counted-ingredients",input:more,out:unmarkedQuantifiedNominal,fromRegion:rightFringe,requires:[is(slot(more,"liquid"),false)],assign:{formUnit:fromLeft("formUnit"),ocularPermit:fromLeft("ocularPermit"),quantity:literal(true),physical:literal("distinct-form"),basis:literal("ordinary"),runtime:literal(false)},selectedInputs:"left",realize:(_f,q)=>selected(q.value.nominal,q.value.content,false)}),
 deriveBinary({id:"product.complete-liquid-ingredients",left:more,right:divisor,out:unmarkedQuantifiedNominal,fromRegion:rightFringe,leftRequires:[is(slot(more,"liquid"),true)],assign:{formUnit:fromLeft("formUnit"),ocularPermit:fromLeft("ocularPermit"),quantity:literal(true),physical:literal("measure"),basis:literal("ordinary"),runtime:literal(true)},selectedInputs:"both",realize:(_f,q,d)=>selected(q.value.nominal,quantityExtent(q.value.content,d.value.last,"ingredients-concentration"),true)}),
];}
export const presentationStrength:GrammarFamily={lexicalPorts:[connector,slash,multiplier,plus],phraseRules:[
 deriveUnary({id:"product.ingredient-measure",input:bareMeasure,out:component,requires:active,assign:{kind:literal("active")},selectedInputs:"left",realize:(_f,q)=>q.value.source}),
 deriveBinary({id:"product.concentration-denominator",left:slash,right:bareMeasure,out:divisor,rightRequires:volume,assign:{},selectedInputs:"right",realize:(_f,_s,v)=>v.value.source}),
 deriveBinary({id:"product.mass-per-volume",left:bareMeasure,right:divisor,out:component,leftRequires:active,assign:{kind:literal("concentration")},selectedInputs:"both",realize:(_f,a,d)=>quantityExtent(a.value.source,d.value.last,"concentration")}),
 deriveBinary({id:"product.governed-ingredient",left:connector,right:component,out:qualified,assign:{kind:fromRight("kind")},selectedInputs:"right",realize:(_f,_c,o)=>o.value}),
 // The exact original opening/closing pair can mark the same modifier
 // as an overt governor; an unbracketed second dose cannot.
 deriveUnary({id:"product.parenthetical-strength",input:component,out:qualified,fromRegion:clinicalSourceRegion.exact,assign:{kind:fromLeft("kind")},selectedInputs:"left",realize:(_f,s)=>s.value}),
 deriveBinary({id:"product.strength-before-presentation",left:component,right:doseUnitTerm,out:formulatedUnit,
  leftRequires:[is(slot(component,"kind"),"active")],rightRequires:[isOneOf(slot(doseUnitTerm,"formUnit"),...distinctPresentations)],
  assign:{formUnit:fromRight("formUnit"),ocularPermit:fromRight("ocularPermit")},selectedInputs:"both",realize:(_f,s,u)=>({strength:s.value,unit:u.value})}),
 // A multiplier marks how many formulated presentations to give. It is
 // neither an ingredient conversion nor an administration frequency.
 deriveUnary({id:"product.stated-count",input:magnitude,out:count,requires:[is(slot(magnitude,"positive"),true)],assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"product.marked-count",left:magnitude,right:multiplier,out:count,leftRequires:[is(slot(magnitude,"positive"),true)],assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"product.number-of-formulated-units",left:count,right:formulatedUnit,out:unmarkedQuantifiedNominal,
  assign:{physical:literal("distinct-form"),formUnit:fromRight("formUnit"),ocularPermit:fromRight("ocularPermit"),quantity:literal(true),basis:literal("ordinary"),runtime:literal(false)},
  selectedInputs:"both",realize:(_f,n,u)=>{const q=physical(n.value,u.value.unit),bound=selected(q,u.value.strength,false);return {...bound,source:q.source};}}),
 ...([false,true] as const).map(liquid=>deriveBinary({id:liquid?"product.liquid-concentration":"product.counted-strength",left:bareMeasure,right:qualified,out:unmarkedQuantifiedNominal,
  leftRequires:liquid?volume:[isOneOf(slot(bareMeasure,"formUnit"),...distinctPresentations),is(slot(bareMeasure,"positive"),true)],
  rightRequires:[is(slot(qualified,"kind"),liquid?"concentration":"active")],
  assign:{physical:literal(liquid?"measure":"distinct-form"),formUnit:fromLeft("formUnit"),ocularPermit:fromLeft("ocularPermit"),quantity:fromLeft("quantity"),basis:literal("ordinary"),runtime:literal(liquid)},
  selectedInputs:"both",realize:(_f,q,d)=>selected(q.value,d.value,liquid)}))
]};
