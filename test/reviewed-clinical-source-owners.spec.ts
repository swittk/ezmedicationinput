import { describe, expect, it } from "vitest";
import type { AdviceArgument } from "../src/types";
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
      const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(english).toMatch(/rinse[^;]*30 seconds[^;]*at onset of pain/iu);
      if (!negative) expect(english).toMatch(/if bleeding continues,? call your doctor|call your doctor,? if bleeding continues/i);
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai).toMatch(/30 วินาที.*เมื่อเริ่ม(?:มี)?(?:อาการ)?ปวด/u);
      expect(thai).not.toContain("when pain starts");
      if (negative) {
        expect(english).toMatch(/\bdo not swallow the rinse\b/iu);
        expect(thai).toMatch(/ห้ามกลืน\s*(?:the rinse|น้ำยาบ้วนปาก)/u);
      }
      if (!negative) expect(thai).toMatch(tail.includes("if bleeding continues call")
        ? /ถ้าbleeding continues ให้โทรติดต่อแพทย์ของคุณ/u
        : /โทรติดต่อแพทย์ของคุณถ้าbleeding continues/u);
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
      expect(th).toMatch(modifier
        ? /ห้ามล้าง(?:ทันทีด้วยน้ำ|ด้วยน้ำทันที)(?=[.;]|$)/u
        : /ห้ามล้างด้วยน้ำ(?=[.;]|$)/u);
      if (!modifier) expect(th).not.toContain("ทันที");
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
        expect(alternatives[0]).toMatch(locale === "en"
          ? /(?<![\d.])30\s+minutes?\s+before breakfast\b/iu : /ก่อนอาหารเช้า\s*30\s*นาที(?!\s*\d)/u);
        expect(alternatives[1]).toMatch(locale === "en"
          ? /(?<![\d.])(?:1\s+hour|60\s+minutes?)\s+before breakfast\b/iu
          : /ก่อนอาหารเช้า\s*(?:1\s*ชั่วโมง|60\s*นาที)(?!\s*\d)/u);
        for (const [index, option] of alternatives.entries()) {
          expect(option).toMatch(locale === "en" ? /(?<![\d.])1\s+tablet\b/iu : /(?<![\d.])1\s*เม็ด/u);
          const dizziness = locale === "en" ? /\bdizz(?:y|iness)\b/iu : /เวียนศีรษะ/u;
          if ((index ? 60 : 30) === held) {
            expect(option).toMatch(dizziness);
            const before = held === 60 ? "1 hour" : "30 minutes";
            const minutes = held === 60 ? "1 ชั่วโมง" : "30 นาที";
            const threshold = target === "1 hour" ? minutes
              : held === 60 ? "อย่างน้อย 45 นาที" : "ไม่เกิน 45 นาที";
            expect(option.replace(/\.$/u, "")).toBe(locale === "en"
              ? "Take 1 tablet orally " + before + " before breakfast unless dizziness. If dizzy, hold medication dose " +
                target + " before breakfast"
              : "รับประทานครั้งละ 1 เม็ด ก่อนอาหารเช้า " + minutes + " เว้นแต่ เวียนศีรษะ. ถ้าเวียนศีรษะให้งดการให้ยาขนาดยาที่ให้" +
                threshold + "ก่อนอาหารเช้า");
            expect(option).toMatch(locale === "en" ? /\b(?:unless|hold|omit|skip)\b|only if\s+not/iu : /เว้นแต่|งด|ห้าม|เฉพาะเมื่อไม่/u);
            if (locale === "en") {
              const holdIfDizzy = /(?:^|[.;])\s*(?:hold|omit|skip)\b[^.;\n]*\b(?:if|when)\s+(?:you\s+(?:are|feel|have)\s+)?dizz(?:y|iness)\s*(?=[.;]|$)/iu;
              const takeUnlessDizzy = /(?:^|[.;])\s*(?:take|use)\s+1\s+tablet\b[^.;\n]*\b(?:unless|only if\s+not)\s+dizz(?:y|iness)\s*(?=[.;]|$)/iu;
              expect("Hold the dose 1 hour before breakfast if dizzy.").toMatch(holdIfDizzy);
              expect("Hold the dose 1 hour before breakfast if not dizzy.").not.toMatch(holdIfDizzy);
              expect("Do not take 1 tablet unless dizzy.").not.toMatch(takeUnlessDizzy);
              expect(holdIfDizzy.test(option) || takeUnlessDizzy.test(option)).toBe(true);
              expect(option).not.toMatch(/\b(?:hold|omit|skip)\b[^.;\n]*\b(?:if|when)\s+not\s+dizz(?:y|iness)\b/iu);
            } else {
              const holdIfDizzy = /(?:^|[.;])\s*(?:งด|ห้าม|อย่า|ไม่)รับประทาน[^.;\n]*(?:ถ้า|หาก|เมื่อ)\s*(?:มีอาการ)?เวียนศีรษะ/u;
              const takeUnlessDizzy = /(?:^|[.;])\s*รับประทาน[^.;\n]*(?:เว้นแต่|เฉพาะเมื่อไม่)\s*(?:มีอาการ)?เวียนศีรษะ/u;
              expect(holdIfDizzy.test(option) || takeUnlessDizzy.test(option)).toBe(true);
              expect(option).not.toMatch(/(?:งด|ห้าม|อย่า|ไม่)รับประทาน[^.;\n]*(?:ถ้า|หาก|เมื่อ)\s*ไม่(?:มีอาการ)?เวียนศีรษะ/u);
              expect(option).not.toMatch(/(?:ถ้า|หาก|เมื่อ)\s*ไม่(?:มีอาการ)?เวียนศีรษะ[^.;\n]*(?:งด|ห้าม|อย่า)/u);
            }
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
        // Keep the administration verb and check its polarity before separating joined options.
        expect(text).not.toMatch(locale === "en"
          ? /\b(?:not|never|don['’]t|avoid)\s+(?:to\s+)?take\b/iu
          : /(?:ห้าม|ไม่(?:ต้อง|ควร)?|อย่า|งด)\s*รับประทาน/u);
        const admissions = text.split(locale === "en" ? /(?=\bTake\b)/iu : /(?=รับประทาน)/u)
          .filter(part => (locale === "en" ? /^Take\b/iu : /^รับประทาน/u).test(part));
        const dizzy = locale === "en" ? /\bdizz(?:y|iness)\b/iu : /เวียนศีรษะ/u;
        const early = locale === "en" ? /30 minutes before breakfast/iu : /ก่อนอาหารเช้า\s*30\s*นาที/u;
        const restricted = admissions.filter(part => dizzy.test(part));
        expect(restricted).toHaveLength(1);
        const later = locale === "en" ? /(?<![\d.])(?:1 hour|60 minutes) before breakfast/iu
          : /ก่อนอาหารเช้า\s*(?<![\d.])(?:1\s*ชั่วโมง|60\s*นาที)/u;
        expect(admissions.filter(part => later.test(part))).toHaveLength(1);
        expect(restricted[0]).toMatch(early);
        expect(restricted[0]).toMatch(locale === "en"
          ? /\bnot\s*\(\s*dizziness\s*\)|\bunless\s+dizzy\b/iu : /ไม่\s*\(\s*เวียนศีรษะ\s*\)|เว้นแต่\s*เวียนศีรษะ/u);
        expect(restricted[0]).not.toMatch(locale === "en"
          ? /1 hour|60 minutes|bedtime/iu : /1\s*ชั่วโมง|60\s*นาที|ก่อนนอน/u);
        expect(affirmativeShared || admissions.length === 3 && admissions.every(admission =>
          positiveNauseaException.test(admission) || nauseaAbsentAdmission.test(admission))).toBe(true);
      }
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(before);
    }
  });

  it.each([
    ["more than 20", true], ["at least 30", true], ["more than 30", false], ["at least 45", false],
    ["less than 65", true], ["at most 60", true], ["less than 60", false], ["at most 45", false]
  ] as const)("binds a %s minute hold only when it includes the entire breakfast window", (bound, applies) => {
    const parsed = parseSig("Take 1 tablet at least 30 minutes before breakfast (no more than 60 minutes before breakfast). " +
      "If dizzy, hold the dose " + bound + " minutes before breakfast.");
    for (const input of views(parsed)) {
      const members = importCanonicalCourse(input).stages[0].administrations;
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.schedule?.recurrence).toMatchObject({ anchors: ["ACM"], offsetMin: 30, offsetMax: 60 });
      if (applies) {
        expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy" } });
        expect(evaluateMedicationCondition(member.predicate!, { dizzy: true })).toBe(false);
        expect(evaluateMedicationCondition(member.predicate!, { dizzy: false })).toBe(true);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toMatch(/30[–-]60 minutes before breakfast unless dizziness/i);
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toMatch(/ก่อนอาหารเช้า 30[–-]60 นาที เว้นแต่ เวียนศีรษะ/u);
      } else {
        expect(member.predicate).toBeUndefined();
        if (bound === "more than 30") {
          const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
          expect(text).toMatch(/(?:(?:if|when)\s+(?:dizzy|dizziness)[^.;]*\bhold\b[^.;]*(?:more than|over|>)\s*30\s*(?:minutes?|min)\s+before breakfast|\bhold\b[^.;]*(?:more than|over|>)\s*30\s*(?:minutes?|min)\s+before breakfast[^.;]*(?:if|when)\s+(?:dizzy|dizziness))/i);
        }
      }
      // A successful target match does not resolve an actual clock in the window.
      expect(() => nextDueDoses(input, query)).toThrow(expect.objectContaining({ code: "timing-required" }));
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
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
        const dizzyOptions = { ...options,
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, { dizzy: true, nauseated: true }) };
        const beforeBreakfast = member === members[0];
        expect(nextDueDoses(input, dizzyOptions)).toHaveLength(beforeBreakfast ? 0 : 2);
        expect(calculateTotalUnits({ dosage: input, ...dizzyOptions, durationValue: 1, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: beforeBreakfast ? 0 : 1, unit: "tab" });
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
      const spitTimes: AdviceArgument[] = spit.args.filter((arg: AdviceArgument) => arg.role === AdviceArgumentRole.Time);
      expect(spitTimes.map(arg => arg.conceptId)).toEqual(fixture.expected.immediacy ? ["immediacy"] : []);
      expect(spitTimes.some(arg => arg.normalized && /^\d{2}:\d{2}/u.test(arg.normalized))).toBe(false);
      for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain("08:00");
        expect(text).toMatch(locale === "en" ? /\bbefore\b/iu : /ก่อน/u);
        expect(text).toMatch(locale === "en" ? /\bspit out\b/iu : /บ้วนทิ้ง/u);
        expect(text).not.toMatch(/\b(?:do not|never|don't)\s+(?:rinse|spit out)\b|(?:ห้าม|อย่า)(?:ล้าง|บ้วนทิ้ง)/iu);
        const rinseStart = text.search(locale === "en" ? /\bRinse\b/iu : /ล้าง/u);
        const spitStart = text.search(locale === "en" ? /\bspit out\b/iu : /บ้วนทิ้ง/u);
        expect(rinseStart).toBeGreaterThanOrEqual(0);
        expect(spitStart).toBeGreaterThan(rinseStart);
        const rinseText = text.slice(rinseStart, spitStart), spitText = text.slice(spitStart);
        const duration = locale === "en" ? /(?<![\d.])30 seconds\b/iu : /(?<![\d.])30 วินาที/u;
        expect(rinseText).toMatch(locale === "en" ? /(?<![\d.])10\s*mL\b/iu : /(?<![\d.])10\s*มิลลิลิตร/u);
        expect(rinseText).toMatch(locale === "en" ? /\btwice daily\b/iu : /วันละ\s*2\s*ครั้ง/u);
        expect(rinseText).toMatch(duration);
        expect(spitText).not.toMatch(duration);
        const beforeEight = locale === "en" ? /\bbefore\s+08:00(?::00)?(?![\d:])/iu
          : /ก่อน\s*08:00(?::00)?(?![\d:])/u;
        expect(rinseText).toMatch(beforeEight);
        expect(spitText).not.toMatch(beforeEight);
        expect(spitText).not.toMatch(/(?<![\d:])0?8:00(?::00)?(?![\d:])/u);
        const immediate = locale === "en" ? /\bimmediately\b/iu : /ทันที/u;
        expect(rinseText).not.toMatch(immediate);
        if (fixture.expected.immediacy) expect(spitText).toMatch(immediate);
        else expect(text).not.toMatch(immediate);
      }
      expect(course.instruction).toBe(fixture.source);
      expect(input).toStrictEqual(before);
      expect(course).toStrictEqual(courseBefore);
    }
    expect(parsed).toStrictEqual(parsedBefore);
    expect(fixture).toStrictEqual(original);
  });
});

import * as Full627159Root from "../src";
import { setDosageAlternativeChoice as Full627159RootChoice } from "../src/dosage-course";
import { eventAlternativeScheduleProjections as Full627159RootProjections } from "../src/regimen/coordination-scope";

describe("FULL6271593562 independent inline clinical regressions", () => {
const {
  AdviceArgumentRole, AdviceForce, AdvicePolarity, AdviceRelation, EventTiming, FhirPeriodUnit,
  buildInstructionGraphExtension, calculateTotalUnits, compareDosages, formatSig, importCanonicalCourse,
  nextDueDosesDetailed, parseSig, projectCanonicalCourse, setDosageCondition, toFhirR5Dosages
} = Full627159Root;
type CanonicalInstructionGraph = Full627159Root.CanonicalInstructionGraph;
type CanonicalScheduleExpr = Full627159Root.CanonicalScheduleExpr;
type FhirCoding = Full627159Root.FhirCoding;
type FhirDosage = Full627159Root.FhirDosage;
type FhirR6DosageInstruction = Full627159Root.FhirR6DosageInstruction;
const setDosageAlternativeChoice = Full627159RootChoice;
const eventAlternativeScheduleProjections = Full627159RootProjections;

const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const forms = ["native", "r5", "r6"] as const;
const translation = (locale: string, text: string) => ({
  extension: [{ url: "http://hl7.org/fhir/StructureDefinition/translation",
    extension: [{ url: "lang", valueCode: locale }, { url: "content", valueString: text }] }]
});
const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 1, eventClock: { CM: "08:00" } };
const tablet = (): FhirDosage => ({
  method: { text: "Take" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
  timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } }
});
function r6Views(source: FhirR6DosageInstruction) {
  return [importCanonicalCourse(source), fresh(toFhirR5Dosages(source)), fresh(source)] as const;
}
function r5Views(source: FhirDosage[]) {
  const native = importCanonicalCourse(source);
  return [native, fresh(source), fresh(projectCanonicalCourse(native).fhirNext)] as const;
}
function parsedViews(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)),
    fresh(parsed.fhirNext)] as const;
}
const formatOptions = { locale: "en-GB", realizationMode: "normalized" as const };

describe("FULL6271593562 complete selected directions and choice scope", () => {
  it.each(forms)("I01 retains companion-only application directions beside an independent clock in %s", form => {
    const source: FhirR6DosageInstruction = { step: [{ component: [{
      _text: translation("en-GB", "Apply a thin layer"),
      timing: { repeat: { timeOfDay: ["08:00:00"] } }
    }] }] };
    const input = r6Views(source)[forms.indexOf(form)], before = structuredClone(input);
    for (const style of ["short", "long"] as const) {
      const text = formatSig(input, style, formatOptions);
      expect(text).toContain("Apply a thin layer");
      expect(text).toContain(style === "short" ? "08:00" : "8:00 am");
    }
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    // A direction with no authored amount may omit the optional amount field.
    expect(member.amounts ?? []).toHaveLength(0);
    expect(member.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
    expect(input).toStrictEqual(before);
  });

  it.each(forms)("I01 keeps an independent supplied amount authoritative in %s", form => {
    const source: FhirR6DosageInstruction = { step: [{ component: [{
      _text: translation("en-GB", "Apply a thin layer"),
      doseAndRate: [{ doseQuantity: { value: 2, unit: "g" } }],
      timing: { repeat: { timeOfDay: ["08:00:00"] } }
    }] }] };
    const input = r6Views(source)[forms.indexOf(form)], before = structuredClone(input);
    expect(formatSig(input, "long", formatOptions)).toMatch(/(?:^|\s)2\s*g(?=\s|[.,]|$)/u);
    expect(formatSig(input, "long", formatOptions)).toMatch(/0?8:00 am/iu);
    expect(importCanonicalCourse(input).stages[0].administrations[0].amounts[0].quantity)
      .toMatchObject({ value: 2, unit: "g" });
    expect(input).toStrictEqual(before);
  });

  it.each(forms)("I02 qualifies only the nested course prompt by its parent branch in %s", form => {
    const [standard, early, delayed] = ([
      [2, "2027-01-01T08:00:00Z"], [3, "2027-01-01T09:00:00Z"], [5, "2027-01-02T08:00:00Z"]
    ] as const).map(([value, time]) => ({ ...tablet(),
      doseAndRate: [{ doseQuantity: { value, unit: "tab" } }],
      timing: { event: [time] }
    }));
    setDosageAlternativeChoice(standard, { groupId: "dose-plan", branchId: "standard" });
    setDosageAlternativeChoice(early, { groupId: "dose-plan", branchId: "loading",
      nested: { groupId: "start-plan", branchId: "early" } });
    setDosageAlternativeChoice(delayed, { groupId: "dose-plan", branchId: "loading",
      nested: { groupId: "start-plan", branchId: "delayed" } });
    const source: FhirR6DosageInstruction = { step: [
      { component: [standard, early] }, { component: [delayed] }
    ] };
    const input = r6Views(source)[forms.indexOf(form)], before = structuredClone(input);
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
    expect(en).toContain("Choose one: (1) or (2).");
    expect(en).toContain("Choose one: (3) or (4) only if (2).");
    expect(th).toContain("เลือกอย่างใดอย่างหนึ่ง: (3) หรือ (4) เฉพาะเมื่อ (2).");
    expect(en).toMatch(/\(2\) \(3\)[^.;]*\b3 tablets[^.;]*2027-01-01T09:00/u);
    expect(en).toMatch(/\(2\) \(4\)[^.;]*\b5 tablets[^.;]*2027-01-02T08:00/u);
    expect(th).toMatch(/\(2\) \(3\)[^.;]*3 เม็ด[^.;]*1\/1\/2570 เวลา 09:00/u);
    expect(th).toMatch(/\(2\) \(4\)[^.;]*5 เม็ด[^.;]*2\/1\/2570 เวลา 08:00/u);
    for (const [branch, time, value] of [["early", "2027-01-01T09:00:00+00:00", 3],
      ["delayed", "2027-01-02T08:00:00+00:00", 5]] as const) {
      const selected = nextDueDosesDetailed(input, { ...query, limit: 10,
        alternativeChoices: { "dose-plan": "loading", "start-plan": branch } });
      expect(selected.map(item => [item.time, item.administration.amounts?.[0].quantity?.value])).toEqual([[time, value]]);
    }
    const doses = nextDueDosesDetailed(input, { ...query, limit: 10,
      alternativeChoices: { "dose-plan": "standard" } });
    expect(doses).toHaveLength(1);
    expect(doses[0]).toMatchObject({
      time: "2027-01-01T08:00:00+00:00",
      administration: {
        amounts: [{ quantity: { value: 2, unit: "tab" } }],
        choice: { groupId: "dose-plan", branchId: "standard" }
      }
    });
    expect(input).toStrictEqual(before);
  });

  it.each([[false, undefined], [true, undefined], [false, "Ordered"], [true, "Ordered"]] as const)(
    "I04 selects applicable Coding wording with reversed order=%s and text=%s", (reversed, textLabel) => {
    const standard: FhirCoding = { system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "ordered" };
    const local: FhirCoding = { system: "urn:clinic:amount-role", code: "ordered",
      _display: translation("en-GB", "Ordered for the loading dose only") };
    const source: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ type: { text: textLabel, coding: reversed ? [local, standard] : [standard, local] },
        rateQuantity: { value: 25, unit: "mL/h" } }]
    }] }] };
    for (const input of r6Views(source)) {
      const before = structuredClone(input);
      const text = formatSig(input, "long", formatOptions);
      expect(text).toContain("Ordered for the loading dose only");
      expect(text).toMatch(/25\s*mL\/h/u);
      const amount = importCanonicalCourse(input).stages[0].administrations[0].amounts[0];
      expect(amount.role?.coding).toEqual(reversed ? [local, standard] : [standard, local]);
      expect(input).toStrictEqual(before);
    }
  });
});

function stateInput(name: string) {
  const row = tablet();
  const finding = { system: "http://snomed.info/sct", code: "418363000" };
  setDosageCondition(row, { kind: "state", name, text: name, expected: true, finding,
    wording: { role: AdviceArgumentRole.Condition, text: name, coding: finding } });
  return r5Views([row]);
}
describe("FULL6271593562 complete registered state comparison", () => {
  for (const [left, right, status] of [
    ["itching", "wound itching", "different"],
    ["wound itching", "คันแผล", "equivalent"],
    ["itching", "คัน", "equivalent"],
    ["itching while standing", "itching", "indeterminate"]
  ] as const) {
    it.each(forms)("I03 compares " + left + " with " + right + " in %s", form => {
      const a = stateInput(left)[forms.indexOf(form)], b = stateInput(right)[forms.indexOf(form)];
      const before = structuredClone([a, b]);
      expect(compareDosages(a, b, { mode: "clinical" }).status).toBe(status);
      expect(compareDosages(b, a, { mode: "clinical" }).status).toBe(status);
      expect([a, b]).toStrictEqual(before);
    });
  }
});

describe("FULL6271593562 elapsed indication and alternative consequent", () => {
  it.each([", otherwise please call your doctor", ", call your doctor"])(
    "I08 retains the authored consequent polarity for %s", tail => {
      const alternative = tail.includes("otherwise");
      const source = "Rinse 10 mL twice daily for 30 seconds if sore throat" + tail;
      for (const input of parsedViews(source)) {
        const before = structuredClone(input);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        const graph = member.syntax!.instructionGraph!;
        const call = graph.actions.findIndex(action => action.predicate.lemma === "call");
        expect(call).toBeGreaterThanOrEqual(0);
        expect(member.amounts[0].quantity).toMatchObject({ value: 10, unit: "mL" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        const positiveCall = graph.relations?.some(relation =>
          relation.kind === AdviceRelation.If && relation.toActionIndex === call &&
          relation.condition && !("operator" in relation.condition) && relation.condition.text === "sore throat");
        expect(Boolean(positiveCall)).toBe(!alternative);
        if (alternative) {
          expect(member.asNeeded).toBe(true);
          const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
          expect(english).toMatch(/\botherwise\s*[,;:]?\s*(?:please\s+)?call\s+your\s+doctor\b/iu);
          const rinse = english.split(/\botherwise\b/iu)[0];
          expect(rinse).toMatch(/\brinse\s+10\s*mL\b/i);
          expect(rinse).toMatch(/\btwice daily\b/i);
          expect(rinse).toMatch(/(?<![\d.])30 seconds\b/i);
          expect(rinse).toMatch(/\brinse\b(?:(?![.;]|\bcall\b).)*\b(?:if|when|as needed for)\s+(?:a\s+)?sore\s+throat\b/iu);
        } else expect(member.asNeeded).not.toBe(true);
        expect(input).toStrictEqual(before);
      }
    }
  );
});

function warningInput(kind: "threshold" | "complete-threshold" | "inline" | "complete-inline" | "timing" | "covered-timing" | "covered-leading-timing") {
  const timing = kind === "timing" || kind === "covered-timing" || kind === "covered-leading-timing";
  const complete = kind === "complete-threshold";
  const inline = kind === "inline" || kind === "complete-inline";
  const body = timing ? "dizzy" : complete ? "SBP < 90 mmHg" :
    inline ? "low blood pressure while standing" : "low blood pressure";
  const source = kind === "covered-leading-timing"
    ? "if " + body + " after breakfast, do not drive"
    : (timing ? "Do not drive if " : "Do not take if ") + body +
      (kind === "covered-timing" ? " after breakfast" : "");
  const start = source.indexOf(body);
  const conditionText = "if " + body;
  const graph: CanonicalInstructionGraph = {
    sourceText: source, sourceLocale: "en",
    actions: [{ force: AdviceForce.Warning, polarity: AdvicePolarity.Negate, relation: AdviceRelation.If,
      predicate: { lemma: timing ? "drive" : "take", semanticClass: timing ? "activity" : "administration",
        display: timing ? "Drive" : "Take", i18n: { th: timing ? "ขับรถ" : "รับประทาน" } },
      args: [{ role: AdviceArgumentRole.Condition, relation: AdviceRelation.If, text: body,
        ...(inline ? { i18n: { th: kind === "complete-inline" ? "SBP < 90 mmHg" : "ความดันโลหิตต่ำขณะยืน" } } : {}),
        span: { start, end: start + body.length } }],
      span: { start: 0, end: source.length }, sourceText: source }],
    relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: conditionText,
      span: { start: source.indexOf("if "), end: start + body.length },
      condition: { role: AdviceArgumentRole.Condition, text: body, normalized: timing ? "dizziness" : "low blood pressure",
        ...(!timing ? { measurement: { name: "sbp", operation: "lt", value: 90, unit: "mmHg" } } : {}) },
      ...(timing ? { conditionTiming: {
        role: AdviceArgumentRole.Time, text: "breakfast", relation: AdviceRelation.After,
        i18n: { th: "อาหารเช้า" }
      } } : {})
    }]
  };
  const row = tablet();
  row.extension = [buildInstructionGraphExtension(graph)!];
  return r5Views([row]);
}
describe("FULL6271593562 replayed warnings retain live conditions", () => {
  it.each(forms)("I09 retains a single threshold beside a qualitative source warning in %s", form => {
    for (const kind of ["threshold", "complete-threshold"] as const) {
      const input = warningInput(kind)[forms.indexOf(form)], before = structuredClone(input);
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text.toLowerCase()).toContain("do not take");
      if (kind === "threshold") expect(text.toLowerCase()).toContain("low blood pressure");
      expect(text).toMatch(/<\s*90\s*mmHg/u);
      expect(text.match(/90/gu)).toHaveLength(1);
      const condition = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!.relations![0].condition;
      expect(condition).toMatchObject({ measurement: { name: "sbp", operation: "lt", value: 90, unit: "mmHg" } });
      expect(input).toStrictEqual(before);
    }
  });

  it.each(forms)("I10 keeps selected inline qualifications beside the comparison in %s", form => {
    for (const kind of ["inline", "complete-inline"] as const) {
      const input = warningInput(kind)[forms.indexOf(form)], before = structuredClone(input);
      const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(text).toContain(kind === "inline" ? "ความดันโลหิตต่ำขณะยืน" : "SBP < 90 mmHg");
      expect(text).toMatch(/<\s*90\s*mmHg/u);
      expect(text).toMatch(/(?:ห้าม\s*รับประทาน[^.;]*<\s*90\s*mmHg|<\s*90\s*mmHg[^.;]*ห้าม\s*รับประทาน)/u);
      expect(text.match(/90/gu)).toHaveLength(1);
      expect(input).toStrictEqual(before);
    }
  });

  it.each(forms)("I11 keeps independent condition timing exactly once in %s", form => {
    for (const kind of ["timing", "covered-timing", "covered-leading-timing"] as const) {
      const input = warningInput(kind)[forms.indexOf(form)], before = structuredClone(input);
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
      expect(text).toMatch(
        /(?:^|[.;])\s*(?:do not drive if dizzy after breakfast|if dizzy after breakfast,\s*do not drive)(?=\s*(?:[.;]|$))/u
      );
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(thai).toMatch(/ห้ามขับรถถ้า(?:เวียนศีรษะ|dizziness)หลังอาหารเช้า(?=\s*(?:[.;]|$))/u);
      expect(thai.match(/อาหารเช้า/gu)).toHaveLength(1);
      expect(text.match(/breakfast/gu)).toHaveLength(1);
      expect(input).toStrictEqual(before);
    }
  });
});

