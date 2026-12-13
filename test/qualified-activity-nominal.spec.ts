import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, FhirPeriodUnit, calculateTotalUnits, formatSig, nextDueDoses, parseSig } from "../src";

const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
const week = { durationValue: 7, durationUnit: FhirPeriodUnit.Day };

function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)];
}

describe("A product label with a timed activity", () => {
  it.each(["labelled for evening use", "labelled for 8 pm use", "marked for morning use only"])(
    "keeps the whole qualification and a single unscheduled dose in %s", label => {
      const parsed = parseSig("Take 1 tablet " + label);
      expect(parsed.fhir).toHaveLength(1);
      expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
      expect(parsed.meta.canonical.clauses[0].prn?.enabled).not.toBe(true);
      for (const dosage of views(parsed)) {
        expect(nextDueDoses(dosage, query)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage, ...query, ...week }))
          .toThrow(expect.objectContaining({ code: "timing-required" }));
        for (const locale of ["en", "th"]) {
          const text = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
          expect(text.toLowerCase().split(label)).toHaveLength(2);
          expect(text).not.toMatch(/use the medication|ใช้ยา/iu);
        }
      }
    }
  );

  it("closes the terminal restrictor before a new sentence", () => {
    const parsed = parseSig("Take 1 tablet marked for evening use only. Do not crush.");
    for (const dosage of views(parsed)) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/marked for evening use only/i);
      expect(text).toMatch(/do not crush/i);
    }
  });

  it("keeps an independent twice daily recurrence and a following warning", () => {
    const parsed = parseSig("Take 1 tablet labelled for evening use twice daily. Do not crush.");
    for (const dosage of views(parsed)) {
      expect(calculateTotalUnits({ dosage, ...query, ...week }).totalUnits).toBe(14);
      const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/take 1 tablet orally twice daily/i);
      expect(text).toMatch(/labelled for evening use/i);
      expect(text).toMatch(/do not crush/i);
    }
  });

  it("retains a timed label on the actual measured warning", () => {
    const source = "Do not take 1 tablet labelled for evening use.";
    const parsed = parseSig(source);
    const actions = parsed.meta.canonical.clauses[0].instructionGraph?.actions;
    expect(actions).toHaveLength(1);
    expect(actions?.[0]).toMatchObject({
      predicate: { lemma: "take" }, polarity: "negate", sourceText: source.slice(0, -1)
    });
    expect(actions?.[0].args).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "object", text: "labelled for evening use" }),
      expect.objectContaining({ role: "amount", quantity: { value: 1, unit: "tab" } })
    ]));
    for (const dosage of views(parsed)) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toBe(source);
      const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("ห้ามรับประทาน");
      expect(th).toContain("labelled for evening use");
      expect(th.split("1 เม็ด")).toHaveLength(2);
      expect(th).not.toContain("ใช้ยา");
    }
  });

  it("leaves a new measured directive with its own Site and cadence", () => {
    const parsed = parseSig("Take 1 tablet labelled for evening use. Use 1 drop in each eye daily.");
    expect(parsed.fhir).toHaveLength(2);
    for (const dosage of views(parsed)) {
      const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/use 1 drop once daily in each eye/i);
      expect(text).toMatch(/labelled for evening use/i);
    }
  });
});

