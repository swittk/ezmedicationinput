import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z", immediate = "2027-01-01T00:00:00+00:00";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const lead = "Take 1 tablet now, ";
function views(source: string, options?: ParseOptions) {
  const result = parseSig(source, options);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
  realizer: "relation-duration" as const, acceptsAmount: true, definesDose: false };

it.each([
  [lead + "repeat 2 tablets every morning at 08:00 with milk PRN", "milk", "substance"],
  [lead + "repeat 2 tablets every morning at 08:00 with food or milk PRN", "food or milk", "substance"],
  [lead + "repeat 2 tablets every morning at 08:00 with food PRN", "with food", "time"],
  [lead + "repeat 2 tablets every morning at 08:00 before meals PRN", "before food", "time"],
  [lead + "repeat 2 tablets every night at 20:00 with milk PRN", "milk", "substance"],
  [lead + "repeat 2 tablets at 08:00 with milk PRN", "milk", "substance"],
  [lead + "retake 2 tablets every morning at 08:00 with water PRN", "water", "substance"],
  [lead + "retake 2 tablets every night at 20:00 with milk PRN", "milk", "substance"],
  [lead + "repeat the dose every night at 20:00 with milk PRN", "milk", "substance"],
  [lead + "repeat 2 blood tests every morning at 08:00 with milk PRN", "milk", "substance"],
  [lead + "repeat 2 blood tests every night at 20:00 with milk PRN", "milk", "substance"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุกเช้า เวลา 08:00 พร้อมนม PRN", "milk", "substance"],
  ["กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด ทุกเช้า เวลา 08:00 ก่อนอาหาร PRN", "before food", "time"]
] as const)("keeps the clock and its governed complement on the repeat in %s", (source, phrase, role) => {
  const clock = source.includes("20:00") ? "20:00" : "08:00";
  const options = source.includes("retake") ? { instructionActionMap: { retake } } : undefined;
  for (const dosage of views(source, options)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.asNeeded).toBeFalsy();
    const actions = row.syntax?.instructionGraph?.actions;
    expect(actions).toHaveLength(1);
    const args = actions![0].args;
    const position = args.findIndex(a => a.role === "time" && a.normalized === clock + ":00");
    expect(position).toBeGreaterThanOrEqual(0);
    expect(args[position + 1]).toMatchObject({ role, relation: phrase === "before food" ? "before" : "with" });
    expect(args[args.length - 1]).toMatchObject({ role: "manner", text: "PRN" });
    if (source.includes("2 tablets") || source.includes("2 เม็ด"))
      expect(args.find(a => a.role === "amount")?.quantity).toMatchObject({ unit: "tab", value: 2 });
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (source.includes("blood")) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
    else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }).toLowerCase();
    expect(label.split(phrase)).toHaveLength(2);
    expect(label.split("as needed")).toHaveLength(2);
    if (source.includes("every morning")) expect(label.split("every morning")).toHaveLength(2);
    if (source.includes("every night")) expect(label.split("every night")).toHaveLength(2);
    if (source.startsWith("กิน")) {
      const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      expect(th.split(role === "time" ? "ก่อนอาหาร" : "นม")).toHaveLength(2);
      expect(th.split("ทุกเช้า")).toHaveLength(2);
    }
  }
});

