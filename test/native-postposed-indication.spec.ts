import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const orderedAt = "2027-01-01T00:00:00Z";
const query = { from: orderedAt, orderedAt, timeZone: "UTC", limit: 2 };
const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true };

function representations(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

it.each([
  ["Take 1 tablet now, take 2 tablets at 18:00 at most 3 times in 6 hours, if vomiting", "vomiting"],
  ["Take 1 tablet now, retake 2 tablets at 18:00 at most 3 times in 6 hours, if vomiting", "vomiting"],
  ["กิน 1 เม็ดทันที, retake 2 เม็ด เวลา 18:00 ไม่เกิน 3 ครั้งใน 6 ชั่วโมง, เมื่อปวด", "pain"]
])("retains the delimited indication on the measured member in %s", (source, reason) => {
  const result = parseSig(source, { instructionActionMap: { retake } });
  expect(result.items.every(item => !item.meta.leftoverText)).toBe(true);
  for (const input of representations(result)) {
    const admins = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(admins.map(admin => [admin.amounts?.[0]?.quantity?.value, !!admin.asNeeded])).toEqual([[1, false], [2, true]]);
    expect(nextDueDosesDetailed(input, query).map(item => [item.time.slice(11, 16), item.asNeeded]))
      .toEqual([["00:00", false], ["18:00", true]]);
    const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(text).toContain("maximum 3 doses per 6 hours");
    expect(text).toContain("as needed for " + reason);
  }
});

it.each([
  "Take 1 tablet at 08:00, if vomiting, call the clinic",
  "Take 1 tablet at 08:00, if vomiting then call the clinic",
  "Take 1 tablet at 08:00, if vomiting call the clinic"
])("does not give a separate follow-up's condition to the preceding dose in %s", source => {
  for (const input of representations(parseSig(source))) {
    const admin = importCanonicalCourse(input).stages[0].administrations[0];
    expect(admin.asNeeded).toBeFalsy();
    const due = nextDueDosesDetailed(input, query)[0];
    expect(due.time.slice(11, 16)).toBe("08:00");
    expect(due.asNeeded).toBe(false);
    expect(formatSig(input, "long", { locale: "en" })).toMatch(/if vomiting.*call the clinic/iu);
  }
});