describe("FULL6271593562 clock cadence and offset-restricted replacement", () => {
  it("I12 partitions a fixed daily total across one clock and one selected meal option", () => {
    const schedule: CanonicalScheduleExpr = { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day,
      timeOfDay: ["22:00:00"], eventAlternatives: [
        { when: [EventTiming["Before Breakfast"]], offset: 30 },
        { when: [EventTiming["After Breakfast"]], offset: 60 }
      ] };
    const before = structuredClone(schedule), rows = eventAlternativeScheduleProjections(schedule, "authored-total")!;
    expect(rows).toHaveLength(3);
    expect(rows.map(row => row.schedule.frequency)).toEqual([1, 1, 1]);
    expect(rows[0].schedule.timeOfDay).toEqual(["22:00:00"]);
    expect(rows[0].schedule.offset).toBeUndefined();
    expect(rows.slice(1).map(row => row.schedule.offset)).toEqual([30, 60]);
    expect(schedule).toStrictEqual(before);
    const incompatible = { ...schedule, frequency: 3 };
    expect(eventAlternativeScheduleProjections(incompatible, "unresolved-total")!.map(row => row.schedule.frequency))
      .toEqual([3, 3, 3]);
  });

  it.each(forms)("I12 schedules one breakfast dose plus the explicit 22:00 dose in %s", form => {
    const input = parsedViews("Take 1 tablet twice daily 30 minutes before or 1 hour after breakfast at 10 pm")[forms.indexOf(form)];
    const before = structuredClone(input), members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(3);
    expect(members.map(member => member.schedule?.recurrence?.frequency)).toEqual([1, 1, 1]);
    const options = members.filter(member => member.choice);
    expect(options).toHaveLength(2);
    for (const [index, time] of ["07:30", "09:00"].entries()) {
      const choice = options[index].choice!;
      const selected = { ...query, limit: 2, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDosesDetailed(input, selected).map(dose => dose.time)).toEqual([
        "2027-01-01T" + time + ":00+00:00", "2027-01-01T22:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
    expect(input).toStrictEqual(before);
  });

  it.each(forms)("I13 changes only the stated offset and carries the other option in %s", form => {
    const source = "Take 1 tablet 30 minutes before or 1 hour before breakfast for 2 days, " +
      "then increase only the before-breakfast dose to 2 tablets 1 hour before breakfast for 2 days";
    const input = parsedViews(source)[forms.indexOf(form)], before = structuredClone(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(2);
    const first = course.stages[0].administrations, next = course.stages[1].administrations;
    expect(first).toHaveLength(2); expect(next).toHaveLength(2);
    for (const [offset, amount, time] of [[30, 1, "07:30"], [60, 2, "07:00"]] as const) {
      const original = first.find(member => member.schedule?.recurrence?.offset === offset)!;
      const selected = next.find(member => member.schedule?.recurrence?.offset === offset)!;
      expect(selected).toBeDefined();
      expect(selected.amounts[0].quantity).toMatchObject({ value: amount, unit: "tab" });
      expect(selected.choice).toEqual(original.choice);
      const choice = selected.choice!;
      const options = { ...query, from: "2027-01-03T00:00:00Z",
        alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDosesDetailed(input, options).map(dose => ({
        time: dose.time, amount: dose.administration.amounts[0].quantity?.value
      }))).toEqual([{ time: "2027-01-03T" + time + ":00+00:00", amount }]);
    }
    expect(input).toStrictEqual(before);
  });
});

});

import * as review627159BApi from "../src";
import { countFrequencyNominalAt as review627159BCountFrequency } from "../src/hpsg/rules/timing-rules";
import { configuredRouteCoveringSplit as review627159BRouteCover,
  routeLexicalRule as review627159BRouteRule } from "../src/hpsg/rules/core-rules";
import { lexInput as review627159BLexInput } from "../src/lexer/lex";
import { ParserState as Review627159BParserState } from "../src/parser-state";
import { tokenize as review627159BTokenize } from "../src/parser";
import type { HpsgClauseContext as Review627159BContext } from "../src/hpsg/rule-context";
import { resolveMedicationConditionFinding as review627159BFinding } from "../src/prn";

type Review627159BInput = Parameters<typeof review627159BApi.importCanonicalCourse>[0];
type Review627159BFixture = Record<string, any>;

// These complete independent operands are also frozen in the first public witness.
// The family-level tests keep one stable identity while checking all three wire forms.
const review627159BFixtures: readonly Review627159BFixture[] = [{"id":"B01-translated-unit-unknown-rate","finding":"B01","kind":"inline-condition","expectedClinical":"Retain the known 500 mL dose and every authored rate field. A missing rate number remains unknown; show the selected rate unit with existing unspecified-value wording.","r6":{"step":[{"component":[{"method":{"text":"Infuse"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":500,"unit":"mL"},"rateQuantity":{"_unit":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"มิลลิลิตรต่อชั่วโมง"}]}]},"extension":[{"url":"urn:clinic:full627159-note","valueString":"retain the authored annotation"}]}}]}]}]},"expected":{"amount":{"value":500,"unit":"mL"},"rate":{"_unit":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"มิลลิลิตรต่อชั่วโมง"}]}]},"extension":[{"url":"urn:clinic:full627159-note","valueString":"retain the authored annotation"}]},"selectedUnit":"มิลลิลิตรต่อชั่วโมง","numericRate":null}},{"id":"B01-scalar-unit-unknown-rate-control","finding":"B01","kind":"inline-condition","expectedClinical":"Retain the known 500 mL dose and every authored rate field. A missing rate number remains unknown; show the selected rate unit with existing unspecified-value wording.","r6":{"step":[{"component":[{"method":{"text":"Infuse"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":500,"unit":"mL"},"rateQuantity":{"unit":"มิลลิลิตรต่อชั่วโมง","extension":[{"url":"urn:clinic:full627159-note","valueString":"retain the authored annotation"}]}}]}]}]},"expected":{"amount":{"value":500,"unit":"mL"},"rate":{"unit":"มิลลิลิตรต่อชั่วโมง","extension":[{"url":"urn:clinic:full627159-note","valueString":"retain the authored annotation"}]},"selectedUnit":"มิลลิลิตรต่อชั่วโมง","numericRate":null}},{"id":"B01-known-rate-control","finding":"B01","kind":"inline-condition","expectedClinical":"Retain the known 500 mL dose and every authored rate field. A missing rate number remains unknown; show the selected rate unit with existing unspecified-value wording.","r6":{"step":[{"component":[{"method":{"text":"Infuse"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":500,"unit":"mL"},"rateQuantity":{"value":100,"unit":"mL/h","extension":[{"url":"urn:clinic:full627159-note","valueString":"retain the authored annotation"}]}}]}]}]},"expected":{"amount":{"value":500,"unit":"mL"},"rate":{"value":100,"unit":"mL/h","extension":[{"url":"urn:clinic:full627159-note","valueString":"retain the authored annotation"}]},"selectedUnit":"mL/h","numericRate":100}},{"id":"B02-independent-member-end","finding":"B02","kind":"inline-condition","expectedClinical":"The stage starts on treatment day 2. Its three-day course remains authored; when present, the independent exclusive end at day 3 cuts the course. The preview must not infer days 2–4 over that independent end.","native":{"kind":"course","stages":[{"start":{"anchor":"treatment-day-start","displacement":{"value":1,"unit":"d","system":"http://unitsofmeasure.org","code":"d"}},"administrations":[{"kind":"administration","method":{"text":"Take"},"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00"],"courseLength":{"value":3,"unit":"d","system":"http://unitsofmeasure.org","code":"d"}}},"phaseEnd":{"anchor":"treatment-day-start","displacement":{"value":2,"unit":"d","system":"http://unitsofmeasure.org","code":"d"}}}]}]},"query":{"from":"2027-01-01T00:00:00Z","orderedAt":"2027-01-01T00:00:00Z","timeZone":"UTC","limit":4},"expected":{"hasIndependentEnd":true,"courseDays":3,"stageStartDay":2,"endExclusiveDay":3,"expectedDue":["2027-01-02T08:00:00+00:00"]}},{"id":"B02-length-heading-control","finding":"B02","kind":"inline-condition","expectedClinical":"The stage starts on treatment day 2. Its three-day course remains authored; when present, the independent exclusive end at day 3 cuts the course. The preview must not infer days 2–4 over that independent end.","native":{"kind":"course","stages":[{"start":{"anchor":"treatment-day-start","displacement":{"value":1,"unit":"d","system":"http://unitsofmeasure.org","code":"d"}},"administrations":[{"kind":"administration","method":{"text":"Take"},"amounts":[{"quantity":{"value":1,"unit":"tab"}}],"schedule":{"recurrence":{"frequency":1,"period":1,"periodUnit":"d","clocks":["08:00"],"courseLength":{"value":3,"unit":"d","system":"http://unitsofmeasure.org","code":"d"}}}}]}]},"query":{"from":"2027-01-01T00:00:00Z","orderedAt":"2027-01-01T00:00:00Z","timeZone":"UTC","limit":4},"expected":{"hasIndependentEnd":false,"courseDays":3,"stageStartDay":2,"endExclusiveDay":null,"expectedDue":["2027-01-02T08:00:00+00:00","2027-01-03T08:00:00+00:00","2027-01-04T08:00:00+00:00"]}},{"id":"B03-translated-reference-site","finding":"B03","kind":"inline-condition","expectedClinical":"Apply 1 g daily to the complete selected reference site. A supplied Thai reference translation remains visible; other locales have no invented translated reference label.","r5":{"method":{"text":"Apply"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"g"}}],"siteReference":{"reference":"BodyStructure/selected-target","_display":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"บริเวณผิวหนังที่เลือก"}]}]},"extension":[{"url":"urn:clinic:full627159-note","valueString":"retain the authored annotation"}]}},"expected":{"siteReference":{"reference":"BodyStructure/selected-target","_display":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"บริเวณผิวหนังที่เลือก"}]}]},"extension":[{"url":"urn:clinic:full627159-note","valueString":"retain the authored annotation"}]},"thaiSite":"บริเวณผิวหนังที่เลือก","amount":{"value":1,"unit":"g"}}},{"id":"B03-scalar-reference-site-control","finding":"B03","kind":"inline-condition","expectedClinical":"Apply 1 g daily to the complete selected reference site. A supplied Thai reference translation remains visible; other locales have no invented translated reference label.","r5":{"method":{"text":"Apply"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"g"}}],"siteReference":{"reference":"BodyStructure/selected-target","display":"บริเวณผิวหนังที่เลือก","extension":[{"url":"urn:clinic:full627159-note","valueString":"retain the authored annotation"}]}},"expected":{"siteReference":{"reference":"BodyStructure/selected-target","display":"บริเวณผิวหนังที่เลือก","extension":[{"url":"urn:clinic:full627159-note","valueString":"retain the authored annotation"}]},"thaiSite":"บริเวณผิวหนังที่เลือก","amount":{"value":1,"unit":"g"}}},{"id":"B04-counted-meal","finding":"B04","kind":"inline-condition","expectedClinical":"The authored count applies to the selected event occurrence. Generic meals, before meals and after meals do not establish a daily occurrence count; a named breakfast retains its existing cadence semantics.","source":"Take 1 tablet twice every meal","sourceR5Projection":"parsed-fhir-with-course","expected":{"genericMeal":true,"amount":{"value":1,"unit":"tab"},"count":2}},{"id":"B04-counted-ac","finding":"B04","kind":"inline-condition","expectedClinical":"The authored count applies to the selected event occurrence. Generic meals, before meals and after meals do not establish a daily occurrence count; a named breakfast retains its existing cadence semantics.","source":"Take 1 tablet twice every ac","sourceR5Projection":"parsed-fhir-with-course","expected":{"genericMeal":true,"amount":{"value":1,"unit":"tab"},"count":2}},{"id":"B04-counted-pc","finding":"B04","kind":"inline-condition","expectedClinical":"The authored count applies to the selected event occurrence. Generic meals, before meals and after meals do not establish a daily occurrence count; a named breakfast retains its existing cadence semantics.","source":"Take 1 tablet twice every pc","sourceR5Projection":"parsed-fhir-with-course","expected":{"genericMeal":true,"amount":{"value":1,"unit":"tab"},"count":2}},{"id":"B04-counted-breakfast","finding":"B04","kind":"inline-condition","expectedClinical":"The authored count applies to the selected event occurrence. Generic meals, before meals and after meals do not establish a daily occurrence count; a named breakfast retains its existing cadence semantics.","source":"Take 1 tablet twice every breakfast","sourceR5Projection":"parsed-fhir-with-course","expected":{"genericMeal":false,"amount":{"value":1,"unit":"tab"},"count":2}},{"id":"B06-prospective-half-day","finding":"B06","kind":"inline-condition","expectedClinical":"Preserve active 5 mL, six-hour cadence and strict temperature >38 C. The explicitly prospective half-day course is independent; the unmarked observation-duration control does not gain a treatment-course interpretation.","source":"Give 5 mL every 6 hours if temperature is over 38 C for the next half day","sourceR5Projection":"parsed-fhir-with-course","expected":{"amount":{"value":5,"unit":"mL"},"period":6,"periodUnit":"h","courseDays":0.5,"condition":{"name":"temperature","operation":"gt","value":38,"unit":"C"}}},{"id":"B06-prospective-decimal-control","finding":"B06","kind":"inline-condition","expectedClinical":"Preserve active 5 mL, six-hour cadence and strict temperature >38 C. The explicitly prospective half-day course is independent; the unmarked observation-duration control does not gain a treatment-course interpretation.","source":"Give 5 mL every 6 hours if temperature is over 38 C for the next 0.5 days","sourceR5Projection":"parsed-fhir-with-course","expected":{"amount":{"value":5,"unit":"mL"},"period":6,"periodUnit":"h","courseDays":0.5,"condition":{"name":"temperature","operation":"gt","value":38,"unit":"C"}}},{"id":"B06-unmarked-duration-control","finding":"B06","kind":"inline-condition","expectedClinical":"Preserve active 5 mL, six-hour cadence and strict temperature >38 C. The explicitly prospective half-day course is independent; the unmarked observation-duration control does not gain a treatment-course interpretation.","source":"Give 5 mL every 6 hours if temperature is over 38 C for half a day","sourceR5Projection":"parsed-fhir-with-course","expected":{"amount":{"value":5,"unit":"mL"},"period":6,"periodUnit":"h","courseDays":null,"authoredObservationDuration":"temperature is over 38 C for half a day"}},{"id":"B07-whole-and-equal-coding","finding":"B07","kind":"inline-condition","expectedClinical":"A complete nonstock whole PRN translation retains authority even when the same bytes occur on the Coding. A stock nominal alone does not erase the complete qualified Thai source.","r6":{"step":[{"component":[{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"ปวดศีรษะตามบันทึกคลินิก","_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"มีอาการปวดหัวตามบันทึกคลินิก"}]}]},"coding":[{"system":"http://snomed.info/sct","code":"25064002","display":"ปวดศีรษะตามบันทึกคลินิก","_display":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"มีอาการปวดหัวตามบันทึกคลินิก"}]}]}}]}]}]}]},"locales":["en","th-TH"],"expected":{"reasonText":"ปวดศีรษะตามบันทึกคลินิก","wholeLabel":"มีอาการปวดหัวตามบันทึกคลินิก","selectedText":"มีอาการปวดหัวตามบันทึกคลินิก","coding":"25064002"}},{"id":"B07-whole-without-coding-map-control","finding":"B07","kind":"inline-condition","expectedClinical":"A complete nonstock whole PRN translation retains authority even when the same bytes occur on the Coding. A stock nominal alone does not erase the complete qualified Thai source.","r6":{"step":[{"component":[{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"ปวดศีรษะตามบันทึกคลินิก","_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"มีอาการปวดหัวตามบันทึกคลินิก"}]}]},"coding":[{"system":"http://snomed.info/sct","code":"25064002","display":"ปวดศีรษะตามบันทึกคลินิก"}]}]}]}]},"locales":["en","th-TH"],"expected":{"reasonText":"ปวดศีรษะตามบันทึกคลินิก","wholeLabel":"มีอาการปวดหัวตามบันทึกคลินิก","selectedText":"มีอาการปวดหัวตามบันทึกคลินิก","coding":"25064002"}},{"id":"B07-stock-only-qualified-source-control","finding":"B07","kind":"inline-condition","expectedClinical":"A complete nonstock whole PRN translation retains authority even when the same bytes occur on the Coding. A stock nominal alone does not erase the complete qualified Thai source.","r6":{"step":[{"component":[{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"asNeeded":true,"asNeededFor":[{"text":"ปวดศีรษะตามบันทึกคลินิก","_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"ปวดศีรษะ"}]}]},"coding":[{"system":"http://snomed.info/sct","code":"25064002","display":"ปวดศีรษะตามบันทึกคลินิก","_display":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th-TH"},{"url":"content","valueString":"ปวดศีรษะ"}]}]}}]}]}]}]},"locales":["en","th-TH"],"expected":{"reasonText":"ปวดศีรษะตามบันทึกคลินิก","wholeLabel":"ปวดศีรษะ","selectedText":"ปวดศีรษะตามบันทึกคลินิก","coding":"25064002"}},{"id":"B08-stock-coordinated-daypart-control","finding":"B08","kind":"inline-condition","expectedClinical":"A coordinated morning and after-breakfast pair remains separate timing information. Without the connector, the more specific event may qualify the same broad morning occurrence under the existing HPSG owner.","source":"Take 1 tablet every morning and after breakfast","sourceR5Projection":"parsed-fhir-with-course","expected":{"separate":true,"amount":{"value":1,"unit":"tab"}}},{"id":"B08-stock-refined-daypart-control","finding":"B08","kind":"inline-condition","expectedClinical":"A coordinated morning and after-breakfast pair remains separate timing information. Without the connector, the more specific event may qualify the same broad morning occurrence under the existing HPSG owner.","source":"Take 1 tablet every morning after breakfast","sourceR5Projection":"parsed-fhir-with-course","expected":{"separate":false,"amount":{"value":1,"unit":"tab"}}},{"id":"B09-wound-itching","finding":"B09","kind":"inline-condition","expectedClinical":"The complete named condition retains its authored meaning. Wound itching differs from generic itching despite a shared code. Opaque or code-mismatched names stay whole and audited; a code-only state retains the existing code-based fallback.","r6":{"step":[{"component":[{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"condition":[{"code":{"coding":[{"code":"problem-presents"}]},"details":{"text":"Wound itching","coding":[{"system":"http://snomed.info/sct","code":"418363000"}]},"valueBoolean":true,"extension":[{"url":"urn:clinic:full627159-note","valueString":"retain the authored annotation"}]}]}]}]},"expected":{"name":"Wound itching","code":"418363000","thaiFinding":"คันแผล","expected":true}},{"id":"B09-generic-itching-control","finding":"B09","kind":"inline-condition","expectedClinical":"The complete named condition retains its authored meaning. Wound itching differs from generic itching despite a shared code. Opaque or code-mismatched names stay whole and audited; a code-only state retains the existing code-based fallback.","r6":{"step":[{"component":[{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"condition":[{"code":{"coding":[{"code":"problem-presents"}]},"details":{"text":"Itching","coding":[{"system":"http://snomed.info/sct","code":"418363000"}]},"valueBoolean":true,"extension":[{"url":"urn:clinic:full627159-note","valueString":"retain the authored annotation"}]}]}]}]},"expected":{"name":"Itching","code":"418363000","thaiFinding":"คัน","expected":true}},{"id":"B09-qualified-name-control","finding":"B09","kind":"inline-condition","expectedClinical":"The complete named condition retains its authored meaning. Wound itching differs from generic itching despite a shared code. Opaque or code-mismatched names stay whole and audited; a code-only state retains the existing code-based fallback.","r6":{"step":[{"component":[{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"condition":[{"code":{"coding":[{"code":"problem-presents"}]},"details":{"text":"Wound itching after dressing change","coding":[{"system":"http://snomed.info/sct","code":"418363000"}]},"valueBoolean":true,"extension":[{"url":"urn:clinic:full627159-note","valueString":"retain the authored annotation"}]}]}]}]},"expected":{"name":"Wound itching after dressing change","code":"418363000","thaiFinding":null,"expected":true}},{"id":"B09-mismatched-known-name-control","finding":"B09","kind":"inline-condition","expectedClinical":"The complete named condition retains its authored meaning. Wound itching differs from generic itching despite a shared code. Opaque or code-mismatched names stay whole and audited; a code-only state retains the existing code-based fallback.","r6":{"step":[{"component":[{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"condition":[{"code":{"coding":[{"code":"problem-presents"}]},"details":{"text":"Wound itching","coding":[{"system":"http://snomed.info/sct","code":"271807003"}]},"valueBoolean":true,"extension":[{"url":"urn:clinic:full627159-note","valueString":"retain the authored annotation"}]}]}]}]},"expected":{"name":"Wound itching","code":"271807003","thaiFinding":null,"expected":true}},{"id":"B09-code-only-control","finding":"B09","kind":"inline-condition","expectedClinical":"The complete named condition retains its authored meaning. Wound itching differs from generic itching despite a shared code. Opaque or code-mismatched names stay whole and audited; a code-only state retains the existing code-based fallback.","r6":{"step":[{"component":[{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"condition":[{"code":{"coding":[{"code":"problem-presents"}]},"details":{"text":"418363000","coding":[{"system":"http://snomed.info/sct","code":"418363000"}]},"valueBoolean":true,"extension":[{"url":"urn:clinic:full627159-note","valueString":"retain the authored annotation"}]}]}]}]},"expected":{"name":"418363000","code":"418363000","thaiFinding":"คัน","expected":true}},{"id":"B10-thai-rate-unit","finding":"B10","kind":"inline-condition","expectedClinical":"Retain the exact authored 100-unit rate. A selected registered Thai or neutral unit label is covered; an opaque authored suffix remains untranslated even if its physical dimension might be inferred.","r6":{"step":[{"component":[{"method":{"text":"Infuse"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":500,"unit":"mL"},"rateQuantity":{"value":100,"unit":"มิลลิลิตร/ชั่วโมง","extension":[{"url":"urn:clinic:full627159-note","valueString":"retain the authored annotation"}]}}]}]}]},"expected":{"rate":{"value":100,"unit":"มิลลิลิตร/ชั่วโมง"},"targetLocale":"th","rateUnitNeedsTranslation":false}},{"id":"B10-neutral-rate-unit-control","finding":"B10","kind":"inline-condition","expectedClinical":"Retain the exact authored 100-unit rate. A selected registered Thai or neutral unit label is covered; an opaque authored suffix remains untranslated even if its physical dimension might be inferred.","r6":{"step":[{"component":[{"method":{"text":"Infuse"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":500,"unit":"mL"},"rateQuantity":{"value":100,"unit":"mL/h","extension":[{"url":"urn:clinic:full627159-note","valueString":"retain the authored annotation"}]}}]}]}]},"expected":{"rate":{"value":100,"unit":"mL/h"},"targetLocale":"th","rateUnitNeedsTranslation":false}},{"id":"B10-foreign-rate-unit-control","finding":"B10","kind":"inline-condition","expectedClinical":"Retain the exact authored 100-unit rate. A selected registered Thai or neutral unit label is covered; an opaque authored suffix remains untranslated even if its physical dimension might be inferred.","r6":{"step":[{"component":[{"method":{"text":"Infuse"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":500,"unit":"mL"},"rateQuantity":{"value":100,"unit":"mL/clinic-hour-label","extension":[{"url":"urn:clinic:full627159-note","valueString":"retain the authored annotation"}]}}]}]}]},"expected":{"rate":{"value":100,"unit":"mL/clinic-hour-label"},"targetLocale":"th","rateUnitNeedsTranslation":true}},{"id":"B11-celsius-symbol","finding":"B11","kind":"inline-condition","expectedClinical":"The live temperature >38 comparison retains the exact authored unit. Cel is supported neutral Celsius notation; an unknown unit word remains unchanged and flagged. No numeric or unit conversion is licensed.","r6":{"step":[{"component":[{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"condition":[{"code":{"text":"temperature","coding":[{"system":"http://loinc.org","code":"8310-5","display":"Body temperature"}]},"operation":"gt","valueQuantity":{"value":38,"unit":"Cel"},"extension":[{"url":"urn:clinic:full627159-note","valueString":"retain the authored annotation"}]}]}]}]},"expected":{"name":"temperature","operation":"gt","value":38,"unit":"Cel","targetLocale":"en","unitNeedsTranslation":false}},{"id":"B11-unknown-temperature-unit-control","finding":"B11","kind":"inline-condition","expectedClinical":"The live temperature >38 comparison retains the exact authored unit. Cel is supported neutral Celsius notation; an unknown unit word remains unchanged and flagged. No numeric or unit conversion is licensed.","r6":{"step":[{"component":[{"method":{"text":"Take"},"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d","timeOfDay":["08:00:00"]}},"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"condition":[{"code":{"text":"temperature","coding":[{"system":"http://loinc.org","code":"8310-5","display":"Body temperature"}]},"operation":"gt","valueQuantity":{"value":38,"unit":"clinic-degree-label"},"extension":[{"url":"urn:clinic:full627159-note","valueString":"retain the authored annotation"}]}]}]}]},"expected":{"name":"temperature","operation":"gt","value":38,"unit":"clinic-degree-label","targetLocale":"en","unitNeedsTranslation":true}},{"id":"B12-coded-left-broader-label","finding":"B12","kind":"inline-condition","expectedClinical":"Preserve the selected Site code and complete whole-label authority. A broader registered eye label must retain the selected coded side in the exported whole translation. Complete/opaque labels remain whole; an explicitly selected right-side code keeps its own authority.","source":"Instill 1 drop into the left eye daily","sourceR5Projection":"parsed-fhir-with-course","options":{"siteCodeSelections":{"canonical":"left eye","resolution":{"text":"left eye","coding":{"system":"http://snomed.info/sct","code":"1290031003"},"i18n":{"en":"eye"}}}},"expected":{"siteCode":"1290031003","selectedLabel":"eye","wholeSiteTranslation":"left eye","amount":{"value":1,"unit":"drop"}}},{"id":"B12-complete-left-label-control","finding":"B12","kind":"inline-condition","expectedClinical":"Preserve the selected Site code and complete whole-label authority. A broader registered eye label must retain the selected coded side in the exported whole translation. Complete/opaque labels remain whole; an explicitly selected right-side code keeps its own authority.","source":"Instill 1 drop into the left eye daily","sourceR5Projection":"parsed-fhir-with-course","options":{"siteCodeSelections":{"canonical":"left eye","resolution":{"text":"left eye","coding":{"system":"http://snomed.info/sct","code":"1290031003"},"i18n":{"en":"left eye"}}}},"expected":{"siteCode":"1290031003","selectedLabel":"left eye","wholeSiteTranslation":"left eye","amount":{"value":1,"unit":"drop"}}},{"id":"B12-opaque-whole-label-control","finding":"B12","kind":"inline-condition","expectedClinical":"Preserve the selected Site code and complete whole-label authority. A broader registered eye label must retain the selected coded side in the exported whole translation. Complete/opaque labels remain whole; an explicitly selected right-side code keeps its own authority.","source":"Instill 1 drop into the left eye daily","sourceR5Projection":"parsed-fhir-with-course","options":{"siteCodeSelections":{"canonical":"left eye","resolution":{"text":"left eye","coding":{"system":"http://snomed.info/sct","code":"1290031003"},"i18n":{"en":"the supplied ocular target"}}}},"expected":{"siteCode":"1290031003","selectedLabel":"the supplied ocular target","wholeSiteTranslation":"the supplied ocular target","amount":{"value":1,"unit":"drop"}}},{"id":"B12-selected-right-control","finding":"B12","kind":"inline-condition","expectedClinical":"Preserve the selected Site code and complete whole-label authority. A broader registered eye label must retain the selected coded side in the exported whole translation. Complete/opaque labels remain whole; an explicitly selected right-side code keeps its own authority.","source":"Instill 1 drop into the left eye daily","sourceR5Projection":"parsed-fhir-with-course","options":{"siteCodeSelections":{"canonical":"left eye","resolution":{"text":"right eye","coding":{"system":"http://snomed.info/sct","code":"1290032005"},"i18n":{"en":"eye"}}}},"expected":{"siteCode":"1290032005","selectedLabel":"eye","wholeSiteTranslation":"right eye","amount":{"value":1,"unit":"drop"}}}];

const review627159BQuery = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2
};
function review627159BViews(fixture: Review627159BFixture): {
  parsed?: ReturnType<typeof review627159BApi.parseSig>; inputs: Review627159BInput[]
} {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  if (fixture.native) {
    const native = fresh(fixture.native), before = structuredClone(native);
    const projection = review627159BApi.projectCanonicalCourse(native);
    expect(native).toStrictEqual(before);
    return { inputs: [native, fresh(projection.fhir), fresh(projection.fhirNext)] };
  }
  if (fixture.source) {
    const parsed = fixture.options
      ? review627159BApi.parseSig(fixture.source, fixture.options)
      : review627159BApi.parseSig(fixture.source);
    return { parsed, inputs: [parsed.meta.canonical.course!,
      fresh(review627159BApi.toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)] };
  }
  if (fixture.r6) {
    const wire = fresh(fixture.r6), before = structuredClone(wire);
    const native = review627159BApi.importCanonicalCourse(wire);
    const r5 = review627159BApi.toFhirR5Dosages(wire);
    expect(wire).toStrictEqual(before);
    return { inputs: [native, fresh(r5), fresh(wire)] };
  }
  const row = fresh(fixture.r5), before = structuredClone(row);
  const native = review627159BApi.importCanonicalCourse(row);
  const projection = review627159BApi.projectCanonicalCourse(native);
  expect(row).toStrictEqual(before);
  return { inputs: [native, fresh(row), fresh(projection.fhirNext)] };
}
function review627159BEach(indices: readonly number[], check: (
  fixture: Review627159BFixture, input: Review627159BInput,
  course: ReturnType<typeof review627159BApi.importCanonicalCourse>, form: number
) => void): void {
  for (const index of indices) {
    const fixture = review627159BFixtures[index], original = structuredClone(fixture);
    const { parsed, inputs } = review627159BViews(fixture), parsedBefore = structuredClone(parsed);
    expect(inputs).toHaveLength(3);
    for (const [form, input] of inputs.entries()) {
      const before = structuredClone(input), course = review627159BApi.importCanonicalCourse(input);
      const courseBefore = structuredClone(course);
      check(fixture, input, course, form);
      expect(input).toStrictEqual(before);
      expect(course).toStrictEqual(courseBefore);
    }
    expect(parsed).toStrictEqual(parsedBefore);
    expect(fixture).toStrictEqual(original);
  }
}
function review627159BContext(source: string,
  options?: Parameters<typeof review627159BApi.parseSig>[1]): Review627159BContext {
  const tokens = review627159BTokenize(source, options);
  return { state: new Review627159BParserState(source, tokens), tokens, options,
    limit: tokens.length, dateSpans: [], clinicalCache: {}, deps: {} } as Review627159BContext;
}

describe("FULL6271593562 complete minor clinical owners", () => {
  it("B01 retains a translated rate unit without inventing its missing numeric value", () => {
    review627159BEach([0, 1, 2], (fixture, input, course) => {
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts[0].quantity).toMatchObject(fixture.expected.amount);
      const rate = members[0].amounts[0].rate;
      expect(rate).toMatchObject(fixture.expected.rate);
      expect(rate?.value).toBe(fixture.expected.numericRate === null ? undefined : fixture.expected.numericRate);
      const text = review627159BApi.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(text).toContain(fixture.expected.selectedUnit);
      if (fixture.expected.numericRate === null) {
        expect(text).toContain("500 มิลลิลิตร");
        expect(text).toContain("อัตราการให้ยา: ไม่ระบุค่า " + fixture.expected.selectedUnit);
        expect(text.split(fixture.expected.selectedUnit)).toHaveLength(2);
      }
      else expect(text).toMatch(/อัตราการให้ยา:\s*100\s*mL\/h\b/u);
    });
  });

  it("B02 keeps an independent member end out of an inferred stage day range", () => {
    review627159BEach([3, 4], (fixture, input, course) => {
      expect(course.stages).toHaveLength(1);
      const stage = course.stages[0], member = stage.administrations[0];
      expect(stage.start).toMatchObject({ anchor: "treatment-day-start", displacement: { value: 1 } });
      expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.courseLength?.value).toBe(3);
      const text = review627159BApi.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      if (fixture.expected.hasIndependentEnd) {
        expect(member.phaseEnd).toMatchObject({ anchor: "treatment-day-start", displacement: { value: 2 } });
        expect(text).not.toContain("Days 2–4");
        expect(text).toContain("From day 2 onward");
        expect(text).toMatch(/\bUntil 2 days after the start of the first treatment day\b/iu);
      } else {
        expect(member.phaseEnd).toBeUndefined();
        expect(text).toContain("Days 2–4");
      }
      const options = { ...review627159BQuery, ...fixture.query }, before = structuredClone(options);
      expect(review627159BApi.nextDueDoses(input, options)).toEqual(fixture.expected.expectedDue);
      expect(options).toStrictEqual(before);
    });
  });

  it("B03 retains a selected primitive translation on a reference-only site", () => {
    review627159BEach([5, 6], (fixture, input, course) => {
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].siteReference?.reference).toBe("BodyStructure/selected-target");
      expect(members[0].siteReference).toEqual(fixture.expected.siteReference);
      expect(members[0].amounts[0].quantity).toMatchObject(fixture.expected.amount);
      for (const style of ["short", "long"] as const)
        expect(review627159BApi.formatSig(input, style, { locale: "th", realizationMode: "normalized" }))
          .toContain(fixture.expected.thaiSite);
    });
  });

  it("B04 keeps counted generic meals unresolved without inventing a daily cadence", () => {
    for (const index of [7, 8, 9, 10]) {
      const fixture = review627159BFixtures[index], context = review627159BContext(fixture.source);
      const start = context.tokens.findIndex(token => token.original.toLowerCase() === "twice");
      expect(start).toBeGreaterThanOrEqual(0);
      const cadence = review627159BCountFrequency(context, start);
      expect(cadence?.end).toBe(context.tokens.length);
      if (fixture.expected.genericMeal) {
        expect(cadence?.unresolved).toBe(true);
        expect(cadence?.schedule).toEqual({});
      } else {
        expect(cadence?.unresolved).toBeUndefined();
        expect(cadence?.schedule).toMatchObject({ frequency: 2, period: 1, periodUnit: "d", when: ["CM"] });
      }
    }
  });

  it("B05 discounts a configured compound only for the same complete route meaning", () => {
    const source = "nasal inhalation";
    const inhaled = review627159BApi.RouteCode["Respiratory tract route (qualifier value)"];
    const nasal = review627159BApi.RouteCode["Nasal route"];
    for (const compoundCode of [inhaled, nasal]) {
      const options = { routeMap: { nasal: inhaled, inhalation: inhaled, "nasal inhalation": compoundCode } };
      const context = review627159BContext(source, options);
      const rule = review627159BRouteRule(), first = rule.match(context, 0), second = rule.match(context, 1);
      const left = first.find(sign => sign.span.end === 1)!;
      const right = second.find(sign => sign.span.end === 2)!;
      const compound = first.find(sign => sign.span.end === 2)!;
      expect(left?.synsem.head.route?.code).toBe(inhaled);
      expect(right?.synsem.head.route?.code).toBe(inhaled);
      expect(compound?.synsem.head.route?.code).toBe(compoundCode);
      const selected = review627159BRouteCover(new Map([[0, first], [1, second]]), left, right);
      // The configured whole owns its lexical meaning; ranking does not relabel either daughter.
      expect(selected).toBe(compound);
      for (const governor of ["", "by ", "via "]) {
        const parsed = review627159BApi.parseSig("Use 1 puff " + governor + "nasal inhalation daily", options);
        expect(parsed.fhir[0].route?.coding?.[0].code).toBe(compoundCode);
        const detached = <T>(value: T): T => JSON.parse(JSON.stringify(value));
        for (const input of [parsed.meta.canonical.course!,
          detached(review627159BApi.toFhirR5Dosages(parsed.fhir, parsed.course)), detached(parsed.fhirNext)]) {
          expect(review627159BApi.importCanonicalCourse(input).stages[0].administrations[0].route?.coding?.[0].code).toBe(compoundCode);
          const en = review627159BApi.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
          const th = review627159BApi.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
          console.info("C37-M16", governor, compoundCode, en, th);
          expect(en).toBe(compoundCode === nasal ? "Use 1 puff via nasal route once daily." : "Use 1 puff via inhalation once daily.");
          expect(th).toBe(compoundCode === nasal ? "ใช้ครั้งละ 1 พัฟ ทางจมูก วันละครั้ง." : "ใช้ครั้งละ 1 พัฟ โดยการสูด วันละครั้ง.");
          const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
            timeZone: "UTC", frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } }, limit: 1 };
          expect(review627159BApi.nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00"]);
          expect(review627159BApi.calculateTotalUnits({ ...query, dosage: input,
            durationValue: 1, durationUnit: review627159BApi.FhirPeriodUnit.Day }).totalUnits).toBe(1);
        }
      }
    }
  });

  it("B06 keeps a prospective half-day course separate from an observation duration", () => {
    review627159BEach([11, 12, 13], (fixture, input, course) => {
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], repeat = member.schedule?.recurrence;
      expect(member.amounts[0].quantity).toMatchObject(fixture.expected.amount);
      expect(repeat).toMatchObject({ period: 6, periodUnit: "h" });
      if (fixture.expected.courseDays === null) {
        expect(repeat?.courseLength).toBeUndefined();
        expect(member.predicate).toMatchObject({ text: fixture.expected.authoredObservationDuration });
      } else {
        expect(repeat?.courseLength?.value).toBe(0.5);
        expect(member.predicate).toMatchObject({ kind: "measurement", ...fixture.expected.condition });
        expect(review627159BApi.evaluateMedicationCondition(member.predicate!, { temperature: 39 })).toBe(true);
        expect(review627159BApi.evaluateMedicationCondition(member.predicate!, { temperature: 38 })).toBe(false);
        for (const locale of ["en", "th"] as const) {
          const text = review627159BApi.formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(text).toContain(locale === "en" ? "for 0.5 days" : "เป็นเวลา 0.5 วัน");
          expect(text).toMatch(locale === "en" ? /(?<![\d.])5\s*mL\b/iu : /(?<![\d.])5\s*(?:มล\.?|มิลลิลิตร|mL)/iu);
          expect(text).toMatch(locale === "en" ? /every 6 hours\b/iu : /ทุก\s*6\s*ชั่วโมง/u);
          expect(text).toMatch(/(?:>(?!=)|\bover\b|\babove\b|\bgreater than\b|มากกว่า|สูงกว่า|เกิน)\s*38\s*°?\s*(?:C\b|องศาเซลเซียส)/iu);
          expect(text).not.toMatch(/(?:\bnot\b|ไม่)\s*(?:>|over|above|greater than|มากกว่า|สูงกว่า|เกิน)\s*38/iu);
        }
      }
    });
  });

  it("B07 preserves a complete PRN translation even when its coding label is identical", () => {
    review627159BEach([14, 15, 16], (fixture, input, course) => {
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].asNeeded).toBe(true);
      expect(members[0].syntax?.prn?.reason).toMatchObject({
        text: fixture.expected.reasonText, coding: { code: fixture.expected.coding }
      });
      const text = review627159BApi.formatSig(input, "long", { locale: "th-TH", realizationMode: "normalized" });
      expect(text).toContain(fixture.expected.selectedText);
      expect(text.split(fixture.expected.selectedText).length - 1).toBe(1);
    });
  });

  it("B08 uses provider-owned conjunction facts while retaining stock daypart scope", () => {
    const pack = review627159BApi.getMedicationLexerLocalePack("en")!;
    expect(pack).toBeDefined();
    for (const connector of ["and", "or"]) {
      const source = "morning " + connector + " after breakfast";
      const tokens = review627159BLexInput(source);
      const selected = tokens.find(token => token.original.toLowerCase() === connector)!;
      expect(selected?.canonical).toBe(connector);
      const original = structuredClone(tokens);
      const supplied = tokens.map(token => token === selected
        ? { ...token, original: "external_connector", lower: "external_connector", canonical: "or" } : token);
      const before = structuredClone(supplied), completed = pack.apply(supplied, source);
      const retained = completed.find(token => token.sourceStart === selected.sourceStart && token.sourceEnd === selected.sourceEnd);
      expect(retained).toMatchObject({
        original: connector, lower: connector, canonical: "or",
        sourceStart: selected.sourceStart, sourceEnd: selected.sourceEnd
      });
      expect(supplied).toStrictEqual(before);
      expect(tokens).toStrictEqual(original);
    }
    review627159BEach([17, 18], (fixture, _input, course) => {
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts[0].quantity).toMatchObject(fixture.expected.amount);
      expect([...(members[0].schedule?.recurrence?.anchors ?? [])].sort())
        .toEqual(fixture.expected.separate ? ["MORN", "PCM"] : ["PCM"]);
    });
  });

  it("B09 distinguishes a complete registered finding name from its generic code", () => {
    review627159BEach([19, 20, 21, 22, 23], (fixture, input, course) => {
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].predicate).toMatchObject({
        kind: "state", name: fixture.expected.name, expected: true,
        finding: { system: "http://snomed.info/sct", code: fixture.expected.code }
      });
      const text = review627159BApi.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(text).toContain(fixture.expected.thaiFinding ?? fixture.expected.name);
      if (fixture.expected.thaiFinding === "คัน") expect(text).not.toContain("แผล");
      expect(review627159BApi.hasUntranslatedText(input, "th")).toBe(fixture.expected.thaiFinding === null);
    });
    expect(review627159BFinding("Wound itching", { system: "http://snomed.info/sct", code: "271807003" }))
      .toBeUndefined();
    expect(review627159BFinding("Wound itching", { system: "urn:clinic:other", code: "418363000" }))
      .toBeUndefined();
  });

  it("B10 audits the selected time-unit labels without invoking their renderer", () => {
    review627159BEach([24, 25, 26], (fixture, input, course) => {
      expect(course.stages[0].administrations[0].amounts[0].rate).toMatchObject(fixture.expected.rate);
      expect(review627159BApi.formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain(fixture.expected.rate.unit);
      expect(review627159BApi.hasUntranslatedText(input, fixture.expected.targetLocale))
        .toBe(fixture.expected.rateUnitNeedsTranslation);
    });
    const previous = review627159BApi.getRegisteredSigLocalizations().find(value => value.locale === "th")!;
    expect(previous.course).toBeDefined();
    let calls = 0;
    review627159BApi.registerSigLocalization({ ...previous, course: {
      ...previous.course!, timeUnitLabels: { h: ["ชั่วโมงที่เลือก"] },
      timeUnit(unit, value) { calls += 1; return previous.course!.timeUnit(unit, value); }
    } });
    try {
      const wire = structuredClone(review627159BFixtures[24].r6);
      wire.step[0].component[0].doseAndRate[0].rateQuantity.unit = "มิลลิลิตร/ชั่วโมงที่เลือก";
      const before = structuredClone(wire);
      expect(review627159BApi.hasUntranslatedText(wire, "th")).toBe(false);
      expect(calls).toBe(0);
      expect(review627159BApi.resolveSigLocalization("zz-review")).toBeUndefined();
      expect(review627159BApi.hasUntranslatedText(wire, "zz-review")).toBe(true);
      expect(calls).toBe(0);
      expect(wire).toStrictEqual(before);
    } finally {
      review627159BApi.registerSigLocalization(previous);
    }
  });

  it("B11 treats UCUM Cel as a neutral comparison unit without hiding an unknown unit", () => {
    review627159BEach([27, 28], (fixture, input, course) => {
      const predicate = course.stages[0].administrations[0].predicate;
      expect(predicate).toMatchObject({ kind: "measurement", name: "temperature", operation: "gt",
        value: 38, unit: fixture.expected.unit });
      expect(review627159BApi.evaluateMedicationCondition(predicate!, { temperature: 39 })).toBe(true);
      expect(review627159BApi.evaluateMedicationCondition(predicate!, { temperature: 38 })).toBe(false);
      const text = review627159BApi.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text.toLowerCase()).toContain("temperature > 38 " + fixture.expected.unit.toLowerCase());
      expect(review627159BApi.hasUntranslatedText(input, "en")).toBe(fixture.expected.unitNeedsTranslation);
    });
  });

  it("B12 keeps typed laterality around a broader label and preserves complete selected wording", () => {
    review627159BEach([29, 30, 31, 32], (fixture, input, course) => {
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].target?.coding).toContainEqual(expect.objectContaining({ code: fixture.expected.siteCode }));
      expect(members[0].amounts[0].quantity).toMatchObject(fixture.expected.amount);
      const projection = review627159BApi.projectCanonicalCourse(course);
      const r5 = JSON.parse(JSON.stringify(projection.fhir)) as typeof projection.fhir;
      const r6 = JSON.parse(JSON.stringify(projection.fhirNext)) as typeof projection.fhirNext;
      expect(r5).toHaveLength(1);
      expect(r6.step).toHaveLength(1);
      expect(r6.step![0].component).toHaveLength(1);
      // Whole Site wording belongs to the concept's primitive companion, not
      // to a Coding display or a preview that can recover the coded side.
      for (const site of [r5[0].site, r6.step![0].component![0].site?.concept]) {
        expect(site?.coding).toContainEqual(expect.objectContaining({ code: fixture.expected.siteCode }));
        expect(site?._text).toBeDefined();
        const labels = (site?._text?.extension ?? [])
          .filter(extension => extension.url === "http://hl7.org/fhir/StructureDefinition/translation" &&
            extension.extension?.some(part => part.url === "lang" && part.valueCode === "en"))
          .map(extension => extension.extension?.find(part => part.url === "content")?.valueString);
        expect(labels).toStrictEqual([fixture.expected.wholeSiteTranslation]);
      }
      for (const style of ["short", "long"] as const) {
        const text = review627159BApi.formatSig(input, style, { locale: "en", realizationMode: "normalized" });
        expect(text).toContain(fixture.expected.wholeSiteTranslation);
        expect(text.split(fixture.expected.wholeSiteTranslation).length - 1).toBe(1);
      }
    });
  });
});

