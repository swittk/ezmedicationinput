import { expect, it } from "vitest";
import { calculateTotalUnits, EventTiming, FhirPeriodUnit, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

const source = "Instill 1 drop in left eye and right 2 drops daily";
const system = "http://snomed.info/sct";
const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z",
  timeZone: "UTC", durationValue: 14, durationUnit: FhirPeriodUnit.Day };

it("uses the effective system while retaining the authored donor and the right sibling", () => {
  const results = [{ code: "local-left" }, { code: "local-left", system }].map(coding =>
    parseSig(source, { siteCodeMap: { "left eye": { text: "left eye", coding } } }));
  expect(results[0]).toEqual(results[1]);
  const parsed = results[0];
  expect(parsed.meta.leftoverText).toBeFalsy();
  const [left, right] = parsed.meta.canonical.clauses;
  expect(left.site?.coding).toMatchObject({ system, code: "local-left" });
  expect(right.site?.coding?.code).toBe("1290032005");
  expect(source.slice(right.site!.range!.start, right.site!.range!.end)).toBe("right");
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
      toFhirR5Dosages(parsed.fhir, parsed.course), toFhirR5Dosages(parsed.fhirNext)]) {
    const fresh = structuredClone(input), rows = importCanonicalCourse(fresh).stages[0].administrations;
    expect(rows.map(row => [row.target?.text, row.target?.coding?.[0]?.code, row.amounts?.[0]?.quantity?.value]))
      .toEqual([["left eye", "local-left", 1], ["right eye", "1290032005", 2]]);
    expect(calculateTotalUnits({ dosage: fresh, ...query })).toMatchObject({ totalUnits: 42, unit: "drop" });
    expect(fresh).toEqual(input);
  }
});

it("keeps both configured code systems and resolves each nominal separately", () => {
  const parsed = parseSig(source, { siteCodeMap: {
    "left eye": { text: "left eye", coding: { code: "L1" } },
    "right eye": { text: "right eye", coding: { system: "urn:clinic", code: "R2" } }
  } });
  expect(parsed.meta.canonical.clauses.map(row => row.site?.coding)).toMatchObject([
    { system, code: "L1" }, { system: "urn:clinic", code: "R2" }
  ]);
});

it.each(["arm", "calf"])("keeps the second measured %s on its own side", part => {
  const first = "left " + part;
  const parsed = parseSig("Apply 1 g to the " + first + " and 2 g to the right daily.", {
    siteCodeMap: { [first]: { text: first, coding: { code: "A1" } } }
  });
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const rows = importCanonicalCourse(structuredClone(input)).stages[0].administrations;
    expect(rows.map(row => [row.target?.text, row.amounts?.[0]?.quantity?.value]))
      .toEqual([[first, 1], ["right " + part, 2]]);
    expect(rows[0].target?.coding?.[0].code).toBe("A1");
    expect(rows[1].target?.coding?.[0]?.code).toBe(part === "arm" ? "53120007:272741003=24028007" : undefined);
    expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(42);
  }
});

it.each([
  { text: "ocular surface", coding: { code: "opaque" } },
  { text: "left eye", coding: { code: "41695006" } }
])("does not derive a right eye from an unconfirmed anatomical head", definition => {
  const parsed = parseSig(source, { siteCodeMap: { "left eye": definition } });
  expect(parsed.meta.canonical.clauses.some(row => row.site?.coding?.code === "1290032005")).toBe(false);
});

it.each([
  ["Instill 1 drop in left eye and right 2 drops daily", "left eye", "right eye", 1, 2],
  ["Instill 2 drops in right eye and left 1 drop daily", "right eye", "left eye", 2, 1],
  ["Instill 1 drop in left ear and right 2 drops daily", "left ear", "right ear", 1, 2]
] as const)("retains the shared nominal but not a shared Amount: %s", (text, left, right, first, second) => {
  const result = parseSig(text);
  expect(result.meta.leftoverText).toBeFalsy();
  const range = result.meta.canonical.clauses[1].site!.range!;
  expect(text.slice(range.start, range.end)).toBe(right.split(" ")[0]);
  for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext,
      toFhirR5Dosages(result.fhir, result.course), toFhirR5Dosages(result.fhirNext)]) {
    const fresh = structuredClone(input), rows = importCanonicalCourse(fresh).stages[0].administrations;
    expect(rows.map(r => [r.target?.text, r.amounts?.[0]?.quantity?.value, r.schedule?.recurrence?.frequency]))
      .toEqual([[left, first, 1], [right, second, 1]]);
    expect(calculateTotalUnits({ dosage: fresh, ...query }).totalUnits).toBe(42);
  }
});

