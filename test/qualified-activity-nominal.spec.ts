import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, FhirPeriodUnit, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages, type ParseOptions } from "../src";

const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
const week = { durationValue: 7, durationUnit: FhirPeriodUnit.Day };

function views(parsed: ReturnType<typeof parseSig>) {
  return [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)];
}

describe("A product label with a timed activity", () => {
  it("keeps an exterior dose clock separate from the clock in the product name", () => {
    const parsed = parseSig("Take 1 tablet labelled for 8 pm use at 10 am.");
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const fresh = JSON.parse(JSON.stringify(wire));
      const rows = importCanonicalCourse(fresh).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(nextDueDoses(fresh, query)).toEqual(["2027-01-04T10:00:00+00:00", "2027-01-05T10:00:00+00:00"]);
      expect(formatSig(fresh, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
        .toContain("labelled for 8 pm use");
    }
  });

  it("keeps a registered Method's product purpose separate from its own dose clock", () => {
    const options: ParseOptions = { instructionActionMap: { daub: {
      code: "daub", display: "Daub", semanticClass: "administration", procedural: false,
      acceptsAmount: true, definesDose: true,
      administrationMethod: { system: "urn:clinic:method", code: "daub" }
    } } };
    const label = "labelled for 11 pm use";
    const parsed = parseSig("Daub 1 patch " + label + " twice daily.", options);
    for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const fresh = JSON.parse(JSON.stringify(wire));
      const members = importCanonicalCourse(fresh).stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].method?.coding).toContainEqual(expect.objectContaining({ system: "urn:clinic:method", code: "daub" }));
      expect(members[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "patch" } }]);
      expect(nextDueDoses(fresh, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
      expect(formatSig(fresh, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase().split(label)).toHaveLength(2);
    }
  });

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

describe("A local cadence before a separate warning", () => {
  function warnings(source: string, head: string, code: string, following: string, warningCode?: string) {
    const parsed = parseSig(source);
    if (warningCode) {
      for (const rows of [parsed.fhir[0].additionalInstruction, parsed.fhirNext.step?.[0].component?.[0].additionalInstruction]) {
        expect(rows?.[0].coding).toContainEqual(expect.objectContaining({ code: warningCode }));
        expect(rows?.[0].text).toMatch(/daily/i);
      }
    }
    const actions = parsed.meta.canonical.clauses[0].instructionGraph!.actions;
    expect(actions).toMatchObject([
      { predicate: { lemma: head } },
      { predicate: { lemma: following }, polarity: "negate" }
    ]);
    if (head !== "withhold-administration") expect(actions[0].polarity).toBe("negate");
    expect(actions[0].args.filter(a => a.role === AdviceArgumentRole.Time))
      .toMatchObject([{ coding: { code } }]);
    expect(actions[1].args.some(a => a.role === AdviceArgumentRole.Time)).toBe(false);
    for (const dosage of views(parsed)) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage, ...query, ...week }))
        .toThrow(expect.objectContaining({ code: "missing-dose" }));
      const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/^(?:do not|avoid|withhold).+daily.+do not /i);
      expect(th).toMatch(/^(?:ห้าม|หลีกเลี่ยง|งด).+วันละ.+ห้าม/u);
    }
    return actions[0];
  }

  it("keeps patch pressure duration and frequency on the same prohibition", () => {
    const frame = warnings("Do not press the patch for 10 seconds twice daily. Do not drive.", "press", "BID", "drive");
    expect(frame.args).toContainEqual(expect.objectContaining({
      role: "duration", quantity: expect.objectContaining({ value: 10, unit: "s" })
    }));
  });

  it("keeps a daily rinse prohibition separate from a swallowing warning", () => {
    warnings("Do not rinse mouth daily. Do not swallow.", "rinse_mouth", "QD", "swallow");
  });

  it("keeps the frequency on the prohibited drink", () => {
    const frame = warnings("Do not drink alcohol daily. Do not drive.", "drink", "QD", "drive", "419822006");
    expect(frame.args).toContainEqual(expect.objectContaining({ role: "substance", conceptId: "alcohol" }));
  });

  it("keeps a daily tablet hold on the Thai withholding predicate", () => {
    const frame = warnings("งดยา 1 เม็ด วันละครั้ง ห้ามขับรถ", "withhold-administration", "QD", "drive");
    expect(frame.args).toContainEqual(expect.objectContaining({ role: "object", text: "1 เม็ด" }));
  });

  it("retains independent daily use before two prohibitions", () => {
    const parsed = parseSig("Use daily. Do not take 1 tablet. Do not drive.");
    for (const dosage of views(parsed)) {
      const due = nextDueDoses(dosage, query);
      expect(due).toHaveLength(2);
      expect(Date.parse(due[1]) - Date.parse(due[0])).toBe(86400000);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/^Use .+daily.+do not take 1 tablet.+do not drive/i);
    }
  });
});