import * as review627484Api from "../src";

describe("FULL6274849664 Review clinical owners", () => {
  type Input = Parameters<typeof review627484Api.importCanonicalCourse>[0];
  type Course = ReturnType<typeof review627484Api.importCanonicalCourse>;
  type Member = Course["stages"][number]["administrations"][number];
  type Fixture = Record<string, any>;

  // Independent operands and clinical expectations. Wire projections are serialized
  // and read back, so in-memory parser metadata cannot satisfy the wire assertions.
  const fixtures: Fixture[] = [
    {"id":"I01-left","finding":"I01","r6":{"step":[{"component":[{"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"condition":[{"text":"itching on skin at left knee","extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic","extension":[{"url":"predicate","extension":[{"url":"kind","valueCode":"state"},{"url":"name","valueString":"itching on skin at left knee"},{"url":"text","valueString":"itching on skin at left knee"},{"url":"expected","valueBoolean":true},{"url":"finding","valueCoding":{"system":"http://snomed.info/sct","code":"418363000:363698007=181469002"}},{"url":"wording","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching on skin at left knee"},{"url":"coding","valueCoding":{"system":"http://snomed.info/sct","code":"418363000:363698007=181469002"}}]}]}]}]}]}]}]},"expected":{"predicate":{"kind":"state","name":"itching on skin at left knee","text":"itching on skin at left knee","expected":true,"finding":{"system":"http://snomed.info/sct","code":"418363000:363698007=181469002"}},"leftComparison":"equivalent","dose":{"value":1,"unit":"tab"},"daily":true}},
    {"id":"I01-right","finding":"I01","r6":{"step":[{"component":[{"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"condition":[{"text":"itching on skin at right knee","extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic","extension":[{"url":"predicate","extension":[{"url":"kind","valueCode":"state"},{"url":"name","valueString":"itching on skin at right knee"},{"url":"text","valueString":"itching on skin at right knee"},{"url":"expected","valueBoolean":true},{"url":"finding","valueCoding":{"system":"http://snomed.info/sct","code":"418363000:363698007=181469002"}},{"url":"wording","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itching on skin at right knee"},{"url":"coding","valueCoding":{"system":"http://snomed.info/sct","code":"418363000:363698007=181469002"}}]}]}]}]}]}]}]},"expected":{"predicate":{"kind":"state","name":"itching on skin at right knee","text":"itching on skin at right knee","expected":true,"finding":{"system":"http://snomed.info/sct","code":"418363000:363698007=181469002"}},"leftComparison":"different","dose":{"value":1,"unit":"tab"},"daily":true}},
    {"id":"I01-left-alias","finding":"I01","r6":{"step":[{"component":[{"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"condition":[{"text":"itch on skin at left knee","extension":[{"url":"urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic","extension":[{"url":"predicate","extension":[{"url":"kind","valueCode":"state"},{"url":"name","valueString":"itch on skin at left knee"},{"url":"text","valueString":"itch on skin at left knee"},{"url":"expected","valueBoolean":true},{"url":"finding","valueCoding":{"system":"http://snomed.info/sct","code":"418363000:363698007=181469002"}},{"url":"wording","extension":[{"url":"role","valueCode":"condition"},{"url":"text","valueString":"itch on skin at left knee"},{"url":"coding","valueCoding":{"system":"http://snomed.info/sct","code":"418363000:363698007=181469002"}}]}]}]}]}]}]}]},"expected":{"predicate":{"kind":"state","name":"itch on skin at left knee","text":"itch on skin at left knee","expected":true,"finding":{"system":"http://snomed.info/sct","code":"418363000:363698007=181469002"}},"leftComparison":"equivalent","dose":{"value":1,"unit":"tab"},"daily":true}},
    {"id":"I06-right","finding":"I06","source":"หยอดตาซ้าย 1 หยด และขวา 2 หยด","options":{"locale":"th"},"expected":{"amounts":[{"value":1,"unit":"drop"},{"value":2,"unit":"drop"}],"siteCodes":["1290031003","1290032005"],"conjunction":true,"noAuthoredFrequencyOrClock":true}},
    {"id":"I06-left","finding":"I06","source":"หยอดตาขวา 1 หยด และซ้าย 2 หยด","options":{"locale":"th"},"expected":{"amounts":[{"value":1,"unit":"drop"},{"value":2,"unit":"drop"}],"siteCodes":["1290032005","1290031003"],"conjunction":true,"noAuthoredFrequencyOrClock":true}},
    {"id":"I06-explicit","finding":"I06","source":"หยอดตาซ้าย 1 หยด และตาขวา 2 หยด","options":{"locale":"th"},"expected":{"amounts":[{"value":1,"unit":"drop"},{"value":2,"unit":"drop"}],"siteCodes":["1290031003","1290032005"],"conjunction":true,"noAuthoredFrequencyOrClock":true}},
    {"id":"I06-side-phrase","finding":"I06","source":"หยอดตาซ้าย 1 หยด และข้าง ขวา 2 หยด","options":{"locale":"th"},"expected":{"amounts":[{"value":1,"unit":"drop"},{"value":2,"unit":"drop"}],"siteCodes":["1290031003","1290032005"],"conjunction":true,"noAuthoredFrequencyOrClock":true}},
    {"id":"I07-material-time-water","finding":"I07","source":"Sprinkle the granules in applesauce before breakfast with water","expected":{"action":"sprinkle","object":"the granules","material":{"role":"material","text":"applesauce","relation":"in"},"time":{"role":"time","text":"breakfast","normalized":"CM","relation":"before"},"water":{"role":"substance","text":"water","relation":"with","coding":{"code":"11713004"}},"noMedicationAmount":true}},
    {"id":"I07-time-first","finding":"I07","source":"Sprinkle the granules before breakfast in applesauce with water","expected":{"action":"sprinkle","object":"the granules","material":{"role":"material","text":"applesauce","relation":"in"},"time":{"role":"time","text":"breakfast","normalized":"CM","relation":"before"},"water":{"role":"substance","text":"water","relation":"with","coding":{"code":"11713004"}},"noMedicationAmount":true}},
    {"id":"I07-single","finding":"I07","source":"Sprinkle the granules in applesauce","expected":{"action":"sprinkle","object":"the granules","material":{"role":"material","text":"applesauce","relation":"in"},"time":null,"water":null,"noMedicationAmount":true}},
    {"id":"I07-selected-whole","finding":"I07","source":"Sprinkle the granules in applesauce before breakfast with water","options":{"instructionConceptMap":{"applesauce before breakfast with water":{"code":"whole-mixture","display":"applesauce before breakfast with water","role":"material","i18n":{"en":"applesauce before breakfast with water"}}}},"expected":{"action":"sprinkle","object":"the granules","material":{"role":"material","text":"applesauce before breakfast with water","relation":"in","conceptId":"whole-mixture"},"time":null,"water":null,"noMedicationAmount":true}},
    {"id":"B01-thai-short","finding":"B01","source":"Take 1 tablet daily if ความดันตัวล่าง < 60 mmHg","expected":{"name":"dbp","kind":"measurement","operation":"lt","value":60,"unit":"mmHg","text":"ความดันตัวล่าง < 60 mmHg","outcomes":[{"observed":{"dbp":55},"value":true},{"observed":{"dbp":60},"value":false},{"observed":{"dbp":65},"value":false},{"observed":{"sbp":55},"unknown":true},{"observed":{"dbp":65,"ความดันตัวล่าง":55},"value":false}]}},
    {"id":"B01-thai-long","finding":"B01","source":"Take 1 tablet daily if ความดันโลหิตตัวล่าง < 60 mmHg","expected":{"name":"dbp","kind":"measurement","operation":"lt","value":60,"unit":"mmHg","text":"ความดันโลหิตตัวล่าง < 60 mmHg","outcomes":[{"observed":{"dbp":55},"value":true},{"observed":{"dbp":60},"value":false},{"observed":{"dbp":65},"value":false},{"observed":{"sbp":55},"unknown":true},{"observed":{"dbp":65,"ความดันโลหิตตัวล่าง":55},"value":false}]}},
    {"id":"B01-english","finding":"B01","source":"Take 1 tablet daily if diastolic BP < 60 mmHg","expected":{"name":"dbp","kind":"measurement","operation":"lt","value":60,"unit":"mmHg","text":"diastolic BP < 60 mmHg","outcomes":[{"observed":{"dbp":55},"value":true},{"observed":{"dbp":60},"value":false},{"observed":{"dbp":65},"value":false},{"observed":{"sbp":55},"unknown":true},{"observed":{"dbp":65,"diastolic BP":55},"value":false}]}},
    {"id":"B01-systolic","finding":"B01","source":"Take 1 tablet daily if ความดันตัวบน < 60 mmHg","expected":{"name":"sbp","kind":"measurement","operation":"lt","value":60,"unit":"mmHg","text":"ความดันตัวบน < 60 mmHg","outcomes":[{"observed":{"sbp":55},"value":true},{"observed":{"sbp":60},"value":false},{"observed":{"sbp":65},"value":false},{"observed":{"dbp":55},"unknown":true},{"observed":{"sbp":65,"ความดันตัวบน":55},"value":false}]}},
    {"id":"B02-fronted","finding":"B02","source":"With or after meals, take 1 tablet daily","expected":{"integrated":true,"branches":[{"anchor":"C","time":"08:00"},{"anchor":"PC","time":"09:00"}],"quantity":{"value":1,"unit":"tab"},"daily":true,"noAuthoredClock":true,"quantityForTwoDays":{"totalUnits":2,"unit":"tab"},"unselectedError":"alternative-choice-required"}},
    {"id":"B02-postfix","finding":"B02","source":"Take 1 tablet daily with or after meals","expected":{"integrated":true,"branches":[{"anchor":"C","time":"08:00"},{"anchor":"PC","time":"09:00"}],"quantity":{"value":1,"unit":"tab"},"daily":true,"noAuthoredClock":true,"quantityForTwoDays":{"totalUnits":2,"unit":"tab"},"unselectedError":"alternative-choice-required"}},
    {"id":"B02-front-separate","finding":"B02","source":"With or after meals. Take 1 tablet daily","expected":{"integrated":false,"branches":[],"quantity":{"value":1,"unit":"tab"},"daily":true,"noAuthoredClock":true,"oneUnanchoredAdministration":true}},
    {"id":"B02-post-separate","finding":"B02","source":"Take 1 tablet daily. With or after food","expected":{"integrated":false,"branches":[],"quantity":{"value":1,"unit":"tab"},"daily":true,"noAuthoredClock":true,"oneUnanchoredAdministration":true}},
    {"id":"B03-ellipsis","finding":"B03","source":"Apply 2 g to left arm and right 1 g daily","expected":{"amounts":[{"value":2,"unit":"g"},{"value":1,"unit":"g"}],"siteCodes":["53120007:272741003=7771000","53120007:272741003=24028007"],"conjunction":true,"daily":true}},
    {"id":"B03-explicit","finding":"B03","source":"Apply 2 g to left arm and 1 g to right arm daily","expected":{"amounts":[{"value":2,"unit":"g"},{"value":1,"unit":"g"}],"siteCodes":["53120007:272741003=7771000","53120007:272741003=24028007"],"conjunction":true,"daily":true}},
    {"id":"B04-double","finding":"B04","source":"Take 1 tablet daily only when rash or itching  persists","expected":{"kind":"any","inherited":{"kind":"state","name":"rash persists","expected":true,"text":"rash"},"selectedAspect":"persists","observed":{"rash persists":true},"result":true,"bareObserved":{"rash":true},"bareResult":"undefined","quantity":{"value":1,"unit":"tab"},"daily":true}},
    {"id":"B04-single","finding":"B04","source":"Take 1 tablet daily only when rash or itching persists","expected":{"kind":"any","inherited":{"kind":"state","name":"rash persists","expected":true,"text":"rash"},"selectedAspect":"persists","observed":{"rash persists":true},"result":true,"bareObserved":{"rash":true},"bareResult":"undefined","quantity":{"value":1,"unit":"tab"},"daily":true}},
    {"id":"B05-and","finding":"B05","source":"Sprinkle the granules with milk and with water","expected":{"action":"sprinkle","object":"the granules","relation":"with","connector":"and","milk":{"system":"http://snomed.info/sct","code":"70813002"},"water":{"system":"http://snomed.info/sct","code":"11713004"},"noMedicationAmount":true}},
    {"id":"B05-custom","finding":"B05","source":"Sprinkle the granules with milk and with water","options":{"instructionConceptMap":{"milk":{"code":"milk-local","display":"milk","role":"substance","coding":{"system":"urn:test:vehicle","code":"milk"},"i18n":{"en":"milk","th":"นม"}}}},"expected":{"action":"sprinkle","object":"the granules","relation":"with","connector":"and","milk":{"system":"urn:test:vehicle","code":"milk"},"water":{"system":"http://snomed.info/sct","code":"11713004"},"noMedicationAmount":true}},
    {"id":"B05-or","finding":"B05","source":"Sprinkle the granules with milk or with water","expected":{"action":"sprinkle","object":"the granules","relation":"with","connector":"or","milk":{"system":"http://snomed.info/sct","code":"70813002"},"water":{"system":"http://snomed.info/sct","code":"11713004"},"noMedicationAmount":true}},
    {"id":"B05-unconnected","finding":"B05","source":"Sprinkle the granules with milk with water","expected":{"action":"sprinkle","object":"the granules","relation":"with","connector":null,"milk":{"system":"http://snomed.info/sct","code":"70813002"},"water":{"system":"http://snomed.info/sct","code":"11713004"},"noMedicationAmount":true}},
    {"id":"B10-onset","finding":"B10","r5":{"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"asNeeded":true,"asNeededFor":[{"text":"patient develops itching at left knee","coding":[{"system":"http://snomed.info/sct","code":"418363000:363698007=82169009"}]}]},"expected":{"text":"patient develops itching at left knee","coding":{"system":"http://snomed.info/sct","code":"418363000:363698007=82169009"},"plainComparison":"not-equivalent","thaiMustRetain":"patient develops itching at left knee","untranslatedThai":true,"quantity":{"value":1,"unit":"tab"}}},
    {"id":"B10-plain","finding":"B10","r5":{"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"asNeeded":true,"asNeededFor":[{"text":"itching at left knee","coding":[{"system":"http://snomed.info/sct","code":"418363000:363698007=82169009"}]}]},"expected":{"text":"itching at left knee","coding":{"system":"http://snomed.info/sct","code":"418363000:363698007=82169009"},"plainComparison":"equivalent","quantity":{"value":1,"unit":"tab"}}},
    {"id":"B10-alias","finding":"B10","r5":{"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"asNeeded":true,"asNeededFor":[{"text":"itch at left knee","coding":[{"system":"http://snomed.info/sct","code":"418363000:363698007=82169009"}]}]},"expected":{"text":"itch at left knee","coding":{"system":"http://snomed.info/sct","code":"418363000:363698007=82169009"},"plainComparison":"equivalent","quantity":{"value":1,"unit":"tab"}}},
    {"id":"B10-presence","finding":"B10","r5":{"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"asNeeded":true,"asNeededFor":[{"text":"patient has itching at left knee","coding":[{"system":"http://snomed.info/sct","code":"418363000:363698007=82169009"}]}]},"expected":{"text":"patient has itching at left knee","coding":{"system":"http://snomed.info/sct","code":"418363000:363698007=82169009"},"plainComparison":"equivalent","quantity":{"value":1,"unit":"tab"}}},
    {"id":"B10-supplied-onset","finding":"B10","r5":{"doseAndRate":[{"doseQuantity":{"value":1,"unit":"tab"}}],"timing":{"repeat":{"frequency":1,"period":1,"periodUnit":"d"}},"asNeeded":true,"asNeededFor":[{"text":"patient develops itching at left knee","coding":[{"system":"http://snomed.info/sct","code":"418363000:363698007=82169009"}],"_text":{"extension":[{"url":"http://hl7.org/fhir/StructureDefinition/translation","extension":[{"url":"lang","valueCode":"th"},{"url":"content","valueString":"เริ่มมีอาการคันบริเวณเข่าซ้าย"}]}]}}]},"expected":{"text":"patient develops itching at left knee","coding":{"system":"http://snomed.info/sct","code":"418363000:363698007=82169009"},"plainComparison":null,"thaiMustRetain":"เริ่มมีอาการคันบริเวณเข่าซ้าย","quantity":{"value":1,"unit":"tab"}}}
  ];
  const query = {"from":"2027-01-01T00:00:00Z","orderedAt":"2027-01-01T00:00:00Z","timeZone":"UTC","limit":4,"eventClock":{"C":"08:00","PC":"09:00","CM":"08:00","HS":"22:00"}};
  const daily = { frequency: 1, period: 1, periodUnit: "d" };
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));

  function views(fixture: Fixture): Input[] {
    if (fixture.source) {
      const parsed = fixture.options
        ? review627484Api.parseSig(fixture.source, fixture.options)
        : review627484Api.parseSig(fixture.source);
      const original = structuredClone(parsed);
      const inputs = [parsed.meta.canonical.course!,
        fresh(review627484Api.toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)];
      expect(parsed).toStrictEqual(original);
      return inputs;
    }
    const wire = fresh(fixture.r6 ?? fixture.r5), original = structuredClone(wire);
    const native = review627484Api.importCanonicalCourse(wire);
    const inputs = fixture.r6
      ? [native, fresh(review627484Api.toFhirR5Dosages(wire)), fresh(wire)]
      : [native, fresh(wire), fresh(review627484Api.projectCanonicalCourse(native).fhirNext)];
    expect(wire).toStrictEqual(original);
    return inputs;
  }

  function each(finding: string, check: (
    fixture: Fixture, input: Input, members: Member[], form: number, family: Map<string, Input[]>
  ) => void): void {
    const selected = fixtures.filter(fixture => fixture.finding === finding);
    expect(selected.length).toBeGreaterThan(0);
    const originals = structuredClone(selected);
    const family = new Map(selected.map(fixture => [fixture.id, views(fixture)] as const));
    const saved = structuredClone(family);
    for (const fixture of selected) {
      const inputs = family.get(fixture.id)!;
      expect(inputs).toHaveLength(3);
      for (const [form, input] of inputs.entries()) {
        const course = review627484Api.importCanonicalCourse(input), before = structuredClone(course);
        const members: Member[] = [];
        for (const stage of course.stages) members.push(...stage.administrations);
        check(fixture, input, members, form, family);
        expect(course).toStrictEqual(before);
      }
    }
    expect(family).toStrictEqual(saved);
    expect(selected).toStrictEqual(originals);
  }

  function compareBoth(left: Input, right: Input, expected: string): void {
    for (const [a, b] of [[left, right], [right, left]]) {
      const result = review627484Api.compareDosages(a, b, { mode: "clinical" });
      if (expected === "not-equivalent") expect(result.status).not.toBe("equivalent");
      else expect(result.status).toBe(expected);
    }
  }

  it("I01 compares resolved left and right knee qualifiers under one skin finding", () => {
    each("I01", (fixture, input, members, form, family) => {
      const expected = fixture.expected;
      expect(members).toHaveLength(1);
      expect(members[0].predicate).toMatchObject(expected.predicate);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject(expected.dose);
      expect(members[0].schedule?.recurrence).toMatchObject(daily);
      compareBoth(family.get("I01-left")![form], input, expected.leftComparison);
    });
  });

  function checkPairedSites(fixture: Fixture, input: Input, members: Member[]): void {
    const expected = fixture.expected;
    const course = review627484Api.importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    expect(course.stages[0].administrations).toHaveLength(2);
    expect(members).toHaveLength(2);
    expect(members.map(member => member.amounts?.[0]?.quantity)).toMatchObject(expected.amounts);
    for (const [index, member] of members.entries()) {
      expect(member.target?.coding).toContainEqual(expect.objectContaining({
        system: "http://snomed.info/sct", code: expected.siteCodes[index]
      }));
      expect(member.choice).toBeUndefined();
      if (expected.daily) expect(member.schedule?.recurrence).toMatchObject(daily);
      if (expected.noAuthoredFrequencyOrClock) {
        expect(member.schedule?.recurrence?.frequency).toBeUndefined();
        expect(member.schedule?.recurrence?.clocks?.length ?? 0).toBe(0);
      }
    }
  }

  it("I06 binds both Thai bare eye sides to their corresponding drop quantities", () => {
    each("I06", checkPairedSites);
  });

  function sprinkle(fixture: Fixture, members: Member[]) {
    expect(members).toHaveLength(1);
    const graph = members[0].syntax!.instructionGraph!;
    expect(graph.sourceText).toBe(fixture.source);
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual([fixture.expected.action]);
    expect(members[0].amounts?.length ?? 0).toBe(0);
    const args = graph.actions[0].args;
    expect(args[0]).toMatchObject({ role: "object", text: fixture.expected.object });
    return args.slice(1);
  }

  it("I07 retains selected material and Time beside the later water complement", () => {
    each("I07", (fixture, _input, members) => {
      const args = sprinkle(fixture, members);
      const expected = [fixture.expected.material, fixture.expected.time, fixture.expected.water].filter(Boolean);
      expected.sort((a, b) => fixture.source.indexOf(a.text) - fixture.source.indexOf(b.text));
      expect(args).toHaveLength(expected.length);
      for (const [index, part] of expected.entries()) {
        const start = fixture.source.indexOf(part.text);
        expect(args[index]).toMatchObject({ ...part, span: { start, end: start + part.text.length } });
      }
    });
  });

  it("B01 evaluates the Thai lower pressure names as strict diastolic thresholds", () => {
    each("B01", (fixture, _input, members) => {
      const { outcomes, ...expected } = fixture.expected;
      expect(members).toHaveLength(1);
      const predicate = members[0].predicate!;
      expect(predicate).toMatchObject(expected);
      for (const outcome of outcomes) {
        expect(review627484Api.evaluateMedicationCondition(predicate, outcome.observed))
          .toBe(outcome.unknown ? undefined : outcome.value);
      }
    });
  });

  it("B02 keeps fronted meal choices executable only within their administration", () => {
    const originalQuery = structuredClone(query);
    each("B02", (fixture, input, members) => {
      const expected = fixture.expected;
      expect(members).toHaveLength(expected.integrated ? 2 : 1);
      for (const member of members) {
        expect(member.amounts?.[0]?.quantity).toMatchObject(expected.quantity);
        expect(member.schedule?.recurrence?.clocks?.length ?? 0).toBe(0);
      }
      if (!expected.integrated) {
        expect(members[0].choice).toBeUndefined();
        expect(members[0].schedule?.recurrence).toMatchObject(daily);
        expect(members[0].schedule?.recurrence?.anchors?.length ?? 0).toBe(0);
        // Both separate source orders may use the registered neutral wording “With or after food”.
        expect(review627484Api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toMatch(/(?:^|[.;]\s*)with or after (?:food|meals)\b/iu);
        return;
      }
      expect(members[0].choice?.groupId).toBe(members[1].choice?.groupId);
      expect(members[0].choice?.branchId).not.toBe(members[1].choice?.branchId);
      let refusal: unknown;
      try { review627484Api.nextDueDosesDetailed(input, query); } catch (error) { refusal = error; }
      expect(refusal).toMatchObject({ code: expected.unselectedError });
      for (const [index, member] of members.entries()) {
        expect(member.additionalInstructions?.some(advice =>
          advice.coding?.some(coding => coding.code === "311504000"))).toBe(true);
        const branch = expected.branches[index], choice = member.choice!;
        expect(member.schedule?.recurrence?.anchors).toEqual([branch.anchor]);
        const options = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const original = structuredClone(options);
        expect(review627484Api.nextDueDosesDetailed(input, options).map(dose => dose.time))
          .toEqual([1, 2, 3, 4].map(day => "2027-01-0" + day + "T" + branch.time + ":00+00:00"));
        expect(review627484Api.calculateTotalUnits({ dosage: input, ...options,
          durationValue: 2, durationUnit: review627484Api.FhirPeriodUnit.Day }))
          .toMatchObject(expected.quantityForTwoDays);
        expect(options).toStrictEqual(original);
      }
    });
    expect(query).toStrictEqual(originalQuery);
  });

  it("B03 preserves postcoordinated arms and distinct gram amounts under ellipsis", () => {
    each("B03", checkPairedSites);
  });

  it("inflects a shared persistence observation for each selected nominal", () => {
    for (const text of ["nausea and cramps persist", "cramps and nausea persists",
      "nausea persists and cramps persist"]) {
      const parsed = parseSig("Take 1 tablet daily only when " + text);
      for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
        const guard = importCanonicalCourse(input).stages[0].administrations[0].predicate!;
        expect(evaluateMedicationCondition(guard, { "nausea persists": true, "cramps persist": false })).toBe(false);
        expect(evaluateMedicationCondition(guard, { "nausea persists": false, "cramps persist": true })).toBe(false);
        expect(evaluateMedicationCondition(guard, { "nausea persists": true, "cramps persist": true })).toBe(true);
        expect(evaluateMedicationCondition(guard, { nausea: true, "cramps persist": true })).toBeUndefined();
      }
    }
  });

  it("B04 keeps the inherited observation key stable across repeated spaces", () => {
    each("B04", (fixture, _input, members) => {
      const expected = fixture.expected;
      expect(members).toHaveLength(1);
      const predicate = members[0].predicate!;
      expect(members[0].amounts?.[0]?.quantity).toMatchObject(expected.quantity);
      expect(members[0].schedule?.recurrence).toMatchObject(daily);
      expect(predicate).toMatchObject({ kind: expected.kind, conditions: [
        { ...expected.inherited, wording: { aspect: expected.selectedAspect } },
        { kind: "state", name: "itching persists", wording: { aspect: expected.selectedAspect } }
      ] });
      expect(evaluateMedicationCondition(predicate, { "rash persists": false, "itching persists": true })).toBe(true);
      expect(review627484Api.evaluateMedicationCondition(predicate, expected.observed)).toBe(expected.result);
      expect(review627484Api.evaluateMedicationCondition(predicate, expected.bareObserved)).toBeUndefined();
    });
  });

  it("B05 preserves repeated vehicle coordination and independent unconnected complements", () => {
    each("B05", (fixture, _input, members) => {
      const expected = fixture.expected, args = sprinkle(fixture, members);
      expect(members[0].schedule?.recurrence).toBeUndefined();
      const relation = expected.relation, role = "substance";
      if (!expected.connector) {
        expect(args).toMatchObject([
          { role, relation, text: "milk", coding: expected.milk },
          { role, relation, text: "water", coding: expected.water }
        ]);
        return;
      }
      const start = fixture.source.indexOf("milk");
      expect(args).toHaveLength(1);
      expect(args[0]).toMatchObject({ role, relation, text: fixture.source.slice(start),
        span: { start, end: fixture.source.length }, components: [
          { role: "head", text: "milk", coding: expected.milk },
          { role: "qualifier", text: expected.connector },
          { role: "head", text: "water", coding: expected.water }
        ] });
    });
  });

  it("B10 retains complete located onset wording and distinguishes registered presence labels", () => {
    each("B10", (fixture, input, members, form, family) => {
      const expected = fixture.expected;
      expect(members).toHaveLength(1);
      const member = members[0], prn = member.syntax?.prn;
      expect(member.asNeeded).toBe(true);
      expect(member.amounts?.[0]?.quantity).toMatchObject(expected.quantity);
      expect(prn?.reasons?.[0] ?? prn?.reason).toMatchObject({ text: expected.text, coding: expected.coding });
      if (expected.plainComparison) {
        compareBoth(family.get("B10-plain")![form], input, expected.plainComparison);
      }
      if (expected.thaiMustRetain) {
        expect(review627484Api.formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toContain(expected.thaiMustRetain);
      }
      if (expected.untranslatedThai) expect(review627484Api.hasUntranslatedText(input, "th")).toBe(true);
    });
  });
});

import * as review627701 from "../src";
import { courseFromAdministrations as compose627701 } from "../src/canonical/compile";

describe("FULL6277018727 clinical source and display ownership", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
  const daily = () => ({ frequency: 1, period: 1, periodUnit: review627701.FhirPeriodUnit.Day });
  const event = { coding: [{ system: "urn:clinic:events", code: "dialysis-slot" }] };
  const english = { locale: "en", realizationMode: "normalized" } as const;

  it("I01 keeps an elapsed first dose delay beside a separate event start", () => {
    const plain: review627701.CanonicalAdministration = {
      kind: "administration", delayMinutes: 30, amounts: [{ quantity: { value: 1, unit: "tab" } }],
      schedule: { recurrence: { ...daily(), count: 1 } }
    };
    const selected: review627701.CanonicalAdministration = {
      ...plain, phaseStart: { anchor: "coded-event", contextCode: event }
    };
    const before = structuredClone([plain, selected]);
    const course = compose627701([selected], "");
    const projected = review627701.projectCanonicalCourse(course);
    for (const input of [course, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const saved = structuredClone(input);
      const [stage] = review627701.importCanonicalCourse(input).stages;
      expect(stage.start).toMatchObject({ anchor: "coded-event", contextCode: event });
      expect(stage.administrations).toHaveLength(1);
      expect(stage.administrations[0].phaseStart).toBeUndefined();
      expect(stage.administrations[0].delayMinutes).toBe(30);
      expect(stage.administrations[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(() => review627701.nextDueDoses(input, query)).toThrowError("requires a treatment-start offset");
      expect(input).toStrictEqual(saved);
    }
    const [elapsed] = compose627701([plain], "").stages;
    expect(elapsed.start).toMatchObject({ anchor: "treatment-start", displacement: { value: 30, unit: "min" } });
    expect(elapsed.administrations[0].delayMinutes).toBeUndefined();
    for (const pair of [[plain, selected], [selected, plain]]) {
      const [mixed] = compose627701(pair, "").stages;
      expect(mixed.start).toBeUndefined();
      expect(mixed.administrations.map(row => row.delayMinutes)).toEqual([30, 30]);
      expect(mixed.administrations.map(row => row.phaseStart)).toStrictEqual(pair.map(row => row.phaseStart));
    }
    expect([plain, selected]).toStrictEqual(before);
  });

  it("I02 keeps the clinical range in callbacks with separate per-eye endpoint labels", () => {
    const endpoint = (value: number, label: string) => ({ value, unit: "drop",
      _unit: review627701.withPrimitiveTranslation({ id: "selected-clinic-unit" }, "en", label) });
    const range = { low: endpoint(1, "ophthalmic drop"), high: endpoint(2, "ophthalmic drops") };
    const r6: review627701.FhirR6DosageInstruction = { step: [{ component: [{
      id: "release-clinic-row", method: { text: "Instill" }, timing: { repeat: daily() },
      site: { concept: { text: "both eyes", coding: [
        { system: "http://snomed.info/sct", code: "40638003", display: "Both eyes" }
      ] } }, doseAndRate: [{ doseRange: range }], modifierExtension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-dose-allocation", valueCode: "per-target"
      }]
    }] }] };
    const original = structuredClone(r6);
    const native = review627701.importCanonicalCourse(fresh(r6));
    for (const input of [native, fresh(review627701.toFhirR5Dosages(r6)), fresh(r6)]) {
      const saved = structuredClone(input);
      const member = review627701.importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].range).toMatchObject(range);
      expect(member.doseAllocation).toBe("per-target");
      const stock = review627701.formatSig(input, "long", english);
      for (const text of ["1 ophthalmic drop", "2 ophthalmic drops", "each eye"])
        expect(stock.split(text)).toHaveLength(2);
      expect(stock).not.toMatch(/1\s*(?:to|[–-])\s*2/u);
      for (const result of ["", "Clinic-selected per-eye wording."]) {
        let calls = 0;
        const actual = review627701.formatSig(input, "long", { ...english, i18n: { formatLong(context) {
          calls++;
          const before = structuredClone(context.clause);
          expect(context.clause.dose).toMatchObject({
            range: { low: 1, high: 2 }, unitIdentity: "drop", allocation: "per-target"
          });
          expect(context.defaultText).toBe(stock);
          expect(context.formatDefault("long")).toBe(stock);
          expect(context.clause).toStrictEqual(before);
          return result;
        } } });
        expect(actual).toBe(result);
        expect(calls).toBe(1);
      }
      expect(input).toStrictEqual(saved);
    }
    expect(r6).toStrictEqual(original);
  });

  function state(name: string, label: string, coded = false, translation?: string): review627701.FhirR6DosageInstruction {
    const valueCoding = name === "knee swelling"
      ? { system: "urn:clinic:observations", code: "knee-swelling" }
      : { system: "http://snomed.info/sct", code: "418363000:363698007=181469002" };
    // Feed the original extension-only condition rows through the public wire reader.
    const source = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: { repeat: daily() },
      condition: [{ text: name, extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
        extension: [{ url: "predicate", extension: [
          { url: "kind", valueCode: "state" }, { url: "name", valueString: name },
          { url: "text", valueString: name }, { url: "expected", valueBoolean: true },
          ...(coded ? [{ url: "finding", valueCoding }] : []),
          { url: "wording", extension: [
            { url: "role", valueCode: "condition" }, { url: "text", valueString: label },
            ...(coded ? [{ url: "coding", valueCoding }] : []),
            ...(translation ? [{ url: "translation", extension: [
              { url: "locale", valueCode: "th" }, { url: "text", valueString: translation }
            ] }] : [])
          ] }
        ] }]
      }] }]
    }] }] };
    return JSON.parse(JSON.stringify(source));
  }

  it("I03 rejects conflicting knee sites in multilingual composition under a shared skin code", () => {
    const skin = (text: string) => fresh(state(text, text, true));
    const left = skin("itching on skin at left knee"), right = skin("itching on skin at right knee");
    const alias = skin("itch on skin at left knee");
    const before = structuredClone([left, right, alias]);
    for (const [en, th] of [[left, right], [right, left], [left, alias], [alias, left]]) {
      const agree = en !== right && th !== right;
      expect(review627701.compareDosages(en, th, { mode: "clinical" }).status)
        .toBe(agree ? "equivalent" : "different");
      expect(review627701.combineMultilingualDosages({ en, th }).ok).toBe(agree);
    }
    expect([left, right, alias]).toStrictEqual(before);
  });

  it("I04 retains uncertainty for unmatched selected qualifiers on the same state key", () => {
    const name = "knee swelling", left = "left knee swelling", right = "right knee swelling";
    const thai = "เข่าซ้ายบวม";
    for (const coded of [false, true]) {
      const a = fresh(state(name, left, coded)), b = fresh(state(name, right, coded));
      const translated = fresh(state(name, left, coded, thai)), target = fresh(state(name, thai, coded));
      const original = structuredClone([a, b, translated, target]);
      for (const [x, y] of [[a, b], [b, a]]) {
        expect(review627701.importCanonicalCourse(x).stages[0].administrations[0].predicate)
          .toMatchObject({ kind: "state", name, expected: true, wording: { text: x === a ? left : right } });
        expect(review627701.compareDosages(x, y, { mode: "clinical" }).status).toBe("indeterminate");
        expect(review627701.areDosagesEquivalent(x, y, { mode: "clinical" })).toBe(false);
        expect(review627701.areDosagesEquivalent(x, fresh(x), { mode: "clinical" })).toBe(true);
      }
      for (const [x, y] of [[translated, target], [target, translated]])
        expect(review627701.compareDosages(x, y, { mode: "clinical" }).status).toBe("equivalent");
      expect([a, b, translated, target]).toStrictEqual(original);
    }
  });

  it("I05 preserves a translated event boundary and each independent offset", () => {
    const label = "After the second dialysis session";
    const _text = review627701.withPrimitiveTranslation(undefined, "en", label);
    const hours = (value: number) => ({ value, unit: "h", code: "h", system: "http://unitsofmeasure.org" });
    const eventEnd = { contextCode: event, _text };
    const qualified = "the second dialysis session";
    const offsetEvent = { contextCode: event, _text: review627701.withPrimitiveTranslation(undefined, "en", qualified) };
    for (const [end, selected, duration] of [
      [eventEnd, label, ""],
      [{ ...offsetEvent, offsetDuration: hours(2) }, qualified, "2 hours"],
      [{ ...offsetEvent, offsetRange: { low: hours(2), high: hours(4) } }, qualified, "2 hours – 4 hours"],
      [{ contextCode: event }, "dialysis-slot", ""],
      [{ ...eventEnd, contextCode: { ...event, _text: review627701.withPrimitiveTranslation(
        undefined, "en", "The clinic dialysis event") } }, "The clinic dialysis event", ""]
    ] as const) {
      const r6: review627701.FhirR6DosageInstruction = { step: [{ end, component: [{
        method: { text: "Take" }, timing: { repeat: { ...daily(), timeOfDay: ["08:00:00"] } },
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }]
      }] }] };
      const input = fresh(r6), original = structuredClone(input);
      const course = review627701.importCanonicalCourse(input);
      expect(course.stages[0].end?.anchor).toBe("coded-event");
      for (const style of ["short", "long"] as const) {
        const preview = review627701.formatSig(input, style, english);
        expect(preview).toContain("Timing requires review");
        expect(preview.split(selected)).toHaveLength(2);
        if (duration) expect(preview.split(duration)).toHaveLength(2);
        if (selected !== "dialysis-slot") expect(preview).not.toContain("dialysis-slot");
      }
      expect(review627701.projectCanonicalCourse(course).fhirNext.step![0].end).toStrictEqual(input.step![0].end);
      expect(input).toStrictEqual(original);
    }
  });
});

import * as review627886 from "../src";
import { setDosageAlternativeChoice as choice627886 } from "../src/dosage-course";

describe("FULL6278860982 clinical comparison, admission and wording", () => {
  const day = review627886.FhirPeriodUnit.Day;
  const daily = () => ({ frequency: 1, period: 1, periodUnit: day });
  const english = { locale: "en", realizationMode: "normalized" } as const;
  const thai = { locale: "th", realizationMode: "normalized" } as const;
  const translation = (locale: string, text: string) => review627886.withPrimitiveTranslation(undefined, locale, text);
  const tablet = (clock = "08:00:00"): review627886.FhirDosage => ({
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { ...daily(), timeOfDay: [clock] } }
  });

  it("I03 compares the complete selected condition under the exact content policy", () => {
    const exact = { mode: "custom", policy: { unknownContent: "exact" } } as const;
    const source = (label: string, coded: boolean): review627886.FhirR6DosageInstruction => {
      const name = "knee swelling";
      const valueCoding = { system: "urn:clinic:observations", code: "knee-swelling" };
      return fresh({ step: [{ component: [{ ...tablet(),
        condition: [{ text: name, extension: [{
          url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
          extension: [{ url: "predicate", extension: [
            { url: "kind", valueCode: "state" }, { url: "name", valueString: name },
            { url: "text", valueString: name }, { url: "expected", valueBoolean: true },
            ...(coded ? [{ url: "finding", valueCoding }] : []),
            { url: "wording", extension: [
              { url: "role", valueCode: "condition" }, { url: "text", valueString: label },
              ...(coded ? [{ url: "coding", valueCoding }] : [])
            ] }
          ] }]
        }] }]
      }] }] });
    };
    for (const coded of [false, true]) {
      const left = source("left knee swelling", coded), right = source("right knee swelling", coded);
      const before = structuredClone([left, right]);
      for (const [x, y] of [[left, right], [right, left]]) {
        const member = importCanonicalCourse(x).stages[0].administrations[0];
        expect(member.predicate).toMatchObject({ kind: "state", name: "knee swelling", expected: true,
          wording: { text: x === left ? "left knee swelling" : "right knee swelling" } });
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(review627886.compareDosages(x, y, exact).status).toBe("different");
        expect(review627886.areDosagesEquivalent(x, y, exact)).toBe(false);
        expect(review627886.compareDosages(x, fresh(x), exact).status).toBe("equivalent");
        expect(review627886.compareDosages(x, y, { mode: "clinical" }).status).toBe("indeterminate");
      }
      expect([left, right]).toStrictEqual(before);
    }
  });

  it("I08 starts NEXT after the last infusion admitted with recorded rolling history", () => {
    const native: review627886.CanonicalCourse = { kind: "course", stages: [
      { administrations: [{
        kind: "administration", sourceMember: 0,
        amounts: [{ quantity: { value: 250, unit: "mL" } }],
        schedule: {
          explicitEvents: ["2027-01-02T08:00:00Z", "2027-01-02T20:00:00Z"],
          recurrence: { courseLength: { value: 1, unit: "d", comparator: "~" },
            occurrenceDuration: 12, occurrenceDurationUnit: review627886.FhirPeriodUnit.Hour }
        },
        limits: [{ scope: "period", amount: { value: 250, unit: "mL" }, period: { value: 24, unit: "h" } }]
      }] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [{
        kind: "administration", sourceMember: 1,
        amounts: [{ quantity: { value: 500, unit: "mL" } }],
        schedule: { recurrence: { ...daily(), clocks: ["09:00:00"], count: 1 } }
      }] }
    ] };
    const original = structuredClone(native), projected = review627886.projectCanonicalCourse(native);
    const start = "2027-01-02T00:00:00Z";
    for (const input of [native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
      const before = structuredClone(input);
      for (const [prior, infusion, successor, januaryThird] of [
        ["2027-01-01T18:00:00Z", "2027-01-02T20:00:00+00:00", "2027-01-04T09:00:00+00:00", 0],
        ["2027-01-01T08:00:00Z", "2027-01-02T08:00:00+00:00", "2027-01-03T09:00:00+00:00", 500],
        [undefined, "2027-01-02T08:00:00+00:00", "2027-01-03T09:00:00+00:00", 500]
      ] as const) {
        const options = { orderedAt: start, from: start, timeZone: "UTC", limit: 10,
          ...(prior ? { priorDoseTimes: [prior] } : {}) };
        const saved = structuredClone(options);
        expect(nextDueDoses(input, options)).toEqual([infusion, successor]);
        expect(review627886.nextDueDosesDetailed(input, options).map(dose =>
          [dose.time, dose.administration.amounts?.[0].quantity?.value])).toEqual([[infusion, 250], [successor, 500]]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: day }))
          .toMatchObject({ totalUnits: 750, unit: "mL" });
        expect(calculateTotalUnits({ dosage: input, ...options, from: "2027-01-03T00:00:00Z",
          durationValue: 1, durationUnit: day }).totalUnits).toBe(januaryThird);
        expect(options).toStrictEqual(saved);
      }
      expect(input).toStrictEqual(before);
    }
    expect(native).toStrictEqual(original);
  });

  it("I09 lists only appointment branches available under each plan", () => {
    function appointment(plan: string, slot: string, clock: string) {
      const row = tablet(clock);
      row.timing!.repeat!.count = 1;
      choice627886(row, { groupId: "plan", branchId: plan, nested: { groupId: "slot", branchId: slot } });
      return row;
    }
    const source: review627886.FhirR6DosageInstruction = { step: [
      { component: [appointment("A", "early", "08:00:00"), appointment("B", "standard", "12:00:00")] },
      { component: [appointment("A", "standard", "12:00:00"), appointment("B", "late", "16:00:00")] }
    ] };
    const options = { from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 10 };
    for (const input of [importCanonicalCourse(source), fresh(toFhirR5Dosages(source)), fresh(source)]) {
      const before = structuredClone(input);
      const en = formatSig(input, "long", english), th = formatSig(input, "long", thai);
      expect(en.split("Choose one: (1) or (2).")).toHaveLength(2);
      expect(en).toContain("Choose one: (3) or (4) only if (1).");
      expect(en).toContain("Choose one: (4) or (5) only if (2).");
      expect(en).not.toContain("(3) or (4) or (5)");
      expect(th).toContain("เลือกอย่างใดอย่างหนึ่ง: (3) หรือ (4) เฉพาะเมื่อ (1).");
      expect(th).toContain("เลือกอย่างใดอย่างหนึ่ง: (4) หรือ (5) เฉพาะเมื่อ (2).");
      for (const [plan, slot, hour] of [
        ["A", "early", "08"], ["A", "standard", "12"], ["B", "standard", "12"], ["B", "late", "16"]
      ]) {
        const due = review627886.nextDueDosesDetailed(input, { ...options, alternativeChoices: { plan, slot } });
        expect(due.map(dose => [dose.time, dose.administration.amounts?.[0].quantity?.value]))
          .toEqual([["2027-01-01T" + hour + ":00:00+00:00", 1]]);
      }
      for (const [plan, slot] of [["A", "late"], ["B", "early"]])
        expect(() => nextDueDoses(input, { ...options, alternativeChoices: { plan, slot } }))
          .toThrowError(expect.objectContaining({ code: "unknown-alternative-branch" }));
      expect(() => nextDueDoses(input, { ...options, alternativeChoices: { plan: "A" } }))
        .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
      expect(input).toStrictEqual(before);
    }
  });

  it("I10 keeps a full boundary translation separate from its signed event offset", () => {
    const event = { coding: [{ system: "urn:clinic:events", code: "dialysis-slot" }] };
    const hours = (value: number) => ({ value, unit: "h", code: "h", system: "http://unitsofmeasure.org" });
    const after = "Two hours after the second dialysis session.";
    const before = "Two hours before the second dialysis session.";
    const range = "Between two and four hours after the second dialysis session.";
    const context = "the second dialysis session";
    for (const [end, selected, point] of [
      [{ contextCode: event, _text: translation("en", after), offsetDuration: hours(2) }, after, "2 hours after the event"],
      [{ contextCode: event, _text: translation("en", before), offsetDuration: hours(-2) }, before, "2 hours before the event"],
      [{ contextCode: event, _text: translation("en", range), offsetRange: { low: hours(2), high: hours(4) } },
        range, "2 hours – 4 hours after the event"],
      [{ contextCode: { ...event, _text: translation("en", context) }, offsetDuration: hours(2) },
        context, "2 hours after the second dialysis session"]
    ] as const) {
      const wire: review627886.FhirR6DosageInstruction = fresh({ step: [{ end, component: [tablet()] }] });
      const saved = structuredClone(wire), native = importCanonicalCourse(wire);
      expect(native.stages[0].end?.anchor).toBe("coded-event");
      for (const input of [wire, native]) for (const style of ["long", "short"] as const) {
        const text = formatSig(input, style, english);
        expect(text).toContain("Timing requires review");
        expect(text.split(selected)).toHaveLength(2);
        expect(text.split(point)).toHaveLength(2);
        expect(text).not.toContain("dialysis-slot");
        expect(text).not.toContain("after Two hours after");
        expect(text).not.toContain("before Two hours before");
      }
      expect(review627886.projectCanonicalCourse(native).fhirNext.step![0].end).toStrictEqual(wire.step![0].end);
      expect(wire).toStrictEqual(saved);
    }
  });

  it("B05 audits translation-only R6 directions even without administrations", () => {
    const original = "Use the blue bottle", translated = "ใช้ขวดสีฟ้า";
    const en = translation("en", original);
    const both = review627886.withPrimitiveTranslation(en, "th", translated);
    for (const [wire, expectedGap] of [
      [{ _renderedInstruction: en }, true], [{ _renderedInstruction: both }, false],
      [{ renderedInstruction: original, _renderedInstruction: translation("th", translated) }, false]
    ] as const) {
      for (const input of [fresh(wire), importCanonicalCourse(fresh(wire))]) {
        const saved = structuredClone(input);
        expect(importCanonicalCourse(input).stages).toEqual([]);
        expect(formatSig(input, "long", english)).toBe(original);
        expect(review627886.hasUntranslatedText(input, "th-TH")).toBe(expectedGap);
        if (expectedGap) expect(review627886.hasUntranslatedText(input, "en-GB")).toBe(false);
        else expect(formatSig(input, "long", thai)).toBe(translated);
        expect(input).toStrictEqual(saved);
      }
    }
    for (const companion of [{ id: "header" }, review627886.withPrimitiveLanguage(undefined, "en")])
      expect(review627886.hasUntranslatedText({ _renderedInstruction: companion }, "th")).toBe(false);
  });

  it("B06 flags a selected foreign-only route companion while exempting a bare code", () => {
    const local = { system: "urn:clinic:route", code: "cup" };
    const label = "By mouth with the clinic cup", th = "ทางปากด้วยถ้วยของคลินิก";
    const en = translation("en", label);
    for (const [coding, missing, hasEnglishLabel] of [
      [{ ...local, _display: en }, true, true],
      [{ ...local, _display: review627886.withPrimitiveTranslation(en, "th", th) }, false, true],
      [{ ...local, display: label }, true, false],
      [{ ...local, _display: { id: "route-label" } }, false, false],
      [local, false, false]
    ] as const) {
      const row = { route: { coding: [coding] }, doseAndRate: [{ doseQuantity: { value: 5, unit: "mL" } }] };
      const r5 = fresh(row), r6 = fresh({ step: [{ component: [row] }] });
      for (const input of [r5, r6, importCanonicalCourse(r5), importCanonicalCourse(r6)]) {
        const saved = structuredClone(input);
        expect(review627886.hasUntranslatedText(input, "th")).toBe(missing);
        if (hasEnglishLabel) {
          expect(formatSig(input, "long", english)).toContain(label);
          expect(review627886.hasUntranslatedText(input, "en")).toBe(false);
          if (!missing) expect(formatSig(input, "long", thai)).toContain(th);
        }
        expect(importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0].quantity)
          .toMatchObject({ value: 5, unit: "mL" });
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("B07 selects the oral syringe Coding label with the oral abbreviation and matching audit", () => {
    const display = "Oral administration with an oral syringe";
    const base = "ทางปากด้วยกระบอกป้อนยา", region = "ทางปากด้วยกระบอกป้อนยาของคลินิก";
    const primitive = "ทางปากด้วยกระบอกป้อนยาที่ให้มา", whole = "ให้ทางปากด้วยกระบอกป้อนยาสีฟ้า";
    const oral = { system: "http://snomed.info/sct", code: "26643006", display };
    const mapped = { ...oral, i18n: { th: base, "th-TH": region } };
    const local = { system: "urn:clinic:route", code: "syringe", display };
    const cases = [
      { route: { coding: [mapped] }, locale: "th", expected: base },
      { route: { coding: [local, mapped] }, locale: "th-TH", expected: region },
      { route: { coding: [mapped, local] }, locale: "th-TH", expected: region },
      { route: { coding: [{ ...mapped, _display: translation("th", primitive) }] }, locale: "th", expected: primitive },
      { route: { _text: translation("th", whole), coding: [mapped] }, locale: "th", expected: whole },
      { route: { coding: [oral] }, locale: "th", expected: display }
    ];
    for (const { route, locale, expected } of cases) {
      const native: review627886.CanonicalCourse = { kind: "course", stages: [{ administrations: [{
        kind: "administration", route, amounts: [{ quantity: { value: 5, unit: "mL" } }],
        schedule: { recurrence: { ...daily(), clocks: ["08:00:00"] } }
      }] }] };
      const saved = structuredClone(native);
      for (const style of ["short", "long"] as const) {
        const text = formatSig(native, style, { ...thai, locale });
        expect(text).toContain(expected);
        if (style === "short" && expected !== whole) expect(text).toContain("PO");
        if (expected !== display) expect(text).not.toContain(display);
        // The complete label includes the base phrase. A second copy would be a duplicate.
        if (expected !== display) expect(text.split(base)).toHaveLength(2);
      }
      expect(review627886.hasUntranslatedText(native, locale)).toBe(expected === display);
      expect(native).toStrictEqual(saved);
    }
  });
});

import * as review628034 from "../src";

describe("FULL6280349120 exact measurement text and independent stage boundaries", () => {
  const day = review628034.FhirPeriodUnit.Day, hour = review628034.FhirPeriodUnit.Hour;
  const daily = () => ({ frequency: 1, period: 1, periodUnit: day });
  const start = "2027-01-02T00:00:00Z";
  const early = { orderedAt: start, from: start, timeZone: "UTC", limit: 10 };
  const first = "2027-01-02T08:00:00+00:00", late = "2027-01-02T20:00:00+00:00";
  const clip = () => ({ value: 1, unit: "d", comparator: "~" as const });
  const forms = (course: review628034.CanonicalCourse) => {
    const output = review628034.projectCanonicalCourse(course);
    return [course, fresh(output.fhir), fresh(output.fhirNext)];
  };
  type Input = ReturnType<typeof forms>[number];
  const due = (input: Input, options: typeof early & { priorCount?: number; priorDoseTimes?: string[] },
               points: [string, number][], unit: string) => {
    const saved = structuredClone(options);
    expect(nextDueDoses(input, options)).toStrictEqual(points.map(([time]) => time));
    expect(review628034.nextDueDosesDetailed(input, options).map(item => [
      item.time, item.administration.amounts?.[0].quantity?.value, item.administration.amounts?.[0].quantity?.unit
    ])).toStrictEqual(points.map(([time, value]) => [time, value, unit]));
    expect(options).toStrictEqual(saved);
  };

  it("I04 compares measurement qualifiers inside selected R6 Boolean predicates under exact policy", () => {
    const exact = { mode: "custom", policy: { unknownContent: "exact" } } as const;
    const clinical = { mode: "clinical" } as const;
    const source = (text: string, value = 90): review628034.FhirR6DosageInstruction => fresh({ step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { ...daily(), timeOfDay: ["08:00:00"] } },
      condition: [{ text: "Low blood pressure and dizziness", extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
        extension: [{ url: "predicate", extension: [
          { url: "kind", valueCode: "all" },
          { url: "conditions", extension: [
            { url: "kind", valueCode: "measurement" }, { url: "name", valueString: "SBP" },
            { url: "operation", valueCode: "lt" }, { url: "value", valueDecimal: value },
            { url: "unit", valueString: "mmHg" }, { url: "text", valueString: text }
          ] },
          { url: "conditions", extension: [
            { url: "kind", valueCode: "state" }, { url: "name", valueString: "dizziness" },
            { url: "text", valueString: "dizziness" }, { url: "expected", valueBoolean: true }
          ] }
        ] }]
      }] }]
    }] }] });
    const posture = (text: string) => {
      const wire = source("SBP < 90 mmHg");
      const c = wire.step![0].component![0].condition![0];
      delete c.text;
      c.details = { text };
      return wire;
    };
    for (const [left, right] of [["standing blood pressure", "seated blood pressure"],
      ["seated blood pressure", "standing blood pressure"]]) {
      const input = posture(left);
      expect(review628034.compareDosages(input, posture(right), clinical).status).toBe("indeterminate");
      expect(review628034.compareDosages(input, posture(right), exact).status).toBe("different");
      expect(review628034.compareDosages(input, posture(left), clinical).status).toBe("equivalent");
    }

    const standing = "SBP < 90 mmHg while standing", seated = "SBP < 90 mmHg while seated";
    for (const [text, other] of [[standing, seated], [seated, standing]]) {
      const left = source(text), right = source(other), changed = source(text, 85);
      const before = structuredClone([left, right, changed, exact, clinical]);
      expect(importCanonicalCourse(left).stages[0].administrations[0].predicate).toMatchObject({
        kind: "all", conditions: [
          { kind: "measurement", name: "SBP", operation: "lt", value: 90, unit: "mmHg", text },
          { kind: "state", name: "dizziness", expected: true }
        ]
      });
      expect(review628034.combineMultilingualDosages({ en: left, th: right }).ok).toBe(false);
      expect(review628034.compareDosages(left, right, exact).status).toBe("different");
      expect(review628034.areDosagesEquivalent(left, right, exact)).toBe(false);
      for (const policy of [exact, clinical]) {
        expect(review628034.compareDosages(left, source(text), policy).status).toBe("equivalent");
        expect(review628034.compareDosages(left, changed, policy).status).toBe("different");
      }
      expect([left, right, changed, exact, clinical]).toStrictEqual(before);
    }
  });

  it("I10 distinguishes empty overlapping supply from a known subtotal and a disjoint zero", () => {
    const course: review628034.CanonicalCourse = { kind: "course", stages: [
      { administrations: [{
        kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
        schedule: { recurrence: { ...daily(), clocks: ["08:00:00"], courseLength: clip(), count: 2 } }
      }] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [{
        kind: "administration", amounts: [{ quantity: { value: 2, unit: "tab" } }],
        schedule: { recurrence: { ...daily(), clocks: ["09:00:00"], count: 1 } }
      }] }
    ] };
    const original = structuredClone(course);
    for (const input of forms(course)) {
      const before = structuredClone(input);
      const noon = "2027-01-02T12:00:00Z";
      const supply = (from: string, durationValue: number) => calculateTotalUnits({
        dosage: input, ...early, from, durationValue, durationUnit: hour
      });
      due(input, early, [[first, 1]], "tab");
      due(input, { ...early, from: noon }, [], "tab");
      const partial = supply(start, 48);
      expect(partial).toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(partial.explanation).toContain("Later stages were not counted");
      expect(supply(start, 1).totalUnits).toBe(0);
      expect(supply(noon, 12).totalUnits).toBe(0);
      for (const from of [noon, "2027-01-03T00:00:00Z"]) {
        expect(() => supply(from, 24)).toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
      }
      expect(input).toStrictEqual(before);
    }
    expect(course).toStrictEqual(original);
  });

  it("I11 advances NEXT only after the last infusion admitted by remaining count or rolling history", () => {
    for (const rolling of [false, true]) {
      const course: review628034.CanonicalCourse = { kind: "course", stages: [
        { administrations: [{
          kind: "administration", sourceMember: 0, amounts: [{ quantity: { value: 250, unit: "mL" } }],
          schedule: { explicitEvents: ["2027-01-02T08:00:00Z", "2027-01-02T20:00:00Z"],
            recurrence: { courseLength: clip(), occurrenceDuration: 12, occurrenceDurationUnit: hour,
              ...(rolling ? {} : { countMax: 2 }) } },
          limits: rolling ? [{ scope: "period", amount: { value: 250, unit: "mL" },
            period: { value: 24, unit: "h" } }] : undefined
        }] },
        { start: { anchor: "previous-phase-next-day" }, administrations: [{
          kind: "administration", sourceMember: 1, amounts: [{ quantity: { value: 500, unit: "mL" } }],
          schedule: { recurrence: { ...daily(), clocks: ["09:00:00"], count: 1 } }
        }] }
      ] };
      const original = structuredClone(course);
      const third = "2027-01-03T09:00:00+00:00", fourth = "2027-01-04T09:00:00+00:00";
      for (const input of forms(course)) {
        const before = structuredClone(input);
        const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
        expect(recurrence?.countMax).toBe(rolling ? undefined : 2);
        expect(recurrence?.count).toBeUndefined();
        for (const consumed of [true, false]) {
          const options = { ...early, from: "2027-01-02T01:00:00Z",
            ...(consumed ? rolling ? { priorDoseTimes: ["2027-01-01T18:00:00Z"] } : { priorCount: 1 } : {}) };
          const saved = structuredClone(options);
          if (rolling && consumed) due(input, options, [[late, 250], [fourth, 500]], "mL");
          else if (rolling || consumed) due(input, options, [[first, 250], [third, 500]], "mL");
          else due(input, options, [[first, 250], [late, 250], [fourth, 500]], "mL");
          expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 48, durationUnit: hour }))
            .toMatchObject({ totalUnits: rolling && consumed ? 250 : rolling || consumed ? 750 : 500, unit: "mL" });
          expect(options).toStrictEqual(saved);
        }
        expect(input).toStrictEqual(before);
      }
      expect(course).toStrictEqual(original);
    }
  });

  it("I12 keeps both independent appointments in either order without opening a dependent member", () => {
    const morning = "2027-01-04T09:00:00+00:00", evening = "2027-01-04T20:00:00+00:00";
    const appointment = (time: string, amount: number) => ({
      kind: "administration" as const, amounts: [{ quantity: { value: amount, unit: "tab" } }],
      schedule: { explicitEvents: [time] }
    });
    for (const order of ["forward", "reverse", "mixed"]) {
      const a = appointment("2027-01-04T09:00:00Z", 2), b = appointment("2027-01-04T20:00:00Z", 3);
      const course: review628034.CanonicalCourse = { kind: "course", stages: [
        { administrations: [{
          kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
          schedule: { recurrence: { ...daily(), clocks: ["08:00:00"], courseLength: clip() } }
        }] },
        { administrations: order === "mixed" ? [a, {
          kind: "administration", amounts: [{ quantity: { value: 3, unit: "tab" } }],
          schedule: { recurrence: { ...daily(), clocks: ["20:00:00"], count: 1 } }
        }] : order === "forward" ? [a, b] : [b, a] }
      ] };
      const original = structuredClone(course);
      for (const input of forms(course)) {
        const before = structuredClone(input);
        const fourth = "2027-01-04T00:00:00Z", afternoon = "2027-01-04T12:00:00Z";
        const supply = (from: string, durationValue: number) => calculateTotalUnits({
          dosage: input, ...early, from, durationValue, durationUnit: hour
        });
        if (order === "mixed") {
          // An independent appointment cannot lend its opening to the undated member.
          due(input, early, [[first, 1], [morning, 2]], "tab");
          expect(review628034.nextDueDosesDetailed(input, early).some(item =>
            item.administration.amounts?.[0].quantity?.value === 3)).toBe(false);
          const visit = supply(fourth, 24);
          expect(visit).toMatchObject({ totalUnits: 2, unit: "tab" });
          expect(visit.explanation).toContain("independently dated appointments");
          expect(visit.explanation).toContain("were not counted");
          expect(() => supply("2027-01-03T00:00:00Z", 24))
            .toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
        } else {
          due(input, early, [[first, 1], [morning, 2], [evening, 3]], "tab");
          due(input, { ...early, from: afternoon }, [[evening, 3]], "tab");
          expect(supply(start, 72)).toMatchObject({ totalUnits: 6, unit: "tab" });
          expect(supply(fourth, 24)).toMatchObject({ totalUnits: 5, unit: "tab" });
          expect(supply(afternoon, 12)).toMatchObject({ totalUnits: 3, unit: "tab" });
        }
        expect(input).toStrictEqual(before);
      }
      expect(course).toStrictEqual(original);
    }
  });

  it("FULL6290763737 I02 I03 keeps the dated visit once through shared and ordinary induction", () => {
    const visit = "2027-01-04T09:00:00+00:00";
    const dated = { kind: "administration" as const, amounts: [{ quantity: { value: 2, unit: "tab" } }],
      schedule: { explicitEvents: ["2027-01-04T09:00:00Z"] } };
    const dependent = { kind: "administration" as const, amounts: [{ quantity: { value: 3, unit: "tab" } }],
      schedule: { recurrence: { ...daily(), clocks: ["20:00:00"], count: 1 } } };
    for (const shared of [true, false]) for (const count of [2, 1])
      for (const order of [[dated, dependent], [dependent, dated]]) {
        const course: review628034.CanonicalCourse = { kind: "course", stages: [
          { administrations: [{ kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
            schedule: { recurrence: { ...daily(), clocks: ["08:00:00"], courseLength: clip(),
              ...(shared ? { sharedCount: { groupId: "induction", count } } : { count }) } } }] },
          { administrations: order }
        ] };
        const original = structuredClone(course);
        for (const input of forms(course)) {
          const before = structuredClone(input);
          const supply = (from: string, durationValue: number) =>
            calculateTotalUnits({ dosage: input, ...early, from, durationValue, durationUnit: hour });
          due(input, early, count === 2 ? [[first, 1], [visit, 2]] : [[first, 1], [late, 3], [visit, 2]], "tab");
          const fourth = "2027-01-04T00:00:00Z";
          due(input, { ...early, from: fourth }, [[visit, 2]], "tab");
          const known = supply(fourth, 24);
          expect(known).toMatchObject({ totalUnits: 2, unit: "tab" });
          expect(supply(start, 72)).toMatchObject({ totalUnits: count === 2 ? 3 : 6, unit: "tab" });
          if (count === 2) {
            expect(known.explanation).toContain("were not counted");
            expect(() => supply("2027-01-03T00:00:00Z", 24))
              .toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
          }
          expect(input).toStrictEqual(before);
        }
        expect(course).toStrictEqual(original);
      }
  });

  it("FULL6290763737 I04 retains a known second weekly induction after an unresolved first cycle", () => {
    const course: review628034.CanonicalCourse = {
      kind: "course", cycleCount: 2, cycleInterval: { value: 7, unit: "d" },
      stages: [
        { administrations: [{ kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
          schedule: { recurrence: { ...daily(), clocks: ["08:00:00"], count: 2, courseLength: clip() } } }] },
        { start: { anchor: "previous-phase-next-day" }, administrations: [{
          kind: "administration", amounts: [{ quantity: { value: 2, unit: "tab" } }],
          schedule: { recurrence: { ...daily(), clocks: ["09:00:00"], count: 1 } }
        }] }
      ]
    };
    const original = structuredClone(course);
    for (const input of forms(course)) {
      const before = structuredClone(input);
      const third = "2027-01-03T00:00:00Z";
      const supply = (from: string, days: number) =>
        calculateTotalUnits({ dosage: input, ...early, from, durationValue: days * 24, durationUnit: hour });
      due(input, { ...early, from: third }, [["2027-01-09T08:00:00+00:00", 1]], "tab");
      const second = supply(third, 8);
      expect(second).toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(second.explanation).toContain("were not counted");
      expect(supply(start, 9)).toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(() => supply(third, 1)).toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
      expect(input).toStrictEqual(before);
    }
    expect(course).toStrictEqual(original);
  });

  it("FULL6290763737 I05 completes a recorded twelve-hour infusion under a rolling limit without a count", () => {
    const stamp = "2027-01-02T08:00:00Z", next = "2027-01-03T09:00:00+00:00";
    const course: review628034.CanonicalCourse = { kind: "course", stages: [
      { administrations: [{
        kind: "administration", sourceMember: 0, amounts: [{ quantity: { value: 250, unit: "mL" } }],
        schedule: { explicitEvents: [stamp], recurrence: {
          courseLength: clip(), occurrenceDuration: 12, occurrenceDurationUnit: hour } },
        limits: [{ scope: "period", amount: { value: 250, unit: "mL" }, period: { value: 24, unit: "h" } }]
      }] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [{
        kind: "administration", sourceMember: 1, amounts: [{ quantity: { value: 500, unit: "mL" } }],
        schedule: { recurrence: { ...daily(), clocks: ["09:00:00"], count: 1 } }
      }] }
    ] };
    const original = structuredClone(course);
    for (const input of forms(course)) {
      const before = structuredClone(input);
      const third = "2027-01-03T00:00:00Z";
      const recorded = { ...early, from: "2027-01-02T12:00:00Z", priorDoseTimes: [stamp] };
      const saved = structuredClone(recorded);
      due(input, early, [[first, 250], [next, 500]], "mL");
      expect(calculateTotalUnits({ dosage: input, ...early, durationValue: 48, durationUnit: hour }))
        .toMatchObject({ totalUnits: 750, unit: "mL" });
      due(input, recorded, [[next, 500]], "mL");
      expect(calculateTotalUnits({ dosage: input, ...recorded, from: third, durationValue: 24, durationUnit: hour }))
        .toMatchObject({ totalUnits: 500, unit: "mL" });
      const external = { ...recorded, priorDoseTimes: ["2027-01-01T18:00:00Z"] };
      due(input, external, [], "mL");
      expect(() => calculateTotalUnits({ dosage: input, ...external, from: third, durationValue: 24, durationUnit: hour }))
        .toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
      expect(recorded).toStrictEqual(saved);
      expect(input).toStrictEqual(before);
    }
    expect(course).toStrictEqual(original);
  });
});

import * as review628220 from "../src";
import { lexInput as lex628220 } from "../src/lexer/lex";
import { actionMatchAt as action628220 } from "../src/instruction-action-parser";

describe("FULL6282200340 measured wording and selected clinical arguments", () => {
  const A = AdviceArgumentRole, R = AdviceRelation, F = review628220.AdviceForce;
  function checkGraph(graph: review628220.CanonicalInstructionGraph, check: (
    saved: review628220.CanonicalInstructionGraph, render: (locale: string) => string
  ) => void) {
    const original = structuredClone(graph);
    const r5 = fresh([{ extension: [review628220.buildInstructionGraphExtension(graph)!] }]);
    const native = importCanonicalCourse(r5);
    for (const input of [native, r5, fresh(review628220.projectCanonicalCourse(native).fhirNext)]) {
      const before = structuredClone(input);
      const saved = importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      check(saved, locale => formatSig(input, "long", { locale, realizationMode: "normalized" }));
      expect(input).toStrictEqual(before);
    }
    expect(graph).toStrictEqual(original);
  }

  it("covers a menstrual day range and treatment cap in adjacent sentences", () => {
    const source = "On days 16–25 of the menstrual cycle. For no more than 5 days per menstrual cycle.";
    const course = parseSig("Take 1 tablet daily on days 16-25 of the menstrual cycle for no more than 5 days per menstrual cycle")
      .meta.canonical.course!;
    for (const extra of ["", " Only while bleeding."]) {
      course.stages[0].administrations[0].cycleDays!.sourceText = source + extra;
      const text = formatSig(course, "long", { locale: "en", realizationMode: "normalized" });
      expect(text.match(/16[-–]25/gu)).toHaveLength(1);
      expect(text.match(/no more than 5 days/giu)).toHaveLength(1);
      expect(text.includes("Only while bleeding")).toBe(!!extra);
    }
  });

  it("uses a registered named-cycle recognizer to distinguish covered days from extra wording", () => {
    const source = "on days 2-4 of the menstrual cycle";
    const course = parseSig("Take 1 tablet daily " + source + ".").meta.canonical.course!;
    const prior = review628220.getAdviceLocaleAdapter("en"), features = prior.medicationConditions!;
    const cycle = features.calendar.cycle;
    const calls: string[] = [];
    try {
      review628220.registerAdviceLocaleAdapter({ ...prior, medicationConditions: { ...features, calendar: {
        ...features.calendar, cycle: { ...cycle, identifyNamedCycle(value) {
          calls.push(value);
          return cycle.identifyNamedCycle!(value);
        } }
      } } });
      const render = () => formatSig(course, "long", { locale: "en", realizationMode: "normalized" });
      expect(render().toLowerCase().split("menstrual cycle")).toHaveLength(2);
      expect(calls).toContain(source);
      course.stages[0].administrations[0].cycleDays!.sourceText = source + " only while bleeding";
      expect(render()).toContain("only while bleeding");
    } finally {
      review628220.registerAdviceLocaleAdapter(prior);
    }
  });

  it("I09 retains the measured lead before a supplied meal or clock with a weekday list", () => {
    for (const [anchor, label, expected] of [
      ["CM", "breakfast every Monday and Thursday", "15 minutes before breakfast every Monday and Thursday"],
      ["08:00", "08:00 every Monday and Thursday", "15 minutes before 08:00 every Monday and Thursday"],
      ["CM", "breakfast every Monday, Wednesday, and Friday", "15 minutes before breakfast every Monday, Wednesday, and Friday"],
      ["CM", "breakfast every Monday", "15 minutes before breakfast every Monday"],
      ["08:00", "08:00 twice weekly", "15 minutes before 08:00 twice weekly"],
      ["08:00", "08:00 three times a week", "15 minutes before 08:00 three times a week"],
      ["08:00", "15 minutes before 08:00 twice weekly", "15 minutes before 08:00 twice weekly"],
      ["CM", "15 minutes before breakfast every Monday and Thursday", "15 minutes before breakfast every Monday and Thursday"]
    ]) {
      const time = { role: A.Time, text: label, normalized: anchor, relation: R.Before,
        quantity: { value: 15, unit: "min" }, i18n: { en: label } };
      checkGraph({ sourceLocale: "en", sourceText: "", actions: [{
        force: F.Instruction, predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        sourceText: "", span: { start: 0, end: 0 }, args: [{ role: A.Object, text: "the clinic" }, time]
      }] }, (graph, render) => {
        expect(graph.actions[0].args[1]).toMatchObject(time);
        const text = render("en");
        expect(text).toContain("Call the clinic " + expected);
        expect(text.match(/15 minutes before/gu)).toHaveLength(1);
      });
    }
  });

  const call631 = {
    force: F.Instruction, predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
    sourceText: "", span: { start: 0, end: 0 }, args: [{ role: A.Object, text: "the clinic" }]
  };

  it("631720 keeps a measured lead exactly once on alternate day and week anchors", () => {
    for (const [normalized, anchor] of [["08:00", "08:00"], ["CM", "breakfast"]]) {
      for (const [relation, unit] of [[R.Before, "day"], [R.After, "week"]] as const) {
        const cadence = anchor + " every other " + unit;
        const expected = "15 minutes " + relation + " " + cadence;
        for (const label of [cadence, expected]) {
          const time = { role: A.Time, text: label, normalized, relation,
            quantity: { value: 15, unit: "min" }, i18n: { en: label } };
          checkGraph({ sourceText: "", sourceLocale: "en", actions: [
            { ...call631, args: [...call631.args, time] }
          ] }, (_, render) => {
            const text = render("en");
            expect(text).toContain(expected);
            expect(text.match(/15 minutes/gu)).toHaveLength(1);
          });
        }
      }
    }
  });

  it("631720 checks the emitted compound predicate for the selected meal", () => {
    for (const stated of [false, true]) {
      const body = "dizziness while standing or nausea";
      const sourceText = "Call the clinic if " + body + " after breakfast";
      const predicate = body + (stated ? " after breakfast" : "");
      checkGraph({ sourceText, sourceLocale: "en", actions: [call631], relations: [{
        kind: R.If, toActionIndex: 0, span: { start: 16, end: sourceText.length },
        condition: { operator: "any", text: predicate, operands: [
          { role: A.Condition, text: "dizziness" }, { role: A.Condition, text: "nausea" }
        ] },
        conditionTiming: { role: A.Time, relation: R.After, normalized: "CM", text: "breakfast",
          span: { start: sourceText.indexOf("breakfast"), end: sourceText.length } }
      }] }, (_, render) => {
        const text = render("en");
        expect(text).toContain(body);
        expect(text).toMatch(/\bif dizziness while standing or nausea after breakfast(?:[.;]|$)/iu);
        expect(text.match(/after breakfast/gu)).toHaveLength(1);
      });
    }
  });

  it("631720 preserves an inline translation without inventing a label for an unknown code", () => {
    for (const wording of [true, false]) {
      const phrase = "you feel dizzy on standing";
      checkGraph({ sourceText: "", sourceLocale: "en", actions: [{
        force: F.Warning, polarity: AdvicePolarity.Negate, predicate: { lemma: "drive", semanticClass: "activity" },
        sourceText: "", span: { start: 0, end: 0 }, args: [
          { role: A.Condition, text: "", relation: R.If,
            ...(wording ? { i18n: { en: phrase, th: "เวียนศีรษะเมื่อยืน" } } :
              { coding: { system: "urn:clinic:unmapped", code: "unknown-trigger" } }) }
        ]
      }] }, (_, render) => {
        const text = render("en");
        if (wording) {
          expect(text).toContain("if " + phrase);
          expect(render("th")).toContain("เวียนศีรษะเมื่อยืน");
        } else expect(text).not.toMatch(/unknown-trigger|if you feel/u);
      });
    }
  });

  it("631720 keeps unmeasured clock qualifiers even behind a matching bare translation", () => {
    for (const suffix of ["", " on dialysis days", " on clinic days"]) {
      const phrase = "08:00" + suffix;
      for (const label of ["08:00", phrase]) {
        const condition = "dizzy at 08:00";
        checkGraph({ sourceText: "", sourceLocale: "en", actions: [call631], relations: [{
          kind: R.If, toActionIndex: 0, text: "if " + condition,
          condition: { role: A.Condition, text: condition, i18n: { en: condition } },
          conditionTiming: { role: A.Time, relation: R.On, text: phrase, normalized: "08:00", i18n: { en: label } }
        }] }, (_, render) => {
          const text = render("en");
          expect(text).toContain("dizzy at " + phrase);
          expect(text.match(/08:00/gu)).toHaveLength(1);
        });
      }
    }
  });

  it("631720 retains independent clock governors on a condition through both wire formats", () => {
    const options = [
      { relation: R.Before as const, time: "08:00:00" },
      { relation: R.After as const, time: "18:00:00" }
    ];
    checkGraph({ sourceText: "", sourceLocale: "en", actions: [call631], relations: [{
      kind: R.If, toActionIndex: 0, text: "if dizzy",
      condition: { role: A.Condition, text: "dizzy" },
      conditionTiming: { role: A.Time, text: "before 8 am or after 6 pm", clockAlternatives: options }
    }] }, (graph, render) => {
      const timing = graph.relations![0].conditionTiming;
      expect(timing?.relation).toBeUndefined();
      expect(timing?.clockAlternatives).toMatchObject(options);
      const text = render("en");
      expect(text).toContain("before 8 am or after 6 pm");
      expect(text.match(/before/gu)).toHaveLength(1);
    });
  });

  it("I10 keeps the administered volume distinct from the concentration denominator", () => {
    for (const kind of ["spanless", "disjoint", "shared"]) {
      const shared = kind === "shared";
      const theme = shared ? "5 mL oral solution" : "oral solution (5 mg per 5 mL)";
      const source = shared ? "Give " + theme : "Give 5 mL " + theme;
      const start = source.indexOf(theme);
      checkGraph({ sourceLocale: "en", sourceText: source, actions: [{
        force: F.Instruction, sourceText: source, span: { start: 0, end: source.length },
        predicate: { lemma: "give", display: "Give", semanticClass: "administration", realizer: "default", i18n: { th: "ให้" } },
        args: [
          { role: A.Amount, text: "5 mL", quantity: { value: 5, unit: "mL" },
            ...(kind === "spanless" ? {} : { span: { start: 5, end: 9 } }) },
          { role: A.Theme, text: theme, i18n: { th: theme },
            ...(kind === "spanless" ? {} : { span: { start, end: start + theme.length } }) }
        ]
      }] }, (graph, render) => {
        expect(graph.actions[0].args).toMatchObject([
          { role: A.Amount, quantity: { value: 5, unit: "mL" } }, { role: A.Theme, text: theme }
        ]);
        const th = render("th");
        expect(th).toContain(theme);
        expect(th.split("5 มิลลิลิตร").length - 1).toBe(shared ? 0 : 1);
        expect(th.split("5 mL").length - 1).toBe(1);
      });
    }
  });

  it("I11 recognizes a registered left clock suffix across a slash and protects dose fractions", () => {
    const previous = review628220.getMedicationLexerLocalePack("en")!;
    review628220.registerMedicationLexerLocalePack({
      ...previous, clockSuffixSequences: [...(previous.clockSuffixSequences ?? []), ["hours-local"]],
      apply(tokens, source) {
        const base = previous.apply(tokens, source);
        return base.map((token, index) => token.lower === "hours-local" &&
          (base[index - 1]?.kind === "NUMBER" || base[index - 1]?.kind === "TIME_LIKE")
          ? { ...token, clockSuffixLength: 1 } : token);
      }
    });
    try {
      for (const [source, amount, clocks] of [
        ["Take 1 tablet at 8 hours-local/20 hours-local", 1, ["08:00:00", "20:00:00"]],
        ["Take 1 tablet at 8 hours-local / 20 hours-local", 1, ["08:00:00", "20:00:00"]],
        ["Take 1 tablet at 08:15 hours-local/20 hours-local", 1, ["08:15:00", "20:00:00"]],
        ["Take 1 tablet at 08:15 hours-local / 20 hours-local", 1, ["08:15:00", "20:00:00"]],
        ["Take 1/2 tablet at 20 hours-local", 0.5, ["20:00:00"]]
      ] as const) {
        for (const input of views(parseSig(source, { locale: "en" }))) {
          const before = structuredClone(input), members = importCanonicalCourse(input).stages[0].administrations;
          expect(members).toHaveLength(1);
          expect(members[0].amounts?.[0].quantity).toMatchObject({ value: amount, unit: "tab" });
          expect(members[0].schedule?.recurrence?.clocks).toEqual(clocks);
          expect(nextDueDoses(input, query)).toEqual([1, 2, 3, 4].flatMap(day =>
            clocks.map(clock => "2027-01-0" + day + "T" + clock + "+00:00")).slice(0, 4));
          expect(input).toStrictEqual(before);
        }
      }
    } finally { review628220.registerMedicationLexerLocalePack(previous); }
  });

  it("I13 exports inherited eye laterality in Thai whole Site wording and preserves generic Coding", () => {
    for (const [side, supplied, expected] of [
      ["left", "ตา", "ตาซ้าย"], ["right", "ตา", "ตาขวา"],
      ["left", "ตาซ้าย", "ตาซ้าย"], ["left", "บริเวณที่แพทย์ระบุ", "บริเวณที่แพทย์ระบุ"]
    ]) {
      const canonical = side + " eye", coding = { system: "http://snomed.info/sct", code: "81745001" };
      const options = { siteCodeSelections: { canonical, resolution: { coding, text: "eye", i18n: { th: supplied } } } };
      const original = structuredClone(options);
      const parsed = parseSig("Instill 1 drop into the " + canonical + " daily", options);
      const projected = review628220.projectCanonicalCourse(parsed.meta.canonical.course!);
      const r5 = fresh(projected.fhir), r6 = fresh(projected.fhirNext);
      for (const site of [r5[0].site, r6.step![0].component![0].site?.concept]) {
        expect(site?.text).toContain(canonical);
        expect(site?.coding).toContainEqual(expect.objectContaining(coding));
        const labels = (site?._text?.extension ?? [])
          .filter(ext => ext.url === "http://hl7.org/fhir/StructureDefinition/translation" &&
            ext.extension?.some(part => part.url === "lang" && part.valueCode === "th"))
          .map(ext => ext.extension?.find(part => part.url === "content")?.valueString);
        expect(labels).toStrictEqual([expected]);
      }
      for (const input of [parsed.meta.canonical.course!, r5, r6]) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      }
      expect(options).toStrictEqual(original);
    }
  });

  it("B01 inherits the uncoded lower eyelid head for a separately measured right daughter", () => {
    for (const tail of ["right", "right lower eyelid"]) {
      const source = "Apply 1 cm of ointment to the left lower eyelid and 2 cm to the " + tail;
      for (const input of views(parseSig(source))) {
        const before = structuredClone(input);
        const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
        expect(members.map(member => member.target?.text)).toEqual(["left lower eyelid", "right lower eyelid"]);
        expect(members.map(member => member.amounts?.[0].quantity)).toMatchObject([
          { value: 1, unit: "cm line" }, { value: 2, unit: "cm line" }
        ]);
        for (const member of members) {
          expect(member.target?.coding ?? []).toEqual([]);
          expect(member.choice).toBeUndefined();
        }
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("B02 ranks canonical stock before a later configured action while retaining licensing fallback", () => {
    const authored = { code: "local-measure", display: "Measure", argumentParser: "amount-duration" as const };
    const canonical = { code: "local-take", display: "Use", acceptsAmount: true };
    const tokens = lex628220("กิน 1 tablet", { locale: "th" }), original = structuredClone(tokens);
    expect(tokens[0]).toMatchObject({ original: "กิน", canonical: "take" });
    for (const [instructionActionMap, code] of [
      [{ "กิน": authored }, "take"],
      [{ "กิน": authored, take: canonical }, "local-take"],
      [{ take: canonical, "กิน": authored }, "local-take"]
    ] as const) {
      const before = structuredClone(instructionActionMap);
      expect(action628220(tokens, 0, { locale: "th", instructionActionMap })?.definition.code).toBe(code);
      expect(instructionActionMap).toStrictEqual(before);
    }
    const embedded = lex628220("patient กิน 1 tablet", { locale: "th" });
    expect(action628220(embedded, 1, { locale: "th",
      instructionActionMap: { take: { ...canonical, directiveOnlyAliases: ["take"] }, "กิน": authored }
    })?.definition.code).toBe("local-measure");
    expect(tokens).toStrictEqual(original);
  });

  it("keeps qualified inline wording with persistence on the selected finding", () => {
    for (const label of ["dizziness on standing or nausea", "dizziness on standing persists or nausea"]) {
      checkGraph({ sourceText: "", sourceLocale: "en", actions: [{
        force: F.Warning, polarity: AdvicePolarity.Negate, predicate: { lemma: "drive", semanticClass: "activity" },
        sourceText: "", span: { start: 0, end: 0 }, args: [
          { role: A.Condition, text: label, relation: R.If, i18n: { en: label, th: "เวียนศีรษะเมื่อยืนหรือคลื่นไส้" } }
        ]
      }], relations: [{ kind: R.If, toActionIndex: 0, text: "if " + label,
        condition: { operator: "any", operands: [
          { role: A.Condition, text: "dizziness", aspect: "persists", i18n: { en: "dizziness", th: "เวียนศีรษะ" } },
          { role: A.Condition, text: "nausea", i18n: { en: "nausea", th: "คลื่นไส้" } }
        ] } }] }, (_, render) => {
        expect(render("en")).toContain("if dizziness on standing persists or nausea");
        expect(render("th")).toContain("ถ้ายังเวียนศีรษะเมื่อยืนหรือคลื่นไส้");
      });
    }
  });

  it("retains unanimous trigger wording from independent coding systems in either order", () => {
    const display = "Dizziness on standing";
    const clinical = { system: "http://snomed.info/sct", code: "404640003", display };
    const local = { system: "urn:clinic", code: "D1", display };
    for (const codings of [[clinical, local], [local, clinical]]) {
      checkGraph({ sourceLocale: "en", sourceText: "", actions: [{
        force: F.Instruction, predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        sourceText: "", span: { start: 0, end: 0 }, args: [{ role: A.Object, text: "the clinic" }]
      }], relations: [{ kind: R.If, toActionIndex: 0, condition: { role: A.Condition, text: "", codings } }] },
      (graph, render) => {
        expect(graph.relations?.[0].condition).toMatchObject({ codings });
        expect(render("en")).toContain("Call the clinic if dizziness on standing");
        expect(render("th")).toContain(display);
      });
    }
  });

  it("recognizes an equivalent Thai pressure comparison without changing its stored unit", () => {
    const th = "ความดันตัวบนสูงกว่า 100 มม.ปรอท";
    for (const unit of ["mmHg", "mm[Hg]", "MMHG", "mm[hg]"]) {
      checkGraph({ sourceLocale: "en", sourceText: "", actions: [{
        force: F.Instruction, predicate: { lemma: "call", display: "Call", semanticClass: "communication" },
        sourceText: "", span: { start: 0, end: 0 }, args: [{ role: A.Object, text: "the clinic" }]
      }], relations: [{ kind: R.If, toActionIndex: 0, condition: { role: A.Condition, text: "",
        measurement: { kind: "measurement", name: "sbp", operation: "gt", value: 100, unit }, i18n: { th }
      } }] }, (graph, render) => {
        expect(graph.relations?.[0].condition).toMatchObject({ measurement: { unit } });
        expect(render("th")).toContain(th + ".");
        expect(render("en")).toContain("SBP > 100 " + unit);
      });
    }
  });

  it("retains the inline trigger when the Thai argument joiner declines", () => {
    const original = review628220.getAdviceLocaleAdapter("th");
    try {
      review628220.registerAdviceLocaleAdapter({ ...original, joinArguments: () => undefined });
      checkGraph({ sourceText: "", sourceLocale: "en", actions: [{
        force: F.Warning, polarity: AdvicePolarity.Negate, predicate: { lemma: "drive", semanticClass: "activity" },
        sourceText: "", span: { start: 0, end: 0 }, args: [
          { role: A.Condition, text: "dizzy", relation: R.If, i18n: { en: "dizzy", th: "เวียนศีรษะ" } }
        ]
      }] }, (_, render) => expect(render("th")).toContain("ห้ามขับรถถ้าเวียนศีรษะ"));
    } finally {
      review628220.registerAdviceLocaleAdapter(original);
    }
  });

  it("keeps persistence on dizziness alone in a translated disjunction", () => {
    const body = "dizziness or nausea";
    const complete = "ยังเวียนศีรษะอยู่หรือคลื่นไส้";
    for (const th of ["เวียนศีรษะหรือคลื่นไส้", complete]) {
      checkGraph({ sourceText: "", sourceLocale: "en", actions: [{
        force: F.Warning, polarity: AdvicePolarity.Negate, predicate: { lemma: "drive", semanticClass: "activity" },
        sourceText: "", span: { start: 0, end: 0 }, args: [
          { role: A.Condition, text: body, relation: R.If, i18n: { en: body, th } }
        ]
      }], relations: [{ kind: R.If, toActionIndex: 0, text: "if " + body,
        condition: { operator: "any", operands: [
          { role: A.Condition, text: "dizziness", aspect: "persists", i18n: { en: "dizziness", th: "เวียนศีรษะ" } },
          { role: A.Condition, text: "nausea", i18n: { en: "nausea", th: "คลื่นไส้" } }
        ] } }] }, (_, render) => {
        expect(render("en")).toMatch(/Do not drive if dizziness persists or nausea[.]?$/u);
        const warning = render("th");
        expect(warning).toMatch(/ห้ามขับรถถ้ายังเวียนศีรษะ(?:อยู่)?\s*หรือ\s*คลื่นไส้[.]?$/u);
        expect(warning.match(/เวียนศีรษะ/gu)).toHaveLength(1);
        if (th === complete) expect(warning).toContain(complete);
      });
    }
  });

  it("B06 covers one typed inline dizziness trigger only on the matching textless If edge", () => {
    for (const kind of ["same", "different", "unless"]) {
      const dizziness = { role: A.Condition, text: "dizziness",
        coding: { system: "http://snomed.info/sct", code: "404640003", display: "Dizziness" },
        i18n: { en: "dizziness", th: "เวียนศีรษะ" } };
      const condition = kind === "different" ? { role: A.Condition, text: "nausea",
        i18n: { en: "nausea", th: "คลื่นไส้" } } : dizziness;
      const relation = kind === "unless" ? R.Unless : R.If;
      checkGraph({ sourceText: "", sourceLocale: "en", actions: [{
        force: F.Warning, polarity: AdvicePolarity.Negate, predicate: { lemma: "drive", semanticClass: "activity" },
        sourceText: "", span: { start: 0, end: 0 }, args: [{ ...dizziness, relation: R.If }]
      }], relations: [{ kind: relation, toActionIndex: 0, condition }] }, (graph, render) => {
        const en = render("en");
        expect(en).toContain("Do not drive");
        expect(en).toContain("if dizziness");
        if (kind === "same") {
          expect(en.match(/dizziness/gu)).toHaveLength(1);
          const th = render("th");
          expect(th).toContain("ห้ามขับรถ");
          expect(th.match(/เวียนศีรษะ/gu)).toHaveLength(1);
        } else expect(en).toContain(kind === "different" ? "if nausea" : "unless dizziness");
        expect(graph.relations?.[0]).toMatchObject({ kind: relation, condition: { text: condition.text } });
        expect(graph.actions[0].args[0]).toMatchObject({ role: A.Condition, relation: R.If, text: "dizziness" });
      });
    }
  });
});

import * as incremental628675 from "../src";

describe("PR16 6286757495 selected timing and amount roles", () => {
  const api = incremental628675;
  const A = api.AdviceArgumentRole, R = api.AdviceRelation;
  function checkRow(selected: string, check: (text: string) => void, thaiOnly = false) {
    const sourceText = "Call the clinic if you feel dizzy";
    const graph: incremental628675.CanonicalInstructionGraph = {
      sourceText, sourceLocale: "en",
      actions: [{ force: api.AdviceForce.Instruction,
        predicate: { lemma: "call", display: "Call", semanticClass: "communication", i18n: { th: "โทรติดต่อ" } },
        args: [{ role: A.Object, text: "the clinic", i18n: { th: "คลินิก" } }],
        span: { start: 0, end: 15 }, sourceText: "Call the clinic" }],
      relations: [{ kind: R.If, toActionIndex: 0, text: "if you feel dizzy",
        span: { start: 16, end: 33 }, condition: { role: A.Condition, text: "dizzy", normalized: "Dizziness",
          coding: { system: "http://snomed.info/sct", code: "404640003", display: "Dizziness" },
          i18n: thaiOnly ? { th: "เวียนศีรษะ" } : { en: "dizzy", th: "เวียนศีรษะ" }, span: { start: 28, end: 33 } },
        conditionTiming: { role: A.Time, text: "breakfast", normalized: "CM", relation: R.Before,
          i18n: { en: "breakfast", th: "อาหารเช้า" }, sourceId: "independent-time",
          sourceExtensions: [{ url: "urn:clinic:timing-owner", valueString: "retain" }] } }]
    };
    const row: incremental628675.FhirDosage = {
      method: { text: "Take" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: api.FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
      additionalInstruction: [{ id: "direct-warning", text: sourceText,
        _text: api.withPrimitiveTranslation({ id: "direct-warning-text" }, "en", selected) }],
      extension: [api.buildInstructionGraphExtension(graph)!]
    };
    const original = structuredClone(row);
    const native = api.importCanonicalCourse([row]);
    for (const input of [native, fresh([row]), fresh(api.projectCanonicalCourse(native).fhirNext)]) {
      const before = structuredClone(input);
      const member = api.importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
      expect(member.syntax?.instructionGraph?.relations).toMatchObject(graph.relations!);
      const text = api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      for (const sentence of selected.replace(/\.$/u, "").split(". ")) {
        if (!sentence.includes(", and ")) expect(text).toContain(sentence);
        else for (const clause of sentence.split(", and ")) expect(text).toContain(clause);
      }
      check(text);
      expect(input).toStrictEqual(before);
    }
    expect(row).toStrictEqual(original);
  }

  it("keeps a separate message deadline outside a shortened dizziness guard", () => {
    checkRow("Call the clinic if dizzy and leave a message before breakfast.", text => {
      expect(text.match(/before breakfast/giu)).toHaveLength(2);
      expect(text).toContain("leave a message before breakfast");
      expect(text).toMatch(/if (?:you feel )?dizzy before breakfast/iu);
    }, true);
  });

  it("keeps a timed guard on the comma-delimited contact instruction", () => {
    checkRow("Contact the clinic if you feel dizzy, and leave a message if nobody answers.", text => {
      expect(text).toContain("Contact the clinic if you feel dizzy (if you feel dizzy before breakfast), and leave a message if nobody answers");
    });
  });

  it("B04 retains a complete timed guard once after a translated action", () => {
    checkRow("Contact the clinic if you feel dizzy before breakfast.", text => {
      expect(text.match(/contact the clinic/giu)).toHaveLength(1);
      expect(text.match(/dizzy/giu)).toHaveLength(1);
      expect(text.match(/before breakfast/giu)).toHaveLength(1);
    });
  });

  it("B04 separates the action time from the independent dizziness time", () => {
    for (const verb of ["Call", "Contact"]) {
      checkRow(verb + " the clinic before breakfast if you feel dizzy.", text => {
        expect(text).toContain(verb + " the clinic before breakfast if you feel dizzy before breakfast");
        expect(text.match(/dizzy/giu)).toHaveLength(1);
      });
    }
  });

  it("B05 keeps the timed dizziness condition off a later sentence", () => {
    for (const last of ["if no one answers", "before breakfast"]) {
      checkRow("Contact the clinic if dizzy. Leave a message " + last + ".", text => {
        expect(text.toLowerCase()).toContain("contact the clinic if dizzy (if you feel dizzy before breakfast). leave a message " + last);
        expect(text.match(/leave a message/giu)).toHaveLength(1);
        expect(text).not.toContain(last + " before breakfast");
      });
    }
  });

  it("B05 distinguishes a terminal guard from an already timed first sentence", () => {
    checkRow("Contact the clinic if dizzy.", text => {
      expect(text).toContain("Contact the clinic if dizzy before breakfast");
      expect(text.match(/dizzy/giu)).toHaveLength(1);
    });
    checkRow("Contact the clinic if dizzy before breakfast. Leave a message if no one answers.", text => {
      expect(text.match(/dizzy/giu)).toHaveLength(1);
      expect(text.match(/before breakfast/giu)).toHaveLength(1);
    });
  });

  it("B06 audits a companion-only qualification on the two-tablet ordered dose", () => {
    const loading = api.withPrimitiveTranslation(undefined, "en", "For the loading dose only");
    const thai = api.withPrimitiveTranslation(loading, "th", "ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น");
    for (const [_text, missing] of [
      [loading, true], [thai, false], [undefined, false],
      [api.withPrimitiveTranslation(undefined, "en", "Ordered"), false]
    ] as const) {
      const role = { coding: [{ system: "http://terminology.hl7.org/CodeSystem/dose-rate-type",
        code: "ordered", display: "Ordered" }], ...(_text ? { _text } : {}) };
      const wire: incremental628675.FhirR6DosageInstruction = { step: [{ component: [{
        doseAndRate: [{ type: role, doseQuantity: { value: 2, unit: "tab" } }]
      }] }] };
      const original = structuredClone(wire);
      for (const input of [fresh(wire), api.importCanonicalCourse(wire), fresh(api.toFhirR5Dosages(wire))]) {
        const before = structuredClone(input);
        const amount = api.importCanonicalCourse(input).stages[0].administrations[0].amounts[0];
        expect(amount.quantity).toMatchObject({ value: 2, unit: "tab" });
        expect(amount.role).toMatchObject(role);
        expect(api.hasUntranslatedText(input, "th")).toBe(missing);
        expect(api.hasUntranslatedText(input, "en")).toBe(false);
        expect(input).toStrictEqual(before);
      }
      expect(wire).toStrictEqual(original);
    }
  });

  describe("PR16 6287868408 guard scope and coded amount wording", () => {
    it("B01 keeps a conjunctive message deadline separate from the timed dizziness guard", () => {
      checkRow("Contact the clinic if you feel dizzy and leave a message before breakfast.", text => {
        expect(text.match(/contact the clinic/giu)).toHaveLength(1);
        expect(text.match(/leave a message before breakfast/giu)).toHaveLength(1);
        expect(text.match(/if you feel dizzy before breakfast/giu)).toHaveLength(1);
        expect(text.match(/before breakfast/giu)).toHaveLength(2);
      });
      checkRow("Contact the clinic if you feel dizzy before breakfast and leave a message.", text => {
        expect(text.match(/if you feel dizzy before breakfast/giu)).toHaveLength(1);
        expect(text.match(/dizzy/giu)).toHaveLength(1);
        expect(text.match(/before breakfast/giu)).toHaveLength(1);
        expect(text.match(/leave a message/giu)).toHaveLength(1);
      });
    });

    it("I02 audits the ordered Coding display qualification on the two-tablet loading dose", () => {
      const english = "Ordered for the loading dose only";
      const thai = "ใช้สำหรับขนาดยาเริ่มต้นเท่านั้น";
      const loading = api.withPrimitiveTranslation(undefined, "en", english);
      const both = api.withPrimitiveTranslation(loading, "th", thai);
      const stock = api.withPrimitiveTranslation(undefined, "en", "Ordered");
      for (const display of [undefined, "Ordered"]) {
        for (const [_display, missing, qualified] of [
          [loading, true, true], [both, false, true], [stock, false, false], [undefined, false, false]
        ] as const) {
          const coding = { system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "ordered",
            ...(display ? { display } : {}), ...(_display ? { _display } : {}) };
          const wire: incremental628675.FhirR6DosageInstruction = { step: [{ component: [{
            doseAndRate: [{ type: { coding: [coding] }, doseQuantity: { value: 2, unit: "tab" } }]
          }] }] };
          const original = structuredClone(wire);
          for (const input of [fresh(wire), api.importCanonicalCourse(wire), fresh(api.toFhirR5Dosages(wire))]) {
            const before = structuredClone(input);
            const amount = api.importCanonicalCourse(input).stages[0].administrations[0].amounts[0];
            expect(amount.quantity).toMatchObject({ value: 2, unit: "tab" });
            expect(amount.role?.coding).toEqual([coding]);
            if (qualified) {
              expect(api.formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(english);
              if (!missing)
                expect(api.formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(thai);
            }
            expect(api.hasUntranslatedText(input, "en")).toBe(false);
            expect(api.hasUntranslatedText(input, "th")).toBe(missing);
            expect(input).toStrictEqual(before);
          }
          expect(wire).toStrictEqual(original);
        }
      }
    });
  });
});

describe("FULL6288888445 independently supplied R6 conditions", () => {
  const clinical = { mode: "clinical" } as const;
  const exact = { mode: "custom", policy: { unknownContent: "exact" } } as const;
  const source = (value: number, unit: string, display: string, placement: "first" | "last" = "last",
    context = "", redundant = true): review628034.FhirR6DosageInstruction => {
    const translation = { url: "translation", extension: [
      { url: "locale", valueCode: "th" }, { url: "text", valueString: "เวียนศีรษะ" }
    ] };
    const valueCoding = { system: "urn:clinic:observations", code: "dizziness", display };
    return fresh({ step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: review628034.FhirPeriodUnit.Day } },
      condition: [{ text: "Low weight and dizziness", extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
        extension: [{ url: "predicate", extension: [
          { url: "kind", valueCode: "all" },
          { url: "conditions", extension: [
            { url: "kind", valueCode: "measurement" }, { url: "name", valueString: "weight" },
            { url: "operation", valueCode: "lt" }, { url: "value", valueDecimal: value },
            { url: "unit", valueString: unit }, { url: "text", valueString: "weight < " + value + " " + unit + context }
          ] },
          { url: "conditions", extension: [
            { url: "kind", valueCode: "state" }, { url: "name", valueString: "dizziness" },
            { url: "text", valueString: "dizziness" }, { url: "expected", valueBoolean: true },
            ...(redundant ? [{ url: "finding", valueCoding }] : []),
            { url: "wording", extension: [
              ...(placement === "first" ? [translation] : []),
              { url: "role", valueCode: "condition" },
              { url: "text", valueString: "dizziness" },
              { url: "coding", valueCoding: { ...valueCoding, display: "Dizziness" } },
              ...(placement === "last" ? [translation] : [])
            ] }
          ] }
        ] }]
      }] }]
    }] }] });
  };
  const check = (left: ReturnType<typeof source>, right: ReturnType<typeof source>,
    options: typeof clinical | typeof exact, status: string) => {
    const before = structuredClone([left, right, options]);
    for (const [a, b] of [[left, right], [right, left]]) {
      expect(review628034.compareDosages(a, b, options).status).toBe(status);
      expect(review628034.areDosagesEquivalent(a, b, options)).toBe(status === "equivalent");
    }
    expect([left, right, options]).toStrictEqual(before);
  };

  it("pairs explicit translations on the enclosing Boolean condition and preserves unpaired context", () => {
    const thai = "น้ำหนักน้อยและเวียนศีรษะขณะยืน";
    const make = (text: string, translated?: string) => {
      const wire = source(5, "kg", "Dizziness");
      const condition = wire.step![0].component![0].condition![0];
      condition.text = text;
      if (translated) condition._text = review628034.withPrimitiveTranslation(undefined, "th", translated);
      return wire;
    };
    for (const translated of [undefined, thai, "น้ำหนักน้อยและเวียนศีรษะขณะนั่ง"]) {
      const en = make("Low weight and dizziness while standing", translated), th = make(thai);
      expect(review628034.combineMultilingualDosages({ en, th }).ok).toBe(translated === thai);
      expect(review628034.combineMultilingualDosages({ th, en }).ok).toBe(translated === thai);
    }
  });

  it("B01 recognizes a registered weight conversion without losing independent wording", () => {
    const kg = source(5, "kg", "Dizziness"), grams = source(5000, "g", "Dizziness");
    check(kg, source(4, "kg", "Dizziness"), clinical, "different");
    check(source(5, "kg", "Dizziness", "last", " while standing"),
      source(5, "kg", "Dizziness", "last", " while seated"), clinical, "indeterminate");
    check(kg, grams, exact, "different");
    check(kg, grams, clinical, "equivalent");
  });

  const eyePain = (display: string, native = false): review628034.FhirR6DosageInstruction => {
    const finding = { system: "http://snomed.info/sct", code: "41652007", display };
    return fresh<review628034.FhirR6DosageInstruction>({ step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: review628034.FhirPeriodUnit.Day } },
      condition: [{
        code: { coding: [{ system: "http://hl7.org/fhir/CodeSystem/dosage-condition-code", code: "problem-presents" }] },
        operation: "eq", valueBoolean: true, details: { text: "eye pain", ...(native ? { coding: [finding] } : {}) },
        extension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
          extension: [{ url: "predicate", extension: [
            { url: "kind", valueCode: "state" }, { url: "name", valueString: "eye pain" },
            { url: "text", valueString: "eye pain" }, { url: "expected", valueBoolean: true },
            ...(native ? [] : [{ url: "finding", valueCoding: finding }]),
            { url: "wording", extension: [
              { url: "role", valueCode: "condition" }, { url: "text", valueString: "eye pain" }
            ] }
          ] }]
        }]
      }]
    }] }] });
  };

  it("keeps the side named only in the finding display during clinical comparison", () => {
    const left = eyePain("Left eye pain"), right = eyePain("Right eye pain");
    for (const [a, b] of [[left, right], [right, left]]) {
      expect(review628034.compareDosages(a, b, clinical).status).toBe("indeterminate");
      expect(review628034.compareDosages(a, b, exact).status).toBe("different");
    }
    expect(review628034.compareDosages(left, eyePain("Left eye pain"), clinical).status).toBe("equivalent");
    expect(review628034.compareDosages(eyePain("Pain in eye"), eyePain("ปวดตา"), clinical).status).toBe("equivalent");
  });

  it("retains a native eye finding alongside the wording supplied by the predicate", () => {
    const wire = eyePain("Left eye pain", true);
    const course = review628034.importCanonicalCourse(wire);
    const finding = { code: "41652007", display: "Left eye pain" };
    for (const input of [wire, fresh(review628034.projectCanonicalCourse(course).fhirNext),
      fresh(review628034.toFhirR5Dosages(wire))]) {
      expect(review628034.importCanonicalCourse(input).stages[0].administrations[0].predicate).toMatchObject({
        kind: "state", name: "eye pain", expected: true, finding, wording: { role: "condition", text: "eye pain" }
      });
    }
  });

  it("B02 compares the selected finding display even with identical state wording", () => {
    const a = source(5, "kg", "Dizziness");
    check(a, source(5, "kg", "Dizziness"), exact, "equivalent");
    check(a, source(5, "kg", "Dizziness", "last", "", false), exact, "equivalent");
    check(a, source(5, "kg", "Dizzy spells"), exact, "different");
    check(source(5, "kg", "Dizzy spells"), source(5, "kg", "Dizziness", "last", "", false), exact, "different");
  });

  it("B06 compares a Thai translation independently of neighboring named fields", () => {
    const a = source(5, "kg", "Dizziness", "first"), b = source(5, "kg", "Dizziness");
    for (const input of [a, b]) {
      const member = review628034.importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({
        kind: "all", conditions: [
          { kind: "measurement", name: "weight" },
          { kind: "state", name: "dizziness", wording: { i18n: { th: "เวียนศีรษะ" } } }
        ]
      });
    }
    expect(review628034.compareDosages(a, b, { mode: "structural" }).status).toBe("different");
    check(a, b, clinical, "equivalent");
  });
});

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
          const amount = importCanonicalCourse(input).stages[0].administrations[0].amounts[0];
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

