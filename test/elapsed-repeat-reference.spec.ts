import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig, toFhirR5Dosages,
  type ParseOptions } from "../src";

const query = { from: "2026-10-21T01:00:00Z", orderedAt: "2026-10-21T01:00:00Z", timeZone: "UTC",
  limit: 5, durationValue: 1, durationUnit: "d" as const };
function views(source: string, options?: ParseOptions) {
  const p = parseSig(source, options);
  return [p.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course))),
    JSON.parse(JSON.stringify(p.fhirNext))];
}

describe("elapsed Repeat reference to the preceding administration", () => {
  it.each([
    ["Take 1 tablet now and then repeat after 6 hours if needed.", "after", 6, undefined],
    ["Take 1 tablet now, and then repeat in 6 hours if pain persists.", "in", 6, undefined],
    ["Take 1 tablet now. Repeat in 6 hours if needed.", "in", 6, undefined],
    ["Take 1 tablet now and repeat after 6 hours if needed", "after", 6, undefined],
    ["Take 1 tablet now repeat after 6 hours if needed", "after", 6, undefined],
    ["1 tablet now then repeat after 6 hours if needed", "after", 6, undefined],
    ["กิน 1 เม็ดทันที แล้วกินซ้ำหลัง 2 ชั่วโมงถ้ายังปวดไมเกรน", "after", 2, undefined],
    ["Take 1 tablet now then repeat after 6 hours if needed, up to 3 doses.", "after", 6, 3],
    ["Take 1 tablet now then repeat in 6 hours if needed up to 2 doses.", "in", 6, 2]
  ] as const)("keeps the initial dose and its unresolved conditional follow-up in %s", (source, relation, value, cap) => {
    for (const input of views(source)) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.asNeeded).not.toBe(true);
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(member.schedule?.recurrence?.countMax).toBe(cap);
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions).toMatchObject([{ predicate: { semanticClass: "repeat" }, relation,
        args: [{ role: "duration", quantity: { value, unit: "h" }, relation }] }]);
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
      expect(member.unresolvedFollowUpDose).toBe(true);
      expect(nextDueDoses(input, query)).toEqual(["2026-10-21T01:00:00+00:00"]);
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(
        expect.objectContaining({ code: "timing-required", message: expect.stringContaining("relative follow-up dose") }));
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en.toLowerCase().split("repeat " + relation + " " + value + " hours")).toHaveLength(2);
      expect(th.split("ทำซ้ำ" + (relation === "in" ? "ในอีก " : "หลัง ") + value + " ชั่วโมง")).toHaveLength(2);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps an authored second quantity on the conditional IN interval", () => {
    for (const input of views("Take 1 tablet now then repeat 2 tablets in 6 hours if needed")) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax?.instructionGraph?.actions[0].args).toMatchObject([
        { role: "amount", quantity: { value: 2, unit: "tab" } },
        { role: "duration", relation: "in", quantity: { value: 6, unit: "h" } }
      ]);
      expect(member.unresolvedFollowUpDose).toBe(true);
      expect(nextDueDoses(input, query)).toEqual(["2026-10-21T01:00:00+00:00"]);
    }
  });

  it.each(["do not repeat after 6 hours", "repeat test after 6 hours", "rinse mouth then repeat after 6 hours"])(
    "does not borrow the medication for %s", action => {
      for (const input of views("Take 1 tablet now then " + action + " if needed")) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.unresolvedFollowUpDose).not.toBe(true);
        expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 1, unit: "tab" });
      }
    });

  it("respects the registered operation and preserves an uncoded condition", () => {
    const source = "Take 1 tablet now then retake after 2 hours if Zorbix flares";
    for (const semanticClass of ["repeat", "test"]) {
      const options = { instructionActionMap: { retake: { code: "retry", display: "Retake",
        semanticClass, procedural: true, realizer: "relation-duration" as const } } };
      for (const input of views(source, options)) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        const graph = member.syntax?.instructionGraph;
        expect(graph?.actions[0].predicate.lemma).toBe("retry");
        const condition = graph?.relations?.find(edge => edge.kind === "if")?.condition;
        expect(condition?.text).toBe("Zorbix flares");
        expect(condition?.coding).toBeUndefined();
        expect(!!member.unresolvedFollowUpDose).toBe(semanticClass === "repeat");
      }
    }
  });

  it("retains a total bound on an explicit PRN antecedent", () => {
    for (const input of views("Take 1 tablet at onset of migraine repeat after 2h if needed no more than 2 times")) {
      expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({
        totalUnits: 2, quantityKind: "maximum", unit: "tab" });
      expect(nextDueDoses(input, query)).toEqual([]);
    }
  });
});

