import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

it("keeps each linked indication on the unmeasured application that selected its own site", () => {
  const source = "Apply to below left knee before sleep and when itchy. Apply to below right elbow before sleep and when itchy.";
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const detached = structuredClone(view);
    const rows = importCanonicalCourse(detached).stages.flatMap(s => s.administrations);
    expect(rows.map(r => [r.target?.text, r.schedule?.recurrence?.anchors, r.amounts, r.asNeeded])).toEqual([
      ["below left knee", ["HS"], undefined, true], ["below right elbow", ["HS"], undefined, true]
    ]);
    const wording = formatSig(detached, "long", { locale: "en", realizationMode: "normalized" });
    expect(wording.match(/below the (?:left knee|right elbow) as needed for itch/g)).toEqual([
      "below the left knee as needed for itch", "below the right elbow as needed for itch"
    ]);
  }
});

it.each([
  ["below left knee", "82169009"],
  ["below right elbow", "368149001"]
])("preserves both the application and the finding at %s through the actual English and Thai labels", (site, code) => {
  const original = parseSig("Apply to " + site + " before sleep and when itchy");
  const q = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
  for (const locale of ["en", "th"] as const) {
    const labels = new Set([original.meta.canonical.course!, original.fhir, original.fhirNext, toFhirR5Dosages(original.fhir)]
      .map(input => formatSig(structuredClone(input), "long", { locale, realizationMode: "normalized" })));
    for (const label of labels) {
      const parsed = parseSig(label, { locale });
      expect(parsed.meta.leftoverText).toBeFalsy();
      for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir)]) {
        const detached = structuredClone(input);
        const rows = importCanonicalCourse(detached).stages.flatMap(s => s.administrations);
        expect(rows).toHaveLength(1);
        const row = rows[0], target = { relationCoding: { code: "351726001" }, targetCoding: { code } };
        expect(row.siteSpatialRelation).toMatchObject(target);
        expect(row.syntax?.prn?.reason?.spatialRelation).toMatchObject(target);
        expect(row.asNeeded).toBe(true);
        expect(row.amounts).toBeUndefined();
        expect(nextDueDoses(detached, q)).toEqual(["2027-01-04T22:00:00+00:00", "2027-01-05T22:00:00+00:00"]);
        expect(formatSig(detached, "long", { locale: "en", realizationMode: "normalized" }))
          .toContain("below the " + site.slice("below ".length));
      }
    }
  }
});