describe("A measured prohibition beside another directive", () => {
  it.each([
    "Do not take 1 tablet daily. Do not drive.",
    "Do not take 1 tablet for 8 pm use, 2 tablets daily. Do not drive."
  ])("keeps the recurrence on the original warning in %s", source => {
    const parsed = parseSig(source);
    const actions = parsed.meta.canonical.clauses[0].instructionGraph!.actions;
    expect(actions).toMatchObject([
      { predicate: { lemma: "take" }, polarity: "negate" },
      { predicate: { lemma: "drive" }, polarity: "negate" }
    ]);
    expect(actions[0].args).toContainEqual(expect.objectContaining({ role: "time", text: "daily" }));
    for (const dosage of views(parsed)) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toBe(source);
      const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toMatch(/ห้ามรับประทาน.+วันละครั้ง.+ห้ามขับรถ/u);
      expect(th).not.toContain("ใช้ยา");
    }
  });

  it.each([
    "Do not take 1 tablet twice daily. Do not drive.",
    "Do not take 1 tablet every 8 hours. Do not drive.",
    "Do not use 1 drop in each eye daily. Do not drive.",
    "ห้ามรับประทาน 1 เม็ด วันละครั้ง ห้ามขับรถ",
    "ห้ามรับประทาน 1 เม็ด วันละ 2 ครั้ง ห้ามขับรถ",
    "ห้ามกินยา 1 เม็ด ทุก 8 ชั่วโมง ห้ามขับรถ",
    "ห้ามหยอดตาข้างละ 1 หยด วันละครั้ง ห้ามขับรถ"
  ])("ties the schedule to the signed amount in %s", source => {
    const parsed = parseSig(source);
    const [first] = parsed.meta.canonical.clauses[0].instructionGraph!.actions;
    expect(first.polarity).toBe("negate");
    expect(first.args).toContainEqual(expect.objectContaining({ role: "time" }));
    for (const dosage of views(parsed)) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/^Do not .+(?:daily|every 8 hours)\. Do not drive\.$/i);
      expect(th).toMatch(/^ห้าม.+(?:วันละครั้ง|วันละ 2 ครั้ง|ทุก 8 ชั่วโมง)\. ห้ามขับรถ\.$/u);
    }
  });

  it.each([
    ["Do not take 1 tablet daily. Take 2 capsules each morning.", 14],
    ["ห้ามรับประทาน 1 เม็ด วันละครั้ง แล้วรับประทาน 2 แคปซูล ทุกเช้า", 14],
    ["Take 1 tablet daily. Do not exceed 2 tablets per day.", 7],
    ["Take 1 tablet at 8 am and 8 pm daily, hold the 8 pm dose on Monday.", 13]
  ] as const)("retains the separate positive schedule in %s", (source, total) => {
    for (const dosage of views(parseSig(source))) {
      expect(calculateTotalUnits({ dosage, ...query, ...week }).totalUnits).toBe(total);
      expect(nextDueDoses(dosage, query)).toHaveLength(2);
    }
  });

  it("does not turn a purpose into a positive instruction across a comma", () => {
    const source = "Do not take 1 tablet for 8 pm use, 2 tablets daily.";
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses[0].instructionGraph?.actions)
      .toMatchObject([{ predicate: { lemma: "take" }, polarity: "negate" }]);
    for (const dosage of views(parsed)) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage, ...query, ...week }))
        .toThrow(expect.objectContaining({ code: "missing-dose" }));
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toBe(source);
    }
  });

  it("keeps a new affirmative dose after an explicit sequence", () => {
    const parsed = parseSig("Do not take 1 tablet for 8 pm use, then take 2 tablets daily.");
    for (const dosage of views(parsed)) {
      expect(calculateTotalUnits({ dosage, ...query, ...week }).totalUnits).toBe(14);
      expect(nextDueDoses(dosage, query)).toHaveLength(2);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/do not take 1 tablet for 8 pm use.+take 2 tablets/i);
    }
  });
});

describe("Timed purpose after a measured dose", () => {
  it.each(["for 8 pm use", "for 8 pm use only", "for the evening use"])(
    "leaves one unscheduled tablet for %s", purpose => {
      const parsed = parseSig("Take 1 tablet " + purpose + ".");
      expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
      expect(parsed.meta.canonical.clauses[0].prn?.enabled).not.toBe(true);
      for (const dosage of views(parsed)) {
        expect(nextDueDoses(dosage, query)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage, ...query, ...week }))
          .toThrow(expect.objectContaining({ code: "timing-required" }));
        expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })
          .toLowerCase().split(purpose)).toHaveLength(2);
      }
    }
  );

  it("preserves a weekday outside the qualification without making the hour a dose", () => {
    const parsed = parseSig("Take 1 tablet for 8 am use on Mondays.");
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
    for (const dosage of views(parsed))
      expect(calculateTotalUnits({ dosage, ...query, ...week }).totalUnits).toBe(1);
  });

  it.each(["on Monday", "with a meal", "twice daily", "only if dizzy"])(
    "keeps a negated instruction with its own qualification %s", suffix => {
      const source = "Do not take 1 tablet for 8 pm use " + suffix + ".";
      const parsed = parseSig(source);
      expect(parsed.meta.canonical.clauses[0].instructionGraph!.actions)
        .toEqual([expect.objectContaining({ polarity: "negate" })]);
      for (const dosage of views(parsed)) {
        expect(nextDueDoses(dosage, query)).toEqual([]);
        expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toBe(source);
        const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
        expect(th).toContain("ห้ามรับประทาน");
        expect(th).not.toContain("ใช้ยา");
      }
    }
  );

  it.each([["with", "ร่วมกับน้ำ"], ["without", "โดยไม่มีน้ำ"]])(
    "keeps %s water on the measured warning", (relation, thai) => {
      const source = "Do not take 1 tablet for morning use " + relation + " water.";
      const parsed = parseSig(source);
      const action = parsed.meta.canonical.clauses[0].instructionGraph!.actions[0];
      expect(action.args).toContainEqual(expect.objectContaining({
        role: "substance", text: "water", relation
      }));
      for (const dosage of views(parsed)) {
        expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toBe(source);
        expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain(thai);
      }
    }
  );

  it("keeps the dose and site of a separately authored imperative", () => {
    const parsed = parseSig("Do not take 1 tablet for 8 pm use. Use 2 drops in each eye daily.");
    for (const dosage of views(parsed)) {
      expect(calculateTotalUnits({ dosage, ...query, ...week }).totalUnits).toBe(28);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/use 2 drops once daily in each eye/i);
    }
  });
});

