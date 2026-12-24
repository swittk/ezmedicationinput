import {boundedPort,declaredLexical,deriveUnary,fromLeft,lexRead,literal} from "../../bounded";
import {requiresComplement} from "../../kernel";
import {literalSpelling} from "../../lexical-spelling";
import {surfaceTerms} from "../../language-surfaces";
import type {GrammarFamily} from "../../family";
import type {sourceOccurrence} from "../../original-source";
import {negativeOperator,originalNegative} from "./negative-source";
import type {NegativeOperator} from "./signed-result";
import {indicationLeadLayout,indicationOperator,type IndicationLead} from "../indication";
type Physical=ReturnType<typeof sourceOccurrence>;
export interface MedicationProhibitionForm {readonly surface:string}
export type MedicationIndicationLead={readonly surface:string;readonly conditional?:boolean;readonly finite?:boolean}&
 ({readonly kind:"plain";readonly standalone?:boolean}|{readonly kind:"onset";readonly standalone?:never});
const spelling=literalSpelling({text:["surface"],mode:"fold-whitespace",caseFold:true});
/** Only the language's physically matched operator is new. Original shared
 * negation/indication productions still decide which finite head, actual
 * finding or independent clinical target it can govern. */
export function registeredScopeForms(locale:string,negative:readonly MedicationProhibitionForm[],leads:readonly MedicationIndicationLead[]):GrammarFamily{
 const lex:GrammarFamily["lexicalPorts"][number][]=[],rules:GrammarFamily["phraseRules"][number][]=[];
 if(negative.length){
  const table=surfaceTerms(negative,locale),p=requiresComplement(boundedPort<{},NegativeOperator>("locale."+locale+".prohibition",{},
   declaredLexical<typeof table,{},Physical,NegativeOperator>(table,{},{realize:({source})=>originalNegative(source)},{source:"occurrence",spelling})));
  lex.push(p);rules.push(deriveUnary({id:p.id+".governor",input:p,out:negativeOperator,assign:{prohibits:literal(true)},selectedInputs:"left",realize:(_f,n)=>n.value}));
 }
 if(leads.length){
  const rows=leads.map(r=>({...r,standalone:!!r.standalone,conditional:!!r.conditional,finite:!!r.finite})),table=surfaceTerms(rows,locale);
  type Facet=Omit<IndicationLead,"range">;
  const p=requiresComplement(boundedPort<Facet,IndicationLead>("locale."+locale+".indication-lead",indicationLeadLayout,
   declaredLexical<typeof table,Facet,Physical,IndicationLead>(table,{kind:lexRead("row","kind"),standalone:lexRead("row","standalone"),conditional:lexRead("row","conditional"),finite:lexRead("row","finite")},
     {realize:({source,match})=>({...match.row,range:source.range})},{source:"occurrence",spelling})));
  lex.push(p);rules.push(deriveUnary({id:p.id+".governor",input:p,out:indicationOperator,
   assign:{kind:fromLeft("kind"),standalone:fromLeft("standalone"),conditional:fromLeft("conditional"),finite:fromLeft("finite")},selectedInputs:"left",realize:(_f,n)=>n.value}));
 }
 return {lexicalPorts:lex,phraseRules:rules};
}
