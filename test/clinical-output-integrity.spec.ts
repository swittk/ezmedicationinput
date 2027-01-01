import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, EventTiming, compareDosages, combineMultilingualDosages, FhirPeriodUnit, formatSig,
  getInstructionActionLocaleAdapter, registerInstructionActionLocaleAdapter,
  hasUntranslatedText, importCanonicalCourse, parseSig, parseSigAsync, projectCanonicalCourse, setDosageCondition, withPrimitiveTranslation,
  nextDueDoses, calculateTotalUnits, toFhirR5Dosages,
  type FhirDosage, type FhirR6DosageInstruction, type MultilingualDosageInput
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const tablet = (): FhirDosage => ({ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
  timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } } });
function views(source: MultilingualDosageInput) {
  const native = importCanonicalCourse(source), wire = projectCanonicalCourse(native);
  return [native, fresh(wire.fhir), fresh(wire.fhirNext)];
}
function parseExportViews(parsed: ReturnType<typeof parseSig>) {
  return [importCanonicalCourse(parsed), fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)];
}
const reason = (text: string): FhirDosage => ({ ...tablet(), asNeeded: true,
  asNeededFor: [{ text, coding: [{ system: "http://snomed.info/sct", code: "418363000:363698007=82169009" }] }] });

describe("clinical output meaning and wording", () => {
  it.each(["mm[Hg]", "mmHg", "custom pressure unit"])("audits the emitted measurement unit %s", unit => {
    const native = importCanonicalCourse(tablet());
    native.stages[0].administrations[0].predicate = {
      kind: "measurement", name: "sbp", operation: "lt", value: 100, unit, text: "sbp < 100 " + unit
    };
    for (const input of views(native)) {
      const saved = JSON.stringify(input);
      expect(importCanonicalCourse(input).stages[0].administrations[0].predicate)
        .toMatchObject({ kind: "measurement", name: "sbp", operation: "lt", value: 100, unit });
      for (const locale of ["en", "th"]) {
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain("100 " + unit);
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" }))
          .toMatch(new RegExp("(?:<|less than|below|ต่ำกว่า|น้อยกว่า)\\s*100\\s+" +
            unit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "iu"));
        expect(hasUntranslatedText(input, locale)).toBe(unit === "custom pressure unit");
      }
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it.each([["spray", "พ่น"], ["dose", "ครั้ง"]])("retains the unscoped %s limit unit", (unit, label) => {
    const source: FhirDosage = { ...tablet(), maxDosePerPeriod: [
      { numerator: { value: 8, unit }, denominator: { value: 1, unit: "d" } }
    ] };
    for (const input of views(source)) {
      const saved = JSON.stringify(input);
      expect(importCanonicalCourse(input).stages[0].administrations[0].limits)
        .toEqual(expect.arrayContaining([expect.objectContaining({ amount: expect.objectContaining({ value: 8, unit }) })]));
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("8 " + label);
      expect(importCanonicalCourse(input).stages[0].administrations[0].limits)
        .toEqual(expect.arrayContaining([expect.objectContaining({
          scope: "period", amount: expect.objectContaining({ value: 8, unit }),
          period: expect.objectContaining({ value: 1, unit: "d" })
        })]));
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toContain("สูงสุด 8 " + label + "ต่อ 1 วัน");
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it.each(["Rinse 5 mL saline", "Rinse 5 mL"])("renders one selected amount in %s", text => {
    function expectSingleRinse(rendered: string) {
      // There are no other numbers in these simple, unscheduled instructions.
      expect(rendered.match(/[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)/gu)).toStrictEqual(["5"]);
      expect(rendered).toMatch(/5\s*(?:mL\b|มิลลิลิตร|มล\.)/iu);
    }
    for (const input of views(parseSig(text))) {
      const saved = JSON.stringify(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      const action = member.syntax?.instructionGraph?.actions.find(frame => frame.predicate.lemma === "rinse");
      expect(action?.args.find(arg => arg.role === AdviceArgumentRole.Amount))
        .toMatchObject({ quantity: { value: 5, unit: "mL" }, span: { start: 6, end: 10 } });
      if (text.endsWith("saline")) expect(action?.args.find(arg => arg.role === AdviceArgumentRole.Object)?.text)
        .toBe("5 mL saline");
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toContain(text);
      expectSingleRinse(en);
      const [current, ...originals] = th.split("; ข้อความเดิม: ");
      expectSingleRinse(current);
      if (originals.length) expect(originals).toStrictEqual([text + "."]);
      expect(JSON.stringify(input)).toBe(saved);
    }
    // parseSig exports carry their selected source proof. Explicitly reprojecting
    // an imported course above is a separate contract that can retain original text.
    for (const input of parseExportViews(parseSig(text))) {
      const saved = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      const graph = member.syntax!.instructionGraph!;
      expect(graph.sourceText).toBe(text);
      expect(graph.actions.find(frame => frame.predicate.lemma === "rinse")?.args
        .find(arg => arg.role === AdviceArgumentRole.Amount))
        .toMatchObject({ quantity: { value: 5, unit: "mL" }, span: { start: 6, end: 10 } });
      for (const style of ["short", "long"] as const) for (const locale of ["en", "th"]) {
        const rendered = formatSig(input, style, { locale, realizationMode: "normalized" });
        // Unknown saline can retain its authored unit without repeating the amount.
        expectSingleRinse(rendered);
        if (style === "long" && text.endsWith("saline")) expect(rendered).toContain("saline");
      }
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("retains a configured rinse nominal beside its selected amount", () => {
    const native = importCanonicalCourse(parseSig("Rinse 5 mL saline"));
    const object = native.stages[0].administrations[0].syntax!.instructionGraph!.actions[0].args
      .find(arg => arg.role === AdviceArgumentRole.Object)!;
    object.i18n = { en: "Clinic rinse solution", th: "น้ำยาล้างของคลินิก" };
    for (const input of views(native)) {
      const saved = JSON.stringify(input);
      expect(importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0].quantity)
        .toMatchObject({ value: 5, unit: "mL" });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain(object.i18n[locale]);
        expect(text).toContain(locale === "en" ? "5 mL" : "5 มิลลิลิตร");
      }
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("keeps differently qualified registered symptoms distinct despite the same broad coding", () => {
    const wound = views(reason("wound itching at left knee")), itch = views(reason("itching at left knee"));
    for (let index = 0; index < wound.length; index++) {
      const left = wound[index], right = itch[index], saved = JSON.stringify([left, right]);
      expect(compareDosages(left, right).status).toBe("different");
      const combined = combineMultilingualDosages({ en: left, th: right });
      expect(combined.ok).toBe(false);
      if (!combined.ok) expect(combined.conflicts.some(conflict => conflict.reason === "different-meaning")).toBe(true);
      expect(formatSig(left, "long", { locale: "en" })).toContain("wound itching at left knee");
      expect(formatSig(right, "long", { locale: "en" })).toContain("itching at left knee");
      expect(formatSig(right, "long", { locale: "en" })).not.toContain("wound");
      expect(JSON.stringify([left, right])).toBe(saved);
    }
  });

  it.each(["itch at left knee", "คันที่เข่าซ้าย"])("retains equivalence for the registered symptom alias %s", text => {
    const left = views(reason("itching at left knee")), right = views(reason(text));
    for (let index = 0; index < left.length; index++) expect(compareDosages(left[index], right[index]).status).toBe("equivalent");
  });

  it.each(["rateQuantity", "rateRange", "rateRatio"] as const)("audits verbatim units in %s", kind => {
    for (const unit of ["milliliters", "mL"]) {
      const q = { value: 100, unit };
      const value = kind === "rateQuantity" ? q : kind === "rateRange" ? { low: q, high: { value: 150, unit } }
        : { numerator: q, denominator: { value: 1, unit: "h" } };
      const source: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 500, unit: "mg" }, [kind]: value }] };
      for (const input of views(source)) {
        const saved = JSON.stringify(input), amount = importCanonicalCourse(input).stages[0].administrations[0].amounts?.[0];
        expect(kind === "rateQuantity" ? amount?.rate : kind === "rateRange" ? amount?.rateRange?.low : amount?.rateRatio?.numerator)
          .toMatchObject(q);
        if (kind === "rateRatio")
          expect.soft(amount?.rateRatio?.denominator).toMatchObject({ value: 1, unit: "h" });
        if (kind === "rateRange") {
          expect(amount?.rateRange?.low).toMatchObject({ value: 100, unit });
          expect(amount?.rateRange?.high).toMatchObject({ value: 150, unit });
        }
        for (const locale of ["en", "th"]) {
          const ratePreview = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(ratePreview).toContain(unit);
          // Anchor the whole numerator at the start of the rate value, including any sign or grouping.
          if (kind === "rateQuantity")
            expect(ratePreview).toMatch(new RegExp(":\\s*100\\s*" + unit + "(?=\\s*(?:[.;]|$))", "u"));
          if (kind === "rateRatio")
            expect.soft(ratePreview)
              .toMatch(new RegExp(":\\s*100\\s+" + unit + "\\s*/\\s*1\\s*(?:h(?:ours?)?|ชั่วโมง)(?![A-Za-z])", "u"));
          if (kind === "rateRange")
            expect(ratePreview).toMatch(unit === "mL"
              ? /:\s*100–150 mL\b/u : /:\s*100–150 milliliters\b/u);
          expect(hasUntranslatedText(input, locale)).toBe(locale === "th" && unit === "milliliters");
        }
        expect(JSON.stringify(input)).toBe(saved);
      }
    }
  });
});

describe("independent wording coverage", () => {
  it("keeps a located PRN restriction distinct without separating ordinary symptom aliases", () => {
    const restricted = views(reason("itching at left knee only"));
    const plain = views(reason("itching at left knee"));
    const alias = views(reason("itch at left knee"));
    for (let index = 0; index < restricted.length; index++) {
      const inputs = [restricted[index], plain[index], alias[index]], saved = JSON.stringify(inputs);
      expect(compareDosages(inputs[0], inputs[1]).status).toBe("different");
      expect(combineMultilingualDosages({ en: inputs[0], th: inputs[1] }).ok).toBe(false);
      expect(compareDosages(inputs[1], inputs[2]).status).toBe("equivalent");
      expect(combineMultilingualDosages({ en: inputs[1], th: inputs[2] }).ok).toBe(true);
      for (const style of ["short", "long"] as const) {
        expect(formatSig(inputs[0], style, { locale: "en", realizationMode: "normalized" })).toContain("left knee only");
        expect(formatSig(inputs[0], style, { locale: "th", realizationMode: "normalized" })).toContain("เข่าซ้ายเท่านั้น");
        expect(formatSig(inputs[1], style, { locale: "en", realizationMode: "normalized" })).not.toContain("only");
        expect(hasUntranslatedText(inputs[0], "th")).toBe(false);
      }
      expect(JSON.stringify(inputs)).toBe(saved);
    }
  });

  it.each([
    { label: "unknown display", coding: { system: "urn:clinic:reason", code: "local-pain", display: "เจ็บจี๊ดบริเวณแผล" }, expected: true },
    { label: "code only", coding: { system: "urn:clinic:reason", code: "local-pain" }, expected: false },
    { label: "registered pain", coding: { system: "http://snomed.info/sct", code: "22253000", display: "Pain" }, expected: false },
    { label: "supplied display translation", coding: { system: "urn:clinic:reason", code: "local-pain", display: "เจ็บจี๊ดบริเวณแผล",
      _display: withPrimitiveTranslation(undefined, "en", "stinging at the wound") }, expected: false }
  ])("audits the actual PRN wording of $label", ({ coding, expected }) => {
    const source: FhirDosage = { ...tablet(), asNeeded: true, asNeededFor: [{ coding: [coding] }] };
    for (const input of views(source)) {
      const saved = JSON.stringify(input);
      expect(hasUntranslatedText(input, "en")).toBe(expected);
      if (expected) expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(coding.display);
      if (coding._display) expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("stinging at the wound");
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("recognizes the emitted English temperature name without accepting an unknown name or unit", () => {
    for (const [name, unit, untranslated] of [
      ["temperature", "C", false], ["clinic measurement", "C", true], ["temperature", "clinic degrees", true]
    ] as const) {
      const source = tablet();
      setDosageCondition(source, { kind: "measurement", name, operation: "gt", value: 38, unit, text: name + " > 38 " + unit });
      for (const input of views(source)) {
        const saved = JSON.stringify(input);
        expect(hasUntranslatedText(input, "en")).toBe(untranslated);
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(name + " > 38 " + unit);
        expect(importCanonicalCourse(input).stages[0].administrations[0].predicate)
          .toMatchObject({ kind: "measurement", name, operation: "gt", value: 38, unit });
        expect(JSON.stringify(input)).toBe(saved);
      }
    }
  });

  it.each(["start", "end"] as const)("renders the supplied complete %s boundary translation", kind => {
    const text = kind === "start" ? "At your next appointment" : "Until your next appointment";
    const translated = kind === "start" ? "เมื่อถึงนัดครั้งถัดไปของคุณ" : "จนถึงนัดครั้งถัดไปของคุณ";
    const boundary = { text, _text: withPrimitiveTranslation(undefined, "th", translated) };
    const source: FhirR6DosageInstruction = { step: [{ [kind]: boundary, component: [tablet()] }] };
    const original = JSON.stringify(source);
    for (const input of views(source)) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages[0][kind]?.description).toBe(text);
      expect(course.stages[0][kind]?.provenance?._text).toEqual(boundary._text);
      for (const style of ["short", "long"] as const) {
        const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
        expect(th.split(translated)).toHaveLength(2);
        expect(th).not.toContain(text);
        expect(th).not.toMatch(/จนถึงจนถึง|ตั้งแต่เมื่อถึง/u);
        const en = formatSig(input, style, { locale: "en", realizationMode: "normalized" });
        expect(en.split(kind === "start" ? text : "until your next appointment")).toHaveLength(2);
        expect(en).not.toMatch(/until until|from at/iu);
      }
      expect(hasUntranslatedText(input, "th")).toBe(false);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(source)).toBe(original);
  });

  it.each([false, true])("uses the exact requested site-reference locale with concept fallback %s", withConcept => {
    const reference = { reference: "BodyStructure/forearm", display: "Left forearm at the blue mark",
      _display: withPrimitiveTranslation(withPrimitiveTranslation(undefined, "en", "Left forearm"),
        "en-GB", "Left forearm beside the blue mark") };
    const source: FhirR6DosageInstruction = { step: [{ component: [{ ...tablet(),
      site: { ...(withConcept ? { concept: {} } : {}), reference } }] }] };
    const original = JSON.stringify(source);
    for (const input of views(source)) {
      const saved = JSON.stringify(input);
      expect(importCanonicalCourse(input).stages[0].administrations[0].siteReference).toEqual(reference);
      for (const style of ["short", "long"] as const) {
        const text = formatSig(input, style, { i18n: { locale: "en-GB" }, realizationMode: "normalized" });
        expect(text).toContain("Left forearm beside the blue mark");
        expect(text).not.toContain(reference.display);
        expect(formatSig(input, style, { locale: "en", realizationMode: "normalized" })).toMatch(/left forearm/i);
        const baseEnglish = formatSig(input, style, { locale: "en", realizationMode: "normalized" });
        expect(baseEnglish.toLowerCase()).toContain("left forearm");
        expect(baseEnglish.toLowerCase()).not.toContain("left forearm beside the blue mark");
        expect(baseEnglish.toLowerCase()).not.toContain(reference.display.toLowerCase());
      }
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(source)).toBe(original);
  });

  it("renders a site-reference translation without a display scalar", () => {
    const reference = { reference: "BodyStructure/forearm",
      _display: withPrimitiveTranslation(undefined, "th", "ท่อนแขนซ้ายตรงจุดสีฟ้า") };
    const source: FhirR6DosageInstruction = { step: [{ component: [{ ...tablet(), site: { reference } }] }] };
    const original = JSON.stringify(source);
    for (const input of views(source)) {
      const saved = JSON.stringify(input);
      expect(importCanonicalCourse(input).stages[0].administrations[0].siteReference).toEqual(reference);
      for (const style of ["short", "long"] as const)
        expect(formatSig(input, style, { locale: "th", realizationMode: "normalized" }))
          .toContain("ท่อนแขนซ้ายตรงจุดสีฟ้า");
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(source)).toBe(original);
  });

  it.each([
    { name: "base and regional", labels: { th: "มีผื่นทั่วไป", "th-TH": "มีผื่นเฉพาะคลินิก" }, expected: "มีผื่นเฉพาะคลินิก" },
    { name: "regional only", labels: { "th-TH": "มีผื่นเฉพาะคลินิก" }, expected: "มีผื่นเฉพาะคลินิก" },
    { name: "base only", labels: { th: "มีผื่นทั่วไป" }, expected: "มีผื่นทั่วไป" }
  ])("uses the requested regional coded-condition wording with $name labels", fixture => {
    const row = tablet();
    setDosageCondition(row, { kind: "state", name: "rash", text: "rash", expected: true,
      wording: { role: AdviceArgumentRole.Condition, text: "rash", normalized: "Rash",
        coding: { system: "http://snomed.info/sct", code: "271807003", display: "Eruption of skin" },
        i18n: fixture.labels } });
    const original = JSON.stringify(row);
    for (const input of views(row)) {
      const saved = JSON.stringify(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.predicate).toMatchObject({ kind: "state", name: "rash", expected: true,
        wording: { i18n: fixture.labels } });
      for (const style of ["short", "long"] as const) {
        const text = formatSig(input, style, { locale: "th-TH", realizationMode: "normalized" });
        expect(text).toContain("เฉพาะเมื่อ" + fixture.expected);
        if (fixture.name === "base and regional") expect(text).not.toContain("มีผื่นทั่วไป");
      }
      const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC", limit: 2, frequencyDefaults: { byFrequency: { "freq:1/d": ["09:00"] } } };
      for (const eligible of [true, false]) {
        expect(nextDueDoses(input, { ...query, evaluateCondition: () => eligible }))
          .toEqual(eligible ? ["2027-01-01T09:00:00+00:00", "2027-01-02T09:00:00+00:00"] : []);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d",
          evaluateCondition: () => eligible })).toMatchObject({ totalUnits: eligible ? 2 : 0, unit: "tab" });
      }
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(row)).toBe(original);
  });

  it("renders the supplied site reference translation while preserving its original display", () => {
    const reference = { reference: "BodyStructure/forearm", display: "Left forearm at the blue mark",
      _display: withPrimitiveTranslation(undefined, "th", "ท่อนแขนซ้ายตรงจุดสีฟ้า") };
    const source: FhirR6DosageInstruction = { step: [{ component: [{ ...tablet(), site: { reference } }] }] };
    const original = JSON.stringify(source);
    for (const input of views(source)) {
      const saved = JSON.stringify(input);
      expect(importCanonicalCourse(input).stages[0].administrations[0].siteReference).toEqual(reference);
      for (const style of ["short", "long"] as const) {
        const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
        expect(th).toContain("ท่อนแขนซ้ายตรงจุดสีฟ้า");
        expect(th).not.toContain(reference.display);
        expect(formatSig(input, style, { locale: "en", realizationMode: "normalized" })).toContain(reference.display);
      }
      expect(hasUntranslatedText(input, "th")).toBe(false);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(source)).toBe(original);
  });
});

describe("selected accompaniment and directive scope", () => {
  it.each(["Rinse with 10 mL of saline twice daily", "Rinse 10 mL of saline twice daily"])(
    "keeps the measured rinse dose and cadence: %s", source => {
      for (const input of parseExportViews(parseSig(source))) {
        const before = JSON.stringify(input);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        const rinse = member.syntax!.instructionGraph!.actions.find(frame => frame.predicate.lemma === "rinse")!;
        expect(rinse.args.find(arg => arg.role === AdviceArgumentRole.Amount)?.quantity)
          .toMatchObject({ value: 10, unit: "mL" });
        if (source.includes("with")) expect(rinse.args.find(arg => arg.relation === "with")?.quantity)
          .toMatchObject({ value: 10, unit: "mL" });
        const options = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
        expect(nextDueDoses(input, options)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T20:00:00+00:00"]);
        expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 40, unit: "mL", quantityKind: "scheduled" });
        for (const locale of ["en", "th"]) {
          const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
          expect(text.match(/(?<![\d.])10\s*(?:mL|มิลลิลิตร)/gi)).toHaveLength(1);
          const volumes = text.match(/[+-]?\d+(?:\.\d+)?\s*(?:mL|มิลลิลิตร)/gi) ?? [];
          expect(volumes.map(value => parseFloat(value))).toStrictEqual([10]);
          expect(text).toContain(locale === "en" ? "twice daily" : "วันละ 2 ครั้ง");
        expect(text).toMatch(locale === "en" ? /saline/i : /saline|น้ำเกลือ/u);
        }
        expect(member.syntax!.instructionGraph!.sourceText).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
    });

  it.each(["Do not pulverize or immediately chew the tablet", "Do not pulverize or chew the tablet"])(
    "keeps an unresolved prohibition over its bare continuation: %s", source => {
      for (const input of parseExportViews(parseSig(source))) {
        const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.syntax!.instructionGraph!.actions.some(frame =>
          frame.predicate.lemma === "chew" && frame.polarity !== "negate")).toBe(false);
        expect(member.schedule?.recurrence?.anchors).toBeUndefined();
        expect(nextDueDoses(input, { from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 1 })).toEqual([]);
        for (const locale of ["en", "th"])
          expect(formatSig(input, "long", { locale, realizationMode: "normalized" })).toContain(source);
        expect(member.syntax!.instructionGraph!.sourceText).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
    });

  it("keeps a separately licensed modifier command independent of an opaque prohibition", () => {
    const source = "Do not pulverize or please immediately chew the tablet";
    for (const input of parseExportViews(parseSig(source))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      const chew = member.syntax!.instructionGraph!.actions.find(frame => frame.predicate.lemma === "chew")!;
      expect(chew.polarity).not.toBe("negate");
      expect(chew.args.find(arg => arg.conceptId === "immediacy")?.role).toBe(AdviceArgumentRole.Time);
      expect(formatSig(input, "long", { locale: "en" })).toContain("Do not pulverize");
      expect(member.syntax!.instructionGraph!.sourceText).toBe(source);
    }
  });

  it("keeps the Thai oral prohibition distinct from generic withholding", () => {
    for (const source of ["งดรับประทานยา", "Do not take by mouth"]) {
      for (const input of parseExportViews(parseSig(source))) {
        const before = JSON.stringify(input), member = importCanonicalCourse(input).stages[0].administrations[0];
        const actions = member.syntax!.instructionGraph!.actions;
        expect(actions).toEqual(expect.arrayContaining([expect.objectContaining({
          predicate: expect.objectContaining({ lemma: "take" }), polarity: "negate"
        })]));
        expect(actions.some(frame => frame.predicate.lemma === "take" && frame.polarity !== "negate")).toBe(false);
        expect(actions.some(frame => frame.predicate.lemma === "withhold-administration")).toBe(false);
        const english = formatSig(input, "long", { locale: "en" });
        expect(english).toMatch(/\bdo not take\b[^.;]*\b(?:by mouth|orally)\b/iu);
        if (source === "Do not take by mouth") expect(english).toContain("Do not take by mouth");
        expect(formatSig(input, "long", { locale: "th" })).toMatch(/(?:ห้าม|งด)รับประทาน/);
        expect(member.syntax!.instructionGraph!.sourceText).toBe(source);
        expect(JSON.stringify(input)).toBe(before);
      }
    }
    for (const input of parseExportViews(parseSig("งดยา"))) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.syntax!.instructionGraph!.actions[0].predicate.lemma).toBe("withhold-administration");
      expect(member.route).toBeUndefined();
      expect(formatSig(input, "long", { locale: "en" })).toBe("Withhold administration.");
    }
  });
});

describe("FULL621260 complete public PRN wording and translation scope", () => {
  it.each([
    ["คันแผล", "wound itching", "คันแผล"],
    ["คัน", "itching", "คัน"],
    [undefined, "itching", "คัน"]
  ] as const)("retains the complete independent indication for %s", (text, english, thai) => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      route: { coding: [{ system: "http://snomed.info/sct", code: "26643006" }] }, asNeeded: true,
      asNeededFor: [{ ...(text ? { text } : {}), coding: [{
        system: "http://snomed.info/sct", code: "418363000", display: "Itching of skin"
      }] }] };
    const saved = structuredClone(row);
    for (const input of [fresh(row), ...views(row)]) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
      expect(member.asNeeded).toBe(true);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Take 1 tablet orally as needed for " + english + ".");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
        .toBe("รับประทานครั้งละ 1 เม็ด ใช้เมื่อ" + thai + ".");
      const emitted = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0].asNeededFor![0];
      expect(emitted.text).toBe(text);
      expect(emitted.coding![0]).toMatchObject({
        system: "http://snomed.info/sct", code: "418363000", display: "Itching of skin"
      });
      expect(input).toEqual(before);
    }
    expect(row).toEqual(saved);
  });

  it.each(["itch", "itching"])("keeps inferred %s focus translations off the complete finding Coding", async wording => {
    const source = "Apply 1 g to left eyebrow prn " + wording;
    for (const parse of [parseSig, parseSigAsync]) {
      const parsed = await parse(source), saved = structuredClone(parsed);
      if (wording === "itching")
        expect(parsed.meta.canonical.clauses[0].prn?.reasons?.[0].i18n).toMatchObject({ en: "itching", th: "คัน" });
      for (const input of parseExportViews(parsed)) {
        const before = structuredClone(input), course = importCanonicalCourse(input);
        const member = course.stages[0].administrations[0], coding = member.syntax?.prn?.reason?.coding;
        expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "g" } }]);
        expect(coding).toMatchObject({
          system: "http://snomed.info/sct", code: "418363000:363698007=722011002"
        });
        expect(coding?.i18n).toBeUndefined();
        const wire = projectCanonicalCourse(course);
        for (const reason of [wire.fhir[0].asNeededFor![0], wire.fhirNext.step[0].component[0].asNeededFor![0]]) {
          expect(reason.coding![0].code).toBe("418363000:363698007=722011002");
          expect(reason.coding![0]._display).toBeUndefined();
        }
        expect(formatSig(input, "short", { locale: "en", realizationMode: "normalized" })).toContain("left eyebrow");
        const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(thai).toContain("คัน");
        expect(thai).toMatch(/\bleft eyebrow\b|คิ้ว(?:ข้าง)?ซ้าย/iu);
        expect(course.instruction).toBe(source);
        expect(input).toEqual(before);
      }
      expect(parsed).toEqual(saved);
    }
  });
});