describe("An explicit need before a timed medicine purpose", () => {
  it.each(["for evening use", "for 8 pm use", "for morning pain", "for morning sickness"])(
    "keeps the need without setting a fixed time %s", tail => {
      const parsed = parseSig("Take 1 tablet as needed " + tail + ".");
      expect(parsed.fhir[0].asNeeded).toBe(true);
      expect(parsed.fhir[0].timing).toBeUndefined();
      expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(1);
      for (const dosage of views(parsed)) {
        expect(nextDueDoses(dosage, query)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage, ...query, ...week }))
          .toThrow(expect.objectContaining({ code: "timing-required" }));
        const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
        expect(text.toLowerCase()).toContain(tail);
        expect(text).toMatch(/as needed/i);
        expect(text).not.toMatch(/then use/i);
      }
    }
  );

  it("retains a morning dose reference without issuing another time or indication", () => {
    const parsed = parseSig("Take 1 tablet as needed for the morning dose.");
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].asNeeded).toBe(true);
    expect(parsed.fhir[0].timing).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0].prn?.reason).toBeUndefined();
    for (const dosage of views(parsed)) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage, ...query, ...week }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
      const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/as needed/i);
      expect(text).toMatch(/for the morning dose/i);
      expect(text).not.toMatch(/in the morning/i);
    }
  });

  it("keeps an exact clinic indication spanning the daypart", () => {
    const text = "the morning dose";
    const parsed = parseSig("Take 1 tablet as needed for " + text + ".", {
      prnReasonMap: { [text]: { text, coding: { system: "urn:clinic", code: "P2", display: "Clinic reason" } } }
    });
    expect(parsed.meta.canonical.clauses[0].prn?.reason).toMatchObject({ text, coding: { code: "P2" } });
    expect(parsed.fhir[0].timing).toBeUndefined();
    for (const dosage of views(parsed)) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Take 1 tablet orally as needed for " + text + ".");
    }
  });

  it("keeps a separately measured and scheduled eye dose off the oral tablet", () => {
    const parsed = parseSig("Take 1 tablet as needed for 8 pm use 2 drops in each eye daily.");
    expect(parsed.fhir.map(row => row.doseAndRate?.[0].doseQuantity?.value)).toEqual([1, 2]);
    expect(parsed.fhir[0].site).toBeUndefined();
    expect(parsed.fhir[0].asNeeded).toBe(true);
    expect(parsed.fhir[1].timing?.repeat).toMatchObject({ period: 1, periodUnit: "d", frequency: 1 });
    expect(parsed.fhir[1].site).toBeDefined();
    for (const dosage of views(parsed)) {
      const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/1 tablet orally[^.]*as needed/i);
      expect(text).toMatch(/2 drops once daily in each eye/i);
    }
  });

  it("retains a real course after the need", () => {
    const parsed = parseSig("Take 1 tablet as needed for 2 days.");
    expect(parsed.fhir[0].asNeeded).toBe(true);
    expect(parsed.meta.canonical.clauses[0].prn?.reason).toBeUndefined();
    expect(formatSig(parsed.meta.canonical.course!, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/for 2 days/i);
  });

  it("preserves a caller-declared indication without issuing its final noun as a directive", () => {
    const text = "evening use";
    const parsed = parseSig("Take 1 tablet as needed for evening use.", {
      prnReasonMap: { [text]: { text, coding: { system: "urn:clinic", code: "P1", display: "Selected reason" } } }
    });
    expect(parsed.meta.canonical.clauses[0].prn?.reason).toMatchObject({ text, coding: { code: "P1" } });
    for (const dosage of views(parsed))
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Take 1 tablet orally as needed for evening use.");
  });
});

