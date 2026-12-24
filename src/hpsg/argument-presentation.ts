import type { NominalSiteWording } from "../body-site-nominal-wording";
import type { InstructionObjectDeterminer } from "../instruction-action-locale-adapter";
import type { BodySiteObjectWording } from "../body-site-grammar";
import type { AdviceArgument, BodySiteRestriction, BodySiteSpatialRelation } from "../types";

/** Typed ownership of a selected nominal and its presentation, not a display label. */
export const argumentPresentation = Symbol("native-argument-presentation");
export type ArgumentPresentation = {
  kind: "localized-relative";
  base: AdviceArgument;
  sourceLocale: string;
  restriction: BodySiteRestriction;
} | { kind: "spatial-site"; base?: AdviceArgument; relation: BodySiteSpatialRelation; targetLabels?: Record<string, string>; targetWording?: NominalSiteWording }
  | { kind: "nominal-site"; wording: NominalSiteWording; englishObjectWording?: BodySiteObjectWording }
  | { kind: "english-object"; parts: BodySiteObjectWording }
  | { kind: "object-determiner"; determiner: InstructionObjectDeterminer;
      labels?: Readonly<Record<string, string>>; base?: AdviceArgument;
      source?: { locale: string; text: string }; normalize?: true }
  | { kind: "material-qualifier"; partitive?: true; noun: Readonly<Record<string, string>>; modifier: Readonly<Record<string, string>>; sourceLocale?: string; source: string }
  | { kind: "counted-condition"; baseLabels?: Readonly<Record<string, string>>; sourceLocale: string; source: string }
  | { kind: "condition-resolution"; labels: Readonly<Record<string, string>>; sourceLocale: string; sourceWording?: string }
  | { kind: "incorporated-site"; baseI18n: Readonly<Record<string, string>>; englishObjectWording?: BodySiteObjectWording }
  | { kind: "coordinated-nominal"; daughters: readonly { argument: AdviceArgument; connector: string }[] };
export type PresentationArgument = AdviceArgument & {
  [argumentPresentation]?: ArgumentPresentation;
};

/** Read the original counted-situation receipt, not the spelling of
 * its nominal, a generic count elsewhere, or a measured threshold. */
export function countedSituationArgument(argument: unknown): argument is PresentationArgument {
  return !!argument && typeof argument === "object" &&
    (argument as PresentationArgument)[argumentPresentation]?.kind === "counted-condition";
}

/** A daughter becoming an action argument keeps its nominal presentation inputs. */
export function retainSiteNominalWording(
  argument: PresentationArgument, wording: NominalSiteWording | undefined
): void {
  if (wording) argument[argumentPresentation] = { kind: "nominal-site", wording };
}
