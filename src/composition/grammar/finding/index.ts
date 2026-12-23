import type {sourceOccurrence} from "../../original-source";
import type {AdviceArgument,MedicationCondition,TextRange} from "../../../types";
import {boundedPort,oneOf,original} from "../../bounded";
export interface Finding { readonly origin:ReturnType<typeof sourceOccurrence>;readonly observation?:TextRange; readonly explicitNominal?:true; readonly lemma?:string; readonly argument:AdviceArgument;readonly range:TextRange;readonly state?:Extract<MedicationCondition,{kind:"state"}>;
 readonly input:string;readonly normalized:string }
export interface FindingFacet {readonly known:boolean;readonly source:object}
export const findingLayout={known:oneOf(false,true),source:original()};
/** Stable grammatical interface; each configured original catalog publishes
 * the same finding while retaining its own exact source identity and code. */
export const clinicalFindingPort=boundedPort<FindingFacet,Finding>("finding.original",findingLayout);
/** Finite predication and a bare clinical finding reach the same condition
 * consumer. Only the original nominal is an operand to state morphology. */
export const predicatedFinding=boundedPort<FindingFacet,Finding>("finding.original-proposition",findingLayout);
