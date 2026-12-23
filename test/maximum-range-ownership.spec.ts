import { describe, expect, it } from "vitest";
import { AdviceArgumentRole, calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  projectCanonicalCourse, toFhirR5Dosages } from "../src";
import { canonicalToFhir } from "../src/fhir";

const query = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-01T00:00:00Z", timeZone: "UTC", limit: 3 };
describe("textual maximum ownership", () => {
  it.each([
    ["max 3-5 doses", "count", "dosage"],
    ["max 3–5 times", "count", "dosage"],
    ["max 3 to 5 doses in 24 hours", "count", "period"],
    ["max 3-5 times in 24 hours", "count", "period"],
    ["max 3-5 times per week", "count", "period"],
    ["max 3 to 5 times a day", "count", "period"],
    ["max 3-5 doses/day", "count", "period"],
    ["max 3-5 tablets per day", "quantity", "period"],
    ["max 3-5 tablets / 1 night", "quantity", "period"],
    ["max 3-5 tabules / 8 hours", "quantity", "period"],
    ["max 3-5 zorbix", "quantity", "dosage"],
    ["max daily 3-5 tablets", "quantity", "period"],
    ["ไม่เกิน 3-5 ครั้ง ต่อวัน", "count", "period"]
  ])("keeps %s without picking either endpoint", (text, valueAsText, scope) => {
    const source = (text.startsWith("ไม่") ? "กิน 1 เม็ด ทุก 6 ชั่วโมง " : "1 tab q6h ") + text;
    const p = parseSig(source, { unitMap: { tabules: "tab" } });
    const c = p.meta.canonical.clauses[0];
    expect(p.meta.canonical.clauses).toHaveLength(1);
    expect(c.dose).toMatchObject({ value: 1, unit: "tab" });
    expect(c.dose?.range).toBeUndefined();
    expect(c.additionalInstructions).toHaveLength(1);
    expect(c.additionalInstructions?.[0]).toMatchObject({ text, attachment: "administration",
      textualMaximum: { valueAsText, scope }, evidence: [{ spans: [{ text }] }] });
    expect(c.additionalInstructions?.[0].unresolvedMaximum).toBeUndefined();
    expect(p.fhirNext.renderedInstruction).toBe(source);
    const native = p.meta.canonical.course!;
    const projected = projectCanonicalCourse(native);
    for (const view of [native, canonicalToFhir(c), p.fhir[0], p.fhir, toFhirR5Dosages(p.fhir, p.course), p.fhirNext, projected.fhir, projected.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view)), before = JSON.stringify(input);
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.safety?.requiresReview).toBe(true);
      expect(member.limits).toHaveLength(1);
      expect(member.limits?.[0]).toMatchObject({ text, valueAsText, scope });
      expect(member.limits?.[0]?.count).toBeUndefined();
      expect(member.limits?.[0]?.amount).toBeUndefined();
      expect(member.schedule?.recurrence?.countMax).toBeUndefined();
      expect(member.schedule?.recurrence?.occurrenceCap).toBeUndefined();
      expect(nextDueDoses(input, query)).toEqual(["2026-12-01T00:00:00+00:00",
        "2026-12-01T06:00:00+00:00", "2026-12-01T12:00:00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 12, unit: "tab", quantityKind: "maximum",
          explanation: expect.stringContaining("retained but not evaluated") });
      for (const locale of ["en", "th"])
        expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).toLowerCase().split(text.toLowerCase())).toHaveLength(2);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it("keeps the count noun with the maximum instead of creating an end date", () => {
    const p = parseSig("Take 1 tablet up to 3-5 times daily");
    expect(p.meta.canonical.clauses[0].schedule?.boundsEnd).toBeUndefined();
    for (const input of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const member = importCanonicalCourse(input).stages[0].administrations[0];
      expect(member.limits?.[0]).toMatchObject({ text: "up to 3-5 times daily", valueAsText: "count" });
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: "d" })).toThrow();
    }
  });
  it("keeps a review-only range on its own measured stage across both wire versions", () => {
    const text = "max 3–5 doses per day";
    const p = parseSig("Take 1 tablet every 6 hours for 2 days then 2 tablets every 8 hours " + text);
    for (const view of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const stages = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages;
      expect(stages).toHaveLength(2);
      const first = stages[0].administrations[0], second = stages[1].administrations[0];
      expect(first.amounts?.[0].quantity?.value).toBe(1);
      expect(first.limits?.length ?? 0).toBe(0);
      expect(second.amounts?.[0].quantity?.value).toBe(2);
      expect(second.limits).toEqual([expect.objectContaining({ scope: "period", valueAsText: "count", text })]);
      expect(second.limits?.[0].count).toBeUndefined();
      expect(second.safety?.requiresReview).toBe(true);
    }
    expect(p.meta.leftoverText).toBe(text);
  });

  it("retains the numeric API for an exact count in a civil window", () => {
    const text = "maximum 3 doses in any day";
    const p = parseSig("Take 1 tablet every 6 hours for 3 days, " + text);
    const row = p.meta.canonical.clauses[0].additionalInstructions?.find(r => r.text === text);
    expect(row?.textualMaximum).toBeUndefined();
    const maximum = row!.unresolvedMaximum!;
    const count: number = maximum.count;
    const scope: "period" | "administration" = maximum.scope;
    expect({ count, scope }).toEqual({ count: 3, scope: "period" });
    for (const v of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const m = importCanonicalCourse(JSON.parse(JSON.stringify(v))).stages[0].administrations[0];
      expect(m.limits).toContainEqual(expect.objectContaining({ count, scope, text }));
      expect(m.limits?.[0].valueAsText).toBeUndefined();
      expect(m.schedule?.recurrence?.occurrenceCap).toBeUndefined();
    }
  });

  it("protects the independent prohibition and the entire Activity maximum", () => {
    const limit = "max 3-5 doses in 24 hours";
    const source = "Take 1 tablet before surgery " + limit + ". Do not drive.";
    const p = parseSig(source);
    const c = p.meta.canonical.clauses.find(c => c.dose?.unit === "tab")!;
    expect(c?.dose).toMatchObject({ value: 1, unit: "tab" });
    expect(c.schedule?.treatmentStartOffsetDays).toBeUndefined();
    expect(c.schedule?.administrationOffsetMinutes).toBeUndefined();
    const frames = p.meta.canonical.clauses.flatMap(c => c.instructionGraph?.actions ?? []);
    expect(c.instructionGraph?.actions.find(f => f.predicate.lemma === "take")?.args).toContainEqual(expect.objectContaining({
      role: "activity", relation: "before", text: "surgery", span: { start: 21, end: 28 }
    }));
    expect(frames.filter(f => f.predicate.lemma === "drive").map(f => f.polarity)).toEqual(["negate"]);
    const row = c.additionalInstructions?.find(r => r.text === limit);
    expect(row).toMatchObject({ attachment: "administration", textualMaximum: { scope: "period", valueAsText: "count" },
      evidence: [{ spans: [{ text: limit, start: 29, end: 54 }] }] });
    for (const v of [p.meta.canonical.course!, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const x = JSON.parse(JSON.stringify(v)), before = JSON.stringify(x);
      const administrations = importCanonicalCourse(x).stages.flatMap(s => s.administrations);
      const member = administrations.find(a => a.amounts?.some(q => q.quantity?.unit === "tab"))!;
      expect(administrations.flatMap(a => a.amounts ?? [])).toHaveLength(1);
      expect(administrations.flatMap(a => a.syntax?.instructionGraph?.actions ?? []).filter(f => f.predicate.lemma === "drive").map(f => f.polarity)).toEqual(["negate"]);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(member.limits).toHaveLength(1);
      expect(member.limits?.[0]).toMatchObject({ text: limit, scope: "period", valueAsText: "count" });
      expect(member.limits?.[0]?.count).toBeUndefined();
      expect(member.safety?.requiresReview).toBe(true);
      expect(nextDueDoses(x, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage: x, durationValue: 3, durationUnit: "d" }))
        .toThrow(/executable frequency/u);
      for (const locale of ["en", "th"]) {
        const label = formatSig(x, "long", { locale, realizationMode: "normalized" });
        expect(label.split(limit)).toHaveLength(2);
        expect(label).toContain(locale === "en" ? "Do not drive" : "ห้ามขับรถ");
      }
      expect(JSON.stringify(x)).toBe(before);
    }
  });

  it("respects the declared end of a provider Activity beside a range maximum", () => {
    const activity = "care review", maximum = "max 3-5 doses in 24 hours", whole = activity + " " + maximum;
    for (const text of [activity, whole]) {
      const p = parseSig("Take 1 tablet before " + whole, { instructionConceptMap: {
        [text]: { code: "care-review", display: text, role: AdviceArgumentRole.Activity }
      } });
      const c = p.meta.canonical.clauses[0];
      expect(c.dose).toMatchObject({ value: 1, unit: "tab" });
      expect(c.instructionGraph?.actions.find(f => f.predicate.lemma === "take")?.args).toContainEqual(
        expect.objectContaining({role:"activity",relation:"before",text,coding:expect.objectContaining({code:"care-review"})}));
      const row = c.additionalInstructions?.find(r => r.textualMaximum);
      if (text === whole) expect(row).toBeUndefined();
      else expect(row).toMatchObject({ text: maximum, textualMaximum: { valueAsText: "count", scope: "period" } });
    }
  });

  it.each(["", " max 3-5 doses"])("retains a registered local Activity and distinct warning%s", (limit) => {
    const p = parseSig("Take 1 tablet before care review" + limit + ". Do not drive.", { instructionConceptMap: {
      "care review": { code: "care-review", display: "care review", role: AdviceArgumentRole.Activity }
    } });
    for (const view of [p.meta.canonical.course!, p.fhir, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
      const input = JSON.parse(JSON.stringify(view)), administrations = importCanonicalCourse(input).stages.flatMap(s => s.administrations);
      const owner = administrations.find(a => a.amounts?.some(q => q.quantity?.unit === "tab"))!;
      expect(administrations.flatMap(a => a.amounts ?? [])).toHaveLength(1);
      expect(owner.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(owner.syntax?.instructionGraph?.actions.find(f => f.predicate.lemma === "take")?.args).toContainEqual(
        expect.objectContaining({role:"activity",relation:"before",coding:expect.objectContaining({code:"care-review"})}));
      expect(administrations.flatMap(a => a.syntax?.instructionGraph?.actions ?? []).filter(f => f.predicate.lemma === "drive").map(f => f.polarity)).toEqual(["negate"]);
      if (limit) expect(owner.limits).toMatchObject([{ text: limit.trim(), valueAsText: "count" }]);
      else expect(owner.limits?.length ?? 0).toBe(0);
      expect(nextDueDoses(input, query)).toEqual([]);
    }
  });

  it("retains either authored attachment of an ambiguous episode range, never a numeric cap or a dosing time", () => {
    const p = parseSig("Take 1 tablet after urination up to 3-5 times");
    for(const w of [p.meta.canonical.course!,p.fhir,toFhirR5Dosages(p.fhir,p.course),p.fhirNext]){
      const x=JSON.parse(JSON.stringify(w)), administrations=importCanonicalCourse(x).stages.flatMap(s=>s.administrations);
      const owner=administrations.find(a=>a.amounts?.some(q=>q.quantity?.unit==="tab"))!;
      expect(owner?.amounts?.[0].quantity).toMatchObject({value:1,unit:"tab"});
      const args=owner.syntax?.instructionGraph?.actions.find(f=>f.predicate.lemma==="take")?.args;
      const activity=args?.find(a=>a.role==="activity"&&a.relation==="after");
      expect(activity).toBeDefined();
      if(activity?.text!=="urination up to 3-5 times"){
        expect(activity?.text).toBe("urination");
        expect(owner.limits).toContainEqual(expect.objectContaining({text:"up to 3-5 times",scope:"dosage",valueAsText:"count"}));
      }
      expect(owner.schedule?.recurrence?.countMax).toBeUndefined();
      expect(owner.schedule?.recurrence?.occurrenceCap).toBeUndefined();
      expect(owner.limits?.some(l=>l.count!==undefined||l.amount!==undefined)).not.toBe(true);
      expect(nextDueDoses(x,query)).toEqual([]);
    }
  });
});
