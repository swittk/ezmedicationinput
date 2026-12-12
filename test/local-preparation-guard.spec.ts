import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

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
