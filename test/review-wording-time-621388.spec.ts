import { hasUntranslatedText } from "../src/index";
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
      // The target retains its authored text; the registered Thai
      // translation remains selected even after either FHIR round trip.
      expect(member.target?.text).toBe("ตาคู่");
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
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(source);
      expect(nextDueDoses(input, query)).toEqual([]); expect(nextDueDosesDetailed(input, query)).toEqual([]);
      expect(input).toStrictEqual(before);
    }
    expect(parsed.input).toBe(source);
  });

});

// Exact current 032 qualified-Time follow-through controls (4c5b4ae3).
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
