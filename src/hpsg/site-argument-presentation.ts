import type { BodySiteObjectWording } from "../body-site-grammar";
import type { AdviceArgument, BodySiteRestriction } from "../types";

/** A native Site's selected nominal and relative daughter, not a display label. */
export const siteArgumentPresentation = Symbol("native-site-argument-presentation");
export type SiteArgumentPresentation = {
  kind: "localized-relative";
  baseText: string;
  baseI18n?: Readonly<Record<string, string>>;
  sourceLocale: string;
  restriction: BodySiteRestriction;
} | { kind: "english-object"; parts: BodySiteObjectWording }
  | { kind: "incorporated-site"; baseI18n: Readonly<Record<string, string>> }
  | { kind: "coordinated-nominal"; daughters: readonly { argument: AdviceArgument; connector: string }[] };
export type SitePresentationArgument = AdviceArgument & {
  [siteArgumentPresentation]?: SiteArgumentPresentation;
};
