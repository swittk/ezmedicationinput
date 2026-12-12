import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdvicePolarity, AdviceRelation, FhirPeriodUnit, calculateTotalUnits, evaluateMedicationCondition,
  formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const views = (parsed: ReturnType<typeof parseSig>) => [
  parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)
];
const query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
  eventClock: { CM: "08:00", CV: "18:00", HS: "22:00" },
  frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] } }
};

describe("complete clinical owners after measured and selected nominals", () => {
  it.each([
    { tail: ", then do not swallow the rinse.", negative: true },
    { tail: ", if bleeding continues call your doctor.", negative: false },
    { tail: ", then call your doctor if bleeding continues.", negative: false }
  ])("retains the rinse indication before $tail", ({ tail, negative }) => {
    const source = "Rinse 10 mL twice daily for 30 seconds when pain starts" + tail;
    const parsed = parseSig(source);
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], graph = member.syntax!.instructionGraph!;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.asNeeded).toBe(true);
      expect(member.predicate).toBeUndefined();
      expect(member.syntax?.prn?.reason).toMatchObject({ triggerPhase: "onset", coding: { code: "22253000" } });
      expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" }
      }));
      expect(graph.relations?.some(relation => relation.kind === AdviceRelation.When)).toBe(false);
      if (negative) {
        expect(graph.actions).toContainEqual(expect.objectContaining({
          predicate: expect.objectContaining({ lemma: "swallow" }), polarity: AdvicePolarity.Negate
        }));
      } else {
        expect(graph.relations).toContainEqual(expect.objectContaining({
          kind: AdviceRelation.If, condition: expect.objectContaining({ text: "bleeding continues" })
        }));
      }
      expect(nextDueDoses(input, query)).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 40, unit: "mL", quantityKind: "maximum" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("pain");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("at onset of pain");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toMatch(/เมื่อเริ่ม(?:มี)?(?:อาการ)?ปวด/u);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).not.toContain("when pain starts");
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it.each(["", "immediately "])("keeps Without polarity with the selected modifier '%s'", modifier => {
    const source = "Use the mouthwash without " + modifier + "rinsing with water";
    const parsed = parseSig(source);
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const actions = course.stages.flatMap(stage => stage.administrations)
        .flatMap(member => member.syntax?.instructionGraph?.actions ?? []);
      const rinse = actions.find(action => action.predicate.lemma === "rinse");
      expect(rinse?.polarity).toBe(AdvicePolarity.Negate);
      expect(rinse?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Substance, text: "water" }));
      if (modifier) expect(rinse?.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Time, conceptId: "immediacy"
      }));
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("ห้ามล้าง");
      if (modifier) expect(th).toContain("ทันที");
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it.each([
    { target: "at least 45 minutes", held: 60 },
    { target: "at most 45 minutes", held: 30 },
    { target: "1 hour", held: 60 }
  ])("applies $target to only the matching existing event choice", ({ target, held }) => {
    const source = "Take 1 tablet 30 minutes or 1 hour before breakfast. If dizzy, hold the dose " + target + " before breakfast.";
    const parsed = parseSig(source);
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([30, 60]);
      for (const member of members) {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const offset = member.schedule!.recurrence!.offset!, choice = member.choice!;
        if (offset === held) expect(member.predicate).toMatchObject({
          kind: "not", condition: { kind: "state", name: "dizzy", expected: true }
        });
        else expect(member.predicate).toBeUndefined();
        for (const dizzy of [false, true]) {
          const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId },
            evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
              evaluateMedicationCondition(condition, { dizzy }) };
          const omitted = dizzy && offset === held, clock = offset === 30 ? "07:30" : "07:00";
          expect(nextDueDoses(input, options)).toEqual(omitted ? [] :
            ["01", "02", "03", "04"].map(day => "2027-01-" + day + "T" + clock + ":00+00:00"));
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
            .toMatchObject({ totalUnits: omitted ? 0 : 2, unit: "tab" });
        }
      }
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        const prefix = locale === "en" ? "Choose one: " : "เลือกอย่างใดอย่างหนึ่ง: ";
        expect(text.split(prefix)).toHaveLength(2);
        const alternatives = text.split(prefix)[1].split(locale === "en" ? /\s+or\s+/iu : /\s+หรือ\s+/u);
        expect(alternatives).toHaveLength(2);
        expect(alternatives[0]).toMatch(locale === "en"
          ? /(?<![\d.])30\s+minutes?\s+before breakfast\b/iu : /ก่อนอาหารเช้า\s*30\s*นาที(?!\s*\d)/u);
        expect(alternatives[1]).toMatch(locale === "en"
          ? /(?<![\d.])(?:1\s+hour|60\s+minutes?)\s+before breakfast\b/iu
          : /ก่อนอาหารเช้า\s*(?:1\s*ชั่วโมง|60\s*นาที)(?!\s*\d)/u);
        for (const [index, option] of alternatives.entries()) {
          const dizzy = locale === "en" ? /\bdizz(?:y|iness)\b/iu : /เวียนศีรษะ/u;
          const hold = locale === "en" ? /\bhold\b/iu : /งด/u;
          if ((index ? 60 : 30) === held) {
            expect(option).toMatch(dizzy);
            expect(option).toMatch(hold);
          } else {
            expect(option).not.toMatch(dizzy);
            expect(option).not.toMatch(hold);
          }
        }
      }
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it("binds a later both hold across an existing event choice and evening dose", () => {
    const source = "Take 1 tablet 30 minutes or 1 hour before breakfast; hold the dose 30 minutes before breakfast if dizzy; take 2 tablets at bedtime and hold both doses if nausea";
    const parsed = parseSig(source);
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0].quantity)).toMatchObject([
        { value: 1, unit: "tab" }, { value: 1, unit: "tab" }, { value: 2, unit: "tab" }
      ]);
      expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([30, 60, undefined]);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["ACM"], ["HS"]]);
      expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
      expect(members[2].choice).toBeUndefined();
      for (const member of members) {
        expect(member.predicate).toBeDefined();
        expect(evaluateMedicationCondition(member.predicate!, { dizzy: false, nausea: true })).toBe(false);
      }
      for (const member of members.slice(0, 2)) for (const state of [
        { nausea: true, dizzy: false }, { nausea: false, dizzy: false }, { nausea: false, dizzy: true },
        { nausea: true, dizzy: true }
      ]) {
        const choice = member.choice!, offset = member.schedule!.recurrence!.offset!;
        const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, state) };
        const omitMorning = state.dizzy && offset === 30;
        const clock = offset === 30 ? "07:30" : "07:00";
        const expected = state.nausea ? [] : omitMorning
          ? ["01", "02", "03", "04"].map(day => "2027-01-" + day + "T22:00:00+00:00")
          : ["01", "02"].flatMap(day => ["2027-01-" + day + "T" + clock + ":00+00:00", "2027-01-" + day + "T22:00:00+00:00"]);
        expect(nextDueDoses(input, options)).toEqual(expected);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: state.nausea ? 0 : omitMorning ? 2 : 3, unit: "tab" });
      }
      for (const locale of ["en", "th"]) expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).not.toBe("");
      // FULL625273 B13: one explicit both-dose exception or complete local exceptions.
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        const clauses = text.split(/[.;\n]+/u).filter(Boolean);
        const nausea = locale === "en" ? /\bnausea\b/iu : /คลื่นไส้/u;
        const exception = locale === "en" ? /\b(?:unless|not|hold|omit|skip)\b/iu : /เว้นแต่|งด|ห้าม|ไม่/u;
        const breakfast = clauses.filter(clause => (locale === "en" ? /\bbreakfast\b/iu : /อาหารเช้า/u).test(clause));
        const bedtime = clauses.filter(clause => (locale === "en" ? /\bbedtime\b/iu : /ก่อนนอน/u).test(clause));
        const nauseaTriggersHold = locale === "en"
          ? /\b(?:if|when)\s+(?:you\s+(?:have|feel)\s+)?nausea(?:\s+is\s+present)?\s*(?=$|,\s*(?:hold|omit|skip)\b)/iu
          : /(?:หาก|ถ้า|เมื่อ)\s*(?:มี(?:อาการ)?)?\s*คลื่นไส้\s*(?=$|,?\s*(?:งด|ห้าม))/u;
        expect(locale === "en" ? "Hold both doses when nausea is present" : "งดทั้งสองมื้อเมื่อมีอาการคลื่นไส้")
          .toMatch(nauseaTriggersHold);
        expect(locale === "en" ? "Hold both doses when nausea resolves" : "งดทั้งสองมื้อเมื่อคลื่นไส้หายแล้ว")
          .not.toMatch(nauseaTriggersHold);
        const shared = clauses.some(clause => nauseaTriggersHold.test(clause) &&
          (locale === "en" ? /\b(?:hold|omit|skip)\s+both\s+doses\b/iu : /(?:งด|ห้าม)[^.;\n]*ทั้ง(?:สอง|2)/u).test(clause));
        expect(breakfast.length).toBeGreaterThan(0);
        expect(bedtime.length).toBeGreaterThan(0);
        expect(bedtime.some(clause => (locale === "en" ? /(?<![\d.])2\s+tablets?\b/iu : /(?<![\d.])2\s*เม็ด/u).test(clause))).toBe(true);
        expect(shared || [...breakfast, ...bedtime].every(clause => nausea.test(clause) && exception.test(clause))).toBe(true);
        // An affirmative hold must never turn into an instruction not to hold.
        const negatedHold = locale === "en"
          ? /\b(?:do\s+not|don't|must\s+not|never)\s+(?:hold|omit|skip)\b/iu
          : /(?:อย่า|ห้าม|ไม่ต้อง|ไม่ควร)\s*งด/u;
        expect(clauses.some(clause => nausea.test(clause) && negatedHold.test(clause))).toBe(false);
        const affirmativeShared = clauses.some(clause => nauseaTriggersHold.test(clause) &&
          !negatedHold.test(clause) && (locale === "en"
            ? /\b(?:hold|omit|skip)\s+both\s+doses\b/iu
            : /(?:งด|ห้ามรับประทาน)[^.;\n]*ทั้ง(?:สอง|2)/u).test(clause));
        const positiveNauseaException = locale === "en"
          ? /\bunless\s+(?:you\s+(?:have|experience)\s+)?\(?\s*nausea\s*\)?\s*(?=[,.;]|$)/iu
          : /เว้นแต่\s*(?:มี(?:อาการ)?\s*)?\(?\s*คลื่นไส้\s*\)?\s*(?=[,.;]|$)/u;
        const nauseaAbsentAdmission = locale === "en"
          ? /\bonly\s+if\s+(?:not\s*\(\s*dizziness\s*\)\s+and\s+)?not\s*\(\s*nausea\s*\)/iu
          : /เฉพาะเมื่อ\s*(?:ไม่\s*\(\s*เวียนศีรษะ\s*\)\s*และ\s*)?ไม่\s*\(\s*คลื่นไส้\s*\)/u;
        // Separate each admission even when R5 joins bedtime with a comma.
        const admissions = text.split(locale === "en" ? /\bTake\b/iu : /รับประทาน(?:ครั้งละ)?/u).slice(1);
        expect(affirmativeShared || admissions.length === 3 && admissions.every(admission =>
          positiveNauseaException.test(admission) || nauseaAbsentAdmission.test(admission))).toBe(true);
      }
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it("retains an unsupported measured range as complete advice without widening the hold", () => {
    const source = "Take 1 tablet 15 minutes or 45 minutes before breakfast. Hold the dose 30 to 60 minutes before breakfast if dizzy.";
    const parsed = parseSig(source);
    for (const input of views(parsed)) {
      const course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([15, 45]);
      expect(members.every(member => member.predicate === undefined)).toBe(true);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/30(?:-|–| to )60 minutes/);
      expect(course.instruction).toBe(source);
    }
  });

  it("keeps the successor dose outside the preceding event choice", () => {
    const source = "Take 1 tablet at breakfast or after dialysis, then 2 tablets at bedtime";
    const parsed = parseSig(source);
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      const alternatives = course.stages[0].administrations, successor = course.stages[1].administrations;
      expect(alternatives).toHaveLength(2);
      expect(alternatives.map(member => member.amounts?.[0].quantity)).toMatchObject([
        { value: 1, unit: "tab" }, { value: 1, unit: "tab" }
      ]);
      expect(alternatives[0].choice?.groupId).toBe(alternatives[1].choice?.groupId);
      expect(alternatives[0].schedule?.recurrence?.anchors).toEqual(["CM"]);
      expect(alternatives[1].schedule?.recurrence?.activityTiming).toContainEqual(expect.objectContaining({
        relation: "after", activity: expect.objectContaining({ coding: expect.objectContaining({ code: "108241001" }) })
      }));
      expect(successor).toHaveLength(1);
      expect(successor[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(successor[0].choice).toBeUndefined();
      expect(successor[0].schedule?.recurrence?.anchors).toEqual(["HS"]);
      expect(successor[0].schedule?.recurrence?.activityTiming).toBeUndefined();
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it.each(["20 นาฬิกา", "20:00"])("keeps the independent Thai dose at %s", clock => {
    const source = "รับประทาน 1 เม็ด วันละครั้ง. รับประทาน 2 เม็ด " + clock;
    const parsed = parseSig(source, { locale: "th" });
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(members[1].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(members[1].schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
      expect(members[1].schedule?.recurrence?.frequency).toBeUndefined();
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 6, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it.each(["as needed for nausea ", ""])("keeps both measured alternatives after '%s'", indication => {
    const source = "Take 1 tablet " + indication + "30 minutes or 1 hour before breakfast", parsed = parseSig(source);
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([30, 60]);
      for (const member of members) {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.schedule?.recurrence?.anchors).toEqual(["ACM"]);
        if (indication) {
          expect(member.asNeeded).toBe(true);
          expect(member.syntax?.prn?.reason).toMatchObject({ text: "nausea", coding: { code: "422587007" } });
        } else expect(member.asNeeded).toBeFalsy();
      }
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it.each(["เฉพาะ", "only"])("retains the selected eye and focus modifier '%s'", focus => {
    const source = "Apply to the left eye " + focus, parsed = parseSig(source);
    expect(parsed.meta.canonical.clauses[0].site?.range).toEqual({ start: 13, end: source.length });
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const [member] = course.stages[0].administrations;
      expect(member.target?.coding).toContainEqual(expect.objectContaining({ code: "1290031003" }));
      expect(member.amounts).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/left eye only/);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ตาซ้าย");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toMatch(/เฉพาะ(?:บริเวณ)?ตาซ้าย|ตาซ้าย(?:เท่านั้น|เฉพาะ)/u);
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it("retains a shared qualified meal choice as one complete authored instruction", () => {
    const source = "Take 1 tablet 30 minutes or 1 hour before breakfast and dinner with milk";
    const parsed = parseSig(source, { instructionConceptMap: {
      "dinner with milk": { code: "dinner-with-milk", display: "dinner with milk", role: AdviceArgumentRole.MealState }
    } });
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(members[0].schedule).toBeUndefined();
      expect(members[0].choice).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("30 minutes or 1 hour before breakfast and dinner with milk");
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });
});

import * as review628034 from "../src";

describe("Selected amount and header translation coverage", () => {
  const api = review628034;
  const th = { locale: "th", realizationMode: "normalized" } as const;
  const en = { locale: "en-GB", realizationMode: "normalized" } as const;

  it("INC6289986121 I02", () => {
    const english = "Ordered for the loading dose only";
    const thai = "ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น";
    const loading = api.withPrimitiveTranslation(undefined, "en-GB", english);
    const translated = api.withPrimitiveTranslation(loading, "th", thai);
    const plain = api.withPrimitiveTranslation(undefined, "en-GB", "Ordered");
    const standard = { system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "ordered" };
    for (const [_display, missing, qualified] of [
      [loading, true, true], [translated, false, true], [plain, false, false]
    ] as const) {
      const local = { system: "urn:clinic:amount-role", code: "ordered", _display };
      const orders = [[standard, local], [local, standard]];
      if (qualified) orders.push([local]);
      for (const coding of orders) {
        const wire: review628034.FhirR6DosageInstruction = fresh({ step: [{ component: [{
          doseAndRate: [{ type: { coding }, rateQuantity: { value: 25, unit: "mL/h" } }]
        }] }] });
        const original = structuredClone(wire);
        for (const input of [wire, importCanonicalCourse(wire), fresh(toFhirR5Dosages(wire))]) {
          const before = structuredClone(input);
          const amount = importCanonicalCourse(input).stages[0].administrations[0].amounts![0];
          expect(amount.rate).toMatchObject({ value: 25, unit: "mL/h" });
          expect(amount.role?.coding).toEqual(coding);
          const englishLabel = formatSig(input, "long", en), thaiLabel = formatSig(input, "long", th);
          expect(englishLabel).toMatch(/25\s*mL\/h/u);
          if (qualified) expect(englishLabel).toContain(english);
          if (qualified && !missing) expect(thaiLabel).toContain(thai);
          expect(api.hasUntranslatedText(input, "en-GB")).toBe(false);
          expect(api.hasUntranslatedText(input, "th")).toBe(missing);
          expect(input).toStrictEqual(before);
        }
        expect(wire).toStrictEqual(original);
      }
    }
  });

  it("INC6289986121 I03", () => {
    const header = "Apply a thin layer", thickness = "ทาบาง ๆ", site = "ทาบริเวณแก้มซ้าย";
    const component = { text: header, _text: api.withPrimitiveTranslation(undefined, "th", site) };
    for (const translated of [false, true]) {
      const wire: review628034.FhirR6DosageInstruction = fresh({
        renderedInstruction: header,
        ...(translated ? { _renderedInstruction: api.withPrimitiveTranslation(undefined, "th", thickness) } : {}),
        step: [{ component: [component] }]
      });
      const original = structuredClone(wire);
      for (const input of [wire, importCanonicalCourse(wire), fresh(toFhirR5Dosages(wire))]) {
        const before = structuredClone(input);
        for (const style of ["short", "long"] as const) {
          const text = formatSig(input, style, th);
          expect(text.split(translated ? thickness : header)).toHaveLength(2);
          expect(text.split(site)).toHaveLength(2);
          if (translated) expect(text).not.toContain(header);
        }
        expect(api.hasUntranslatedText(input, "th")).toBe(!translated);
        expect(input).toStrictEqual(before);
      }
      expect(wire).toStrictEqual(original);
    }
    // The same single R5 row has no separately authored header.
    const row = fresh([component]), native = importCanonicalCourse(row);
    const projected = api.projectCanonicalCourse(native);
    for (const input of [row, native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const before = structuredClone(input);
      expect(formatSig(input, "long", th)).toBe(site);
      expect(api.hasUntranslatedText(input, "th")).toBe(false);
      expect(input).toStrictEqual(before);
    }
  });
});
