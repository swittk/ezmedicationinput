import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, getInstructionActionLocaleAdapter, importCanonicalCourse,
  nextDueDoses, parseSig, registerInstructionActionLocaleAdapter, toFhirR5Dosages
} from "../src";

const site = (text: string) => ({ text, coding: { system: "urn:example:body", code: text, display: text } });

it.each([", ", " "])("keeps a procedural Activity in the preparation stage with separator %j", separator => {
  const source = ["Pour 2 mL into the palm", "mix with water", "then wash the face before use"].join(separator) +
    " and apply to the wound after use and apply to the scalp before use. Use in the morning.";
  const parsed = parseSig(source, { locale: "en", siteCodeMap: {
    wound: site("wound"), scalp: site("scalp"), face: site("face")
  } });
  const origin = "2027-01-04T00:00:00Z";
  const q = { orderedAt: origin, from: origin, timeZone: "UTC", eventClock: { MORN: "08:00" }, limit: 4 };
  for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const input = JSON.parse(JSON.stringify(view));
    const { stages } = importCanonicalCourse(input);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(row => row.target?.text)).toEqual([undefined, undefined, "wound", "scalp", undefined]);
    expect(rows.map(row => row.amounts?.length ?? 0)).toEqual([1, 0, 0, 0, 0]);
    const preparation = rows[0].syntax!.instructionGraph!;
    const pour = preparation.actions[preparation.primaryOwnership!.dose!.actionIndex];
    expect(pour.predicate.lemma).toBe("pour");
    expect(pour.args.find(arg => arg.role === "amount")?.quantity).toMatchObject({ value: 2, unit: "mL" });
    expect(pour.args.find(arg => arg.role === "destination")?.text).toContain("palm");
    expect(preparation.actions[1].args.find(arg => arg.role === "substance")?.text).toBe("water");
    const wash = rows[1].syntax!.instructionGraph!.actions[0];
    expect(wash.predicate.lemma).toBe("wash");
    expect(wash.args.find(arg => arg.role === "site")?.text).toContain("face");
    expect(wash.args.find(arg => arg.role === "activity")).toMatchObject({ relation: "before", text: "use" });
    expect(rows.slice(2, 4).map(r => r.schedule?.recurrence?.activityTiming?.map(t => t.relation)))
      .toEqual([["after"], ["before"]]);
    expect(rows[4].schedule?.recurrence?.anchors).toEqual(["MORN"]);
    expect(nextDueDoses(input, q)).toEqual([4, 5, 6, 7].map(day => "2027-01-0" + day + "T08:00:00+00:00"));
    expect(() => calculateTotalUnits({ ...q, dosage: input, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps a shared wash outside either alternative and keeps the independent morning time", () => {
  const parsed = parseSig("Pour 2 mL into the palm, mix with water, then wash the face before use " +
    "and apply to the wound or apply to the scalp. Use in the morning.", {
    locale: "en", siteCodeMap: { wound: site("wound"), scalp: site("scalp"), face: site("face") }
  });
  for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const input = JSON.parse(JSON.stringify(view));
    const { stages } = importCanonicalCourse(input);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(row => row.target?.text)).toEqual([undefined, undefined, "wound", "scalp", undefined]);
    expect(rows.map(row => !!row.choice)).toEqual([false, false, true, true, false]);
    expect(rows[1].syntax!.instructionGraph!.actions[0].predicate.lemma).toBe("wash");
    expect(rows[2].choice!.groupId).toBe(rows[3].choice!.groupId);
    expect(rows[2].choice!.branchId).not.toBe(rows[3].choice!.branchId);
    for (const row of rows.slice(2, 4)) {
      const { groupId, branchId } = row.choice!;
      const origin = "2027-01-04T00:00:00Z";
      expect(nextDueDoses(input, {
        orderedAt: origin, from: origin, timeZone: "UTC", eventClock: { MORN: "08:00" },
        alternativeChoices: { [groupId]: branchId }, limit: 2
      })).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
    }
  }
});

