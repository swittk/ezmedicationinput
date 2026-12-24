import {requiresComplement} from "../../kernel";
import {boundedPort,declaredLexical,lexicalVocabulary,tokenText,oneOf,lexRead} from "../../bounded";
import {sourceOccurrence} from "../../original-source";
import {AdvicePolarity,type AdviceModality} from "../../../types";
import {ACTION_DIRECTIVE_PREFIXES} from "../../../hpsg/lexical-classes";
import type {LexToken} from "../../../lexer/token-types";
import type {NegativeOperator} from "./signed-result";

const entries=ACTION_DIRECTIVE_PREFIXES.filter(e=>e.polarity===AdvicePolarity.Negate&&!e.complement)
 .map(e=>({...e,prohibits:e.modality===undefined||e.modality==="must"||e.modality==="may"}));
const vocabulary=lexicalVocabulary<(typeof entries)[number],LexToken>(entries,e=>e.parts,tokenText<LexToken>("canonical","lower"));
export function originalNegative(source:ReturnType<typeof sourceOccurrence>,modality?:AdviceModality):NegativeOperator{
  let next=source.range.end;while(next<source.input.length&&/\s/u.test(source.input[next]))next++;
  return {modality,range:source.range,occurrence:source,next,prefixText:source.input.slice(source.range.start,next)};
}
export const negativeOperator=boundedPort<{prohibits:boolean},NegativeOperator>("directive-scope.prohibitive-marker",{prohibits:oneOf(false,true)},
  declaredLexical<typeof vocabulary,{prohibits:boolean},ReturnType<typeof sourceOccurrence>,NegativeOperator>(vocabulary,{prohibits:lexRead("row","prohibits")},
   {realize:({source,match})=>originalNegative(source,match.row.modality)},{source:"occurrence"}));

requiresComplement(negativeOperator);
