/** Registered hard orthographic boundaries. In particular an ordinary comma
 * is not an independent utterance boundary and cannot terminate a guard. */
export const terminalDelimiters=[".","!","?"] as const;
export function isTerminalDelimiter(surface:string):boolean {
  return terminalDelimiters.some(t=>t===surface);
}

import {boundedPort,deriveUnary,fromLeft,lexicalVocabulary,mappedLexical,oneOf,tokenText} from "../../bounded";
import {originalMatch} from "../../original-source";
import type {CompositionSourceContext} from "../../source-context";
import type {Token} from "../../../parser-state";

type HardKind="sentence"|"semicolon";
type PunctKind=HardKind|"comma";
const hard=lexicalVocabulary<string,Token>([...terminalDelimiters,";"],s=>[s],tokenText<Token>("original"));
const list=lexicalVocabulary<string,Token>([",","，"],s=>[s],tokenText<Token>("original"));
export const hardBoundaryPort=boundedPort<{kind:HardKind},Token>("program.stop",{kind:oneOf("sentence","semicolon")},
  mappedLexical(hard,m=>({facet:{kind:isTerminalDelimiter(m.row)?"sentence" as const:"semicolon" as const},value:m.first}),{source:"first"}));
const commaPort=boundedPort<{kind:"comma"},Token>("program.comma",{kind:oneOf("comma")},
  mappedLexical(list,m=>({facet:{kind:"comma" as const},value:m.first}),{source:"first"}));
/** A consumer that accepts punctuation may select its licensed subdomain.
 * The independent program consumes only the original hard-boundary port. */
export const punctuationPort=boundedPort<{kind:PunctKind},Token>("program.punctuation",{kind:oneOf("sentence","semicolon","comma")});
export const punctuationRules=[
  deriveUnary({id:"punctuation.hard",input:hardBoundaryPort,out:punctuationPort,assign:{kind:fromLeft("kind")},realize:(_f,t)=>t.value}),
  deriveUnary({id:"punctuation.comma",input:commaPort,out:punctuationPort,assign:{kind:fromLeft("kind")},realize:(_f,t)=>t.value})
];
export const punctuationSources=[hardBoundaryPort,commaPort];
export function punctuationReceipts(ctx:CompositionSourceContext){
  const receipts=[];
  for(let i=0;i<ctx.limit;i++){
    for(const m of hard.at(ctx.tokens,i))receipts.push(originalMatch(ctx,hardBoundaryPort,m,m.first));
    for(const m of list.at(ctx.tokens,i))receipts.push(originalMatch(ctx,commaPort,m,m.first));
  }
  return receipts;
}
