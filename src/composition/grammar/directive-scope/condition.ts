import {unresolvedWording} from "../program/residual";
import {nominalDeterminer} from "../nominal/determiner";
import {unclassifiedWords} from "../nominal/source";
import {is} from "../../kernel";
import {slot} from "../../bounded";
import {observedFinding,measuredConditional} from "../indication/observation-ports";
import {measuredPredicates} from "../finding/measurement";
import {finiteFindingGrammar} from "../finding/finite-state";
import {requiresComplement} from "../../kernel";
import { AdviceArgumentRole, AdviceRelation, type AdviceArgument, type TextRange, type MedicationCondition } from "../../../types";
import {clinicalFindingPort,predicatedFinding,clinicalPredicate,findingLayout,type Finding,type FindingFacet} from "../finding";
import {literalSpelling} from "../../lexical-spelling";
import type { HpsgInstructionConditionDaughter } from "../../../hpsg/signature";
import { medicationConditionAtomLexeme } from "../../../medication-condition";
import { selectedSymptomDefinition, symptomVocabularySurfaces } from "../../../symptom-terminology";
import {coordinatedPredicates} from "../finding/coordination";
import {registeredGuardHeads} from "./guard-source";

import {lexInput as lexVocabulary} from "#stock/spellings";
import type {LexToken} from "../../../lexer/token-types";
import type {ParseOptions,SymptomDefinition} from "../../../types";
import {boundedPort,declaredLexical,lexRead,lexicalVocabulary,tokenText,oneOf,literal,deriveUnary,deriveBinary,fromLeft,fromRight} from "../../bounded";
import {sourceOccurrence} from "../../original-source";


export interface Lead { readonly relation: AdviceRelation; readonly range: TextRange; readonly restrictive?: true }
export interface LeadFacet {readonly restrictive:boolean;readonly relation:AdviceRelation.If|AdviceRelation.Unless}
export interface GuardFacet extends Pick<LeadFacet,"relation">,Pick<FindingFacet,"known"> {}
const relation=oneOf(AdviceRelation.If,AdviceRelation.Unless),{known,source}=findingLayout;
export const guardPort=boundedPort<GuardFacet,HpsgInstructionConditionDaughter>("directive-scope.guard",{relation,known});
/** The live result contains only a finite relation/state class and the
 * authenticated original predicate occurrence. Code, wording, span and
 * observation payload can be recovered only from the selected daughters. */
function registeredConditionRules(conditionLeadPort:ReturnType<typeof registeredGuardHeads>["conditionLeadPort"],findingPort:ReturnType<typeof boundedPort<FindingFacet,Finding>>,consequentPort:ReturnType<typeof registeredGuardHeads>["consequentPort"]) {return [
  // A genuine conditional governor with an unclassified complement remains
  // attached to its original administration but never licenses a predicate.
  deriveBinary({id:"directive-scope.unresolved-conditional-wording",left:conditionLeadPort,right:unclassifiedWords,out:unresolvedWording,
    assign:{closed:literal(false)},selectedInputs:"both",realize:(_f,l,r)=>({review:"adjacent" as const,range:{start:l.value.range.start,end:r.value.range.end},
      tokens:{start:l.start,end:r.end}})}),
  deriveBinary({id:"indication.observed-condition",left:conditionLeadPort,right:observedFinding,out:measuredConditional,
    leftRequires:[is(slot(conditionLeadPort,"relation"),AdviceRelation.If),is(slot(conditionLeadPort,"restrictive"),false)],
    assign:{},selectedInputs:"both",realize:(_f,l,r)=>({range:{start:l.value.range.start,end:r.value.range.end},conditional:true as const,finding:r.value})}),
  deriveUnary({id:"finding.original",selectedInputs:"left",input:findingPort,out:clinicalFindingPort,assign:{known:fromLeft("known"),source:fromLeft("source")},realize:(_f,n)=>n.value}),
  // The article closes the original nominal only; it does not assert that
  // the patient has the finding or introduce a second indication.
  deriveBinary({id:"finding.determined-nominal",left:nominalDeterminer,right:findingPort,out:clinicalFindingPort,
    leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{known:fromRight("known"),source:fromRight("source")},selectedInputs:"both",
    realize:(_f,det,n)=>{const v=n.value,range={start:det.value.range.start,end:v.range.end},text=v.input.slice(range.start,range.end);
     return {...v,range,argument:{...v.argument,span:range,text},state:v.state&&{...v.state,text}};}}),
  deriveUnary({id:"finding.state-proposition",input:predicatedFinding,out:clinicalPredicate,assign:{variable:literal(false),known:fromLeft("known")},selectedInputs:"left",
    realize:(_f,n)=>({input:n.value.input,argument:n.value.argument,condition:n.value.state,text:n.value.argument.text,range:n.value.range})}),
  ...coordinatedPredicates(conditionLeadPort,guardPort,consequentPort)

];}
type CatalogOptions=Pick<ParseOptions,"symptomMap"|"prnReasonMap"|"locale">;
/** A configured catalog is finite at installation, without a maximum surface
 * length. Immutable trie receipts bound incidence of arbitrary-length leads. */