describe("explicit need predicate before a timed repeat", () => {
  const initial = "2026-10-21T01:00:00+00:00";
  const action = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
    realizer: "relation-duration" as const };
  it.each([
    ["Take 1 tablet now then PRN repeat every 6 hours", undefined, undefined],
    ["Take 1 tablet now then as needed repeat in 6 hours", undefined, undefined],
    ["Take 1 tablet now then PRN repeat after 6 hours up to 3 doses", 3, undefined],
    ["Take 1 tablet now then PRN, repeat twice daily", undefined, undefined],
    ["Take 1 tablet now then if needed repeat twice daily", undefined, undefined],
    ["1 tab PO STAT then PRN repeat every 6 hours", undefined, undefined],
    ["กิน 1 เม็ดทันที แล้ว PRN กินซ้ำหลัง 2 ชั่วโมง", undefined, undefined],
    ["กิน 1 เม็ดทันที แล้ว PRN กินซ้ำทุก 6 ชั่วโมง", undefined, undefined],
    ["Take 1 tablet now, PRN retake after 2 hours", undefined, { instructionActionMap: { retake: action } }],
    ["Take 1 tablet now PRN retake every 6 hours", undefined, { instructionActionMap: { retake: action } }],
    ["Take 1 tablet now then PRN retake after 2 hours", undefined, { instructionActionMap: { retake: action } }]
  ] as const)("keeps the immediate administration separate from %s", (source, cap, options) => {
    for (const input of views(source, options)) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(member.schedule?.recurrence?.countMax).toBe(cap);
      expect(member.asNeeded).not.toBe(true);
      expect(member.unresolvedFollowUpDose).toBe(true);
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions).toMatchObject([{ predicate: { semanticClass: "repeat" } }]);
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0,
        condition: expect.objectContaining({ conceptId: "needed" }) }));
      expect(nextDueDoses(input, query)).toEqual([initial]);
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(
        expect.objectContaining({ code: "timing-required" }));
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/immediately.*(?:PRN|needed).*re(?:peat|take)/i);
      expect(en).not.toMatch(/for repeat|daily immediately/i);
      expect(th).toMatch(/ทันที.*(?:PRN|จำเป็น)/);
      if (source.includes("twice daily")) {
        expect(graph?.actions[0].args).toMatchObject([{ role: "time", text: "twice daily" }]);
        expect(th).toContain("วันละ 2 ครั้ง");
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("does not allocate medication for a repeat test", () => {
    for (const input of views("Take 1 tablet now then PRN repeat blood test after 6 hours")) {
      const members=importCanonicalCourse(input).stages.flatMap(s=>s.administrations);
      expect(members.flatMap(m=>m.amounts??[]).map(x=>[x.quantity.value,x.quantity.unit])).toEqual([[1,"tab"]]);
      expect(members.some(m=>m.unresolvedFollowUpDose)).toBe(false);
      const repeat=members.flatMap(m=>m.syntax?.instructionGraph?.actions??[]).find(f=>f.predicate.semanticClass==="repeat");
      expect(repeat?.args).toEqual(expect.arrayContaining([
        expect.objectContaining({role:"object",text:"blood test"}),
        expect.objectContaining({role:"manner",asNeeded:true}),
        expect.objectContaining({role:"duration",relation:"after",quantity:{value:6,unit:"h"}})
      ]));
      expect(nextDueDoses(input, query)).toEqual([initial]);
      expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(1);
    }
  });

  it("keeps a registered or explicitly selected indication with the same surface", () => {
    const reason = { text: "repeat", coding: { system: "urn:clinic", code: "indication" } };
    for (const options of [{ prnReasonMap: { repeat: reason } },
      { prnReasonSelections: { canonical: "repeat", resolution: reason } }]) {
      const parsed = parseSig("Take 1 tablet now then PRN repeat after 2 hours", options);
      expect(parsed.meta.canonical.clauses[1].prn?.reason).toMatchObject(reason);
    }
  });
});