it.each([
  ["daily for 3 days", "once daily", "วันละครั้ง"],
  ["on Mondays", "on Mondays", "ทุกวันจันทร์"]
])("keeps %s local to the wash without scheduling another dose", (time, en, th) => {
  const parsed = parseSig("Pour 2 mL into the palm, mix with water, then wash the face before use " + time +
    " and apply to the wound and apply to the scalp. Use in the morning.", {
    locale: "en", siteCodeMap: { wound: site("wound"), scalp: site("scalp"), face: site("face") }
  });
  const origin = "2027-01-04T00:00:00Z";
  for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const input = JSON.parse(JSON.stringify(view));
    const { stages } = importCanonicalCourse(input);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    const wash = rows[1].syntax!.instructionGraph!.actions[0];
    expect(wash.predicate.lemma).toBe("wash");
    expect(wash.args.some(a => a.role === "time")).toBe(true);
    if (time === "daily for 3 days") {
      expect(wash.args.find(a => a.role === "duration")?.quantity).toMatchObject({ value: 3, unit: "d" });
    }
    expect(rows.slice(1, 4).every(row => !row.schedule?.recurrence)).toBe(true);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(en);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(th);
    expect(nextDueDoses(input, {
      orderedAt: origin, from: origin, timeZone: "UTC", eventClock: { MORN: "08:00" }, limit: 4
    })).toEqual([4, 5, 6, 7].map(day => "2027-01-0" + day + "T08:00:00+00:00"));
  }
});

it("keeps a postposed delay on its procedure without starting a treatment stage", () => {
  const parsed = parseSig("Pour 2 mL into the palm, mix with water, then wash the face after 30 minutes " +
    "and apply to the wound and apply to the scalp. Use in the morning.", {
    locale: "en", siteCodeMap: { wound: site("wound"), scalp: site("scalp"), face: site("face") }
  });
  const origin = "2027-01-04T00:00:00Z";
  for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const input = JSON.parse(JSON.stringify(view));
    const { stages } = importCanonicalCourse(input);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(r => r.target?.text)).toEqual([undefined, undefined, "wound", "scalp", undefined]);
    const wash = rows[1].syntax!.instructionGraph!.actions[0];
    expect(wash.predicate.lemma).toBe("wash");
    expect(wash.args.filter(arg => arg.role === "duration"))
      .toMatchObject([{ relation: "after", quantity: { value: 30, unit: "min" } }]);
    expect(rows[1].delayMinutes).toBeUndefined();
    for (const locale of ["en", "th"])
      expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).match(/30/g)).toHaveLength(1);
    expect(nextDueDoses(input, {
      from: origin, orderedAt: origin, timeZone: "UTC", eventClock: { MORN: "08:00" }, limit: 2
    })).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
  }
});

