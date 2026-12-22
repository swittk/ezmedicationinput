import { expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src";
import { parseInstructionGraphExtension } from "../src/instruction-graph-fhir";

const instructionConceptMap = {
  gauze: { role: AdviceArgumentRole.Material, code: "plain", display: "Gauze" },
  "gauze once": { role: AdviceArgumentRole.Material, code: "wrap", display: "Gauze Once" },
  "gauze twice": { role: AdviceArgumentRole.Material, code: "other", display: "Gauze Twice" }
};

it("keeps both independently punctuated application recipients and their local schedules", () => {
  const parsed = parseSig("Apply to the arm with gauze once daily.; Apply to the wound with gauze twice daily.", {
    locale: "en", instructionConceptMap
  });
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.longText).toMatch(/once daily to the arm.*Apply with Gauze Once.*twice daily to the wound.*Apply with Gauze\./);
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const doses = projectCanonicalCourse(course).fhir;
    expect(doses.map(dose => dose.timing?.repeat?.frequency)).toEqual([1, 2]);
    expect(doses.map(dose => dose.additionalInstruction?.[0].text)).toEqual(["Apply with Gauze Once", "Apply with Gauze"]);
    expect(doses.map(dose => parseInstructionGraphExtension(dose.additionalInstruction?.[0].extension)!
      .actions[0].args[0].conceptId)).toEqual(["wrap", "plain"]);
  }
});

it("retains every explicitly repeated application without assigning a count to the accompaniment", () => {
  const parsed = parseSig("Apply to the wound with gauze daily.; Apply to the arm with cotton once daily.; Apply to the wound with gauze daily.", { locale: "en" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.fhir.map(dose => dose.additionalInstruction?.[0].text))
    .toEqual(["Apply with gauze", "Apply with cotton", "Apply with gauze"]);
  expect(parsed.fhir.map(dose => dose.timing?.repeat?.frequency)).toEqual([1, 1, 1]);
});

it.each([
  ["once", "Apply with Gauze Once", 1],
  ["twice", "Apply with Gauze", 2]
] as const)("keeps the full declared noun only if the %s daily cadence survives before the next dose",
  (count, label, frequency) => {
    const parsed = parseSig(`Apply to the arm with gauze ${count} daily, then take 2 tablets twice daily.`, {
      locale: "en", instructionConceptMap
    });
    expect(parsed.fhir[0].additionalInstruction?.[0].text).toBe(label);
    expect(parsed.fhir.map(dose => dose.timing?.repeat?.frequency)).toEqual([frequency, 2]);
    expect(parsed.fhir[1].doseAndRate?.[0].doseQuantity?.value).toBe(2);
    expect(parsed.fhir[1].additionalInstruction).toBeUndefined();
  });

it("retains each independently authored Material and measured sequel across punctuation", () => {
  const groups = [2, 3, 4, 5].map(value =>
    "Apply to the arm with gauze once daily, then take " + value + " tablets twice daily.");
  const parsed = parseSig(groups.join("; "), { locale: "en", instructionConceptMap });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
    const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
    expect(rows.map(row => [row.site?.text, row.doseAndRate?.[0].doseQuantity?.value,
      row.timing?.repeat?.frequency, row.additionalInstruction?.[0].text])).toEqual(
      [2, 3, 4, 5].flatMap(value => [["arm", undefined, 1, "Apply with Gauze Once"],
        [undefined, value, 2, undefined]]));
  }
});

it("keeps the real scheduled tablet before its separate undosed application", () => {
  const parsed = parseSig("Take 2 tablets daily, then apply to the arm with gauze once daily.", {
    locale: "en", instructionConceptMap
  });
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
    const rows = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
    expect(rows.map(row => [row.site?.text, row.doseAndRate?.[0].doseQuantity?.value,
      row.timing?.repeat?.frequency, row.additionalInstruction?.[0].text])).toEqual(
      [[undefined, 2, 1, undefined], ["arm", undefined, 1, "Apply with Gauze Once"]]);
  }
});