describe("implicit boundary before a guarded Repeat reference", () => {
  it.each([
    ["Take 1 tablet now, PRN repeat every 6 hours", true],
    ["Take 1 tablet now, as needed repeat after 6 hours", true],
    ["Take 1 tablet now if needed repeat twice daily", true],
    ["Take 1 tablet now PRN repeat in 6 hours", true],
    ["Take 1 tablet now if pain persists repeat after 2 hours", true],
    ["Take 1 tablet now, PRN repeat dose after 6 hours", true],
    ["Take 1 tablet now, PRN repeat blood test after 6 hours", false],
    ["Take 1 tablet now if needed repeat blood test every 6 hours", false],
    ["1 tab PO STAT, if needed repeat every 6 hours", true],
    ["กิน 1 เม็ดทันที, ถ้าจำเป็นกินซ้ำทุก 6 ชั่วโมง", true],
    ["กิน 1 เม็ดทันที ถ้ายังปวดให้กินซ้ำหลัง 2 ชั่วโมง", true],
    ["Take 1 tablet now. PRN repeat every 6 hours", true],
    ["Take 1 tablet now; as needed repeat after 6 hours", true],
    ["Take 1 tablet now. If pain persists repeat after 6 hours", true],
    ["Take 1 tablet now; if needed repeat twice daily", true],
    ["Take 1 tablet now; PRN repeat 2 tablets after 6 hours", true],
    ["1 tab PO STAT; PRN repeat every 6 hours", true],
    ["Take 1 tablet now. PRN repeat blood test after 6 hours", false],
    ["Take 1 tablet now; if needed repeat blood test after 6 hours", false]
  ] as const)("retains only the definite administration in %s", (source, medication) => {
    for (const input of views(source)) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.asNeeded).not.toBe(true);
      expect(!!member.unresolvedFollowUpDose).toBe(medication);
      expect(member.syntax?.instructionGraph?.relations).toContainEqual(
        expect.objectContaining({ kind: "if", toActionIndex: 0 }));
      expect(nextDueDoses(input, query)).toEqual(["2026-10-21T01:00:00+00:00"]);
      if (medication) {
        expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(
          expect.objectContaining({ code: "timing-required" }));
      } else {
        expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(1);
      }
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});

describe("guarded explicit repeat arguments", () => {
  it.each([
    ["Take 1 tablet now, PRN repeat 1 tablet every 6 hours", 1, "time"],
    ["Take 1 tablet now PRN repeat 2 tablets every 6 hours", 2, "time"],
    ["Take 1 tablet now then PRN repeat 2 tablets twice daily", 2, "time"],
    ["Take 1 tablet now, if needed repeat 2 tablets after 6 hours", 2, "duration"]
  ] as const)("keeps the second amount and interval under their own guard in %s", (source, value, role) => {
    for (const input of views(source)) {
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(1);
      expect(members[0].amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(members[0].asNeeded).not.toBe(true);
      const graph = members[0].syntax?.instructionGraph;
      expect(graph?.actions).toMatchObject([{ predicate: { semanticClass: "repeat" },
        args: [{ role: "amount", quantity: { value, unit: "tab" } }, { role }] }]);
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
      expect(members[0].unresolvedFollowUpDose).toBe(true);
      expect(nextDueDoses(input, query)).toEqual(["2026-10-21T01:00:00+00:00"]);
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(
        expect.objectContaining({ code: "timing-required" }));
    }
  });

  it("does not read the repeat's hours as tablets or advance the clock", () => {
    for (const input of views("Take 1 tablet at 08:00, PRN repeat every 6 hours")) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(member.unresolvedFollowUpDose).toBe(true);
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
        "2026-10-21T08:00:00+00:00", "2026-10-22T08:00:00+00:00"
      ]);
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(
        expect.objectContaining({ code: "timing-required" }));
    }
  });
});

