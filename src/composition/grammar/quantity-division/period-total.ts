import {AdviceArgumentRole as Role,FhirPeriodUnit as P} from "../../../types";
import {boundedPort,declaredLexical,deriveBinary,deriveUnary,fromLeft,fromRight,lexRead,oneOf,slot} from "../../bounded";
import {is} from "../../kernel";
import {measuredUnitDimensions} from "../../../utils/units";
import {storedToken} from "../../vocabulary";
import type {Token} from "../../../parser-state";
import type {CompactUnitQuotient} from "../../../lexer/quantity-quotient";
import {clinicalMassTerm} from "../../../hpsg/quantity-lexicon";
import type {HpsgClinicalQuantityFeature as Clinical} from "../../../hpsg/signature";
import type {LocalNominal,Source} from "../action/terms";
import {integers,type NumberValue} from "../quantity/number-ports";
import {magnitude,quantityExtent} from "../quantity/magnitude";
import {dimension,type PeriodDose} from "./numeric-values";
import type {GrammarFamily} from "../../family";
export interface PeriodTotal extends LocalNominal{readonly dose:PeriodDose}
interface Unit{source:Source;unit:CompactUnitQuotient}
type UF=Pick<CompactUnitQuotient,"dimension"|"periodUnit"|"multiplierKind"|"sort">;
const v=storedToken<Token,CompactUnitQuotient>("originalUnitQuotient");
const axes={dimension:oneOf(...measuredUnitDimensions),sort:oneOf("visits","amount"),periodUnit:oneOf(P.Second,P.Minute,P.Hour,P.Day,P.Week,P.Month,P.Year),multiplierKind:oneOf("one","twenty-four","other")};
const u=boundedPort<UF,Unit>("quantity.original-unit-quotient",axes,
 declaredLexical<typeof v,UF,Source,Unit>(v,{dimension:lexRead("row","dimension"),sort:lexRead("row","sort"),periodUnit:lexRead("row","periodUnit"),multiplierKind:lexRead("row","multiplierKind")},
 {realize:({match,source})=>({unit:match.row,source})},{source:"occurrence"}));
/** Local quantity/period, not yet a dose ceiling, administered amount or daily total. */
export const measuredQuotient=boundedPort<UF&{precision:"point"|"range";integral:"yes"|"no"|"unproved"},{n:NumberValue;u:Unit}>("quantity.selected-original-quotient",
 {...axes,precision:oneOf("point","range"),integral:integers});
export const compact=boundedPort<Pick<UF,"dimension">,PeriodTotal>("quantity.original-period-total",{dimension:axes.dimension});
export function periodQuantity(n:{value?:number;range?:{low:number;high:number};source:Source},doseUnit:string,period:number,periodUnit:P,last:Source):PeriodTotal{
 const weighted=doseUnit.endsWith("/kg"),base=weighted?doseUnit.slice(0,-3):doseUnit;
 // Normalize the selected physical factor, not the original Action argument's
 // spelling or an imported coded quantity. Weighted and ordinary rates share it.
 const numeratorUnit=clinicalMassTerm(1,base)?.unit??base;
 const numerator=n.range?{range:n.range,unit:numeratorUnit,dimension:dimension(numeratorUnit)}:{value:n.value!,unit:numeratorUnit,dimension:dimension(numeratorUnit)};
 const clinical:Clinical={representation:"dose",status:"incomplete",dailyTotal:true,numerator,
  denominators:[...(weighted?[{value:1,unit:"kg",dimension:"patient-mass" as const}]:[]),{value:period,unit:periodUnit,dimension:"time"}],
  ...(weighted?{requiresPatientWeight:true}:{})};
 const source=quantityExtent(n.source,last.last,"period-total-unit"),quantity=n.range?{range:n.range,unit:doseUnit}:{value:n.value,unit:doseUnit};
 return {source,argument:{role:Role.Amount,text:source.text,span:source.range,quantity},dose:{periodTotal:clinical,unit:doseUnit,
  divisionInstruction:{text:source.text,attachment:"administration",evidence:[{rule:"quantity.dimensional-total",lexicalCategory:"dose",spans:[{...source.range,text:source.text}]}]}}};
}
export const periodTotalGrammar:GrammarFamily={lexicalPorts:[u],phraseRules:[
 deriveBinary({id:"quantity.number-and-unit-quotient",left:magnitude,right:u,out:measuredQuotient,leftRequires:[is(slot(magnitude,"upperPositive"),true)],
  assign:{dimension:fromRight("dimension"),sort:fromRight("sort"),periodUnit:fromRight("periodUnit"),multiplierKind:fromRight("multiplierKind"),precision:fromLeft("precision"),integral:fromLeft("integral")},selectedInputs:"both",
  realize:(_f,n,u)=>({n:n.value,u:u.value})}),
 ...([[P.Day,"one"],[P.Hour,"twenty-four"],[P.Week,"one"],[P.Month,"one"]] as const).map(([period,multiplier])=>deriveUnary({id:"quantity.dimension-period/"+period,input:measuredQuotient,out:compact,
 requires:[is(slot(measuredQuotient,"sort"),"amount"),is(slot(measuredQuotient,"periodUnit"),period),is(slot(measuredQuotient,"multiplierKind"),multiplier)],
 assign:{dimension:fromLeft("dimension")},selectedInputs:"left",realize:(_f,v)=>periodQuantity(v.value.n,v.value.u.unit.unit,v.value.u.unit.period,v.value.u.unit.periodUnit,v.value.u.source)}))]};
