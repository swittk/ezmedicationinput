import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

function views(source: string) {
  const result = parseSig(source);
  expect(result.meta.leftoverText).toBeFalsy();
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
}

it.each([
  ["ใช้ 2 มล. เช้าเย็น เขย่าขวดก่อนใช้ ทาที่แขน แล้วล้างออกด้วยน้ำสะอาด", "แขน", "scheduled"],
  ["Use 2 mL morning and evening เขย่าขวดก่อนใช้ ทาที่แขน แล้วล้างออกด้วยน้ำสะอาด", "แขน", "scheduled"],
  ["ใช้ 1-2 มล. เช้าเย็น เขย่าขวดก่อนใช้ เทลงฝ่ามือ ถูให้เกิดฟอง ทาที่แผล แล้วล้างออกด้วยน้ำสะอาด", "แผล", "maximum"]
])("retains the measured use and the subsequent located application in %s", (source, site, quantityKind) => {
  const from = "2027-01-04T00:00:00Z";
  const week = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00", EVE: "18:00" },
    durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const view of views(source)) {
    const input = JSON.parse(JSON.stringify(view));
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    const member = members[0];
    expect(member.amounts![0]).toMatchObject(quantityKind === "scheduled" ? { quantity: { value: 2, unit: "mL" } }
      : { range: { low: { value: 1, unit: "mL" }, high: { value: 2, unit: "mL" } } });
    expect(member.schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
    const actions = member.syntax!.instructionGraph!.actions;
    expect(actions.map(a => a.predicate.lemma)).toEqual(quantityKind === "scheduled"
      ? ["shake", "apply", "rinse"] : ["shake", "pour", "rub", "apply", "rinse"]);
    const arg = actions[actions.length - 2].args[0];
    expect(arg).toMatchObject({ role: "site", text: site });
    expect(source.slice(arg.span!.start, arg.span!.end)).toBe(site);
    expect(nextDueDoses(input, { ...week, limit: 2 })).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-04T18:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 28, unit: "mL", quantityKind });
  }
});

it("preserves a separately measured application with its own timing", () => {
  for (const input of views("Use 2 mL each morning. Apply 3 mL to the wound every evening.")) {
    const members = [];
    for (const stage of importCanonicalCourse(input).stages) members.push(...stage.administrations);
    expect(members.map(m => [m.amounts![0].quantity?.value, m.schedule?.recurrence?.anchors]))
      .toEqual([[2, ["MORN"]], [3, ["EVE"]]]);
  }
});

it("keeps a later frequency off the earlier timed amount", () => {
  for (const input of views("ใช้ 2 มล. เช้าเย็น เขย่าขวดก่อนใช้ ทาที่แขนวันละ 3 ครั้ง")) {
    const members = [];
    for (const stage of importCanonicalCourse(input).stages) members.push(...stage.administrations);
    const repeated = members.find(m => m.schedule?.recurrence?.frequency === 3);
    expect(repeated).toBeDefined();
    expect(repeated?.amounts?.[0]?.quantity?.value).not.toBe(2);
    expect(repeated?.schedule?.recurrence?.anchors).toBeUndefined();
  }
});