describe("need before a timed action", () => {
  it.each([
    "Take 1 tablet now, PRN repeat after breakfast",
    "Take 1 tablet now, PRN repeat at 08:00",
    "Take 1 tablet now, if needed repeat at bedtime",
    "Take 1 tablet now, PRN repeat after exercise",
    "กิน 1 เม็ดทันที, ถ้าจำเป็นกินซ้ำหลังอาหารเช้า"
  ])("keeps the event on its dependent action in %s", source => {
    for (const input of views(source)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.asNeeded).not.toBe(true);
      expect(member.unresolvedFollowUpDose).toBe(true);
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions).toMatchObject([{ predicate: { semanticClass: "repeat" },
        args: [{ role: expect.stringMatching(/^(?:time|activity)$/), relation: expect.any(String) }] }]);
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
      expect(nextDueDoses(input, query)).toEqual(["2026-10-21T01:00:00+00:00"]);
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(
        expect.objectContaining({ code: "timing-required" }));
    }
  });

  it.each(["PRN repeat every 6 hours", "if needed repeat after 2 hours", "if pain persists repeat in 6 hours",
    "PRN repeat rinse after 6 hours", "if needed repeat rinse after 6 hours"])(
    "keeps the guard on the repeat after a separate procedure in %s", action => {
      for (const input of views("Take 1 tablet now then rinse mouth, " + action)) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        const graph = member.syntax?.instructionGraph;
        expect(graph?.actions).toMatchObject([{ predicate: { semanticClass: "cleanse" } },
          { predicate: { semanticClass: "repeat" } }]);
        const args = graph!.actions[1].args;
        expect(args[args.length - 1].text).toContain("hours");
        if (action.includes("repeat rinse"))
          expect(args).toMatchObject([{ role: "object", text: "rinse" }, { role: "duration", relation: "after" }]);
        expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 1 }));
        expect(member.unresolvedFollowUpDose).toBeUndefined();
        expect(member.asNeeded).not.toBe(true);
        expect(nextDueDoses(input, query)).toEqual(["2026-10-21T01:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(1);
      }
    });

  it("retains the named activity together with its separate elapsed interval", () => {
    for (const input of views("Take 1 tablet now, PRN repeat wash after 6 hours")) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax?.instructionGraph?.actions[0].args).toMatchObject([
        { role: "activity", conceptId: "washing" }, { role: "duration", relation: "after", quantity: { value: 6 } }
      ]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("repeat washing after 6 hours");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("ทำซ้ำการล้างหลัง 6 ชั่วโมง");
      expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(1);
    }
  });
});

describe("optional indication before a separate action on a PRN dose", () => {
  const retake = { instructionActionMap: { retake: { code: "retry", display: "Retake", semanticClass: "repeat",
    procedural: true, realizer: "relation-duration" as const } } };
  it.each([
    ["Take 1 tablet PRN repeat every 6 hours", 4, undefined],
    ["Take 1 tablet PRN then repeat every 6 hours if needed", 4, undefined],
    ["Take 1 tablet PRN repeat every 6 hours up to 3 doses", 3, undefined],
    ["กิน 1 เม็ดเมื่อจำเป็นแล้วกินซ้ำทุก 6 ชั่วโมง", 4, undefined],
    ["Take 1 tablet as needed retake every 6 hours", 4, retake]
  ] as const)("retains PRN opportunities and the selected Repeat in %s", (source, maximum, options) => {
    for (const input of views(source, options)) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.asNeeded).toBe(true);
      expect(member.syntax?.prn?.reason).toBeUndefined();
      expect(member.syntax?.instructionGraph?.actions).toMatchObject([
        { predicate: { lemma: options ? "retry" : "repeat", semanticClass: "repeat" } }
      ]);
      expect(member.schedule?.recurrence).toMatchObject({ period: 6, periodUnit: "h" });
      expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({
        totalUnits: maximum, quantityKind: "maximum", unit: "tab" });
      const due = nextDueDosesDetailed(input, { ...query, limit: 4 });
      expect(due).toHaveLength(maximum);
      for (const opportunity of due) expect(opportunity.asNeeded).toBe(true);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).not.toContain("as needed for");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("เมื่อจำเป็น");
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(["Take 1 tablet PRN repeat after 6 hours", "กิน 1 เม็ดเมื่อจำเป็นกินซ้ำหลัง 6 ชั่วโมง"])(
    "keeps the interval on the action when no dose has a known start in %s", source => {
      for (const input of views(source)) {
        const stage = importCanonicalCourse(input).stages[0];
        expect(stage.start).toBeUndefined();
        const member = stage.administrations[0];
        expect(member.asNeeded).toBe(true);
        expect(member.syntax?.prn?.reason).toBeUndefined();
        expect(member.syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { semanticClass: "repeat" },
          args: [{ role: "duration", relation: "after", quantity: { value: 6, unit: "h" } }] }]);
        expect(nextDueDoses(input, query)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(
          expect.objectContaining({ code: "timing-required" }));
      }
    });

  it.each(["repeat headache", "then headache", "for repeat headaches"])("preserves the indication in PRN %s", reason => {
    for (const input of views("Take 1 tablet PRN " + reason)) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax?.prn?.reason?.text).toBe(reason.replace(/^for /u, ""));
      expect(member.syntax?.instructionGraph?.actions).toBeUndefined();
    }
  });

  it("respects configured meanings at the otherwise unmarked boundary", () => {
    const reason = { text: "repeat", coding: { system: "urn:clinic", code: "indication" } };
    for (const options of [{ prnReasonMap: { repeat: reason } },
      { prnReasonSelections: { canonical: "repeat", resolution: reason } }]) {
      for (const input of views("Take 1 tablet PRN repeat every 6 hours", options)) {
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.syntax?.prn?.reason).toMatchObject(reason);
        expect(member.syntax?.instructionGraph?.actions).toBeUndefined();
      }
    }
  });
});