import * as review629334 from "../src";

describe("FULL6293349824 registered wording and timing evidence", () => {
  const api = review629334;
  const daily = { frequency: 1, period: 1, periodUnit: api.FhirPeriodUnit.Day };
  const tablet = () => [{ doseQuantity: { value: 1, unit: "tab" } }];

  it("B03 reads a Thai hour before a registered suffix joined to the slash", () => {
    const previous = api.getMedicationLexerLocalePack("th")!;
    api.registerMedicationLexerLocalePack({
      ...previous, clockSuffixSequences: [...(previous.clockSuffixSequences ?? []), ["hours-local"]],
      apply(tokens, source) {
        const base = previous.apply(tokens, source);
        return base.map((token, index) => token.lower === "hours-local" && base[index - 1]?.kind === "NUMBER"
          ? { ...token, clockSuffixLength: 1 } : token);
      }
    });
    try {
      for (const separator of ["/", " / "]) {
        const source = "Take 1 tablet at ๘ hours-local" + separator + "20 hours-local";
        for (const input of views(parseSig(source, { locale: "th" }))) {
          const before = structuredClone(input);
          const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
          expect(members).toHaveLength(1);
          expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          expect(members[0].schedule?.recurrence?.clocks).toEqual(["08:00:00", "20:00:00"]);
          expect(nextDueDoses(input, query)).toEqual([
            "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
            "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
          ]);
          expect(input).toStrictEqual(before);
        }
      }
      const other = lex628220("label hours-local/20 hours-local", { locale: "th" });
      expect(other.map(token => token.original)).not.toContain("/");
    } finally { api.registerMedicationLexerLocalePack(previous); }
  });

  it("B04 requires exact comparison to distinguish retained left and right eye pain codes", () => {
    const exact = { mode: "custom", policy: { unknownContent: "exact" } } as const;
    const codings = (side: string) => ["eye-pain", side + "-eye-pain"].map(code =>
      ({ system: "urn:clinic:observations", code }));
    const eye = (side: string): review629334.FhirR6DosageInstruction => fresh({
      step: [{ component: [{ doseAndRate: tablet(), timing: { repeat: daily },
        condition: [{ text: "eye pain", extension: [{
          url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
          extension: [{ url: "predicate", extension: [
            { url: "kind", valueCode: "state" }, { url: "name", valueString: "eye pain" },
            { url: "text", valueString: "eye pain" }, { url: "expected", valueBoolean: true },
            { url: "wording", extension: [
              { url: "role", valueCode: "condition" }, { url: "text", valueString: "eye pain" },
              ...codings(side).map(valueCoding => ({ url: "argumentCoding", valueCoding }))
            ] }
          ] }]
        }] }]
      }] }]
    });
    const left = eye("left"), right = eye("right"), before = structuredClone([left, right]);
    for (const [x, y] of [[left, right], [right, left]]) {
      const member = importCanonicalCourse(x).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({ kind: "state", name: "eye pain", expected: true,
        wording: { text: "eye pain", codings: codings(x === left ? "left" : "right") } });
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(api.compareDosages(x, fresh(x), exact).status).toBe("equivalent");
      expect(api.compareDosages(x, y, { mode: "clinical" }).status).toBe("indeterminate");
      expect(api.compareDosages(x, y, exact).status).toBe("different");
      expect(api.areDosagesEquivalent(x, y, exact)).toBe(false);
    }
    expect([left, right]).toStrictEqual(before);
  });

  it("B06 keeps the Until result once when a registered article is omitted from the advice label", () => {
    const previous = api.getMedicationLexerLocalePack("en")!;
    api.registerMedicationLexerLocalePack({
      ...previous,
      apply(tokens, source) {
        return previous.apply(tokens, source).map(token =>
          token.lower === "el" ? { ...token, canonical: "the" } : token);
      }
    });
    try {
      for (const article of ["the", "el"]) {
        const result = article + " rash resolves";
        for (const input of views(parseSig("Take one tablet until " + result, { locale: "en" }))) {
          const before = structuredClone(input);
          const member = importCanonicalCourse(input).stages[0].administrations[0];
          expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          expect(member.syntax?.instructionGraph?.actions[0].args).toContainEqual(expect.objectContaining({
            role: AdviceArgumentRole.Result, relation: AdviceRelation.Until, text: result
          }));
          expect(member.additionalInstructions?.[0].text).toBe("Until rash resolves");
          const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
          const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
          expect(en).toContain("Take 1 tablet orally until ");
          expect(en.match(/rash resolves/gi)).toHaveLength(1);
          expect(th.match(/จนกว่า/g)).toHaveLength(1);
          expect(input).toStrictEqual(before);
        }
      }
    } finally { api.registerMedicationLexerLocalePack(previous); }
  });

  it("B14 joins one daily bedtime qualifier to 22:00 while retaining independent timing labels", () => {
    const system = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
    for (const kind of ["explicit", "HS", "BED", "opaque", "label"] as const) {
      const coding = kind === "BED" ? { system, code: "BED" } :
        kind === "opaque" ? { system: "urn:clinic:round", code: "HS" } :
        kind === "label" ? { code: "HS", display: "Evening ward round" } : { code: "HS" };
      const row = {
        method: { text: "Take" }, doseAndRate: tablet(),
        timing: {
          ...(kind === "explicit" ? {} : { code: { coding: [coding] } }),
          repeat: { ...daily, timeOfDay: ["22:00:00"],
            ...(kind === "explicit" ? { when: [api.EventTiming["Before Sleep"]] } : {}) }
        },
        additionalInstruction: [{ coding: [{
          system: "http://snomed.info/sct", code: "21029003", display: "At bedtime"
        }] }]
      };
      for (const input of [importCanonicalCourse(fresh([row])), fresh([row]), fresh({ step: [{ component: [row] }] })]) {
        const before = structuredClone(input);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.schedule?.recurrence).toMatchObject({ ...daily, clocks: ["22:00:00"] });
        if (kind !== "explicit") expect(member.schedule?.code?.coding).toEqual([coding]);
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        if (kind === "opaque" || kind === "label") {
          for (const text of [en, th]) expect(text).toContain(kind === "opaque" ? "HS" : "Evening ward round");
          expect(en).toContain("at 10:00 pm");
          expect(th).toContain("เวลา 22:00");
        } else {
          expect(en).toBe("Take 1 tablet once daily at bedtime at 10:00 pm.");
          expect(th).toBe("รับประทานครั้งละ 1 เม็ด วันละครั้ง ก่อนนอน เวลา 22:00.");
        }
        expect(input).toStrictEqual(before);
      }
    }
  });
});


