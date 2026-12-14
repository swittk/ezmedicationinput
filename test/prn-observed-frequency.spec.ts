import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, hasUntranslatedText, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4, durationValue: 1, durationUnit: FhirPeriodUnit.Day };
function views(source: string, options?: ParseOptions) {
  const original = structuredClone(options);
  const p = parseSig(source, options);
  expect(options).toEqual(original);
  return [p.meta.canonical.course!, structuredClone(toFhirR5Dosages(p.fhir, p.course)), structuredClone(p.fhirNext)];
}

it.each([
  ["Take 1 tablet every 6 hours if ", "vomiting more than 3 times a day"],
  ["Take 1 tablet every 6 hours if ", "vomiting ≥ 2 times per day"],
  ["Take 1 tablet every 6 hours if ", "vomiting at least 3 times per week"],
  ["Take 1 tablet every 6 hours if ", "vomiting 3 episodes per day"],
  ["Take 1 tablet every 6 hours if ", "seizures > 2 times a month"],
  ["กิน 1 เม็ด ทุก 6 ชั่วโมง ถ้า", "อาเจียนมากกว่า 3 ครั้งต่อวัน"],
  ["กิน 1 เม็ด ทุก 6 ชั่วโมง ถ้า", "อาเจียน ≥ 2 ครั้งต่อวัน"]
])("keeps the observation and medication periods separate in %s%s", (lead, reason) => {
  for (const dosage of views(lead + reason)) {
    const c = importCanonicalCourse(dosage);
    expect(c.stages).toHaveLength(1);
    expect(c.stages[0].administrations).toHaveLength(1);
    const m = c.stages[0].administrations[0];
    expect(m.asNeeded).toBe(true);
    expect(m.syntax?.prn?.reason?.text).toBe(reason);
    expect(m.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
    expect(m.schedule?.recurrence?.countMax).toBeUndefined();
    expect(m.schedule?.recurrence?.courseLength).toBeUndefined();
    for (const locale of ["en", "th"])
      expect(formatSig(dosage, "long", { locale, realizationMode: "normalized" })).toContain(reason);
    expect(nextDueDosesDetailed(dosage, query).map(d => [d.time.slice(11, 16), d.asNeeded])).toEqual([
      ["00:00", true], ["06:00", true], ["12:00", true], ["18:00", true]
    ]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 4, quantityKind: "maximum" });
  }
});

it.each([
  ["Take 1 tablet every 6 hours if vomiting more than 3 times a day up to 3 doses", "vomiting more than 3 times a day"],
  ["กิน 1 เม็ด ทุก 6 ชั่วโมง ถ้าอาเจียนมากกว่า 3 ครั้งต่อวัน ไม่เกิน 3 ครั้ง", "อาเจียนมากกว่า 3 ครั้งต่อวัน"]
])("retains a separate administration maximum in %s", (source, reason) => {
  for (const dosage of views(source)) {
    const m = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(m.syntax?.prn?.reason?.text).toBe(reason);
    expect(m.schedule?.recurrence?.countMax).toBe(3);
    expect(nextDueDosesDetailed(dosage, query)).toHaveLength(3);
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(3);
  }
});

it("closes the indication before the treatment course", () => {
  for (const dosage of views("Take 1 tablet every 6 hours if vomiting more than 3 times a day for 2 days")) {
    const m = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(m.syntax?.prn?.reason?.text).toBe("vomiting more than 3 times a day");
    const length = m.schedule?.recurrence?.courseLength;
    expect(length?.value).toBe(2);
    expect(length?.code ?? length?.unit).toBe("d");
    expect(calculateTotalUnits({ ...query, durationValue: 4, dosage }).totalUnits).toBe(8);
  }
});