describe("a guarded named Activity with its own elapsed interval", () => {
  it.each([
    ["Take 1 tablet now then PRN repeat washing after 6 hours", false],
    ["กิน 1 เม็ด ทันที, ถ้าจำเป็นทำซ้ำการล้างหลัง 6 ชั่วโมง", false],
    ["Take 1 tablet now, PRN repeat the wash after 6 hours. Take 2 tablets daily at 22:00", true]
  ] as const)("keeps a non-medication follow-up and each authored dose in %s", (source, hasSuccessor) => {
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
      structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course))]) {
      const course = importCanonicalCourse(input), members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual(hasSuccessor ? [1, 2] : [1]);
      const graph = members[0].syntax?.instructionGraph;
      expect(graph?.actions[0]).toMatchObject({
        predicate: { lemma: "repeat" },
        args: [
          { role: "activity", conceptId: "washing" },
          { role: "duration", relation: "after", quantity: { value: 6, unit: "h" } }
        ]
      });
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
      expect(members[0].asNeeded).not.toBe(true);
      expect(members[0].unresolvedFollowUpDose).not.toBe(true);
      expect(nextDueDoses(input, { ...query, limit: hasSuccessor ? 2 : 5 })).toEqual(hasSuccessor ?
        ["2026-10-21T01:00:00+00:00", "2026-10-21T22:00:00+00:00"] : ["2026-10-21T01:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: hasSuccessor ? 3 : 1, unit: "tab" });
    }
  });
});

describe("a fixed-clock administration before a dependent indicated repeat", () => {
  it.each([
    ["Take 1 tablet at 08:00, if needed repeat every 6 hours", "every 6 hours"],
    ["Take 1 tablet at 08:00 then PRN repeat every 6 hours", "every 6 hours"],
    ["กิน 1 เม็ด เวลา 08:00, ถ้าจำเป็นกินซ้ำทุก 6 ชั่วโมง", "ทุก 6 ชั่วโมง"]
  ])("keeps the selected clock and reviews the unmeasured follow-up in %s", (source, time) => {
    const parsed = parseSig(source);
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
      structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course))]) {
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0]?.quantity)).toMatchObject([{ value: 1, unit: "tab" }]);
      const [member] = members;
      expect(member.asNeeded).not.toBe(true);
      expect(member.unresolvedFollowUpDose).toBe(true);
      expect(member.syntax?.instructionGraph?.actions).toMatchObject([
        { predicate: { lemma: "repeat" }, args: [{ role: "time", text: time }] }
      ]);
      expect(member.syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual(["2026-10-21T08:00:00+00:00", "2026-10-22T08:00:00+00:00"]);
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });
});
