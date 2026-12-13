import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

it("keeps both authored positions and their common bound inside each completed phase", () => {
  const source = Array.from({ length: 6 }, (_, phase) =>
    "Take " + (phase % 2 + 1) + " tablets at " + (phase % 4 + 7) +
    " am and 1 tablet at 8 pm for " + (phase % 3 + 1) + " days").join("; then ") + ".";
  const result = parseSig(source, { locale: "en" });
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const actual = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(actual.stages).toHaveLength(6);
    for (let i = 0; i < actual.stages.length; i++) {
      const stage = actual.stages[i], morning = String(i % 4 + 7).padStart(2, "0") + ":00:00";
      const administrations = stage.administrations;
      if (i % 2 === 0) {
        expect(administrations).toHaveLength(1);
        expect(administrations[0].amounts?.[0]?.quantity?.value).toBe(1);
        expect(administrations[0].schedule?.recurrence?.clocks).toEqual([morning, "20:00:00"]);
      } else {
        expect(administrations.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([2, 1]);
        expect(administrations.map(member => member.schedule?.recurrence?.clocks)).toEqual([[morning], ["20:00:00"]]);
      }
    }
  }
  expect(result.fhir.map(row => row.timing?.repeat?.boundsDuration?.value)).toEqual([1, 2, 2, 3, 1, 1, 2, 3, 3]);
});

it.each([
  ["at 7 am and at noon", ["NOON"], ["07:00:00"]],
  ["in the morning and at noon", ["MORN", "NOON"], []]
] as const)("keeps every selected Time inside its authored measured position: %s", (time, anchors, clocks) => {
  const source = Array.from({ length: 4 }, (_, i) =>
    "Take 2 tablets " + time + " and 1 tablet at 8 pm for " + (i + 1) + " days").join("; then ") + ".";
  const parsed = parseSig(source, { locale: "en" });
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(course.stages).toHaveLength(4);
    for (const stage of course.stages) {
      expect(stage.administrations.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([2, 1]);
      const [first, second] = stage.administrations;
      expect(first.schedule?.recurrence?.anchors ?? []).toEqual(anchors);
      expect(first.schedule?.recurrence?.clocks ?? []).toEqual(clocks);
      expect(second.schedule?.recurrence?.anchors ?? []).toEqual([]);
      expect(second.schedule?.recurrence?.clocks ?? []).toEqual(["20:00:00"]);
    }
  }
  expect(parsed.fhir.map(row => row.timing?.repeat?.boundsDuration?.value)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
});

it.each([
  ["at 7 am or at noon", ["07:00:00"], [], [], ["NOON"]],
  ["at 7 am and at noon or at 4 pm", ["07:00:00"], ["NOON"], ["16:00:00"], []]
] as const)("retains each local timed choice and the separately authored dose: %s", (time, firstClocks, firstAnchors, secondClocks, secondAnchors) => {
  const source = Array.from({ length: 6 }, (_, i) =>
    "Take 1 tablet " + time + " and 2 tablets at 8 pm for " + (i + 1) + " days").join(" Then ") + ".";
  const parsed = parseSig(source, { locale: "en" });
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(course.stages).toHaveLength(6);
    const groups = new Set<string>();
    for (const stage of course.stages) {
      const [first, second, independent] = stage.administrations;
      expect(stage.administrations.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 1, 2]);
      expect(first.schedule?.recurrence?.clocks ?? []).toEqual(firstClocks);
      expect(first.schedule?.recurrence?.anchors ?? []).toEqual(firstAnchors);
      expect(second.schedule?.recurrence?.clocks ?? []).toEqual(secondClocks);
      expect(second.schedule?.recurrence?.anchors ?? []).toEqual(secondAnchors);
      expect(first.choice?.groupId).toBeTruthy();
      expect(first.choice?.groupId).toBe(second.choice?.groupId);
      expect(first.choice?.branchId).not.toBe(second.choice?.branchId);
      expect(independent.choice).toBeUndefined();
      expect(independent.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
      groups.add(first.choice!.groupId);
    }
    expect(groups.size).toBe(6);
  }
  expect(parsed.fhir.map(row => row.timing?.repeat?.boundsDuration?.value)).toEqual(
    [1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6]);
});

