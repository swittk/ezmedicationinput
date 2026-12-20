import { describe, expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const query = { from: "2026-10-21T01:00:00Z", orderedAt: "2026-10-21T01:00:00Z",
  timeZone: "UTC", limit: 5, durationValue: 1, durationUnit: "d" as const };
function views(source: string, options?: ParseOptions) {
  const parsed = parseSig(source, options);
  return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
    JSON.parse(JSON.stringify(parsed.fhirNext))];
}

describe("a preposed need predicate on a communication directive", () => {
  const page = { instructionActionMap: { page: { code: "page-practitioner", display: "Page",
    i18n: { th: "เรียก" }, semanticClass: "communicate", procedural: true, argumentParser: "object-duration",
    argumentParserConfig: { directObjectCategory: "recipient" }, realizer: "object-duration" } } } as const;
  it.each([
    ["Take 1 tablet now, PRN call clinic after 2 hours", "call", "after", undefined],
    ["Take 1 tablet now, if needed call clinic after 2 hours", "call", "after", undefined],
    ["Take 1 tablet now, if pain persists contact the doctor after 2 hours", "contact", "after", undefined],
    ["Take 1 tablet now then PRN notify your doctor in 2 hours", "notify", "in", undefined],
    ["Take 1 tablet now PRN call clinic after 2 hours", "call", "after", undefined],
    ["กิน 1 เม็ดทันที, ถ้าจำเป็นโทรหาคลินิกหลัง 2 ชั่วโมง", "call", "after", undefined],
    ["Take 1 tablet now, PRN page clinic in 2 hours", "page-practitioner", "in", page]
  ] as const)("separates the elapsed time from the dose in %s", (source, lemma, relation, options) => {
    for (const input of views(source, options)) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      expect(course.stages[0].administrations).toHaveLength(1);
      const member = course.stages[0].administrations[0];
      expect(member.asNeeded).not.toBe(true);
      expect(member.unresolvedFollowUpDose).toBeUndefined();
      const graph = member.syntax?.instructionGraph;
      expect(graph?.actions).toMatchObject([{ predicate: { lemma },
        args: [{ role: "object" }, { role: "duration", relation, quantity: { value: 2, unit: "h" } }] }]);
      expect(graph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
      expect(nextDueDoses(input, query)).toEqual(["2026-10-21T01:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain(relation + " 2 hours");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain((relation === "after" ? "หลัง" : "ในอีก") + " 2 ชั่วโมง");
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each([
    ["Take 1 tablet now then call clinic after 2 hours", "call", "after", "01", undefined],
    ["Take 1 tablet at 08:00 then contact doctor in 2 hours", "contact", "in", "08", undefined],
    ["Take 1 tablet now then page clinic after 2 hours", "page-practitioner", "after", "01", page],
    ["Take 1 tablet PRN call clinic after 2 hours", "call", "after", undefined, undefined],
    ["กิน 1 เม็ดเมื่อจำเป็นแล้วโทรหาคลินิกหลัง 2 ชั่วโมง", "call", "after", undefined, undefined],
    ["Take 1 tablet now then notify Zorbix after 2 hours", "notify", "after", "01", undefined]
  ] as const)("keeps a later recipient's interval off the medication in %s", (source, lemma, relation, hour, options) => {
    for (const input of views(source, options)) {
      const before = JSON.stringify(input);
      const course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(1);
      const stage = course.stages[0];
      expect(stage.start).toBeUndefined();
      expect(stage.administrations).toHaveLength(1);
      const member = stage.administrations[0];
      expect(member.delayMinutes).toBeUndefined();
      expect(member.syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma },
        args: [{ role: "object" }, { role: "duration", relation, quantity: { value: 2, unit: "h" } }] }]);
      if (hour) {
        expect(nextDueDoses(input, { ...query, limit: 1 })).toEqual(["2026-10-21T" + hour + ":00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(1);
      } else {
        expect(member.asNeeded).toBe(true);
        expect(nextDueDoses(input, query)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrowError(
          expect.objectContaining({ code: "timing-required" }));
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).split("2 hours")).toHaveLength(2);
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      // An uncoded recipient preserves the whole source instruction.
      if (lemma === "notify") {
        expect(member.syntax?.instructionGraph?.actions[0].args[0]).toMatchObject({ text: "Zorbix" });
        expect(thai.split("Notify Zorbix after 2 hours")).toHaveLength(2);
      } else expect(thai.split("2 ชั่วโมง")).toHaveLength(2);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps a provider-defined follow-up, named condition and meal separate from a clocked dose", () => {
    for (const input of views("Take 2 tablets at 08:00, if fever persists page clinic after breakfast", page)) {
      const course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.asNeeded).not.toBe(true);
      expect(member.syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "page-practitioner" },
        args: [{ role: "object", conceptId: "clinic" }, { role: "time", relation: "after", text: "breakfast" }] }]);
      expect(member.syntax?.instructionGraph?.relations).toContainEqual(expect.objectContaining({ kind: "if", toActionIndex: 0 }));
      expect(nextDueDoses(input, { ...query, limit: 1 })).toEqual(["2026-10-21T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(2);
    }
  });

  it("retains a separately selected interval for the administration itself", () => {
    for (const input of views("Take 1 tablet after 6 hours then call clinic after 2 hours")) {
      expect(nextDueDoses(input, query)).toEqual(["2026-10-21T07:00:00+00:00"]);
      const stage = importCanonicalCourse(input).stages[0];
      expect(stage.start?.displacement).toMatchObject({ value: 6, unit: "h" });
      expect(stage.administrations[0].syntax?.instructionGraph?.actions[0].args[1])
        .toMatchObject({ role: "duration", relation: "after", quantity: { value: 2, unit: "h" } });
    }
  });

  it.each([",", " then", ".", ";"])("keeps each clock, condition and follow-up with its own dose (%s)", marker => {
    const source = "Take 1 tablet at 08:00" + marker + " PRN call clinic after 1 hour. " +
      "Take 2 tablets at 18:00" + marker + " if fever persists page the doctor after breakfast";
    for (const input of views(source, page)) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
      expect(members.map(member => !!member.asNeeded)).toEqual([false, false]);
      expect(members[0].syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "call" },
        args: [{ role: "object", text: "clinic" }, { role: "duration", relation: "after", quantity: { value: 1, unit: "h" } }] }]);
      expect(members[1].syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: "page-practitioner" },
        args: [{ role: "object", text: "the doctor" }, { role: "time", relation: "after", text: "breakfast" }] }]);
      for (const member of members) expect(member.syntax?.instructionGraph?.relations?.map(link => link.kind))
        .toEqual(marker === " then" ? ["then", "if"] : ["if"]);
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual(["2026-10-21T08:00:00+00:00", "2026-10-21T18:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(3);
    }
  });

  it("keeps an authored event on the recipient directive", () => {
    for (const input of views("Take 1 tablet now, PRN call clinic after breakfast")) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax?.instructionGraph?.actions[0].args).toMatchObject([
        { role: "object", conceptId: "clinic" }, { role: "time", relation: "after", text: "breakfast" }
      ]);
      expect(nextDueDoses(input, query)).toEqual(["2026-10-21T01:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(1);
    }
  });

  it("keeps an unresolved indication and an explicitly registered homonym", () => {
    const parsed = parseSig("Take 1 tablet now, PRN contact dermatitis");
    expect(parsed.meta.canonical.clauses[0].prn?.reason?.text).toBe("contact dermatitis");
    const reason = { text: "call clinic", coding: { system: "urn:clinic", code: "contact-event" } };
    for (const options of [{ prnReasonMap: { "call clinic": reason } },
      { prnReasonSelections: { canonical: "call clinic", resolution: reason } }]) {
      const selected = parseSig("Take 1 tablet now, PRN call clinic", options);
      expect(selected.meta.canonical.clauses[0].prn?.reason).toMatchObject(reason);
    }
  });
});