import { recurrenceFillsSpan as full629682RecurrenceFillsSpan } from "../src/hpsg/rules/timing-rules";

describe("FULL6296828592 bounded clinical predicates and duration ranges", () => {
  it("I07 separates a daily medication cap from an opaque temperature history", () => {
    const observation = "temperature is over 38 C for 2 hours";
    const lead = "Give 5 mL every 6 hours if " + observation;
    for (const limit of ["no more than 4 doses per day", "maximum 4 doses per day"]) {
      const source = lead + " " + limit;
      for (const input of views(parseSig(source))) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        const member = members[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
        expect(member.predicate).toMatchObject({ kind: "text", text: observation });
        expect(member.schedule?.recurrence).toMatchObject({
          period: 6, periodUnit: "h", occurrenceCap: { max: 4, period: 1, periodUnit: "d" }
        });
        expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
        expect(course.instruction).toBe(source);
        expect(input).toStrictEqual(before);
      }
    }
    const episodes = lead + " no more than 4 times per day";
    for (const input of views(parseSig(episodes))) {
      const course = importCanonicalCourse(input);
      expect(course.instruction).toBe(episodes);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].predicate).toMatchObject({ kind: "text", text: observation + " no more than 4 times per day" });
      expect(members[0].schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
      expect(members[0].schedule?.recurrence?.occurrenceCap).toBeUndefined();
      expect(members[0].schedule?.recurrence?.courseLength).toBeUndefined();
    }
  });

  it("I10 keeps a Thai post-unit half on the upper week endpoint only", () => {
    for (const [tail, low, high] of [
      ["1-2 สัปดาห์ ครึ่ง", 1, 2.5], ["1-2 สัปดาห์", 1, 2], ["2 สัปดาห์ ครึ่ง", undefined, 2.5]
    ] as const) {
      const source = "รับประทาน 1 เม็ด วันละครั้ง เป็นเวลา " + tail;
      const parsed = parseSig(source, { locale: "th" });
      for (const input of views(parsed)) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        const member = members[0], recurrence = member.schedule?.recurrence;
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        if (low === undefined) {
          const duration = recurrence?.courseLength;
          expect([duration?.value, duration?.code ?? duration?.unit]).toEqual([high, "wk"]);
          expect(recurrence?.courseLengthRange).toBeUndefined();
        } else {
          const range = recurrence?.courseLengthRange;
          expect([range?.low?.value, range?.low?.code ?? range?.low?.unit,
            range?.high?.value, range?.high?.code ?? range?.high?.unit]).toEqual([low, "wk", high, "wk"]);
        }
        expect(course.instruction).toBe(source);
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("B03 admits a complete distributive weekday after a dotted dose unit", () => {
    for (const [source, recurring] of [
      ["every Monday", true], ["every Thursday", true], ["every Monday call the clinic", false],
      ["at breakfast", false], ["every breakfast", true]
    ] as const) {
      const context = review627159BContext(source);
      expect(full629682RecurrenceFillsSpan(context, 0, context.tokens.length)).toBe(recurring);
    }
    for (const unit of ["mL.", "mL"]) {
      const source = "Give 5 " + unit + " every Monday if temperature is over 38 C";
      for (const input of views(parseSig(source))) {
        const course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        const member = members[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
        expect(member.schedule?.recurrence).toMatchObject({ period: 1, periodUnit: "wk", dayOfWeek: ["mon"] });
        expect(member.predicate).toMatchObject({ kind: "measurement", name: "temperature", operation: "gt", value: 38, unit: "C" });
        expect(evaluateMedicationCondition(member.predicate!, { temperature: 38 })).toBe(false);
        expect(evaluateMedicationCondition(member.predicate!, { temperature: 39 })).toBe(true);
        expect(course.instruction).toBe(source);
      }
    }
  });
});

describe("Regional clinical wording and typed observation keys", () => {
  const api = incremental628675;
  const system = "http://snomed.info/sct";
  const dose = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const en = { locale: "en-GB", realizationMode: "normalized" } as const;
  const th = { ...en, locale: "th" };
  const label = (text: string) => api.withPrimitiveTranslation(undefined, "en-GB", text);
  function inputs(row: incremental628675.FhirR6Dosage) {
    const wire = fresh({ step: [{ component: [row] }] });
    return [wire, api.importCanonicalCourse(wire), fresh(api.toFhirR5Dosages(wire))];
  }
  it("retains the translated loading restriction beside the exact stock role", () => {
    const loading = "Ordered for the loading dose only";
    const coding = [{ system: "http://terminology.hl7.org/CodeSystem/dose-rate-type",
      code: "ordered", _display: label(loading) }];
    for (const text of ["Ordered", "Ordered for maintenance only"]) {
      for (const input of inputs({ doseAndRate: [{ type: { text, coding }, rateQuantity: { value: 25, unit: "mL/h" } }] })) {
        const preview = api.formatSig(input, "long", en);
        expect(preview).toMatch(/25\s*mL\/h/u);
        expect(preview).toContain(text === "Ordered" ? loading : text);
        if (text === "Ordered") expect(api.hasUntranslatedText(input, "th")).toBe(true);
        else expect(preview).not.toContain(loading);
      }
    }
  });
  it("keeps a whole waking restriction alongside a local timing identifier", () => {
    const code = { coding: [{ system: "urn:clinic", code: "waking" }], _text: label("During waking hours") };
    const repeat = { frequency: 1, period: 1, periodUnit: api.FhirPeriodUnit.Day };
    for (const input of inputs({ ...dose, timing: { code, repeat } })) {
      expect(api.importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence).toMatchObject(repeat);
      const preview = api.formatSig(input, "long", en);
      expect(preview).toMatch(/once daily/iu);
      expect(preview).toContain("During waking hours");
    }
  });
  it("honors the regional thin application technique", () => {
    const regional = "Apply a thin layer without rubbing";
    const _display = api.withPrimitiveTranslation(api.withPrimitiveTranslation(undefined, "en", "Apply thinly"), "en-GB", regional);
    for (const input of inputs({ method: { coding: [{ system, code: "420162004", _display }] },
      route: { coding: [{ system, code: "6064005" }] }, doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }] })) {
      expect(api.formatSig(input, "long", en)).toContain(regional);
      expect(api.formatSig(input, "long", { ...en, locale: "en" })).toContain("Apply thinly");
    }
  });
  it("exports the side selected by an eye resolver even when its translation is broader", () => {
    for (const [text, code, supplied, whole] of [["left eye","1290031003","ตา","ตาซ้าย"],
      ["left eye","1290031003","ตาซ้าย","ตาซ้าย"], ["eye","81745001","ตา","ตา"],
      [undefined,"1290031003","ตา","ตาซ้าย"], [undefined,"1290031003","ตาซ้าย","ตาซ้าย"],
      [undefined,"1290032005","ตา","ตาขวา"], [undefined,"81745001","ตา","ตา"]] as const) {
      const parsed = api.parseSig("Instill 1 drop into the eye daily", {
        siteCodeResolvers: [() => ({ text, coding: { code, system }, i18n: { th: supplied } })]
      });
      for (const site of [parsed.fhir[0].site, parsed.fhirNext.step?.[0].component?.[0].site?.concept]) {
        expect(site?.coding?.[0].code).toBe(code);
        expect(api.getPrimitiveTranslation(site?._text, "th")).toBe(whole);
      }
    }
  });
  it("keeps a leading ICU amount label intact after a phase transition", () => {
    const type = { text: "ICU loading infusion only",
      coding: [{ system: "http://terminology.hl7.org/CodeSystem/dose-rate-type", code: "ordered" }] };
    const loading = { type, doseQuantity: { value: 100, unit: "mL" }, rateQuantity: { value: 25, unit: "mL/h" } };
    const wire = { step: [{ component: [dose] }, { component: [{ doseAndRate: [loading] }] }] };
    for (const input of [wire, api.importCanonicalCourse(wire), fresh(api.toFhirR5Dosages(wire))]) {
      const text = api.formatSig(input, "long", en);
      expect(text).toContain("Then: " + type.text);
      expect(text.split(type.text)).toHaveLength(2);
      expect(text).toContain("25 mL/h");
    }
  });

  it("keeps the capitalized IV phase in authored directions", () => {
    const course: incremental628675.CanonicalCourse = { kind: "course", stages: [
      { administrations: [{ kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }] }] },
      { administrations: [{ kind: "administration", text: "IV infusion over one hour",
        amounts: [{ quantity: { value: 25, unit: "mL" }, rate: { value: 25, unit: "mL/h" } }] }] }
    ] };
    expect(api.formatSig(course, "long", { realizationMode: "roundtrip" })).toContain("Then: IV infusion over one hour");
    const localized = api.formatSig(course, "long", { locale: "en", realizationMode: "roundtrip" });
    expect(localized).toContain("25 mL");
    expect(localized).toContain("25 mL/h");
    expect(course.stages[1].administrations[0].text).toBe("IV infusion over one hour");
  });
  it("uses the plural finding key in both coordinated and expanded observations", () => {
    for (const condition of ["nausea and tender breasts persist", "nausea persists and tender breasts persist"]) {
      const parsed = api.parseSig("Take 1 tablet daily only when " + condition);
      for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhirNext), fresh(parsed.fhir)]) {
        expect(api.importCanonicalCourse(input).stages[0].administrations[0].predicate).toMatchObject({
          kind: "all", conditions: [{ name: "nausea persists" }, { name: "tender breasts persist" }]
        });
      }
    }
  });
  it("audits only the actual route wording and prints the stock Thai IV phrase once", () => {
    for (const input of inputs({ ...dose, route: { coding: [{ system, code: "26643006" }], text: "ทางปาก" } }))
      expect(api.hasUntranslatedText(input, "th")).toBe(false);
    const iv = "เข้าหลอดเลือดดำ";
    for (const input of inputs({ doseAndRate: [{ doseQuantity: { value: 25, unit: "mL" } }],
      route: { coding: [{ system, code: "47625008", _display: api.withPrimitiveTranslation(undefined, "th", iv) }] } }))
      expect(api.formatSig(input, "long", th).split(iv)).toHaveLength(2);
  });
  it("does not assign graph language to separate route directions", () => {
    const text = "by mouth using the blue cup";
    const graph: incremental628675.CanonicalInstructionGraph = { sourceText: "รับประทาน 1 เม็ด", sourceLocale: "th", actions: [] };
    const course: incremental628675.CanonicalCourse = { kind: "course", stages: [{ administrations: [{
      kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
      route: { text, coding: [{ system, code: "26643006" }] }, syntax: { ...api.parseSig("รับประทาน 1 เม็ด").meta.canonical.course!.stages[0].administrations[0].syntax!, instructionGraph: graph }
    }] }] };
    expect(api.formatSig(course, "long", th)).toContain(text);
    expect(api.hasUntranslatedText(course, "th")).toBe(true);
  });
});

