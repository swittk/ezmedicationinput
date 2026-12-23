import { AdviceArgumentRole, AdviceRelation, type AdviceArgument, type TextRange, type MedicationCondition } from "../../../types";
import type { CompositionSourceContext } from "../../source-context";
import type { HpsgInstructionConditionDaughter } from "../../../hpsg/signature";
import { medicationConditionAtomLexeme } from "../../../medication-condition";
import { resolveSymptomDefinition, symptomVocabularySurfaces, normalizeSymptomKey } from "../../../symptom-terminology";
import {conditionSources,leadSource,consequentSource} from "./guard-source";

import {lexInput} from "../../../lexer/lex";
import type {LexToken} from "../../../lexer/token-types";
import type {ParseOptions,SymptomDefinition} from "../../../types";
import {boundedPort,mappedLexical,lexicalVocabulary,tokenText,oneOf,original,deriveBinary,fromLeft,fromRight} from "../../bounded";
import {sourceOccurrence} from "../../original-source";


export interface Lead { readonly relation: AdviceRelation; readonly range: TextRange; readonly restrictive?: true }
export interface Finding { readonly argument: AdviceArgument; readonly range: TextRange; readonly state?:MedicationCondition }
export interface LeadFacet {readonly relation:AdviceRelation.If|AdviceRelation.Unless}
export interface FindingFacet {readonly known:boolean; readonly source:object}
export interface GuardFacet extends LeadFacet,FindingFacet {}
const relation=oneOf(AdviceRelation.If,AdviceRelation.Unless),known=oneOf(false,true),source=original();
export const conditionLeadPort=boundedPort<LeadFacet,Lead>("directive-scope.condition-lead",{relation},
  mappedLexical(leadSource,m=>({facet:{relation:m.row.relation as LeadFacet["relation"]},value:m.row})));
export const consequentPort=boundedPort<{},object>("directive-scope.consequent-operator",{},mappedLexical(consequentSource,m=>({facet:{},value:m.row})));

export const guardPort=boundedPort<GuardFacet,HpsgInstructionConditionDaughter>("directive-scope.guard",{relation,known,source});
/** The live result contains only a finite relation/state class and the
 * authenticated original predicate occurrence. Code, wording, span and
 * observation payload can be recovered only from the selected daughters. */
function registeredConditionRules(findingPort:ReturnType<typeof boundedPort<FindingFacet,Finding>>) {return [
  deriveBinary({id:"directive-scope.condition",left:conditionLeadPort,right:findingPort,out:guardPort,
    assign:{relation:fromLeft("relation"),known:fromRight("known"),source:fromRight("source")},
    realize:(_f,{value:lead},{value:finding})=>({relation:lead.relation,text:finding.argument.text,
      sourceStart:lead.range.start,sourceEnd:finding.range.end,predicate:finding.argument,clinicalCondition:finding.state,
      ...(lead.restrictive?{restrictive:true as const}:{})})})
];}
type CatalogOptions=Pick<ParseOptions,"symptomMap"|"prnReasonMap">;
/** A configured catalog is finite at installation, without a maximum surface
 * length. Immutable trie receipts bound incidence of arbitrary-length leads. */
export function registeredConditionVocabulary(catalog?:CatalogOptions) {
  const keys=new Set(symptomVocabularySurfaces());
  for(const map of [catalog?.symptomMap,catalog?.prnReasonMap])if(map)for(const key of symptomVocabularySurfaces(map))keys.add(key);
  type Entry={tokens:string[];surface:string;definition:SymptomDefinition};
  const entries:Entry[]=[];
  for(const key of keys){
    const tokens=lexInput(key).map(t=>t.lower);
    const definition=resolveSymptomDefinition(key,catalog?.symptomMap,catalog?.prnReasonMap);
    if(tokens.length && tokens.every(t=>!!t) && definition)entries.push({tokens,surface:key,definition});
  }
  const vocabulary=lexicalVocabulary<(typeof entries)[number],LexToken>(entries,s=>s.tokens,tokenText<LexToken>("lower"));
  const findingPort=boundedPort<FindingFacet,Finding>("directive-scope.registered-finding",{known,source},
    mappedLexical(vocabulary,(match,c:CompositionSourceContext,evidence:ReturnType<typeof sourceOccurrence>)=>{
      const {text,range}=evidence,definition=match.row.definition;
      const language=conditionSources(c).language;
      const argument:AdviceArgument={role:AdviceArgumentRole.Condition,text,span:range,
        ...(definition.coding?{coding:definition.coding}:{}),...(definition.i18n?{i18n:definition.i18n}:{})};
      const expr=medicationConditionAtomLexeme(text,language).expression;
      const state=expr?.kind==="predicate" && expr.value.kind==="state"?{...expr.value,
        ...(definition.coding?.system && definition.coding.code?{finding:{...definition.coding,system:definition.coding.system,code:definition.coding.code}}:{})}:undefined;
      return {facet:{known:!!state,source:evidence as object},value:{argument,range,state}};
    },{accept:(m,c,evidence:ReturnType<typeof sourceOccurrence>)=>
      c.options?.symptomMap===catalog?.symptomMap && c.options?.prnReasonMap===catalog?.prnReasonMap &&
      normalizeSymptomKey(evidence.text)===m.row.surface}));
  return {conditionRules:registeredConditionRules(findingPort),findingPort,vocabulary};
}
export const stockConditionVocabulary=registeredConditionVocabulary();
export const {conditionRules,findingPort}=stockConditionVocabulary;