describe("A measured prohibition beside another directive", () => {
  it.each([
    "Do not take 1 tablet daily. Do not drive.",
    "Do not take 1 tablet for 8 pm use, 2 tablets daily. Do not drive."
  ])("keeps the recurrence on the original warning in %s", source => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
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
    expect(parsed.meta.leftoverText).toBeFalsy();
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
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const dosage of views(parsed)) {
      if (total === 14) {
        const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
        expect(en).toMatch(/^Do not take 1 tablet (?:once )?daily\. Take 2 capsules orally daily in the morning\.$/);
        expect(th).toMatch(/^ห้ามรับประทาน 1 เม็ด\s*วันละครั้ง\. รับประทานครั้งละ 2 แคปซูล .*เช้า\.$/u);
      }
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
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const dosage of views(parsed)) {
      expect(calculateTotalUnits({ dosage, ...query, ...week }).totalUnits).toBe(14);
      expect(nextDueDoses(dosage, query)).toHaveLength(2);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/do not take 1 tablet for 8 pm use.+take 2 tablets/i);
    }
  });
});

describe("A local need on a prohibited measured dose", () => {
  it.each([
    "Do not take 1 tablet daily as needed. Do not drive.",
    "Do not take 1 tablet PRN. Do not drive.",
    "Do not take 1 tablet as needed for pain. Do not drive.",
    "Do not take 1 tablet as needed daily. Do not drive."
  ])("keeps the indication within the warning in %s", source => {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    const clause = parsed.meta.canonical.clauses[0];
    expect(clause.prn?.enabled).not.toBe(true);
    const [first, second] = clause.instructionGraph!.actions;
    expect(first.polarity).toBe("negate");
    expect(first.args).toContainEqual(expect.objectContaining({ role: "manner", authoredPhrase: true }));
    expect(second).toMatchObject({ predicate: { lemma: "drive" }, polarity: "negate" });
    for (const dosage of views(parsed)) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toBe(source);
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toMatch(/^ห้ามรับประทาน.+ห้ามขับรถ\.$/u);
    }
  });

  it("does not turn an independently prescribed morning dose into an optional dose", () => {
    const parsed = parseSig("Do not take 1 tablet PRN. Take 2 capsules each morning.");
    for (const dosage of views(parsed)) {
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Do not take 1 tablet PRN. Take 2 capsules orally daily in the morning.");
      expect(calculateTotalUnits({ dosage, ...query, ...week }))
        .toMatchObject({ totalUnits: 14, quantityKind: "scheduled" });
    }
  });

  it("keeps the need when it belongs to the independently prescribed dose", () => {
    const parsed = parseSig("Do not take 1 tablet. Take 2 tablets as needed.");
    for (const dosage of views(parsed)) {
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Do not take 1 tablet. Take 2 tablets orally as needed.");
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage, ...query, ...week }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
    }
  });
});