export function registeredConditionVocabulary(catalog?:CatalogOptions) {
  const {conditionLeadPort,consequentPort,language}=registeredGuardHeads(catalog?.locale??"en");
  requiresComplement(conditionLeadPort);requiresComplement(consequentPort);
  const keys=new Set(symptomVocabularySurfaces());
  for(const map of [catalog?.symptomMap,catalog?.prnReasonMap])if(map)for(const key of symptomVocabularySurfaces(map))keys.add(key);
  type Entry={tokens:string[];surface:string;definition:SymptomDefinition;known:boolean;state?:Extract<MedicationCondition,{kind:"state"}>};
  const entries:Entry[]=[];
  for(const key of keys){
    const tokens=lexVocabulary(key).map(t=>t.lower);
    const match=selectedSymptomDefinition(key,catalog?.symptomMap,catalog?.prnReasonMap);
    const definition=match?.definition;
    if(!tokens.length || !tokens.every(t=>!!t) || !definition)continue;
    const expr=medicationConditionAtomLexeme(key,language).expression;
    const state=expr?.kind==="predicate" && expr.value.kind==="state"?expr.value:undefined;
    // Only the original stock dictionary declares its canonical name English.
    // Do not treat a configured term or arbitrary Coding.display as an English label.
    const wording=match?.stock&&definition.text?{en:definition.text,...definition.i18n}:definition.i18n;
    entries.push({tokens,surface:key,definition:{...definition,i18n:wording},known:!!state,state});
  }
  const vocabulary=lexicalVocabulary<(typeof entries)[number],LexToken>(entries,s=>s.tokens,tokenText<LexToken>("lower"));
  const findingPort=boundedPort<FindingFacet,Finding>("directive-scope.registered-finding",{known,source},
    declaredLexical<typeof vocabulary,FindingFacet,ReturnType<typeof sourceOccurrence>,Finding>(vocabulary,
      {known:lexRead("row","known"),source:lexRead("source")},{realize:({match,source:evidence})=>{
      const {text,range}=evidence,{state,definition}=match.row;
      const argument:AdviceArgument={role:AdviceArgumentRole.Condition,text,span:range,
        ...(definition.coding?{coding:definition.coding}:{}),...(definition.i18n?{i18n:definition.i18n}:{})};
      return {argument,range,origin:evidence,lemma:definition.text?.toLowerCase()??definition.coding?.display?.toLowerCase(),input:evidence.input,normalized:match.row.surface,state:state&&{...state,text,
        ...(definition.coding?.system && definition.coding.code?{finding:{...definition.coding,system:definition.coding.system,code:definition.coding.code}}:{})}};
    }},{source:"occurrence",spelling:literalSpelling({text:["surface"],mode:"loose-phrase",caseFold:true})}));
  const finite=finiteFindingGrammar(language,catalog?.locale??"en");
  const m=measuredPredicates(language,catalog?.locale??"en");
  return {statePorts:[...finite.lexicalPorts,...m.lexicalPorts],conditionRules:[...m.phraseRules,...finite.phraseRules,...registeredConditionRules(conditionLeadPort,findingPort,consequentPort)],findingPort,vocabulary,conditionLeadPort,consequentPort};
}
export const stockConditionVocabulary=registeredConditionVocabulary();
export const {conditionRules,findingPort,conditionLeadPort,consequentPort}=stockConditionVocabulary;

