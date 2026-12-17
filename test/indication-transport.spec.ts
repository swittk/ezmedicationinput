import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

it.each([
  ["en", "Take 1 tablet at 08:00. Take 2 tablets every 8 hours as needed for pain. Take 3 tablets at 20:00.", "pain"],
  ["th", "กิน 1 เม็ด เวลา 08:00. กิน 2 เม็ด ทุก 8 ชั่วโมง เมื่อมีอาการปวด. กิน 3 เม็ด เวลา 20:00", "ปวด"]
])("keeps an authored indication on only its scheduled member in %s", (locale, source, reason) => {
  const result = parseSig(source, { locale });
  expect(result.meta.leftoverText).toBeUndefined();
  for (const wire of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
    const input = JSON.parse(JSON.stringify(wire));
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.amounts?.[0].quantity?.value)).toEqual([1, 2, 3]);
    expect(members.map(member => !!member.asNeeded)).toEqual([false, true, false]);
    expect(members[1].schedule?.recurrence).toMatchObject({ period: 8, periodUnit: "h" });
    expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain(reason);
    const due = nextDueDosesDetailed(input, {
      orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 5
    });
    expect(due.map(point => [point.time.slice(11, 16), point.asNeeded])).toEqual([
      ["00:00", true], ["08:00", false], ["08:00", true], ["16:00", true], ["20:00", false]
    ]);
  }
});

it("retains a timed first phase and an independently indicated successor", () => {
  const source = "Take 2 tablets daily for 7 days then 1 tablet as needed if dizzy.";
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeUndefined();
  for (const wire of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
    const input = JSON.parse(JSON.stringify(wire));
    const course = importCanonicalCourse(input);
    expect(course.stages.map(stage => stage.administrations.map(member =>
      [member.amounts?.[0].quantity?.value, !!member.asNeeded]))).toEqual([[[2, false]], [[1, true]]]);
    const courseLength = course.stages[0].administrations[0].schedule?.recurrence?.courseLength;
    expect(courseLength?.value).toBe(7);
    expect(courseLength?.code ?? courseLength?.unit).toBe("d");
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/once daily for 7 days.*then take 1 tablet.*as needed for dizziness/isu);
  }
});

it.each([
  ["Apply 1 mL to scalp nightly for 7 days, then 1 mL to scalp as needed.", "mL", "Scalp", "NIGHT"],
  ["Apply 1 g to the left arm at bedtime for seven days, then 1 g to the left arm as needed.", "g", "Left upper limb", "HS"]
])("keeps the measured site and local course before a later indication in %s", (source, unit, site, anchor) => {
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeUndefined();
  for (const wire of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
    const input = JSON.parse(JSON.stringify(wire));
    const stages = importCanonicalCourse(input).stages;
    expect(stages).toHaveLength(2);
    const initial = stages[0].administrations[0], later = stages[1].administrations[0];
    for (const member of [initial, later]) {
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit });
      expect(member.target?.coding?.[0].display).toBe(site);
    }
    expect(initial.schedule?.recurrence?.anchors).toEqual([anchor]);
    expect(initial.schedule?.recurrence?.courseLength?.value).toBe(7);
    expect(initial.asNeeded).not.toBe(true);
    expect(later.asNeeded).toBe(true);
    expect(later.schedule?.recurrence?.anchors).toBeUndefined();
  }
});

it("keeps an unresolved earlier instruction separate from the complete subsequent phases", () => {
  const source = "Take 2 capsules after exercise and before bed. Apply 1 mL to scalp at bedtime for 7 days then apply 2 mL daily.";
  const result = parseSig(source);
  expect(result.meta.leftoverText).toMatch(/2 capsules after exercise and before bed/);
  for (const wire of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
    const input = JSON.parse(JSON.stringify(wire));
    const course = importCanonicalCourse(input);
    expect(course.stages.map(stage => stage.administrations.map(member =>
      member.amounts?.[0]?.quantity?.value))).toEqual([[1], [2]]);
    expect(course.stages[0].administrations[0].schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(course.stages[0].administrations[0].schedule?.recurrence?.courseLength?.value).toBe(7);
    expect(course.stages[1].administrations[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
  }
});

it.each([
  ["Do not use 1 drop in the right eye every morning, skip the evening dose if dizzy.", "evening"],
  ["Do not use 1 drop in the right eye at bedtime, skip the morning dose if dizzy.", "morning"]
])("does not let an inner affirmative reading claim the signed measured site in %s", (source, unresolved) => {
  const result = parseSig(source);
  const stage = result.meta.canonical.course!.stages[0];
  expect(stage.administrations[0].syntax?.instructionGraph?.actions[0].polarity).toBe("negate");
  expect(result.meta.leftoverText).toContain(unresolved);
  for (const wire of [result.meta.canonical.course!, toFhirR5Dosages(result.fhir, result.course), result.fhirNext]) {
    const input = JSON.parse(JSON.stringify(wire));
    expect(nextDueDosesDetailed(input, {
      orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 5
    })).toEqual([]);
  }
});
