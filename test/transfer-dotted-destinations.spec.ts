import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00", EVE: "18:00" } };

function checkTransfer(source: string, amount: number, destination: string, site: string, foam: boolean) {
  const parsed = parseSig(source);
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const before = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const member = members[0];
    expect(member.amounts).toMatchObject([{ quantity: { value: amount, unit: "mL" } }]);
    expect(member.syntax?.site?.text).toBe("wound");
    const actions = member.syntax!.instructionGraph!.actions;
    expect(actions.map(action => action.predicate.lemma)).toEqual(foam ? ["pour", "rub", "apply"] : ["pour", "apply"]);
    expect(actions[0].args.map(arg => arg.role).sort()).toEqual(["amount", "destination"]);
    expect(actions[0].args).toContainEqual(expect.objectContaining({ role: "destination", relation: "into", text: destination }));
    expect(actions[actions.length - 1].args).toContainEqual(expect.objectContaining({ role: "site", text: site }));
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain(`Pour ${amount} mL into the palm`);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ทาบริเวณแผล");
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"
    ]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: amount * 14, unit: "mL", quantityKind: "scheduled" });
    expect(JSON.stringify(input)).toBe(before);
  }
}

it("keeps the dotted English preparation separate from the wound", () => {
  checkTransfer("Pour 1 mL. into the palm, then apply to the wound twice daily.", 1, "the palm", "the wound", false);
});

it("keeps the dotted Thai preparation separate from the wound", () => {
  checkTransfer("เท 1 มล. ลงฝ่ามือ แล้วทาบริเวณแผล วันละ 2 ครั้ง", 1, "ฝ่ามือ", "บริเวณแผล", false);
});

it("uses the prepared foam volume with the later application site", () => {
  checkTransfer("เท 2 มล. ลงฝ่ามือ ถูให้เกิดฟอง แล้วทาบริเวณแผล วันละ 2 ครั้ง", 2, "ฝ่ามือ", "บริเวณแผล", true);
});

it("carries the measured range to the morning and evening applications", () => {
  const parsed = parseSig("เท 1-2 มล. ลงฝ่ามือ แล้วทาบริเวณที่มีอาการ เช้าเย็น");
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.amounts).toMatchObject([{ range: { low: { value: 1, unit: "mL" }, high: { value: 2, unit: "mL" } } }]);
    const actions = member.syntax!.instructionGraph!.actions;
    expect(actions.map(action => action.predicate.lemma)).toEqual(["pour", "apply"]);
    expect(actions[0].args.map(arg => arg.role).sort()).toEqual(["amount", "destination"]);
    expect(actions[1].args).toContainEqual(expect.objectContaining({ role: "site", text: "บริเวณที่มีอาการ" }));
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T18:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 28, unit: "mL" });
  }
});

it("keeps an explicit application dose independent from the dotted preparation", () => {
  const parsed = parseSig("เท 2 มล. ลงฝ่ามือ ถูให้เกิดฟอง แล้วทา 1 กรัม วันละ 2 ครั้ง");
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "g" } }]);
    expect(member.syntax!.instructionGraph!.actions[0].args)
      .toContainEqual(expect.objectContaining({ role: "amount", text: "2 มล." }));
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 14, unit: "g" });
  }
});

it("realizes a selected surface destination in both languages", () => {
  const parsed = parseSig("Pour 5 mL. onto the scalp twice daily.");
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext))]) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax!.instructionGraph!.actions[0].args)
      .toContainEqual(expect.objectContaining({ role: "destination", relation: "on", text: "the scalp" }));
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Pour 5 mL onto the scalp");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("เทลงบนหนังศีรษะ");
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
      .toMatchObject({ totalUnits: 70, unit: "mL" });
  }
});