describe("Local wording before another concurrent administration", () => {
  it.each(["for 8 pm use", "for evening use"])(
    "keeps %s before the following morning dose", purpose => {
      const parsed = parseSig("Take 1 tablet as needed " + purpose + ". Use 1 drop every morning.");
      expect(parsed.fhir.map(row => row.doseAndRate?.[0].doseQuantity?.unit)).toEqual(["tab", "drop"]);
      expect(parsed.fhir[0].asNeeded).toBe(true);
      expect(parsed.fhir[0].timing).toBeUndefined();
      expect(parsed.fhir[1].asNeeded).not.toBe(true);
      for (const dosage of views(parsed)) {
        for (const locale of ["en", "th"]) {
          const text = formatSig(dosage, "long", { locale, realizationMode: "normalized" }).toLowerCase();
          expect(text.split(purpose)).toHaveLength(2);
          const position = text.indexOf(purpose);
          expect(text.slice(0, position)).toContain(locale === "th" ? "1 เม็ด" : "1 tablet");
          expect(text.slice(position)).toContain(locale === "th" ? "1 หยด" : "1 drop");
        }
      }
    }
  );
});

describe("A quantified recipient after a PRN product qualification", () => {
  it.each(["8 pm", "evening"])("retains the %s purpose outside both schedules", time => {
    const parsed = parseSig("Take 1 tablet as needed for " + time + " use 2 drops in each eye daily.");
    expect(parsed.fhir).toHaveLength(2);
    const [tablet, drops] = parsed.fhir;
    expect(tablet.asNeeded).toBe(true);
    expect(tablet.timing).toBeUndefined();
    expect(tablet.additionalInstruction?.[0].text).toBe("for " + time + " use");
    expect(drops.asNeeded).not.toBe(true);
    expect(drops.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2, unit: "drop" });
    expect(drops.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(drops.timing?.repeat?.timeOfDay).toBeUndefined();
    for (const dosage of views(parsed)) {
      expect(() => calculateTotalUnits({ dosage, ...query, ...week }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
      expect(nextDueDoses(dosage, query)).toHaveLength(2);
      const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(text).toContain("as needed. for " + time + " use");
      expect(text).toContain("2 drops once daily in each eye");
    }
  });

  it("preserves the actual time when the need has its own clock", () => {
    const parsed = parseSig("Take 1 tablet as needed at 8 pm use 2 drops in each eye daily.");
    expect(parsed.fhir[0].timing?.repeat?.timeOfDay).toEqual(["20:00:00"]);
    expect(parsed.fhir[0].asNeeded).toBe(true);
    expect(parsed.fhir[1].timing?.repeat?.timeOfDay).toBeUndefined();
    expect(parsed.fhir[1].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2, unit: "drop" });
  });

  it("retains a later warning after the complete second dose", () => {
    const parsed = parseSig("Take 1 tablet as needed for 8 pm use 2 drops in each eye daily. Do not drive.");
    for (const dosage of views(parsed)) {
      const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/for 8 pm use.+2 drops once daily in each eye.+do not drive/i);
      expect(text.match(/do not drive/ig)).toHaveLength(1);
    }
  });
});

