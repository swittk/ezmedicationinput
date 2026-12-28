import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse
} from "../src";

describe("prepared PRN use owns its local Immediate", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" };
  it.each([
    "Dissolve 1 tablet in water and drink immediately PRN for pain",
    "ละลาย 1 เม็ดในน้ำ แล้วดื่มทันที เมื่อมีอาการปวด",
    "ละลาย 1 เม็ดในน้ำ และดื่มทันที เมื่อมีอาการปวด",
    "ละลาย 1 เม็ดในน้ำ แล้วดื่มทันที เมื่อปวด"
  ])("keeps the selected preparation and conditional use in one administration: %s", source => {
    const parsed = parseSig(source), original = JSON.stringify(parsed), native = parsed.meta.canonical.course!;
    for (const input of [native, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input), rows = projectCanonicalCourse(course).fhir;
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      expect(rows).toHaveLength(1);
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].asNeeded).toBe(true);
      expect(rows[0].asNeededFor?.[0].coding?.[0].code).toBe("22253000");
      expect(rows[0].timing?.repeat?.when ?? []).not.toContain("IMD");
      expect(rows[0].timing?.repeat?.frequency).toBeUndefined();
      const graph = course.stages[0].administrations[0].syntax!.instructionGraph!;
      const use = graph.actions.find(action => action.predicate.lemma === "drink");
      expect(use?.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Time, conceptId: "immediacy"
      }));
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toThrow(/no executable frequency or dosing time/u);
      for (const locale of ["en", "th"] as const) {
        const options = { locale, realizationMode: "normalized" as const };
        const text = formatSig(input, "long", options);
        expect(text.match(locale === "en" ? /immediately/gu : /ทันที/gu)).toHaveLength(1);
        expect(text).toBe(formatSig(native, "long", options));
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});

describe("scheduled administration with a purpose or preparation", () => {
  it.each(["10 mg/kg", "500 mg"])("keeps %s scheduled and preserves the indication", amount => {
    const parsed = parseSig(amount + " po q8h for infection", { locale: "en" });
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const input of [parsed.fhir, parsed.fhirNext].map(value => JSON.parse(JSON.stringify(value)))) {
      const [row] = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(row.asNeeded).not.toBe(true);
      expect(row.asNeededFor).toBeUndefined();
      expect(row.timing?.repeat).toMatchObject({ period: 8, periodUnit: "h" });
      const label = formatSig(input, "long", { locale: "en" });
      expect(label).toMatch(/every 8 hours.*for infection/i);
      expect(label).not.toMatch(/as needed/i);
      expect(formatSig(input, "long", { locale: "th" })).not.toContain("ใช้เมื่อ");
    }
  });

  it.each(["for pain", "prn for infection", "as needed for infection"])("keeps PRN evidence in %s", tail => {
    expect(parseSig("1 tab po q8h " + tail).fhir[0].asNeeded).toBe(true);
  });

  it.each(["skin infection", "ear infection", "chest infection", "foot ulcer", "water retention",
    "heart failure with swelling", "skin infection without fever", "prevention of pain",
    "infection in left knee", "prevention of pain in left knee"])("keeps the words of %s out of the dosing facts", purpose => {
    const parsed = parseSig("1 tab po q8h for " + purpose, { locale: "en" });
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const input of [parsed.fhir, parsed.fhirNext].map(value => JSON.parse(JSON.stringify(value)))) {
      const [row] = projectCanonicalCourse(importCanonicalCourse(input)).fhir;
      expect(row.site).toBeUndefined();
      expect(row.asNeeded).not.toBe(true);
      expect(formatSig(input, "long", { locale: "en" }))
        .toBe("Take 1 tablet orally every 8 hours. For " + purpose + ".");
    }
  });

  it.each(["1 tab po q8h for ear infection x 7 days", "1 tab po q8h for ear infection for 7 days"])("keeps the duration in %s", source => {
    const [row] = [parseSig(source).fhir].flat();
    expect(row.timing?.repeat?.boundsDuration).toMatchObject({ value: 7, code: "d" });
    expect(formatSig(row, "long")).toBe("Take 1 tablet orally every 8 hours for 7 days. For ear infection.");
  });

  it.each([["1 tab po prn q4h for pain", "pain"], ["1 tab po prn q4h for infection", "infection"]])(
    "keeps the reason after an earlier PRN in %s", (source, reason) => {
      const [row] = [parseSig(source, { locale: "en" }).fhir].flat();
      expect(row.asNeededFor?.map(item => item.text)).toEqual([reason]);
      expect(formatSig(row, "long")).toBe(`Take 1 tablet orally every 4 hours as needed for ${reason}.`);
    });

  it("keeps an explicit PRN after a purpose", () => {
    const [row] = [parseSig("1 tab po q8h for skin infection prn").fhir].flat();
    expect(row.asNeeded).toBe(true);
    expect(row.site).toBeUndefined();
  });

  it.each([
    ["for akathisia as needed", "akathisia"], ["for akathisia prn", "akathisia"], ["for infection prn", "infection"],
    ["for pain prn", "pain"], ["for severe pain in left knee prn", "severe pain in left knee"],
    ["for akathisia for 5 days prn", "akathisia"], ["for infection prn pain", "pain"], ["for infection as needed for pain", "pain"]
  ])("keeps the reason when the explicit PRN follows it: %s", (words, reason) => {
    const [row] = [parseSig("1 tab po q4h " + words).fhir].flat();
    expect(row.asNeeded).toBe(true);
    expect(row.asNeededFor?.map(item => item.text)).toEqual([reason]);
    expect(row.additionalInstruction?.map(item => item.text)).toEqual(reason === "pain" && words.includes("infection")
      ? ["for infection"] : undefined);
  });

  it("does not borrow PRN from another instruction", () => {
    const rows = [parseSig("1 tab po q8h for infection. 1 tab po q6h prn pain").fhir].flat();
    expect(rows.map(row => [row.asNeeded, row.asNeededFor?.[0].text])).toEqual([[undefined, undefined], [true, "pain"]]);
  });

  it.each(["severe pain", "dry cough", "itchy rash", "severe pain in left knee", "severe pain of left knee",
    "pain in lower back"])("recognizes the symptom in %s", reason => {
    const [row] = [parseSig("1 tab po q8h for " + reason).fhir].flat();
    expect(row.asNeeded).toBe(true);
    expect(row.asNeededFor?.[0].text).toBe(reason);
    expect(row.site).toBeUndefined();
  });

  it.each(["dilute in 10 mL water", "mix in water"])("does not infer a later action from a comma before %s", action => {
    const parsed = parseSig("10 mg/kg po q8h, " + action, { locale: "en" });
    for (const input of [parsed.fhir, parsed.fhirNext].map(value => JSON.parse(JSON.stringify(value)))) {
      const label = formatSig(input, "long", { locale: "en" });
      expect(label).toContain("every 8 hours");
      expect(label.toLowerCase()).toContain(action.toLowerCase());
      expect(label).not.toMatch(/\bthen\b/i);
      const thai = formatSig(input, "long", { locale: "th" });
      expect(thai).toContain("ทุก 8 ชั่วโมง");
      expect(thai).not.toContain("จากนั้น");
    }
  });

  it("retains an explicit sequence across the dose and schedule", () => {
    const parsed = parseSig("10 mg/kg po q8h, then dilute in 10 mL water");
    expect(formatSig(parsed.fhir, "long", { locale: "en" })).toMatch(/every 8 hours; then dilute/i);
  });
});