it("preserves an independently headed medication interval", () => {
  for (const dosage of views("Take 1 tablet if vomiting more than 3 times every 6 hours")) {
    const m = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(m.syntax?.prn?.reason?.text).toBe("vomiting more than 3 times");
    expect(m.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(4);
  }
});

it.each(["Koryl twice daily", "Koryl 3 times a day", "Koryl daily"])("preserves the registered extent of %s", text => {
  const reason = { text, coding: { system: "urn:test", code: "whole" } };
  for (const dosage of views("Take 2 tablets if " + text, { symptomMap: { [text]: reason } })) {
    const m = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(m.syntax?.prn?.reason).toMatchObject(reason);
    expect(m.schedule?.recurrence?.period).toBeUndefined();
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("allows an unregistered time phrase to supply the schedule", () => {
  for (const dosage of views("Take 2 tablets if Koryl twice daily")) {
    const m = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(m.syntax?.prn?.reason?.text).toBe("Koryl");
    expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(4);
  }
});

it.each([
  ["Take 1 tablet every 6 hours if ", "vomiting more than 3 times per 24 hours"],
  ["Take 1 tablet every 6 hours if ", "vomiting at least three times per day"],
  ["Take 1 tablet every 6 hours if ", "seizures more than three times/day"],
  ["Take 1 tablet every 6 hours if ", "vomiting at most 3 episodes a day"],
  ["กิน 1 เม็ด ทุก 6 ชั่วโมง ถ้า", "อาเจียนมากกว่า 3 ครั้ง ต่อ 24 ชั่วโมง"],
  ["กิน 1 เม็ด ทุก 6 ชั่วโมง ถ้า", "อาเจียนมากกว่า 3 ครั้ง/วัน"],
  ["กิน 1 เม็ด ทุก 6 ชั่วโมง ถ้า", "อาเจียน ≥ 2 ครั้ง/วัน"],
  ["กิน 1 เม็ด ทุก 6 ชั่วโมง ถ้า", "อาเจียนมากกว่า ๓ ครั้งต่อวัน"],
  ["กิน 1 เม็ด ทุก 6 ชั่วโมง ถ้า", "อาเจียนมากกว่าวันละสามครั้ง"],
  ["กิน 1 เม็ด ทุก 6 ชั่วโมง ถ้า", "อาเจียนวันละ > 3 ครั้ง"],
  ["กิน 1 เม็ด ทุก 6 ชั่วโมง ถ้า", "อาเจียนมากกว่าสัปดาห์ละ 2 ครั้ง"]
])("keeps the complete observed count and its denominator inside one reason in %s%s", (lead, reason) => {
  for (const dosage of views(lead + reason)) {
    const { stages } = importCanonicalCourse(dosage);
    expect(stages.map(stage => stage.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBe(true);
    expect(row.syntax?.prn?.reasons?.map(r => r.text)).toEqual([reason]);
    expect(row.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(row.schedule?.recurrence?.occurrenceCap).toBeUndefined();
    expect(row.schedule?.recurrence?.countMax).toBeUndefined();
    const upcoming = nextDueDosesDetailed(dosage, { ...query, limit: 5 });
    expect(upcoming[4]).toMatchObject({ time: "2027-01-02T00:00:00+00:00", asNeeded: true });
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 7 }).totalUnits).toBe(28);
  }
});

it.each([
  ["Take 1 tablet every 6 hours if ", "vomiting more than three times per 24 hours", " up to 2 doses", 2],
  ["Take 1 tablet every 6 hours if ", "vomiting more than 3 times per 24 hours", " for 2 days", 8],
  ["กิน 1 เม็ด ทุก 6 ชั่วโมง ถ้า", "อาเจียนมากกว่าวันละ 3 ครั้ง", " ไม่เกิน 2 ครั้ง", 2],
  ["กิน 1 เม็ด ทุก 6 ชั่วโมง ถ้า", "อาเจียนมากกว่าวันละ 3 ครั้ง", " เป็นเวลา 2 วัน", 8]
] as const)("closes the observed count before a separate course or cap in %s%s%s", (lead, reason, tail, total) => {
  for (const dosage of views(lead + reason + tail)) {
    const m = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(m.syntax?.prn?.reason?.text).toBe(reason);
    const recurrence = m.schedule?.recurrence;
    if (total === 2) expect(recurrence?.countMax).toBe(2);
    else expect(recurrence?.courseLength?.value).toBe(2);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 7 }).totalUnits).toBe(total);
  }
});

const thaiLead = "กิน 1 เม็ด ทุก 6 ชั่วโมง ถ้า";
const first = "อาเจียนมากกว่า 3 ครั้ง/วัน";
const second = "ชักมากกว่า 2 ครั้ง/วัน";
const third = "ปวดมากกว่า 4 ครั้ง/สัปดาห์";
const enLead = "Take 1 tablet every 6 hours if ";

const vomitingObservation = "there is vomiting 3 times in the past 24 hours";
const nauseaObservation = "you experience nausea 2 times in the previous 12 hours";

it.each([
  ["If " + vomitingObservation + ", take 1 tablet every 6 hours", vomitingObservation],
  [enLead + vomitingObservation + " up to 2 doses", vomitingObservation],
  [enLead + vomitingObservation + " or " + nauseaObservation, vomitingObservation + " or " + nauseaObservation],
  [enLead + nauseaObservation + " or " + vomitingObservation, nauseaObservation + " or " + vomitingObservation],
  [enLead + nauseaObservation + " or fever", nauseaObservation + " or for fever"]
])("keeps each observed IF clause with its own complement in %s", (source, surface) => {
  for (const dosage of views(source)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("as needed if " + surface + ".");
    expect(row.predicate).toBeUndefined();
    for (const text of [vomitingObservation, nauseaObservation]) {
      const start = source.indexOf(text);
      if (start < 0) continue;
      const reason = row.syntax?.prn?.reasons?.find(item => item.text === text);
      expect(reason?.predicate).toMatchObject({ text, span: { start, end: start + text.length } });
      expect(reason?.coding).toBeUndefined();
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain(text);
    }
    expect(hasUntranslatedText(dosage, "th")).toBe(true);
    expect(row.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 7 }).totalUnits).toBe(source.endsWith(" doses") ? 2 : 28);
  }
});

