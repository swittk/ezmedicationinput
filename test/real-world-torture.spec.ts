import type { R5ParserTestResult } from "./helpers/r5-parser";
import { describe, expect, it } from "vitest";
import cases from "./real-world-torture-cases.json";
import { parseSig } from "./helpers/r5-parser";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig as parsePublicSig, toFhirR5Dosages } from "../src";

type DoseTuple = [number, string | null];
type RangeTuple = [number, number, string | null];
interface TortureCase {
  name: string;
  input: string;
  locale?: string;
  dose?: DoseTuple;
  doseRange?: RangeTuple;
  route?: string;
  timing?: string;
  site?: string;
  siteCode?: string;
  localProcedure?: { site: { action: string; text: string; code: string }; duration: { action: string; value: number; unit: string } };
  method?: string;
  actions?: string[];
  conditionalActions?: { condition: string; action: string; sourceText: string }[];
  opaque?: string;
  forbiddenActions?: string[];
  forbiddenDose?: DoseTuple;
  forbiddenRoute?: string;
}

function items(result: R5ParserTestResult) {
  return result.items;
}

function actions(result: R5ParserTestResult): string[] {
  return result.meta.canonical.clauses.reduce<string[]>((all, clause) => {
    for (const action of clause.instructionGraph?.actions ?? []) all.push(action.predicate.lemma);
    return all;
  }, []);
}

function hasDose(result: R5ParserTestResult, expected: DoseTuple): boolean {
  return items(result).some((item) =>
    item.fhir.doseAndRate?.some((entry) => {
      const dose = entry.doseQuantity;
      return dose?.value === expected[0] && (expected[1] === null || dose.unit === expected[1]);
    })
  );
}

function hasRange(result: R5ParserTestResult, expected: RangeTuple): boolean {
  return items(result).some((item) =>
    item.fhir.doseAndRate?.some((entry) => {
      const range = entry.doseRange;
      return range?.low?.value === expected[0] &&
        range.high?.value === expected[1] &&
        (expected[2] === null || (range.low?.unit === expected[2] && range.high?.unit === expected[2]));
    })
  );
}

function field(result: R5ParserTestResult, kind: "route" | "site" | "method", expected: string): boolean {
  const needle = expected.toLowerCase();
  return items(result).some((item) => {
    const concept = kind === "route" ? item.fhir.route : kind === "site" ? item.fhir.site : item.fhir.method;
    const texts = [
      concept?.text,
      ...(concept?.coding ?? []).flatMap((coding) => [
        coding.display,
        ...Object.values(coding.i18n ?? {})
      ])
    ].filter((text): text is string => Boolean(text));
    return texts.some((text) => text.toLowerCase().includes(needle));
  });
}

function hasSiteCode(result: R5ParserTestResult, code: string): boolean {
  return items(result).some((item) =>
    item.fhir.site?.coding?.some((coding) => coding.code === code) ?? false
  );
}

function timing(result: R5ParserTestResult, expected: string): boolean {
  return items(result).some((item) => item.fhir.timing?.code?.text === expected);
}

describe("50-case real-world medication instruction torture corpus", () => {
  for (const value of cases as TortureCase[]) {
    it(value.name, () => {
      const result = parseSig(value.input, { locale: value.locale });
      expect(result.count).toBeGreaterThan(0);
      expect(result.longText.trim().length).toBeGreaterThan(0);
      if (value.dose) expect(hasDose(result, value.dose), "expected dose").toBe(true);
      if (value.doseRange) expect(hasRange(result, value.doseRange), "expected dose range").toBe(true);
      if (value.route) expect(field(result, "route", value.route), "expected route").toBe(true);
      if (value.site) expect(field(result, "site", value.site), "expected site").toBe(true);
      if (value.siteCode) expect(hasSiteCode(result, value.siteCode), "expected site code").toBe(true);
      if (value.localProcedure) {
        // An authored care-site belongs to its selected Action, not necessarily
        // the administration target of an executable medication.
        const parsed = parsePublicSig(value.input, { locale: value.locale });
        for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
          toFhirR5Dosages(parsed.fhir, parsed.course)]) {
          const input = JSON.parse(JSON.stringify(view));
          const rows = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
          const graphActions = rows.flatMap(r => r.syntax?.instructionGraph?.actions ?? []);
          const site = value.localProcedure.site, duration = value.localProcedure.duration;
          const selectedSite = graphActions.find(a => a.predicate.lemma === site.action)?.args
            .find(a => a.role === "site");
          expect(selectedSite).toMatchObject({ text: site.text, coding: { code: site.code } });
          const selectedDuration = graphActions.find(a => a.predicate.lemma === duration.action)?.args
            .find(a => a.role === "duration");
          expect(selectedDuration).toMatchObject({ quantity: { value: duration.value, unit: duration.unit } });
          expect(rows.flatMap(r => r.amounts ?? [])).toEqual([]);
          expect(nextDueDosesDetailed(input, { from: "2027-01-01T00:00:00Z",
            orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4 })).toEqual([]);
        }
      }
      if (value.method) expect(field(result, "method", value.method), "expected method").toBe(true);
      if (value.timing) expect(timing(result, value.timing), "expected timing").toBe(true);
      const parsedActions = actions(result);
      for (const action of value.actions ?? []) {
        expect(parsedActions, `expected action ${action}`).toContain(action);
      }
      if (value.conditionalActions) {
        // Check the authored condition-to-action ownership, including no extra action
        // borrowed from inside a condition predicate.
        const graphs = result.meta.canonical.clauses.flatMap(clause =>
          clause.instructionGraph ? [clause.instructionGraph] : []);
        const guardedActions = graphs.flatMap(graph => (graph.relations ?? [])
          .filter(relation => relation.kind === "if")
          .map(relation => ({
            condition: relation.condition?.text,
            action: relation.toActionIndex === undefined ? undefined
              : graph.actions[relation.toActionIndex]?.predicate.lemma,
            sourceText: relation.toActionIndex === undefined ? undefined
              : graph.actions[relation.toActionIndex]?.sourceText
          })));
        expect(parsedActions).toEqual(value.conditionalActions.map(expected => expected.action));
        expect(guardedActions).toEqual(value.conditionalActions);
      }
      if (value.opaque) {
        const opaque = result.meta.canonical.clauses.flatMap(clause =>
          clause.instructionGraph?.opaqueSpans?.map(span => span.text) ?? []);
        expect(opaque, "complete authored opaque instruction").toContain(value.opaque);
        expect(result.longText.toLowerCase()).toContain(value.opaque.toLowerCase());
      }
      for (const action of value.forbiddenActions ?? []) {
        expect(parsedActions, `unproved action ${action}`).not.toContain(action);
      }
      if (value.forbiddenDose) expect(hasDose(result, value.forbiddenDose), "forbidden dose").toBe(false);
      if (value.forbiddenRoute) expect(field(result, "route", value.forbiddenRoute), "forbidden route").toBe(false);
    });
  }
});
