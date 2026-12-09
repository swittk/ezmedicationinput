import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdvicePolarity, AdviceRelation, calculateTotalUnits, evaluateMedicationCondition,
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
        const call = graph.actions.findIndex(action => action.predicate.lemma === "call");
        expect(call).toBeGreaterThanOrEqual(0);
        expect(graph.relations).toContainEqual(expect.objectContaining({
          kind: AdviceRelation.If, toActionIndex: call,
          condition: expect.objectContaining({ text: "bleeding continues" })
        }));
      }
      expect(nextDueDoses(input, query)).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
        "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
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
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }))
            .toMatchObject({ totalUnits: omitted ? 0 : 2, unit: "tab" });
        }
      }
      for (const locale of ["en", "th"]) expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).not.toBe("");
      // FULL625273 B14: the hold must qualify the selected complete meal option.
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        const prefix = locale === "en" ? "Choose one: " : "เลือกอย่างใดอย่างหนึ่ง: ";
        expect(text.split(prefix)).toHaveLength(2);
        const alternatives = text.split(prefix)[1].split(locale === "en" ? /\s+or\s+/iu : /\s+หรือ\s+/u);
        expect(alternatives).toHaveLength(2);
        expect(alternatives[0]).toMatch(locale === "en" ? /30\s+minutes?\b/iu : /30\s*นาที/u);
        expect(alternatives[1]).toMatch(locale === "en" ? /(?:1\s+hour|60\s+minutes?)\b/iu : /(?:1\s*ชั่วโมง|60\s*นาที)/u);
        for (const [index, option] of alternatives.entries()) {
          const dizziness = locale === "en" ? /\bdizz(?:y|iness)\b/iu : /เวียนศีรษะ/u;
          if ((index ? 60 : 30) === held) {
            expect(option).toMatch(dizziness);
            expect(option).toMatch(locale === "en" ? /\b(?:unless|hold|omit|skip)\b|only if\s+not/iu : /เว้นแต่|งด|ห้าม|เฉพาะเมื่อไม่/u);
            expect(option).toMatch(locale === "en"
              ? /\b(?:(?:hold|omit|skip)\b[^.;\n]*\b(?:if|when)\b|(?:take|use)\b[^.;\n]*(?:\bunless\b|only if\s+not))[^.;\n]*\bdizz(?:y|iness)\b/iu
              : /(?:(?:งด|ห้าม|อย่า|ไม่)รับประทาน[^.;\n]*(?:ถ้า|หาก|เมื่อ)|รับประทาน[^.;\n]*(?:เว้นแต่|เฉพาะเมื่อไม่))[^.;\n]*เวียนศีรษะ/u);
            expect(option).not.toMatch(locale === "en"
              ? /\b(?:hold|omit|skip)\b[^.;\n]*\bunless\b[^.;\n]*\bdizz(?:y|iness)\b/iu
              : /(?:งด|ห้าม|อย่า|ไม่)รับประทาน[^.;\n]*เว้นแต่[^.;\n]*เวียนศีรษะ/u);
          } else expect(option).not.toMatch(dizziness);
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
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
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
          ? /\b(?:if|when)\s+(?:you\s+(?:have|feel)\s+)?nausea\b/iu
          : /(?:หาก|ถ้า|เมื่อ)\s*(?:มี(?:อาการ)?)?\s*คลื่นไส้/u;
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
        const localException = locale === "en"
          ? /\bunless\b|only\s+if\s+not/iu : /เว้นแต่|เฉพาะเมื่อ\s*ไม่/u;
        expect(affirmativeShared || [...breakfast, ...bedtime].every(clause =>
          nausea.test(clause) && localException.test(clause))).toBe(true);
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
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/hold[^.]*30(?:-|–| to )60 minutes before breakfast if dizzy/iu);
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
      expect(alternatives[0].choice).toBeDefined();
      expect(alternatives[1].choice).toBeDefined();
      expect(alternatives[0].choice?.groupId).toBe(alternatives[1].choice?.groupId);
      expect(alternatives[0].choice?.branchId).not.toBe(alternatives[1].choice?.branchId);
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
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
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
      expect(members).toHaveLength(2);
      expect(members.every(member => member.choice !== undefined)).toBe(true);
      expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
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


