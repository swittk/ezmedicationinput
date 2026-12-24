import {physicalBoxes} from "../../kernel/paired-rule";
import {boundedPort,declaredLexical,lexRead} from "../../bounded";
import {locatedEnclosurePair} from "../../vocabulary";
import type {Token} from "../../../parser-state";
type Enclosure=NonNullable<Token["parenthesis"]>;
const physical=Object.freeze({first:"sourceStart",last:"sourceEnd"});
/** Both orientations use the SAME original paired-token annotation and
 * shared physical-coordinate lookup. The lexer, not the chart, pairs them. */
const sources=locatedEnclosurePair<Token,Enclosure>(["parenthesis"],["closingParenthesis"],["start"],["end"],physical);
export const firstPairSource=sources.start;const closingPairSource=sources.end;
export const firstPair=boundedPort<{},Enclosure>("coordinate.original-opening",{},declaredLexical(firstPairSource,{},lexRead("row")));
export const pair=boundedPort<{},Enclosure>("coordinate.original-enclosure",{},declaredLexical(closingPairSource,{},lexRead("row")));

export const physicalEnclosures=physicalBoxes(firstPair,pair);
