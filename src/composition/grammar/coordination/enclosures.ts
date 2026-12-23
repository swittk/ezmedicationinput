import {physicalBoxes} from "../../kernel/paired-rule";
import {boundedPort,declaredLexical,lexRead} from "../../bounded";
import {locatedTokenRecord} from "../../vocabulary";
import type {Token} from "../../../parser-state";
type Enclosure=NonNullable<Token["parenthesis"]>;
const physical=Object.freeze({first:"sourceStart",last:"sourceEnd"});
/** Both orientations use the SAME original paired-token annotation and
 * shared physical-coordinate lookup. The lexer, not the chart, pairs them. */
export const firstPairSource=locatedTokenRecord<Token,Enclosure>("start",["parenthesis"],["start"],["end"],physical);
const closingPairSource=locatedTokenRecord<Token,Enclosure>("end",["closingParenthesis"],["start"],["end"],physical);
export const firstPair=boundedPort<{},Enclosure>("coordinate.original-opening",{},declaredLexical(firstPairSource,{},lexRead("row")));
export const pair=boundedPort<{},Enclosure>("coordinate.original-enclosure",{},declaredLexical(closingPairSource,{},lexRead("row")));

export const physicalEnclosures=physicalBoxes(firstPair,pair);