import { FhirPeriodUnit } from "../src";

describe("FULL621511 actual pairs after exclusive timing projection", () => {
  it("keeps a later both-doses hold unresolved for one position per exclusive option", () => {
    const source = "Take 1 tablet before or after breakfast. Hold the before-breakfast dose if dizzy. Hold both doses if nauseated.";
    const parsed = parseSig(source), saved = structuredClone(parsed);
    // The later authored warning is opaque, so no typed target warning is
    // invented. Its complete wording and lack of suppression are asserted below.
    for (const input of views(parsed)) {
      const before = structuredClone(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCM"]]);
      expect(members[0].predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy" } });
      expect(members[1].predicate).toBeUndefined();
      expect(members.every(member => member.amounts?.[0].quantity?.value === 1)).toBe(true);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/hold both doses[^.]*if[^.]*nauseated/iu);
      for (const member of members) {
        const choice = member.choice!;
        expect(choice).toBeDefined();
        const options = { ...query, limit: 2, alternativeChoices: { [choice.groupId]: choice.branchId },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { dizzy: false, nauseated: true }) };
        expect(nextDueDoses(input, options)).toHaveLength(2);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 1, unit: "tab" });
      }
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });
});


describe("FULL621511 actual targets after registered calendar partition", () => {
  it("keeps one selected position distinct from two exclusive calendar rows", () => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast. " +
      "Skip the after-breakfast dose on Mondays. Hold both doses on Fridays.";
    const parsed = parseSig(source), saved = structuredClone(parsed);
    expect(parsed.warnings).toContain("Unresolved medication-condition target: confirm which administration the instruction refers to.");
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCM"]]);
      expect(members.map(member => member.schedule?.recurrence?.offset)).toEqual([30, 60]);
      expect(members.map(member => member.schedule?.recurrence?.dayOfWeek)).toEqual([
        undefined, ["tue", "wed", "thu", "fri", "sat", "sun"]
      ]);
      expect(members.every(member => member.predicate === undefined)).toBe(true);
      for (const [index, member] of members.entries()) {
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const choice = member.choice!, total = index === 0 ? 7 : 6;
        const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC",
          eventClock: { CM: "08:00" }, limit: total,
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        const expected = [1, 2, 3, 4, 5, 6, 7].filter(day => index === 0 || day !== 4)
          .map(day => `2027-01-0${day}T${index === 0 ? "07:30" : "09:00"}:00+00:00`);
        expect(nextDueDoses(input, options)).toEqual(expected);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: total, unit: "tab" });
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/hold both doses[^.]*on Fridays/iu);
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
  });
});


import {
  AdviceForce as Q755Force, buildInstructionGraphExtension as q755BuildGraph,
  projectCanonicalCourse as q755Project, setDosageCondition as q755SetCondition,
  setDosageExcludedWeekdays as q755SetWeekdays,
  FhirDayOfWeek as Q755Day, FhirPeriodUnit as Q755Period,
  type CanonicalInstructionGraph as Q755Graph, type FhirDosage as Q755Dosage
} from "../src";

