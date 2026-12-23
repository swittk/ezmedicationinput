import { AdviceArgumentRole, AdviceRelation, type AdviceArgument, type TextRange, type MedicationCondition } from "../../../types";
import type { CompositionSourceContext } from "../../source-context";
import type { HpsgInstructionConditionDaughter } from "../../../hpsg/signature";
import { medicationConditionAtomLexeme, medicationConditionLexicalFeatures, medicationGuardLeadLexeme } from "../../../medication-condition";
import { resolveSymptomDefinition, symptomVocabularySurfaces } from "../../../symptom-terminology";
import { getInstructionActionLocaleAdapter } from "../../../instruction-locale-providers";
import { inferMedicationLocale } from "../../../locale-detection";
import {lexInput} from "../../../lexer/lex";
import type {LexToken} from "../../../lexer/token-types";
import type {ParseOptions} from "../../../types";
import {boundedPort,lexicalVocabulary,tokenText,oneOf,original,deriveBinary,fromLeft,fromRight} from "../../bounded";
import {originalFact,sourceOccurrence} from "../../original-source";
import { type Lexeme } from "../../kernel";

export interface Lead { readonly relation: AdviceRelation; readonly range: TextRange; readonly restrictive?: true }
export interface Finding { readonly argument: AdviceArgument; readonly range: TextRange; readonly state?:MedicationCondition }
export interface LeadFacet {readonly relation:AdviceRelation.If|AdviceRelation.Unless}
export interface FindingFacet {readonly known:boolean; readonly source:object}
export interface GuardFacet extends LeadFacet,FindingFacet {}
const relation=oneOf(AdviceRelation.If,AdviceRelation.Unless),known=oneOf(false,true),source=original();
export const conditionLeadPort=boundedPort<LeadFacet,Lead>("directive-scope.condition-lead",{relation},{lexical:"span"});
export const consequentPort=boundedPort<{},object>("directive-scope.consequent-operator",{},{lexical:"unit"});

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
  const entries:{tokens:string[]}[]=[],surfaces=new Set<string>();
  for(const key of keys){
    const tokens=lexInput(key).map(t=>t.lower);
    const sig=JSON.stringify(tokens);if(!tokens.length || tokens.some(t=>!t) || surfaces.has(sig))continue;
    surfaces.add(sig);entries.push({tokens});
  }
  const vocabulary=lexicalVocabulary<(typeof entries)[number],LexToken>(entries,s=>s.tokens,tokenText<LexToken>("lower"));
  const findingPort=boundedPort<FindingFacet,Finding>("directive-scope.registered-finding",{known,source},{lexical:vocabulary});
  const conditionRules=registeredConditionRules(findingPort);
  function conditionLexicalReceipts(c:CompositionSourceContext) {
  const out:(Lexeme<LeadFacet>|Lexeme<FindingFacet>|Lexeme<object>)[]=[];
  const {tokens,limit}=c, input=c.state.input;
  const locale=c.options?.locale??inferMedicationLocale(input)??"en";
  const language=medicationConditionLexicalFeatures(locale);
  const overt=getInstructionActionLocaleAdapter(locale)?.affirmativeAlternativePrefix?.trim();
  const ends=new Map<number,number>();
  for(let i=0;i<limit;i++) ends.set(tokens[i].sourceEnd,i+1);
  for(let i=0;i<limit;i++) {
    const first=tokens[i], start=first.sourceStart;
    if(overt && first.original.toLowerCase()===overt.toLowerCase()) out.push(originalFact<{},object>(c,consequentPort,i,i+1,{},first,first));
    const marker=medicationGuardLeadLexeme(input.slice(start),true,language,"prefix");
    if(marker && marker.start===0) {
      let end=start+marker.end;
      while(end>start && /\s/u.test(input[end-1])) end--;
      const j=ends.get(end);
      if(j!==undefined && j>i){
        const relation=marker.marker==="unless"?AdviceRelation.Unless:AdviceRelation.If;
        out.push(originalFact(c,conditionLeadPort,i,j,{relation},sourceOccurrence(c,"guard-lead",i,j),{relation,range:{start,end},
          ...(marker.marker==="only-if"?{restrictive:true as const}:{})}));
      }
    }
    for(const match of vocabulary.at(tokens,i)){
      if(match.end>limit)continue;
      const end=tokens[match.end-1].sourceEnd,text=input.slice(start,end);
      const definition=resolveSymptomDefinition(text,c.options?.symptomMap??catalog?.symptomMap,c.options?.prnReasonMap??catalog?.prnReasonMap);
      if(!definition)continue;
      const range={start,end};
      const argument:AdviceArgument={role:AdviceArgumentRole.Condition,text,span:range,
        ...(definition.coding?{coding:definition.coding}:{}),...(definition.i18n?{i18n:definition.i18n}:{})};
      const expr=medicationConditionAtomLexeme(text,language).expression;
      const clinical=expr?.kind==="predicate" && expr.value.kind==="state"?{...expr.value,
        ...(definition.coding?.system && definition.coding.code?{finding:{...definition.coding,system:definition.coding.system,code:definition.coding.code}}:{})}:undefined;
      const evidence=sourceOccurrence(c,"registered-finding",i,match.end);
      out.push(originalFact<FindingFacet,Finding>(c,findingPort,i,match.end,{known:!!clinical,source:evidence},evidence,{argument,range,state:clinical},0,match));
    }
  }
  return out;
  }
  return {conditionRules,conditionLexicalReceipts,findingPort,vocabulary};
}
export const stockConditionVocabulary=registeredConditionVocabulary();
export const {conditionRules,conditionLexicalReceipts,findingPort}=stockConditionVocabulary;

