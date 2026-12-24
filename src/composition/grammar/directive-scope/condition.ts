import {frontedUnassessedGuard} from "./unassessed";
import type {OriginalResidual} from "../../domain";
import {originalConditionalBoundary} from "../coordination/overt-command";
import {unresolvedWording,unresolvedLocalModifier} from "../program/residual";
import {nominalDeterminer} from "../nominal/determiner";
import {is} from "../../kernel";
import {slot} from "../../bounded";
import {observedFinding,measuredConditional} from "../indication/observation-ports";
import {measuredPredicates} from "../finding/measurement";
import {finiteFindingGrammar,unassessedState} from "../finding/finite-state";
import {requiresComplement} from "../../kernel";
import { AdviceArgumentRole, AdviceRelation, type AdviceArgument, type TextRange, type MedicationCondition } from "../../../types";
import {clinicalFindingPort,predicatedFinding,clinicalPredicate,findingPredicate,findingLayout,type Finding,type FindingFacet} from "../finding";
import {literalSpelling} from "../../lexical-spelling";
import type { HpsgInstructionConditionDaughter } from "../../../hpsg/signature";
import { medicationConditionAtomLexeme } from "../../../medication-condition";
import { selectedSymptomDefinition, normalizeSymptomKey, symptomVocabularySurfaces, symptomClauseSurfaces } from "../../../symptom-terminology";
import {coordinatedPredicates} from "../finding/coordination";
import {alternativeLead} from "./alternative-source";
import {registeredGuardHeads,selectedConsequent} from "./guard-source";

import {lexInput as lexVocabulary} from "#stock/spellings";
import type {LexToken} from "../../../lexer/token-types";
import type {ParseOptions,SymptomDefinition} from "../../../types";
import {boundedPort,declaredLexical,lexRead,lexicalVocabulary,tokenText,oneOf,literal,deriveUnary,deriveBinary,fromLeft,fromRight} from "../../bounded";
import {sourceOccurrence} from "../../original-source";


export interface Lead { readonly relation: AdviceRelation; readonly range: TextRange; readonly restrictive?: true }
export interface LeadFacet {readonly restrictive:boolean;readonly relation:AdviceRelation.If|AdviceRelation.Unless}
export interface GuardFacet extends Pick<LeadFacet,"relation">,Pick<FindingFacet,"known"> {}
type LexicalFindingFacet=FindingFacet&{finite:boolean};
const relation=oneOf(AdviceRelation.If,AdviceRelation.Unless),{known,source}=findingLayout;
export const guardPort=boundedPort<GuardFacet,HpsgInstructionConditionDaughter>("directive-scope.guard",{relation,known});
/** The live result contains only a finite relation/state class and the
 * authenticated original predicate occurrence. Code, wording, span and
 * observation payload can be recovered only from the selected daughters. */