describe("explicit need modifiers on affirmative procedures", () => {
  const configured = { instructionActionMap: { page: { code: "page-practitioner", display: "Page",
    i18n: { th: "เรียก" }, semanticClass: "communicate", procedural: true, argumentParser: "object-duration",
    argumentParserConfig: { directObjectCategory: "recipient" }, realizer: "object-duration" } } } as const;

  it.each([
    ["then rinse mouth PRN for pain", "rinse_mouth", undefined],
    ["then rinse mouth as needed for pain", "rinse_mouth", undefined],
    [", rinse mouth PRN for pain", "rinse_mouth", undefined],
    ["then call clinic PRN for pain", "call", undefined],
    ["then page clinic PRN for pain", "page-practitioner", configured]
  ] as const)("keeps the reason local without another tablet in %s", (suffix, lemma, options) => {
    const source = "Take 1 tablet now" + (suffix.startsWith(",") ? "" : " ") + suffix;
    for (const input of views(source, options)) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].asNeeded).not.toBe(true);
      const actions = members[0].syntax?.instructionGraph?.actions ?? [];
      expect(actions).toHaveLength(1);
      expect(actions[0].predicate.lemma).toBe(lemma);
      const manners = actions[0].args.filter(arg => arg.role === "manner");
      expect(manners).toHaveLength(1);
      expect(manners[0].components).toContainEqual(expect.objectContaining({
        role: "qualifier", text: "pain", coding: expect.objectContaining({ code: "22253000" })
      }));
      expect(nextDueDoses(input, query)).toEqual(["2026-10-21T01:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query })).toMatchObject({ totalUnits: 1, unit: "tab" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.match(/1 tablet/gu)).toHaveLength(1);
      expect(en.match(/for pain/gu)).toHaveLength(1);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).match(/เมื่อปวด/gu))
        .toHaveLength(1);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("keeps a subsequent recurrence on the action that selected the need modifier", () => {
    for (const input of views("Take 1 tablet now then rinse mouth PRN every 6 hours")) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].asNeeded).not.toBe(true);
      expect(members[0].schedule?.recurrence?.period).toBeUndefined();
      expect(members[0].syntax?.instructionGraph?.actions).toMatchObject([{
        predicate: { lemma: "rinse_mouth" },
        args: [{ role: "manner", text: "PRN" }, { role: "time", text: "every 6 hours" }]
      }]);
      expect(nextDueDoses(input, query)).toEqual(["2026-10-21T01:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query }).totalUnits).toBe(1);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("rinse mouth as needed every 6 hours");
    }
  });

  it("preserves an uncoded local qualifier and a genuinely omitted medication head", () => {
    for (const input of views("Take 1 tablet now then rinse mouth PRN foxgrass")) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].asNeeded).not.toBe(true);
      for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain("foxgrass");
    }
    for (const input of views("Take 1 tablet now then PRN for pain")) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members.map(m => [m.amounts?.[0]?.quantity?.value, !!m.asNeeded])).toEqual([[1, false], [1, true]]);
      expect(() => calculateTotalUnits({ dosage: input, ...query })).toThrow(expect.objectContaining({ code: "timing-required" }));
    }
  });
});
