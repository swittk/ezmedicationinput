import type {sourceOccurrence} from "../../original-source";
import type {AdviceArgument,CanonicalInstructionCondition,MedicationCondition,TextRange} from "../../../types";
import {boundedPort,oneOf,original} from "../../bounded";
export interface Finding { readonly qualified?:true;readonly last?:ReturnType<typeof sourceOccurrence>["last"];readonly origin:ReturnType<typeof sourceOccurrence>;readonly observation?:TextRange; readonly observationKey?:string; readonly location?:Pick<import("../../../types").PrnReasonLookupRequest,"headCanonical"|"locativeSiteCanonical"|"locativeSiteCoding"|"locativeSiteSpatialRelation">; readonly explicitNominal?:true; readonly lemma?:string; readonly argument:AdviceArgument;readonly range:TextRange;readonly state?:Extract<MedicationCondition,{kind:"state"}>;
 readonly input:string;readonly normalized:string }
export interface FindingFacet {readonly known:boolean;readonly source:object}
export const findingLayout={known:oneOf(false,true),source:original()};
/** Stable grammatical interface; each configured original catalog publishes
 * the same finding while retaining its own exact source identity and code. */
export const clinicalFindingPort=boundedPort<FindingFacet,Finding>("finding.original",findingLayout);
/** A graded finding is still a nominal. Finite morphology, coordinated
 * subjects and true indications all consume this same selected noun. */
export const findingNoun=boundedPort<FindingFacet,Finding>("finding.selected-nominal",findingLayout);
export const predicatedFinding=boundedPort<FindingFacet&{presence:boolean},Finding>("finding.original-proposition",{...findingLayout,presence:oneOf(false,true)});

/** The guard selects a whole proposition, not a particular species of finding
 * nominal. Its finite state and measured observation are distinct producers. */
export interface ClinicalPredicate {readonly input:string;readonly argument:CanonicalInstructionCondition;readonly condition?:MedicationCondition;readonly range:TextRange;readonly text:string}
/** A finite predicate uses the original condition wording selected by the
 * issuing terminology map. The same noun in a purpose keeps its own
 * nominal form instead. No detached renderer needs the original catalog. */
export function findingPredicate(n:Finding):ClinicalPredicate{
 const selected=n.state?.wording,argument=selected&&"role" in selected&&selected.i18n&&selected.i18n!==n.argument.i18n?{...n.argument,i18n:selected.i18n}:n.argument;
 return {input:n.input,argument,condition:n.state,text:n.argument.text,range:n.range};
}
export interface PredicateFacet extends Pick<FindingFacet,"known"> {readonly variable:boolean}
export const predicateLayout={known:findingLayout.known,variable:oneOf(false,true)};
export const clinicalPredicate=boundedPort<PredicateFacet,ClinicalPredicate>("finding.clinical-predicate",predicateLayout);