describe("FULL625273 rinse nominal and elapsed duration", () => {
  it("B17 retains one measured rinse nominal before its duration", () => {
    const source = "Rinse 5 mL saline for 30 seconds";
    const parsed = parseSig(source), original = structuredClone(parsed);
    for (const input of parseExportViews(parsed)) {
      const before = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 5, unit: "mL" });
      const action = member.syntax!.instructionGraph!.actions.find(frame => frame.predicate.lemma === "rinse")!;
      expect(action).toBeDefined();
      expect(action.args.find(argument => argument.role === AdviceArgumentRole.Amount))
        .toMatchObject({ quantity: { value: 5, unit: "mL" }, span: { start: 6, end: 10 } });
      expect(action.args.find(argument => argument.role === AdviceArgumentRole.Object))
        .toMatchObject({ text: "5 mL saline", quantity: { value: 5, unit: "mL" }, span: { start: 6, end: 17 } });
      expect(action.args.find(argument => argument.role === AdviceArgumentRole.Duration))
        .toMatchObject({ quantity: { value: 30, unit: "s" } });
      for (const style of ["short", "long"] as const) for (const locale of ["en", "th"] as const) {
        const text = formatSig(input, style, { locale, realizationMode: "normalized" });
        expect(text.match(/(?<![\d.])5\s*(?:mL|มิลลิลิตร|มล\.)/giu)).toHaveLength(1);
        expect([...text.matchAll(/(?<![\d.])(-?\d+(?:\.\d+)?)\s*(?:mL|มิลลิลิตร|มล\.)/giu)]
          .map(match => Number(match[1]))).toEqual([5]);
        if (style === "long") {
          expect(text).toMatch(locale === "en" ? /^Rinse\s+5\s*mL\b/iu : /^ล้าง\s*5\s*มิลลิลิตร/u);
          expect(text).toContain("saline");
          expect(text).toMatch(locale === "en" ? /(?<![\d.])30\s+seconds/iu : /(?<![\d.])30\s*วินาที/u);
        }
      }
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(original);
  });
});