describe("A measured imperative after a warning predicate", () => {
  it.each([
    "ห้ามกิน 1 เม็ด เมื่อจำเป็น กินซ้ำ 2 เม็ดทุก 6 ชั่วโมง",
    "ห้ามกิน 1 เม็ดเมื่อจำเป็นกินซ้ำ 2 เม็ดทุก 6 ชั่วโมง",
    "Do not take 1 tablet when needed repeat 2 tablets every 6 hours"
  ])("preserves the measured Repeat beside the complete warning in %s", source => {
    const parsed = parseSig(source);
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.actions).toMatchObject([
      { polarity: "negate", predicate: { lemma: "take" } },
      { predicate: { semanticClass: "repeat" }, args: [
        { text: expect.stringMatching(/^2 (เม็ด|tablets)$/u) }, { role: "time", normalized: "Q6H" }
      ] }
    ]);
    expect(graph.relations).toContainEqual(expect.objectContaining({
      kind: "when", toActionIndex: 0, condition: expect.objectContaining({ conceptId: "needed" })
    }));
    for (const dosage of views(parsed)) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Do not take 1 tablet when needed; repeat 2 tablets every 6 hours.");
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("2 เม็ดทุก 6 ชั่วโมง");
    }
  });

  it.each([
    "ห้ามกิน 1 เม็ด เมื่อจำเป็น ห้ามกิน 2 เม็ดทุก 6 ชั่วโมง",
    "Do not take 1 tablet when needed do not take 2 capsules every 6 hours.",
    "Do not take 1 tablet if dizzy do not take 2 capsules every 6 hours."
  ])("retains both prohibitions and the second cadence in %s", source => {
    const parsed = parseSig(source);
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    expect(parsed.meta.leftoverText).toBeFalsy();
    const condition = source.includes("if dizzy") ? { kind: "if", text: "dizzy" }
      : { kind: "when", text: source.includes("จำเป็น") ? "จำเป็น" : "needed" };
    const secondUnit = source.includes("capsules") ? "cap" : "tab";
    const actions = [
      { polarity: "negate", args: [{ role: "amount", quantity: { value: 1, unit: "tab" } }] },
      { polarity: "negate", args: [
        { role: "amount", quantity: { value: 2, unit: secondUnit } }, { role: "time", normalized: "Q6H" }
      ] }
    ];
    expect(graph.actions).toMatchObject(actions);
    // Without punctuation the actual signed Actions license either local
    // attachment. Require one original condition and the same chosen Action.
    const scopes = graph.relations?.filter(relation => relation.kind === condition.kind);
    expect(scopes).toHaveLength(1);
    const owner = scopes?.[0].toActionIndex;
    expect([0, 1]).toContain(owner);
    expect(scopes?.[0].condition).toMatchObject({ text: condition.text });
    const formats = [...views(parsed), toFhirR5Dosages(parsed.fhirNext)];
    for (const dosage of formats) {
      const fresh = JSON.parse(JSON.stringify(dosage));
      const rows = importCanonicalCourse(fresh).stages.flatMap(stage => stage.administrations);
      const retained = rows.flatMap(row => row.syntax?.instructionGraph ? [row.syntax.instructionGraph] : []);
      expect(retained).toHaveLength(1);
      expect(retained[0].actions).toMatchObject(actions);
      expect(retained[0].relations?.filter(relation => relation.kind === condition.kind)).toMatchObject([
        { kind: condition.kind, toActionIndex: owner, condition: { text: condition.text } }
      ]);
      expect(rows.every(row => !row.amounts?.length && !row.schedule && !row.asNeeded)).toBe(true);
      expect(nextDueDoses(fresh, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: fresh, ...query, ...week }))
        .toThrow(expect.objectContaining({ code: "missing-dose" }));
      expect(formatSig(fresh, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/do not take 2 (tablets|capsules) every 6 hours/i);
    }
  });

  it("honors an independently registered complete predicate", () => {
    const parsed = parseSig("ห้ามกิน 1 เม็ด เมื่อจำเป็น กินซ้ำ 2 เม็ดทุก 6 ชั่วโมง", {
      instructionConceptMap: {
        "จำเป็น กินซ้ำ 2 เม็ดทุก 6 ชั่วโมง": {
          display: "full condition", code: "day-case", role: AdviceArgumentRole.Condition,
          i18n: { th: "เงื่อนไขเฉพาะ" }
        }
      }
    });
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.actions).toHaveLength(1);
    expect(graph.relations).toContainEqual(expect.objectContaining({
      toActionIndex: 0, condition: expect.objectContaining({ conceptId: "day-case" })
    }));
    for (const dosage of views(parsed)) expect(nextDueDoses(dosage, query)).toEqual([]);
  });
});