it.each([
  ["in the right ear at bedtime", "right ear", "HS", undefined],
  ["at 22:00 in the left eye", "left eye", undefined, "22:00:00"]
] as const)("keeps the explicitly timed alternative separate from a measured pair: %s", (tail, target, event, clock) => {
  const text = "Instill 1 drop in the left eye and right 2 drops daily or 3 drops " + tail;
  const result = parseSig(text);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext,
      toFhirR5Dosages(result.fhir, result.course), toFhirR5Dosages(result.fhirNext)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages[0].administrations;
    expect(rows.map(row => [row.amounts?.[0]?.quantity?.value, row.target?.text,
      row.schedule?.recurrence?.frequency, row.schedule?.recurrence?.anchors?.[0], row.schedule?.recurrence?.clocks?.[0]]))
      .toEqual([[1, "left eye", 1, undefined, undefined], [2, "right eye", 1, undefined, undefined],
        [3, target, undefined, event, clock]]);
    expect(rows[1].choice?.branchId).toBeTruthy();
    expect(rows[2].choice?.groupId).toBe(rows[1].choice?.groupId);
    expect(rows[2].choice?.branchId).not.toBe(rows[1].choice?.branchId);
  }
});

it("does not infer a contralateral target past a separate sentence", () => {
  const result = parseSig("Instill 1 drop in the left eye. Right 2 drops daily or 3 drops at bedtime");
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages[0].administrations;
    expect(rows.some(row => row.target?.coding?.[0]?.code === "1290032005")).toBe(false);
  }
});

it.each([
  ["Instill 1 drop in the left eye and right 2 drops and 3 drops in the left eye", "left eye", undefined],
  ["Instill 1 drop in the left ear and right 2 drops or 3 drops in the left eye at bedtime", "left ear", "HS"]
] as const)("does not require or invent a Time to close a measured nominal: %s", (text, first, thirdTime) => {
  const result = parseSig(text);
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext,
      toFhirR5Dosages(result.fhir, result.course), toFhirR5Dosages(result.fhirNext)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages[0].administrations;
    expect(rows.map(a => [a.target?.text, a.amounts?.[0]?.quantity?.value, a.schedule?.recurrence?.frequency,
      a.schedule?.recurrence?.anchors?.[0]])).toEqual([
      [first, 1, undefined, undefined], [first.replace("left", "right"), 2, undefined, undefined],
      ["left eye", 3, undefined, thirdTime]]);
    if (thirdTime) {
      expect(rows[0].choice?.branchId).toBeTruthy();
      expect(rows[1].choice?.branchId).toBe(rows[0].choice?.branchId);
      expect(rows[2].choice?.branchId).not.toBe(rows[0].choice?.branchId);
    }
  }
});

it("keeps bedtime on the alternative with its own named recipient", () => {
  const result = parseSig("Instill 1 drop in the left eye daily and 2 drops in the right eye or 3 drops in the left ear at bedtime");
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages[0].administrations;
    expect(rows.map(a => [a.target?.text, a.schedule?.recurrence?.frequency, a.schedule?.recurrence?.anchors?.[0]]))
      .toEqual([["left eye", 1, undefined], ["right eye", undefined, undefined], ["left ear", undefined, "HS"]]);
  }
});

it("retains both measured targets when a trailing time alternative has no local amount", () => {
  const result = parseSig("Instill 1 drop in left eye and right 2 drops or at bedtime");
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages[0].administrations;
    expect(rows.map(a => [a.target?.text, a.amounts?.[0]?.quantity?.value]))
      .toEqual(expect.arrayContaining([["left eye", 1], ["right eye", 2]]));
    // A later grammar may represent the genuine alternative. Until then
    // its original words must survive rather than disappearing from the SIG.
    if (!rows.some(a => a.choice && a.schedule?.recurrence?.anchors?.includes(EventTiming["Before Sleep"]))) {
      expect(result.meta.leftoverText).toContain("or at bedtime");
      expect(rows.some(a => a.schedule?.recurrence?.anchors?.includes(EventTiming["Before Sleep"]))).toBe(false);
    }
  }
});

it("leaves the PRN on the second independently measured recipient", () => {
  const result = parseSig("Instill 1 drop in the left eye daily and right 2 drops as needed");
  expect(result.meta.leftoverText).toBeFalsy();
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext,
      toFhirR5Dosages(result.fhir, result.course), toFhirR5Dosages(result.fhirNext)]) {
    const rows = importCanonicalCourse(structuredClone(wire)).stages[0].administrations;
    expect(rows.map(a => [a.target?.text, a.amounts?.[0]?.quantity?.value, !!a.asNeeded,
      a.schedule?.recurrence?.frequency])).toEqual([["left eye", 1, false, 1], ["right eye", 2, true, undefined]]);
  }
});
