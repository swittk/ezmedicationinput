import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it.each(["right eye", "left ear"])("retains a measured postposed %s across the next phase", site => {
  const input = "Put 1 drop " + site + " every hour for 2 days then every 4 hours";
  const parsed = parseSig(input);
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const wire of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(course.stages).toHaveLength(2);
    for (let i = 0; i < course.stages.length; i++) {
      const members = course.stages[i].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({value: 1, unit: "drop"});
      expect(members[0].target?.text).toBe(site);
      expect(members[0].schedule?.recurrence).toMatchObject({period: i ? 4 : 1, periodUnit: "h"});
    }
  }
});

it("uses a configured anatomical alias without changing the dose or the phase", () => {
  const source = "Put 1 drop treated eye every hour for 2 days then every 4 hours";
  const coding = { code: "1290032005", display: "Structure of right eye proper" };
  const parsed = parseSig(source, { siteCodeMap: { "treated eye": { text: "treated eye", coding } } });
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const wire of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(course.stages).toHaveLength(2);
    for (const stage of course.stages) {
      expect(stage.administrations).toHaveLength(1);
      const member = stage.administrations[0];
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "drop" });
      expect(member.target?.coding?.[0]?.code).toBe(coding.code);
    }
  }
});

it("keeps the measured form, the Site, and the timed course before the next phase", () => {
  const parsed = parseSig("Place 1 suppository rectum nightly for 2 days then daily");
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const wire of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(course.stages).toHaveLength(2);
    for (const stage of course.stages) {
      expect(stage.administrations).toHaveLength(1);
      const member = stage.administrations[0];
      expect(member.amounts?.[0]?.quantity).toMatchObject({value: 1, unit: "suppository"});
      expect(member.target?.coding?.[0]?.code).toBe("34402009");
    }
    expect(course.stages[0].administrations[0].schedule?.recurrence?.courseLength?.value).toBe(2);
  }
});

it.each([
  ["Take 1 tablet daily for 2 days then nightly", "tab"],
  ["Place 1 suppository rectum daily for 2 days then nightly", "suppository"]
])("keeps the registered event in its own bounded successor: %s", (source, unit) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText ?? "").toBe("");
  for (const wire of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(course.stages).toHaveLength(2);
    expect(course.stages[0].administrations[0].schedule?.recurrence?.courseLength?.value).toBe(2);
    const next = course.stages[1].administrations[0];
    expect(next.amounts?.[0]?.quantity).toMatchObject({value: 1, unit});
    expect(next.schedule?.recurrence?.anchors).toEqual(["NIGHT"]);
  }
});
