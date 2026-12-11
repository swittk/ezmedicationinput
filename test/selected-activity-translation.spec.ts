import { expect, it } from "vitest";
import { formatSig, getPrimitiveTranslation, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const source = "Use after meals; rinse with clean water before use";
const normalized = { locale: "th", realizationMode: "normalized" as const };
const expected = "ใช้ยา หลังอาหาร. ล้างด้วยน้ำสะอาดก่อนใช้.";

it("exports the local Activity label and renders it once on its selected Action", () => {
  const parsed = parseSig(source, { locale: "en" });
  const r5 = toFhirR5Dosages(parsed.fhir, parsed.course);
  for (const row of [r5[0].additionalInstruction?.[1],
    parsed.fhirNext.step![0].component![0].additionalInstruction?.[1]]) {
    expect(row?.text).toBe("before use");
    expect(getPrimitiveTranslation(row?._text, "th")).toBe("ก่อนใช้");
  }
  for (const input of [parsed.meta.canonical.course!, r5, parsed.fhirNext]) {
    const view = structuredClone(input);
    const before = JSON.stringify(view);
    expect(formatSig(view, "long", normalized)).toBe(expected);
    expect(JSON.stringify(view)).toBe(before);
  }
});
