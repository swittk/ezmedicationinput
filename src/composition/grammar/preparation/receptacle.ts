import {supplierKinds} from "./valence";
import {boundedPort,declaredLexical,deriveBinary,deriveUnary,lexicalVocabulary,fromRight,literal,slot,tokenText} from "../../bounded";
import {is,isOneOf} from "../../kernel";
import type {GrammarFamily} from "../../family";
import {AdviceArgumentRole as R,type ParseOptions,type AdviceRelation} from "../../../types";
import type {Token} from "../../../parser-state";
import {lexInput as spell} from "#stock/spellings";
import {DESTINATION_NOUN_I18N} from "../../../hpsg/lexical-classes";
import {listAdviceRelationDefinitions} from "../../../relation-terminology";
import type {Operator} from "../anatomy/locations";
import {resolveMedicationInstructionConcept} from "../../../instruction-concept-terminology";
import {literalSpelling} from "../../lexical-spelling";
import {knownProcedureObject,classifiedObject} from "../nominal/procedure-object";
import {qualifiedReference,referenceable} from "../nominal/reference";
import {nominalDeterminer,determined} from "../nominal/determiner";
import {op} from "../anatomy/locations";
import {quantityExtent} from "../quantity/number-ports";
import {unclassifiedWords} from "../nominal/source";
import {holdingNoun} from "../material/operand";
import {actionSlots,openActionSlots,flag} from "../action/certified-ports";
import {discharge} from "../action/discharge";
import {forwardSlots} from "../action/slot-projection";
import type {LocalNominal,Source} from "../action/terms";

/** Material is available from an explicitly registered holding surface or
 * vessel, not from an arbitrary anatomical destination, word or unit. */
const noun=boundedPort<{committed:boolean},LocalNominal>("product.destination-np",{committed:flag});
const located=boundedPort<{committed:boolean},LocalNominal>("product.governed-destination",{committed:flag});
const destinationMarker=boundedPort<{},Operator>("product.destination-marker",{});
const profiles:{surface:string;relation:AdviceRelation;words:string[]}[]=[];
for(const d of listAdviceRelationDefinitions()){
 if(d.semanticClass!=="locative")continue;
 const forms=d.realizationProfiles.transfer;
 if(forms)for(const locale of Object.keys(forms)){const surface=forms[locale];if(surface)profiles.push({surface,relation:d.relation,words:spell(surface).map(t=>t.lower)});}
}
const profileTable=lexicalVocabulary<typeof profiles[number],Token>(profiles,r=>r.words,tokenText<Token>("lower"));
const transferMarker=boundedPort<{},Operator>("product.locative-transfer-spelling",{},declaredLexical<typeof profileTable,{},Source,Operator>(profileTable,{},
 {realize:({match,source})=>({source,governor:match.row.relation})},{source:"occurrence",spelling:literalSpelling({text:["surface"],mode:"loose-phrase",caseFold:true})}));
export function vesselGrammar(o?:ParseOptions):GrammarFamily{
 const rows=[...DESTINATION_NOUN_I18N].filter(([surface])=>!resolveMedicationInstructionConcept(surface,o)).map(([surface,i18n])=>({surface,i18n,words:spell(surface).map(t=>t.lower)}));
 const t=lexicalVocabulary<typeof rows[number],Token>(rows,r=>r.words,tokenText<Token>("lower"));
 const original=boundedPort<{},LocalNominal>("product.authored-vessel",{},declaredLexical<typeof t,{},Source,LocalNominal>(t,{},
  {realize:({match,source})=>({source,argument:{role:R.Container,text:source.text,i18n:{en:match.row.surface,...match.row.i18n},span:source.range}})},
  {source:"occurrence",spelling:literalSpelling({text:["surface"],mode:"fold-whitespace",caseFold:true})}));
 return {lexicalPorts:[original,transferMarker],phraseRules:[
  deriveUnary({id:"product.locative-destination-marker",input:op,out:destinationMarker,requires:[isOneOf(slot(op,"use"),"interior","exterior")],assign:{},selectedInputs:"left",realize:(_f,g)=>g.value}),
  deriveUnary({id:"product.transfer-destination-marker",input:transferMarker,out:destinationMarker,assign:{},selectedInputs:"left",realize:(_f,g)=>g.value}),
  deriveUnary({id:"product.vessel-word",input:original,out:knownProcedureObject,assign:{wholeCaller:literal(false),operation:literal(false),contact:literal(false),containerEligible:literal(true),nonmedication:literal(true)},selectedInputs:"left",realize:(_f,x)=>x.value}),
  deriveUnary({id:"product.registered-container",input:classifiedObject,out:holdingNoun,requires:[is(slot(classifiedObject,"containerEligible"),true)],assign:{},selectedInputs:"left",realize:(_f,x)=>x.value}),
  deriveUnary({id:"product.bare-receptacle",input:holdingNoun,out:noun,assign:{committed:literal(false)},selectedInputs:"left",realize:(_f,x)=>x.value}),
  deriveBinary({id:"product.determined-receptacle",left:nominalDeterminer,right:holdingNoun,out:noun,leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{committed:literal(false)},selectedInputs:"both",realize:(_f,d,x)=>{const n=determined(d.value,x.value);return {...n,argument:{...n.argument,text:n.source.text,span:n.source.range}};}}),
  deriveUnary({id:"product.referenceable-receptacle",input:holdingNoun,out:referenceable,assign:{kind:literal("receptacle")},selectedInputs:"left",realize:(_f,x)=>x.value}),
  deriveUnary({id:"product.possessed-receptacle",input:qualifiedReference,out:noun,requires:[is(slot(qualifiedReference,"kind"),"receptacle")],assign:{committed:literal(false)},selectedInputs:"left",realize:(_f,x)=>x.value}),
  deriveUnary({id:"product.unknown-destination-nominal",input:unclassifiedWords,out:noun,assign:{committed:literal(true)},selectedInputs:"left",realize:(_f,x)=>({source:x.value,argument:{role:R.Destination,text:x.value.text,span:x.value.range}})}),
  deriveBinary({id:"product.locate-material-in-receptacle",weight:1,left:destinationMarker,right:noun,out:located,assign:{committed:fromRight("committed")},selectedInputs:"both",realize:(_f,g,x)=>({...x.value,source:quantityExtent(g.value.source,x.value.source.last,"located-receptacle"),governor:g.value.source,argument:{...x.value.argument,relation:g.value.governor}})}),
  deriveBinary({id:"product.select-receptacle",left:actionSlots,right:located,out:openActionSlots,leftRequires:[isOneOf(slot(actionSlots,"productSlot"),...supplierKinds),is(slot(actionSlots,"siteSlot"),"destination"),is(slot(actionSlots,"selectedSite"),false)],assign:{...forwardSlots(),siteSlot:literal("none"),selectedSite:fromRight("committed")},selectedInputs:"both",realize:(_f,a,n)=>discharge({action:a.value},n.value,R.Destination).action})
 ]};
}
