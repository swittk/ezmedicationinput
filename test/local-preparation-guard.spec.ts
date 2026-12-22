import { expect, it } from "vitest";
import { FhirPeriodUnit, calculateTotalUnits, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { orderedAt: from, from, timeZone: "UTC", limit: 16, eventClock: { MORN: "07:15", EVE: "19:30" } };

function check(source: string, activity: string, face: string) {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const form of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const wire = JSON.parse(JSON.stringify(form));
    const { stages } = importCanonicalCourse(wire);
    expect(stages).toHaveLength(1);
    expect(stages[0].administrations).toHaveLength(1);
    const row = stages[0].administrations[0];
    expect(row.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(row.target).toBeFalsy();
    const graph = row.syntax!.instructionGraph!;
    expect(graph.actions.map(f => f.predicate.lemma)).toEqual(["shake", "wash", "wash"]);
    expect(graph.actions[0].args).toContainEqual(expect.objectContaining({ role: "activity", relation: "before", text: activity }));
    expect(graph.actions[1].args.some(arg => arg.role === "activity")).toBe(false);
    expect(graph.actions[2].args.some(arg => arg.text === face)).toBe(true);
    expect(graph.relations?.filter(edge => edge.kind === "if").map(edge => edge.toActionIndex)).toEqual([2]);
    const due = nextDueDosesDetailed(wire, week).filter(d => d.time < "2027-01-11");
    expect(due).toHaveLength(14);
    for (let i = 0; i < due.length; i++) {
      expect(due[i].time.slice(11, 16)).toBe(i % 2 ? "19:30" : "07:15");
      expect(due[i].administration.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "mL" });
    }
  }
}

it.each([". ", "; ", ", ", " "])("retains each procedural argument with boundary %j", gap => {
  check("Use 2 mL morning and evening" + gap + "shake the bottle well before use, wash your hands, wash the face if a rash occurs.",
    "use", "the face");
  check("ใช้ 2 มล. เช้าเย็น" + gap + "เขย่าขวดก่อนใช้ ล้างมือ ล้างหน้าถ้ามีผื่น.", "ใช้", "หน้า");
}, 30000);

const localTh = (n: number) =>
  "ใช้ " + n + " มล. เช้าเย็น, เขย่าขวดก่อนใช้ ล้างมือ ล้างหน้าถ้ามีผื่น.";
const localEn = (n: number) =>
  "Use " + n + " mL morning and evening, shake the bottle well before use, wash your hands, wash the face if a rash occurs.";

it.each([["en", localEn, 2], ["th", localTh, 2], ["en", localEn, 8], ["th", localTh, 8]] as const)(
  "keeps each original measured program and its own rash predicate (%s, %s, %i)", (locale, wording, count) => {
    const parts: string[] = [];
    for (let i = 0; i < count; i++) parts.push(wording(i + 2));
    const parsed = parseSig(parts.join(" "), { locale });
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const dosage of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
      toFhirR5Dosages(parsed.fhirNext)].map(wire => JSON.parse(JSON.stringify(wire)))) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual(parts.map((_, i) => i + 2));
      for (const row of rows) {
        const graph = row.syntax?.instructionGraph;
        expect(graph?.actions.map(a => a.predicate.lemma)).toEqual(["shake", "wash", "wash"]);
        expect(graph?.relations?.filter(e => e.kind === "if").map(e => e.toActionIndex)).toEqual([2]);
      }
      const due = nextDueDosesDetailed(dosage, { ...week, limit: count * 2 });
      expect(due).toHaveLength(count * 2);
      expect(due.map(d => d.time.slice(11, 16))).toEqual([
        ...parts.map(() => "07:15"), ...parts.map(() => "19:30")
      ]);
      expect(calculateTotalUnits({ dosage, ...week, durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits)
        .toBe(7 * count * (count + 3));
    }
  });
