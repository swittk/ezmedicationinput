import {boundedPort,oneOf} from "../../bounded";
import type {Source} from "../action/terms";
import type {FhirPeriodUnit} from "../../../types";
/** Independently selected period, before a ceiling or a finding selects it. */
export const originalDenominator=boundedPort<{}, {n:number;unit:FhirPeriodUnit;source:Source}>("bound.per-period",{});

export type UnitBasis="elapsed"|"fixed-civil"|"calendar";
export const unitBasis=oneOf("elapsed","fixed-civil","calendar");
export interface DurationFacet {precision:"point"|"range";basis:UnitBasis;integral:"yes"|"no"|"unproved"}
export const durationLayout={precision:oneOf("point","range"),basis:unitBasis,integral:oneOf("yes","no","unproved")};
import type {TimeValue} from "./values";
/** The same scalar number + Time unit may be owned by a clinical window,
 * treatment length, reset interval or other selected period governor. */
export const measuredDuration=boundedPort<DurationFacet,TimeValue>("time.measured-period",durationLayout);

/** A measured duration need not be a licensed repeating interval (seconds
 * can displace a meal without implying a seconds-frequency regimen). */
export const originalDuration=boundedPort<DurationFacet&{interval:boolean},TimeValue>("time.original-duration",{...durationLayout,interval:oneOf(false,true)});