describe("FULL6252731992 complete pressure observation wording", () => {
  it.each(["mm[Hg]", "mmHg", "custom pressure unit"])("B06 names the systolic observation with the complete %s comparison", unit => {
    const native = importCanonicalCourse(tablet());
    native.stages[0].administrations[0].predicate = {
      kind: "measurement", name: "sbp", operation: "lt", value: 100, unit, text: "sbp < 100 " + unit
    };
    const savedNative = structuredClone(native);
    for (const input of views(native)) {
      const before = structuredClone(input), course = importCanonicalCourse(input), beforeCourse = structuredClone(course);
      expect(course.stages[0].administrations[0].predicate).toMatchObject({
        kind: "measurement", name: "sbp", operation: "lt", value: 100, unit
      });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain((locale === "th" ? "เฉพาะเมื่อ " : "only if ") + "SBP < 100 " + unit);
        expect(text).not.toContain("DBP < 100 " + unit);
        expect(hasUntranslatedText(input, locale)).toBe(unit === "custom pressure unit");
      }
      expect(input).toStrictEqual(before);
      expect(course).toStrictEqual(beforeCourse);
    }
    expect(native).toStrictEqual(savedNative);
  });
});


function release815MorningInputs(clock = false, offset?: number, qualified = false): MultilingualDosageInput[] {
  const dosage = {
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: {
      frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, when: [EventTiming.Morning],
      ...(clock ? { timeOfDay: ["08:00:00"] } : {}), ...(offset === undefined ? {} : { offset })
    } },
    additionalInstruction: [{
      coding: [{ system: "http://snomed.info/sct", code: "73775008", display: "Morning" }],
      ...(qualified ? { text: "Morning after checking blood pressure" } : {})
    }]
  };
  const r5: FhirDosage[] = [dosage];
  const r6: FhirR6DosageInstruction = { step: [{ component: [fresh(dosage)] }] };
  return [importCanonicalCourse(r5), fresh(r5), r6];
}