describe("FULL621755 selected withholding action and complete wording", () => {
  function independentViews(row: Q755Dosage) {
    const course = importCanonicalCourse(fresh([row])), projected = q755Project(course);
    return [course, fresh(toFhirR5Dosages(projected.fhirNext)), fresh(projected.fhirNext)];
  }
  it.each([
    { method: "gargle", methodCode: "782168006", warning: "swallow", keep: true },
    { method: "swallow", methodCode: "738995006", warning: "swallow", keep: false },
    { method: "gargle", methodCode: "782168006", warning: "hold", keep: false }
  ])("keeps $warning separate from the $method guard only when needed", ({ method, methodCode, warning, keep }) => {
    const body = "your throat is numb", conditionText = "if " + body;
    const actionText = warning === "hold" ? "Hold" : "Do not swallow";
    const source = actionText + " " + conditionText;
    const graph: Q755Graph = { sourceText: source, sourceLocale: "en",
      actions: [{ force: Q755Force.Warning,
        ...(warning === "hold" ? {} : { polarity: AdvicePolarity.Negate }),
        predicate: { lemma: warning, display: warning === "hold" ? "Hold" : "Swallow",
          semanticClass: warning === "hold" ? "withhold-administration" : "ingest" },
        args: [], sourceText: actionText, span: { start: 0, end: actionText.length } }],
      relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: conditionText,
        span: { start: actionText.length + 1, end: source.length },
        condition: { role: AdviceArgumentRole.Condition, text: body, normalized: body } }] };
    const row: Q755Dosage = {
      method: { coding: [{ system: "http://snomed.info/sct", code: methodCode, display: method }], text: method },
      doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: Q755Period.Day, timeOfDay: ["08:00"] } },
      extension: [q755BuildGraph(graph)!]
    };
    q755SetCondition(row, { kind: "not", condition: { kind: "state", name: body, text: body, expected: true } });
    const original = structuredClone(row);
    for (const input of independentViews(row)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({ kind: "not", condition: { name: body } });
      expect(member.syntax!.instructionGraph!.actions[0].predicate.lemma).toBe(warning);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      if (keep) expect(en).toMatch(/do not swallow if your throat is numb/i);
      else expect(en.toLowerCase().match(/your throat is numb/g)).toHaveLength(1);
      if (method === "swallow") expect(en).toMatch(/unless your throat is numb|if your throat is not numb|if not your throat is numb/i);
      if (method === "gargle" && warning === "hold") {
        expect(en).toMatch(/(?:^|[.!?;]\s*|\band\s+)gargle\b/i);
        expect(en).toMatch(/gargle.*unless your throat is numb|hold.*if your throat is numb/i);
        expect(en).not.toMatch(/(?:do not|don't)\s+gargle|gargle.*only if your throat is numb/i);
      }
      for (const numb of [false, true]) {
        const options = { ...query, limit: 2, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { [body]: numb }) };
        expect(nextDueDoses(input, options)).toEqual(numb ? [] : [
          "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: Q755Period.Day }))
          .toMatchObject({ totalUnits: numb ? 0 : 20, unit: "mL" });
      }
      expect(input).toStrictEqual(before);
    }
    expect(row).toStrictEqual(original);
  });

  it.each([false, true])("retains an independent weekday qualifier: %s", qualified => {
    const source = "Skip on Mondays" + (qualified ? " and on the day of your blood test" : "");
    const graph: Q755Graph = { sourceText: source, sourceLocale: "en", actions: [{
      force: Q755Force.Warning, predicate: { lemma: "skip", display: "Skip", semanticClass: "withhold-administration" },
      sourceText: source, span: { start: 0, end: source.length },
      args: [{ role: AdviceArgumentRole.Time, relation: AdviceRelation.On,
        text: "Mondays", normalized: Q755Day.Monday, span: { start: 8, end: 15 } }]
    }] };
    const row: Q755Dosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: Q755Period.Day, timeOfDay: ["08:00"] } },
      extension: [q755BuildGraph(graph)!]
    };
    q755SetWeekdays(row, [Q755Day.Monday]);
    const saved = structuredClone(row);
    for (const input of independentViews(row)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.excludedWeekdays).toEqual([Q755Day.Monday]);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      if (qualified) expect(en).toContain(source);
      else expect(en.toLowerCase().match(/monday/g)).toHaveLength(1);
      const options = { ...query, from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", limit: 2 };
      expect(nextDueDoses(input, options)).toEqual(["2027-01-05T08:00:00+00:00", "2027-01-06T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: Q755Period.Day }))
        .toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(input).toStrictEqual(before);
    }
    expect(row).toStrictEqual(saved);
  });
});


