import {boundedPort,oneOf} from "../../bounded";
import type {Indication} from "./meaning";
import type {Finding} from "../finding";
export const upperVisitLayout={upperVisit:oneOf(false,true)};
export const observedFinding=boundedPort<{upperVisit:boolean},Finding>("finding.with-observed-frequency",upperVisitLayout);
export const nominalFinding=boundedPort<{},Finding>("finding.nominal-reason",{});
export const reasonNounLayout={literal:oneOf(false,true)};
export const statedReasonNoun=boundedPort<{literal:boolean},Finding>("indication.stated-reason-noun",reasonNounLayout);
export const reasonOperand=boundedPort<{literal:boolean},Finding>("indication.symptom",reasonNounLayout);
export const markedIndication=boundedPort<{},Indication>("indication.qualified-reason",{});
export const measuredConditional=boundedPort<{},Indication>("indication.observed-conditional",{});

export const completedIndication=boundedPort<{before:boolean},Indication>("indication.licensed",{before:oneOf(true,false)});
export const beforeIndication=boundedPort<{},Indication>("indication.preposed-modifier",{});