describe("FULL6258152420 typed temporal qualifier ownership", () => {
  it("renders the shared Morning position once with and without an explicit clock", () => {
    for (const clock of [false, true]) for (const input of release815MorningInputs(clock)) {
      const before = structuredClone(input);
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toBe(clock
        ? "Use 1 tablet once daily in the morning at 8:00 am."
        : "Use 1 tablet once daily in the morning.");
      const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence?.anchors).toEqual([EventTiming.Morning]);
      expect(recurrence?.clocks).toEqual(clock ? ["08:00:00"] : undefined);
      expect(input).toStrictEqual(before);
    }
  });

  it("retains a shifted position and complete independently qualified Morning wording", () => {
    for (const input of release815MorningInputs(false, 30)) {
      const before = structuredClone(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Use 1 tablet once daily 30 minutes after the scheduled morning time and in the morning.");
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.offset).toBe(30);
      expect(input).toStrictEqual(before);
    }
    for (const input of release815MorningInputs(false, undefined, true)) {
      const before = structuredClone(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toBe("Use 1 tablet once daily in the morning. Morning after checking blood pressure.");
      expect(input).toStrictEqual(before);
    }
  });

  it("preserves the selected temporal provider and complete formatter callback return", () => {
    const stock = getInstructionActionLocaleAdapter("en");
    const calls: Array<{ args: unknown[]; receiver: unknown }> = [];
    const providerText = "Clinic-selected complete morning wording";
    registerInstructionActionLocaleAdapter({ ...stock, directTime(...args) {
      calls.push({ args, receiver: this });
      return providerText;
    } });
    try {
      const selected = getInstructionActionLocaleAdapter("en");
      for (const input of release815MorningInputs()) {
        const before = structuredClone(input), firstCall = calls.length;
        const expectedDefault = "Use 1 tablet once daily " + providerText + ".";
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(expectedDefault);
        expect(calls.length - firstCall).toBe(1);
        const call = calls[firstCall];
        expect(call.receiver).toBe(selected);
        expect(call.args).toHaveLength(4);
        expect(call.args[0]).toBe("the morning");
        expect(call.args[1]).toMatchObject({ role: AdviceArgumentRole.Time, conceptId: "morning" });
        expect(call.args[2]).toBeUndefined();
        expect(call.args[3]).toBe("en");
        for (const returned of ["", "Clinic-selected complete instruction."]) {
          let callbackCalls = 0;
          const actual = formatSig(input, "long", { locale: "en", realizationMode: "normalized",
            i18n: { formatLong(context) {
              callbackCalls++;
              const clause = context.clause, snapshot = structuredClone(clause);
              expect(context.defaultText).toBe(expectedDefault);
              expect(context.formatDefault("long")).toBe(expectedDefault);
              expect(context.clause).toBe(clause);
              expect(clause).toStrictEqual(snapshot);
              return returned;
            } }
          });
          expect(callbackCalls).toBe(1);
          expect(actual).toBe(returned);
        }
        expect(input).toStrictEqual(before);
      }
    } finally {
      registerInstructionActionLocaleAdapter(stock);
    }
    expect(getInstructionActionLocaleAdapter("en")).toStrictEqual(stock);
  });
});