describe("A postposed condition before a new measured command", () => {
  it.each([
    "ห้ามรับประทาน 1 เม็ด เมื่อจำเป็น แล้วรับประทาน 2 แคปซูล ทุกเช้า",
    "Do not take 1 tablet when needed then take 2 capsules each morning.",
    "ห้ามรับประทาน 1 เม็ด เมื่อจำเป็น. รับประทาน 2 แคปซูล ทุกเช้า"
  ])("keeps the need on the prohibited tablet in %s", source => {
    const parsed = parseSig(source);
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.actions[0]).toMatchObject({ polarity: "negate", predicate: { lemma: "take" },
      args: [{ role: "amount", quantity: { value: 1, unit: "tab" } }] });
    expect(graph.relations).toContainEqual(expect.objectContaining({ kind: "when", toActionIndex: 0,
      condition: expect.objectContaining({ conceptId: "needed" }) }));
    expect(parsed.fhir[0].asNeeded).not.toBe(true);
    expect(parsed.fhir[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 2, unit: "cap" });
    const unrelated = () => { throw new Error("The tablet warning cannot govern a capsule"); };
    for (const dosage of views(parsed)) {
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Do not take 1 tablet when needed. Take 2 capsules orally daily in the morning.");
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ห้ามรับประทาน 1 เม็ดเมื่อจำเป็น. รับประทานครั้งละ 2 แคปซูล ทุกวัน ตอนเช้า.");
      expect(nextDueDoses(dosage, { ...query, evaluateCondition: unrelated }))
        .toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...query, ...week, evaluateCondition: unrelated }))
        .toMatchObject({ totalUnits: 14, quantityKind: "scheduled" });
    }
  });

  it("keeps the need on the capsule when it follows the marker", () => {
    const parsed = parseSig("ห้ามรับประทาน 1 เม็ด แล้วเมื่อจำเป็น รับประทาน 2 แคปซูล ทุกเช้า");
    expect(parsed.fhir[0].asNeeded).toBe(true);
    for (const dosage of views(parsed)) {
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Do not take 1 tablet. Take 2 capsules orally daily in the morning as needed.");
      expect(calculateTotalUnits({ dosage, ...query, ...week }))
        .toMatchObject({ totalUnits: 14, quantityKind: "maximum" });
    }
  });

  it.each([["1 tablet", "1 tablet"], ["1 g", "1000 mg"]])(
    "still evaluates a matching prohibited %s before %s", (amount, recipient) => {
      const parsed = parseSig("Do not take " + amount + " if dizzy then take " + recipient + " each morning.");
      for (const dosage of views(parsed)) {
        expect(nextDueDoses(dosage, { ...query, evaluateCondition: () => false })).toEqual([]);
        expect(nextDueDoses(dosage, { ...query, evaluateCondition: () => true }))
          .toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
      }
    });

  it.each([["1 tablet", "2 tablets"], ["5 mg", "2 capsules"]])(
    "does not infer allocation of %s from %s", (amount, recipient) => {
      const parsed = parseSig("Do not take " + amount + " if dizzy then take " + recipient + " each morning.");
      for (const dosage of views(parsed)) {
        expect(() => calculateTotalUnits({ dosage, ...query, ...week }))
          .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      }
    });
});

