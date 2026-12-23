import { AdviceArgumentRole, AdviceRelation, type AdviceArgument, type TextRange, type MedicationCondition } from "../../../types";
import type { CompositionSourceContext } from "../../source-context";
import type { HpsgInstructionConditionDaughter } from "../../../hpsg/signature";
import { medicationConditionAtomLexeme, medicationConditionLexicalFeatures, medicationGuardLeadLexeme } from "../../../medication-condition";
import { resolveSymptomDefinition, symptomVocabularySurfaces, normalizeSymptomKey } from "../../../symptom-terminology";
import { getInstructionActionLocaleAdapter } from "../../../instruction-locale-providers";
import { inferMedicationLocale } from "../../../locale-detection";
import {lexInput} from "../../../lexer/lex";
import type {LexToken} from "../../../lexer/token-types";
import type {ParseOptions,SymptomDefinition} from "../../../types";
import {boundedPort,mappedLexical,functionalSource,lexicalVocabulary,tokenText,oneOf,original,deriveBinary,fromLeft,fromRight} from "../../bounded";
import {originalMatch,originalFact,sourceOccurrence} from "../../original-source";
import { type Lexeme } from "../../kernel";

export interface Lead { readonly relation: AdviceRelation; readonly range: TextRange; readonly restrictive?: true }
export interface Finding { readonly argument: AdviceArgument; readonly range: TextRange; readonly state?:MedicationCondition }
export interface LeadFacet {readonly relation:AdviceRelation.If|AdviceRelation.Unless}
export interface FindingFacet {readonly known:boolean; readonly source:object}
export interface GuardFacet extends LeadFacet,FindingFacet {}
const relation=oneOf(AdviceRelation.If,AdviceRelation.Unless),known=oneOf(false,true),source=original();
const sourceEnds=new WeakMap<CompositionSourceContext,Map<number,number>>();
const leadSource=functionalSource<LexToken,Lead,CompositionSourceContext>((tokens,i,c)=>{
  const input=c.state.input,start=tokens[i].sourceStart,locale=c.options?.locale??inferMedicationLocale(input)??"en";
  // The original position recognizer returns one complete governed prefix or
  // none; custom providers need not be finite-width and there is no per-end
  // claim. Source scanning cost is distinct from the compiled chart bound.
  const marker=medicationGuardLeadLexeme(input.slice(start),true,medicationConditionLexicalFeatures(locale),"prefix");
  if(!marker||marker.start!==0)return;
  let end=start+marker.end;while(end>start&&/\s/u.test(input[end-1]))end--;
  let ends=sourceEnds.get(c);if(!ends){ends=new Map();for(let j=0;j<c.limit;j++)ends.set(tokens[j].sourceEnd,j+1);sourceEnds.set(c,ends);}
  const j=ends.get(end);if(j===undefined||j<=i)return;
  return {end:j,row:{relation:marker.marker==="unless"?AdviceRelation.Unless:AdviceRelation.If,range:{start,end},
    ...(marker.marker==="only-if"?{restrictive:true as const}:{})}};
});
export const conditionLeadPort=boundedPort<LeadFacet,Lead>("directive-scope.condition-lead",{relation},
  mappedLexical(leadSource,m=>({facet:{relation:m.row.relation as LeadFacet["relation"]},value:m.row})));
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
      const language=medicationConditionLexicalFeatures(c.options?.locale??inferMedicationLocale(c.state.input)??"en");
      const argument:AdviceArgument={role:AdviceArgumentRole.Condition,text,span:range,
        ...(definition.coding?{coding:definition.coding}:{}),...(definition.i18n?{i18n:definition.i18n}:{})};
      const expr=medicationConditionAtomLexeme(text,language).expression;
      const state=expr?.kind==="predicate" && expr.value.kind==="state"?{...expr.value,
        ...(definition.coding?.system && definition.coding.code?{finding:{...definition.coding,system:definition.coding.system,code:definition.coding.code}}:{})}:undefined;
      return {facet:{known:!!state,source:evidence as object},value:{argument,range,state}};
    },{accept:(m,c,evidence)=>c.options?.symptomMap===catalog?.symptomMap && c.options?.prnReasonMap===catalog?.prnReasonMap && normalizeSymptomKey(evidence.text)===m.row.surface}));
  const conditionRules=registeredConditionRules(findingPort);
  function conditionLexicalReceipts(c:CompositionSourceContext) {
  const out:(Lexeme<LeadFacet>|Lexeme<FindingFacet>|Lexeme<object>)[]=[];
  const {tokens,limit}=c, input=c.state.input;
  const locale=c.options?.locale??inferMedicationLocale(input)??"en";
  const language=medicationConditionLexicalFeatures(locale);
  const overt=getInstructionActionLocaleAdapter(locale)?.affirmativeAlternativePrefix?.trim();
  for(let i=0;i<limit;i++) {
    const first=tokens[i],start=first.sourceStart;
    if(overt && first.original.toLowerCase()===overt.toLowerCase())out.push(originalFact<{},object>(c,consequentPort,i,i+1,{},first,first));
    const lead=leadSource.at(tokens,i,c);
    if(lead)out.push(originalMatch(c,conditionLeadPort,lead,sourceOccurrence(c,"guard-lead",i,lead.end)));
    // A stock grammar never attributes stock meaning to a caller-overridden
    // finding: custom terms get their own original catalog installation.
    if(c.options?.symptomMap!==catalog?.symptomMap || c.options?.prnReasonMap!==catalog?.prnReasonMap)continue;
    for(const match of vocabulary.at(tokens,i)){
      if(match.end>limit)continue;
      const evidence=sourceOccurrence(c,"registered-finding",i,match.end);
      if(normalizeSymptomKey(evidence.text)===match.row.surface)out.push(originalMatch(c,findingPort,match,evidence));
    }
  }
  return out;
  }
  return {conditionRules,conditionLexicalReceipts,findingPort,vocabulary};
}
export const stockConditionVocabulary=registeredConditionVocabulary();
export const {conditionRules,conditionLexicalReceipts,findingPort}=stockConditionVocabulary;