it("keeps each observed IF distinct from a bare PRN and a complete clinic label", () => {
  const nominal = "vomiting 3 times in the past 24 hours";
  for (const v of views("Take 1 tablet every 6 hours PRN " + nominal)) {
    expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" })).toContain("as needed for " + nominal);
    expect(importCanonicalCourse(v).stages[0].administrations[0].syntax?.prn?.reason?.predicate).toBeUndefined();
  }
  const translated = { en: "three vomiting episodes in the past 24 hours", th: "อาเจียน 3 ครั้งในรอบ 24 ชั่วโมง" };
  const coding = { system: "urn:clinic", code: "emesis-3" };
  for (const v of views(enLead + vomitingObservation, { prnReasonMap: { [vomitingObservation]: { text: vomitingObservation, coding, i18n: translated } } })) {
    expect(formatSig(v, "long", { locale: "en", realizationMode: "normalized" })).toContain("as needed for " + translated.en);
    expect(formatSig(v, "long", { locale: "th", realizationMode: "normalized" })).toContain(translated.th);
    expect(importCanonicalCourse(v).stages[0].administrations[0].syntax?.prn?.reason?.coding).toMatchObject(coding);
    expect(hasUntranslatedText(v, "th")).toBe(false);
  }
});
const vomiting = "vomiting more than 3 times / day";
const seizures = "seizures more than 2 times / day";

it.each([
  [thaiLead + first + " หรือ " + second, [first, second], 28],
  [thaiLead + first + " และ " + second, [first + " และ " + second], 28],
  [thaiLead + first + " หรือ " + second + " หรือ " + third, [first, second, third], 28],
  [thaiLead + first + " หรือ " + second + " เป็นเวลา 2 วัน", [first, second], 8],
  [thaiLead + first + " หรือ " + second + " ไม่เกิน 2 ครั้ง", [first, second], 2],
  [thaiLead + first + "/มีไข้", [first, "มีไข้"], 28],
  [enLead + vomiting + " or " + seizures, [vomiting, seizures], 28],
  [enLead + vomiting + " and " + seizures + " up to 2 doses", [vomiting + " and " + seizures], 2]
] as const)("keeps each observation period with its own coordinated symptom in %s", (source, expected, maximum) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  expect(parsed.fhirNext.step?.[0].component[0].asNeededFor?.map(reason => reason.text)).toEqual(expected);
  for (const dosage of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
      structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course))]) {
    const c = importCanonicalCourse(dosage);
    expect(c.instruction).toBe(source);
    expect(c.stages.map(s => s.administrations.length)).toEqual([1]);
    const row = c.stages[0].administrations[0];
    expect(row.syntax?.prn?.reasons?.map(r => r.text)).toEqual(expected);
    const recurrence = row.schedule?.recurrence;
    expect(recurrence).toMatchObject({ period: 6, periodUnit: "h" });
    expect(recurrence?.courseLength?.value).toBe(maximum === 8 ? 2 : undefined);
    expect(recurrence?.countMax).toBe(maximum === 2 ? 2 : undefined);
    expect(nextDueDosesDetailed(dosage, query).map(d => d.asNeeded)).toEqual(maximum === 2
      ? [true, true] : [true, true, true, true]);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 7 })).toMatchObject({
      totalUnits: maximum, quantityKind: "maximum"
    });
  }
});

