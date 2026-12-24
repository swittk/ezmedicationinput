import {measuredUnitDimensions} from "../../../utils/units";
import {medicationPresentationUnits} from "../../../unit-lexicon";
import {boundedPort,declaredLexical,deriveBinary,deriveUnary,fromLeft,fromRight,lexRead,lexCase,lexConst,oneOf,observedScalar} from "../../bounded";
import {locatedTokenRecord,tokenRunSuffix,storedToken} from "../../vocabulary";
import type {GrammarFamily} from "../../family";
import type {Token} from "../../../parser-state";
import type {TextRange} from "../../../types";
import type {OriginalDoseUnit} from "../../../lexer/token-types";
import type {Source} from "../action/terms";
import {DOSE_UNIT_CONNECTORS,NON_OCULAR_DOSE_UNITS} from "../../../hpsg/lexical-classes";
type UnitFacet=Pick<OriginalDoseUnit,"dimension"|"visitClassifier"|"presentation"|"unit">&{formUnit:string|null;ocularPermit:boolean};
export interface Unit {readonly formRoute?:import("../../../hpsg/signature").HpsgRouteFeature;readonly unit:string;readonly range:TextRange;readonly last:Token; readonly source:Source}
const coords={first:"sourceStart",last:"sourceEnd"};
export const unitIdentity=observedScalar("string");
export const selectedFormUnit=oneOf(null,...medicationPresentationUnits);
export const unitLayout={formUnit:selectedFormUnit,unit:unitIdentity,ocularPermit:oneOf(false,true),visitClassifier:oneOf(false,true),presentation:oneOf(false,true),dimension:oneOf(...measuredUnitDimensions)};
function lexicalUnit(id:string,path:string){
 const table=locatedTokenRecord<Token,OriginalDoseUnit>("start",[path],["start"],["end"],coords);
 return boundedPort<UnitFacet,Unit>(id,unitLayout,declaredLexical<typeof table,UnitFacet,Source,Unit>(table,{formUnit:lexCase(lexRead("row","unit"),medicationPresentationUnits.map(u=>[u,lexConst(u)] as const),lexConst(null)),ocularPermit:lexCase(lexRead("row","unit"),Array.from(NON_OCULAR_DOSE_UNITS,u=>[u,lexConst(false)] as const),lexConst(true)),dimension:lexRead("row","dimension"),unit:lexRead("row","unit"),visitClassifier:lexRead("row","visitClassifier"),presentation:lexRead("row","presentation")},
  {realize:({match,source})=>({source,unit:match.row.unit,formRoute:match.row.formRoute?{code:match.row.formRoute,sourceRange:{start:source.first.sourceStart,end:source.first.sourceEnd}}:undefined,range:{start:match.row.start,end:match.row.end},last:match.last})},{source:"occurrence"}));
}
export const bareDoseUnit=lexicalUnit("quantity.original-dose-unit","originalDoseUnit");
export const dottedUnit=lexicalUnit("quantity.dotted-dose-unit","dottedDoseUnit");
/** The original tokenizer already licenses this Unit starting at the first
 * token. Its start (not an invented unit value or claimed end) can locate
 * another constituent. The actual Amount still requires the whole Unit. */
export const unitBeginning=boundedPort<{},undefined>("quantity.original-unit-start",{},declaredLexical(storedToken<Token,OriginalDoseUnit>("originalDoseUnit"),{},{realize:()=>undefined}));
const introducers=tokenRunSuffix<Token>(DOSE_UNIT_CONNECTORS,["grammarText"]);
const determiner=boundedPort<Record<never,never>,Source>("quantity.unit-determiner",{},declaredLexical(introducers,{},lexRead("source"),{source:"occurrence"}));
export const doseUnitTerm=boundedPort<UnitFacet,Unit>("quantity.selected-dose-unit",unitLayout);
const unitNoun=boundedPort<UnitFacet,Unit>("quantity.unit-noun",unitLayout);
export const unitGrammar:GrammarFamily={lexicalPorts:[bareDoseUnit,dottedUnit,determiner,unitBeginning],phraseRules:[
 ...[bareDoseUnit,dottedUnit].map(input=>deriveUnary({id:"unit.spelling/"+input.id,input,out:unitNoun,assign:{formUnit:fromLeft("formUnit"),ocularPermit:fromLeft("ocularPermit"),dimension:fromLeft("dimension"),unit:fromLeft("unit"),visitClassifier:fromLeft("visitClassifier"),presentation:fromLeft("presentation")},selectedInputs:"left",realize:(_f,n)=>n.value})),
 deriveUnary({id:"unit.bare",input:unitNoun,out:doseUnitTerm,assign:{formUnit:fromLeft("formUnit"),ocularPermit:fromLeft("ocularPermit"),dimension:fromLeft("dimension"),unit:fromLeft("unit"),visitClassifier:fromLeft("visitClassifier"),presentation:fromLeft("presentation")},selectedInputs:"left",realize:(_f,n)=>n.value}),
 deriveBinary({id:"unit.introduced",left:determiner,right:unitNoun,out:doseUnitTerm,assign:{formUnit:fromRight("formUnit"),ocularPermit:fromRight("ocularPermit"),dimension:fromRight("dimension"),unit:fromRight("unit"),visitClassifier:fromRight("visitClassifier"),presentation:fromRight("presentation")},selectedInputs:"both",
  realize:(_f,d,n)=>({...n.value,range:{start:d.value.range.start,end:n.value.range.end}})})
]};
