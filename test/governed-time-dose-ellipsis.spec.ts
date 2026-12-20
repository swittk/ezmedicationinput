import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const day = "2027-01-02T00:00:00Z";
const query = {
  orderedAt: day, from: day, timeZone: "UTC", durationValue: 1, durationUnit: "d" as const,
  eventClock: { MORN: "07:30", HS: "21:30" }, limit: 2
};

function forms(source: string, locale = "en") {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)];
}

it.each([
  { source: "Take 2 tablets in the morning and 1 at bedtime", unit: "tab", clocks: ["07:30", "21:30"] },
  { source: "Take 2 mL in the morning and 1 before bed", unit: "mL", clocks: ["07:30", "21:30"] },
  { source: "Take 2 tablets at 8 am and 1 at 10 pm", unit: "tab", clocks: ["08:00", "22:00"] },
  { source: "Take 2 tablets in the morning, 1 at bedtime", unit: "tab", clocks: ["07:30", "21:30"] },
  { source: "กิน 2 เม็ดตอนเช้า และ 1 ก่อนนอน", unit: "tab", clocks: ["07:30", "21:30"], locale: "th" }
])("keeps both original dose values and their own occurrence for $source", ({ source, unit, clocks, locale }) => {
  for (const dosage of forms(source, locale)) {
    const due = nextDueDosesDetailed(dosage, query);
    expect(due.map(row => row.time)).toEqual(clocks.map(time => "2027-01-02T" + time + ":00+00:00"));
    expect(due.map(row => row.administration.amounts?.[0].quantity?.value)).toEqual([2, 1]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 3, unit });
  }
});

it("preserves the Course on both selected doses", () => {
  for (const dosage of forms("Take 2 tablets in the morning and 1 at bedtime for 5 days")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows.map(row => row.schedule?.recurrence?.courseLength?.value)).toEqual([5, 5]);
    expect(calculateTotalUnits({ ...query, durationValue: 9, dosage })).toMatchObject({ totalUnits: 15, unit: "tab" });
  }
});

it("does not read a regular clock as a second amount", () => {
  for (const dosage of forms("Take 2 tablets in the morning and 8 pm")) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
    expect(rows[0].schedule?.recurrence).toMatchObject({ clocks: ["20:00:00"], anchors: ["MORN"] });
  }
});

it("keeps three scheduled amounts and a shared ending with a fractional ellipse", () => {
  for (const dosage of forms("Take 2 tablets at 08:00, half at 13:00 and 3 at 22:00 for 5 days")) {
    const due = nextDueDosesDetailed(dosage, { ...query, limit: 3 });
    expect(due.map(row => row.time)).toEqual(["08:00", "13:00", "22:00"].map(time => "2027-01-02T" + time + ":00+00:00"));
    expect(due.map(row => row.administration.amounts?.[0].quantity?.value)).toEqual([2, 0.5, 3]);
    expect(calculateTotalUnits({ ...query, durationValue: 9, dosage })).toMatchObject({ totalUnits: 27.5, unit: "tab" });
  }
});

it("does not turn a possible civil hour into an inherited dose", () => {
  const source = "Take 1 tablet at 6 am and 8 at night";
  const parsed = parseSig(source);
  for (const dosage of [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)]) {
    const members = importCanonicalCourse(dosage).stages[0].administrations;
    const coded = members.flatMap(row => row.amounts ?? []).map(amount => amount.quantity?.value);
    expect(coded).toEqual([1]);
  }
});

it.each([
  ["6 am", "8 at night", "06:00:00"],
  ["08:00", "2 at night", "08:00:00"],
  ["5 pm", "7 in the morning", "17:00:00"]
])("keeps the authored ambiguous coordinate and the earlier clock: %s and %s", (first, ambiguous, clock) => {
  const source = "Take 1 tablet at " + first + " and " + ambiguous;
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toContain(ambiguous);
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const dosage = JSON.parse(JSON.stringify(wire));
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.amounts ?? []).map(amount => amount.quantity.value)).toEqual([1]);
    expect(rows[0].schedule?.recurrence?.clocks).toEqual([clock]);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
      .toContain(ambiguous);
    expect(nextDueDosesDetailed(dosage, query).map(x => x.time.slice(11, 19))).toEqual([clock, clock]);
  }
});

it.each([
  [". Take 3 mL daily.", [3], undefined],
  [". Do not chew or swallow twice daily.", [], "swallow"],
  [". If dizzy call the clinic.", [], "call"]
] as const)("keeps both clinically timed amounts before an independent instruction%s", (tail, laterAmounts, laterAction) => {
  const parsed = parseSig("Take 1 tablet at noon and 2 tablets at bedtime" + tail);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.amounts ?? []).map(amount => amount.quantity.value)).toEqual([1, 2, ...laterAmounts]);
    expect(rows.slice(0, 2).map(row => row.schedule?.recurrence?.anchors)).toEqual([["NOON"], ["HS"]]);
    if (laterAction === "swallow") {
      for (const row of rows) {
        const action = row.syntax?.instructionGraph?.actions.find(action => action.predicate.lemma === laterAction);
        expect(action?.polarity).toBe("negate");
        expect(action?.args.find(argument => argument.role === "time")?.coding?.code).toBe("BID");
      }
    } else if (laterAction === "call") {
      expect(rows).toHaveLength(2);
      for (const row of rows) expect(row.asNeeded).toBeFalsy();
      expect(rows[0].syntax?.instructionGraph?.actions ?? []).toEqual([]);
      expect(rows[1].syntax?.instructionGraph).toMatchObject({
        actions: [{ predicate: { lemma: "call" } }],
        relations: [{ kind: "if", toActionIndex: 0, condition: { text: "dizzy" } }]
      });
      expect(nextDueDosesDetailed(wire, query).map(row => row.time)).toEqual([
        "2027-01-02T12:00:00+00:00", "2027-01-02T21:30:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...query, dosage: wire })).toMatchObject({ totalUnits: 3, unit: "tab" });
    }
  }
});
