import { parseClauseSign } from "../src/parser";
import { resolveCourseLanguage } from "../src/i18n";
import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceRelation as C38Relation, AdviceForce as C40Force, FhirPeriodUnit,
  buildInstructionGraphExtension as c40BuildInstructionGraph, compareDosages,
  areDosagesEquivalent as c40Equivalent, importCanonicalCourse, projectCanonicalCourse,
  calculateTotalUnits, nextDueDoses, parseSig, lintSig, toFhirR5Dosages, formatSig,
  parseInstructionActions as c40ParseInstructionActions,
  resolveMedicationInstructionSequenceAction as c40SequenceAction,
  getMedicationLexerLocalePack, registerMedicationLexerLocalePack,
  type CanonicalCourse, type FhirDosage as C38FhirDosage, type ParseOptions as C38ParseOptions
} from "../src";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

describe("C40 selected timing and retained clinical meaning", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
    timeZone: "UTC", limit: 2 };
  const projectedViews = (course: CanonicalCourse) => {
    const output = projectCanonicalCourse(course);
    return [course, fresh(output.fhir), fresh(output.fhirNext)] as const;
  };
  const parsedViews = (parsed: ReturnType<typeof parseSig>) => [
    parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)
  ] as const;

  function ring(missing: boolean, time = "06:00:00"): C38FhirDosage {
    const text = "Reinsert the ring";
    return {
      method: { text: "Reinsert" },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "ring" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      extension: [c40BuildInstructionGraph({
        sourceText: text, sourceLocale: "en",
        actions: [{ force: C40Force.Sequence,
          predicate: { lemma: "reinsert", display: "Reinsert" },
          sourceText: text, span: { start: 0, end: text.length },
          args: [{ role: AdviceArgumentRole.Object, text: "the ring" },
            { role: AdviceArgumentRole.Time, text: "",
              clockAlternatives: [{ relation: C38Relation.After, time }],
              ...(missing ? { sourceExtensions: [{ url: "beforeClockOption", _valueTime: { extension: [
                { url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }
              ] } }] } : {}) }]
        }]
      })!]
    };
  }

  it("I01 keeps an absent separate clock option indeterminate beside a known window", () => {
    const unknown = projectedViews(importCanonicalCourse([ring(true)]));
    const known = projectedViews(importCanonicalCourse([ring(false)]));
    for (let index = 0; index < unknown.length; index++) {
      const result = compareDosages(unknown[index], known[index]);
      console.info("C40-I01", index, result.status);
      expect.soft(result.status).toBe("indeterminate");
      expect.soft(c40Equivalent(unknown[index], known[index])).toBe(false);
      const member = importCanonicalCourse(unknown[index]).stages[0].administrations[0];
      expect.soft(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "ring" });
      const time = member.syntax?.instructionGraph?.actions[0].args.find(arg => arg.role === AdviceArgumentRole.Time);
      expect.soft(time?.clockAlternatives).toMatchObject([{ relation: C38Relation.After, time: "06:00:00" }]);
      expect.soft(time?.sourceExtensions).toContainEqual(expect.objectContaining({ url: "beforeClockOption" }));
    }
  });

  it("I01 preserves agreement of complete clock options and a different known bound", () => {
    const first = projectedViews(importCanonicalCourse([ring(false)]));
    const same = projectedViews(importCanonicalCourse([ring(false)]));
    const later = projectedViews(importCanonicalCourse([ring(false, "07:00:00")]));
    for (let index = 0; index < first.length; index++) {
      expect(compareDosages(first[index], same[index]).status).toBe("equivalent");
      expect(compareDosages(first[index], later[index]).status).toBe("different");
    }
  });

  it.each([true, false])("M01 preserves member versus anchored course length, member=%s", memberLength => {
    const quantity = { value: 5, unit: "d", system: "http://unitsofmeasure.org", code: "d" };
    const row: C38FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
        boundsPeriod: { start: "2027-01-01" } } },
      modifierExtension: [
        { url: "urn:ezmedicationinput:StructureDefinition:medication-provisional-timing", valueBoolean: true },
        { url: "urn:ezmedicationinput:StructureDefinition:medication-anchored-course-duration",
          ...(memberLength ? { extension: [{ url: "courseLength", valueQuantity: quantity }] }
            : { valueQuantity: quantity }) }
      ]
    };
    for (const input of projectedViews(importCanonicalCourse([row]))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      console.info("C40-M01", memberLength, { provisional: member.provisionalSchedule, anchored: member.anchoredLength });
      expect.soft(member.schedule).toBeUndefined();
      expect.soft(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      if (memberLength) {
        expect.soft(member.provisionalSchedule?.recurrence?.courseLength).toMatchObject(quantity);
        expect.soft(member.anchoredLength).toBeUndefined();
      } else {
        expect.soft(member.anchoredLength?.quantity).toMatchObject(quantity);
        expect.soft(member.provisionalSchedule?.recurrence?.courseLength).toBeUndefined();
      }
      expect.soft(nextDueDoses(input, query)).toEqual([]);
      expect.soft(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 5,
        durationUnit: FhirPeriodUnit.Day })).toThrow(/timing|frequency/i);
    }
  });

  it("M07 keeps an earlier stock sequence alias ahead of a later configured authored spelling", () => {
    const previous = getMedicationLexerLocalePack("en")!;
    registerMedicationLexerLocalePack({ ...previous, locale: "en",
      apply(tokens, input, probe) {
        return previous.apply(tokens, input, probe).map(token => token.lower === "pause"
          ? { ...token, canonical: "off" } : token);
      } });
    const configured: NonNullable<C38ParseOptions["instructionActionMap"]>[string] = {
      code: "clinic-sequence", display: "Stop", procedural: true, sequenceAliases: ["pause"],
      semanticClass: "stop", argumentParser: "duration-activity", realizer: "activity",
      argumentParserConfig: { implicitMatchedConcept: "use", implicitMatchedRole: AdviceArgumentRole.Activity },
      coding: { system: "urn:clinic:instructions", code: "clinic-sequence" }
    };
    try {
      const source = "Take 1 tablet at 08:00 for 2 days then pause for 1 day";
      const parsed = parseSig(source, { locale: "en", instructionActionMap: { custom: configured } });
      const actions = parsed.meta.canonical.clauses.reduce<import("../src").AdviceFrame[]>((all, clause) =>
        all.concat(clause.instructionGraph?.actions ?? []), []).filter(action => action.sourceText?.includes("pause"));
      console.info("C40-M07-NATIVE", JSON.stringify({ course: parsed.meta.canonical.course,
        clauses: parsed.meta.canonical.clauses.map(clause => ({ text: clause.rawText, graph: clause.instructionGraph })) }));
      console.info("C40-M07", actions.map(action => ({ predicate: action.predicate, codings: action.predicate.codings })));
      expect(actions).toHaveLength(1);
      expect(actions[0].predicate.lemma).toBe("stop");
      expect(actions[0].predicate.codings).toContainEqual(expect.objectContaining({ system: "http://snomed.info/sct", code: "421286000" }));
    } finally {
      registerMedicationLexerLocalePack(previous);
    }
    const selected = c40SequenceAction("pause", { instructionActionMap: { custom: configured } });
    expect(selected?.code).toBe("clinic-sequence");
  });
  it.each(["น.", "นาฬิกา"])("I07 selects only the evening dose exception with clock suffix %s", suffix => {
    const source = "รับประทาน 1 เม็ด เวลา 08:00 และ 20:00 ยกเว้นมื้อ 20 " + suffix;
    const parsed = parseSig(source, { locale: "th" });
    for (const input of parsedViews(parsed)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      const due = nextDueDoses(input, query);
      console.info("C40-I07", suffix, { due, target: member.conditionTarget });
      expect.soft(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect.soft(due).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect.soft(calculateTotalUnits({ dosage: input, ...query, durationValue: 2,
        durationUnit: FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 2, unit: "tab" });
      for (const locale of ["en", "th"]) {
        const label = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect.soft(label).toMatch(locale === "en" ? /8:00 am/u : /08:00/u);
        expect.soft(label).not.toMatch(locale === "en" ? /8:00 pm/u : /20:00/u);
      }
    }
  });

  it("I07 keeps a sentence boundary outside a complete clock exception", () => {
    const source = "รับประทาน 1 เม็ด เวลา 08:00 และ 20:00 ยกเว้นมื้อ 20:00. ห้ามขับรถ";
    const parsed = parseSig(source, { locale: "th" });
    for (const dosage of parsedViews(parsed)) {
      expect(nextDueDoses(dosage, query)).toEqual([
        "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(2);
      const english = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      const thai = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      expect(english).toMatch(/8:00 am/u);
      expect(english).not.toMatch(/8:00 pm/u);
      expect(english).toMatch(/(?:do not|avoid) driving|do not drive/iu);
      expect(thai).toContain("ห้ามขับรถ");
    }
  });


  it("M04 retains declared alternate-day cadence in native and fresh wire views", () => {
    const parsed = parseSig("Take 1 tablet every other day for 4 days");
    for (const input of parsedViews(parsed)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0]?.quantity?.value).toBe(1);
      expect(member.schedule?.recurrence).toMatchObject({ period: 2, periodUnit: FhirPeriodUnit.Day });
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T00:00:00+00:00", "2027-01-03T00:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toMatch(/every other day|every 2 days/i);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toMatch(/วันเว้นวัน|ทุก 2 วัน/u);
    }
  });

  it("calls the cycle warning provider only after selecting a clause", () => {
    const source = "1 tablet on days 1, 8 and 15 of every 28-day cycle";
    const calls: string[] = [];
    const options = { locale: "en", i18n: { course: { ...resolveCourseLanguage("en"),
      cycleScheduleWarning: (reason: string) => { calls.push(reason); return "Confirm cycle: " + reason; }
    } } };
    const sign = parseClauseSign(source, options);
    expect(sign?.warnings).toContainEqual({ kind: "unresolved-cycle", reason: expect.any(String) });
    expect(calls).toHaveLength(0);
    const parsed = parseSig(source, options);
    expect(calls.length).toBeGreaterThan(0);
    expect(parsed.warnings.filter(warning => warning.startsWith("Confirm cycle: ")))
      .toEqual(["Confirm cycle: " + calls[0]]);
  });

  it("M05 shares the typed cycle reason with stock and registered warning providers", () => {
    const source = "1 tablet on days 1, 8 and 15 of every 28-day cycle";
    const custom = { ...resolveCourseLanguage("en"), cycleScheduleWarning: (reason: string) => "Clinic cycle requires confirmation: " + reason };
    for (const options of [{ locale: "en" }, { locale: "th" }, { locale: "en", i18n: { course: custom } }]) {
      const parsed = parseSig(source, options);
      const clause = parsed.meta.canonical.clauses[0];
      const reason = parsed.meta.canonical.administration?.cycleDays?.reason ??
        clause.schedule?.cycleDayConstraint?.reason ?? clause.provisionalSchedule?.cycleDayConstraint?.reason;
      expect(reason).toBeTruthy();
      const warnings = parsed.warnings.filter(warning => warning.includes(reason!));
      const expected = options.i18n ? "Clinic cycle requires confirmation: " + reason :
        options.locale === "th" ? `ตารางเวลายังไม่ชัดเจน: ไม่สามารถคำนวณวันในรอบ (${reason}) โปรดยืนยันหรือแก้ไขรอบโดยคงขนาดยาที่สั่งไว้` :
        `Unresolved schedule: cycle day offsets cannot execute (${reason}); confirm or correct the cycle while retaining the prescribed dose.`;
      expect(warnings).toEqual([expected]);
      expect(parsed.meta.canonical.course!.stages[0].administrations[0].amounts?.[0]?.quantity?.value).toBe(1);
      const lint = lintSig(source, options);
      expect(lint.issues.filter(issue => issue.message.includes(reason!)).map(issue => issue.message)).toEqual(warnings);
      console.info("C40-M05", options.locale, reason, warnings);
    }
  });

  it.each([
    ["I08 ranged", "Take 1 tablet daily 30 to 45 minutes or 1 hour before breakfast", "daily", "30 to 45 minutes or 1 hour before breakfast"],
    ["M08 qualified", "Take 1 tablet every day 30 minutes before breakfast with milk", "every day", "30 minutes before breakfast with milk"]
  ])("keeps %s under the selected administration's provisional timing", (id, source, cadence, qualifier) => {
    const parsed = parseSig(source, id.startsWith("M08") ? { instructionConceptMap: {
      "breakfast with milk": { code: "qualified-meal", display: "breakfast with milk", role: AdviceArgumentRole.MealState }
    } } : undefined);
    const clause = parsed.meta.canonical.clauses[0];
    expect.soft(clause.schedule).toBeUndefined();
    expect.soft(clause.provisionalSchedule?.evidence?.some(item =>
      item.spans.some(span => span.text === cadence))).toBe(true);
    const observed: unknown[] = [];
    for (const input of parsedViews(parsed)) {
      const course = importCanonicalCourse(input);
      const members = course.stages.reduce<import("../src").CanonicalAdministration[]>((all, stage) => all.concat(stage.administrations), []);
      expect.soft(members).toHaveLength(1);
      const member = members[0];
      expect.soft(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect.soft(member.schedule).toBeUndefined();
      expect.soft(member.provisionalSchedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
      expect.soft(member.choice).toBeUndefined();
      expect.soft(course.instruction).toBe(source);
      expect.soft(nextDueDoses(input, query)).toEqual([]);
      expect.soft(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day })).toThrow();
      const labels = ["en", "th"].map(locale => formatSig(input, "long", { locale, realizationMode: "normalized" }));
      expect.soft(labels[0]).toMatch(/once daily/iu);
      expect.soft(labels[1]).toContain("วันละครั้ง");
      for (const label of labels) expect.soft(label.toLowerCase()).toContain(qualifier);
      observed.push({ schedule: member.schedule, provisional: member.provisionalSchedule, labels });
    }
    console.info("C40-PROVISIONAL", JSON.stringify({ id, source, observed,
      clause: { schedule: clause.schedule, provisional: clause.provisionalSchedule } }));
  });

  it("I08 keeps both scalar offset alternatives executable under their own selected branches", () => {
    const source = "Take 1 tablet daily 30 minutes or 1 hour before breakfast";
    const parsed = parseSig(source);
    for (const input of parsedViews(parsed)) {
      const members = importCanonicalCourse(input).stages.reduce<import("../src").CanonicalAdministration[]>((all, stage) => all.concat(stage.administrations), []);
      expect(members).toHaveLength(2);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 1]);
      expect(members.map(member => member.schedule?.recurrence)).toMatchObject([
        { frequency: 1, period: 1, periodUnit: "d", anchors: ["ACM"], offset: 30 },
        { frequency: 1, period: 1, periodUnit: "d", anchors: ["ACM"], offset: 60 }
      ]);
      expect(new Set(members.map(member => member.choice?.groupId)).size).toBe(1);
      expect(new Set(members.map(member => member.choice?.branchId)).size).toBe(2);
      expect(members.every(member => !member.provisionalSchedule)).toBe(true);
      expect(() => nextDueDoses(input, { ...query, eventClock: { CM: "08:00" } })).toThrow(/alternativeChoices/);
      for (const [index, member] of members.entries()) {
        expect(member.choice).toBeDefined();
        const choice = member.choice!;
        const selected = { ...query, eventClock: { CM: "08:00" }, alternativeChoices: { [choice.groupId]: choice.branchId } };
        expect(nextDueDoses(input, selected)).toEqual(index ?
          ["2027-01-01T07:00:00+00:00", "2027-01-02T07:00:00+00:00"] :
          ["2027-01-01T07:30:00+00:00", "2027-01-02T07:30:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      }
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/30 minutes.*or.*1 hour/iu);
      expect(th).toContain("หรือ");
    }
  });

  it.each(["Rinse mouth", "Do not take 2 tablets"])("keeps a separate %s Event local to its selected Action", action => {
    const source = "Take 1 tablet at 08:00. " + action + " 30 to 45 minutes before breakfast.";
    const parsed = parseSig(source);
    for (const input of parsedViews(parsed)) {
      const course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect.soft(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect.soft(member.provisionalSchedule).toBeUndefined();
      expect.soft(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect.soft(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect.soft(th).toMatch(/30.*45/u);
      if (action.startsWith("Do not")) {
        expect.soft(en.toLowerCase()).toContain("30 to 45 minutes before breakfast");
        expect.soft(en).toMatch(/do not take 2 tablets/iu);
      } else {
        // Independent non-medication procedures need not occupy the medication row.
        const procedure = course.stages.flatMap(stage => stage.administrations)
          .flatMap(administration => administration.syntax?.instructionGraph?.actions ?? [])
          .find(frame => frame.predicate.lemma === "rinse_mouth");
        expect.soft(procedure?.args.find(argument => argument.role === AdviceArgumentRole.Duration)?.quantity)
          .toMatchObject({ range: { low: 30, high: 45 }, unit: "min" });
        expect.soft(procedure?.args.find(argument => argument.role === AdviceArgumentRole.Time))
          .toMatchObject({ relation: C38Relation.Before, normalized: "CM" });
        expect.soft(en).toMatch(/rinse mouth for 30-45 minutes before breakfast/iu);
        expect.soft(th).toContain("ก่อนอาหารเช้า");
      }
    }
  });

  it.each([
    "Take 1 tablet at 08:00. Rinse mouth for 30 seconds before breakfast.",
    "Rinse mouth for 30 seconds before breakfast. Take 1 tablet at 08:00.",
    "Take 1 tablet at 08:00. Rinse mouth for 30 seconds after breakfast.",
    "Rinse mouth for 30 seconds after breakfast. Take 1 tablet at 08:00."
  ])("keeps a complete lexical directional procedure independent: %s", source => {
    for (const input of parsedViews(parseSig(source))) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.flatMap(member => member.amounts ?? []).map(amount => ({ value: amount.quantity.value, unit: amount.quantity.unit }))).toEqual([{ value: 1, unit: "tab" }]);
      const action = members.flatMap(member => member.syntax?.instructionGraph?.actions ?? [])
        .find(frame => frame.predicate.lemma === "rinse_mouth");
      expect(action?.args.find(argument => argument.role === AdviceArgumentRole.Duration)?.quantity)
        .toEqual({ value: 30, unit: "s" });
      expect(action?.args.find(argument => argument.role === AdviceArgumentRole.Time)).toMatchObject({
        relation: source.includes("after breakfast") ? C38Relation.After : C38Relation.Before, normalized: "CM"
      });
      expect(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
  });

});
