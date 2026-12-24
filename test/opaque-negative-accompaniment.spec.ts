import { expect, it } from "vitest";
import {
  calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 2 };

function views(source: string) {
  const p = parseSig(source, { locale: "en" });
  return { p, inputs: [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]
    .map(value => JSON.parse(JSON.stringify(value))) };
}

it("preserves an opaque exclusion on the untimed tablet without borrowing the later clock", () => {
  const { p, inputs } = views("Take 1 tablet without green tea. Take 2 tablets at 20:00.");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of inputs) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
    for (const row of rows) {
      expect(row.amounts?.[0]?.quantity?.unit).toBe("tab");
      expect(row.choice).toBeUndefined();
      expect(row.predicate).toBeUndefined();
      expect(row.asNeeded).not.toBe(true);
    }
    expect(rows[0].schedule?.recurrence).toBeUndefined();
    expect(rows[1].schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
    const ownsExclusion = (row: typeof rows[number]) => row.additionalInstructions?.some(note =>
      /^(?:take )?without green tea$/iu.test(note.text ?? "")) ?? false;
    expect(rows.map(ownsExclusion)).toEqual([true, false]);
    expect(nextDueDoses(input, query)).toEqual(["2027-01-04T20:00:00+00:00", "2027-01-05T20:00:00+00:00"]);
    expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
      .toThrow(/no executable frequency or dosing time/iu);
  }
});

it("retains an untimed opaque exclusion without turning it into a dose time or a signed action", () => {
  const { p, inputs } = views("Take 1 tablet without green tea");
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of inputs) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(rows[0].schedule?.recurrence).toBeUndefined();
    expect(nextDueDoses(input, query)).toEqual([]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase()).toContain("without green tea");
  }
});

it("does not let an incomplete negative accompaniment remove the separately timed breakfast dose", () => {
  const { inputs } = views("Take 1 tablet without black coffee daily. Take 2 tablets at breakfast daily");
  for (const input of inputs) {
    const row = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations)
      .find(member => member.schedule?.recurrence?.anchors?.[0] === "CM");
    expect(row?.amounts?.[0]?.quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(row?.predicate).toBeUndefined();
  }
});
