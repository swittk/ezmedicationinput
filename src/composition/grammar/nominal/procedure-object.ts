import {boundedPort,deriveUnary,deriveBinary,declaredLexical,literal,slot} from "../../bounded";
import {uncoveredOriginalWords} from "../../vocabulary";
import {is} from "../../kernel";
import {LexKind} from "../../../lexer/token-types";
import type {Token} from "../../../parser-state";
import {AdviceArgumentRole as R} from "../../../types";
import type {Source,LocalNominal} from "../action/terms";
import {nominalDeterminer,determined} from "./determiner";
import {lexicalMeasuredHead,actionSlots} from "../action/certified-ports";
import {freshActionSlots} from "../action/slot-projection";
import {initialAction} from "../action/initial";
import {discharge} from "../action/discharge";

const gaps=uncoveredOriginalWords<Token>(["kind"],LexKind.Word);
export const literalProcedureObject=boundedPort<{},LocalNominal>("nominal.unclassified-words",{},
 declaredLexical<typeof gaps,{},Source,LocalNominal>(gaps,{}, {realize:({source})=>({source,argument:{role:R.Object,text:source.text,span:source.range}})}, {source:"occurrence"}));
export const knownProcedureObject=boundedPort<{},LocalNominal>("nominal.original-concrete-object",{});
const bare=boundedPort<{},LocalNominal>("nominal.procedure-object",{});
const noun=boundedPort<{},LocalNominal>("nominal.procedure-object-phrase",{});
export const procedureObjectRules=[
 ...[literalProcedureObject,knownProcedureObject].map(input=>deriveUnary({id:"nominal.object-reading/"+input.id,input,out:bare,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value})),
 deriveUnary({id:"nominal.unmarked-object",input:bare,out:noun,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"nominal.determined-object",left:nominalDeterminer,right:bare,out:noun,leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{},selectedInputs:"both",realize:(_f,d,n)=>determined(d.value,n.value)}),
 // The written finite care head can select a direct ordinary Object
 // before its governed complements. This reading is not a drug recipient.
 deriveBinary({id:"action.select-procedural-object",left:lexicalMeasuredHead,right:noun,out:actionSlots,leftRequires:[is(slot(lexicalMeasuredHead,"procedureObject"),true)],
  assign:{...freshActionSlots(),use:literal("none"),guard:literal("care"),productSlot:literal("neither"),siteSlot:literal("none"),route:literal(null),method:literal(false),material:literal("governed"),standingTimeEligible:literal(true)},
  selectedInputs:"both",realize:(_f,h,n)=>{const a=discharge({action:initialAction(h.value)},n.value,n.value.argument.role).action;
   return {...a,procedureObject:n.value,method:undefined,route:undefined};}})
];