describe("A timed precaution on a separate instruction", () => {
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
  const week = { ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day };
  it.each(["in the morning. Use caution at night", "at 8 am. Use caution at 9 pm"])(
    "keeps a single morning dose with %s", tail => {
      const parsed = parseSig("Take 1 tablet " + tail + ".");
      expect(parsed.meta.canonical.clauses[0].instructionGraph?.actions).toMatchObject([{
        predicate: { lemma: "use" },
        args: [{ role: AdviceArgumentRole.Object, text: "caution" }, { role: AdviceArgumentRole.Time }]
      }]);
      for (const dosage of views(parsed)) {
        expect(nextDueDoses(dosage, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage, ...week }).totalUnits).toBe(7);
      }
    });
  it("leaves a duration without a cadence when only the precaution mentions the evening", () => {
    const parsed = parseSig("Take 1 tablet for 2 days. Use caution in the evening.");
    for (const dosage of views(parsed)) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage, ...week })).toThrow(expect.objectContaining({ code: "timing-required" }));
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Take 1 tablet orally for 2 days. Use caution in the evening.");
    }
  });
  it("keeps the evening on a measured Use with its own site", () => {
    const parsed = parseSig("Use 1 drop in each eye in the evening.");
    for (const dosage of views(parsed)) {
      expect(nextDueDoses(dosage, query)[0]).toBe("2027-01-04T19:00:00+00:00");
      expect(calculateTotalUnits({ dosage, ...week }).totalUnits).toBe(14);
    }
  });
  it.each(["Zorbix", "caution cream"])("keeps the unknown product %s under review", product => {
    const parsed = parseSig("Take 1 tablet in the morning. Use " + product + " at night.");
    for (const dosage of views(parsed))
      expect(() => calculateTotalUnits({ dosage, ...week })).toThrow(expect.objectContaining({ code: "timing-required" }));
  });
});

describe("A product qualifier on the measured dose", () => {
  it.each([
    ["Take 1 tablet", "for external use"],
    ["Apply 1 patch", "for external use only"],
    ["Use 1 drop", "for external use only"],
    ["Take 1 tablet", "for oral use only"],
    ["Take 1 tablet", "for hospital use only"]
  ])("preserves the product wording in %s %s", (dose, purpose) => {
    const parsed = parseSig(dose + " " + purpose + ".");
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].asNeeded).toBeUndefined();
    expect(parsed.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const dosage of views(parsed)) {
      const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(text.toLowerCase()).toContain(purpose);
      expect(text).not.toMatch(/as needed|then use/i);
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .not.toMatch(/จากนั้นใช้|ใช้เมื่อจำเป็น/);
    }
  });

  it("keeps the complete restriction on one negated action", () => {
    const source = "Do not take 1 tablet for external use only.";
    const parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses[0].instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "take" }, polarity: "negate" }
    ]);
    expect(parsed.fhir[0].doseAndRate).toBeUndefined();
    for (const dosage of views(parsed))
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toBe(source);
  });

  it("retains the first route and an independently measured eye dose", () => {
    const parsed = parseSig("Apply 1 patch for external use only. Use 2 drops in each eye daily.");
    expect(parsed.fhir.map(d => d.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1, 2]);
    expect(parsed.fhir.map(d => d.route?.text)).toEqual(["topical", "ophthalmic"]);
    expect(parsed.fhir[0].timing).toBeUndefined();
    expect(parsed.fhir[1].timing?.repeat?.frequency).toBe(1);
    expect(parsed.fhir[1].site).toBeDefined();
  });

  it("preserves an explicit need on the qualified product", () => {
    const parsed = parseSig("Apply 1 patch as needed for external use only.");
    expect(parsed.fhir[0].asNeeded).toBe(true);
    for (const dosage of views(parsed)) {
      const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/as needed/i);
      expect(text).toMatch(/for external use only/i);
    }
  });

  it("keeps the restrictor before the separate daily schedule", () => {
    const parsed = parseSig("Take 1 tablet for oral use only daily.");
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.fhir[0].timing?.repeat?.frequency).toBe(1);
    for (const dosage of views(parsed))
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/for oral use only/i);
  });

  it.each(["oral", "8 pm"])("keeps a separate measured eye dose after the %s use qualifier", qualifier => {
    const parsed = parseSig("Take 1 tablet for " + qualifier + " use 2 drops in each eye daily.");
    expect(parsed.fhir.map(d => d.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1, 2]);
    expect(parsed.fhir.map(d => d.route?.text)).toEqual(["by mouth", "ophthalmic"]);
    expect(parsed.fhir[0].additionalInstruction?.[0].text).toBe("for " + qualifier + " use");
    expect(parsed.fhir[0].asNeeded).toBeUndefined();
    expect(parsed.fhir[0].site).toBeUndefined();
    expect(parsed.fhir[0].timing).toBeUndefined();
    expect(parsed.fhir[1].site).toBeDefined();
    expect(parsed.fhir[1].timing?.repeat?.frequency).toBe(1);
    expect(parsed.fhir[1].timing?.repeat?.timeOfDay).toBeUndefined();
    for (const dosage of views(parsed)) {
      const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(text.toLowerCase()).toContain("for " + qualifier + " use");
      expect(text).toMatch(/2 drops once daily in each eye/i);
      expect(() => calculateTotalUnits({ dosage, ...query, ...week }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
      expect(nextDueDoses(dosage, query)).toHaveLength(2);
    }
  });
});