function registeredConditionRules(conditionLeadPort:ReturnType<typeof registeredGuardHeads>["conditionLeadPort"],findingPort:ReturnType<typeof boundedPort<LexicalFindingFacet,Finding>>,alt:ReturnType<typeof alternativeLead>) {
 const unsupported=boundedPort<{relation:LeadFacet["relation"];finite:boolean},OriginalResidual>("directive-scope.unassessed-condition",{relation,finite:oneOf(false,true)});
 return [
  // The same overt governor can mark the exterior of a preceding local
  // term; its own condition and consequent still require full derivations.
  deriveUnary({id:"directive-scope.original-conditional-boundary",input:conditionLeadPort,out:originalConditionalBoundary,assign:{},selectedInputs:"none",realize:()=>undefined}),
  // The overt governor is editable evidence, not a true or false patient
  // condition. Only the existing local residual receiver can use it.
  unresolvedLocalModifier("directive-scope.unsaturated-governor",conditionLeadPort,"dangling"),
  // A genuine conditional governor with an unclassified complement remains
  // attached to its original administration but never licenses a predicate.
  deriveBinary({id:"directive-scope.unresolved-conditional-wording",left:conditionLeadPort,right:unassessedState,out:unsupported,
    assign:{relation:fromLeft("relation"),finite:fromRight("finite")},selectedInputs:"both",realize:(_f,l,r)=>({review:"adjacent" as const,range:{start:l.value.range.start,end:r.value.end},
      tokens:{start:l.start,end:r.end}})}),
  deriveUnary({id:"directive-scope.unassessed-wording",input:unsupported,out:unresolvedWording,assign:{closed:fromLeft("relation")},selectedInputs:"left",realize:(_f,x)=>x.value}),
  ...frontedUnassessedGuard(unsupported),
  deriveBinary({id:"indication.observed-condition",left:conditionLeadPort,right:observedFinding,out:measuredConditional,
    leftRequires:[is(slot(conditionLeadPort,"relation"),AdviceRelation.If),is(slot(conditionLeadPort,"restrictive"),false)],
    assign:{},selectedInputs:"both",realize:(_f,l,r)=>({range:{start:l.value.range.start,end:r.value.range.end},conditional:true as const,finding:r.value})}),
  deriveUnary({id:"finding.original",selectedInputs:"left",input:findingPort,out:clinicalFindingPort,requires:[is(slot(findingPort,"finite"),false)],assign:{known:fromLeft("known"),source:fromLeft("source")},realize:(_f,n)=>n.value}),
  // A selected finite subject+verb is already a proposition, not a
  // nominal argument of Cause, a determiner, or an executable medicine.
  deriveUnary({id:"finding.lexical-proposition",input:findingPort,out:clinicalPredicate,requires:[is(slot(findingPort,"finite"),true)],
    assign:{variable:literal(false),known:fromLeft("known")},selectedInputs:"left",realize:(_f,n)=>findingPredicate(n.value)}),
  // The article closes the original nominal only; it does not assert that
  // the patient has the finding or introduce a second indication.
  deriveBinary({id:"finding.determined-nominal",left:nominalDeterminer,right:findingPort,out:clinicalFindingPort,rightRequires:[is(slot(findingPort,"finite"),false)],
    leftRequires:[is(slot(nominalDeterminer,"general"),true)],assign:{known:fromRight("known"),source:fromRight("source")},selectedInputs:"both",
    realize:(_f,det,n)=>{const v=n.value,range={start:det.value.range.start,end:v.range.end},text=v.input.slice(range.start,range.end);
     return {...v,range,argument:{...v.argument,span:range,text},state:v.state&&{...v.state,text}};}}),
  deriveUnary({id:"finding.state-proposition",input:predicatedFinding,out:clinicalPredicate,assign:{variable:literal(false),known:fromLeft("known")},selectedInputs:"left",
    realize:(_f,n)=>findingPredicate(n.value)}),
  ...coordinatedPredicates(conditionLeadPort,guardPort,selectedConsequent,alt)

];}
type CatalogOptions=Pick<ParseOptions,"symptomMap"|"prnReasonMap"|"locale">;
/** A configured catalog is finite at installation, without a maximum surface
 * length. Immutable trie receipts bound incidence of arbitrary-length leads. */
