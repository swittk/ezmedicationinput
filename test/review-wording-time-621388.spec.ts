import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, AdviceRelation, calculateTotalUnits, formatSig,
  importCanonicalCourse, nextDueDoses, nextDueDosesDetailed, parseSig, projectCanonicalCourse,
  toDosageDetails, toFhirR5Dosages, withPrimitiveTranslation,
  type AdviceFrame, type FhirDosage, type FhirR6DosageInstruction
} from "../src/index";
import { buildInstructionGraphExtension } from "../src/instruction-graph-fhir";
import { resolveBodySitePhrase } from "../src/body-site-grammar";
import { getLocalizedCanonicalPrnReasonText } from "../src/prn";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const query = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 4 };
const wireViews = (row: FhirDosage) => [importCanonicalCourse(fresh([row])), fresh([row]), fresh(toDosageDetails([fresh(row)]))];
const r6Views = (input: FhirR6DosageInstruction) =>
  [importCanonicalCourse(fresh(input)), fresh(toFhirR5Dosages(fresh(input))), fresh(input)];

describe("FULL621388 measured Time and selected wording precedence", () => {
  it.each([
    ["08:00", "at 8 a.m.", "8 a.m."],
    ["08:00", "@ 08:00", "08:00"],
    ["08:00:30", "at 08:00:30", "08:00:30"]
  ] as const)("retains the measured offset before the complete point-time label %s / %s", (normalized, label, anchor) => {
    const time = { role: AdviceArgumentRole.Time, text: normalized, normalized,
      relation: AdviceRelation.Before, quantity: { value: 15, unit: "min" }, i18n: { en: label, th: normalized } };
    const frame: AdviceFrame = { force: AdviceForce.Sequence,
      predicate: { lemma: "call", display: "Call", semanticClass: "counsel" }, span: { start: 0, end: 0 }, sourceText: "",
      args: [{ role: AdviceArgumentRole.Object, text: "the clinic", normalized: "the clinic", i18n: { en: "the clinic", th: "คลินิก" } }, time] };
    const row: FhirDosage = { extension: [buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!] };
    for (const input of wireViews(row)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toBeUndefined(); expect(member.schedule).toBeUndefined();
      expect(member.syntax!.instructionGraph!.actions[0].args[1]).toMatchObject(time);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Call the clinic 15 minutes before " + anchor + (anchor.endsWith(".") ? "" : "."));
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("โทรติดต่อคลินิก15 นาทีก่อน" + normalized + ".");
      expect(nextDueDoses(input, query)).toEqual([]); expect(nextDueDosesDetailed(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" })).toThrow();
      expect(input).toStrictEqual(before);
    }
  });

  it.each(["both eyes", "bilateral eyes"])("keeps a registered Thai nominal's complete English determiner: %s", english => {
    const source = "Apply to ตาคู่", options = { siteCodeMap: {
      "ตาคู่": { text: "ตาคู่", coding: { system: "http://snomed.info/sct", code: "40638003" },
        administrationTargetCount: 2, i18n: { en: english, th: "ตาทั้งสองข้าง" } }
    } };
    const savedOptions = structuredClone(options), selected = resolveBodySitePhrase("ตาคู่", options.siteCodeMap);
    expect(selected?.englishObjectText).toBe(english);
    expect(selected?.coding?.code).toBe("40638003");
    const parsed = parseSig(source, options), saved = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.target?.coding).toContainEqual(expect.objectContaining({ code: "40638003" }));
      expect(member.amounts).toBeUndefined(); expect(member.schedule).toBeUndefined();
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).not.toContain("the " + english);
      expect(en).toMatch(/\b(?:both|bilateral)\s+eyes\b/iu);
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("ตาทั้งสองข้าง");
      expect(course.instruction).toBe(source);
      expect(nextDueDoses(input, query)).toEqual([]); expect(input).toStrictEqual(before);
    }
    expect(options).toStrictEqual(savedOptions); expect(parsed).toStrictEqual(saved);
  });

  it.each([
    ["wound", "Wound itching", undefined, "คันแผล"],
    ["explicit", "Wound itching", "คันแผลตามที่คลินิกระบุ", "คันแผลตามที่คลินิกระบุ"],
    ["fallback", undefined, undefined, "อาการคันตามที่ระบุ"]
  ] as const)("keeps complete selected PRN wording before a broad Coding display: %s", (_id, text, translated, expected) => {
    const reason = { ...(text ? { text } : {}),
      ...(translated ? { _text: withPrimitiveTranslation(undefined, "th", translated) } : {}),
      coding: [{ system: "http://snomed.info/sct", code: "418363000", display: "อาการคันตามที่ระบุ" }] };
    const selectedReason = { ...(text ? { text } : {}), ...(translated ? { i18n: { th: translated } } : {}), coding: reason.coding[0] };
    const selectedBefore = structuredClone(selectedReason);
    expect(getLocalizedCanonicalPrnReasonText(selectedReason, undefined, "th")).toBe(expected);
    expect(selectedReason).toStrictEqual(selectedBefore);
    const row: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], asNeeded: true, asNeededFor: [reason]
    }] }] };
    for (const input of r6Views(row)) {
      const before = structuredClone(input), course = importCanonicalCourse(input), member = course.stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.asNeeded).toBe(true); expect(member.schedule).toBeUndefined();
      for (const style of ["short", "long"] as const)
        expect(formatSig(input, style, { locale: "th", realizationMode: "normalized" })).toContain(expected);
      const projected = projectCanonicalCourse(course).fhirNext.step![0].component[0].asNeededFor![0];
      if (text) expect(projected.text).toBe(text);
      expect(projected.coding![0]).toMatchObject(reason.coding[0]);
      expect(input).toStrictEqual(before);
    }
  });

  it.each([
    ["inherited", { locale: "en", i18n: { inherit: "th" } }, "th"],
    ["explicit", { locale: "th", i18n: { inherit: "en", locale: "en" } }, "en"],
    ["regional", { locale: "th-TH" }, "th"]
  ] as const)("uses the actual short-rendering locale for PRN wording: %s", (_id, options, expectedLocale) => {
    const row: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], asNeeded: true,
      asNeededFor: [{ text: "Pain", _text: withPrimitiveTranslation(withPrimitiveTranslation(undefined, "en", "Pain"), "th", "ปวด"),
        coding: [{ system: "http://snomed.info/sct", code: "22253000", display: "Pain" }] }]
    }] }] };
    const savedOptions = structuredClone(options);
    for (const input of r6Views(row)) {
      const before = structuredClone(input);
      expect(formatSig(input, "short", { ...options, realizationMode: "normalized" }))
        .toBe(formatSig(input, "short", { locale: expectedLocale, realizationMode: "normalized" }));
      expect(formatSig(input, "short", { ...options, realizationMode: "normalized" }))
        .toContain(expectedLocale === "th" ? "ปวด" : "Pain");
      expect(input).toStrictEqual(before);
    }
    expect(options).toStrictEqual(savedOptions);
  });

  it("keeps a complete configured Object ahead of a measured nominal decomposition", () => {
    const source = "Apply the gel to the gums, then rinse 10 mL of water";
    const options = { instructionConceptMap: {
      "10 mL of water": { code: "clinic-water-rinse", role: AdviceArgumentRole.Object, display: "10 mL of water",
        i18n: { en: "10 mL of water", th: "น้ำที่คลินิกจัดให้" } }
    } };
    const optionsBefore = structuredClone(options), parsed = parseSig(source, options), saved = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      const rinse = member.syntax!.instructionGraph!.actions.find(frame => frame.predicate.lemma === "rinse")!;
      expect(rinse.args).toContainEqual(expect.objectContaining({
        role: AdviceArgumentRole.Object, conceptId: "clinic-water-rinse", text: "10 mL of water"
      }));
      expect(rinse.args.some(arg => arg.role === AdviceArgumentRole.Substance)).toBe(false);
      expect(rinse.args).toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Amount, quantity: { value: 10, unit: "mL" } }));
      expect(member.amounts).toBeUndefined();
      expect(rinse.sourceText).toBe("rinse 10 mL of water");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("น้ำที่คลินิกจัดให้");
      const rinseText = formatSig(input, "long", { locale: "th", realizationMode: "normalized" })
        .split(/[.;\n]/u).find(direction => direction.includes("น้ำที่คลินิกจัดให้"));
      expect(rinseText).toBeDefined();
      expect(rinseText?.match(/(?<![\d.])10\s*มิลลิลิตร/gu) ?? []).toHaveLength(1);
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(input).toStrictEqual(before);
    }
    expect(options).toStrictEqual(optionsBefore); expect(parsed).toStrictEqual(saved);
  });
});


