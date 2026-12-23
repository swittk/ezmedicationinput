import {AdviceArgumentRole as Role,FhirPeriodUnit as P} from "../../../types";
import {boundedPort,declaredLexical,deriveBinary,lexRead,oneOf,slot} from "../../bounded";
import {is} from "../../kernel";
import {storedToken} from "../../vocabulary";
import type {Token} from "../../../parser-state";
import type {CompactUnitQuotient} from "../../../lexer/quantity-quotient";
import type {HpsgClinicalQuantityFeature as Clinical} from "../../../hpsg/signature";
import type {LocalNominal,Source} from "../action/terms";
import {magnitude,quantityExtent} from "../quantity/magnitude";
import {dimension,type PeriodDose} from "./numeric-values";
import type {GrammarFamily} from "../../family";
export interface PeriodTotal extends LocalNominal{readonly dose:PeriodDose}
interface Unit{source:Source;unit:CompactUnitQuotient}
type UF=Pick<CompactUnitQuotient,"periodUnit"|"multiplierKind">;
const v=storedToken<Token,CompactUnitQuotient>("originalUnitQuotient");
const u=boundedPort<UF,Unit>("quantity.original-unit-quotient",{periodUnit:oneOf(P.Second,P.Minute,P.Hour,P.Day,P.Week,P.Month,P.Year),multiplierKind:oneOf("one","twenty-four","other")},
 declaredLexical<typeof v,UF,Source,Unit>(v,{periodUnit:lexRead("row","periodUnit"),multiplierKind:lexRead("row","multiplierKind")},
 {realize:({match,source})=>({unit:match.row,source})},{source:"occurrence"}));
export const compact=boundedPort<Record<never,never>,PeriodTotal>("quantity.original-period-total",{});
function total(n:{value?:number;range?:{low:number;high:number};source:Source},unit:Unit):PeriodTotal{
 const {period,periodUnit,unit:doseUnit}=unit.unit,weighted=doseUnit.endsWith("/kg"),numeratorUnit=weighted?doseUnit.slice(0,-3):doseUnit;
 const numerator=n.range?{range:n.range,unit:numeratorUnit,dimension:dimension(numeratorUnit)}:{value:n.value!,unit:numeratorUnit,dimension:dimension(numeratorUnit)};
 const clinical:Clinical={representation:"dose",status:"incomplete",dailyTotal:true,numerator,
  denominators:[...(weighted?[{value:1,unit:"kg",dimension:"patient-mass" as const}]:[]),{value:period,unit:periodUnit,dimension:"time"}],
  ...(weighted?{requiresPatientWeight:true}:{})};
 const source=quantityExtent(n.source,unit.source.last,"period-total-unit"),quantity=n.range?{range:n.range,unit:doseUnit}:{value:n.value,unit:doseUnit};
 return {source,argument:{role:Role.Amount,text:source.text,span:source.range,quantity},dose:{periodTotal:clinical,unit:doseUnit,
  divisionInstruction:{text:source.text,attachment:"administration",evidence:[{rule:"quantity.dimensional-total",lexicalCategory:"dose",spans:[{...source.range,text:source.text}]}]}}};
}
export const periodTotalGrammar:GrammarFamily={lexicalPorts:[u],phraseRules:([
 [P.Day,"one"],[P.Hour,"twenty-four"]
] as const).map(([period,multiplier])=>deriveBinary({id:"quantity.dimension-period/"+period,left:magnitude,right:u,out:compact,
 leftRequires:[is(slot(magnitude,"upperPositive"),true)],rightRequires:[is(slot(u,"periodUnit"),period),is(slot(u,"multiplierKind"),multiplier)],assign:{},selectedInputs:"both",realize:(_f,n,unit)=>total(n.value,unit.value)}))};
