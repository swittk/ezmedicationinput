import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function checkConditions(source: string, names: string[], codes: string[], negatives: number[], count = 1) {
  const p = parseSig(source);
  for (const input of [p.meta.canonical.course!, p.fhir, p.fhirNext,
    toFhirR5Dosages(p.fhir, p.course), toFhirR5Dosages(p.fhirNext)]) {
    const course = importCanonicalCourse(structuredClone(input));
    expect(course.instruction).toBe(source);
    const members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(count);
    for (const member of members) {
      const graph = member.syntax!.instructionGraph!;
      expect(graph.actions.map(action => action.predicate.lemma)).toEqual(names);
      expect(graph.actions.map(action => action.polarity)).toEqual(
        names.map((_, index) => negatives.includes(index) ? "negate" : undefined));
      expect(graph.relations?.filter(relation => relation.kind === "if")).toMatchObject(
        codes.map((code, toActionIndex) => ({ toActionIndex, condition: { coding: { code } } })));
    }
  }
}

const dizzy = "404640003", rash = "271807003", drowsy = "79519003";

it("keeps the rash condition on the call and only dizziness on the hold in both weekday choices", () => {
  checkConditions("Take 1 tablet twice daily on Tuesdays or Thursdays. Hold the morning dose on Tuesday if dizzy and call your doctor if rash occurs.",
    ["hold", "call"], [dizzy, rash], [], 2);
  checkConditions("รับประทาน 1 เม็ด วันละ 2 ครั้ง วันอังคารหรือวันพฤหัสบดี งดยามื้อเช้าวันอังคารถ้าเวียนศีรษะและโทรหาแพทย์ถ้ามีผื่น",
    ["withhold-administration", "call"], [dizzy, rash], [], 2);
});

it("keeps a separately guarded follow-up affirmative and an explicit prohibition negative", () => {
  for (const source of ["Do not drive if dizzy and call your doctor if rash occurs.",
    "ห้ามขับรถถ้าเวียนศีรษะและโทรหาแพทย์ถ้ามีผื่น"]) {
    checkConditions(source, ["drive", "call"], [dizzy, rash], [0]);
  }
  checkConditions("Do not drive if dizzy and do not call your doctor if rash occurs.",
    ["drive", "call"], [dizzy, rash], [0, 1]);
});

it("preserves a shared prohibition with either a shared condition or independent conditions", () => {
  checkConditions("Do not drink alcohol if dizzy and drive if drowsy.",
    ["drink", "drive"], [dizzy, drowsy], [0, 1]);
  checkConditions("Do not drink alcohol and drive if drowsy.",
    ["drink", "drive"], [drowsy, drowsy], [0, 1]);
});

it("retains independent predicates on two positive conjuncts and on repeated disjunctive heads", () => {
  checkConditions("Call your doctor if rash occurs and consult your pharmacist if dizzy.",
    ["call", "consult"], [rash, dizzy], []);
  checkConditions("Call your doctor if dizzy or call the clinic if rash occurs.",
    ["call", "call"], [dizzy, rash], []);
});

it.each([
  { source: "Take 3 capsules if dizzy take 2 capsules if nauseated take 1 capsule if anxious",
    amounts: [3, 2, 1], codes: ["404640003", undefined, undefined], symptoms: ["nauseated", "anxious"] },
  { source: "รับประทาน 1 เม็ด ถ้าเวียนหัว รับประทาน 2 เม็ด ถ้าคลื่นไส้",
    amounts: [1, 2], codes: ["404640003", "422587007"], symptoms: [] },
  { source: "Take 2 tablets if qxka take 4 tablets if qxkb take 3 tablets if qxkc take 2 tablets if qxkd",
    amounts: [2, 4, 3, 2], codes: [undefined, undefined, undefined, undefined],
    symptoms: ["qxka", "qxkb", "qxkc", "qxkd"] }
])("keeps each postposed predicate with the measured command in $source", async ({ source, amounts, codes, symptoms }) => {
  const { formatSig, nextDueDosesDetailed } = await import("../src");
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const from = "2027-01-04T00:00:00Z";
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir), toFhirR5Dosages(parsed.fhirNext)]) {
    const wire = JSON.parse(JSON.stringify(form));
    const stages = importCanonicalCourse(wire).stages;
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(a => a.amounts?.[0]?.quantity?.value)).toEqual(amounts);
    expect(rows.every(a => a.asNeeded)).toBe(true);
    expect(rows.map(a => a.syntax?.prn?.reason?.coding?.code)).toEqual(codes);
    const label = formatSig(wire, "long", { locale: "en", realizationMode: "normalized" });
    expect(label.match(/qxk[a-d]|nauseated|anxious/g) ?? []).toEqual(symptoms);
    expect(nextDueDosesDetailed(wire, { from, orderedAt: from, timeZone: "UTC", limit: 8 })).toEqual([]);
  }
});

it.each([
  { source: "Take 2 capsules daily qtv take 1 capsule if dizzy", residue: undefined },
  { source: "รับประทาน 2 เม็ด วันละครั้ง qjz รับประทาน 1 เม็ด ถ้าเวียนหัว", residue: undefined },
  { source: "Take 2 capsules qvk take 1 capsule if dizzy", residue: undefined },
  { source: "Take 2 tablets qcu take 1 tablet if dizzy take 3 tablets if", residue: "take 3 tablets if" }
])("keeps the second measured directive's guard after an opaque instruction in $source", ({ source, residue }) => {
  const parsed = parseSig(source);
  if (residue) expect(parsed.meta.leftoverText).toBe(residue);
  else expect(parsed.meta.leftoverText).toBeFalsy();
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir), toFhirR5Dosages(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(structuredClone(form)).stages.flatMap(stage => stage.administrations);
    expect(rows.map(a => a.amounts?.[0]?.quantity?.value)).toEqual([2, 1]);
    expect(rows.map(a => !!a.asNeeded)).toEqual([false, true]);
    expect(rows.map(a => a.syntax?.prn?.reason?.coding?.code)).toEqual([undefined, dizzy]);
  }
});

it("keeps a following measured command's bedtime off the first daily amount", () => {
  const parsed = parseSig("Take 2 capsules daily qwd take 1 capsule at bedtime");
  for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir), toFhirR5Dosages(parsed.fhirNext)]) {
    const rows = importCanonicalCourse(structuredClone(form)).stages.flatMap(stage => stage.administrations);
    expect(rows.map(a => a.amounts?.[0]?.quantity?.value)).toEqual([2, 1]);
    expect(rows[0].schedule?.recurrence?.frequency).toBe(1);
    expect(rows[0].schedule?.recurrence?.anchors?.length ?? 0).toBe(0);
    expect(rows[1].schedule?.recurrence?.anchors).toHaveLength(1);
  }
});