describe("FULL621511 supplied complete Time and qualified anchor ownership", () => {
  it.each([
    ["bare", "breakfast", "อาหารเช้า", false],
    ["qualified", "breakfast at home", "อาหารเช้าที่บ้าน", false],
    ["complete-leading", "15 minutes before breakfast", "15 นาทีก่อนอาหารเช้า", true],
    ["complete-following", "breakfast minus 15 minutes", "อาหารเช้าลบ 15 นาที", true]
  ] as const)("keeps the complete supplied Time or composes the proved event anchor: %s", (_id, en, th, complete) => {
    const time = { role: AdviceArgumentRole.Time, text: "breakfast", normalized: "CM",
      relation: AdviceRelation.Before, quantity: { value: 15, unit: "min" }, i18n: { en, th } };
    const frame: AdviceFrame = { force: AdviceForce.Sequence,
      predicate: { lemma: "call", display: "Call", semanticClass: "counsel" },
      span: { start: 0, end: 0 }, sourceText: "", args: [
        { role: AdviceArgumentRole.Object, text: "the clinic", normalized: "the clinic",
          i18n: { en: "the clinic", th: "คลินิก" } }, time
      ] };
    const row: FhirDosage = { extension: [
      buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!
    ] };
    for (const input of wireViews(row)) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const administration = course.stages[0].administrations[0];
      expect(administration.amounts).toBeUndefined(); expect(administration.schedule).toBeUndefined();
      expect(administration.syntax!.instructionGraph!.actions[0].args[1]).toMatchObject(time);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Call the clinic " + (complete ? en : "15 minutes before " + en) + ".");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("โทรติดต่อคลินิก" + (complete ? th : "15 นาทีก่อน" + th) + ".");
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(nextDueDosesDetailed(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
        .toThrow(/prescribed quantity per administration is missing/);
      expect(input).toStrictEqual(before);
    }
  });
});

describe("shared qualified event displacement", () => {
  it.each([
    ["juice-minus", "breakfast with juice minus 15 minutes", "อาหารเช้าพร้อมน้ำผลไม้ ลบ 15 นาที", AdviceRelation.Before, true],
    ["home-minus", "breakfast at home minus 15 minutes", "อาหารเช้าที่บ้าน ลบ 15 นาที", AdviceRelation.Before, true],
    ["juice-plus", "breakfast with juice plus 15 minutes", "อาหารเช้าพร้อมน้ำผลไม้ บวก 15 นาที", AdviceRelation.After, true],
    ["home-later", "breakfast at home 15 minutes later", "15 นาทีหลังอาหารเช้าที่บ้าน", AdviceRelation.After, true],
    ["event-duration", "breakfast with juice for 15 minutes", "อาหารเช้าพร้อมน้ำผลไม้เป็นเวลา 15 นาที", AdviceRelation.Before, false],
    ["juice-volume", "breakfast with 15 mL of juice", "อาหารเช้าพร้อมน้ำผลไม้ 15 mL", AdviceRelation.Before, false]
  ] as const)("retains the complete supplied event displacement without confusing event qualifiers: %s",
  (_id, en, th, relation, complete) => {
    const time = { role: AdviceArgumentRole.Time, text: "breakfast", normalized: "CM",
      relation, quantity: { value: 15, unit: "min" }, i18n: { en, th } };
    const frame: AdviceFrame = { force: AdviceForce.Sequence,
      predicate: { lemma: "call", display: "Call", semanticClass: "counsel" },
      span: { start: 0, end: 0 }, sourceText: "", args: [
        { role: AdviceArgumentRole.Object, text: "the clinic", normalized: "the clinic",
          i18n: { en: "the clinic", th: "คลินิก" } }, time
      ] };
    const row: FhirDosage = { extension: [
      buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!
    ] };
    for (const input of wireViews(row)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toBeUndefined(); expect(member.schedule).toBeUndefined();
      expect(member.syntax!.instructionGraph!.actions[0].args).toMatchObject(frame.args);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Call the clinic " + (complete ? en : "15 minutes before " + en) + ".");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("โทรติดต่อคลินิก" + (complete ? th : "15 นาทีก่อน" + th) + ".");
      expect(nextDueDoses(input, query)).toEqual([]); expect(nextDueDosesDetailed(input, query)).toEqual([]);
      expect(input).toStrictEqual(before);
    }
  });

  it.each([
    ["bare", "Reinsert the ring breakfast with juice minus 15 minutes", AdviceRelation.Before],
    ["matching-before", "Reinsert the ring before breakfast with juice minus 15 minutes", AdviceRelation.Before],
    ["matching-after", "Reinsert the ring after breakfast at home plus 15 minutes", AdviceRelation.After]
  ] as const)("selects the complete relative event Time and its actual governor: %s", (_id, source, relation) => {
    const parsed = parseSig(source, { locale: "en" });
    const native = parsed.meta.canonical.course!;
    for (const input of [native, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const actions = course.stages.flatMap(stage => stage.administrations.flatMap(member =>
        member.syntax?.instructionGraph?.actions ?? []));
      const action = actions.find(frame => frame.predicate.lemma === "reinsert");
      expect(action).toBeDefined();
      const times = action!.args.filter(arg => arg.role === AdviceArgumentRole.Time);
      expect(times).toHaveLength(1);
      expect(times[0]).toMatchObject({ normalized: "CM", relation, quantity: { value: 15, unit: "min" } });
      expect(times[0].text).toBe(source.slice(source.indexOf("breakfast")));
      expect(times[0].span).toEqual({ start: source.indexOf("breakfast"), end: source.length });
      expect(times[0].i18n?.en).toBe(times[0].text);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Reinsert the ring " + times[0].text + ".");
      expect(action!.args.filter(arg => arg.role === AdviceArgumentRole.Duration)).toEqual([]);
      expect(nextDueDoses(input, query)).toEqual([]); expect(nextDueDosesDetailed(input, query)).toEqual([]);
      expect(input).toStrictEqual(before);
    }
    expect(parsed.input).toBe(source);
  });

  it.each(["after", "until"])("retains a different outer governor without inventing a single nested relation: %s", outer => {
    const source = "Reinsert the ring " + outer + " breakfast with juice minus 15 minutes";
    const parsed = parseSig(source, { locale: "en" });
    expect(parsed.input).toBe(source);
    const actions = parsed.meta.canonical.course!.stages.flatMap(stage => stage.administrations.flatMap(member =>
      member.syntax?.instructionGraph?.actions ?? []));
    expect(actions.flatMap(frame => frame.args).some(arg =>
      arg.role === AdviceArgumentRole.Time && arg.normalized === "CM" &&
      arg.relation === AdviceRelation.Before && arg.quantity?.value === 15)).toBe(false);
  });

  it("retains a complete mixed-unit relative source when one Time quantity cannot represent both units", () => {
    const source = "Reinsert the ring breakfast with juice minus 15 minutes to 1 hour";
    const parsed = parseSig(source, { locale: "en" });
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const actions = course.stages.flatMap(stage => stage.administrations.flatMap(member =>
        member.syntax?.instructionGraph?.actions ?? []));
      expect(actions.flatMap(frame => frame.args).some(arg =>
        arg.role === AdviceArgumentRole.Time && arg.normalized === "CM")).toBe(false);
      const mixedTimes = actions.flatMap(frame => frame.args).filter(arg => arg.role === AdviceArgumentRole.Time);
      expect(mixedTimes).not.toHaveLength(0);
      for (const time of mixedTimes) {
        expect(time.text).toContain("15 minutes to 1 hour");
        expect(time.quantity).toBeUndefined();
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(source);
      expect(nextDueDoses(input, query)).toEqual([]); expect(nextDueDosesDetailed(input, query)).toEqual([]);
      expect(input).toStrictEqual(before);
    }
    expect(parsed.input).toBe(source);
  });

});


import { hasUntranslatedText } from "../src/index";

describe("FULL621621 selected Time source completeness", () => {
  it.each([
    ["complete-before", "breakfast at home minus 15 minutes.", AdviceRelation.Before, true],
    ["complete-after", "breakfast with juice plus 15 minutes.", AdviceRelation.After, true],
    ["qualified-anchor", "breakfast at home", AdviceRelation.Before, false],
    ["inherited-qualified-anchor", "breakfast at home", AdviceRelation.Before, false],
    ["stock-anchor", "breakfast", AdviceRelation.Before, false],
    ["quantity-source", "15 minutes", AdviceRelation.Before, false],
    ["quantity-source-period", "15 minutes.", AdviceRelation.Before, false]
  ] as const)("preserves a source-only Time label and its semantic end: %s", (id, label, relation, complete) => {
    const quantitySource = id.startsWith("quantity-source");
    const time = { role: AdviceArgumentRole.Time, text: quantitySource ? label : "breakfast", normalized: "CM",
      ...(id === "inherited-qualified-anchor" ? {} : { relation }),
      quantity: { value: 15, unit: "min" }, ...(quantitySource ? {} : { i18n: { en: label } }) };
    const frame: AdviceFrame = { force: AdviceForce.Sequence,
      ...(id === "inherited-qualified-anchor" ? { relation } : {}),
      predicate: { lemma: "call", display: "Call", semanticClass: "counsel" },
      span: { start: 0, end: 0 }, sourceText: "", args: [
        { role: AdviceArgumentRole.Object, text: "the clinic", normalized: "the clinic",
          i18n: { en: "the clinic", th: "คลินิก" } }, time
      ] };
    const row: FhirDosage = { extension: [
      buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!
    ] };
    for (const input of wireViews(row)) {
      const saved = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax!.instructionGraph!.actions[0].args[1]).toMatchObject(time);
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toBe("Call the clinic " + (complete ? label : "15 minutes before " + (quantitySource ? "breakfast" : label) + "."));
      expect(en.match(/\b15\b/gu)).toHaveLength(1);
      if (complete) {
        expect(th).toContain(label);
        expect(th.match(/\b15\b/gu)).toHaveLength(1);
      } else if (id === "stock-anchor" || quantitySource) {
        expect(th).toContain("15 นาทีก่อนอาหารเช้า");
        expect(th).not.toContain("breakfast");
      } else {
        expect(th).toContain("breakfast at home");
        expect(th).toContain("15 นาที");
        expect(th).toMatch(/15\s*นาที\s*ก่อน\s*breakfast at home/u);
      }
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(hasUntranslatedText(input, "th")).toBe(id !== "stock-anchor" && !quantitySource);
      expect(nextDueDosesDetailed(input, query)).toEqual([]);
      expect(input).toStrictEqual(saved);
    }
  });

  it("retains the complete English-only parsed event in a Thai preview", () => {
    const source = "Reinsert the ring breakfast with juice minus 15 minutes";
    const parsed = parseSig(source, { locale: "en" });
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const saved = structuredClone(input);
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(th).toContain("breakfast with juice minus 15 minutes");
      expect(th.match(/\b15\b/gu)).toHaveLength(1);
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(input).toStrictEqual(saved);
    }
  });
});