describe("Repeat after a prohibition without an affirmative dose", () => {
  it.each([
    "ห้ามรับประทาน 1 เม็ด เมื่อจำเป็น กินซ้ำทุก 6 ชั่วโมง",
    "ห้ามกิน 1 เม็ดเมื่อจำเป็นกินซ้ำทุก 6 ชั่วโมง",
    "Do not take 1 tablet when needed repeat every 6 hours."
  ])("keeps the guard on the tablet and the local interval on Repeat in %s", source => {
    const parsed = parseSig(source);
    const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
    expect(graph.actions).toMatchObject([
      { polarity: "negate", args: [{ role: "amount", quantity: { value: 1, unit: "tab" } }] },
      { predicate: { semanticClass: "repeat" }, args: [{ role: "time", normalized: "Q6H" }] }
    ]);
    expect(graph.relations).toContainEqual(expect.objectContaining({ kind: "when", toActionIndex: 0,
      condition: expect.objectContaining({ conceptId: "needed" }) }));
    expect(parsed.fhir[0].timing?.repeat).toBeUndefined();
    for (const dosage of views(parsed)) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage, ...query, ...week })).toThrowError(
        expect.objectContaining({ code: "missing-dose" }));
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Do not take 1 tablet when needed; repeat every 6 hours.");
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("เมื่อจำเป็น; ทำซ้ำทุก 6 ชั่วโมง");
    }
  });

  it("keeps a separate indication on Repeat and a warning's daily cadence local", () => {
    const parsed = parseSig("Do not take 1 tablet daily. Repeat as needed.");
    expect(parsed.meta.canonical.clauses[0].instructionGraph!.actions).toMatchObject([
      { polarity: "negate", args: [{ role: "amount" }, { role: "time", normalized: "QD" }] },
      { predicate: { semanticClass: "repeat" }, args: [{ role: "manner", text: "as needed" }] }
    ]);
    expect(parsed.fhir[0].asNeeded).not.toBe(true);
    for (const dosage of views(parsed)) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Do not take 1 tablet daily; repeat as needed.");
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ห้ามรับประทาน 1 เม็ดวันละครั้ง. ทำซ้ำเมื่อจำเป็น.");
    }
  });


  it.each([
    ["ห้ามกิน 1 เม็ด เมื่อจำเป็น กินซ้ำทุก 6 ชั่วโมง ไม่เกิน 3 ครั้ง", "up to 3 times", "ไม่เกิน 3 ครั้ง"],
    ["Do not take 1 tablet when needed then repeat every 6 hours for 3 doses.", "for 3 doses", "3 ครั้ง"],
    ["Do not take 1 tablet if dizzy. Repeat every 6 hours for 2 days.", "for 2 days", "2 วัน"]
  ])("keeps the whole bound after the local recurrence in %s", (source, english, thai) => {
    const parsed = parseSig(source);
    const repeat = parsed.meta.canonical.clauses[0].instructionGraph!.actions[1];
    expect(repeat.predicate.semanticClass).toBe("repeat");
    expect(repeat.args[0]).toMatchObject({ role: "time", normalized: "Q6H" });
    expect(repeat.args).toHaveLength(2);
    for (const dosage of views(parsed)) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain(english);
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain(thai);
    }
  });

  it.each([
    { source: "ห้ามกิน 1 เม็ด เมื่อจำเป็น แล้วกินซ้ำทุก 6 ชั่วโมง ไม่เกิน 3 ครั้ง.", unit: "tab", comparator: "<=" },
    { source: "Do not take 1 clinicdose when needed then repeat every 6 hours for 3 doses.",
      unit: "mL", options: { unitMap: { clinicdose: "mL" } } as ParseOptions }
  ])("retains a bare finite Then as non-executable after the authored warning in $source",
    ({ source, options, unit, comparator }) => {
      const parsed = parseSig(source, options);
      expect(parsed.meta.leftoverText).toBeUndefined();
      const rebuilt = structuredClone(toFhirR5Dosages(parsed.fhirNext));
      for (const dosage of [...views(parsed), rebuilt]) {
        const course = importCanonicalCourse(dosage);
        expect(course.stages).toHaveLength(1);
        expect(course.stages[0].administrations).toHaveLength(1);
        const [administration] = course.stages[0].administrations;
        expect(administration.amounts?.length ?? 0).toBe(0);
        const graph = administration.syntax?.instructionGraph;
        expect(graph?.actions).toHaveLength(2);
        expect(graph?.actions[0]).toMatchObject({
          polarity: "negate", args: [{ role: "amount", quantity: { value: 1, unit } }]
        });
        expect(graph?.actions[1]).toMatchObject({
          predicate: { semanticClass: "repeat" },
          args: [{ role: "time", normalized: "Q6H" },
            { role: "time", quantity: { value: 3, ...(comparator ? { comparator } : {}) } }]
        });
        expect(graph?.relations).toContainEqual(expect.objectContaining({
          kind: "when", toActionIndex: 0, condition: expect.objectContaining({ conceptId: "needed" })
        }));
        expect(nextDueDoses(dosage, query)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage, ...query, ...week }))
          .toThrowError(expect.objectContaining({ code: "missing-dose" }));
      }
    });

  it("does not move Repeat's indication onto the following capsules", () => {
    const parsed = parseSig("Do not take 1 tablet daily. Repeat as needed. Take 2 capsules every morning.");
    for (const dosage of views(parsed)) {
      expect(nextDueDoses(dosage, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...query, ...week }))
        .toMatchObject({ totalUnits: 14, unit: "cap", quantityKind: "scheduled" });
    }
  });

  it.each([
    ["Take 1 tablet now then repeat every 6 hours.", "scheduled"],
    ["กิน 1 เม็ดทันที แล้วกินซ้ำทุก 6 ชั่วโมง", "scheduled"],
    ["Take 1 tablet when needed repeat every 6 hours.", "maximum"],
    ["รับประทาน 1 เม็ด เมื่อจำเป็น กินซ้ำทุก 6 ชั่วโมง", "maximum"]
  ])("keeps a real repeat on its affirmative administration in %s", (source, quantityKind) => {
    const parsed = parseSig(source);
    for (const dosage of views(parsed)) {
      expect(nextDueDoses(dosage, query)).toEqual(["2027-01-04T00:00:00+00:00", "2027-01-04T06:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...query, ...week })).toMatchObject({ totalUnits: 28, unit: "tab", quantityKind });
    }
  });
});