describe("FULL626717 modifier-led coordinated procedure ownership", () => {
  const fixtures: any[] = [
    {"id":"B04-modifier-led-coordinated-procedure","finding":"B04","kind":"inline-condition","expectedClinical":"Rinse 10 mL for 30 seconds twice daily with its authored Before-08:00 limit, then perform the coordinated Spit-out action. Retain immediacy on Spit when authored; it must not detach the clock from Rinse.","source":"Rinse 10 mL for 30 seconds twice daily before 8 am and immediately spit out","sourceR5Projection":"parsed-fhir-with-course","expected":{"rinseAmount":{"value":10,"unit":"mL"},"elapsed":{"value":30,"unit":"s"},"frequency":2,"period":1,"periodUnit":"d","clock":"08:00","clockRelation":"before","secondAction":"spit","immediacy":true}},
    {"id":"B04-bare-coordinated-procedure-control","finding":"B04","kind":"inline-condition","expectedClinical":"Rinse 10 mL for 30 seconds twice daily with its authored Before-08:00 limit, then perform the coordinated Spit-out action. Retain immediacy on Spit when authored; it must not detach the clock from Rinse.","source":"Rinse 10 mL for 30 seconds twice daily before 8 am and spit out","sourceR5Projection":"parsed-fhir-with-course","expected":{"rinseAmount":{"value":10,"unit":"mL"},"elapsed":{"value":30,"unit":"s"},"frequency":2,"period":1,"periodUnit":"d","clock":"08:00","clockRelation":"before","secondAction":"spit","immediacy":false}}
  ];

  it.each(fixtures)("$id", fixture => {
    const original = structuredClone(fixture), parsed = parseSig(fixture.source), parsedBefore = structuredClone(parsed);
    for (const input of views(parsed)) {
      const before = structuredClone(input), course = importCanonicalCourse(input), courseBefore = structuredClone(course);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], actions = member.syntax!.instructionGraph!.actions;
      const rinse = actions.find(action => action.predicate.lemma === "rinse")!;
      const spit = actions.find(action => action.predicate.lemma === "spit")!;
      expect(rinse).toBeDefined();
      expect(spit).toBeDefined();
      expect(member.amounts?.[0].quantity).toMatchObject(fixture.expected.rinseAmount);
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(member.schedule?.recurrence?.clocks).toBeUndefined();
      expect(rinse.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Duration,
        quantity: expect.objectContaining(fixture.expected.elapsed) }));
      const time = rinse.args.find(arg => arg.role === AdviceArgumentRole.Time)!;
      expect(time).toMatchObject({ relation: AdviceRelation.Before, text: "8 am" });
      expect(time.normalized).toMatch(/^08:00(?::00)?$/u);
      if (fixture.expected.immediacy) expect(spit.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Time, conceptId: "immediacy"
      }));
      else expect(spit.args.some(arg => arg.conceptId === "immediacy")).toBe(false);
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain(locale === "en" ? "30 seconds" : "30 วินาที");
        expect(text).toContain("08:00");
        expect(text).toMatch(locale === "en" ? /\bbefore\b/iu : /ก่อน/u);
        expect(text).toMatch(locale === "en" ? /\bspit out\b/iu : /บ้วนทิ้ง/u);
        if (fixture.expected.immediacy) expect(text).toMatch(locale === "en" ? /\bimmediately\b/iu : /ทันที/u);
      }
      expect(course.instruction).toBe(fixture.source);
      expect(input).toStrictEqual(before);
      expect(course).toStrictEqual(courseBefore);
    }
    expect(parsed).toStrictEqual(parsedBefore);
    expect(fixture).toStrictEqual(original);
  });
});
