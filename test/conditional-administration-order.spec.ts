import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceModality, AdviceRelation, calculateTotalUnits, evaluateMedicationCondition, formatSig,
  getMedicationInstructionAction,
  importCanonicalCourse, nextDueDoses, parseSig, projectCanonicalCourse, toFhirR5Dosages
} from "../src/index";

describe("conditional administration daughter order", () => {
  it.each([
    { source: "เมื่อมีอาการ ควรกิน ก่อนอาหารเย็น วันละ 1 เม็ด", locale: "th",
      repeat: { frequency: 1, period: 1, periodUnit: "d", when: ["ACV"] } },
    { source: "when in pain should take before dinner daily 1 tablet", locale: "en",
      repeat: { frequency: 1, period: 1, periodUnit: "d", when: ["ACV"] } },
    { source: "if pain should take before dinner every 6 hours 1 tablet", locale: "en",
      repeat: { period: 6, periodUnit: "h", when: ["ACV"] } }
  ])("retains a modal administration when its cadence and dose follow its Time: $source", fixture => {
    const parsed = parseSig(fixture.source, { locale: fixture.locale }), original = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const rows = projectCanonicalCourse(course).fhir;
      expect(rows).toHaveLength(1);
      expect(rows[0].method?.coding?.[0].code).toBe("738990001");
      expect(rows[0].route?.coding?.[0].code).toBe("26643006");
      expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].timing?.repeat).toMatchObject(fixture.repeat);
      expect(rows[0].asNeeded).toBe(true);
      const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
      expect(graph?.actions.find(frame => frame.predicate.lemma === "take")?.modality).toBe(AdviceModality.Should);
      if (fixture.locale === "th")
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
          .toBe("ควรรับประทานครั้งละ 1 เม็ด วันละครั้ง ก่อนอาหารเย็น ใช้เมื่อมีอาการ.");
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });

  it.each([
    { source: "You should take 1 tablet daily at bedtime.", locale: "en", guarded: false },
    { source: "ควรกิน 1 เม็ด ก่อนนอน วันละครั้ง", locale: "th", guarded: false },
    { source: "Only if SBP > 160, you should take 1 tablet at bedtime.", locale: "en", guarded: true }
  ])("retains the adjacent modal dose and bedtime eligibility: $source", fixture => {
    const options = { locale: fixture.locale }, optionsBefore = JSON.stringify(options);
    const parsed = parseSig(fixture.source, options), original = JSON.stringify(parsed);
    const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
      timeZone: "UTC", limit: 2, eventClock: { HS: "22:00" } };
    for (const input of [parsed.meta.canonical.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.schedule?.recurrence?.anchors).toEqual(["HS"]);
      expect(member.syntax?.instructionGraph?.actions.find(frame => frame.predicate.lemma === "take")?.modality)
        .toBe(AdviceModality.Should);
      if (fixture.guarded)
        expect(member.predicate).toMatchObject({ kind: "measurement", name: "sbp", operation: "gt", value: 160 });
      else expect(member.predicate).toBeUndefined();
      for (const sbp of [150, 170]) {
        const context = { ...query, evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
          evaluateMedicationCondition(condition, { sbp }) };
        const eligible = !fixture.guarded || sbp > 160;
        expect(nextDueDoses(input, context)).toEqual(eligible
          ? ["2027-01-01T22:00:00+00:00", "2027-01-02T22:00:00+00:00"] : []);
        expect(calculateTotalUnits({ dosage: input, ...context, durationValue: 3, durationUnit: "d" }))
          .toMatchObject({ totalUnits: eligible ? 3 : 0, unit: "tab", quantityKind: "scheduled" });
      }
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
    expect(JSON.stringify(options)).toBe(optionsBefore);
  });

  it("keeps the same undosed modal and Time under its condition", () => {
    const source = "เมื่อมีอาการ ควรกิน ก่อนอาหารเย็น";
    const parsed = parseSig(source, { locale: "th" });
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const member = course.stages[0].administrations[0], row = projectCanonicalCourse(course).fhir[0];
      expect(member.amounts).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      expect(row.asNeeded).not.toBe(true);
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions.find(frame => frame.predicate.lemma === "take"))
        .toMatchObject({ modality: AdviceModality.Should, relation: AdviceRelation.Before });
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "when" }));
      expect(nextDueDoses(input, {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2
      })).toEqual([]);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["when in pain should take before dinner", "when in pain should take before dinner.",
    "เมื่อมีอาการ ควรกิน ก่อนอาหารเย็น.", "ควรกิน ก่อนอาหารเย็น เมื่อมีอาการ"])(
    "requires an administration before turning conditional advice into PRN opportunities — %s", source => {
      const parsed = parseSig(source);
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const member = course.stages[0].administrations[0];
        expect(member.amounts).toBeUndefined();
        expect(member.schedule).toBeUndefined();
        expect(projectCanonicalCourse(course).fhir[0].asNeeded).not.toBe(true);
        expect(member.syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({ kind: "when" }));
        expect(member.syntax?.instructionGraph?.actions.find(frame => frame.predicate.lemma === "take"))
          .toMatchObject({ modality: AdviceModality.Should, relation: AdviceRelation.Before });
        const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
          timeZone: "UTC", limit: 2, eventClock: { ACV: "18:00" } };
        expect(nextDueDoses(input, query)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: "d" })).toThrow();
        expect(course.instruction).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
    });

  it.each(["daily 1 tablet if zorbix should take before dinner",
    "if zorbix should take before dinner daily 1 tablet"])(
    "retains the selected indication with the measured modal in either direction — %s", source => {
      const coding = { system: "urn:clinic", code: "clinic-zorbix" };
      const parsed = parseSig(source, { prnReasonMap: { zorbix: { text: "zorbix", coding } } });
      for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
        JSON.parse(JSON.stringify(parsed.fhirNext))]) {
        const before = JSON.stringify(input), course = importCanonicalCourse(input);
        const rows = projectCanonicalCourse(course).fhir;
        expect(rows).toHaveLength(1);
        expect(rows[0].doseAndRate?.[0].doseQuantity).toMatchObject({ value: 1, unit: "tab" });
        expect(rows[0].method?.coding?.[0].code).toBe("738990001");
        expect(rows[0].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", when: ["ACV"] });
        expect(rows[0].asNeededFor?.[0].coding).toContainEqual(expect.objectContaining(coding));
        expect(rows[0].asNeeded).toBe(true);
        expect(calculateTotalUnits({ dosage: input, durationValue: 3, durationUnit: "d",
          orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", eventClock: { ACV: "18:00" } }))
          .toMatchObject({ quantityKind: "maximum", totalUnits: 3, unit: "tab" });
        expect(JSON.stringify(input)).toBe(before);
      }
    });

  it("keeps an explicit need predicate separate from its indication even without an Amount", () => {
    const parsed = parseSig("should take before dinner if needed for pain");
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const row = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(row.asNeeded).toBe(true);
      expect(row.asNeededFor?.[0].text).toBe("pain");
      expect(row.timing?.repeat?.when).toEqual(["ACV"]);
      expect(row.doseAndRate?.[0]?.doseQuantity).toBeUndefined();
    }
  });

  it.each([
    { source: "Should take after breakfast when needed for nausea.", locale: "en", event: "PCM", reason: "nausea" },
    { source: "If needed for pain, should take before dinner.", locale: "en", event: "ACV", reason: "pain" },
    { source: "ควรกิน หลังอาหารเช้า เมื่อจำเป็น.", locale: "th", event: "PCM" }
  ])("keeps the actual explicit Need, Time, and missing Amount: $source", fixture => {
    const result = parseSig(fixture.source, { locale: fixture.locale });
    expect(result.meta.leftoverText).toBeFalsy();
    for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const { fhir } = projectCanonicalCourse(importCanonicalCourse(structuredClone(raw)));
      expect(fhir).toHaveLength(1);
      expect(fhir[0].asNeeded).toBe(true);
      expect(fhir[0].asNeededFor?.[0]?.text).toBe(fixture.reason);
      expect(fhir[0].timing?.repeat?.when).toEqual([fixture.event]);
      expect(fhir[0].doseAndRate?.[0]?.doseQuantity).toBeUndefined();
    }
  });

  it("uses the caller's original Method when closing an undosed Need with its own Time", () => {
    const clinictake = { ...getMedicationInstructionAction("take")!, code: "clinictake", aliases: ["clinictake"],
      administrationMethod: { system: "urn:clinic", code: "clinic-method" } };
    const result = parseSig("Should clinictake before dinner when needed for pain.", { instructionActionMap: { clinictake } });
    for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const { fhir } = projectCanonicalCourse(importCanonicalCourse(structuredClone(raw)));
      expect(fhir).toHaveLength(1);
      expect(fhir[0]).toMatchObject({ asNeeded: true, asNeededFor: [{ text: "pain" }],
        method: { coding: [{ system: "urn:clinic", code: "clinic-method" }] }, timing: { repeat: { when: ["ACV"] } } });
      expect(fhir[0].doseAndRate?.[0]?.doseQuantity).toBeUndefined();
    }
  });

  it.each([true, false])("keeps the undosed Need separate from an independent measured sentence (Need first: %s)", first => {
    const need = "Should take before dinner if needed for pain.", measured = "Take 2 tablets at 23:00.";
    const result = parseSig(first ? need + " " + measured : measured + " " + need);
    expect(result.meta.leftoverText).toBeFalsy();
    for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const { fhir } = projectCanonicalCourse(importCanonicalCourse(structuredClone(raw)));
      expect(fhir).toHaveLength(2);
      const conditional = fhir[first ? 0 : 1], measured = fhir[first ? 1 : 0];
      expect(conditional.asNeeded).toBe(true);
      expect(conditional.asNeededFor?.[0]?.text).toBe("pain");
      expect(conditional.timing?.repeat?.when).toEqual(["ACV"]);
      expect(conditional.doseAndRate?.[0]?.doseQuantity).toBeUndefined();
      expect(measured.asNeeded).not.toBe(true);
      expect(measured.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 2, unit: "tab" });
      expect(measured.timing?.repeat?.timeOfDay).toEqual(["23:00:00"]);
    }
  });

  it.each([
    { source: "Take 1 tablet daily; if nausea, should take with food daily", adviceIndex: 1, cadence: "QD", meal: "C" },
    { source: "If nausea, should take with food daily; take 1 tablet daily.", adviceIndex: 0, cadence: "QD", meal: "C" },
    { source: "Take 1 tablet daily. If nausea, should take with food daily.", adviceIndex: 1, cadence: "QD", meal: "C" },
    { source: "If nausea, should take with food daily. Take 1 tablet daily.", adviceIndex: 0, cadence: "QD", meal: "C" },
    { source: "Take 1 tablet daily; should take with food daily if nausea.", adviceIndex: 1, cadence: "QD", meal: "C" },
    { source: "Should take with food daily if nausea; take 1 tablet daily.", adviceIndex: 0, cadence: "QD", meal: "C" },
    { source: "Take 1 tablet daily. Should clinicguide daily with food if nausea.", adviceIndex: 1,
      cadence: "QD", meal: "C", action: "clinicguide" },
    { source: "Take 1 tablet daily. May clinicguide daily with food if nausea.", adviceIndex: 1,
      cadence: "QD", meal: "C", action: "clinicguide", modality: AdviceModality.May },
    { source: "Take 1 tablet daily. May clinicguide with food daily if nausea.", adviceIndex: 1,
      cadence: "QD", meal: "C", action: "clinicguide", modality: AdviceModality.May },
    { source: "May take with food daily if nausea. Take 1 tablet daily.", adviceIndex: 0,
      cadence: "QD", meal: "C", modality: AdviceModality.May },
    { source: "Take 1 tablet daily. Can take twice daily before dinner if dizzy.", adviceIndex: 1,
      cadence: "BID", meal: "CV", modality: AdviceModality.Can },
    { source: "Should take daily before dinner if nausea; take 1 tablet daily.", adviceIndex: 0, cadence: "QD", meal: "CV" },
    { source: "Take 1 tablet daily. Should clinicguide with food daily if nausea.", adviceIndex: 1,
      cadence: "QD", meal: "C", action: "clinicguide" },
    { source: "Take 1 tablet daily; if nausea, should take with food", adviceIndex: 1, meal: "C" },
    { source: "If nausea, should take with food. Take 1 tablet daily.", adviceIndex: 0, meal: "C" },
    { source: "Take 1 tablet daily. If nausea, should take before dinner twice daily.", adviceIndex: 1, cadence: "BID", meal: "CV" },
    { source: "Take 1 tablet daily. If nausea, should take after breakfast every 2 days.", adviceIndex: 1,
      cadence: "recurrence-interval", meal: "CM" },
    { source: "Take 1 tablet daily. If nausea, should clinicguide with food daily.", adviceIndex: 1,
      cadence: "QD", meal: "C", action: "clinicguide" },
    { source: "กินวันละ 1 เม็ด. ถ้าคลื่นไส้ ควรกิน พร้อมอาหาร วันละครั้ง.", adviceIndex: 1,
      cadence: "QD", meal: "C", locale: "th" },
  ])("keeps an independent scoped instruction out of the standing dose schedule: $source", fixture => {
    const provider = { ...getMedicationInstructionAction("take")!, code: "clinicguide", aliases: ["clinicguide"] };
    const result = parseSig(fixture.source, {
      locale: fixture.locale ?? "en",
      ...(fixture.action ? { instructionActionMap: { clinicguide: provider } } : {})
    });
    expect(result.meta.leftoverText).toBeFalsy();
    const options = {
      orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2,
      frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } }
    };
    for (const form of [result.meta.canonical.course!, result.fhir, result.fhirNext,
      toFhirR5Dosages(result.fhir, result.course)]) {
      const input = JSON.parse(JSON.stringify(form)), saved = JSON.stringify(input);
      const course = importCanonicalCourse(input), { fhir } = projectCanonicalCourse(course);
      const members = course.stages.flatMap(stage => stage.administrations);
      const measuredIndex = 1 - fixture.adviceIndex;
      expect(fhir).toHaveLength(2);
      const measured = fhir[measuredIndex], advice = members[fixture.adviceIndex];
      expect(measured.doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: 1, unit: "tab" });
      expect(measured.timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(measured.timing?.repeat?.when).toBeUndefined();
      expect(measured.asNeeded).not.toBe(true);
      expect(members[measuredIndex].syntax?.instructionGraph?.relations?.some(edge => edge.kind === "if")).not.toBe(true);
      expect(advice.amounts).toBeUndefined();
      expect(fhir[fixture.adviceIndex].timing).toBeUndefined();
      const graph = advice.syntax?.instructionGraph;
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if" }));
      const action = graph?.actions.find(frame => frame.predicate.lemma === (fixture.action ?? "take"));
      expect(action?.modality).toBe(fixture.modality ?? AdviceModality.Should);
      expect(action?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Time, normalized: fixture.meal }));
      if (fixture.cadence)
        expect(action?.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Time, normalized: fixture.cadence }));
      expect(nextDueDoses(input, options)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it.each([
    { source: "If nausea, should take with food daily.", relation: "if", condition: "nausea", meal: "C", cadence: "QD" },
    { source: "Should take with food daily if nausea.", relation: "if", condition: "nausea", meal: "C", cadence: "QD" },
    { source: "If nausea, should take daily before dinner.", relation: "if", condition: "nausea", meal: "CV", cadence: "QD" },
    { source: "Should take daily before dinner if nausea.", relation: "if", condition: "nausea", meal: "CV", cadence: "QD" },
    { source: "May take daily before dinner if nausea.", relation: "if", condition: "nausea",
      meal: "CV", cadence: "QD", modality: AdviceModality.May },
    { source: "If nausea, may take daily before dinner.", relation: "if", condition: "nausea",
      meal: "CV", cadence: "QD", modality: AdviceModality.May },
    { source: "Can take every 2 days after breakfast when dizzy.", relation: "when", condition: "dizzy",
      meal: "CM", cadence: "recurrence-interval", modality: AdviceModality.Can },
    { source: "Must take daily before dinner if nausea.", relation: "if", condition: "nausea",
      meal: "CV", cadence: "QD", modality: AdviceModality.Must },
    { source: "Might take daily before dinner if nausea or vomiting.", relation: "if", condition: "nausea or vomiting",
      alternatives: ["nausea", "vomiting"], meal: "CV", cadence: "QD", modality: AdviceModality.Might },
    { source: "May take with food daily if nauseated.", relation: "if", condition: "nauseated",
      meal: "C", cadence: "QD", modality: AdviceModality.May, wording: "once daily" },
    { source: "Can take after breakfast every 2 days when dizzy.", relation: "when", condition: "dizzy",
      meal: "CM", cadence: "recurrence-interval", modality: AdviceModality.Can, wording: "every 2 days" },
    { source: "If nausea, must take before dinner twice daily.", relation: "if", condition: "nausea",
      meal: "CV", cadence: "BID", modality: AdviceModality.Must, wording: "twice daily" },
    { source: "May take before dinner twice daily if nausea.", relation: "if", condition: "nausea",
      meal: "CV", cadence: "BID", modality: AdviceModality.May, wording: "twice daily" },
    { source: "Should take every 2 days after breakfast when dizzy.", relation: "when", condition: "dizzy",
      meal: "CM", cadence: "recurrence-interval" },
    { source: "ควรกิน วันละครั้ง พร้อมอาหาร ถ้าคลื่นไส้.", relation: "if", condition: "คลื่นไส้", meal: "C", cadence: "QD" },
    { source: "You may take before dinner twice daily if nausea.", relation: "if", condition: "nausea",
      meal: "CV", cadence: "BID", modality: AdviceModality.May, wording: "twice daily" },
    { source: "You should take daily before dinner if nausea.", relation: "if", condition: "nausea",
      meal: "CV", cadence: "QD", wording: "once daily" },
    { source: "You can take after breakfast every 2 days when dizzy.", relation: "when", condition: "dizzy",
      meal: "CM", cadence: "recurrence-interval", modality: AdviceModality.Can, wording: "every 2 days" },
    { source: "If nausea, you may take before dinner twice daily.", relation: "if", condition: "nausea",
      meal: "CV", cadence: "BID", modality: AdviceModality.May, wording: "twice daily" },
    { source: "Should take before dinner twice daily when dizzy.", relation: "when", condition: "dizzy", meal: "CV", cadence: "BID" },
    { source: "Should take after breakfast every 2 days unless nausea.", relation: "unless", condition: "nausea",
      meal: "CM", cadence: "recurrence-interval" },
    { source: "ควรกิน พร้อมอาหาร วันละครั้ง ถ้าคลื่นไส้.", relation: "if", condition: "คลื่นไส้", meal: "C", cadence: "QD" },
    { source: "อาจกิน ก่อนอาหารเย็น วันละครั้ง ถ้าคลื่นไส้.", relation: "if", condition: "คลื่นไส้",
      meal: "CV", cadence: "QD", modality: AdviceModality.May },
    { source: "ถ้าคลื่นไส้ อาจกิน ก่อนอาหารเย็น วันละครั้ง.", relation: "if", condition: "คลื่นไส้",
      meal: "CV", cadence: "QD", modality: AdviceModality.May },
    { source: "If nausea or vomiting may take before dinner twice daily.", relation: "if", condition: "nausea or vomiting",
      alternatives: ["nausea", "vomiting"], meal: "CV", cadence: "BID", modality: AdviceModality.May },
    { source: "ถ้าคลื่นไส้หรืออาเจียน อาจกิน ก่อนอาหารเย็น วันละครั้ง.", relation: "if", condition: "คลื่นไส้หรืออาเจียน",
      alternatives: ["คลื่นไส้", "อาเจียน"], meal: "CV", cadence: "QD", modality: AdviceModality.May },
    { source: "If nausea may take before dinner twice daily.", relation: "if", condition: "nausea",
      meal: "CV", cadence: "BID", modality: AdviceModality.May },
    { source: "If nausea you may take before dinner twice daily.", relation: "if", condition: "nausea",
      meal: "CV", cadence: "BID", modality: AdviceModality.May },
    { source: "Should take with food daily if nausea or vomiting.", relation: "if", condition: "nausea or vomiting",
      alternatives: ["nausea", "vomiting"], meal: "C", cadence: "QD" },
  ])("keeps independent advice, cadence and condition without generating a dose: $source", fixture => {
    const result = parseSig(fixture.source);
    expect(result.meta.leftoverText).toBeFalsy();
    for (const form of [result.meta.canonical.course!, result.fhir, result.fhirNext,
      toFhirR5Dosages(result.fhir, result.course)]) {
      const input = JSON.parse(JSON.stringify(form)), course = importCanonicalCourse(input);
      const { fhir } = projectCanonicalCourse(course);
      expect(fhir).toHaveLength(1);
      expect(fhir[0].doseAndRate?.[0]?.doseQuantity).toBeUndefined();
      expect(fhir[0].timing).toBeUndefined();
      expect(fhir[0].asNeeded).not.toBe(true);
      const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
      expect(graph?.relations).toContainEqual(expect.objectContaining({
        kind: fixture.relation, condition: expect.objectContaining({ text: fixture.condition,
          ...(fixture.alternatives ? { operator: "any",
            operands: fixture.alternatives.map(text => expect.objectContaining({ text })) } : {}) })
      }));
      const action = graph?.actions.find(frame => frame.predicate.lemma === "take");
      expect(action?.modality).toBe(fixture.modality ?? AdviceModality.Should);
      expect(action?.args).toEqual(expect.arrayContaining([fixture.meal, fixture.cadence].map(normalized =>
        expect.objectContaining({ role: AdviceArgumentRole.Time, normalized }))));
      if (fixture.wording) {
        const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        expect(text).toContain(fixture.wording);
        expect(text).not.toMatch(/\b(?:before|after|with) (?:QD|BID)\b/);
      }
      expect(nextDueDoses(input, { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: 2, frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } })).toEqual([]);
    }
  });

  it("retains the original registered findings in a conjunctive fronted modal predicate", () => {
    const symptomMap = { "eye soreness": { text: "eye soreness",
      coding: { system: "urn:clinic", code: "eye-soreness" } } };
    const result = parseSig("If eye soreness and nausea you may take before dinner twice daily.",
      { locale: "en", symptomMap });
    expect(result.meta.leftoverText).toBeFalsy();
    for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext,
      toFhirR5Dosages(result.fhir, result.course)]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(raw)));
      const { fhir } = projectCanonicalCourse(course);
      expect(fhir).toHaveLength(1);
      expect(fhir[0].timing).toBeUndefined();
      expect(fhir[0].doseAndRate).toBeUndefined();
      const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
      expect(graph?.actions[0].modality).toBe(AdviceModality.May);
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if",
        condition: expect.objectContaining({
          operator: "all", operands: [
            expect.objectContaining({ text: "eye soreness",
              coding: { system: "urn:clinic", code: "eye-soreness" } }),
            expect.objectContaining({ text: "nausea" })
          ]
        }) }));
    }
  });

  it.each([
    { source: "ถ้ามีผื่นอาจงดยา", action: "withhold-administration", condition: "มีผื่น", modality: AdviceModality.May },
    { source: "If nausea may withhold the dose.", action: "withhold-administration", condition: "nausea", modality: AdviceModality.May },
    { source: "If eye soreness may take before dinner twice daily.", action: "take", condition: "eye soreness",
      modality: AdviceModality.May, provider: true },
    { source: "If nausea may worsen, call the clinic.", action: "call", condition: "nausea may worsen" },
  ])("preserves a registered predicate's exact boundary and modal owner: $source", fixture => {
    const symptomMap = fixture.provider
      ? { "eye soreness": { text: "eye soreness", coding: { system: "urn:clinic", code: "eye-soreness" } } }
      : undefined;
    const result = parseSig(fixture.source, { symptomMap });
    expect(result.meta.leftoverText).toBeFalsy();
    for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext,
      toFhirR5Dosages(result.fhir, result.course)]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(raw)));
      const { fhir } = projectCanonicalCourse(course);
      expect(fhir).toHaveLength(1);
      expect(fhir[0].doseAndRate).toBeUndefined();
      expect(fhir[0].timing).toBeUndefined();
      expect(fhir[0].asNeeded).not.toBe(true);
      const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
      expect(graph?.actions).toEqual([expect.objectContaining({
        predicate: expect.objectContaining({ lemma: fixture.action })
      })]);
      expect(graph?.actions[0].modality).toBe(fixture.modality);
      expect(graph?.relations).toContainEqual(expect.objectContaining({
        kind: "if", condition: expect.objectContaining({ text: fixture.condition,
          ...(fixture.provider ? { coding: { system: "urn:clinic", code: "eye-soreness" } } : {}) })
      }));
    }
  });

  it.each([false, true])("keeps a provider's subject-led modal and selected Amount (measured: %s)", measured => {
    const code = "clinictake";
    const clinictake = { ...getMedicationInstructionAction("take")!, code, aliases: [code],
      administrationMethod: { system: "urn:clinic", code: "clinic-method" } };
    const source = "If nausea, you may clinictake" + (measured ? " 1 tablet" : "") + " before dinner twice daily.";
    const result = parseSig(source, { locale: "en", instructionActionMap: { clinictake } });
    expect(result.meta.leftoverText).toBeFalsy();
    for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext,
      toFhirR5Dosages(result.fhir, result.course)]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(raw)));
      const { fhir } = projectCanonicalCourse(course);
      expect(fhir).toHaveLength(1);
      const graph = course.stages[0].administrations[0].syntax?.instructionGraph;
      const action = graph?.actions.find(frame => frame.predicate.lemma === code);
      expect(action?.modality).toBe(AdviceModality.May);
      if (measured) {
        expect(fhir[0]).toMatchObject({ asNeeded: true, asNeededFor: [{ text: "nausea" }],
          method: { coding: [{ system: "urn:clinic", code: "clinic-method" }] },
          doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
          timing: { repeat: { frequency: 2, when: ["ACV"] } } });
      } else {
        expect(graph?.relations).toContainEqual(expect.objectContaining({
          kind: "if", condition: expect.objectContaining({ text: "nausea" })
        }));
        expect(action?.args).toEqual(expect.arrayContaining(["CV", "BID"].map(normalized =>
          expect.objectContaining({ role: AdviceArgumentRole.Time, normalized }))));
        expect(fhir[0].doseAndRate).toBeUndefined();
        expect(fhir[0].timing).toBeUndefined();
        expect(fhir[0].asNeeded).not.toBe(true);
      }
    }
  });

  it("does not lend a subject-led advisory condition or cadence to its independent measured successor", () => {
    const source = "If nausea, you may take before dinner twice daily. Take 1 tablet at 08:00.";
    const result = parseSig(source);
    expect(result.meta.leftoverText).toBeFalsy();
    for (const raw of [result.meta.canonical.course!, result.fhir, result.fhirNext,
      toFhirR5Dosages(result.fhir, result.course)]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(raw)));
      const { fhir } = projectCanonicalCourse(course);
      expect(fhir).toHaveLength(2);
      expect(fhir[0].doseAndRate).toBeUndefined();
      expect(fhir[0].timing).toBeUndefined();
      expect(fhir[1]).toMatchObject({
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { timeOfDay: ["08:00:00"] } }
      });
      expect(fhir[1].asNeeded).not.toBe(true);
      const advice = course.stages[0].administrations[0].syntax?.instructionGraph;
      expect(advice?.relations).toContainEqual(expect.objectContaining({
        kind: "if", condition: expect.objectContaining({ text: "nausea" })
      }));
    }
  });

  it.each([
    { head: "Take per-dose", unit: "tablet", cadence: "daily", advice: "Should take with food daily if nausea",
      separator: ".", condition: "nausea" },
    { head: "Take per dose", unit: "tablet", cadence: "daily", advice: "Should take with food daily if nausea",
      separator: ";", condition: "nausea" },
    { head: "กินครั้งละ", unit: "เม็ด", cadence: "วันละครั้ง", advice: "ควรกิน พร้อมอาหาร วันละครั้ง ถ้าคลื่นไส้",
      separator: ".", condition: "คลื่นไส้" },
    { head: "รับประทานครั้งละ", unit: "เม็ด", cadence: "วันละครั้ง", advice: "ควรกิน พร้อมอาหาร วันละครั้ง ถ้าคลื่นไส้",
      separator: ";", condition: "คลื่นไส้" },
  ])("keeps each introduced Amount separate from postposed advice: $head $separator", fixture => {
    const { head, unit, cadence, advice, separator, condition } = fixture;
    const plural = unit === "tablet" ? "tablets" : unit;
    const source = [head + " 1 " + unit + " " + cadence, advice,
      head + " 2 " + plural + " " + cadence, advice].join(separator + " ") + ".";
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeFalsy();
    for (const form of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext,
      toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(form)));
      const members = course.stages.flatMap(stage => stage.administrations);
      const { fhir } = projectCanonicalCourse(course);
      expect(members).toHaveLength(4);
      for (let i = 0; i < 4; i += 2) {
        const amount = i / 2 + 1;
        expect(fhir[i].doseAndRate?.[0]?.doseQuantity).toMatchObject({ value: amount, unit: "tab" });
        expect(fhir[i].timing?.repeat).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        expect(members[i].syntax?.instructionGraph?.relations?.some(edge => edge.kind === "if")).not.toBe(true);
        expect(fhir[i + 1].timing).toBeUndefined();
        expect(fhir[i + 1].doseAndRate?.[0]?.doseQuantity).toBeUndefined();
        expect(members[i + 1].syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({
          kind: "if", condition: expect.objectContaining({ text: condition })
        }));
      }
    }
  });

  it("retains a registered modal Method, its measured Amount and its own Time", () => {
    const administer = {
      ...getMedicationInstructionAction("take")!, code: "clinictake", aliases: ["clinictake"],
      administrationMethod: { system: "urn:clinic", code: "clinic-method" }
    };
    const parsed = parseSig("You should clinictake 2 capsules daily before dinner.", {
      instructionActionMap: { clinictake: administer }
    });
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const course = importCanonicalCourse(input), { fhir } = projectCanonicalCourse(course);
      expect(fhir).toHaveLength(1);
      expect(fhir[0]).toMatchObject({
        method: { coding: [{ system: "urn:clinic", code: "clinic-method" }] },
        doseAndRate: [{ doseQuantity: { value: 2, unit: "cap" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: "d", when: ["ACV"] } }
      });
      expect(course.stages[0].administrations[0].syntax?.instructionGraph?.actions[0]).toMatchObject({
        predicate: { lemma: "clinictake" }, modality: AdviceModality.Should
      });
    }
  });

  it("does not exchange Times across two separately headed modal doses", () => {
    const parsed = parseSig("Should take 1 tablet at 06:00. Should give 2 capsules at 07:00.");
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const { fhir } = projectCanonicalCourse(importCanonicalCourse(input));
      expect(fhir).toHaveLength(2);
      expect(fhir[0]).toMatchObject({
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: { repeat: { timeOfDay: ["06:00:00"] } }
      });
      expect(fhir[1]).toMatchObject({
        doseAndRate: [{ doseQuantity: { value: 2, unit: "cap" } }], timing: { repeat: { timeOfDay: ["07:00:00"] } }
      });
    }
  });
});
