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

// A duration of a single administration may have a genuinely zero lower
// bound; recurring intervals and ordinary course lengths still require a
// strictly positive lower bound. Retain only the sign decisions, not an
// arbitrary numeric magnitude as an active state.
export const originalTimeMeasure=boundedPort<DurationFacet&{interval:boolean;positive:boolean;zeroLower:boolean},TimeValue>("time.original-measure",
 {...durationLayout,interval:oneOf(false,true),positive:oneOf(false,true),zeroLower:oneOf(false,true)});
export const occurrenceMeasure=boundedPort<{basis:UnitBasis},TimeValue>("time.occurrence-measure",{basis:unitBasis});

/** The independently measured duration of a single administration, including its governor. */
export const governedOccurrenceDuration=boundedPort<{basis:UnitBasis},TimeValue>("dimensional.occurrence-duration",{basis:unitBasis});

/** An explicitly qualified initial/following course governor opens the
 * prescription's own prospective extent, not a patient's observation. */
export type RelativeCourseExtent="initial"|"following";
export const originalCourseExtentHead=boundedPort<{},Source&{kind:RelativeCourseExtent}>("bound.initial-course-operator",{});
