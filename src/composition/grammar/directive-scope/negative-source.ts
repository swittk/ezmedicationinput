import {boundedPort,mappedLexical,lexicalVocabulary,tokenText} from "../../bounded";
import {sourceOccurrence} from "../../original-source";
import type {CompositionSourceContext} from "../../source-context";
import {AdvicePolarity} from "../../../types";
import {ACTION_DIRECTIVE_PREFIXES} from "../../../hpsg/lexical-classes";
import type {LexToken} from "../../../lexer/token-types";
import type {NegativeOperator} from "./signed-result";

const entries=ACTION_DIRECTIVE_PREFIXES.filter(e=>e.polarity===AdvicePolarity.Negate&&!e.complement);
const vocabulary=lexicalVocabulary<(typeof entries)[number],LexToken>(entries,e=>e.parts,tokenText<LexToken>("canonical","lower"));
export const negativeOperator=boundedPort<{},NegativeOperator>("directive-scope.prohibitive-marker",{},
  mappedLexical(vocabulary,(m,c:CompositionSourceContext,occurrence:ReturnType<typeof sourceOccurrence>)=>{
    const next=m.end<c.limit?c.tokens[m.end].sourceStart:occurrence.range.end;
    return {facet:{},value:{range:occurrence.range,occurrence,next,prefixText:c.state.input.slice(occurrence.range.start,next)}};
  }));