it.each([
  ["with milk", "for Zorbel"],
  ["for 3 weeks", "for pain"],
  ["at 08:00 for 3 weeks", "for pain"],
  ["", "for vomiting more than 3 times a day"],
  ["พร้อมนม", "สำหรับปวด"],
  ["เป็นเวลา 3 วัน", "สำหรับปวด"]
])("keeps the later purpose after %s on the selected repeat in %s", (adjunct, purpose) => {
  const thai = purpose.startsWith("สำหรับ"), time = thai ? "ทุกเช้า" : "every morning";
  const heads = thai ? ["กินซ้ำ 2 เม็ด", "กินซ้ำ 2 รายการ"] :
    ["repeat 2 tablets", "retake 2 tablets", "repeat the dose", "repeat 2 blood tests"];
  for (const head of heads) {
    const procedure = head.includes("blood") || head.includes("รายการ");
    const source = (thai ? "กิน 1 เม็ดทันที, " : lead) + head + " " + time + (adjunct ? " " + adjunct : "") + " " + purpose;
    const options = head.startsWith("retake") ? { instructionActionMap: { retake } } : undefined;
    for (const dosage of views(source, options)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages.map(s => s.administrations.length), source).toEqual([1]);
      const first = stages[0].administrations[0];
      expect(first.asNeeded, source).toBeFalsy();
      expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(first.schedule?.recurrence?.courseLength).toBeUndefined();
      const args = first.syntax!.instructionGraph!.actions[0].args;
      expect(args).toContainEqual(expect.objectContaining({ role: "time", text: time }));
      expect(args[args.length - 1]).toMatchObject({ role: "manner", text: purpose });
      if (adjunct.includes("08:00")) expect(args).toContainEqual(expect.objectContaining({ role: "time", text: "08:00" }));
      if (adjunct.includes("3")) expect(args).toContainEqual(expect.objectContaining({
        role: "duration", text: thai ? adjunct : "for 3 weeks"
      }));
      else if (adjunct) expect(args).toContainEqual(expect.objectContaining({ role: "substance", text: thai ? "นม" : "milk" }));
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      if (procedure) expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
      else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
      const label = formatSig(dosage, "long", { locale: thai ? "th" : "en", realizationMode: "normalized" });
      expect(label.split(thai ? "ปวด" : purpose), source).toHaveLength(2);
    }
  }
});

it.each([
  ["every morning", "with food", "with", "for pain"],
  ["every morning", "after meals", "after", "for pain"],
  ["every morning", "before meals", "before", "for pain"],
  ["every morning and evening", "with food", "with", "for pain"],
  ["ทุกเช้า", "พร้อมอาหาร", "with", "สำหรับปวด"],
  ["ทุกเช้า", "ก่อนอาหาร", "before", "สำหรับปวด"],
  ["ทุกเช้า", "หลังอาหาร", "after", "สำหรับโรคเอ"]
])("keeps the meal governor separate from the selected %s in %s", (time, meal, relation, purpose) => {
  const thai = time.startsWith("ทุก");
  const source = (thai ? "กิน 1 เม็ดทันที, retake 2 เม็ด " : lead + "retake 2 tablets ") + time + " " + meal + " " + purpose;
  for (const dosage of views(source, { instructionActionMap: { retake } })) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const first = stages[0].administrations[0];
    expect(first.asNeeded).toBeFalsy();
    expect(first.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    const args = first.syntax!.instructionGraph!.actions[0].args;
    expect(args).toMatchObject([
      { role: "time", text: time },
      { role: "time", text: thai ? "อาหาร" : relation === "with" ? "food" : "meals", relation },
      { role: "amount", quantity: { value: 2, unit: "tab" } },
      { role: "manner", text: purpose }
    ]);
    expect(args[0].relation).toBeUndefined();
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    for (const locale of ["en", "th"]) {
      const label = formatSig(dosage, "long", { locale, realizationMode: "normalized" });
      expect(label.match(/food|อาหาร/giu)).toHaveLength(1);
    }
  }
});

it.each(["repeat 2 tablets", "retake 2 tablets", "repeat 2 blood tests", "repeat the dose"])(
  "keeps a choice of companions inside the repeat in %s", head => {
    const source = lead + head + " every morning with food or milk for pain";
    const options = head.startsWith("retake") ? { instructionActionMap: { retake } } : undefined;
    for (const dosage of views(source, options)) {
      const first = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(first.asNeeded).toBeFalsy();
      const args = first.syntax!.instructionGraph!.actions[0].args;
      expect(args.find(a => a.role === "substance")?.components?.map(c => c.text)).toEqual(["food", "or", "milk"]);
      const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(label.match(/food or milk/giu)).toHaveLength(1);
      expect(label.match(/every morning/giu)).toHaveLength(1);
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    }
  });

