import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src";

describe("named event targets on procedural actions", () => {
  it.each([
    ["Stop 30 minutes before breakfast", "before", "before", "Stop 30 minutes before breakfast.", "หยุดใช้ 30 นาทีก่อนอาหารเช้า."],
    ["Stop 2 hours after breakfast", "after", "after", "Stop 2 hours after breakfast.", "หยุดใช้ 2 ชั่วโมงหลังอาหารเช้า."],
    ["หยุดยา 30 นาทีก่อนอาหารเช้า", "before", "before", "Stop 30 minutes before breakfast.", "หยุดใช้ 30 นาทีก่อนอาหารเช้า."],
    ["Stop 2 hours before bedtime", "before", "before", "Stop 2 hours before bedtime.", "หยุดใช้ 2 ชั่วโมงก่อนนอน."],
    ["Stop 1-2 hours before breakfast", "before", "before", "Stop 1-2 hours before breakfast.", "หยุดใช้ 1-2 ชั่วโมงก่อนอาหารเช้า."],
    ["Stop for 3 days before breakfast", "for", "before", "Stop for 3 days before breakfast.", "หยุดใช้เป็นเวลา 3 วันก่อนอาหารเช้า."],
    ["Stop within 30 minutes before breakfast", "within", "before", "Stop within 30 minutes before breakfast.", "หยุดใช้ภายใน30 นาทีก่อนอาหารเช้า."],
    ["Wait 30 minutes before breakfast", undefined, "before", "Wait for 30 minutes before breakfast.", "รอ 30 นาทีก่อนอาหารเช้า."]
  ] as const)("keeps the duration and event governors in %s", (source, duration, relation, en, th) => {
    const parsed = parseSig(source);
    for (const value of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const input = JSON.parse(JSON.stringify(value));
      const [member] = importCanonicalCourse(input).stages[0].administrations;
      const action = member.syntax?.instructionGraph?.actions[0];
      expect(action?.args.map(arg => [arg.role, arg.relation])).toEqual([
        ["duration", duration], ["time", relation]
      ]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(en);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(th);
    }
  });

  it("preserves the time on a stop directive with no duration", () => {
    const parsed = parseSig("Stop before breakfast");
    expect(formatSig(parsed.fhir, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Stop before breakfast.");
  });
});