it("uses the provider code for the complete second observed symptom", () => {
  const coding = { system: "urn:clinic", code: "second" };
  for (const dosage of views(thaiLead + first + " หรือ " + second,
    { prnReasonMap: { [second]: { text: second, coding } } })) {
    const reasons = importCanonicalCourse(dosage).stages[0].administrations[0].syntax?.prn?.reasons;
    expect(reasons).toHaveLength(2);
    expect(reasons?.[1]).toMatchObject({ text: second, coding });
  }
});

it.each([
  [enLead, "Koryl 3 times in the past 24 hours", "", 28],
  [enLead, "the rash returns 3 times in the past 24 hours", " for 3 days", 12],
  [enLead, "there is severe vomiting 3 times over the previous two hours", " up to 2 doses", 2],
  ["กิน 1 เม็ด ทุก 6 ชั่วโมง เมื่อ", "มีอาการวูบ 3 ครั้งในรอบ 24 ชั่วโมง", " ไม่เกิน 2 ครั้ง", 2],
  [thaiLead, "ผื่นซ้ำ 3 ครั้งในรอบ 24 ชั่วโมง", " เป็นเวลา 3 วัน", 12],
  [enLead, "there is vomiting 3 times in the past 24 hours", "", 28],
  [enLead, "experiencing vomiting 3 times over the previous two hours", " up to 2 doses", 2],
  [enLead, "you experience vomiting 3 times in the past 24 hours", " for 3 days", 12],
  [enLead, "the patient is experiencing vomiting 3 times in the past 24 hours", "", 28],
  [enLead, "you develop vomiting 3 times in the past 24 hours", "", 28],
  ["กิน 1 เม็ด ทุก 6 ชั่วโมง เมื่อ", "เกิดอาเจียน 3 ครั้งในรอบ 24 ชั่วโมง", "", 28],
  [thaiLead, "เกิดอาการอาเจียน 3 ครั้งในรอบ 24 ชั่วโมง", " ไม่เกิน 2 ครั้ง", 2],
  [enLead, "you have vomiting 3 times in the past 24 hours", " for 3 days", 12],
  [enLead, "you have vomiting 3 times over the previous two hours", " up to 2 doses", 2],
  ["กิน 1 เม็ด ทุก 6 ชั่วโมง เมื่อ", "มีอาเจียน 3 ครั้งในรอบ 24 ชั่วโมง", "", 28],
  [thaiLead, "มีอาการอาเจียน 3 ครั้งในรอบ 24 ชั่วโมง", " เป็นเวลา 3 วัน", 12],
  [thaiLead, "มีอาเจียน 3 ครั้งในรอบ 24 ชั่วโมง", " ไม่เกิน 2 ครั้ง", 2],
  [enLead, "vomiting more than 3 times in the past 24 hours", "", 28],
  [enLead, "vomiting more than 3 times over the previous two hours", " up to 2 doses", 2],
  [enLead, "vomiting no more than 3 episodes during the last two days", "", 28],
  [enLead, "vomiting 3 times within the past 24 hours", " for 3 days", 12],
  [enLead, "rash on left hand 3 episodes in the last 24 hours", "", 28],
  [enLead, "hives on arms 3 times in the past 24 hours", " for 3 days", 12],
  [enLead, "itching on the face more than 3 times a day", " up to 2 doses", 2],
  [enLead, "vomiting 3 episodes over the preceding two days", " for 3 days", 12],
  [enLead, "vomiting more than 3 times", " for 2 days", 8],
  [thaiLead, "อาเจียนมากกว่า 3 ครั้งในช่วง 24 ชั่วโมง", "", 28],
  [thaiLead, "อาเจียนมากกว่า 3 ครั้งในระยะเวลา 24 ชั่วโมง", " เป็นเวลา 3 วัน", 12],
  [thaiLead, "อาเจียนมากกว่า 3 ครั้งในรอบ 24 ชั่วโมง", " ไม่เกิน 2 ครั้ง", 2],
  [thaiLead, "อาเจียน 3 ครั้งในช่วง ๒๔ ชั่วโมงที่ผ่านมา", "", 28]
] as const)("retains the observation window independently of the treatment course in %s%s%s", (lead, reason, tail, total) => {
  const source = lead + reason + tail;
  for (const dosage of views(source)) {
    const course = importCanonicalCourse(dosage);
    expect(course.instruction).toBe(source);
    expect(course.stages.map(s => s.administrations.length)).toEqual([1]);
    const row = course.stages[0].administrations[0];
    expect(row.target).toBeUndefined();
    expect(row.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(row.syntax?.prn?.reasons?.map(r => r.text)).toEqual([reason]);
    expect(row.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
    expect(row.schedule?.recurrence?.courseLength?.value).toBe(total === 12 ? 3 : total === 8 ? 2 : undefined);
    expect(row.schedule?.recurrence?.countMax).toBe(total === 2 ? 2 : undefined);
    expect(row.schedule?.recurrence?.occurrenceCap).toBeUndefined();
    const due = nextDueDosesDetailed(dosage, { ...query, limit: 5 });
    expect(due).toHaveLength(total === 2 ? 2 : 5);
    expect(due.every(d => d.asNeeded)).toBe(true);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 7 }).totalUnits).toBe(total);
  }
});

