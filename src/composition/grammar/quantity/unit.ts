import {boundedPort,declaredLexical,deriveBinary,deriveUnary,lexRead} from "../../bounded";
import {locatedTokenRecord} from "../../vocabulary";
import type {GrammarFamily} from "../../family";
import type {Token} from "../../../parser-state";
import type {TextRange} from "../../../types";
interface Unit {readonly unit:string;readonly range:TextRange}
const coords={first:"sourceStart",last:"sourceEnd"};
const nouns=locatedTokenRecord<Token,NonNullable<Token["originalDoseUnit"]>>("start",["originalDoseUnit"],["start"],["end"],coords);
const introducers=locatedTokenRecord<Token,TextRange>("start",["doseUnitIntroducer"],["start"],["end"],coords);
export const bareDoseUnit=boundedPort<Record<never,never>,Unit>("quantity.original-dose-unit",{},declaredLexical(nouns,{},
 {realize:({match})=>({unit:match.row.unit,range:{start:match.row.start,end:match.row.end}})}));
const determiner=boundedPort<Record<never,never>,TextRange>("quantity.unit-determiner",{},declaredLexical(introducers,{},lexRead("row")));
export const doseUnitTerm=boundedPort<Record<never,never>,Unit>("quantity.selected-dose-unit",{});
export const unitGrammar:GrammarFamily={lexicalPorts:[bareDoseUnit,determiner],phraseRules:[
 deriveUnary({id:"unit.bare",input:bareDoseUnit,out:doseUnitTerm,assign:{},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"unit.introduced",left:determiner,right:bareDoseUnit,out:doseUnitTerm,assign:{},selectedInputs:"both",
  realize:(_f,d,n)=>({unit:n.value.unit,range:{start:d.value.start,end:n.value.range.end}})})
]};
