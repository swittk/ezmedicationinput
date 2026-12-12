import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const week = { from, orderedAt: from, timeZone: "UTC", durationValue: 7, durationUnit: FhirPeriodUnit.Day };

it.each(["{custom liquid}", "[custom liquid]", "{salt water}", "{water}", "{Thai medium น้ำ}"])(
  "keeps %s within its governing preparation and outside the route", medium => {
    const lead = "Dissolve 1 tablet in " + medium;
    const source = lead + ", then drink twice daily.";
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const dosage = JSON.parse(JSON.stringify(view));
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages).toHaveLength(1);
      const members = stages[0].administrations;
      expect(members).toHaveLength(1);
      const member = members[0], graph = member.syntax!.instructionGraph!;
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["dissolve", "drink"]);
      expect(member.route?.coding?.[0]?.code).toBe("26643006");
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      const action = graph.actions[0];
      expect(action.sourceText).toBe(lead);
      expect(action.span).toMatchObject({ start: 0, end: lead.length });
      const material = action.args.find(a => a.role === "material" || a.role === "substance")!;
      expect(source.slice(material.span!.start, material.span!.end)).toBe(medium);
      expect(material.text).toBe(medium.slice(1, -1));
      if (medium === "{Thai medium น้ำ}") {
        for (const locale of ["en", "th"]) {
          const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
          expect(label.toLowerCase()).toContain("thai medium น้ำ");
        }
      } else if (medium === "{water}") expect(material.conceptId).toBe("water");
      else expect(material.conceptId).toBeUndefined();
      expect(calculateTotalUnits({ ...week, dosage })).toMatchObject({ totalUnits: 14, unit: "tab" });
    }
  });