import * as Release626717 from "../src/index";

type Release626717Input = Parameters<typeof Release626717.formatSig>[0];
type Release626717Fixture = {
  id: string;
  finding: string;
  r5?: Release626717.FhirDosage[];
  r6?: Release626717.FhirR6DosageInstruction;
  source?: string;
  parseOptions?: Parameters<typeof Release626717.parseSig>[1];
  formatOptions?: Release626717.FormatOptions;
  callbackDefaults?: boolean;
  callbackOptions?: Release626717.FormatOptions;
  queryOptions?: Parameters<typeof Release626717.nextDueDoses>[1];
  prnPair?: {
    r5: Release626717.FhirDosage[];
    r6: Release626717.FhirR6DosageInstruction;
    options?: Parameters<typeof Release626717.compareDosages>[2];
  };
  expected: Record<string, unknown>;
};
function release626717Views(fixture: Release626717Fixture): Array<{
  kind: "native" | "R5" | "R6"; input: Release626717Input;
}> {
  if (fixture.r5) return [
    { kind: "native", input: Release626717.importCanonicalCourse(structuredClone(fixture.r5)) },
    { kind: "R5", input: structuredClone(fixture.r5) },
    { kind: "R6", input: structuredClone(fixture.r6!) }
  ];
  return [
    { kind: "native", input: Release626717.importCanonicalCourse(structuredClone(fixture.r6!)) },
    { kind: "R5", input: Release626717.toFhirR5Dosages(structuredClone(fixture.r6!)) },
    { kind: "R6", input: structuredClone(fixture.r6!) }
  ];
}
const release626717Cases: Release626717Fixture[] = JSON.parse("[{\"id\":\"I09-ema-less-than-maximum\",\"finding\":\"I09\",\"r5\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"maxDosePerAdministration\":{\"value\":4,\"unit\":\"tab\",\"extension\":[{\"url\":\"http://ema.europa.eu/fhir/extension/comparator\",\"valueCoding\":{\"system\":\"http://spor.ema.europa.eu/v1/lists/100000000008\",\"code\":\"100000000050\"}},{\"url\":\"urn:clinic:maximum-note\",\"valueString\":\"Keep original maximum annotation\"}]}}],\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"safety\":{\"doseLimit\":[{\"scope\":\"administration\",\"valueQuantity\":{\"value\":4,\"unit\":\"tab\",\"extension\":[{\"url\":\"http://ema.europa.eu/fhir/extension/comparator\",\"valueCoding\":{\"system\":\"http://spor.ema.europa.eu/v1/lists/100000000008\",\"code\":\"100000000050\"}},{\"url\":\"urn:clinic:maximum-note\",\"valueString\":\"Keep original maximum annotation\"}]}}]}}]}]},\"formatOptions\":{\"locale\":\"en\",\"realizationMode\":\"roundtrip\"},\"importPreview\":true,\"importCallbacks\":true,\"callbackOptions\":{\"realizationMode\":\"roundtrip\"},\"expected\":{\"kind\":\"maximum-qualifier\",\"amount\":{\"value\":4,\"unit\":\"tab\",\"extension\":[{\"url\":\"http://ema.europa.eu/fhir/extension/comparator\",\"valueCoding\":{\"system\":\"http://spor.ema.europa.eu/v1/lists/100000000008\",\"code\":\"100000000050\"}},{\"url\":\"urn:clinic:maximum-note\",\"valueString\":\"Keep original maximum annotation\"}]},\"qualifier\":\"<\",\"sourceLessRoundtrip\":true,\"noProductionChangeUnlessActualMissing\":true}},{\"id\":\"I09-native-less-than-control\",\"finding\":\"I09\",\"r5\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"maxDosePerAdministration\":{\"value\":4,\"unit\":\"tab\",\"comparator\":\"<\"}}],\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"safety\":{\"doseLimit\":[{\"scope\":\"administration\",\"valueQuantity\":{\"value\":4,\"unit\":\"tab\",\"comparator\":\"<\"}}]}}]}]},\"formatOptions\":{\"locale\":\"en\",\"realizationMode\":\"roundtrip\"},\"importPreview\":true,\"importCallbacks\":true,\"callbackOptions\":{\"realizationMode\":\"roundtrip\"},\"expected\":{\"kind\":\"maximum-qualifier\",\"amount\":{\"value\":4,\"unit\":\"tab\",\"comparator\":\"<\"},\"qualifier\":\"<\",\"sourceLessRoundtrip\":true,\"noProductionChangeUnlessActualMissing\":true}},{\"id\":\"I09-unqualified-maximum-control\",\"finding\":\"I09\",\"r5\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"maxDosePerAdministration\":{\"value\":4,\"unit\":\"tab\"}}],\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"safety\":{\"doseLimit\":[{\"scope\":\"administration\",\"valueQuantity\":{\"value\":4,\"unit\":\"tab\"}}]}}]}]},\"formatOptions\":{\"locale\":\"en\",\"realizationMode\":\"roundtrip\"},\"importPreview\":true,\"importCallbacks\":true,\"callbackOptions\":{\"realizationMode\":\"roundtrip\"},\"expected\":{\"kind\":\"maximum-qualifier\",\"amount\":{\"value\":4,\"unit\":\"tab\"},\"qualifier\":null,\"sourceLessRoundtrip\":true,\"noProductionChangeUnlessActualMissing\":true}}]");
const release626717Query: NonNullable<Parameters<typeof Release626717.nextDueDoses>[1]> = JSON.parse("{\"orderedAt\":\"2027-01-01T00:00:00Z\",\"from\":\"2027-01-01T00:00:00Z\",\"timeZone\":\"UTC\",\"limit\":6,\"eventClock\":{\"CM\":\"08:00\",\"CV\":\"18:00\",\"HS\":\"22:00\",\"MORN\":\"08:00\"},\"frequencyDefaults\":{\"byFrequency\":{\"freq:1/d\":[\"08:00\"],\"freq:2/d\":[\"08:00\",\"20:00\"]}}}");

