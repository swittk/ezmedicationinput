import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions
} from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 2, durationUnit: FhirPeriodUnit.Day };
const first = ["2027-01-01T00:00:00+00:00"];
const provider = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true };

function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  { tail: "may repeat if needed after 6 hours or call the clinic" },
  { tail: "repeat 1 tablet after 6 hours if needed or call the clinic" },
  { tail: "may repeat if pain persists every 6 hours or call the clinic", pain: true },
  { tail: "may repeat if needed after 6 hours or repeat in 4 hours", second: true },
  { tail: "may retake 2 tablets if needed after 6 hours or call the clinic", custom: true },
  { tail: "อาจกินซ้ำถ้าจำเป็นหลัง 6 ชั่วโมง หรือโทรหาแพทย์", thai: true }
])("preserves both selected endpoints across the postposed predicate in $tail", ({ tail, thai, custom, pain, second }) => {
  const source = (thai ? "กิน 1 เม็ดทันที, " : "Take 1 tablet now, ") + tail;
  for (const view of views(source, custom ? { instructionActionMap: { retake: provider } } : undefined)) {
    const before = JSON.stringify(view);
    const m = importCanonicalCourse(view).stages[0].administrations[0];
    const graph = m.syntax?.instructionGraph;
    expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({
      coordination: "disjunction", actionEndpoints: { leftActionIndex: 0, rightActionIndex: 1 }
    }));
    expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({ toActionIndex: 0 });
    const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(view, "long", { locale: "th", realizationMode: "normalized" });
    expect(en.split(" or ")).toHaveLength(2);
    expect(th.split("หรือ")).toHaveLength(2);
    expect(en).toContain((pain ? "if pain persists" : "if needed") + (second ? " or repeat" : " or call"));
    expect(th).toContain((pain ? "ถ้ายังปวด" : "ถ้าจำเป็น") + (second ? " หรือ ทำซ้ำ" : " หรือ โทร"));
    expect(nextDueDoses(view, query)).toEqual(first);
    expect(() => calculateTotalUnits({ dosage: view, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect(JSON.stringify(view)).toBe(before);
  }
});

it("preserves conjunction when the call is an additional instruction", () => {
  for (const view of views("Take 1 tablet now, may repeat if needed after 6 hours and call the clinic")) {
    const graph = importCanonicalCourse(view).stages[0].administrations[0].syntax?.instructionGraph;
    expect(graph?.connectorSpans).toContainEqual(expect.objectContaining({ coordination: "conjunction" }));
    expect(formatSig(view, "long", { locale: "en", realizationMode: "normalized" })).not.toContain(" or ");
    expect(formatSig(view, "long", { locale: "th", realizationMode: "normalized" })).not.toContain("หรือ");
  }
});