export function registeredConditionVocabulary(catalog?:CatalogOptions) {
  const {conditionLeadPort,consequentPort,consequentRules,language}=registeredGuardHeads(catalog?.locale??"en");
  requiresComplement(conditionLeadPort);requiresComplement(consequentPort);
  const keys=new Set(symptomVocabularySurfaces());
  for(const map of [catalog?.symptomMap,catalog?.prnReasonMap])if(map)for(const key of symptomVocabularySurfaces(map))keys.add(key);
  type Entry={tokens:string[];surface:string;definition:SymptomDefinition;finite:boolean;supplied:boolean;known:boolean;state?:Extract<MedicationCondition,{kind:"state"}>};
  const entries:Entry[]=[];
  const observation=(surface:string,owner?:string)=>{
    const expr=medicationConditionAtomLexeme(owner??surface,language).expression;
    if(expr?.kind!=="predicate"||expr.value.kind!=="state")return;
    return owner?{...expr.value,name:owner}:expr.value;
  };
  for(const key of keys){
    const tokens=lexVocabulary(key).map(t=>t.lower);
    const match=selectedSymptomDefinition(key,catalog?.symptomMap,catalog?.prnReasonMap);
    if(!tokens.length || !tokens.every(t=>!!t) || !match)continue;
    const {definition}=match;
    const state=observation(key,match.source);
    // Only the original stock dictionary declares its canonical name English.
    // Do not treat a configured term or arbitrary Coding.display as an English label.
    const wording=match.stock&&definition.text?{en:definition.text,...definition.i18n}:definition.i18n;
    entries.push({tokens,surface:key,finite:false,supplied:!match.stock,definition:{...definition,i18n:wording},known:!!state,state});
  }
  for(const {surface,locale,definition,base,stock} of symptomClauseSurfaces(catalog?.symptomMap,catalog?.prnReasonMap)){
    const tokens=lexVocabulary(surface,{locale}).map(t=>t.lower);if(!tokens.length)continue;
    const state=observation(base,stock?undefined:normalizeSymptomKey(base));
    const labels={...(stock&&definition.text?{en:definition.text}:{}),...definition.i18n,[locale]:surface};
    entries.push({tokens,surface,finite:true,supplied:!stock,definition:{...definition,i18n:labels},known:!!state,state});
  }
  const vocabulary=lexicalVocabulary<(typeof entries)[number],LexToken>(entries,s=>s.tokens,tokenText<LexToken>("lower"));
  const findingPort=boundedPort<LexicalFindingFacet,Finding>("directive-scope.registered-finding",{known,source,finite:oneOf(false,true)},
    declaredLexical<typeof vocabulary,LexicalFindingFacet,ReturnType<typeof sourceOccurrence>,Finding>(vocabulary,
      {known:lexRead("row","known"),finite:lexRead("row","finite"),source:lexRead("source")},{realize:({match,source:evidence})=>{
      const {text,range}=evidence,{state,definition}=match.row;
      const argument:AdviceArgument={role:AdviceArgumentRole.Condition,text,span:range,
        ...(definition.coding?{coding:definition.coding}:{}),...(definition.i18n?{i18n:definition.i18n}:{})};
      // Detached carriers have no access to the installing clinic's map.
      // Preserve its selected wording on the condition itself. Its nominal
      // remains distinct: "for X" doesn't select a whole finite sentence.
      const clinicalLabels=match.row.supplied&&(definition.conditionI18n||definition.i18n);
      const wording=clinicalLabels?{...argument,i18n:{...definition.i18n,...definition.conditionI18n}}:match.row.finite?argument:undefined;
      return {argument,range,origin:evidence,observationKey:match.row.supplied?state?.name:definition.text?.toLowerCase()??state?.name,lemma:definition.text?.toLowerCase()??definition.coding?.display?.toLowerCase(),input:evidence.input,normalized:match.row.surface,state:state&&{...state,text,...(wording?{wording}:{}),
        ...(definition.coding?.system && definition.coding.code?{finding:{...definition.coding,system:definition.coding.system,code:definition.coding.code}}:{})}};
    }},{source:"occurrence",spelling:literalSpelling({text:["surface"],mode:"loose-phrase",caseFold:true})}));
  const alt=alternativeLead(catalog),finite=finiteFindingGrammar(language,catalog?.locale??"en");
  const m=measuredPredicates(language,catalog?.locale??"en",findingPort);
  return {alt,statePorts:[...finite.lexicalPorts,...m.lexicalPorts],conditionRules:[...m.phraseRules,...finite.phraseRules,...consequentRules,...registeredConditionRules(conditionLeadPort,findingPort,alt)],findingPort,vocabulary,conditionLeadPort,consequentPort};
}
export const stockConditionVocabulary=registeredConditionVocabulary();
export const {conditionRules,findingPort,conditionLeadPort,consequentPort}=stockConditionVocabulary;