describe("FULL621755 complete measured Time labels", () => {
  it.each([
    { id: "duration-only", normalized: "CM", en: "15 minutes", th: "15 นาที",
      quantity: { value: 15, unit: "min" }, expectedEn: "15 minutes before breakfast",
      expectedTh: "15 นาทีก่อนอาหารเช้า" },
    { id: "complete-offset", normalized: "CM", en: "15 minutes before breakfast", th: "15 นาทีก่อนอาหารเช้า",
      quantity: { value: 15, unit: "min" }, expectedEn: "15 minutes before breakfast",
      expectedTh: "15 นาทีก่อนอาหารเช้า" },
    { id: "compact-qualified-range", normalized: "CM", en: "breakfast at home minus 10–15 minutes",
      th: "breakfast at home minus 10–15 minutes", quantity: { range: { low: 10, high: 15 }, unit: "min" },
      expectedEn: "breakfast at home minus 10–15 minutes", expectedTh: "breakfast at home minus 10–15 minutes" },
    { id: "bare-qualified-range", normalized: "CM", en: "breakfast at home", th: "breakfast at home",
      quantity: { range: { low: 10, high: 15 }, unit: "min" } },
    { id: "selected-nonzero-seconds", normalized: "08:00:30", en: "08:00", th: "08:00",
      quantity: { value: 15, unit: "min" }, expectedEn: "15 minutes before 08:00:30",
      expectedTh: "15 นาทีก่อน08:00:30" },
    { id: "selected-meridiem-seconds", normalized: "08:00:30", en: "at 8 a.m.", th: "08:00",
      quantity: { value: 15, unit: "min" }, expectedEn: "15 minutes before 08:00:30",
      expectedTh: "15 นาทีก่อน08:00:30" },
    { id: "selected-compact-meridiem-seconds", normalized: "08:00:30", en: "8am", th: "08:00",
      quantity: { value: 15, unit: "min" }, expectedEn: "15 minutes before 08:00:30",
      expectedTh: "15 นาทีก่อน08:00:30" },
    { id: "selected-hour-unit-seconds", normalized: "08:00:30", en: "08:00", th: "8 นาฬิกา",
      quantity: { value: 15, unit: "min" }, expectedEn: "15 minutes before 08:00:30",
      expectedTh: "15 นาทีก่อน08:00:30" },
    { id: "explicit-dot-clock-seconds", normalized: "08:00:30", en: "08.00:00.5", th: "08.00:00.5",
      quantity: { value: 15, unit: "min" }, expectedEn: "08.00:00.5", expectedTh: "08.00:00.5" }
  ])("retains the complete selected offset and anchor: $id", item => {
    const time = { role: AdviceArgumentRole.Time, text: item.normalized, normalized: item.normalized,
      relation: AdviceRelation.Before, quantity: item.quantity, i18n: { en: item.en, th: item.th } };
    const frame: AdviceFrame = { force: AdviceForce.Sequence,
      predicate: { lemma: "call", display: "Call", semanticClass: "counsel" }, span: { start: 0, end: 0 }, sourceText: "",
      args: [{ role: AdviceArgumentRole.Object, text: "the clinic", normalized: "the clinic",
        i18n: { en: "the clinic", th: "คลินิก" } }, time] };
    const row: FhirDosage = { extension: [
      buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!
    ] };
    const original = structuredClone(row);
    for (const input of wireViews(row)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax!.instructionGraph!.actions[0].args[1]).toMatchObject(time);
      expect(member.amounts).toBeUndefined(); expect(member.schedule).toBeUndefined();
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (item.id === "bare-qualified-range") {
        expect(en).toMatch(/^Call the clinic 10(?:-|–| to )15 minutes before breakfast at home\.$/u);
        expect(th).toMatch(/^โทรติดต่อคลินิก10(?:-|–| ถึง )15\s*นาที\s*ก่อน\s*breakfast at home\.$/u);
      } else {
        expect(en).toBe("Call the clinic " + item.expectedEn + ".");
        expect(th).toBe("โทรติดต่อคลินิก" + item.expectedTh + ".");
      }
      expect(en.match(/\b15\b/gu) ?? []).toHaveLength(item.id === "explicit-dot-clock-seconds" ? 0 : 1);
      expect(th.match(/\b15\b/gu) ?? []).toHaveLength(item.id === "explicit-dot-clock-seconds" ? 0 : 1);
      expect(nextDueDoses(input, query)).toEqual([]); expect(nextDueDosesDetailed(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" })).toThrow();
      expect(input).toStrictEqual(before);
    }
    expect(row).toStrictEqual(original);
  });
});


describe("FULL621755 source-backed mixed-unit Time", () => {
  it.each([
    ["45 minutes to 1 hour before bedtime", AdviceRelation.Before],
    ["45 minutes to 1 hour after breakfast", AdviceRelation.After],
    ["45 minutes to 1 hour before 08:00", AdviceRelation.Before]
  ] as const)("retains the complete unresolved measured Time: %s", (text, relation) => {
    const time = { role: AdviceArgumentRole.Time, text, relation };
    const frame: AdviceFrame = { force: AdviceForce.Sequence,
      predicate: { lemma: "call", display: "Call", semanticClass: "counsel" }, span: { start: 0, end: 0 }, sourceText: "",
      args: [{ role: AdviceArgumentRole.Object, text: "the clinic", i18n: { en: "the clinic", th: "คลินิก" } }, time] };
    const row: FhirDosage = { extension: [
      buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!
    ] };
    for (const input of wireViews(row)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      const selected = member.syntax!.instructionGraph!.actions[0].args[1];
      expect(selected).toMatchObject(time);
      expect(selected.quantity).toBeUndefined(); expect(selected.normalized).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Call the clinic " + text + ".");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("โทรติดต่อคลินิก" + text + ".");
      expect(hasUntranslatedText(input, "th")).toBe(true);
      expect(nextDueDoses(input, query)).toEqual([]); expect(nextDueDosesDetailed(input, query)).toEqual([]);
      expect(input).toStrictEqual(before);
    }
  });
});

import { getMedicationLexerLocalePack, registerMedicationLexerLocalePack, registerMedicationLocaleDetector } from "../src/index";

describe("FULL621954 complete Time and provider displacement ownership", () => {
  it.each([AdviceRelation.Before, AdviceRelation.After])("keeps a duration-only authored Time under %s", relation => {
    const time = { role: AdviceArgumentRole.Time, text: "15 minutes", relation };
    const frame: AdviceFrame = { force: AdviceForce.Sequence,
      predicate: { lemma: "call", display: "Call", semanticClass: "counsel" }, span: { start: 0, end: 0 }, sourceText: "",
      args: [{ role: AdviceArgumentRole.Object, text: "the clinic", i18n: { en: "the clinic", th: "คลินิก" } }, time] };
    const row: FhirDosage = { extension: [
      buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!
    ] };
    for (const input of wireViews(row)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax!.instructionGraph!.actions[0].args[1]).toMatchObject(time);
      expect(member.syntax!.instructionGraph!.actions[0].args[1].quantity).toBeUndefined();
      expect(member.schedule).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Call the clinic " + relation + " 15 minutes.");
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(nextDueDosesDetailed(input, query)).toEqual([]);
      expect(input).toStrictEqual(before);
    }
  });

  it.each([false, true])("retains the fractional clock and measured offset, complete label %s", complete => {
    const point = "08:00:00.5";
    const time = { role: AdviceArgumentRole.Time, text: point, normalized: point,
      relation: AdviceRelation.Before, quantity: { value: 15, unit: "min" },
      i18n: { en: complete ? "15 minutes before " + point : point,
        th: complete ? "15 นาทีก่อน" + point : point } };
    const frame: AdviceFrame = { force: AdviceForce.Sequence,
      predicate: { lemma: "call", display: "Call", semanticClass: "counsel" }, span: { start: 0, end: 0 }, sourceText: "",
      args: [{ role: AdviceArgumentRole.Object, text: "the clinic", i18n: { en: "the clinic", th: "คลินิก" } }, time] };
    const row: FhirDosage = { extension: [
      buildInstructionGraphExtension({ sourceText: "", sourceLocale: "en", actions: [frame] })!
    ] };
    for (const input of wireViews(row)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax!.instructionGraph!.actions[0].args[1]).toMatchObject(time);
      expect(member.schedule).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Call the clinic 15 minutes before " + point + ".");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("โทรติดต่อคลินิก15 นาทีก่อน" + point + ".");
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(nextDueDosesDetailed(input, query)).toEqual([]);
      expect(input).toStrictEqual(before);
    }
  });

  it.each([
    { provider: "declined", operator: "ลบ", relation: AdviceRelation.Before, recognized: false },
    { provider: "declined", operator: "บวก", relation: AdviceRelation.After, recognized: false },
    { provider: "explicit", operator: "clinicminus", relation: AdviceRelation.Before, recognized: true },
    { provider: "explicit", operator: "clinicplus", relation: AdviceRelation.After, recognized: true },
    { provider: "stock", operator: "ลบ", relation: AdviceRelation.Before, recognized: true },
    { provider: "stock", operator: "บวก", relation: AdviceRelation.After, recognized: true }
  ])("keeps $operator recognition with the $provider lexer provider", ({ provider, operator, relation, recognized }) => {
    const english = getMedicationLexerLocalePack("en")!;
    const locale = provider === "stock" ? "th" : "qrelative";
    if (provider !== "stock") registerMedicationLexerLocalePack({ ...english, locale,
      apply: (tokens, input) => english.apply(tokens.map(token =>
        provider === "explicit" && token.original === operator
          ? { ...token, canonical: relation === AdviceRelation.Before ? "minus" : "plus" } : token), input) });
    const source = "Reinsert the ring breakfast with juice " + operator + " 15 minutes";
    // Input detection precedes the formatting-locale fallback. Select the
    // external provider explicitly for these two Thai-surface controls.
    if (provider === "declined") registerMedicationLocaleDetector({
      locale, priority: 200, test: text => text === source
    });
    try {
    const parsed = parseSig(source, { locale }), saved = structuredClone(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const times = course.stages.flatMap(stage => stage.administrations.flatMap(member =>
        member.syntax?.instructionGraph?.actions.flatMap(frame => frame.args.filter(arg =>
          arg.role === AdviceArgumentRole.Time)) ?? []));
      expect(times.some(time => time.normalized === "CM" && time.relation === relation &&
        time.quantity?.value === 15 && time.quantity.unit === "min")).toBe(recognized);
      if (!recognized) expect(times.filter(time =>
        (time.relation === AdviceRelation.Before || time.relation === AdviceRelation.After) &&
        time.quantity !== undefined)).toEqual([]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toContain("breakfast with juice " + operator + " 15 minutes");
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(input).toStrictEqual(before);
    }
    expect(parsed.input).toBe(source);
    expect(parsed).toStrictEqual(saved);
    } finally {
      if (provider === "declined") registerMedicationLocaleDetector({ locale, priority: 200, test: () => false });
    }
  });
});
