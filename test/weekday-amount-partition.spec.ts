import { describe, expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function expectWeeks(parsed: ReturnType<typeof parseSig>, expected: unknown[], unresolved?:string) {
  expect(parsed.meta.leftoverText).toBe(unresolved);
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(form)));
    const rows: unknown[] = [];
    for (const stage of course.stages) for (const row of stage.administrations)
      rows.push([row.amounts?.[0]?.quantity?.value, row.schedule?.recurrence?.dayOfWeek]);
    expect(rows).toEqual(expected);
  }
}

describe("locally measured weekday programs", () => {
  const first = [[1, ["mon", "wed", "fri"]], [0.5, ["tue", "thu", "sat", "sun"]]];
  const next = [[3, ["tue", "thu"]], [2, ["mon", "wed", "fri", "sat", "sun"]]];
  it.each([
    "Take 1 tablet on Monday, Wednesday and Friday and half a tablet on other days. รับประทาน 3 เม็ดวันอังคาร พฤหัสบดี และ 2 เม็ดวันอื่น.",
    "กินยา 1 เม็ด วันจันทร์ พุธ ศุกร์ และครึ่งเม็ดในวันอื่นๆ. Take 3 tablets on Tuesday and Thursday and 2 tablets on other days."
  ])("resolves each amount against its own program: %s", source => {
    expectWeeks(parseSig(source), [...first, ...next]);
  });
  it("preserves a caller-selected unit and distinct earlier calendars", () => {
    const source = "Take 2 tabules on Friday and 0.5 tabule on other days. Take 3 tabules on Tuesday Thursday and 2 tabules on other days.";
    expectWeeks(parseSig(source, { unitMap: { tabule: "tab", tabules: "tab" } }), [
      [2, ["fri"]], [0.5, ["mon", "tue", "wed", "thu", "sat", "sun"]], ...next
    ]);
  });
  it("never complements an explicit second calendar, even when Friday occurs in both", () => {
    const source = "Take 1 tablet on Monday Wednesday and 0.5 tablet on Tuesday Thursday. Take 3 tablets on Monday Friday and 2 tablets on Friday Saturday.";
    expectWeeks(parseSig(source), [[1, ["mon", "wed"]], [0.5, ["tue", "thu"]], [3, ["mon", "fri"]], [2, ["fri", "sat"]]]);
  });
  it("does not turn an alternative pair of weekdays into an additive antecedent", () => {
    expectWeeks(parseSig("Take 1 tablet on Monday or Wednesday and 0.5 tablet on other days."),
      [[1, ["mon"]], [1, ["wed"]], [0.5, undefined]], "on other days");
  });
  it("retains the same registered wording when it really is a Site", () => {
    const parsed = parseSig("Apply 1 g to other days", { siteCodeMap: { "other days": {
      coding: { system: "urn:clinic:sites", code: "local-site", display: "Clinic site" }
    } } });
    for (const form of [parsed.fhir, toFhirR5Dosages(parsed.fhirNext)]) {
      expect(form[0].site?.coding?.[0]?.code).toBe("local-site");
      expect(form[0].timing?.repeat?.dayOfWeek).toBeUndefined();
    }
  });
});
