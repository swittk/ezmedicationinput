import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function readings(text: string) {
  const parsed = parseSig(text), out = [];
  for (const input of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const saved = JSON.parse(JSON.stringify(input));
    out.push({ member: importCanonicalCourse(saved).stages[0].administrations[0],
      thai: formatSig(saved, "long", { locale: "th", realizationMode: "normalized" }) });
  }
  return out;
}

it.each([
  ["Wash the left elbow at 08:00.", "368148009", "08:00:00", "ข้อศอกซ้าย"],
  ["Wash the face at 09:00.", "89545001", "09:00:00", "ใบหน้า"]
])("keeps the imperative, its coded anatomy and its selected clock together in %s", (text, code, clock, target) => {
  for (const { member, thai } of readings(text)) {
    expect(member.syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "wash" }, args: [
      { role: "site", coding: { code } }, { role: "time", normalized: clock }
    ] }]);
    expect(member.amounts ?? []).toHaveLength(0);
    expect(thai).toContain("ล้าง" + target);
    expect(thai).toContain(clock.slice(0, 5));
  }
});

it("does not give a later administration's clock or amount to the preceding wash", () => {
  for (const { member } of readings("Wash the right knee. Apply 1 g to the left elbow at 11:15.")) {
    const wash = member.syntax?.instructionGraph?.actions.find(a => a.predicate.lemma === "wash");
    expect(wash?.args).toMatchObject([{ role: "site", normalized: "right knee" }]);
    expect(member.schedule?.recurrence?.clocks).toEqual(["11:15:00"]);
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
    expect(member.syntax?.site?.text).toBe("left elbow");
  }
});

it("matches every authored clock occurrence in a coordinated time constituent", () => {
  for (const { member } of readings("Wash the face at 09:00 and 18:00.")) {
    const actions = member.syntax?.instructionGraph?.actions;
    expect(actions).toMatchObject([{ predicate: { lemma: "wash" }, args: [
      { role: "site", coding: { code: "89545001" } }, { role: "time", normalized: "09:00:00" },
      { role: "time", normalized: "18:00:00" }
    ] }]);
  }
});
