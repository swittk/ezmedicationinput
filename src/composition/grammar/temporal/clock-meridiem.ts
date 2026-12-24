import {MERIDIEM_TOKENS} from "../../../lexer/clock-reading";
import type {Token} from "../../../parser-state";
import type {Source} from "../action/terms";
import {boundedPort,declaredLexical,lexCase,lexConst,lexRead} from "../../bounded";
import {originalTokenTuple} from "../../vocabulary";

/** A twelve-hour operand followed by an original meridiem is one written
 * Clock. Its exact extent can be consumed by Time or protect an overlapping
 * unresolved numeral; it is not a source of a separate medication amount. */
const syllables=originalTokenTuple<Token,true>(["hour","meridiem"],"annotations","twelveHour");
const marked=lexCase(lexRead("last","grammarText"),[...MERIDIEM_TOKENS].map(word=>[word,lexConst(true)] as const),lexConst(false));
export const originalMeridiemClock=boundedPort<{},Source>("time.original-meridiem-clock",{},
 declaredLexical(syllables,{},lexRead("source"),{source:"occurrence",where:marked}));