describe("A final delimiter after an inherited bare Repeat", () => {
  it.each([
    "Take 1 tablet now then repeat every 6 hours",
    "Take 1 tablet now, repeat every 6 hours",
    "กิน 1 เม็ดทันที แล้วกินซ้ำทุก 6 ชั่วโมง"
  ])("keeps the original immediate dose and its repeat with either terminal form in %s", source => {
    for (const suffix of ["", "."]) {
      const parsed = parseSig(source + suffix);
      expect(parsed.meta.leftoverText).toBeUndefined();
      for (const dosage of [...views(parsed), structuredClone(toFhirR5Dosages(parsed.fhirNext))]) {
        const { stages } = importCanonicalCourse(dosage);
        expect(stages.flatMap(stage => stage.administrations).map(a => a.amounts?.[0]?.quantity))
          .toMatchObject([{ value: 1, unit: "tab" }, { value: 1, unit: "tab" }]);
        expect(nextDueDoses(dosage, query)).toEqual(["2027-01-04T00:00:00+00:00", "2027-01-04T06:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage, ...query, ...week }))
          .toMatchObject({ totalUnits: 28, unit: "tab", quantityKind: "scheduled" });
      }
    }
  });
});

describe("Procedural nominal under Repeat", () => {
  it("keeps the rinse and its own interval after a prohibition", () => {
    const parsed = parseSig("Do not take 1 tablet. Repeat the rinse every 6 hours.");
    expect(parsed.meta.canonical.clauses[0].instructionGraph!.actions).toMatchObject([
      { polarity: "negate", args: [{ role: "amount", quantity: { value: 1, unit: "tab" } }] },
      { predicate: { semanticClass: "repeat" }, args: [
        { role: "object", text: "the rinse" }, { role: "time", normalized: "Q6H" }
      ] }
    ]);
    for (const dosage of views(parsed)) {
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage, ...query, ...week })).toThrowError(
        expect.objectContaining({ code: "missing-dose" }));
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Do not take 1 tablet; repeat the rinse every 6 hours.");
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("ห้ามรับประทาน 1 เม็ด; ทำซ้ำการล้างทุก 6 ชั่วโมง.");
    }
  });

  it.each([
    "ห้ามกิน 1 เม็ด แล้วทำซ้ำการล้างทุก 6 ชั่วโมง",
    "Do not take 1 tablet. Repeat the rinse with water every 6 hours."
  ])("keeps a named task and any accompanying substance together in %s", source => {
    const parsed = parseSig(source);
    const action = parsed.meta.canonical.clauses[0].instructionGraph!.actions[1];
    expect(action.predicate.semanticClass).toBe("repeat");
    expect(action.args).toMatchObject(source.startsWith("Do") ? [
      { role: "object", text: "the rinse" }, { role: "time", normalized: "Q6H" },
      { role: "substance", conceptId: "water" }
    ] : [{ role: "activity", conceptId: "washing" }, { role: "time", normalized: "Q6H" }]);
    for (const dosage of views(parsed)) expect(nextDueDoses(dosage, query)).toEqual([]);
  });

  it.each([
    ["Take 1 tablet now. Repeat the rinse every 6 hours.", 1],
    ["Take 1 tablet daily. Repeat the rinse every 6 hours.", 7],
    ["Do not take 1 tablet. Repeat the rinse every 6 hours. Take 2 capsules daily.", 14],
    ["Repeat rinse 10 mL twice daily.", 140]
  ] as const)("keeps the actual medication quantity and schedule in %s", (source, amount) => {
    const parsed = parseSig(source);
    for (const dosage of views(parsed)) {
      expect(calculateTotalUnits({ dosage, ...query, ...week }).totalUnits).toBe(amount);
      expect(nextDueDoses(dosage, query)).toHaveLength(amount === 1 ? 1 : query.limit);
    }
  });

  it("preserves a caller's own object and its translation", () => {
    const parsed = parseSig("Repeat the rinse every 6 hours.", { instructionConceptMap: {
      "the rinse": { code: "rx1", display: "Prescribed rinse", role: AdviceArgumentRole.Object,
        i18n: { th: "น้ำยาตามแพทย์สั่ง" } }
    } });
    const repeat=parsed.meta.canonical.clauses.flatMap(c=>c.instructionGraph?.actions??[]).find(f=>f.predicate.semanticClass==="repeat");
    expect(repeat?.args).toEqual(expect.arrayContaining([
      expect.objectContaining({role:"object",conceptId:"rx1"}),
      expect.objectContaining({role:"time",quantity:{value:6,unit:"h"}})
    ]));
    for (const dosage of views(parsed)) {
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("น้ำยาตามแพทย์สั่งทุก 6 ชั่วโมง");
      expect(nextDueDoses(dosage, query)).toEqual([]);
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
  it("keeps each registered precaution with its own preceding measured instruction", () => {
    const parsed = parseSig("Take 1 tablet at 8 am. Use caution at 9 pm. " +
      "Take 2 tablets at 10 am. Use caution at 10 pm.");
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const dosage of views(parsed)) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.amounts?.[0]?.quantity.value)).toEqual([1, 2]);
      expect(rows.map(row => row.syntax?.instructionGraph?.actions[0].args[1]?.normalized))
        .toEqual(["21:00:00", "22:00:00"]);
      expect(nextDueDoses(dosage, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T10:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...week }).totalUnits).toBe(21);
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

describe("Independent amounts beside a completed product purpose", () => {
  const pair = "Take 1 tablet for 8 pm use 2 drops in each eye daily.";
  it.each([
    { suffix: pair, units: ["tab", "drop", "tab", "drop"], hours: ["09", "09"] },
    { suffix: "Take 3 capsules at 20:00.", units: ["tab", "drop", "cap"], hours: ["09", "20"] }
  ])("keeps every original recipient and only actual scheduled times before $suffix", ({ suffix, units, hours }) => {
    const parsed = parseSig(pair + " " + suffix);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const raw of [...views(parsed), toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const fresh = JSON.parse(JSON.stringify(raw));
      const rows = importCanonicalCourse(fresh).stages[0].administrations;
      expect(rows.map(row => row.amounts?.[0].quantity.unit)).toEqual(units);
      for (const row of rows) {
        const amount = row.amounts![0].quantity;
        if (amount.unit === "tab") {
          expect(amount.value).toBe(1);
          expect(row.additionalInstructions?.[0].text).toBe("for 8 pm use");
          expect(row.timing).toBeUndefined();
        } else {
          expect(amount.value).toBe(amount.unit === "drop" ? 2 : 3);
          expect(row.additionalInstructions).toBeUndefined();
        }
      }
      expect(nextDueDoses(fresh, query)).toEqual(hours.map(hour => "2027-01-04T" + hour + ":00:00+00:00"));
      expect(() => calculateTotalUnits({ dosage: fresh, ...query, ...week }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
    }
  });
});

describe("A punctuated amount after a complete product purpose", () => {
  it("preserves a provider-selected reason without making the other amount optional", () => {
    const purpose = "evening use";
    const source = "Take 1 tablet as needed for evening use, inhale 2 puffs daily.";
    for (const registered of [false, true]) {
      const parsed = parseSig(source, registered ? { prnReasonMap: { [purpose]: {
        text: purpose, coding: { system: "urn:clinic", code: "RX9", display: "Registered indication" }
      } } } : undefined);
      expect(parsed.meta.leftoverText).toBeUndefined();
      for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
        const fresh = JSON.parse(JSON.stringify(wire));
        const rows = importCanonicalCourse(fresh).stages[0].administrations;
        expect(rows.map(row => row.amounts?.[0].quantity.value)).toEqual([1, 2]);
        expect(rows[0].asNeeded).toBe(true);
        expect(rows[0].syntax?.prn?.reasons?.[0]?.coding?.code).toBe(registered ? "RX9" : undefined);
        expect(rows[1].asNeeded).not.toBe(true);
        expect(rows[1].syntax?.prn?.reasons).toBeUndefined();
        expect(nextDueDoses(fresh, query)).toEqual(["2027-01-04T09:00:00+00:00", "2027-01-05T09:00:00+00:00"]);
      }
    }
  });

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
