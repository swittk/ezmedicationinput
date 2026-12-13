import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function views(source: string) {
  const p = parseSig(source);
  expect(p.fhirNext.renderedInstruction).toBe(source);
  return [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]
    .map(v => JSON.parse(JSON.stringify(v)));
}

it.each(["2 hours", "2.5 hours", "30 minutes", "2.50 hours later"])(
  "retains %s once beside a closed medication clock", tail => {
    for (const view of views("Take 1 tablet at 08:30 and " + tail)) {
      const administrations = importCanonicalCourse(view).stages[0].administrations;
      expect(administrations).toHaveLength(1);
      expect(administrations[0].schedule?.recurrence?.clocks).toEqual(["08:30:00"]);
      expect(administrations[0].schedule?.recurrence?.courseLength).toBeUndefined();
      for (const locale of ["en", "th"])
        expect(formatSig(view, "long", { locale, realizationMode: "normalized" }).split(tail)).toHaveLength(2);
    }
  }
);

it("keeps an elapsed offset with its named anchor", () => {
  for (const view of views("Take 1 tablet at 08:30 and 2.50 hours before meals")) {
    const members = importCanonicalCourse(view).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].schedule?.recurrence).toMatchObject({ clocks: ["08:30:00"], anchors: ["AC"], offset: 150 });
  }
});

it.each(["2.50 hours", "2.50 hours later"])("keeps %s unresolved without an alternative time", tail => {
  const p = parseSig("Take 1 tablet at 08:30 or " + tail);
  expect(p.meta.leftoverText).toContain(tail);
  expect(p.fhir).toHaveLength(1);
  expect(p.fhir[0].timing?.repeat?.timeOfDay).toEqual(["08:30:00"]);
});
