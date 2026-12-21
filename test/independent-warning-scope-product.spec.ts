import { expect, it } from "vitest";
import { AdviceArgumentRole, AdviceRelation, FhirPeriodUnit, importCanonicalCourse, parseSig,
  projectCanonicalCourse, type ParseOptions } from "../src";

const custom: ParseOptions = { instructionConceptMap: { zorem: {
  role: AdviceArgumentRole.Object, code: "CLN", display: "zorem", i18n: { th: "โซเรม" }
} } };
it.each([
  ["Take 1 tablet daily. May cause drowsiness. Avoid alcohol if dizzy.", "if dizzy", "alcohol"],
  ["รับประทาน 1 เม็ดวันละครั้ง. ยาอาจทำให้ง่วงซึม. หลีกเลี่ยงแอลกอฮอล์ถ้าเวียนศีรษะ.", "ถ้าเวียนศีรษะ", "alcohol"],
  ["Take 1 tablet daily. May cause drowsiness. Avoid zorem if dizzy.", "if dizzy", "CLN"]
])("keeps a registered warning object and its condition, not a conditional dose: %s", (source, guard, code) => {
  const parsed = parseSig(source, custom);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const members = course.stages[0].administrations, member = members[0];
    expect(members).toHaveLength(1);
    expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, periodUnit: FhirPeriodUnit.Day });
    expect(member.asNeeded).toBeFalsy();
    const graph = member.syntax?.instructionGraph, edge = graph?.relations?.find(r => r.kind === AdviceRelation.If);
    expect(edge?.text).toBe(guard);
    expect(graph?.actions[edge!.toActionIndex]).toMatchObject({ predicate: { lemma: "avoid" },
      args: [expect.objectContaining({ coding: expect.objectContaining({ code }) })] });
    for (const row of projectCanonicalCourse(course).fhir[0].additionalInstruction ?? [])
      expect(row.coding ?? []).not.toContainEqual(expect.objectContaining({ code: "419822006" }));
  }
});

it.each([
  ["Take 1 tablet daily. May cause drowsiness. Avoid alcohol if dizzy. Take 2 tablets at bedtime.", false, true],
  ["Take 1 tablet daily. May cause drowsiness. Avoid alcohol. If dizzy, take 2 tablets at bedtime.", true, false]
] as const)("does not seal a warning across a different measured recipient: %s", (source, secondPrn, guardedWarning) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const members = [];
    for (const stage of course.stages) members.push(...stage.administrations);
    expect(members).toHaveLength(2);
    expect(members[0].amounts?.[0]?.quantity?.value).toBe(1);
    expect(members[1].amounts?.[0]?.quantity?.value).toBe(2);
    expect(!!members[1].asNeeded).toBe(secondPrn);
    const graph = members[0].syntax?.instructionGraph;
    expect(!!graph?.relations?.some(r => r.kind === AdviceRelation.If &&
      graph.actions[r.toActionIndex]?.predicate.lemma === "avoid")).toBe(guardedWarning);
  }
});

it("keeps each occurrence and its own condition across a repeated warning series", () => {
  const source = "Take 1 tablet daily. May cause drowsiness. If affected do not drive or operate machinery. " +
    Array.from({ length: 4 }, () => "Avoid alcohol if dizzy. Avoid alcohol.").join(" ");
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(input)));
    const member = course.stages[0].administrations[0], graph = member.syntax!.instructionGraph!;
    expect(member.amounts?.[0]?.quantity?.value).toBe(1);
    expect(member.schedule?.recurrence?.frequency).toBe(1);
    expect(graph.actions).toHaveLength(10);
    const guarded = new Set<number>();
    for (const edge of graph.relations ?? []) if (edge.kind === AdviceRelation.If) guarded.add(edge.toActionIndex);
    for (let i = 0; i < 8; i++) {
      expect(graph.actions[i + 2].predicate.lemma).toBe("avoid");
      expect(guarded.has(i + 2)).toBe(i % 2 === 0);
    }
  }
});
