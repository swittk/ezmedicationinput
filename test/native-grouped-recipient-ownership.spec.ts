import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse, toFhirR5Dosages } from "../src";

it.each([
  ["Apply 1 g to scalp and forehead BID, then 2 g BID",
    [[1, "scalp"], [1, "forehead"], [2, "scalp"], [2, "forehead"]]],
  ["Apply 2 mL to left forearm where itchy and right forearm where irritated in the morning",
    [[2, "left forearm"], [2, "right forearm"]]],
  ["Apply 1 mL to left knee where painful and right knee where there is rash at bedtime",
    [[1, "left knee"], [1, "right knee"]]]
] as const)("retains authored grouped Sites, quantities and positional timing: %s", (source, expected) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const c = parsed.meta.canonical.course!;
  const wire = projectCanonicalCourse(c);
  for (const value of [c, wire.fhir, wire.fhirNext]) {
    const input = JSON.parse(JSON.stringify(value));
    const stages = importCanonicalCourse(input).stages;
    const rows = stages.flatMap(stage => stage.administrations);
    expect(rows.map(a => [a.amounts?.[0]?.quantity?.value, a.target?.text])).toEqual(expected);
    expect(rows.every(a => a.schedule?.recurrence?.frequency || a.schedule?.recurrence?.anchors?.length)).toBe(true);
    if (expected.length === 4) expect(stages.map(s => s.administrations.length)).toEqual([2, 2]);
  }
});

it("never uses an earlier unrelated group instead of the explicitly named administration Site", () => {
  const parsed = parseSig("Avoid eyes and lips and apply 1 g to the cheek");
  const c = parsed.meta.canonical.course!;
  const wire = projectCanonicalCourse(c);
  for (const value of [c, wire.fhir, wire.fhirNext]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(value))).stages.flatMap(stage => stage.administrations);
    const measured = rows.filter(a => a.amounts?.some(amount => amount.quantity?.value === 1));
    expect(measured.map(a => a.target?.text?.toLowerCase())).toEqual(["cheek"]);
  }
  expect(parsed.meta.leftoverText ?? parsed.longText).toMatch(/avoid eyes and lips/i);
});

it.each([
  ["Inject 5 U subcutaneously into abdomen and thigh daily", 5, "U"],
  ["Inject 1 mL subcutaneously into abdomen and thigh daily", 1, "mL"],
  ["ฉีด 5 ยูนิต ที่หน้าท้องและต้นขา วันละครั้ง", 5, "U"]
] as const)("does not multiply a single written amount across coordinated sites: %s", (source, amount, unit) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const native = parsed.meta.canonical.course!;
  const wire = projectCanonicalCourse(native);
  const orderedAt = "2027-01-04T00:00:00Z";
  const query = { orderedAt, from: orderedAt, timeZone: "UTC", limit: 3,
    frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
  for (const value of [native, wire.fhir, wire.fhirNext]) {
    const input = JSON.parse(JSON.stringify(value));
    const course = importCanonicalCourse(input);
    const rows = course.stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: amount, unit });
    expect(rows[0].target?.text).toMatch(/abdomen.*thigh|หน้าท้อง.*ต้นขา/iu);
    expect(nextDueDoses(input, query)).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00", "2027-01-06T08:00:00+00:00"
    ]);
  }
});

it("an alternative Site group does not consume its unmeasured Method", () => {
  const source = "ฉีดใต้ผิวหนังที่หน้าท้องหรือต้นขา สลับตำแหน่งทุกครั้ง ห้ามฉีดบริเวณช้ำหรือแข็ง";
  const parsed = parseSig(source);
  const native = parsed.meta.canonical.course!;
  const wire = projectCanonicalCourse(native);
  const group = parsed.meta.canonical.clauses[0].administrationTargetGroup!;
  expect(group.coordination).toBe("disjunction");
  expect(group.targets.map(target => target.text)).toEqual(["abdomen", "thigh"]);
  for (const value of [native, wire.fhir, wire.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(value))).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts ?? []).toEqual([]);
    expect(rows[0].method?.coding?.[0]?.code).toBe("740685003");
    expect(rows[0].route?.coding?.[0]?.code).toBe("34206005");
    expect(rows[0].target?.text).toBe("abdomen or thigh");
  }
  expect(parsed.meta.leftoverText).toContain("ห้าม");
});