it.each([1, 2])("keeps two independently delimited alternatives for the actual written amounts, second value %i", secondValue => {
  const source = Array.from({ length: 6 }, (_, i) =>
    "Take 1 tablet (at 7 am or at noon) and " + secondValue + " tablets (at 8 pm or at 10 pm) for " +
    (i + 1) + " days").join("; then ") + ".";
  const parsed = parseSig(source, { locale: "en" });
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(course.stages).toHaveLength(6);
    const groups = new Set<string>();
    for (const stage of course.stages) {
      const [morning, noon, evening, night] = stage.administrations;
      expect(stage.administrations.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 1, secondValue, secondValue]);
      expect(morning.schedule?.recurrence?.clocks).toEqual(["07:00:00"]);
      expect(noon.schedule?.recurrence?.anchors).toEqual(["NOON"]);
      expect(evening.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
      expect(night.schedule?.recurrence?.clocks).toEqual(["22:00:00"]);
      expect(morning.choice?.groupId).toBeTruthy();
      expect(evening.choice?.groupId).toBeTruthy();
      expect(morning.choice?.groupId).toBe(noon.choice?.groupId);
      expect(evening.choice?.groupId).toBe(night.choice?.groupId);
      expect(morning.choice?.groupId).not.toBe(evening.choice?.groupId);
      for (const member of stage.administrations) expect(member.choice?.nested).toBeUndefined();
      groups.add(morning.choice!.groupId);
      groups.add(evening.choice!.groupId);
    }
    expect(groups.size).toBe(12);
  }
  expect(parsed.fhir.map(row => row.timing?.repeat?.boundsDuration?.value)).toEqual(
    [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6]);
});

it("can select an overt alternative dose without pulling the separate dose into that choice", () => {
  const source = Array.from({ length: 6 }, (_, i) =>
    "Take 1 tablet at 7 am or 2 tablets at noon and 3 tablets at 8 pm for " + (i + 1) + " days").join("; then ") + ".";
  const parsed = parseSig(source, { locale: "en" });
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(course.stages).toHaveLength(6);
    for (const stage of course.stages) {
      const [morning, noon, evening] = stage.administrations;
      expect(stage.administrations.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 3]);
      expect(morning.schedule?.recurrence?.clocks).toEqual(["07:00:00"]);
      expect(noon.schedule?.recurrence?.anchors).toEqual(["NOON"]);
      expect(evening.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
      expect(morning.choice?.groupId).toBeTruthy();
      expect(morning.choice?.groupId).toBe(noon.choice?.groupId);
      expect(morning.choice?.branchId).not.toBe(noon.choice?.branchId);
      expect(evening.choice).toBeUndefined();
    }
  }
  expect(parsed.fhir.map(row => row.timing?.repeat?.boundsDuration?.value)).toEqual(
    [1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6]);
});

it("preserves a comma-joined dose outside the alternatives in each bounded phase", () => {
  const source = Array.from({ length: 6 }, (_, i) =>
    "Take 1 tablet at 7 am or at noon, 2 tablets at 8 pm for " + (i + 1) + " days").join("; then ") + ".";
  const parsed = parseSig(source, { locale: "en" });
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(course.stages).toHaveLength(6);
    for (const stage of course.stages) {
      const [morning, noon, evening] = stage.administrations;
      expect(stage.administrations.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 1, 2]);
      expect(morning.schedule?.recurrence?.clocks).toEqual(["07:00:00"]);
      expect(noon.schedule?.recurrence?.anchors).toEqual(["NOON"]);
      expect(evening.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
      expect(morning.choice?.groupId).toBeTruthy();
      expect(morning.choice?.groupId).toBe(noon.choice?.groupId);
      expect(morning.choice?.branchId).not.toBe(noon.choice?.branchId);
      expect(evening.choice).toBeUndefined();
    }
  }
  expect(parsed.fhir.map(row => row.timing?.repeat?.boundsDuration?.value)).toEqual(
    [1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6]);
});

