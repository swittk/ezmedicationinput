import {AdviceArgumentRole as Role,FhirPeriodUnit} from "../../../types";
import {mapIntervalUnit} from "../../../timing-period";
import {getUnitCategory} from "../../../utils/units";
import {normalizeClinicalDoseUnit,dividedDoseCountAt,plainClinicalNumberAt} from "../../../hpsg/quantity-lexicon";
import {doseRangeNumberAt,normalizeTokenLower} from "../../../hpsg/lexical-classes";
import type {HpsgClinicalQuantityFeature as Clinical,HpsgDoseFeature as Dose} from "../../../hpsg/signature";
import {lexeme,port,type Lexeme} from "../../kernel";
import type {CompositionSourceContext} from "../../source-context";
import {type Source,type LocalNominal} from "../action/terms";

/** Original dimensional expression travels with the exactly selected dose.
 * It is not a per-dose quantity/rate until a real grammar rule discharges it. */
export interface PeriodDose extends Dose {readonly periodTotal?:Clinical}
export interface PeriodTotal extends LocalNominal {readonly dose:PeriodDose}
export interface Division {readonly source:Source;readonly count?:number}
export const divisionPort=port<Division>("quantity.division-marker",d=>[d.source.first,d.source.last,d.count??null]);
export const dimensionalPort=port<PeriodTotal>("quantity.dimensional-total",d=>[d.source.first,d.source.last,d.dose!.unit!]);
export const divisionPorts=[divisionPort,dimensionalPort];
export function dimension(unit:string){const c=getUnitCategory(unit);return c!=="other"?c:unit==="[iU]"||unit==="U"?"biologic-activity" as const:"administration-unit" as const;}
export function divisionReceipts(c:CompositionSourceContext){
  const out:Array<Lexeme<Division>|Lexeme<PeriodTotal>>=[],{tokens,limit}=c;
  const source=(tag:string,i:number,j:number):Source=>{const first=tokens[i],last=tokens[j-1],range={start:first.sourceStart,end:last.sourceEnd};
    return {first,last,range,text:c.state.input.slice(range.start,range.end),input:c.state.input,provider:tag};};
  for(let i=0;i<limit;i++){
    const selected=dividedDoseCountAt(c,i);
    if(selected){const s=source("division-cardinality",i,selected.end);
      out.push(lexeme(divisionPort,i,selected.end,{source:s,count:selected.unresolved?undefined:selected.count},s));}
    // A compact dimensional unit is one original lexeme, never two invented token spans.
    // Unqualified continuous rates are not period totals. Only day / 24h originally has a
    // period-total reading without a separate explicit period or total introduction.
    const range=doseRangeNumberAt(tokens,i,limit),n=range?undefined:plainClinicalNumberAt(c,i);
    const number=range??n;if(!number)continue;
    const u=number.numericIndex+1;if(u>=limit)continue;
    const spelling=normalizeTokenLower(tokens[u]),slash=spelling.lastIndexOf("/");if(slash<=0)continue;
    const mass=spelling.slice(0,slash), suffix=spelling.slice(slash+1),period=/^(\d+(?:\.\d+)?)([^0-9]+)$/.exec(suffix);
    const unit=mapIntervalUnit(period?period[2]:suffix),value=period?Number(period[1]):1;
    if(!(unit===FhirPeriodUnit.Day&&value===1||unit===FhirPeriodUnit.Hour&&value===24))continue;
    const doseUnit=normalizeClinicalDoseUnit(mass,c.options);if(!doseUnit)continue;
    const weighted=doseUnit.endsWith("/kg"),numeratorUnit=weighted?doseUnit.slice(0,-3):doseUnit;
    const numerator=range?{range:range.range,unit:numeratorUnit,dimension:dimension(numeratorUnit)}:
      {value:n!.value,unit:numeratorUnit,dimension:dimension(numeratorUnit)};
    const clinical:Clinical={representation:"dose",status:"incomplete",dailyTotal:true,numerator,
      denominators:[...(weighted?[{value:1,unit:"kg",dimension:"patient-mass" as const}]:[]),{value,unit,dimension:"time"}],
      ...(weighted?{requiresPatientWeight:true}:{})};
    const s=source("period-total-unit",i,u+1),quantity=range?{range:range.range,unit:doseUnit}:{value:n!.value,unit:doseUnit};
    out.push(lexeme(dimensionalPort,i,u+1,{source:s,argument:{role:Role.Amount,text:s.text,span:s.range,quantity},
      dose:{periodTotal:clinical,unit:doseUnit,divisionInstruction:{text:s.text,attachment:"administration",
        evidence:[{rule:"quantity.dimensional-total",lexicalCategory:"dose",spans:[{...s.range,text:s.text}]}]}}},s));
  }
  return out;
}
