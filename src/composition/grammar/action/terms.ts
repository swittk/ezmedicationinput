import type {Indication} from "../indication/meaning";
import type {TimeValue} from "../temporal/values";
import type { CompositionMember } from "../../domain";
import { port, type SemanticKey } from "../../kernel";
import type { AdviceArgument, AdviceFrame, AdviceRelation, MedicationInstructionActionDefinition, TextRange } from "../../../types";
import type { HpsgDoseFeature, HpsgInstructionDirective,HpsgInstructionConditionDaughter, HpsgInstructionWithholdingDaughter,
  HpsgScheduleFeature, HpsgMethodFeature, HpsgRouteFeature, HpsgSiteFeature } from "../../../hpsg/signature";
import type { CompositionSourceContext } from "../../source-context";

/** The source token objects are the caller's original lexer witnesses. A type
 * or spelling alone never identifies a second occurrence of the same head. */
export interface Source { readonly first:CompositionSourceContext["tokens"][number]; readonly last:CompositionSourceContext["tokens"][number];
  readonly range:TextRange; readonly text:string; readonly input:string; readonly provider:string; readonly sourceLocale?:string }
export interface LexicalHead { readonly permission?:Source; readonly surfaceAuthority?:"authored"|"normalized"; readonly source:Source; readonly definition:MedicationInstructionActionDefinition;
  readonly frame:AdviceFrame; readonly directive:HpsgInstructionDirective; readonly method?:HpsgMethodFeature;
  readonly route?:HpsgRouteFeature; readonly requiredConcepts?:readonly string[] }
export interface LocalNominal { readonly productStrength?:import("../../../hpsg/signature").HpsgInstructionFeature; readonly formRoute?:HpsgRouteFeature; readonly productForm?:LocalNominal; readonly infusionVehicle?:LocalNominal; readonly volumeMeasure?:true; readonly source:Source; readonly argument:AdviceArgument; readonly dose?:HpsgDoseFeature;
  readonly activityDisplacement?:TimeValue["magnitude"]; readonly temporalActivity?:import("../../../types").CanonicalActivityTimingExpr["activity"]; readonly site?:HpsgSiteFeature; readonly governor?:Source }
export interface Governor { readonly source:Source; readonly relation:AdviceRelation }
export interface ClinicalAction {
  /** Selected local disjunction/tuple source; it is not an independent
   * prescription or a list of dose/visit states in the chart. */
  readonly sharedPositions?:{list:import("../temporal/homogeneous").TimeList;span:import("../../domain").SelectedTokenSpan};
  /** Only the authentic explicitly bound Route; not an intrinsic Method/Site implication. */
  readonly explicitRouteDaughter?:HpsgRouteFeature;
  readonly selectedQuantity?:LocalNominal;
  readonly occurrenceWord?:{readonly source:Source; readonly exclusive:boolean};
  readonly occurrenceTime?:TimeValue;
  readonly activityTime?:TimeValue;
  readonly pendingRuntime?:TimeValue;
  readonly therapeuticPurpose?:LocalNominal;
  readonly manner?:LocalNominal;
  readonly procedureObject?:LocalNominal;
  readonly selectedMaterial?:{readonly operand:LocalNominal; readonly dietary:boolean};
  readonly indication?:Indication;
  readonly clinicalGuard?:HpsgInstructionConditionDaughter;
  readonly followUpCondition?:HpsgInstructionConditionDaughter;
  readonly standingTime?:TimeValue;
  /** Immutable envelope of an already selected adjunct; no source is re-read to regain this Action. */
  readonly carrier?:CompositionMember;
  /** Patient instructions, never an independently executable regimen. */
  readonly localSchedule?:HpsgScheduleFeature;
  readonly frame:AdviceFrame; readonly directive:HpsgInstructionDirective; readonly definition:MedicationInstructionActionDefinition;
  readonly attachmentClass:"procedure"|"administration"; readonly amount?:HpsgDoseFeature; readonly method?:HpsgMethodFeature;
  readonly route?:HpsgRouteFeature; readonly site?:HpsgSiteFeature; readonly withholding?:HpsgInstructionWithholdingDaughter;
  readonly repeatAmount?:{readonly argument:AdviceArgument; readonly amount:HpsgDoseFeature};
  readonly head?:LexicalHead; readonly receipts?:readonly (Source|LocalNominal|HpsgRouteFeature|AdviceArgument)[];
}
export function actionPortKey(a:ClinicalAction):SemanticKey {
  return a.head ? [a.head,a.carrier??null,...a.receipts??[]] : [a.frame,a.directive,a.definition,a.amount??null,a.method??null,a.site??null,a.route??null];
}
export const clinicalActionPort=port<ClinicalAction>("action.closed",actionPortKey);
export const headPort=port<LexicalHead>("action.head",v=>[v.source.first,v.source.last,v.definition]);
export const nominalPort=port<LocalNominal>("action.nominal",v=>[v.source.first,v.source.last,v.argument.role,
  v.argument.conceptId??null,v.argument.relation??null,v.governor?.first??null,v.dose?.unit??null,v.site?.coding?.code??null]);
export const governorPort=port<Governor>("action.argument-governor",v=>[v.source.first,v.source.last,v.relation]);
export const perDosePort=port<Source>("action.amount-marker",v=>[v.first,v.last]);
export const articlePort=port<Source & {readonly requiresAnatomy?:true}>("action.nominal-article",v=>[v.first,v.last,!!v.requiresAnatomy]);
export const partitivePort=port<Source>("action.quantity-partitive",v=>[v.first,v.last]);
export const routePort=port<{source:Source;route:HpsgRouteFeature}>("action.route",v=>[v.source.first,v.source.last,v.route.code]);
export const actionLexicalPorts=[headPort,nominalPort,governorPort,perDosePort,partitivePort,articlePort,routePort];