it.each([
  ["as needed for pain for ", " days"],
  ["for ", " days as needed for pain"],
  ["for ", " days if pain"]
] as const)("applies an authored need to every dose in only its own phase: %s…%s", (prefix, suffix) => {
  const source = Array.from({ length: 6 }, (_, i) =>
    "Take 1 tablet at 7 am or at noon and 2 tablets at 8 pm " + prefix + (i + 1) + suffix).join("; then ") + ".";
  const coding = { system: "urn:clinic", code: "clinic-pain", display: "Pain" };
  const parsed = parseSig(source, { locale: "en", prnReasonMap: { pain: { text: "pain", coding } } });
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(course.stages).toHaveLength(6);
    for (let i = 0; i < course.stages.length; i++) {
      const rows = course.stages[i].administrations;
      expect(rows.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 1, 2]);
      expect(rows.map(member => member.asNeeded)).toEqual([true, true, true]);
      expect(rows.map(member => member.schedule?.recurrence?.courseLength?.value)).toEqual([i + 1, i + 1, i + 1]);
      expect(rows[0].choice?.groupId).toBeTruthy();
      expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
      expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
      expect(rows[2].choice).toBeUndefined();
    }
  }
  expect(parsed.fhir.map(row => row.asNeededFor?.[0]?.coding?.[0]?.code)).toEqual(Array.from({ length: 18 }, () => "clinic-pain"));
});


it("preserves a signed finding and the separate written course before each measured phase boundary", () => {
  const source = Array.from({length: 4}, (_, i) =>
    "Take 1 tablet at 7 am or at noon and 2 tablets at 8 pm if pain for " + (i + 2) + " days"
  ).join("; then ") + ".";
  const parsed = parseSig(source, {locale: "en"});
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const phases = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages;
    expect(phases).toHaveLength(4);
    for (let i = 0; i < phases.length; i++) {
      const {administrations: members} = phases[i];
      expect(members.map(m => m.amounts?.[0]?.quantity?.value)).toEqual([1, 1, 2]);
      expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(members[0].choice?.groupId).toBeDefined();
      expect(members[2].choice).toBeUndefined();
      for (const m of members) {
        expect(m.asNeeded).toBe(true);
        expect(m.schedule?.recurrence?.courseLength?.value).toBe(i + 2);
      }
    }
  }
});

it.each(["18:15", "6:15 pm"])("keeps clock choices local to each amount when a later phase uses %s", time => {
  const source = "Take 1 tablet at 06:15 or at 07:15 and 2 tablets at 08:15 or at 09:15 for 3 days" +
    "; then take 1 tablet at " + time + " for 2 days.";
  const parsed = parseSig(source, { locale: "en" });
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(course.stages).toHaveLength(2);
    const [early, later] = course.stages.map(s => s.administrations);
    expect(early.map(m => [m.amounts?.[0]?.quantity?.value, m.schedule?.recurrence?.clocks])).toEqual([
      [1, ["06:15:00"]], [1, ["07:15:00"]], [2, ["08:15:00"]], [2, ["09:15:00"]]
    ]);
    const [a, b, c, d] = early.map(m => m.choice);
    expect(a?.groupId).toBeTruthy();
    expect(a?.groupId).toBe(b?.groupId);
    expect(a?.branchId).not.toBe(b?.branchId);
    expect(c?.groupId).toBeTruthy();
    expect(c?.branchId).not.toBe(d?.branchId);
    expect(c?.groupId).toBe(d?.groupId);
    expect(a?.groupId).not.toBe(c?.groupId);
    expect(early.every(m => !m.choice?.nested)).toBe(true);
    expect(later).toHaveLength(1);
    expect(later[0].schedule?.recurrence?.clocks).toEqual(["18:15:00"]);
    expect(later[0].choice).toBeUndefined();
  }
  expect(parsed.fhir.map(d => d.timing?.repeat?.boundsDuration?.value)).toEqual([3, 3, 3, 3, 2]);
});
