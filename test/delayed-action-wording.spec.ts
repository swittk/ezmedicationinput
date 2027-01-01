import { describe, expect, it } from "vitest";
import { formatSig, formatSigBatch, parseSig } from "../src";

const label = (source: string, locale: "en" | "th") => {
  const parsed = parseSig(source);
  const saved = JSON.parse(JSON.stringify(parsed.fhir));
  const texts = [parsed.fhir, saved].map(value => formatSig(value, "long", { locale, realizationMode: "normalized" }));
  expect(new Set(texts).size).toBe(1);
  return texts[0];
};
const courseLabel = (source: string, locale: "en" | "th") =>
  formatSigBatch(parseSig(source).items.map(item => item.fhir), "long", { locale, realizationMode: "normalized" });

describe("an action after some time is not an action lasting that time", () => {
  it.each([
    ["Wash off after 8 hours", /after 8 hours/iu, /หลัง 8 ชั่วโมง/u],
    ["Lie down after 2 hours", /after 2 hours/iu, /หลัง 2 ชั่วโมง/u],
    ["Rinse your mouth after 10 minutes, then spit", /after 10 minutes/iu, /หลัง 10 นาที/u],
    ["Call your doctor after 3 days if not better", /after 3 days/iu, /หลัง 3 วัน/u],
    ["ล้างออกหลัง 8 ชั่วโมง", /after 8 hours/iu, /หลัง 8 ชั่วโมง/u]
  ])("%s", (source, english, thai) => {
    expect(label(source, "en")).toMatch(english);
    expect(label(source, "en")).not.toMatch(/\bfor \d/iu);
    expect(label(source, "th")).toMatch(thai);
    expect(label(source, "th")).not.toMatch(/เป็นเวลา|นาน|hours|minutes/u);
  });

  it("keeps how long an action lasts beside the dose it follows", () => {
    expect(label("Lie down for 30 minutes after a dose", "en")).toMatch(/for 30 minutes after (?:the|a) dose/iu);
    expect(label("Lie down for 30 minutes after a dose", "th")).toMatch(/เป็นเวลา 30 นาที ?หลัง/u);
  });
});

describe("a dose can be the moment an instruction refers to", () => {
  it.each(["a", "the"])("does not invent an amount from 'after %s dose'", article => {
    const source = `Do not eat for 2 hours after ${article} dose`;
    expect(parseSig(source).items[0].fhir.doseAndRate).toBeUndefined();
    expect(label(source, "en")).toMatch(/do not eat for 2 hours after (?:a|the) dose/iu);
    expect(label(source, "th")).toMatch(/2 ชั่วโมง ?หลัง[^.]*ยา/u);
  });

  it("states what a wait is counted from", () => {
    expect(label("Wait 30 minutes after each dose", "en")).toMatch(/wait 30 minutes after each dose/iu);
    expect(label("Wait 30 minutes after each dose", "th")).toMatch(/รอ 30 นาที ?หลัง[^.]*ยา/u);
  });
});

describe("a later phase is stated once and in order", () => {
  it.each([
    "Put 1 drop right eye every hour for first day then every 4 hours",
    "Take half a tablet in the morning and one tablet at bedtime for 7 days, then one tablet in the morning and one tablet at bedtime for 7 days."
  ])("%s", source => {
    expect(courseLabel(source, "en")).toMatch(/\. then /iu);
    expect(courseLabel(source, "en")).not.toMatch(/treatment|previous phase/iu);
    expect(courseLabel(source, "th")).toMatch(/จากนั้น/u);
    expect(courseLabel(source, "th")).not.toMatch(/การรักษา|ขั้นตอนก่อนหน้า/u);
  });

  it("adds a dose without leaving part of the sentence behind", () => {
    const source = "Take 1 tablet in the morning for 1 week then add an evening dose";
    expect(courseLabel(source, "en")).toMatch(/1 tablet orally in the evening\.$/iu);
    expect(courseLabel(source, "th")).not.toMatch(/[A-Za-z]/u);
  });
});

describe("an extra or numbered dose is one dose, never a fraction or a second of time", () => {
  it.each(["an extra", "an additional", "another", "a second", "a third"])("takes one tablet from 'take %s tablet'", lead => {
    expect(parseSig(`Take ${lead} tablet at noon`).items[0].fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
  });

  it.each(["a third of a tablet", "one third tablet"])("still reads %s as a fraction", amount => {
    expect(parseSig(`Take ${amount} daily`).items[0].fhir.doseAndRate?.[0]?.doseQuantity?.value).toBeCloseTo(1 / 3, 4);
  });

  it("keeps the repeat dose of a migraine direction permitted, later and numbered", () => {
    const source = "Take 1 tablet at onset of migraine, may take a second tablet after 2 hours";
    expect(label(source, "en")).toMatch(/may take a second tablet after 2 hours/iu);
    expect(label(source, "th")).toMatch(/อาจรับประทาน[^.]*ที่สอง ?หลัง 2 ชั่วโมง/u);
    expect(label(source, "th")).not.toMatch(/[A-Za-z]/u);
  });

  it.each([
    ["Do not take a second dose within 4 hours", /ที่สองภายใน 4 ชั่วโมง/u],
    ["Do not take an extra tablet", /ห้ามรับประทานยาเม็ดเพิ่ม/u]
  ])("%s", (source, thai) => {
    expect(parseSig(source).items[0].fhir.doseAndRate).toBeUndefined();
    expect(label(source, "th")).toMatch(thai);
    expect(label(source, "th")).not.toMatch(/วินาที|[A-Za-z]/u);
  });
});