describe("localized withholding on independently readable courses", () => {
  it.each([
    { source: "Take 1 tablet once daily. Do not take if you have a fever.", frequency: 1,
      finding: "386661006", condition: "มีไข้", english: "fever" },
    { source: "Take 1 tablet once daily. Do not take if dizzy.", frequency: 1,
      finding: "404640003", condition: "เวียนศีรษะ", english: "dizziness" },
    { source: "Take 1 tablet twice daily. Do not take if rash develops.", frequency: 2,
      finding: "271807003", condition: "rash develops", english: "rash develops" },
    { source: "1 tab po daily, do not take if fever; call clinic if fever", frequency: 1,
      finding: "386661006", condition: "มีไข้", english: "fever", callback: true },
    { source: "1 tab po PC PRN constipation, take with plenty of water, do not take when having fever",
      finding: "386661006", condition: "มีไข้", english: "fever", prn: true }
  ])("renders one withholding decision for $english in $source", ({ source, frequency, finding, condition, english, callback, prn }) => {
    const parsed = parseSig(source, { locale: "en" });
    for (const input of [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input);
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.predicate).toMatchObject({ kind: "not", condition: { kind: "state", finding: { code: finding } } });
      const th = formatSig(input, "long", { locale: "th" });
      const en = formatSig(input, "long", { locale: "en" });
      expect(en).toContain("unless " + english);
      expect(en).toMatch(new RegExp("^Take 1 tablet orally " +
        (prn ? "after meals as needed for constipation" : frequency === 1 ? "once daily" : "twice daily") +
        " unless " + english + "(?:[.]|$)", "iu"));
      if (condition === "มีไข้") {
        expect(th).toMatch(/^(?:รับประทาน(?:ครั้งละ)?\s*1\s*เม็ด[^.;]*?เว้นแต่\s*มีไข้|(?:ห้าม|อย่า|ไม่ให้)รับประทาน[^.;]*?(?:ถ้า|เมื่อ)มีไข้)(?:[.]|$)/u);
      } else if (condition === "rash develops") {
        expect(th).toMatch(/^รับประทาน(?:ครั้งละ)?\s*1\s*เม็ด\s*วันละ 2 ครั้ง\s*เว้นแต่\s*(?:ปัจจุบัน: มีผื่น; ข้อความเดิม: )?rash develops/u);
      } else expect(th).toContain("เว้นแต่");
      expect.soft(th.split(condition)).toHaveLength(callback ? 3 : 2);
      if (condition === "เวียนศีรษะ") expect(th).toMatch(/^รับประทาน(?:ครั้งละ)?\s*1\s*เม็ด[^.;]*เว้นแต่\s*เวียนศีรษะ/u);
      expect.soft(en.split(english)).toHaveLength(callback ? 3 : 2);
      if (callback) {
        expect(th).toContain("โทรติดต่อคลินิกถ้ามีไข้");
        expect(en).toContain("Call clinic if fever");
      }
      if (prn) {
        expect(member.asNeeded).toBe(true);
        expect(member.schedule?.recurrence?.anchors).toEqual(["PC"]);
        expect(th).toContain("หลังอาหาร ใช้เมื่อท้องผูก");
        expect(th).toContain("พร้อมน้ำดื่มจำนวนมาก");
        expect(en).toContain("after meals as needed for constipation");
        expect(en).toContain("with plenty of water");
      } else {
        expect(member.schedule?.recurrence).toMatchObject({ frequency, period: 1, periodUnit: "d" });
        expect(member.asNeeded).not.toBe(true);
      }
      expect(input).toStrictEqual(before);
    }
  });
});

