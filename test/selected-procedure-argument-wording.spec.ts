import { expect, it } from "vitest";
import { AdviceArgumentRole, formatSig, importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function views(result: ReturnType<typeof parseSig>) {
  return [result.meta.canonical.course!, result.fhir, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)];
}

it("retains a measured local wait and the independent medication schedule in both languages", () => {
  for (const input of views(parseSig("Wait 30 minutes twice daily and take 1 tablet once daily"))) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.syntax?.instructionGraph?.actions[0].args).toMatchObject([
      { role: "duration", quantity: { value: 30, unit: "min" } }, { role: "time", normalized: "BID" }
    ]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Wait 30 minutes twice daily and take 1 tablet orally once daily.");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toBe("รอ 30 นาทีวันละ 2 ครั้ง และรับประทานครั้งละ 1 เม็ด วันละครั้ง.");
  }
});

it("retains the separate interval after a duration on a wait", () => {
  for (const input of views(parseSig("Wait 30 minutes every 8 hours and take 1 tablet once daily"))) {
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Wait 30 minutes every 8 hours and take 1 tablet orally once daily.");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("รอ 30 นาทีทุก 8 ชั่วโมง");
  }
});

it("realizes the selected manner before the vehicle and the local recurrence", () => {
  for (const input of views(parseSig("Mix well in water twice daily and take 1 tablet daily"))) {
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Mix thoroughly in water twice daily and take 1 tablet orally once daily.");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("ผสมให้ทั่วในน้ำวันละ 2 ครั้ง");
  }
});

it("preserves the caller’s selected preparation wording", () => {
  const result = parseSig("Mix well twice daily and take 1 tablet daily", {
    instructionConceptMap: { well: {
      code: "clinic-thorough", role: AdviceArgumentRole.Manner, display: "until uniform", i18n: { th: "จนเข้ากัน" }
    } }
  });
  for (const input of views(result)) {
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("Mix until uniform twice daily");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("ผสมจนเข้ากันวันละ 2 ครั้ง");
  }
});
