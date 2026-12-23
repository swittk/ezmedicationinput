import type {ParseOptions} from "../types";
import {mapIntervalUnit} from "../timing-period";
import {normalizeClinicalDoseUnit} from "../hpsg/quantity-lexicon";
import {normalizeTokenLower} from "../hpsg/lexical-classes";
import type {LexToken} from "./token-types";
export interface CompactUnitQuotient{
 readonly unit:string;readonly periodUnit:NonNullable<ReturnType<typeof mapIntervalUnit>>;
 readonly period:number;readonly multiplierKind:"one"|"twenty-four"|"other";
}
/** Only the morphology of THIS original token, e.g. mg/kg/24h; no numeric
 * magnitude, following count, medication head or clinical eligibility here. */
export function compactUnitQuotient(t:LexToken,options?:ParseOptions):CompactUnitQuotient|undefined{
 const s=normalizeTokenLower(t),sep=s.lastIndexOf("/");if(sep<=0||sep===s.length-1)return;
 const suffix=s.slice(sep+1),parts=/^(\d+(?:\.\d+)?)([^0-9]+)$/u.exec(suffix);
 const periodUnit=mapIntervalUnit(parts?parts[2]:suffix),period=parts?Number(parts[1]):1;
 if(!periodUnit||!Number.isFinite(period)||period<=0)return;
 const unit=normalizeClinicalDoseUnit(s.slice(0,sep),options);if(!unit)return;
 return {unit,periodUnit,period,multiplierKind:period===1?"one":period===24?"twenty-four":"other"};
}