describe("localized withholding on independently supplied advice", () => {
  it("keeps the clinic's extra action even when the source row matches the entire guard", () => {
    const text = "Do not take if dizzy";
    const source = "Take 1 tablet once daily. " + text + ".";
    const selected = parseSig(source).meta.canonical.course!.stages[0].administrations[0];
    const graph = selected.syntax!.instructionGraph!;
    const frame = graph.actions.find(action => action.polarity === AdvicePolarity.Negate)!;
    const wording = "ห้ามรับประทานถ้าเวียนศีรษะและให้นั่งพัก";
    const row: Q755Dosage = {
      text: source, method: { text: "Take" },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: Q755Period.Day } },
      extension: [q755BuildGraph(graph)!],
      additionalInstruction: [{
        text, _text: { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/translation",
          extension: [{ url: "lang", valueCode: "th" }, { url: "content", valueString: wording }] }] },
        extension: [q755BuildGraph({ sourceText: source, sourceLocale: "en", actions: [frame],
          coverage: { understoodCharacters: frame.span.end - frame.span.start, opaqueCharacters: 0, ratio: 1, complete: true }
        })!]
      }]
    };
    q755SetCondition(row, selected.predicate!);
    const native = importCanonicalCourse(fresh([row]));
    for (const input of [native, fresh([row]), fresh(q755Project(native).fhirNext)]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({ kind: "not", condition: { name: "dizzy" } });
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(formatSig(input, "long", { locale: "th" }).split(wording)).toHaveLength(2);
    }
  });

  it("does not invoke live relation wording to compare an existing row label", () => {
    const parsed = parseSig("Take 1 tablet once daily. Do not take if dizzy.", { locale: "en" });
    const stock = Full627159Root.getInstructionActionLocaleAdapter("th");
    try {
      Full627159Root.registerInstructionActionLocaleAdapter({
        ...stock, postposedCondition() { throw new Error("unexpected translation probe"); }
      });
      for (const input of [fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
        const th = formatSig(input, "long", { locale: "th" });
        expect(th).toContain("1 เม็ด วันละครั้ง");
        expect(th).toContain("เว้นแต่ เวียนศีรษะ");
        expect(th).toMatch(/^รับประทาน(?:ครั้งละ)?\s*1\s*เม็ด[^.;]*เว้นแต่\s*เวียนศีรษะ/u);
      }
    } finally {
      Full627159Root.registerInstructionActionLocaleAdapter(stock);
    }
  });
});

describe("independent translated course qualifiers", () => {
  const unit = { value: 1, unit: "tab" };
  const tablet = { doseAndRate: [{ doseQuantity: unit }], timing: { repeat: {
    frequency: 1, period: 1, periodUnit: Q755Period.Day, timeOfDay: ["08:00:00"] } } };
  const english = { locale: "en-GB", realizationMode: "normalized" } as const;
  const translated = (text: string, language = "th") => Full627159Root.withPrimitiveTranslation(undefined, language, text);
  it.each(["member", "stage", "course"])("keeps a Thai-only action with its %s limit", level => {
    const action = "โทรติดต่อคลินิก";
    const policy = { safety: { _ifExceeded: translated(action),
      doseLimit: [{ scope: "administration" as const, valueQuantity: { value: 2, unit: "tab" } }] } };
    const wire = { ...(level === "course" ? policy : {}), step: [{ ...(level === "stage" ? policy : {}),
      component: [level === "member" ? { ...tablet, ...policy } : tablet] }] };
    if (level === "stage") {
      const item = Full627159Root.fromFhirDosage(fresh(toFhirR5Dosages(wire))[0], english);
      for (const view of [item.shortText, item.longText]) {
        expect(view.split(action)).toHaveLength(2);
        expect(view).toMatch(/(?:08|8):00/);
        expect(view).toMatch(/\b2 (?:tab|tablet)/);
      }
    }
    for (const input of [wire, importCanonicalCourse(wire), fresh(toFhirR5Dosages(wire))]) {
      const text = formatSig(input, "long", english);
      expect(text).toMatch(/1 tablet.*8:00/i);
      expect(text).toContain("2 tablet");
      expect(text.split(action)).toHaveLength(2);
    }
  });
  it("selects the supplied coding display before unrelated language fallback", () => {
    const code = { coding: [{ system: "urn:clinic", code: "before-run", display: "Before dialysis" }],
      _text: translated("ก่อนฟอกไต") };
    const wire = { step: [{ component: [{ ...tablet, timing: { ...tablet.timing, code } }] }] };
    for (const input of [wire, importCanonicalCourse(wire), fresh(toFhirR5Dosages(wire))]) {
      const text = formatSig(input, "long", english);
      expect(text).toContain("Before dialysis");
      expect(text).toContain("8:00");
      expect(formatSig(input, "long", { locale: "th" })).toContain("ก่อนฟอกไต");
    }
  });
  it("shows a qualified intrathecal route including the selected route and regional technique", () => {
    const route = { coding: [{ system: "http://snomed.info/sct", code: "72607000",
      _display: translated("via lumbar catheter", "en-GB") }] };
    const wire = { step: [{ component: [{ route, doseAndRate: [{ doseQuantity: { value: 2, unit: "mL" } }] }] }] };
    for (const input of [wire, importCanonicalCourse(wire), fresh(toFhirR5Dosages(wire))]) {
      const text = formatSig(input, "long", english);
      expect(text).toMatch(/2 mL/i);
      expect(text).toMatch(/intrathecal/i);
      expect(text).toContain("via lumbar catheter");
    }
  });
  it("keeps displacement wording on treatment-relative scalar and range starts", () => {
    const contextCode = { coding: [{ system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" }] };
    const hours = (value: number) => ({ value, unit: "h", code: "h", system: "http://unitsofmeasure.org",
      _unit: translated("elapsed hours", "en-GB") });
    for (const offset of [{ offsetDuration: hours(2) }, { offsetRange: { low: hours(2), high: hours(4) } }]) {
      const wire = { step: [{ start: { contextCode, ...offset }, component: [tablet] }] };
      const view = formatSig(wire, "long", english);
      expect(view).toContain("2 elapsed hours");
      if (offset.offsetRange) expect(view).toContain("4 elapsed hours");
      expect(view).toContain("1 tablet");
    }
  });
  it("keeps the independent occurrence while updating its elapsed time", () => {
    const text = "2 days after the second dialysis session";
    const start = { text, contextCode: { text: "Dialysis session" }, offsetDuration: { value: 5, code: "d" } };
    const wire = fresh({ step: [{ start, component: [tablet] }] });
    for (const input of [wire, importCanonicalCourse(wire)]) {
      const view = formatSig(input, "long", english);
      expect(view).toContain("second dialysis session");
      expect(view).toContain("5 days");
      expect(view).not.toContain("2 days");
    }
  });
  it("keeps an independent occurrence when the event has its own translation", () => {
    const text = "After the second dialysis session";
    const contextCode = { text: "Dialysis session", _text: translated("การฟอกไต", "th") };
    const wire = fresh({ step: [{ start: { text, contextCode }, component: [tablet] }] });
    for (const input of [wire, importCanonicalCourse(wire)]) {
      const view = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(view).toContain(text);
      expect(view.split("การฟอกไต")).toHaveLength(2);
    }
  });
  it("keeps the dialysis occurrence wording separate from its displacement", () => {
    const text = "After the second dialysis session";
    const contextCode = { text: "Dialysis session", coding: [{ system: "urn:clinic", code: "dialysis" }] };
    for (const offsetDuration of [undefined, { value: 2, unit: "h", code: "h" }]) {
      const wire = fresh({ step: [{ end: { contextCode, text, offsetDuration }, component: [tablet] }] });
      for (const input of [wire, importCanonicalCourse(wire)]) {
        const view = formatSig(input, "long", english);
        expect(view).toContain(text);
        if (offsetDuration) expect(view).toMatch(/2 (?:h|hours) after Dialysis session/i);
      }
    }
  });
  it("shows and audits a localized treatment start without changing the typed anchor", () => {
    const label = "เริ่มการรักษาที่คลินิก";
    const coding = [{ system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" }];
    for (const supplied of [false, true]) {
      const contextCode = supplied ? { coding, _text: translated(label, "th") } : { coding };
      const wire = { step: [{ start: { contextCode }, component: [tablet] }] };
      const native = importCanonicalCourse(wire);
      expect(native.stages[0].start?.anchor).toBe("treatment-start");
      for (const input of [wire, native]) {
        expect(Full627159Root.hasUntranslatedText(input, "en")).toBe(supplied);
        expect(Full627159Root.hasUntranslatedText(input, "th")).toBe(false);
        if (supplied) expect(formatSig(input, "long", { locale: "th" })).toContain(label);
      }
    }
  });

  it.each([2, -2])("keeps the regional time unit on a signed dialysis offset of %s hours", value => {
    const end = { contextReference: { reference: "Appointment/dialysis", display: "Dialysis session" },
      offsetDuration: { value, unit: "h", code: "h", system: "http://unitsofmeasure.org",
        _unit: translated("elapsed hours", "en-GB") } };
    const wire = { step: [{ end, component: [tablet] }] };
    for (const input of [wire, importCanonicalCourse(wire), fresh(toFhirR5Dosages(wire))]) {
      const text = formatSig(input, "long", english);
      expect(text).toContain("2 elapsed hours " + (value > 0 ? "after" : "before") + " Dialysis session");
      expect(text).toContain("1 tablet");
    }
  });
});

describe("supplied clock alternatives on a procedure", () => {
  const api = Full627159Root;
  const first = { relation: AdviceRelation.Before as const, time: "08:00:00" };
  const last = { relation: AdviceRelation.After as const, time: "17:00:00" };
  const wire = (text: string, options: NonNullable<Full627159Root.AdviceArgument["clockAlternatives"]>) => {
    const sourceText = "Reinsert the ring";
    const graph: Q755Graph = { sourceText, sourceLocale: "en", actions: [{
      force: Q755Force.Sequence, predicate: { lemma: "reinsert", display: "Reinsert" },
      sourceText, span: { start: 0, end: sourceText.length },
      args: [{ role: AdviceArgumentRole.Object, text: "the ring" },
        { role: AdviceArgumentRole.Time, text, clockAlternatives: options }]
    }] };
    return [{ extension: [q755BuildGraph(graph)!] }];
  };
  const daily = (text: string, options: NonNullable<Full627159Root.AdviceArgument["clockAlternatives"]>) =>
    [{ ...wire(text, options)[0], doseAndRate: [{ doseQuantity: { value: 1, unit: "ring" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: Q755Period.Day } } }];
  it("retains restrictions beyond matching time windows but allows harmless reordering", () => {
    const times = "before 08:00 or after 17:00";
    const dialysis = daily(times + " on dialysis days", [first, last]);
    const other = daily(times + " on non-dialysis days", [first, last]);
    expect(api.compareDosages(dialysis, other).status).not.toBe("equivalent");
    expect(api.compareDosages(daily(times, [first, last]), daily("after 17:00 or before 08:00", [last, first])).status)
      .toBe("equivalent");
    expect(api.compareDosages(dialysis, fresh(dialysis)).status).toBe("equivalent");
  });
  it("keeps a missing clock limit distinct from an open-ended after instruction", () => {
    const missing = { url: "beforeClockOption", _valueTime: {
      extension: [{ url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }]
    } };
    const lower = { relation: AdviceRelation.After as const, time: "06:00:00" };
    for (const supplied of [false, true]) {
      const option = supplied ? { ...lower, windowId: "first", windowExtensions: [missing] } : lower;
      const source = wire("", [option]);
      const order = daily("", [option]);
      for (const ordering of ["clinical", "preserve", "multiset"] as const) {
        const options = { policy: { ordering } };
        expect(api.compareDosages(order, fresh(order), options).status).toBe(supplied ? "indeterminate" : "equivalent");
        expect(api.areDosagesEquivalent(order, fresh(order), options)).toBe(!supplied);
      }
      for (const input of [source, importCanonicalCourse(source), fresh(api.toDosageDetails(source))]) {
        const view = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(view).toMatch(/after 0?6:00/i);
        expect(/timing requires review/i.test(view)).toBe(supplied);
        expect(/ตรวจสอบ/.test(formatSig(input, "long", { locale: "th" }))).toBe(supplied);
        expect(JSON.stringify(toFhirR5Dosages(importCanonicalCourse(input))).includes("data-absent-reason")).toBe(supplied);
      }
    }
  });
  it("ignores transport IDs only when all measured leads and limits agree with the supplied wording", () => {
    const label = "15 minutes before 08:00 or after 17:00";
    for (const value of [15, 30]) {
      const lead = { value, unit: "min", id: "clinical-lead" };
      const source = wire(label, [{ ...first, quantity: lead }, last]);
      const native = importCanonicalCourse(source);
      const view = formatSig(native, "long", { locale: "en", realizationMode: "normalized" });
      expect(view.split("17:00")).toHaveLength(value === 15 ? 2 : 3);
      if (value !== 15) expect(view).toContain("30");
      expect(JSON.stringify(toFhirR5Dosages(native))).toContain("clinical-lead");
    }
  });

  it("compares the supplied clock token exactly only under the retained-content policy", () => {
    const input = (time: string) => fresh(daily("before 08:00 or after 17:00", [{ ...first, time }, last]));
    const a = input("08:00:00.0"), b = input("08:00:00.00");
    const exact = { mode: "custom", policy: { unknownContent: "exact" } } as const;
    expect(api.compareDosages(a, b).status).toBe("equivalent");
    expect(api.compareDosages(a, b, exact).status).toBe("different");
    expect(api.compareDosages(a, fresh(a), exact).status).toBe("equivalent");
  });
  it("distinguishes independently supplied clock annotations only under exact content", () => {
    const tagged = (valueString: string) => daily("before 08:00 or after 17:00",
      [{ ...first, windowExtensions: [{ url: "urn:clinic:shift", valueString }] }, last]);
    const a = tagged("early"), b = tagged("morning");
    expect(api.compareDosages(a, b, { mode: "custom", policy: { unknownContent: "exact" } }).status).toBe("different");
    expect(api.compareDosages(a, b, { mode: "custom", policy: { unknownContent: "ignore" } }).status).toBe("equivalent");
  });
  it("renders all the typed bounds of a textless Time without sharing a lead", () => {
    const row = wire("", [{ ...first, quantity: { value: 15, unit: "min" } },
      { ...last, and: [{ relation: AdviceRelation.Before, time: "21:00:00" }] }]);
    const native = importCanonicalCourse(row);
    for (const input of [row, native, fresh(q755Project(native).fhirNext)]) {
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/Reinsert.*ring.*15 minutes before 0?8:00.* or .*after 17:00.* and .*before 21:00/i);
      expect(text.match(/15 minutes/g)).toHaveLength(1);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toMatch(/15 นาที.*ก่อน.*08:00.*หรือ.*หลัง.*17:00.*และ.*ก่อน.*21:00/);
    }
  });
  it("retains the quantity element ID on a fresh measured clock option", () => {
    const source = wire("", [{ ...first, quantity: { value: 15, unit: "min" } }, last])[0].extension;
    const quantity = (parts: Full627159Root.FhirExtension[]): Full627159Root.FhirExtension | undefined => {
      for (const part of parts) {
        if (part.url === "quantity") return part;
        const child = part.extension && quantity(part.extension);
        if (child) return child;
      }
    };
    // Assemble a new wire tree with an independently identified Quantity.
    const supplied = fresh(source);
    quantity(supplied)!.id = "lead";
    const decoded = api.parseInstructionGraphExtension(supplied)!;
    expect(decoded.actions[0].args[1].clockAlternatives?.[0].quantity).toMatchObject({ value: 15, unit: "min" });
    expect(quantity([q755BuildGraph(decoded)!])).toStrictEqual(quantity(supplied));
  });
});

describe("independent route, site and conditional vocabulary", () => {
  it("keeps the registered nasal route after a spray dose before the weekday complement", () => {
    const row = parseSig("1 spray IN the other days").fhir[0];
    expect(row.doseAndRate?.[0].doseQuantity?.value).toBe(1);
    expect(row.route?.coding?.[0].code).toBe("46713006");
    expect(parseSig("Take 1 tablet in the other days").fhir[0].route?.coding?.[0].code).toBe("26643006");
  });
  it("ends a qualified eczema target before its topical route", () => {
    const requests: string[] = [];
    const parsed = parseSig("Apply 1 g to dry eczema topically twice daily", {
      siteCodeResolvers: [request => { requests.push(request.text); return undefined; }]
    });
    expect(requests).toEqual(["dry eczema"]);
    const row = parsed.fhir[0];
    expect(row.site?.text).toBe("dry eczema");
    expect(row.doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "g" });
    expect(row.route?.coding?.[0].code).toBe("6064005");
    expect(row.timing?.repeat?.frequency).toBe(2);
  });
  it("completes a supplied Thai condition once without leaking a proposition into a nominal slot", () => {
    const symptomMap = { "burning tongue": { text: "burning tongue",
      conditionI18n: { th: "มีอาการแสบลิ้น", en: "you have a burning tongue" } } };
    expect(Full627159Root.suggestSig("เมื่อมีอาการแสบลิ้", { locale: "th", symptomMap }))
      .toContain("เมื่อมีอาการแสบลิ้น");
    expect(Full627159Root.suggestSig("Use as needed for you", { locale: "en", symptomMap }))
      .not.toContain("Use as needed for you have a burning tongue");
  });
  it("keeps the authored Thai eye restriction when the nominal hook is absent", () => {
    const stock = Full627159Root.getInstructionActionLocaleAdapter("th");
    try {
      Full627159Root.registerInstructionActionLocaleAdapter({ ...stock, bodySiteNominalModifiers: undefined });
      const result = parseSig("หยอด 1 หยด เฉพาะตาซ้าย", { siteCodeResolvers: [() => ({ text: "ตาซ้าย" })] });
      expect(result.fhir[0].doseAndRate?.[0].doseQuantity?.value).toBe(1);
      for (const site of [result.fhir[0].site, result.fhirNext.step?.[0].component?.[0].site?.concept])
        expect(site?.text).toBe("เฉพาะตาซ้าย");
      const selected = parseSig("Apply to the eye only", {
        siteCodeResolvers: [() => ({ text: "left eye", i18n: { th: "ตาซ้าย" } })]
      });
      for (const input of [fresh(selected.fhir), fresh(selected.fhirNext)])
        expect(formatSig(input, "long", { locale: "th" })).toContain("ตาซ้ายเท่านั้น");
    } finally {
      Full627159Root.registerInstructionActionLocaleAdapter(stock);
    }
  });
});

import { shiftCanonicalSigClauses as shiftTargets } from "../src/ir";
it("rebases every branch of a nested withholding target once", () => {
  const clause = structuredClone(parseSig("Take 1 tablet").meta.canonical.clauses![0]);
  const shared = { start: 1, end: 5 };
  const separate = { start: 8, end: 12 };
  const target = {
    sourceActionRanges: [shared], members: [{ sourceActionRanges: [shared] },
      { members: [{ sourceActionRanges: [separate] }] }]
  };
  clause.clinicalAdjuncts = { ...clause.clinicalAdjuncts, conditionTarget: target };
  shiftTargets([clause], 17);
  expect(shared).toEqual({ start: 18, end: 22 });
  expect(separate).toEqual({ start: 25, end: 29 });
});

describe("Anatomical scope and translated condition qualifiers on imported orders", () => {
  it.each(["plantar heel", "cracked skin", "plantar surface of both heels", "Entire heel"])(
    "retains both heels and the placement for %s", display => {
      const concept = { text: "both heels", coding: [{ system: "http://snomed.info/sct", code: "362804005", display }] };
      const order = { step: [{ component: [{ site: { concept },
        doseAndRate: [{ doseQuantity: { value: 2, unit: "g" } }] }] }] };
      for (const input of [order, importCanonicalCourse(order), fresh(toFhirR5Dosages(order))]) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.targetCount).toBe(2);
        expect(member.target?.coding?.[0]).toMatchObject({ code: "362804005", display });
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(en.match(/\bboth heels\b/gi)).toHaveLength(1);
        if (display !== "Entire heel") expect(en).toContain(display);
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(th).toContain(display === "Entire heel" ? "ส้นเท้าทั้งสองข้าง" : display);
        expect(review628034.hasUntranslatedText(input, "th")).toBe(display !== "Entire heel");
      }
    });

  it("distinguishes coded knee sites without a counted condition", () => {
    function knee(code: string, description: string) {
      const condition = { code: { text: "knee pain" }, text: "knee pain", extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
        extension: [{ url: "predicate", extension: [
          { url: "kind", valueCode: "state" }, { url: "name", valueString: "knee pain" },
          { url: "text", valueString: "knee pain" }, { url: "expected", valueBoolean: true },
          { url: "wording", extension: [
            { url: "role", valueCode: "condition" }, { url: "text", valueString: "knee pain" },
            { url: "component", extension: [
              { url: "role", valueCode: "qualifier" }, { url: "text", valueString: description },
              { url: "coding", valueCoding: { code, system: "https://clinic.example/knee" } }
            ] }
          ] }
        ] }]
      }] };
      const row = { step: [{ component: [{ condition: [condition],
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] }] }] };
      return [row, importCanonicalCourse(row), fresh(toFhirR5Dosages(row))];
    }
    const left = knee("L", "left knee"), right = knee("R", "เข่าขวา"), same = knee("L", "เข่าซ้าย");
    const clinical = { mode: "clinical" } as const;
    for (let i = 0; i < left.length; i++) {
      const en = left[i], th = right[i];
      expect(review628034.compareDosages(en, same[i], clinical).status).toBe("equivalent");
      expect(review628034.compareDosages(en, th, clinical).status).toBe("different");
      expect(review628034.compareDosages(th, en, clinical).status).toBe("different");
      expect(review628034.combineMultilingualDosages({ en, th }).ok).toBe(false);
    }
  });

  it("compares selected missed dose counts before accepting identical observation labels", () => {
    const source = (count: number, consecutive = false, concept = "missed-medication-dose") => {
      const condition = { code: { text: "missed doses" }, text: "missed doses", extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
        extension: [{ url: "predicate", extension: [
          { url: "kind", valueCode: "state" }, { url: "name", valueString: "missed doses" },
          { url: "text", valueString: "missed doses" }, { url: "expected", valueBoolean: true },
          { url: "wording", extension: [
            { url: "role", valueCode: "condition" }, { url: "text", valueString: "missed doses" },
            { url: "conceptId", valueString: concept },
            ...(consecutive ? [{ url: "component", extension: [
              { url: "role", valueCode: "qualifier" }, { url: "text", valueString: "consecutive" }
            ] }] : []),
            { url: "quantity", extension: [
              { url: "value", valueDecimal: count }, { url: "unit", valueString: concept === "missed-medication-dose" ? "dose" : "tab" }
            ] }
          ] }
        ] }]
      }] };
      return { step: [{ component: [{ condition: [condition],
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] }] }] };
    };
    const forms = (count: number) => {
      const order = source(count);
      return [order, importCanonicalCourse(order), fresh(toFhirR5Dosages(order))];
    };
    const clinical = { mode: "clinical" } as const;
    for (const [x, y] of [[2, 3], [3, 2]]) {
      const left = forms(x), same = forms(x), right = forms(y);
      for (let i = 0; i < left.length; i++) {
        const en = left[i], th = right[i];
        expect(formatSig(en, "long", { locale: "en", realizationMode: "normalized" })).toContain(`miss ${x} doses`);
        expect(formatSig(th, "long", { locale: "th", realizationMode: "normalized" })).toContain(`ลืมยา ${y} ครั้ง`);
        expect(review628034.compareDosages(en, same[i], clinical).status).toBe("equivalent");
        expect(review628034.combineMultilingualDosages({ en, th: same[i] }).ok).toBe(true);
        expect(review628034.compareDosages(en, th, clinical).status).toBe("different");
        expect(review628034.areDosagesEquivalent(en, th, clinical)).toBe(false);
        expect(review628034.combineMultilingualDosages({ en, th }).ok).toBe(false);
      }
    }
    const pair = source(2, true);
    expect(formatSig(pair, "long", { locale: "en", realizationMode: "normalized" })).toContain("2 consecutive doses");
    expect(formatSig(pair, "long", { locale: "th", realizationMode: "normalized" })).toContain("2 ครั้งติดต่อกัน");
    expect(review628034.compareDosages(pair, source(2, true), clinical).status).toBe("equivalent");
    for (const [en, th] of [[pair, source(2)],
        [source(2, false, "missed-hormone-tablet"), source(2, false, "missed-contraceptive-pill")]]) {
      expect(review628034.compareDosages(en, th, clinical).status).toBe("different");
      expect(review628034.combineMultilingualDosages({ en, th }).ok).toBe(false);
    }
  });

  it("distinguishes standing from seated dizziness with the same English finding", () => {
    const source = (thai?: string, locale = "th", displayOnly = false) => {
      const valueCoding = { system: "urn:clinic:observations", code: "dizziness", display: "Dizziness",
        ...(displayOnly && thai ? { _display: review628034.withPrimitiveTranslation(undefined, locale, thai) } : {}) };
      const condition = { code: { text: "dizziness" }, text: "dizziness", extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
        extension: [{ url: "predicate", extension: [
          { url: "kind", valueCode: "state" }, { url: "name", valueString: "dizziness" },
          { url: "text", valueString: "dizziness" }, { url: "expected", valueBoolean: true },
          { url: "finding", valueCoding }, { url: "wording", extension: [
            { url: "role", valueCode: "condition" }, { url: "text", valueString: "dizziness" },
            { url: "coding", valueCoding }, ...(thai && !displayOnly ? [{ url: "translation", extension: [
              { url: "locale", valueCode: locale }, { url: "text", valueString: thai }
            ] }] : [])
          ] }
        ] }]
      }] };
      return fresh({ step: [{ component: [{ condition: [condition],
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] }] }] });
    };
    const standing = "เวียนศีรษะขณะยืน", seated = "เวียนศีรษะขณะนั่ง";
    expect(review628034.compareDosages(source(standing, "th", true), source(seated, "th", true)).status)
      .toBe("indeterminate");
    const plain = source(), restricted = source(standing);
    expect(review628034.compareDosages(source("เวียนศีรษะ"), plain).status).toBe("equivalent");
    expect(review628034.compareDosages(plain, restricted).status).toBe("indeterminate");
    expect(review628034.compareDosages(restricted, plain).status).toBe("indeterminate");
    for (const [a, b] of [[standing, seated], [seated, standing]]) {
      for (const [l, r] of [["th", "th"], ["th", "th-TH"], ["th-TH", "th"]]) {
        const left = source(a, l), right = source(b, r);
        expect(formatSig(left, "long", { locale: r, realizationMode: "normalized" })).toContain(a);
        expect(formatSig(right, "long", { locale: l, realizationMode: "normalized" })).toContain(b);
        expect(review628034.compareDosages(left, source(a, r), { mode: "clinical" }).status).toBe("equivalent");
        expect(review628034.compareDosages(left, right, { mode: "clinical" }).status).toBe("indeterminate");
      }
    }
  });
});

