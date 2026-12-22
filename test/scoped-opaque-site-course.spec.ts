import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { orderedAt: from, from, timeZone: "UTC", limit: 20 };
const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

function views(source: string) {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  const r6 = fresh(parsed.fhirNext);
  return [parsed.meta.canonical.course!, fresh(parsed.fhir), r6, fresh(toFhirR5Dosages(r6))];
}

describe("selected group and independently authored opaque note", () => {
  it("retains separate repeated instructions on the separately selected arm/leg and hand/foot groups", () => {
    for (const n of [1, 2, 4, 8]) {
      const members: string[] = [];
      for (let i = 0; i < n; i++)
        members.push((i ? "Then apply to " : "Apply to ") + (i % 2 ? "hand and foot" : "arm and leg") + ". Do not ingest.");
      for (const wire of views(members.join(" "))) {
        const positions: string[][] = [];
        for (const stage of importCanonicalCourse(wire).stages) {
          const selected: string[] = [];
          for (const member of stage.administrations) {
            expect(member.amounts ?? []).toEqual([]);
            const target = member.target?.coding?.[0]?.code;
            if (target) selected.push(target);
          }
          if (selected.length) positions.push(selected);
        }
        expect(positions).toEqual(Array.from({ length: n }, (_, i) =>
          i % 2 ? ["85562004", "56459004"] : ["53120007", "61685007"]));
        expect(formatSig(wire, "long", { locale: "en", realizationMode: "normalized" }).match(/do not ingest/gi)?.length).toBe(n);
        expect(nextDueDosesDetailed(wire, query)).toEqual([]);
        expect(() => calculateTotalUnits({ ...query, dosage: wire, durationValue: 2, durationUnit: "d" })).toThrow(/no executable/u);
      }
    }
  });

  it.each(["and", "or"] as const)("keeps the typed %s and editable opaque source without a medication Amount", link => {
    for (const wire of views("Apply to arm " + link + " leg. Quzvu. Quzvu.")) {
      const targets: string[] = [];
      for (const stage of importCanonicalCourse(wire).stages)
        for (const member of stage.administrations) {
          if (link === "or") {
            expect(member.syntax?.administrationTargetGroup?.coordination).toBe("disjunction");
            for (const t of member.syntax!.administrationTargetGroup!.targets) targets.push(t.coding?.code ?? "");
          } else targets.push(member.target?.coding?.[0]?.code ?? "");
          expect(member.amounts ?? []).toEqual([]);
        }
      expect(targets).toEqual(["53120007", "61685007"]);
      expect(formatSig(wire, "long", { locale: "en", realizationMode: "normalized" }).match(/quzvu/gi)?.length).toBe(2);
      expect(nextDueDosesDetailed(wire, query)).toEqual([]);
    }
  });
});
