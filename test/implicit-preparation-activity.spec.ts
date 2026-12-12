import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const site = (text: string) => ({ text, coding: { system: "urn:example:body", code: text, display: text } });
const origin = "2027-01-04T00:00:00Z";
function readings(separator: string, ending: string) {
  const source = "Pour 2 mL into the palm" + separator + "wash the face before use" + ending;
  const parsed = parseSig(source, { locale: "en", siteCodeMap: {
    wound: site("wound"), scalp: site("scalp"), face: site("face")
  } });
  return [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]
    .map(view => JSON.parse(JSON.stringify(view)));
}

for (const separator of [", ", "; ", ". ", " "]) {
  it("keeps three independently governed Activities across " + JSON.stringify(separator), () => {
    for (const input of readings(separator, " and apply to the wound after use and apply to the scalp before use")) {
      const { stages } = importCanonicalCourse(input);
      expect(stages).toHaveLength(1);
      const rows = stages[0].administrations;
      expect(rows.map(r => r.amounts?.length ?? 0)).toEqual([1, 0, 0, 0]);
      expect(rows.map(r => r.target?.text)).toEqual([undefined, undefined, "wound", "scalp"]);
      const pour = rows[0].syntax!.instructionGraph!.actions[0];
      expect(pour.predicate.lemma).toBe("pour");
      expect(pour.args.find(a => a.role === "destination")?.text).toContain("palm");
      const wash = rows[1].syntax!.instructionGraph!.actions[0];
      expect(wash.predicate.lemma).toBe("wash");
      expect(wash.args.find(a => a.role === "site")?.text).toContain("face");
      expect(wash.args.find(a => a.role === "activity")).toMatchObject({ relation: "before", text: "use" });
      expect(rows.slice(2).map(r => r.schedule?.recurrence?.activityTiming?.map(t => t.relation)))
        .toEqual([["after"], ["before"]]);
      expect(nextDueDoses(input, { orderedAt: origin, from: origin, timeZone: "UTC", limit: 3 })).toEqual([]);
    }
  });

  it("keeps the procedure outside the application choice across " + JSON.stringify(separator), () => {
    for (const input of readings(separator, " and apply to the wound or apply to the scalp")) {
      const { stages } = importCanonicalCourse(input);
      const rows = stages[0].administrations;
      expect(rows.map(r => r.target?.text)).toEqual([undefined, undefined, "wound", "scalp"]);
      expect(rows[0].choice).toBeUndefined();
      expect(rows[1].choice).toBeUndefined();
      expect(rows[2].choice!.groupId).toBe(rows[3].choice!.groupId);
      expect(rows[2].choice!.branchId).not.toBe(rows[3].choice!.branchId);
    }
  });

  it("keeps a three-day qualifier on Wash across " + JSON.stringify(separator), () => {
    for (const input of readings(separator, " for 3 days and apply to the wound and apply to the scalp")) {
      const { stages } = importCanonicalCourse(input);
      const rows = stages[0].administrations;
      expect(rows.map(r => r.schedule?.recurrence?.courseLength?.value)).toEqual([undefined, 3, undefined, undefined]);
      expect(rows[1].syntax!.instructionGraph!.actions[0].predicate.lemma).toBe("wash");
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.match(/3/g)).toHaveLength(1);
      }
    }
  });

  it("retains independently measured applications across " + JSON.stringify(separator), () => {
    for (const input of readings(separator, " and apply 1 g to the wound and apply 2 g to the scalp")) {
      const { stages } = importCanonicalCourse(input);
      const rows = stages[0].administrations;
      const amounts = rows.filter(r => r.amounts?.length);
      expect(amounts.map(r => r.amounts![0].quantity)).toMatchObject([
        { value: 2, unit: "mL" }, { value: 1, unit: "g" }, { value: 2, unit: "g" }
      ]);
      expect(amounts.slice(1).map(r => r.target?.text)).toEqual(["wound", "scalp"]);
    }
  });
}
