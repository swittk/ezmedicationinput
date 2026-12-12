import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z", immediate = "2027-01-01T00:00:00+00:00";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const lead = "Take 1 tablet now, ";
function views(source: string, options?: ParseOptions) {
  const initial = structuredClone(options);
  const result = parseSig(source, options);
  expect(options).toEqual(initial);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: false };

const provider = { instructionActionMap: { retake } };
const thai = "กิน 1 เม็ดทันที, ";
const every = "every 6 hours", everyTh = "ทุก 6 ชั่วโมง";

it.each([
  [lead + "Repeat blood tests ", "blood tests", false],
  [lead + "repeat 2 blood tests ", "2 blood tests", false],
  [lead + "repeat the dose ", "the dose", true],
  [lead + "retake 2 tablets ", "2 tablets", true],
  [thai + "กินซ้ำ 2 รายการ ", "2 รายการ", false],
  [thai + "retake 2 เม็ด ", "2 เม็ด", true]
] as const)("selects an Activity with its cadence and optional offset on %s", (prefix, object, pending) => {
  const th = prefix.startsWith(thai);
  const configured = prefix.includes("retake");
  const activity = th ? "ออกกำลังกาย" : "exercise";
  const cadence = th ? everyTh : every;
  const offset = th ? "30 นาที" : "30 minutes";
  const event = th ? "ก่อน" + activity : "before " + activity;
  for (const tail of [cadence + " " + event, event + " " + cadence,
      cadence + " " + (th ? event + " " + offset : offset + " " + event),
      (th ? "6 ชั่วโมง" : "6 hours") + " " + event]) {
    const recurring = tail.includes(cadence);
    const measured = tail.includes(offset);
    for (const dosage of views(prefix + tail, configured ? provider : undefined)) {
      const { stages } = importCanonicalCourse(dosage);
      expect(stages.map(s => s.administrations.length)).toEqual([1]);
      const row = stages[0].administrations[0];
      expect(row.asNeeded).toBeFalsy();
      expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
      const args = row.syntax?.instructionGraph?.actions[0].args;
      expect(args).toMatchObject([
        { role: configured ? "amount" : "object", text: object },
        ...(recurring ? [{ role: "time", text: cadence }] : []),
        ...(measured || !recurring ? [{ role: "duration", relation: "before",
          text: measured ? offset : th ? "6 ชั่วโมง" : "6 hours" }] : []),
        { role: "activity", relation: "before", text: activity }
      ]);
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      if (pending) expect(() => calculateTotalUnits({ ...query, dosage }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
      else expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
      for (const style of ["long", "short"] as const) {
        const label = formatSig(dosage, style, { locale: th ? "th" : "en", realizationMode: "normalized" });
        expect(label).toContain(event);
        expect(label.includes(cadence)).toBe(recurring);
        if (measured) expect(label).toContain(offset);
      }
    }
  }
});

it("preserves an independently authorized administration with its Activity", () => {
  const options = { instructionActionMap: { retake: { ...retake, definesDose: true } } };
  for (const dosage of views(lead + "retake 2 tablets every 6 hours before exercise", options)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(s => s.administrations.length)).toEqual([2]);
    expect(stages[0].administrations[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(33);
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("Retake 2 tablets every 6 hours before exercise");
  }
});