it.each(["Take 1 tablet if ", "Take 1 tablet PRN "])(
  "keeps an uncoded observed state without supplying a medication period after %s", lead => {
    const text = "Koryl 3 times in the past 24 hours";
    for (const dosage of views(lead + text)) {
      const row = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(row.syntax?.prn?.reason?.text).toBe(text);
      expect(row.syntax?.prn?.reason?.coding).toBeUndefined();
      expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(nextDueDosesDetailed(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

it.each(["Koryl 3 times in the past 24 hours", "you have Koryl 3 times in the past 24 hours",
  "you are experiencing Koryl 3 times in the past 24 hours"])(
  "uses a registered symptom to close a count with a retrospective window in %s", phrase => {
  const options = { symptomMap: { Koryl: { text: "Koryl", coding: { system: "urn:clinic", code: "k1" } } } };
  for (const input of views(enLead + phrase, options)) {
    const row = importCanonicalCourse(input).stages[0].administrations[0];
    expect(row.syntax?.prn?.reason?.text).toBe(phrase);
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 7 }).totalUnits).toBe(28);
  }
});

it.each([
  ["Take 1 tablet PRN once daily", undefined, 1],
  ["Take 1 tablet as needed three times a day", undefined, 3],
  ["Take 1 tablet if needed 3 times daily", undefined, 3],
  ["Take 1 tablet PRN for pain 2 times daily", "pain", 2],
  ["กิน 1 เม็ด เมื่อจำเป็น ๓ ครั้งต่อวัน", undefined, 3],
  ["กิน 1 เม็ด เมื่อจำเป็น สามครั้งต่อวัน", undefined, 3],
  ["กิน 1 เม็ด เมื่อมีไข้ 2 ครั้งต่อวัน", "มีไข้", 2]
] as const)("keeps a complete counted cadence outside the indication in %s", (source, reason, frequency) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const input of [p.meta.canonical.course!, structuredClone(p.fhir), structuredClone(p.fhirNext),
      structuredClone(toFhirR5Dosages(p.fhir, p.course))]) {
    const course = importCanonicalCourse(input);
    expect(course.instruction).toBe(source);
    expect(course.stages.map(s => s.administrations.length)).toEqual([1]);
    const row = course.stages[0].administrations[0];
    expect(row.syntax?.prn?.reason?.text).toBe(reason);
    expect(row.schedule?.recurrence).toMatchObject({ frequency, period: 1, periodUnit: "d" });
    expect(nextDueDosesDetailed(input, query).map(d => d.asNeeded)).toEqual([true, true, true, true]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 7 })).toMatchObject({
      totalUnits: 7 * frequency, quantityKind: "maximum"
    });
  }
});

it.each([
  ["vomiting more than 3 times a day", " up to 2 doses", 2],
  ["vomiting more than 3 times per day", " for 2 days", 8],
  ["vomiting 3 times in the past 24 hours", "", 28]
] as const)("keeps a measured indication after bare PRN in %s%s", (reason, tail, total) => {
  const source = "Take 1 tablet every 6 hours PRN " + reason + tail;
  for (const dosage of views(source)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.syntax?.prn?.reasons?.map(r => r.text)).toEqual([reason]);
    expect(row.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
    expect(row.schedule?.recurrence?.countMax).toBe(total === 2 ? 2 : undefined);
    expect(row.schedule?.recurrence?.courseLength?.value).toBe(total === 8 ? 2 : undefined);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 7 }).totalUnits).toBe(total);
  }
});