it.each([
  ["before meals", "AC", "before food", "ก่อนอาหาร"],
  ["before breakfast", "ACM", "before breakfast", "ก่อนอาหารเช้า"],
  ["after meals", "PC", "after food", "หลังอาหาร"]
])("keeps the meal anchor %s on the procedure before separate recipients", (when, anchor, en, th) => {
  const parsed = parseSig("Pour 2 mL into the palm, mix with water, then wash the face " + when +
    " and apply to the wound and apply to the scalp. Use in the morning.", {
    locale: "en", siteCodeMap: { wound: site("wound"), scalp: site("scalp"), face: site("face") }
  });
  const origin = "2027-01-04T00:00:00Z";
  for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const input = JSON.parse(JSON.stringify(view));
    const { stages } = importCanonicalCourse(input);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(r => r.target?.text)).toEqual([undefined, "face", "wound", "scalp", undefined]);
    expect(rows.map(r => r.amounts?.length ?? 0)).toEqual([1, 0, 0, 0, 0]);
    const wash = rows[1].syntax!.instructionGraph!.actions[0];
    expect(wash.predicate.lemma).toBe("wash");
    expect(wash.args.find(arg => arg.role === "time")?.relation).toBe(when.split(" ")[0]);
    expect(rows.map(r => r.schedule?.recurrence?.anchors)).toEqual([undefined, [anchor], undefined, undefined, ["MORN"]]);
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(en);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(th);
    const q = { orderedAt: origin, from: origin, timeZone: "UTC", eventClock: { MORN: "06:00" }, limit: 2 };
    expect(nextDueDoses(input, q)[0]).toBe("2027-01-04T06:00:00+00:00");
    expect(() => calculateTotalUnits({ ...q, dosage: input, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each(["", " and apply 1 g to the wound and apply 2 g to the scalp"])(
  "retains a measured Wash if there is no separate unmeasured application %s", tail => {
    const parsed = parseSig("Pour 2 mL into the palm, mix with water, then wash the face before meals" + tail, {
      locale: "en", siteCodeMap: { wound: site("wound"), scalp: site("scalp"), face: site("face") }
    });
    for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const { stages } = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
      const rows = stages[0].administrations;
      expect(rows[0].target?.text).toBe("face");
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
      expect(rows[0].schedule?.recurrence?.anchors).toEqual(["AC"]);
      expect(rows.length).toBe(tail ? 3 : 1);
    }
  }
);

it.each([
  [", mix with water, then ", "or apply to the scalp"],
  [", mix with water ", "and apply to the scalp"],
  ["; ", "and apply 1 g to the scalp"],
  [" ", "and apply to the scalp"]
])("keeps the direct procedure separate in %j with %j", (link, ending) => {
  const source = "Pour 2 mL into the palm" + link + "wash the face and apply to the wound " + ending + ". Use in the morning.";
  const parsed = parseSig(source, { locale: "en", siteCodeMap: {
    wound: site("wound"), scalp: site("scalp"), face: site("face")
  } });
  for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const input = JSON.parse(JSON.stringify(view));
    const { stages } = importCanonicalCourse(input);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(r => r.target?.text)).toEqual([undefined, undefined, "wound", "scalp", undefined]);
    expect(rows[0].amounts![0].quantity).toMatchObject({ value: 2, unit: "mL" });
    const prepare = rows[0].syntax!.instructionGraph!.actions;
    expect(prepare[0].args.find(a => a.role === "destination")?.text).toContain("palm");
    if (link.indexOf("mix") >= 0) expect(prepare[1].args.find(a => a.role === "substance")?.text).toBe("water");
    const wash = rows[1].syntax!.instructionGraph!.actions;
    expect(wash).toHaveLength(1);
    expect(wash[0].predicate.lemma).toBe("wash");
    expect(wash[0].args.map(a => a.role)).toEqual(["site"]);
    expect(wash[0].args[0].text).toContain("face");
    expect(rows[1].amounts?.length ?? 0).toBe(0);
    expect(rows[1].schedule).toBeUndefined();
    expect(rows[2].amounts?.length ?? 0).toBe(0);
    if (ending.indexOf("1 g") >= 0) expect(rows[3].amounts![0].quantity).toMatchObject({ value: 1, unit: "g" });
    const choice = ending.startsWith("or");
    expect(rows.map(r => !!r.choice)).toEqual([false, false, choice, choice, false]);
    expect(rows[4].schedule?.recurrence?.anchors).toEqual(["MORN"]);
    if (choice) {
      expect(rows[2].choice!.groupId).toBe(rows[3].choice!.groupId);
      expect(rows[2].choice!.branchId).not.toBe(rows[3].choice!.branchId);
    }
    const origin = "2027-01-04T00:00:00Z";
    for (const { choice: selected } of rows.slice(2, choice ? 4 : 3)) {
      const q = { orderedAt: origin, from: origin, timeZone: "UTC", eventClock: { MORN: "08:00" },
        alternativeChoices: selected ? { [selected.groupId]: selected.branchId } : undefined, limit: 2 };
      expect(nextDueDoses(input, q)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"]);
      expect(() => calculateTotalUnits({ ...q, dosage: input, durationValue: 2, durationUnit: FhirPeriodUnit.Day }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
});

it.each([", ", "; ", ". ", " ", " then ", ", mix with water, then "])(
  "retains the earlier measured procedure before two separately measured applications across %j", separator => {
    const source = "Pour 2 mL into the palm" + separator +
      "wash the face before use and apply 1 g to the wound and apply 2 g to the scalp";
    const parsed = parseSig(source, { locale: "en", siteCodeMap: {
      wound: site("wound"), scalp: site("scalp"), face: site("face")
    } });
    for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const input = JSON.parse(JSON.stringify(view));
      const { stages } = importCanonicalCourse(input);
      expect(stages).toHaveLength(1);
      const rows = stages[0].administrations;
      expect(rows.map(r => r.target?.text)).toEqual(["face", "wound", "scalp"]);
      expect(rows.map(r => r.amounts?.[0].quantity)).toMatchObject([
        { value: 2, unit: "mL" }, { value: 1, unit: "g" }, { value: 2, unit: "g" }
      ]);
      const graph = rows[0].syntax!.instructionGraph!;
      const primary = graph.primaryOwnership!;
      expect(graph.actions[primary.dose!.actionIndex].predicate.lemma).toBe("pour");
      expect(graph.actions[primary.administrationActionIndex!].predicate.lemma).toBe("wash");
      expect(graph.actions[0].args.find(a => a.role === "destination")?.text).toContain("palm");
      expect(rows.map(r => r.schedule?.recurrence?.activityTiming?.map(e => e.relation)))
        .toEqual([["before"], undefined, undefined]);
      const origin = "2027-01-04T00:00:00Z";
      const q = { orderedAt: origin, from: origin, timeZone: "UTC", limit: 3 };
      expect(nextDueDoses(input, q)).toEqual([]);
      expect(() => calculateTotalUnits({ ...q, dosage: input, durationValue: 3, durationUnit: FhirPeriodUnit.Day }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  }
);

it.each([
  ["rinse the face before use", "rinse the face before use"],
  ["rinse the hands after use", "rinse the hands after use"],
  ["rinse with water before use", "rinse with water before use"],
  ["rinse in the mouth after use", "in the mouth"]
])("keeps the selected complement next to the prepared procedure in %s", (procedure, expected) => {
  const source = "Pour 2 mL into the palm " + procedure +
    " and apply 1 g to the wound and apply 2 g to the scalp";
  const parsed = parseSig(source, { locale: "en", siteCodeMap: {
    wound: site("wound"), scalp: site("scalp"), face: site("face"), hands: site("hands")
  } });
  for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const input = JSON.parse(JSON.stringify(view));
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(expected);
  }
});

it.each([
  ["in the morning", "in the morning", "ตอนเช้า", "", ""],
  ["on Monday", "on Monday", "วันจันทร์", "", ""],
  ["on day 4", "on day 4", "ในวันที่ 4", "", ""],
  ["at 8 am", "08:00", "08:00", "", ""],
  ["daily", "once daily", "วันละครั้ง", "", ""],
  ["twice daily", "twice daily", "วันละ 2 ครั้ง", "", ""],
  ["in the morning", "in the morning", "ตอนเช้า", " 1 g", ""],
  ["in the morning", "in the morning", "ตอนเช้า", "", " 1 g"]
])("binds %s to the selected procedure before two applications (%s, %s, %s, %s)",
  (time, en, th, first, second) => {
    const support = !first && !second;
    const source = "Pour 2 mL into the palm, mix with water, then " + time +
      " wash the face before use and apply" + first + " to the wound and apply" + second +
      " to the scalp" + (support ? ". Use in the morning." : "");
    const parsed = parseSig(source, { locale: "en", siteCodeMap: {
      wound: site("wound"), scalp: site("scalp"), face: site("face")
    } });
    const origin = "2027-01-04T00:00:00Z";
    const q = { orderedAt: origin, from: origin, timeZone: "UTC", eventClock: { MORN: "08:00" }, limit: 4 };
    for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const input = JSON.parse(JSON.stringify(view));
      const { stages } = importCanonicalCourse(input);
      expect(stages).toHaveLength(1);
      const rows = stages[0].administrations;
      expect(rows).toHaveLength(support ? 5 : 4);
      expect(rows.slice(0, 4).map(r => r.target?.text)).toEqual([undefined, undefined, "wound", "scalp"]);
      expect(rows.slice(0, 4).map(r => r.amounts?.[0]?.quantity?.value))
        .toEqual([2, undefined, first ? 1 : undefined, second ? 1 : undefined]);
      expect(rows.slice(0, 4).some(r => r.schedule?.recurrence)).toBe(false);
      const preparation = rows[0].syntax!.instructionGraph!;
      expect(preparation.actions.map(a => a.predicate.lemma)).toEqual(["pour", "mix"]);
      expect(preparation.actions.some(a => a.args.some(arg => arg.role === "time"))).toBe(false);
      const wash = rows[1].syntax!.instructionGraph!.actions[0];
      expect(wash.predicate.lemma).toBe("wash");
      expect(wash.args.filter(a => a.role === "time")).toHaveLength(1);
      expect(wash.args.find(a => a.role === "activity")).toMatchObject({ relation: "before", text: "use" });
      expect(wash.args.find(a => a.role === "site")?.text).toContain("face");
      for (const [locale, phrase] of [["en", en], ["th", th]]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text.split(";").find(s => s.includes(locale === "en" ? "Wash" : "ล้าง"))).toContain(phrase);
      }
      expect(nextDueDoses(input, q)).toEqual(support ? [4, 5, 6, 7].map(d => "2027-01-0" + d + "T08:00:00+00:00") : []);
      expect(() => calculateTotalUnits({ ...q, dosage: input, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
        .toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });

it.each([
  ["on day 4 wash the face before use", "en", "on day 4", "ในวันที่ 4", "4", "d"],
  ["On day 1, wash the face before use", "en", "on day 1", "ในวันที่ 1", "1", "d"],
  ["During day 4 wash the face before use", "en", "on day 4", "ในวันที่ 4", "4", "d"],
  ["On the fourth day wash the face before use", "en", "on day 4", "ในวันที่ 4", "4", "d"],
  ["On week 2 wash the face before use", "en", "in week 2", "ในสัปดาห์ที่ 2", "2", "wk"],
  ["วันที่ 4 ล้างหน้าก่อนใช้", "th", "on day 4", "ในวันที่ 4", "4", "d"]
])("keeps an indexed procedure separate from medication quantities in %s", (source, locale, en, th, index, unit) => {
  const parsed = parseSig(source, { locale, siteCodeMap: { face: site("face") } });
  for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const input = JSON.parse(JSON.stringify(view));
    const { stages } = importCanonicalCourse(input);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.length ?? 0).toBe(0);
    expect(rows[0].schedule?.recurrence).toBeUndefined();
    const wash = rows[0].syntax!.instructionGraph!.actions[0];
    expect(wash.predicate.lemma).toBe("wash");
    expect(wash.args.filter(a => a.role === "time")).toMatchObject([
      { authoredPhrase: true, normalized: "treatment-period/" + unit, quantity: { value: Number(index), unit } }
    ]);
    expect(wash.args.find(a => a.role === "activity")?.relation).toBe("before");
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(en);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain(th);
    const origin = "2027-01-04T00:00:00Z";
    expect(nextDueDoses(input, { orderedAt: origin, from: origin, timeZone: "UTC", limit: 4 })).toEqual([]);
  }
});

it("keeps both complements after importing a partial source label under a registered provider", () => {
  const source = "วันที่ 4 ล้างหน้าก่อนใช้";
  const thai = getInstructionActionLocaleAdapter("th");
  registerInstructionActionLocaleAdapter({ ...thai, render(...args) { return thai.render(...args); } });
  try {
    const parsed = parseSig(source, { locale: "th" });
    for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const copy = JSON.parse(JSON.stringify(view));
      const text = formatSig(copy, "long", { locale: "th", realizationMode: "normalized" });
      expect(text).toContain("วันที่ 4");
      expect(text).toContain("ก่อนใช้");
    }
  } finally {
    registerInstructionActionLocaleAdapter(thai);
  }
});

it.each([
  ["After 4 days wash the face before use", "en", 4, "d"],
  ["หลังจาก 4 วัน ล้างใบหน้าก่อนใช้", "th", 4, "d"],
  ["After 5 minutes, wash the face before use", "en", 5, "min"],
  ["Pour 2 mL into the palm, mix with water, then after 4 minutes wash the face before use", "en", 4, "min"]
] as const)("attaches an elapsed interval and Activity to the same procedure in %s", (source, locale, value, unit) => {
  const parsed = parseSig(source, { locale });
  for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const input = JSON.parse(JSON.stringify(view));
    const { stages } = importCanonicalCourse(input);
    expect(stages).toHaveLength(1);
    let washes = 0;
    for (const row of stages[0].administrations) {
      expect(row.schedule?.recurrence?.activityTiming).toBeUndefined();
      for (const action of row.syntax?.instructionGraph?.actions ?? []) {
        if (action.predicate.lemma !== "wash") continue;
        washes++;
        expect(action.args.find(arg => arg.role === "duration")).toMatchObject({ relation: "after", quantity: { value, unit } });
        expect(action.args.find(arg => arg.role === "activity")).toMatchObject({ relation: "before" });
      }
    }
    expect(washes).toBe(1);
    const from = "2027-01-04T00:00:00Z";
    expect(nextDueDoses(input, { from, orderedAt: from, timeZone: "UTC", limit: 4 })).toEqual([]);
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(en.match(/before use/g)).toHaveLength(1);
    expect(en).toContain("after " + value + (unit === "min" ? " minutes" : " days"));
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ก่อนใช้");
  }
});

it("keeps a procedural delay off both recipients and the independent morning schedule", () => {
  const parsed = parseSig("Pour 2 mL into the palm, mix with water, then after 4 days wash the face before use " +
    "and apply to the wound and apply to the scalp. Use in the morning.", {
    locale: "en", siteCodeMap: { wound: site("wound"), scalp: site("scalp"), face: site("face") }
  });
  const from = "2027-01-04T00:00:00Z";
  const q = { from, orderedAt: from, timeZone: "UTC", eventClock: { MORN: "08:00" }, limit: 4 };
  for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
    const input = JSON.parse(JSON.stringify(view));
    const { stages } = importCanonicalCourse(input);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(row => row.target?.text)).toEqual([undefined, undefined, "wound", "scalp", undefined]);
    expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "mL" });
    const wash = rows[1].syntax!.instructionGraph!.actions[0];
    expect(wash.predicate.lemma).toBe("wash");
    expect(wash.args.find(arg => arg.role === "duration")).toMatchObject({ relation: "after", quantity: { value: 4, unit: "d" } });
    expect(wash.args.find(arg => arg.role === "activity")).toMatchObject({ relation: "before", text: "use" });
    expect(nextDueDoses(input, q)).toEqual([4, 5, 6, 7].map(day => "2027-01-0" + day + "T08:00:00+00:00"));
    expect(() => calculateTotalUnits({ ...q, dosage: input, durationValue: 4, durationUnit: FhirPeriodUnit.Day }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([
  "After 4 days wash the face before use and apply to the wound",
  "Mix with water then after 5 minutes rinse the mouth before use and apply to the wound"
])("retains the verb governing a coded destination after a local Activity in %s", source => {
  const english = getInstructionActionLocaleAdapter("en");
  registerInstructionActionLocaleAdapter({ ...english, render(...args) { return english.render(...args); } });
  try {
    const parsed = parseSig(source, { locale: "en", siteCodeMap: { wound: site("wound"), face: site("face") } });
    for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const input = JSON.parse(JSON.stringify(view));
      const rows = importCanonicalCourse(input).stages[0].administrations;
      expect(rows).toHaveLength(1);
      expect(rows[0].method?.text).toBe("Apply");
      expect(rows[0].target?.text).toBe("wound");
      const local = rows[0].syntax!.instructionGraph!.actions.find(a => a.args.some(arg => arg.role === "duration"));
      expect(local?.args.find(arg => arg.role === "activity")).toMatchObject({ relation: "before", text: "use" });
      const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(en.toLowerCase()).toContain("apply the medication to the wound");
    }
  } finally {
    registerInstructionActionLocaleAdapter(english);
  }
});

it.each([
  ["Rinse with clean water after use and apply to the wound.", "en", "after"],
  ["หลังจาก 5 นาที ล้างใบหน้าก่อนใช้และทาที่แผล", "th", "before"]
] as const)("keeps the Site on the coordinated verbal reading of a second Activity in %s", (source, locale, relation) => {
  const adapter = getInstructionActionLocaleAdapter(locale);
  registerInstructionActionLocaleAdapter({ ...adapter, render(...args) { return adapter.render(...args); } });
  try {
    const parsed = parseSig(source, { locale, siteCodeMap: { wound: site("wound") } });
    for (const view of [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
      const input = JSON.parse(JSON.stringify(view));
      const row = importCanonicalCourse(input).stages[0].administrations[0];
      expect(row.method?.coding?.[0]?.code).toBe("738991002");
      const args = row.syntax!.instructionGraph!.actions[0].args;
      expect(args.find(arg => arg.role === "activity")).toMatchObject({ relation, conceptId: "use" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase())
        .toContain("apply the medication to the wound");
    }
  } finally {
    registerInstructionActionLocaleAdapter(adapter);
  }
});

it.each([
  ["After 3 days wash the face before use and apply 1 g to the arm at 08:00", "en", 7, "08:00", 1],
  ["After 1 week wash the face before use and apply 1 g to the arm daily", "en", 11, "09:00", 0],
  ["After 4 days wash the face before use and apply 1 g to the arm twice daily", "en", 8, "08:00", 0],
  ["After 2 days wash the face before use and apply to the arm twice daily", "en", 6, "08:00", undefined],
  ["หลังจาก 2 วัน ล้างใบหน้าก่อนใช้และทาที่แขนวันละ 2 ครั้ง", "th", 6, "08:00", undefined],
  ["หลังจาก 2 วัน ล้างใบหน้าก่อนใช้และทา 2 กรัมที่แขนวันละครั้ง", "th", 6, "09:00", 4]
] as const)("retains a shared elapsed onset through the first scheduled application in %s", (source, locale, day, time, total) => {
  const p = parseSig(source, { locale });
  const from = "2027-01-04T00:00:00Z";
  for (const view of [p.meta.canonical.course, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    const q = { from, orderedAt: from, timeZone: "UTC", limit: 1 };
    expect(nextDueDoses(dosage, q)).toEqual(["2027-01-" + (day < 10 ? "0" : "") + day + "T" + time + ":00+00:00"]);
    const units = () => calculateTotalUnits({ ...q, dosage, durationValue: 4, durationUnit: FhirPeriodUnit.Day });
    if (total === undefined) expect(units).toThrowError(expect.objectContaining({ code: "missing-dose" }));
    else expect(units().totalUnits).toBe(total);
    const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
    expect(label).toContain("from day " + (day - 3) + " onward");
    expect(label).not.toContain("later each time");
    expect(label).toContain("wash");
    expect(label).toContain("before use");
    expect(label).toContain("apply");
  }
});

it.each([
  ["30 minutes", 30, "min", "1 g "],
  ["2 hours", 2, "h", ""]
] as const)("keeps %s on Wash and the wound on Apply", (text, value, unit, dose) => {
  const parsed = parseSig("Wash the face after " + text + " and apply " + dose + "to the wound");
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
    const { stages } = importCanonicalCourse(view);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(row => row.target?.text)).toEqual(["face", "wound"]);
    expect(rows[0].amounts ?? []).toEqual([]);
    expect(rows[0].syntax?.instructionGraph?.actions[0]).toMatchObject({
      predicate: { lemma: "wash" },
      args: [{ role: "site" }, { role: "duration", relation: "after", quantity: { value, unit } }]
    });
    if (dose) expect(rows[1].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
    else expect(rows[1].amounts ?? []).toEqual([]);
    expect(rows[1].delayMinutes).toBeUndefined();
  }
});