it.each([
  ["with food for 3 days", "food", "with", "PRN"],
  ["with food for 3 days", "food", "with", "for pain"],
  ["for 3 days with food", "food", "with", "PRN"],
  ["at 08:00 with food for 3 days", "food", "with", "PRN"],
  ["at 08:00 with milk for 3 days", "milk", "with", "PRN"],
  ["before meals for 3 days", "meals", "before", "PRN"],
  ["พร้อมอาหาร เป็นเวลา 3 วัน", "อาหาร", "with", "PRN"],
  ["หลังอาหาร เป็นเวลา 3 วัน", "อาหาร", "after", "สำหรับปวด"]
])("keeps the governed companion and course together in %s %s %s %s", (tail, target, relation, reason) => {
  const thai = target === "อาหาร";
  const time = thai ? "ทุกเช้า" : "every morning";
  const heads = thai ? ["กินซ้ำ 2 เม็ด", "กินซ้ำ 2 รายการ"] : ["repeat 2 tablets", "retake 2 tablets",
    "retake 2 blood tests", "retake the dose"];
  for (const head of heads) {
    const source = (thai ? "กิน 1 เม็ดทันที, " : lead) + [head, time, tail, reason].join(" ");
    const options = head.startsWith("retake") ? { instructionActionMap: { retake } } : undefined;
    for (const dosage of views(source, options)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages.map(s => s.administrations.length), source).toEqual([1]);
      const row = stages[0].administrations[0];
      expect(row.schedule?.recurrence?.anchors, source).toEqual(["IMD"]);
      expect(row.asNeeded, source).toBeFalsy();
      expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
      const args = row.syntax!.instructionGraph!.actions[0].args;
      expect(args).toContainEqual(expect.objectContaining({ role: "time", text: time }));
      expect(args, source).toContainEqual(expect.objectContaining({
        role: target === "milk" ? "substance" : "time", text: target, relation
      }));
      if (tail.includes("08:00")) expect(args).toContainEqual(expect.objectContaining({ role: "time", text: "08:00" }));
      expect(args).toContainEqual(expect.objectContaining({ role: "duration", text: thai ? "เป็นเวลา 3 วัน" : "for 3 days" }));
      expect(args[args.length - 1], source).toMatchObject({ role: "manner", text: reason });
      expect(nextDueDoses(dosage, query), source).toEqual([immediate]);
      if (head.includes("blood") || head.includes("รายการ"))
        expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(1);
      else expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
      const label = formatSig(dosage, "long", { locale: thai ? "th" : "en", realizationMode: "normalized" });
      expect(label.split(target === "meals" ? "food" : target), source).toHaveLength(2);
    }
  }
});

it.each([false, true])("respects provider dose authority with a bounded meal, definesDose=%s", definesDose => {
  const options = { instructionActionMap: { retake: { ...retake, acceptsAmount: definesDose, definesDose } } };
  for (const reason of ["PRN", "for pain"]) {
    const source = lead + "retake 2 tablets every morning with food for 3 days " + reason;
    for (const dosage of views(source, options)) {
      const rows = importCanonicalCourse(dosage).stages[0].administrations;
      expect(rows[0].asNeeded).toBeFalsy();
      expect(rows[0].schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(rows).toHaveLength(definesDose ? 2 : 1);
      if (definesDose) expect(rows[1].asNeeded).toBeTruthy();
      expect(nextDueDoses(dosage, query)).toHaveLength(definesDose ? 4 : 1);
      expect(calculateTotalUnits({ ...query, dosage }).totalUnits).toBe(definesDose ? 7 : 1);
    }
  }
});
