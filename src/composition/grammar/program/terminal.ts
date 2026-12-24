/** Registered hard orthographic boundaries. In particular an ordinary comma
 * is not an independent utterance boundary and cannot terminate a guard. */
export const terminalDelimiters=[".","!","?"] as const;
export function isTerminalDelimiter(surface:string):boolean {
  return terminalDelimiters.some(t=>t===surface);
}

import {boundedPort,deriveUnary,fromLeft,lexicalVocabulary,declaredLexical,lexCase,lexRead,lexConst,oneOf,tokenText} from "../../bounded";
import {originalMatch} from "../../original-source";
import type {CompositionSourceContext} from "../../source-context";
import type {Token} from "../../../parser-state";

type HardKind="sentence"|"semicolon";
type PunctKind=HardKind|"comma";
export const hardDelimiters=[...terminalDelimiters,";"] as const;
export const hardBoundaryVocabulary=lexicalVocabulary<string,Token>(hardDelimiters,s=>[s],tokenText<Token>("original"));
export const commaVocabulary=lexicalVocabulary<string,Token>([",","，"],s=>[s],tokenText<Token>("original"));
export const hardBoundaryPort=boundedPort<{kind:HardKind},Token>("program.stop",{kind:oneOf("sentence","semicolon")},
  declaredLexical(hardBoundaryVocabulary,{kind:lexCase(lexRead("row"),[[";",lexConst("semicolon")]],lexConst("sentence"))},lexRead("first"),{source:"first"}));
/** A section may contain semicolon-separated members but never silently
 * crosses an original sentence stop. The spelling set is the same one
 * used to classify the hard boundary, not all hard delimiters. */
export const sentenceStopPort=boundedPort<Record<never,never>,Token>("program.sentence-end",{},declaredLexical(
 lexicalVocabulary<string,Token>(terminalDelimiters,s=>[s],tokenText<Token>("original")),{},lexRead("first"),{source:"first"}));
const commaPort=boundedPort<{kind:"comma"},Token>("program.comma",{kind:oneOf("comma")},
  declaredLexical(commaVocabulary,{kind:lexConst("comma")},lexRead("first"),{source:"first"}));
/** A consumer that accepts punctuation may select its licensed subdomain.
 * The independent program consumes only the original hard-boundary port. */
export const punctuationPort=boundedPort<{kind:PunctKind},Token>("program.punctuation",{kind:oneOf("sentence","semicolon","comma")});
export const independentDelimiter=boundedPort<{},Token>("program.independent-delimiter",{});
export const punctuationRules=[
  deriveUnary({id:"punctuation.independent-boundary",input:hardBoundaryPort,out:independentDelimiter,assign:{},selectedInputs:"left",realize:(_f,t)=>t.value}),
  deriveUnary({id:"punctuation.hard",input:hardBoundaryPort,out:punctuationPort,assign:{kind:fromLeft("kind")},selectedInputs:"left",realize:(_f,t)=>t.value}),
  deriveUnary({id:"punctuation.comma",input:commaPort,out:punctuationPort,assign:{kind:fromLeft("kind")},selectedInputs:"left",realize:(_f,t)=>t.value})
];
export const punctuationSources=[hardBoundaryPort,commaPort,sentenceStopPort];
