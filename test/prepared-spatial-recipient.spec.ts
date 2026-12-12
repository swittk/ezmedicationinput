import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed,
  parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

it("keeps the anatomical head, spatial target and indication on one measured application", () => {
  const source = "Pour 3 mL into your palm and rub on the scalp near the ear as needed for itching.";
  const parsed = parseSig(source, { locale: "en" }), original = JSON.stringify(parsed);
  expect(parsed.warnings).toEqual([]);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const start = "2027-01-04T00:00:00Z";
  const query = { from: start, orderedAt: start, timeZone: "UTC", durationValue: 14,
    durationUnit: FhirPeriodUnit.Day, limit: 3 };
  for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
    toFhirR5Dosages(parsed.fhir, parsed.course), toFhirR5Dosages(parsed.fhirNext)]) {
    const before = JSON.stringify(value), dosage = JSON.parse(before), course = importCanonicalCourse(dosage);
    expect(course.instruction).toBe(source);
    expect(course.stages).toHaveLength(1);
    const items = course.stages[0].administrations;
    expect(items).toHaveLength(1);
    expect(items[0].siteSpatialRelation).toMatchObject({
      relationCoding: { code: "C48927" }, targetCoding: { code: "117590005" }, sourceText: "near the ear"
    });
    const graph = items[0].syntax!.instructionGraph!;
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["pour", "rub"]);
    expect(graph.primaryOwnership).toMatchObject({ dose: { actionIndex: 0 }, administrationActionIndex: 1 });
    expect(graph.actions[0].args.find(a => a.role === "destination")?.text).toBe("your palm");
    const locus = graph.actions[1].args.find(a => a.role === "site")!;
    expect(locus.text).toBe("the scalp near the ear");
    expect(locus.relation).toBe("on");
    expect(source.slice(locus.span!.start, locus.span!.end)).toBe(locus.text);
    const rows = projectCanonicalCourse(course).fhir;
    expect(rows).toHaveLength(1);
    expect(rows[0].site?.coding?.[0].code).toBe("41695006");
    expect(rows[0].method?.text).toBe("Rub");
    expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 3, unit: "mL" });
    expect(rows[0].asNeeded).toBe(true);
    expect(rows[0].asNeededFor?.[0].coding?.[0].code).toBe("275921007");
    expect(nextDueDosesDetailed(dosage, query)).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(/no executable frequency or dosing time/u);
    expect(JSON.stringify(dosage)).toBe(before);
  }
  expect(JSON.stringify(parsed)).toBe(original);
});
