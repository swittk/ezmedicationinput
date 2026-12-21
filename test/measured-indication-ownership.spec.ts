import { expect, it } from "vitest";
import { AdviceArgumentRole, importCanonicalCourse, parseSig, projectCanonicalCourse, type ParseOptions } from "../src";

const options: ParseOptions = { symptomMap: { crinkle: { coding: {
  system: "urn:clinic", code: "crinkle", display: "Crinkle" } } } };

function views(text: string, options?: ParseOptions) {
  const parsed = parseSig(text, options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext].map(
    view => importCanonicalCourse(JSON.parse(JSON.stringify(view))));
}

it.each([
  ["Take 2 tablets for fever twice daily", 2, 2, "386661006", undefined],
  ["กิน 1 เม็ด สำหรับอาการปวด วันละครั้ง", 1, 1, "22253000", undefined],
  ["Take 2 tablets for crinkle twice daily", 2, 2, "crinkle", options],
  ["Take 1 tablet for migraine", 1, undefined, "37796009", undefined],
  ["Take 2 tablets for fever twice daily.", 2, 2, "386661006", undefined],
  ["กิน 1 เม็ด สำหรับอาการปวด.", 1, undefined, "22253000", undefined],
  ["Take 2 tablets for crinkle;", 2, undefined, "crinkle", options]
] as const)("keeps the original measured administration beside its own indication: %s", (text, amount, count, code, opts) => {
  for (const course of views(text, opts)) {
    const administrations = course.stages[0].administrations;
    expect(administrations).toHaveLength(1);
    const dose = administrations[0];
    expect(dose.amounts?.[0].quantity).toMatchObject({ value: amount, unit: "tab" });
    expect(dose.schedule?.recurrence?.frequency).toBe(count);
    expect(dose.asNeeded).toBe(true);
    expect(projectCanonicalCourse(course).fhir[0].asNeededFor?.[0].coding?.[0].code).toBe(code);
  }
});

it("keeps the next separate dose mandatory and its own amount intact", () => {
  for (const course of views("Take 1 tablet for pain daily and take 2 tablets at bedtime")) {
    const members = [];
    for (const stage of course.stages) for (const member of stage.administrations) members.push(member);
    expect(members.map(d => d.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(members[0].asNeeded).toBe(true);
    expect(members[1].asNeeded).toBeFalsy();
    expect(members[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
  }
});

it("keeps procedural findings, medication duration and a prohibiting action distinct", () => {
  for (const course of views("Observe for dizziness twice daily")) {
    const procedure = course.stages[0].administrations[0];
    expect(procedure.amounts?.length ?? 0).toBe(0);
    expect(procedure.asNeeded).toBeFalsy();
    expect(procedure.syntax?.instructionGraph?.actions[0].args[0]).toMatchObject({
      role: AdviceArgumentRole.Object, relation: "for", text: "dizziness"
    });
  }
  for (const course of views("Take 1 tablet for 2 days")) {
    const dose = course.stages[0].administrations[0];
    expect(dose.asNeeded).toBeFalsy();
    expect(dose.amounts?.[0].quantity?.value).toBe(1);
    expect(dose.schedule?.recurrence?.courseLength?.value).toBe(2);
    expect(dose.schedule?.recurrence?.courseLength?.unit).toMatch(/^(d|days)$/);
  }
  for (const course of views("Do not take 1 tablet for pain daily")) {
    const instruction = course.stages[0].administrations[0];
    expect(instruction.amounts?.length ?? 0).toBe(0);
    expect(instruction.syntax?.instructionGraph?.actions[0].polarity).toBe("negate");
  }
});

it("keeps a following scheduled dose mandatory across the indicated dose's punctuation", () => {
  for (const course of views("Take 1 tablet for pain; Take 2 tablets at bedtime.")) {
    const doses = course.stages.flatMap(stage => stage.administrations);
    expect(doses.map(dose => dose.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(doses[0].asNeeded).toBe(true);
    expect(doses[1].asNeeded).toBeFalsy();
    expect(doses[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
  }
});
