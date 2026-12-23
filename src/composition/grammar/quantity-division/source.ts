import {AdviceArgumentRole as Role,FhirPeriodUnit} from "../../../types";
import {mapIntervalUnit} from "../../../timing-period";
import {dimension,type PeriodDose} from "./numeric-values";
import {normalizeClinicalDoseUnit,plainClinicalNumberAt} from "../../../hpsg/quantity-lexicon";
import {doseRangeNumberAt,normalizeTokenLower} from "../../../hpsg/lexical-classes";
import type {HpsgClinicalQuantityFeature as Clinical} from "../../../hpsg/signature";
import type {CompositionSourceContext} from "../../source-context";
import {type LocalNominal} from "../action/terms";

import {sourceOf} from "../action/head-source";
export interface PeriodTotal extends LocalNominal {readonly dose:PeriodDose}
export function compactPeriodTotalAt(c:CompositionSourceContext,i:number):{end:number;row:PeriodTotal}|undefined{
  const {tokens,limit}=c,source=sourceOf(c);
    // A compact dimensional unit is one original lexeme, never two invented token spans.
    // Unqualified continuous rates are not period totals. Only day / 24h originally has a
    // period-total reading without a separate explicit period or total introduction.
    const range=doseRangeNumberAt(tokens,i,limit),n=range?undefined:plainClinicalNumberAt(c,i);
    const number=range??n;if(!number)return;
    const u=number.numericIndex+1;if(u>=limit)return;
    const spelling=normalizeTokenLower(tokens[u]),slash=spelling.lastIndexOf("/");if(slash<=0)return;
    const mass=spelling.slice(0,slash), suffix=spelling.slice(slash+1),period=/^(\d+(?:\.\d+)?)([^0-9]+)$/.exec(suffix);
    const unit=mapIntervalUnit(period?period[2]:suffix),value=period?Number(period[1]):1;
    if(!(unit===FhirPeriodUnit.Day&&value===1||unit===FhirPeriodUnit.Hour&&value===24))return;
    const doseUnit=normalizeClinicalDoseUnit(mass,c.options);if(!doseUnit)return;
    const weighted=doseUnit.endsWith("/kg"),numeratorUnit=weighted?doseUnit.slice(0,-3):doseUnit;
    const numerator=range?{range:range.range,unit:numeratorUnit,dimension:dimension(numeratorUnit)}:
      {value:n!.value,unit:numeratorUnit,dimension:dimension(numeratorUnit)};
    const clinical:Clinical={representation:"dose",status:"incomplete",dailyTotal:true,numerator,
      denominators:[...(weighted?[{value:1,unit:"kg",dimension:"patient-mass" as const}]:[]),{value,unit,dimension:"time"}],
      ...(weighted?{requiresPatientWeight:true}:{})};
    const s=source("period-total-unit",i,u+1),quantity=range?{range:range.range,unit:doseUnit}:{value:n!.value,unit:doseUnit};
    return {end:u+1,row:{source:s,argument:{role:Role.Amount,text:s.text,span:s.range,quantity},
      dose:{periodTotal:clinical,unit:doseUnit,divisionInstruction:{text:s.text,attachment:"administration",
        evidence:[{rule:"quantity.dimensional-total",lexicalCategory:"dose",spans:[{...s.range,text:s.text}]}]}}}};

}
