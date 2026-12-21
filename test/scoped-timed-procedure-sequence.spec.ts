import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const english = "If rash, remove patch before sleep, then apply new patch in the morning";
const thai = "ถ้าปวดให้เอาแผ่นแปะออกก่อนนอนแล้วแปะแผ่นใหม่ตอนเช้า";

it.each([[english, thai, "Rash", "Pain"], [thai, english, "Pain", "Rash"]] as const)(
  "keeps each local predicate on its two procedures, starting with %s", (a, b, first, second) => {
    const parsed = parseSig(a + ". " + b + ".");
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const projection of [parsed.meta.canonical.course, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const wire = JSON.parse(JSON.stringify(projection));
      const rows: ReturnType<typeof importCanonicalCourse>["stages"][number]["administrations"] = [];
      for (const stage of importCanonicalCourse(wire).stages) rows.push(...stage.administrations);
      expect(rows).toHaveLength(2);
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i], graph = row.syntax?.instructionGraph, symptom = i ? second : first;
        expect(row.amounts).toBeUndefined();
        expect(row.method).toBeUndefined();
        expect(row.schedule).toBeUndefined();
        expect(graph?.actions.map(action => action.predicate.lemma)).toEqual(["remove", symptom === "Rash" ? "apply" : "apply_patch"]);
        const guards = graph?.relations?.filter(edge => edge.kind === "if");
        expect(guards).toMatchObject([{ toActionIndex: 0, condition: { normalized: symptom } },
          { toActionIndex: 1, condition: { normalized: symptom } }]);
        expect(graph?.relations).toEqual(expect.arrayContaining([expect.objectContaining({ kind: "then", fromActionIndex: 0, toActionIndex: 1 })]));
      }
      const from = "2027-01-01T00:00:00Z";
      expect(nextDueDoses(wire, { from, orderedAt: from, timeZone: "UTC", limit: 2 })).toEqual([]);
    }
  });

it("keeps an actual measured patch order and its own clock after the removal", () => {
  const parsed = parseSig("If rash, remove patch before sleep, then apply 2 patches at 08:00");
  for (const projection of [parsed.meta.canonical.course, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const row = importCanonicalCourse(JSON.parse(JSON.stringify(projection))).stages[0].administrations[0];
    expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "patch" });
    expect(row.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
    expect(row.predicate).toMatchObject({ kind: "state", name: "rash" });
  }
});
