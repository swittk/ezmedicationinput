import { AdviceArgumentRole, AdviceRelation, type AdviceArgument, type TextRange, type MedicationCondition } from "../../../types";
import type { CompositionSourceContext } from "../../source-context";
import type { HpsgInstructionConditionDaughter } from "../../../hpsg/signature";
import { medicationConditionAtomLexeme, medicationConditionLexicalFeatures, medicationGuardLeadLexeme } from "../../../medication-condition";
import { resolveSymptomDefinition, symptomSurfaceState } from "../../../symptom-terminology";
import { getInstructionActionLocaleAdapter } from "../../../instruction-locale-providers";
import { inferMedicationLocale } from "../../../locale-detection";
import { LexKind } from "../../../lexer/token-types";
import {boundedPort,lexicalFact,oneOf,original,deriveBinary,fromLeft,fromRight} from "../../bounded";
import { lexeme, port, type Lexeme } from "../../kernel";

export interface Lead { readonly relation: AdviceRelation; readonly range: TextRange; readonly restrictive?: true }
export interface Finding { readonly argument: AdviceArgument; readonly range: TextRange; readonly state?:MedicationCondition }
export interface LeadFacet {readonly relation:AdviceRelation.If|AdviceRelation.Unless}
export interface FindingFacet {readonly known:boolean; readonly source:object}
export interface GuardFacet extends LeadFacet,FindingFacet {}
const relation=oneOf(AdviceRelation.If,AdviceRelation.Unless),known=oneOf(false,true),source=original();
export const conditionLeadPort=boundedPort<LeadFacet,Lead>("directive-scope.condition-lead",{relation},{lexical:"span"});
export const consequentPort=port<object>("directive-scope.consequent-operator",s=>[s]);
export const findingPort=boundedPort<FindingFacet,Finding>("directive-scope.registered-finding",{known,source},{lexical:"span"});
export const guardPort=boundedPort<GuardFacet,HpsgInstructionConditionDaughter>("directive-scope.guard",{relation,known,source});
/** The live result contains only a finite relation/state class and the
 * authenticated original predicate occurrence. Code, wording, span and
 * observation payload can be recovered only from the selected daughters. */
export const conditionRules=[
  deriveBinary({id:"directive-scope.condition",left:conditionLeadPort,right:findingPort,out:guardPort,
    assign:{relation:fromLeft("relation"),known:fromRight("known"),source:fromRight("source")},
    realize:(_f,{value:lead},{value:finding})=>({relation:lead.relation,text:finding.argument.text,
      sourceStart:lead.range.start,sourceEnd:finding.range.end,predicate:finding.argument,clinicalCondition:finding.state,
      ...(lead.restrictive?{restrictive:true as const}:{})})})
];
export function conditionLexicalReceipts(c:CompositionSourceContext) {
  const out:(Lexeme<LeadFacet>|Lexeme<FindingFacet>|Lexeme<object>)[]=[];
  const {tokens,limit}=c, input=c.state.input;
  const locale=c.options?.locale??inferMedicationLocale(input)??"en";
  const language=medicationConditionLexicalFeatures(locale);
  const overt=getInstructionActionLocaleAdapter(locale)?.affirmativeAlternativePrefix?.trim();
  const ends=new Map<number,number>();
  for(let i=0;i<limit;i++) ends.set(tokens[i].sourceEnd,i+1);
  for(let i=0;i<limit;i++) {
    const first=tokens[i], start=first.sourceStart;
    if(overt && first.original.toLowerCase()===overt.toLowerCase()) out.push(lexeme<object>(consequentPort,i,i+1,first,first));
    const marker=medicationGuardLeadLexeme(input.slice(start),true,language,"prefix");
    if(marker && marker.start===0) {
      let end=start+marker.end;
      while(end>start && /\s/u.test(input[end-1])) end--;
      const j=ends.get(end);
      if(j!==undefined && j>i){
        const relation=marker.marker==="unless"?AdviceRelation.Unless:AdviceRelation.If;
        out.push(lexicalFact(conditionLeadPort,i,j,{relation},first,{relation,range:{start,end},
          ...(marker.marker==="only-if"?{restrictive:true as const}:{})}));
      }
    }
    // Only registered lexical prefixes may extend: never search for a
    // consequent, signed action or preferred clinical result here.
    for(let j=i;j<limit;j++) {
      if(tokens[j].kind===LexKind.Punctuation || tokens[j].kind===LexKind.Separator)break;
      const end=tokens[j].sourceEnd,text=input.slice(start,end);
      const state=symptomSurfaceState(text,c.options?.symptomMap);
      const other=c.options?.prnReasonMap?symptomSurfaceState(text,c.options.prnReasonMap):0;
      if(!state&&!other) break;
      if(state!==2&&other!==2)continue;
      const definition=resolveSymptomDefinition(text,c.options?.symptomMap,c.options?.prnReasonMap);
      if(!definition)continue;
      const range={start,end};
      const argument:AdviceArgument={role:AdviceArgumentRole.Condition,text,span:range,
        ...(definition.coding?{coding:definition.coding}:{}),...(definition.i18n?{i18n:definition.i18n}:{})};
      const expr=medicationConditionAtomLexeme(text,language).expression;
      const clinical=expr?.kind==="predicate" && expr.value.kind==="state"?{...expr.value,
        ...(definition.coding?.system && definition.coding.code?{finding:{...definition.coding,system:definition.coding.system,code:definition.coding.code}}:{})}:undefined;
      out.push(lexicalFact<FindingFacet,Finding>(findingPort,i,j+1,{known:!!clinical,source:first},first,{argument,range,state:clinical}));
    }
  }
  return out;
}
