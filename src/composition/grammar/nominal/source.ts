import {boundedPort,declaredLexical,lexRead} from "../../bounded";
import {uncoveredOriginalWords} from "../../vocabulary";
import {LexKind} from "../../../lexer/token-types";
import type {Token} from "../../../parser-state";
import type {sourceOccurrence} from "../../original-source";
/** Original uninterpreted wording only. Noun role, modifier, safety limit,
 * or executable medication must never be inferred by this lexical source. */
const runs=uncoveredOriginalWords<Token>(["kind"],LexKind.Word);
export const unclassifiedWords=boundedPort<{},ReturnType<typeof sourceOccurrence>>("nominal.unclassified-words",{},
 declaredLexical(runs,{},lexRead("source"),{source:"occurrence"}));