it.each(["Koryl once daily", "Koryl 2 times daily", "Koryl 3 times in the past 24 hours"])(
  "respects the exact registered indication after bare PRN in %s", text => {
    const coding = { system: "urn:clinic", code: "q1" };
    const options = { prnReasonMap: { [text]: { text, coding } } };
    for (const dosage of views("Take 1 tablet PRN " + text, options)) {
      const row = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(row.syntax?.prn?.reason).toMatchObject({ text, coding });
      expect(row.schedule?.recurrence?.period).toBeUndefined();
      expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(nextDueDosesDetailed(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

it.each([
  [enLead, "you experience nausea twice in the past 24 hours", "", 28],
  [enLead, "vomiting more than twice a day", "", 28],
  [enLead, "vomiting at least once per day", " for 3 days", 12],
  [enLead, "vomiting less than thrice a day", "", 28],
  [enLead, "seizures more than twice a month", "", 28],
  [enLead, "you have pain more than twice a day", " up to 2 doses", 2],
  [enLead, "vomiting once over the previous two hours", " up to 2 doses", 2],
  [enLead, "rash thrice in the last 24 hours", " for 3 days", 12],
  [enLead, "vomiting 3 times in the past day", "", 28],
  [enLead, "there is vomiting 3 times in the past week", "", 28],
  [enLead, "there is vomiting 3 times over the previous hour", " for 3 days", 12],
  [enLead, "seizures twice during the last day", "", 28],
  [enLead, "Koryl twice for the past two hours", "", 28],
  [enLead, "rash on left hand twice in the past 24 hours", "", 28],
  [enLead, "nausea at most twice in the past 24 hours", " up to 2 doses", 2],
  [enLead, "you experience nausea no more than 2 times in the past 24 hours", "", 28],
  [enLead, "vomiting at least twice over the preceding 2 days", "", 28],
  ["Take 1 tablet every 6 hours PRN ", "vomiting twice in the past 24 hours", "", 28],
  [thaiLead, "อาเจียน 2 ครั้งในรอบ 24 ชั่วโมง", "", 28]
] as const)("keeps fused counts and definite retrospective periods with their observation in %s%s%s", (lead, reason, tail, total) => {
  for (const dosage of views(lead + reason + tail)) {
    const course = importCanonicalCourse(dosage), row = course.stages[0].administrations[0];
    expect(course.stages.map(s => s.administrations.length)).toEqual([1]);
    expect(row.syntax?.prn?.reasons?.map(r => r.text)).toEqual([reason]);
    expect(row.predicate).toBeUndefined();
    expect(row.target).toBeUndefined();
    expect(row.syntax?.site).toBeUndefined();
    expect(row.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
    expect(row.schedule?.recurrence?.courseLength?.value).toBe(total === 12 ? 3 : undefined);
    expect(row.schedule?.recurrence?.countMax).toBe(total === 2 ? 2 : undefined);
    expect(row.schedule?.recurrence?.count).toBeUndefined();
    expect(nextDueDosesDetailed(dosage, query).map(d => d.asNeeded)).toEqual(total === 2 ? [true, true] : [true, true, true, true]);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 7 }).totalUnits).toBe(total);
    for (const locale of ["en", "th"])
      expect(formatSig(dosage, "long", { locale, realizationMode: "normalized" })).toContain(reason);
  }
});

it("keeps independent retrospective counts in each reason without making either a dose count", () => {
  const reasons = ["there is vomiting twice in the past 24 hours", "nausea once in the past 2 hours"];
  for (const dosage of views(enLead + reasons.join(" or "))) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.syntax?.prn?.reasons?.map(r => r.text)).toEqual(reasons);
    expect(row.schedule?.recurrence?.count).toBeUndefined();
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 7 }).totalUnits).toBe(28);
  }
});

it.each(["there is vomiting twice in the past 24 hours", "seizures twice during the last day"])(
  "keeps an observed count from providing an unauthored medication schedule for %s", reason => {
  for (const dosage of views("Take 1 tablet if " + reason)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.syntax?.prn?.reason?.text).toBe(reason);
    expect(row.schedule?.recurrence?.count).toBeUndefined();
    expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
    expect(nextDueDosesDetailed(dosage, query)).toEqual([]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  ["Take 1 tablet if fever twice daily", "fever", 14],
  ["Take 1 tablet as needed twice a day", undefined, 14],
  ["Take 1 tablet every 6 hours if vomiting twice for 3 days", "vomiting", 2]
] as const)("leaves independent medication frequency and treatment duration intact in %s", (source, reason, total) => {
  for (const dosage of views(source)) {
    expect(importCanonicalCourse(dosage).stages[0].administrations[0].syntax?.prn?.reason?.text).toBe(reason);
    expect(calculateTotalUnits({ ...query, dosage, durationValue: 7 }).totalUnits).toBe(total);
  }
});