describe("Strength-qualified fractional presentations", () => {
  it.each([
    ["half a 5 mg tablet", 0.5, "5 mg"],
    ["half an 8 mg tablet", 0.5, "8 mg"],
    ["half of a 5 mg tablet", 0.5, "5 mg"],
    ["half 5 mg tablet", 0.5, "5 mg"],
    ["a quarter of a 10 mg tablet", 0.25, "10 mg"],
    ["one half of a 5 mg tablet", 0.5, "5 mg"],
    ["0.5 5 mg tablet", 0.5, "5 mg"],
    ["a 5 mg tablet", 1, "5 mg"],
    ["one and a half 5 mg tablets", 1.5, "5 mg"],
    ["three quarters of a 20 mg tablet", 0.75, "20 mg"],
    ["one and three quarters 4 mg tablets", 1.75, "4 mg"],
    ["half a tablet", 0.5, ""]
  ] as const)("keeps %s as one counted dose", (amount, value, strength) => {
    for (const dosage of views(parseSig("Take " + amount + " daily"))) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages).toHaveLength(1);
      const orders = stages[0].administrations;
      expect(orders).toHaveLength(1);
      expect(orders[0].amounts).toMatchObject([{ quantity: { value, unit: "tab" } }]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: value * 4, unit: "tab" });
      const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(label.match(/(?<![\d.])\d+(?:\.\d+)?(?= tablets?\b)/giu)).toEqual([String(value)]);
      expect(label.match(/(?<![\d.])\d+(?:\.\d+)?\s*mg\b/giu) ?? []).toEqual(strength ? [strength] : []);
    }
  });

  it("keeps a measured mass without a counted presentation", () => {
    for (const dosage of views(parseSig("Take half a milligram daily"))) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages).toHaveLength(1);
      expect(stages[0].administrations).toMatchObject([{ amounts: [{ quantity: { value: 0.5, unit: "mg" } }] }]);
    }
  });
});

describe("Thai paired anatomy after a measured dose", () => {
  it.each([
    "หยอดตา 2 หยด ทั้งสองข้าง วันละครั้ง",
    "หยอดตา2หยดสองข้างวันละครั้ง"
  ])("binds the postposed side to the original two-drop dose in %s", source => {
    const parsed = parseSig(source, { locale: "th" });
    expect(parsed.meta.canonical.clauses[0]).toMatchObject({
      dose: { value: 2, unit: "drop" },
      site: { coding: { code: "40638003" }, administrationTargetCount: 2 }
    });
    for (const dosage of views(parsed)) {
      expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Instill 2 drops once daily in each eye.");
      expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("หยอดตาข้างละ 2 หยด วันละครั้ง.");
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 8, unit: "drop" });
    }
  });

  it("does not replace a selected side or infer an absent site from the modifier", () => {
    for (const [source, code] of [
      ["หยอดตาซ้าย 2 หยด ทั้งสองข้าง วันละครั้ง", "1290031003"],
      ["หยอด 2 หยด ทั้งสองข้าง วันละครั้ง", undefined]
    ] as const) {
      const site = parseSig(source, { locale: "th" }).meta.canonical.clauses[0].site;
      expect(site?.coding?.code).toBe(code);
      expect(site?.administrationTargetCount).not.toBe(2);
    }
  });
});

describe("C34 paired anatomical and registered distribution evidence", () => {
  it("retains paired soles and a placement restriction when both FHIR labels state them", () => {
    const display = "Both soles (avoiding broken skin)";
    const site = { text: display, coding: [{ system: "http://snomed.info/sct", code: "731075006", display }] };
    const row = { site, doseAndRate: [{ doseQuantity: { value: 1, unit: "spray" } }],
      modifierExtension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-dose-allocation", valueCode: "per-target" }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } } };
    const wire = { step: [{ component: [{ ...row, site: { concept: site } }] }] };
    for (const input of [fresh(row), fresh(wire), importCanonicalCourse(wire), fresh(toFhirR5Dosages(wire))]) {
      expect(importCanonicalCourse(input).stages[0].administrations[0].targetCount).toBe(2);
      expect(calculateTotalUnits({ dosage: input, ...query, durationUnit: FhirPeriodUnit.Day, durationValue: 2 }))
        .toMatchObject({ totalUnits: 4, unit: "spray" });
      expect(formatSig(input, "long", { locale: "en" }).match(/avoiding broken skin/giu)).toHaveLength(1);
    }
    expect(review629334.getBodySiteAdministrationTargetCount({ ...site, text: "Sole of foot" })).toBeUndefined();
    expect(review629334.getBodySiteAdministrationTargetCount({ ...site, extension: [{
      url: review629334.BODY_SITE_ADMINISTRATION_TARGET_COUNT_EXTENSION_URL, valueInteger: 3
    }] })).toBe(3);
  });

  it.each([
    ["หยอดตา 2 หยด สองด้าน วันละครั้ง", "ตา"],
    ["หยอดตาทั้งสองข้าง ด้านละ 2 หยด วันละครั้ง", "ตาทั้งสองข้าง"]
  ])("honors a provider marker without expanding the anatomy in %s", (source, anatomy) => {
    const previous = review629334.getMedicationLexerLocalePack("th")!;
    review629334.registerMedicationLexerLocalePack({ ...previous, apply(tokens, input) {
      return previous.apply(tokens, input).map(token => {
        const at = token.sourceStart;
        if (input.startsWith("สองด้าน", at)) return { ...token, siteMarker: {
          kind: "bilateral" as const, sourceEnd: at + "สองด้าน".length, nominalSuffix: "ทั้งสองข้าง"
        } };
        if (input.startsWith("ด้านละ", at)) return { ...token, siteMarker: {
          kind: "distributive" as const, sourceEnd: at + "ด้านละ".length
        } };
        return token;
      });
    } });
    try {
      const parsed = parseSig(source, { locale: "th" });
      expect(parsed.meta.leftoverText).toBeFalsy();
      const site = parsed.meta.canonical.clauses[0].site!;
      expect(site.coding?.code).toBe("40638003");
      expect(source.slice(site.range!.start, site.range!.end)).toBe(anatomy);
      for (const dosage of views(parsed)) {
        const member = importCanonicalCourse(dosage).stages[0].administrations[0];
        expect(member.targetCount).toBe(2);
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "drop" });
        expect(calculateTotalUnits({ dosage, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 8, unit: "drop" });
      }
    } finally { review629334.registerMedicationLexerLocalePack(previous); }
  });
});

import * as review632361 from "../src";

describe("FULL6323613952 root wording and condition comparison", () => {
  const tr = (language: string, text: string) => review632361.withPrimitiveTranslation(undefined, language, text);
  const daily632361 = { frequency: 1, period: 1, periodUnit: review632361.FhirPeriodUnit.Day };
  const dose632361 = [{ doseQuantity: { value: 1, unit: "mL" } }];
  const normalized632361 = { locale: "en-GB", realizationMode: "normalized" as const };

  function r5Views632361(rows: review632361.FhirDosage[]) {
    const native = review632361.importCanonicalCourse(rows);
    const projected = review632361.projectCanonicalCourse(native);
    const detached = <T>(value: T): T => JSON.parse(JSON.stringify(value));
    return [native, detached(rows), detached(projected.fhirNext)] as const;
  }

  function compound632361(label: string) {
    const text = "dizziness and nausea";
    const graph: review632361.CanonicalInstructionGraph = {
      sourceText: "Do not drive if " + text, sourceLocale: "en",
      actions: [{ force: review632361.AdviceForce.Instruction, polarity: review632361.AdvicePolarity.Negate,
        predicate: { lemma: "drive", display: "Drive", semanticClass: "activity" }, args: [],
        span: { start: 0, end: 12 }, sourceText: "Do not drive" }],
      relations: [{ kind: review632361.AdviceRelation.If, toActionIndex: 0, text: "if " + text,
        span: { start: 13, end: 16 + text.length },
        condition: { operator: "all", text, span: { start: 16, end: 16 + text.length },
          operands: [{ role: review632361.AdviceArgumentRole.Condition, text: "dizziness", span: { start: 16, end: 25 } },
            { role: review632361.AdviceArgumentRole.Condition, text: "nausea", span: { start: 30, end: 36 } }],
          sourceExtensions: [{ url: "text", valueString: text, _valueString: tr("en-GB", label) }] } }]
    };
    return r5Views632361([{ method: { text: "Take" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: daily632361 }, extension: [review632361.buildInstructionGraphExtension(graph)!] }]);
  }

  it.each([0, 1, 2])("I11 compares independent compound qualifiers in view %s", view => {
    const standing = compound632361("dizziness while standing and nausea")[view];
    const seated = compound632361("dizziness while seated and nausea")[view];
    const identical = compound632361("dizziness while standing and nausea")[view];
    expect(review632361.formatSig(standing, "long", normalized632361)).toContain("dizziness while standing and nausea");
    expect(review632361.formatSig(seated, "long", normalized632361)).toContain("dizziness while seated and nausea");
    for (const [a, b] of [[standing, seated], [seated, standing]] as const)
      expect(review632361.compareDosages(a, b, { mode: "clinical" }).status).toBe("indeterminate");
    expect(review632361.compareDosages(standing, identical, { mode: "clinical" }).status).toBe("equivalent");
  });

  it.each(["bare", "complete", "stock"] as const)("I12 retains a scalar method qualification for %s translations", kind => {
    const scalar = kind === "stock" ? "ฉีด" : "ค่อยๆฉีด";
    const label = kind === "complete" ? "Inject slowly" : "Inject";
    const method = { text: scalar, _text: tr("en", label) };
    for (const input of r5Views632361([{ method, doseAndRate: dose632361, timing: { repeat: daily632361 } }])) {
      const wording = review632361.formatSig(input, "long", normalized632361);
      expect(wording).toContain(kind === "bare" ? scalar : label);
      expect(review632361.hasUntranslatedText(input, "en-GB")).toBe(kind === "bare");
      expect(review632361.importCanonicalCourse(input).stages[0].administrations[0].method?.text).toBe(scalar);
    }
  });

  it.each([false, true])("I13 retains translation-only local route technique with scalar display %s", display => {
    const technique = "ฉีดเข้าทางหลอดเลือดดำช้า ๆ";
    const coding = { system: "urn:clinic:routes", code: "slow-intravenous-push",
      ...(display ? { display: technique } : {}), _display: tr("th", technique) };
    const route = { _text: tr("th", "ทางหลอดเลือดดำ"), coding: [coding] };
    for (const input of r5Views632361([{ route, method: { text: "Inject" }, doseAndRate: dose632361,
      timing: { repeat: daily632361 } }])) {
      expect(review632361.formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(technique);
      expect(review632361.importCanonicalCourse(input).stages[0].administrations[0].route?.coding)
        .toContainEqual(coding);
    }
  });

  it.each(["en-first", "fr-first", "unrelated"] as const)("M08 matches every supplied route technique for %s", order => {
    const en = "slow intravenous push", fr = "injection intraveineuse lente", th = "ฉีดเข้าทางหลอดเลือดดำช้า ๆ";
    const entries = order === "fr-first" ? [["fr", fr], ["en", en]] : [["en", en], ["fr", fr]];
    let companion = tr("th", "ทางหลอดเลือดดำ");
    for (const [language, label] of entries)
      companion = review632361.withPrimitiveTranslation(companion, language, label);
    const route = { text: "Intravenous route", _text: companion, coding: [{
      system: "http://snomed.info/sct", code: "47625008", display: order === "unrelated" ? "independent central line technique" : fr,
      _display: tr("th", th)
    }] };
    for (const input of r5Views632361([{ route, method: { text: "Inject" }, doseAndRate: dose632361,
      timing: { repeat: daily632361 } }])) {
      const text = review632361.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(text).toContain(order === "unrelated" ? en : th);
      if (order === "unrelated") expect(text).not.toContain(th);
    }
  });
});


import * as ReviewC37 from "../src";
import { TIMING_ACTIVITY_WINDOW_EXTENSION_URL as activityWindowC37 } from "../src/fhir";

describe("C37 independent supplied wording and its language audit", () => {
  const daily = { frequency: 1, period: 1, periodUnit: ReviewC37.FhirPeriodUnit.Day };
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const tr = (locale: string, text: string) => ReviewC37.withPrimitiveTranslation(undefined, locale, text);
  function inputs(input: ReviewC37.FhirDosage[] | ReviewC37.FhirR6DosageInstruction) {
    const supplied = structuredClone(input);
    const course = ReviewC37.importCanonicalCourse(supplied);
    const wire = ReviewC37.projectCanonicalCourse(course);
    return [supplied, course, structuredClone(wire.fhir), structuredClone(wire.fhirNext)];
  }
  const wording = (input: Parameters<typeof ReviewC37.formatSig>[0], locale: string) =>
    ReviewC37.formatSig(input, "long", { locale, realizationMode: "normalized" });

  it.each(["supplied-only", "translated", "unlabelled"] as const)(
    "I02 retains each individual rate expression role with %s wording", mode => {
      const originalLabels = ["อัตราเริ่มต้น", "อัตราคงสภาพ"];
      const englishLabels = ["Loading infusion", "Maintenance infusion"];
      const expressions = ["weight * 5 'mL/h'", "weight * 2 'mL/h'"];
      const order: ReviewC37.FhirR6DosageInstruction = { step: [{ component: [{
        doseAndRate: expressions.map((expression, index) => ({
          rateExpression: { language: "text/fhirpath", expression },
          ...(mode === "unlabelled" ? {} : { type: { _text: mode === "translated"
            ? ReviewC37.withPrimitiveTranslation(tr("th", originalLabels[index]), "en", englishLabels[index])
            : tr("th", originalLabels[index]) } })
        }))
      }] }] };
      for (const input of inputs(order)) {
        const text = wording(input, "en");
        const amounts = ReviewC37.importCanonicalCourse(input).stages[0].administrations[0].amounts!;
        expect(amounts).toHaveLength(2);
        for (let index = 0; index < expressions.length; index++) {
          expect(amounts[index].rateExpression?.expression).toBe(expressions[index]);
          expect(amounts[index].rate).toBeUndefined();
          expect(text).toContain(expressions[index]);
          if (mode !== "unlabelled") {
            const label = (mode === "translated" ? englishLabels : originalLabels)[index];
            expect.soft(text).toContain(label);
            expect.soft(text.indexOf(label)).toBeLessThan(text.indexOf(expressions[index]));
            if (index === 0) expect.soft(text.indexOf(expressions[index])).toBeLessThan(
              text.indexOf((mode === "translated" ? englishLabels : originalLabels)[1]));
          }
        }
        if (mode === "unlabelled") for (const label of [...originalLabels, ...englishLabels])
          expect(text).not.toContain(label);
        if (mode === "translated") for (const label of originalLabels) expect(text).not.toContain(label);
      }
    });

  it.each([false, true])("I05 retains the sole supplied warning with local coding=%s", coded => {
    const warning = "ห้ามบดหรือเคี้ยว";
    for (const translated of [false, true]) {
      const order: ReviewC37.FhirDosage[] = [{ ...tablet, timing: { repeat: daily },
        additionalInstruction: [{
          ...(coded ? { coding: [{ system: "urn:clinic:instruction", code: "tablet-warning" }] } : {}),
          _text: translated ? ReviewC37.withPrimitiveTranslation(tr("th", warning), "en", "Do not crush or chew")
            : tr("th", warning)
        }]
      }];
      for (const input of inputs(order)) {
        const text = wording(input, "en");
        expect(text).toMatch(/\b1 tablet\b/u);
        expect.soft(text).toContain(translated ? "Do not crush or chew" : warning);
        if (translated) expect(text).not.toContain(warning);
        const instructions = ReviewC37.importCanonicalCourse(input).stages[0].administrations[0].syntax?.additionalInstructions;
        expect(instructions).toHaveLength(1);
        if (coded) expect(instructions![0].coding).toMatchObject({
          system: "urn:clinic:instruction", code: "tablet-warning"
        });
      }
    }
  });

  it.each([
    ["08:00", "08:00 daily at the clinic", "15 minutes before 08:00 daily at the clinic"],
    ["08:00", "08:00 twice weekly at the clinic", "15 minutes before 08:00 twice weekly at the clinic"],
    ["08:00", "08:00 every Monday at the clinic", "15 minutes before 08:00 every Monday at the clinic"],
    ["08:00", "08:00 daily with the nurse", "15 minutes before 08:00 daily with the nurse"],
    ["CM", "breakfast daily at the clinic", "15 minutes before breakfast daily at the clinic"],
    ["08:00", "08:00 at the clinic", "15 minutes before 08:00 at the clinic"],
    ["08:00", "15 minutes before 08:00 daily at the clinic", "15 minutes before 08:00 daily at the clinic"],
    ["08:00", "08:00 daily at the clinic 15 minutes before", "08:00 daily at the clinic 15 minutes before"],
    ["CM", "breakfast daily at the clinic 15 minutes before", "breakfast daily at the clinic 15 minutes before"]
  ])("I06 composes the measured lead with the complete selected label %s / %s", (anchor, label, expected) => {
    const time: ReviewC37.AdviceArgument = { role: ReviewC37.AdviceArgumentRole.Time, text: label,
      normalized: anchor, relation: ReviewC37.AdviceRelation.Before,
      quantity: { value: 15, unit: "min" }, i18n: { en: label } };
    const graph: ReviewC37.CanonicalInstructionGraph = { sourceText: "", sourceLocale: "en", actions: [{
      force: ReviewC37.AdviceForce.Instruction,
      predicate: { lemma: "call", semanticClass: "communication" },
      sourceText: "", span: { start: 0, end: 0 },
      args: [{ role: ReviewC37.AdviceArgumentRole.Object, text: "the clinic" }, time]
    }] };
    const order: ReviewC37.FhirDosage[] = [{ extension: [ReviewC37.buildInstructionGraphExtension(graph)!] }];
    for (const input of inputs(order)) {
      const text = wording(input, "en");
      expect.soft(text).toContain("Call the clinic " + expected);
      expect.soft(text.match(/15 minutes before/gu) ?? []).toHaveLength(1);
      const stored = ReviewC37.importCanonicalCourse(input).stages[0].administrations[0].syntax!.instructionGraph!;
      expect(stored.actions[0].args[1]).toMatchObject({
        role: ReviewC37.AdviceArgumentRole.Time, normalized: anchor,
        relation: ReviewC37.AdviceRelation.Before, quantity: { value: 15, unit: "min" }
      });
    }
  });

  it.each(["first-display", "later-display", "undeclared-display"] as const)(
    "M09 attaches activity language only to its selected wording for %s", mode => {
      const text = "กิจกรรมฟื้นฟูของคลินิก";
      const display: ReviewC37.FhirR6Coding = { system: "urn:clinic:activity", code: "label",
        display: text, ...(mode === "undeclared-display" ? {} : {
          _display: ReviewC37.withPrimitiveLanguage(undefined, "th") }) };
      const identity: ReviewC37.FhirR6Coding = { system: "urn:clinic:activity", code: "rehabilitation",
        _display: ReviewC37.withPrimitiveLanguage(undefined, "en") };
      const coding = mode === "first-display" ? [display, identity] : [identity, display];
      const order: ReviewC37.FhirR6DosageInstruction = { step: [{ component: [{ ...tablet,
        timing: { repeat: { ...daily, extension: [{
          url: activityWindowC37, extension: [{ url: "relation", valueCode: "before" },
            { url: "activity", valueCodeableConcept: { coding } }]
        }] } }
      }] }] };
      for (const input of inputs(order)) {
        const activity = ReviewC37.importCanonicalCourse(input).stages[0].administrations[0]
          .schedule?.recurrence?.activityTiming?.[0].activity;
        expect(activity?.text).toBe(text);
        expect.soft(activity?.sourceLocale).toBe(mode === "undeclared-display" ? undefined : "th");
        expect(activity?.coding?.code).toBe(coding[0].code);
        expect(wording(input, "en")).toContain(text);
        expect.soft(ReviewC37.hasUntranslatedText(input, "en")).toBe(true);
        expect.soft(ReviewC37.hasUntranslatedText(input, "th")).toBe(mode === "undeclared-display");
      }
    });

  it.each(["metadata-only", "other-locale", "concept-selected"] as const)(
    "M09 binds the fallback activity label to its supplying companion for %s", mode => {
      const displayLabel = "clinic exercise plan", conceptLabel = "clinic rehabilitation plan";
      const companion = mode === "metadata-only" ? ReviewC37.withPrimitiveLanguage(undefined, "th")
        : mode === "other-locale" ? ReviewC37.withPrimitiveLanguage(tr("fr", "programme de rééducation"), "fr")
          : ReviewC37.withPrimitiveLanguage(tr("en", conceptLabel), "en");
      const coding: ReviewC37.FhirR6Coding = { system: "urn:clinic:activity", code: "rehabilitation",
        _display: ReviewC37.withPrimitiveLanguage(tr("en", displayLabel), "en") };
      const order: ReviewC37.FhirR6DosageInstruction = { step: [{ component: [{ ...tablet,
        timing: { repeat: { ...daily, extension: [{
          url: activityWindowC37, extension: [{ url: "relation", valueCode: "before" },
            { url: "activity", valueCodeableConcept: { _text: companion, coding: [coding] } }]
        }] } }
      }] }] };
      const selected = mode === "concept-selected" ? conceptLabel : displayLabel;
      for (const input of inputs(order)) {
        const activity = ReviewC37.importCanonicalCourse(input).stages[0].administrations[0]
          .schedule?.recurrence?.activityTiming?.[0].activity;
        expect(activity?.text).toBe(selected);
        expect.soft(activity?.sourceLocale).toBe("en");
        expect(activity?.coding?.code).toBe("rehabilitation");
        expect(wording(input, "en")).toContain(selected);
        expect.soft(ReviewC37.hasUntranslatedText(input, "en")).toBe(false);
        expect.soft(ReviewC37.hasUntranslatedText(input, "th")).toBe(true);
      }
    });

  it.each(["duration", "range-low", "range-high"] as const)(
    "M11 audits the independent course-unit qualifier on %s", shape => {
      for (const mode of ["plain", "english", "translated"] as const) {
        const companion = mode === "plain" ? undefined : mode === "english" ? tr("en", "clinic treatment days")
          : ReviewC37.withPrimitiveTranslation(tr("en", "clinic treatment days"), "th", "วันรักษาที่คลินิก");
        const measured = { value: 2, unit: "d", code: "d", ...(companion ? { _unit: companion } : {}) };
        const repeat: ReviewC37.FhirR6TimingRepeat = { ...daily,
          ...(shape === "duration" ? { boundsDuration: measured } : {
            boundsRange: { low: shape === "range-low" ? measured : { value: 2, unit: "d", code: "d" },
              high: shape === "range-high" ? { ...measured, value: 3 } : { value: 3, unit: "d", code: "d" } }
          })
        };
        const order: ReviewC37.FhirR6DosageInstruction = { step: [{ component: [{ ...tablet, timing: { repeat } }] }] };
        for (const input of inputs(order)) {
          expect.soft(ReviewC37.hasUntranslatedText(input, "th"), shape + "/" + mode).toBe(mode === "english");
          expect.soft(ReviewC37.hasUntranslatedText(input, "en"), shape + "/" + mode).toBe(false);
          const recurrence = ReviewC37.importCanonicalCourse(input).stages[0].administrations[0].schedule!.recurrence!;
          if (mode !== "plain") {
            expect(ReviewC37.formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
              .toContain("clinic treatment days");
            if (mode === "translated") expect(ReviewC37.formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
              .toContain("วันรักษาที่คลินิก");
          }
          if (shape === "duration") expect(recurrence.courseLength).toMatchObject({ value: 2, unit: "d" });
          else expect(recurrence.courseLengthRange).toMatchObject({ low: { value: 2 }, high: { value: 3 } });
        }
      }
    });

  it.each(["Exercise", "  Exercise  ", "Exercise with supervision"])(
    "M12 agrees with whole-label translation coverage for %s", text => {
      const order: ReviewC37.FhirR6DosageInstruction = { step: [{ component: [{ ...tablet,
        timing: { repeat: { ...daily, extension: [{
          url: activityWindowC37, extension: [{ url: "relation", valueCode: "before" },
            { url: "activity", valueCodeableConcept: { text, coding: [{
              system: "urn:clinic:activity", code: "exercise", display: "exercise",
              _display: tr("th", "ออกกำลังกาย")
            }] } }]
        }] } }
      }] }] };
      const qualified = text.includes("with supervision");
      for (const input of inputs(order)) {
        const label = wording(input, "th");
        expect(label).toContain(qualified ? text : "ออกกำลังกาย");
        expect.soft(ReviewC37.hasUntranslatedText(input, "th")).toBe(qualified);
      }
    });
});
