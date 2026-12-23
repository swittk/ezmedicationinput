import {boundedPort} from "../../bounded";
import type {Indication} from "./meaning";
import type {Finding} from "../finding";
export const observedFinding=boundedPort<{},Finding>("finding.with-observed-frequency",{});
export const nominalFinding=boundedPort<{},Finding>("finding.nominal-reason",{});
export const reasonOperand=boundedPort<{},Finding>("indication.symptom",{});
export const markedIndication=boundedPort<{},Indication>("indication.qualified-reason",{});
export const measuredConditional=boundedPort<{},Indication>("indication.observed-conditional",{});