it.each([
  ["Use 2 mL twice daily. Pour onto the palm, then apply to the wound.", "the palm", "the wound", "20:00"],
  ["Use 2 mL twice daily. Pour on the wound, then apply to the wound.", "the wound", "the wound", "20:00"],
  ["ใช้ 2 มล. เช้าเย็น เทลงบนฝ่ามือ แล้วทาที่แผล", "บนฝ่ามือ", "แผล", "18:00"],
  ["ใช้ครั้งละ 2 มล. เช้าเย็น เขย่าขวดก่อนใช้ เทลงฝ่ามือ แล้วทาที่แผล", "ฝ่ามือ", "แผล", "18:00"]
])("keeps the timed amount and both local arguments in %s", (source, destination, site, second) => {
  const parsed = parseSig(source);
  expect(parsed.warnings).toHaveLength(0);
  expect(parsed.meta.leftoverText).toBeFalsy();
  const from = "2027-01-04T00:00:00Z";
  const week = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00", EVE: "18:00" },
    durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const input = JSON.parse(JSON.stringify(view));
    const members = [];
    for (const stage of importCanonicalCourse(input).stages) members.push(...stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts![0].quantity).toMatchObject({ value: 2, unit: "mL" });
    const actions = members[0].syntax!.instructionGraph!.actions;
    const transfer = actions[actions.length - 2], application = actions[actions.length - 1];
    expect(transfer.predicate.lemma).toBe("pour");
    expect(application.predicate.lemma).toBe("apply");
    expect(transfer.args[0]).toMatchObject({ role: "destination", text: destination });
    expect(application.args[0]).toMatchObject({ role: "site", text: site });
    const first = transfer.args[0].span!, last = application.args[0].span!;
    expect(first.end).toBeLessThan(last.start);
    expect(source.slice(first.start, first.end)).toBe(destination);
    expect(source.slice(last.start, last.end)).toBe(site);
    expect(nextDueDoses(input, { ...week, limit: 2 })).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-04T" + second + ":00+00:00"
    ]);
    expect(calculateTotalUnits({ ...week, dosage: input })).toMatchObject({ totalUnits: 28, unit: "mL" });
    // The presentation can put the standing Time on Apply, or repeat it on
    // both Use and Apply. Either way the original transfer is not a dose.
    for (const locale of ["en", "th"] as const) {
      const label = formatSig(input, "long", { locale, realizationMode: "normalized" });
      for (const cold of views(label)) {
        const rows = importCanonicalCourse(cold).stages.flatMap(s => s.administrations);
        const actions = rows.flatMap(m => m.syntax?.instructionGraph?.actions ?? []);
        expect(actions.map(a => a.predicate.lemma)).toEqual(members[0].syntax!.instructionGraph!.actions.map(a => a.predicate.lemma));
        expect(actions.find(a => a.predicate.lemma === "pour")?.args).toMatchObject([
          { role: "destination", conceptId: transfer.args[0].conceptId }
        ]);
        expect(rows.filter(m => m.amounts?.length).map(m => [m.amounts![0].quantity?.value, m.amounts![0].quantity?.unit, m.target?.text])).toEqual([
          [2, "mL", "wound"]
        ]);
        expect(nextDueDoses(cold, { ...week, limit: 2 })).toEqual(nextDueDoses(input, { ...week, limit: 2 }));
        expect(calculateTotalUnits({ ...week, dosage: cold })).toMatchObject({ totalUnits: 28, unit: "mL" });
      }
    }
  }
});

it("preserves an application frequency following a transfer", () => {
  for (const view of views("ใช้ 2 มล. เช้าเย็น เทลงบนฝ่ามือ แล้วทาที่แผลวันละ 3 ครั้ง")) {
    const members = [];
    for (const stage of importCanonicalCourse(view).stages) members.push(...stage.administrations);
    expect(members).toHaveLength(2);
    expect(members[0].schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
    expect(members[1].schedule?.recurrence?.frequency).toBe(3);
    expect(members[1].amounts?.[0]?.quantity?.value).not.toBe(2);
  }
});

it("keeps a later noon tablet independent of the measured preparation and rinse", () => {
  const source = "ใช้ 2 มล. เช้าเย็น เขย่าขวดก่อนใช้ ทาที่แขน แล้วล้างออกด้วยน้ำสะอาด. Take 1 tablet at noon.";
  for (const input of views(source)) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(2);
    expect(rows[0].amounts[0].quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(rows[0].schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
    expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "shake" }, args: [{ role: "container" }, { role: "activity", relation: "before", text: "ใช้" }] },
      { predicate: { lemma: "apply" }, args: [{ role: "site", text: "แขน" }] },
      { predicate: { lemma: "rinse" }, args: [{ role: "substance", text: "น้ำสะอาด" }] }
    ]);
    expect(rows[1].amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["NOON"]);
    const from = "2027-01-04T00:00:00Z";
    expect(nextDueDoses(input, { from, orderedAt: from, timeZone: "UTC", limit: 3,
      eventClock: { MORN: "08:00", EVE: "18:00" } }).map(t => t.slice(11, 16))).toEqual(["08:00", "12:00", "18:00"]);
  }
});
