import {
  selectedActionPredecessor, preserveSelectedActionOrigin, selectedActionDescendsFrom, selectedActionOrigin
} from "../action-origin";
import { instructionRowsFromSources } from "./instruction-occurrences";
import { JoinedVector, SourceCursor, foldPhaseRow, nativeSourceMeaning, recordPhaseAppend, type SourceToken, type SourceVector } from "./source-history";
import { completeConditionInput, conditionInputCoverage, conditionInputToken, type HpsgConditionInput } from "./condition-input";
import { equalStructuredValues } from "../stable-structure";
import { selectsWithholdingTime } from "./withholding-source";
import { internalPreparationCadence, isCadenceArgument } from "./cadence-argument";
import type { HpsgInstructionRelationView } from "./native-relation-projection";
import { composedAdviceCodingDefinition, selectAdviceInstructionPartitions, registeredMedicationMaterialReference, hasAdviceArgumentFacts, hasMultipleAdviceArgumentHeads, matchComposedAdviceCodings } from "../advice";
import { isClinicalContact, isMedicationDosageFormConcept } from "../instruction-concept-terminology";
import { argumentEventTiming } from "../instruction-graph-ownership";
import { AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, EventTiming, type AdviceArgument, type AdviceFrame, type CanonicalSourceSpan, type TextRange, type CanonicalAdditionalInstructionExpr } from "../types";
import { relationHasGrammarFeature, relationHasSemanticClass } from "../relation-terminology";
import type { HpsgUnificationContext, NativeUnificationSource } from "./unification-contracts";
import { refineSelectedAction, intrinsicActionDirective, originPosition, selectedEventBindingClosed, selectedActionOwnsMethod, selectedActionOccurrences, publishSelectedActionOccurrences, clockAlternativeSelection, type SelectedEventChange } from "./action-binding";
import { coordinationConnectorKind } from "./lexical-classes";
import { exactSourceTokenIndex } from "./source-ranges";
import type { HpsgConditionFeature, HpsgInstructionCoordination, HpsgInstructionDirective, HpsgInstructionFeature, HpsgInstructionRelationMarker, HpsgSign, HpsgSynsem } from "./signature";

const noDirectiveMembers: readonly never[] = [];