describe("FULL626717 independent maximum qualifier previews", () => {
  for (const fixture of release626717Cases) it(fixture.id, () => {
    const savedFixture = structuredClone(fixture);
    const qualified = fixture.id !== "I09-unqualified-maximum-control";
    const expected = {
      short: "1 tab 1x/d 08:00; maximum per administration: " + (qualified ? "<4 tab" : "4 tab"),
      long: "Take 1 tablet once daily at 8:00 am; maximum per administration: " +
        (qualified ? "less than 4 tablets" : "4 tablets")
    };
    for (const { input } of release626717Views(fixture)) {
      const before = structuredClone(input), course = Release626717.importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].limits?.[0]).toMatchObject({
        scope: "administration", amount: { value: 4, unit: "tab" }
      });
      expect(course.stages[0].administrations[0].limits?.[0].amount?.comparator)
        .toBe(qualified ? "<" : undefined);
      const originalNotes = fixture.r5![0].maxDosePerAdministration?.extension
        ?.filter(extension => extension.url === "urn:clinic:maximum-note") ?? [];
      const projected = Release626717.projectCanonicalCourse(course);
      const projectedAmounts = [
        course.stages[0].administrations[0].limits?.[0].amount,
        projected.fhir[0].maxDosePerAdministration,
        projected.fhirNext.step![0].component![0].safety?.doseLimit?.[0].valueQuantity
      ];
      for (const amount of projectedAmounts) expect(amount?.extension
        ?.filter(extension => extension.url === "urn:clinic:maximum-note") ?? []).toStrictEqual(originalNotes);
      for (const freshOutput of [projected.fhir, projected.fhirNext]) {
        const reopened = Release626717.importCanonicalCourse(structuredClone(freshOutput));
        const maximum = reopened.stages[0].administrations[0].limits?.[0].amount;
        expect(maximum).toMatchObject({ value: 4, unit: "tab" });
        expect(maximum?.comparator).toBe(qualified ? "<" : undefined);
        expect(Release626717.formatSig(freshOutput, "short", { locale: "en", realizationMode: "normalized" }))
          .toBe(expected.short);
      }
      for (const realizationMode of ["normalized", "roundtrip"] as const)
        for (const style of ["short", "long"] as const)
          expect(Release626717.formatSig(input, style, { locale: "en", realizationMode }))
            .toBe(expected[style]);
      expect(input).toStrictEqual(before);
    }
    const row = structuredClone(fixture.r5![0]), before = structuredClone(row);
    const imported = Release626717.fromFhirDosage(row, { locale: "en", realizationMode: "roundtrip" });
    expect({ short: imported.shortText, long: imported.longText }).toEqual(expected);
    expect(imported.fhir).toStrictEqual(row);
    for (const style of ["short", "long"] as const)
      for (const returned of ["", "Clinic-selected complete instruction."]) {
        let calls = 0;
        const callback: NonNullable<NonNullable<Release626717.FormatOptions["i18n"]>["formatLong"]> = context => {
          calls++;
          const clause = context.clause, saved = structuredClone(clause);
          expect(context.defaultText).toBe(expected[style]);
          expect(context.formatDefault("short")).toBe(expected.short);
          expect(context.formatDefault("long")).toBe(expected.long);
          expect(context.clause).toBe(clause);
          expect(clause).toStrictEqual(saved);
          return returned;
        };
        const options: Release626717.FormatOptions = {
          locale: "en", realizationMode: "roundtrip",
          i18n: style === "short" ? { formatShort: callback } : { formatLong: callback }
        };
        const savedOptions = { ...options, i18n: { ...options.i18n } };
        const custom = Release626717.fromFhirDosage(row, options);
        expect(style === "short" ? custom.shortText : custom.longText).toBe(returned);
        expect(custom.fhir).toStrictEqual(row);
        expect(calls).toBe(1);
        expect(options).toStrictEqual(savedOptions);
      }
    expect(row).toStrictEqual(before);
    expect(fixture).toStrictEqual(savedFixture);
  });
});
