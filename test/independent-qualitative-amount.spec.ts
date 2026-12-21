import { expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src";

it.each([
  ["Apply 1 g; use minimal", "420883007", "sparingly", false],
  ["ทา 1 กรัม วันละครั้ง; ใช้ทีละน้อย", "420883007", "sparingly", true],
  ["Apply 1 g daily, use minimal", "420883007", "sparingly", true],
  ["Apply 1 g daily / use minimal", "420883007", "sparingly", true],
  ["Apply 1 g daily and use liberally", "419125005", "liberally", true],
  ["ทา 1 กรัม วันละครั้ง และ ใช้ทีละน้อย", "420883007", "sparingly", true],
  ["ทา 1 กรัม วันละครั้ง, ใช้ทีละน้อย", "420883007", "sparingly", true],
  ["Apply 1 g daily; use liberally", "419125005", "liberally", true]
] as const)("keeps the separate qualitative instruction distinct from the only measurable amount: %s", (text, code, description, scheduled) => {
  const parsed = parseSig(text);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const dose = members[0], rows = projectCanonicalCourse(course).fhir;
    expect(dose.amounts).toHaveLength(1);
    expect(dose.amounts![0].quantity).toMatchObject({ value: 1, unit: "g" });
    expect(dose.schedule?.recurrence?.frequency).toBe(scheduled ? 1 : undefined);
    const advice = dose.syntax?.instructionGraph?.actions.find(action => action.args.some(arg =>
      arg.role === AdviceArgumentRole.Amount && arg.normalized === description));
    expect(advice).toBeDefined();
    expect(advice!.args[0].quantity).toBeUndefined();
    expect(rows[0].additionalInstruction?.filter(row => row.coding?.some(c => c.code === code))).toHaveLength(1);
  }
});

it("does not swallow a second measured application as a qualitative qualifier", () => {
  const parsed = parseSig("Apply 1 g daily; apply 2 g");
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const values = [];
    for (const stage of course.stages) for (const administration of stage.administrations)
      values.push(administration.amounts?.[0]?.quantity?.value);
    expect(values).toEqual([1, 2]);
  }
});


it.each(["Apply 1 g daily or use minimal", "ทา 1 กรัม วันละครั้ง หรือ ใช้ทีละน้อย"])(
  "keeps qualitative alternatives separate rather than attaching unconditional advice: %s", text => {
    const parsed = parseSig(text);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(2);
      const [dose, alternative] = members;
      expect(dose.amounts?.[0]?.quantity?.value).toBe(1);
      expect(alternative.amounts?.length ?? 0).toBe(0);
      expect(dose.choice?.groupId).toBeTruthy();
      expect(alternative.choice?.groupId).toBe(dose.choice!.groupId);
      expect(alternative.choice?.branchId).not.toBe(dose.choice!.branchId);
      expect(projectCanonicalCourse(course).fhir[0].additionalInstruction ?? []).toHaveLength(0);
    }
  });

it.each(["Apply 1 g daily and do not use minimal", "Apply 1 g daily, use minimal force"])(
  "preserves extra qualifiers without treating them as unconditional sparing advice: %s", text => {
    const parsed = parseSig(text);
    expect(parsed.longText).toMatch(/do not use minimal|minimal force/i);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
      const row = projectCanonicalCourse(course).fhir[0];
      expect(row.doseAndRate![0].doseQuantity?.value).toBe(1);
      expect(row.additionalInstruction?.some(i => i.coding?.some(c => c.code === "420883007"))).not.toBe(true);
    }
  });
