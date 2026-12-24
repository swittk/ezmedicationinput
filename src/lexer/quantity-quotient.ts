import {measuredUnitDimension} from "../utils/units";
import type {ParseOptions} from "../types";
import {mapIntervalUnit} from "../timing-period";
import {clinicalMassTerm,normalizeClinicalDoseUnit} from "../hpsg/quantity-lexicon";
import {normalizeTokenLower,OCCURRENCE_COUNT_WORDS} from "../hpsg/lexical-classes";
import type {LexToken} from "./token-types";
export interface CompactUnitQuotient{
 readonly dimension:ReturnType<typeof measuredUnitDimension>;readonly unit:string;readonly sort:"visits"|"amount";readonly periodUnit:NonNullable<ReturnType<typeof mapIntervalUnit>>;
 readonly period:number;readonly multiplierKind:"one"|"twenty-four"|"other";
}
/** Only the morphology of THIS original token, e.g. mg/kg/24h; no numeric
 * magnitude, following count, medication head or clinical eligibility here. */
export function compactUnitQuotient(t:LexToken,options?:ParseOptions):CompactUnitQuotient|undefined{
 const s=normalizeTokenLower(t),sep=s.lastIndexOf("/");if(sep<=0||sep===s.length-1)return;
 const suffix=s.slice(sep+1),parts=/^(\d+(?:\.\d+)?)([^0-9]+)$/u.exec(suffix);
 const periodUnit=mapIntervalUnit(parts?parts[2]:suffix),period=parts?Number(parts[1]):1;
 if(!periodUnit||!Number.isFinite(period)||period<=0)return;
 const numerator=s.slice(0,sep);
 // A separately stated per-administration denominator cannot also stand for a continuous physical flow.
 if(numerator.endsWith("/dose"))return;
 const visits=OCCURRENCE_COUNT_WORDS.has(numerator),unit=visits?"1":(normalizeClinicalDoseUnit(numerator,options)??clinicalMassTerm(1,numerator)?.unit);if(!unit)return;
 return {dimension:measuredUnitDimension(unit),unit,sort:visits?"visits":"amount",periodUnit,period,multiplierKind:period===1?"one":period===24?"twenty-four":"other"};
}