describe("A punctuated amount after a complete product purpose", () => {
  it("separates a daily tablet from the as-needed tablet", () => {
    const parsed = parseSig("Take 1 tablet as needed for 8 pm use, 2 tablets daily.");
    expect(parsed.fhir).toHaveLength(2);
    const [first, second] = parsed.fhir;
    expect(first.asNeeded).toBe(true);
    expect(first.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(first.timing).toBeUndefined();
    expect(second.asNeeded).not.toBe(true);
    expect(second.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2, unit: "tab" });
    expect(second.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    for (const dosage of views(parsed)) {
      expect(() => calculateTotalUnits({ dosage, ...query, ...week }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
      expect(nextDueDoses(dosage, query)).toHaveLength(2);
    }
  });

  it("keeps an explicit morning clock local to the second dose", () => {
    const parsed = parseSig("Take 1 tablet as needed for 8 pm use, 2 tablets at 8 am.");
    expect(parsed.fhir[0].additionalInstruction?.[0].text).toBe("for 8 pm use");
    expect(parsed.fhir[0].timing).toBeUndefined();
    expect(parsed.fhir[1].timing?.repeat?.timeOfDay).toEqual(["08:00:00"]);
  });

  it("preserves the inhalation route on the independent puffs", () => {
    const parsed = parseSig("Take 1 tablet as needed for 8 pm use, 2 puffs daily.");
    expect(parsed.fhir[0].route?.coding?.[0].code).toBe("26643006");
    expect(parsed.fhir[1].route?.coding?.[0].code).toBe("447694001");
    for (const dosage of views(parsed)) {
      const text = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      expect(text).toContain("สูดครั้งละ 2 พัฟ");
    }
  });

  it("keeps a daily maximum on the as-needed tablet", () => {
    const parsed = parseSig("Take 1 tablet as needed for 8 pm use, maximum 2 tablets per day.");
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].maxDosePerPeriod).toMatchObject([
      { numerator: { value: 2, unit: "tab" }, denominator: { value: 1, unit: "d" } }
    ]);
    expect(parsed.fhir[0].timing).toBeUndefined();
  });
});

describe("A comma before an independently measured site", () => {
  it.each([
    ["as needed for 8 pm use", "for 8 pm use", true],
    ["for oral use", "for oral use", false]
  ] as const)("keeps %s on the tablet", (purpose, label, optional) => {
    const parsed = parseSig("Take 1 tablet " + purpose + ", 2 drops in each eye daily.");
    expect(parsed.fhir).toHaveLength(2);
    const [tablet, drops] = parsed.fhir;
    expect(tablet.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
    expect(tablet.asNeeded === true).toBe(optional);
    expect(tablet.timing).toBeUndefined();
    expect(tablet.additionalInstruction?.[0].text).toBe(label);
    expect(drops.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2, unit: "drop" });
    expect(drops.asNeeded).not.toBe(true);
    expect(drops.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(drops.timing?.repeat?.timeOfDay).toBeUndefined();
    for (const dosage of views(parsed)) {
      expect(() => calculateTotalUnits({ dosage, ...query, ...week }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
      expect(nextDueDoses(dosage, query)).toHaveLength(2);
      const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(text).toContain(label + "; instill 2 drops once daily in each eye");
      expect(text.includes("orally as needed")).toBe(optional);
    }
  });

  it("keeps the explicit choice after a comma", () => {
    const parsed = parseSig("Take 1 tablet as needed for 8 pm use, or take 2 capsules daily.");
    for (const dosage of views(parsed)) {
      expect(() => calculateTotalUnits({ dosage, ...query, ...week }))
        .toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
    }
  });
});
