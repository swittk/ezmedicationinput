import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig,
  toFhirR5Dosages, type ParseOptions } from "../src";

const from = "2027-01-01T00:00:00Z", immediate = "2027-01-01T00:00:00+00:00";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 6, durationValue: 4, durationUnit: FhirPeriodUnit.Day };
const lead = "Take 1 tablet now, ";
function views(source: string, options?: ParseOptions) {
  const initial = structuredClone(options);
  const result = parseSig(source, options);
  expect(options).toEqual(initial);
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}

for (const head of ["repeat 2 tablets", "repeat the dose"]) {
  it.each([
    ["if needed daily at bedtime", "if needed", "ถ้าจำเป็น"],
    ["if pain persists daily at bedtime", "if pain persists", "ถ้ายังปวด"],
    ["if dizzy daily at bedtime", "if dizzy", "ถ้าเวียนศีรษะ"],
    ["if needed daily at 08:00", "if needed", "ถ้าจำเป็น"],
    ["daily PRN at 08:00", "as needed", "เมื่อจำเป็น"],
    ["PRN daily at 08:00", "as needed", "เมื่อจำเป็น"],
    ["daily at 08:00 PRN", "as needed", "เมื่อจำเป็น"],
    ["at bedtime daily PRN", "as needed", "เมื่อจำเป็น"],
    ["daily at bedtime PRN", "as needed", "เมื่อจำเป็น"],
    ["daily at bedtime PRN for 3 days", "as needed", "เมื่อจำเป็น"],
    ["every 6 hours at bedtime PRN", "as needed", "เมื่อจำเป็น"]
  ])("keeps both time arguments and the indication on " + head + " in %s", (tail, en, th) => {
    const clock = tail.includes("08:00"), interval = tail.includes("every");
    for (const dosage of views(lead + head + " " + tail)) {
      const stages = importCanonicalCourse(dosage).stages;
      expect(stages).toHaveLength(1);
      const rows = stages[0].administrations;
      expect(rows).toHaveLength(1);
      const row = rows[0], graph = row.syntax?.instructionGraph;
      expect(row.asNeeded).toBeFalsy();
      expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
      expect(row.schedule?.recurrence?.courseLength).toBeUndefined();
      const args = graph?.actions[0].args;
      expect(args?.[0].role).toBe(head === "repeat the dose" ? "object" : "amount");
      expect(args?.filter(a => a.role === "time").map(a => a.text)).toEqual([
        interval ? "every 6 hours" : "daily", clock ? "08:00" : "bedtime"
      ]);
      if (tail.includes("3 days")) expect(args?.find(a => a.role === "duration")?.quantity)
        .toMatchObject({ value: 3, unit: "d" });
      if (tail.includes("PRN")) expect(args?.find(a => a.role === "manner")?.text).toBe("PRN");
      else expect(graph?.relations?.find(r => r.kind === "if")).toMatchObject({ toActionIndex: 0 });
      const english = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      const thai = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      expect(english).toContain(en);
      expect(english.split(clock ? "08:00" : "bedtime")).toHaveLength(2);
      expect(thai).toContain(th);
      expect(thai.split(clock ? "08:00" : "ก่อนนอน")).toHaveLength(2);
      expect(nextDueDoses(dosage, query)).toEqual([immediate]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
    }
  });
}

it.each(["ถ้าจำเป็น วันละครั้ง ก่อนนอน", "วันละครั้ง ก่อนนอน PRN", "วันละครั้ง PRN เวลา 08:00"])
("keeps the Thai repeat separate from the initial time in %s", tail => {
  for (const dosage of views("กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด " + tail)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.syntax?.instructionGraph?.actions[0].args.filter(a => a.role === "time")).toHaveLength(2);
    expect(formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" })).toContain("จำเป็น");
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ ...query, dosage })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it("keeps an independent provider PRN separate from IMD", () => {
  const options = { instructionActionMap: { retake: { code: "retry", display: "Retake", semanticClass: "repeat",
    procedural: true, realizer: "relation-duration" as const, acceptsAmount: true, definesDose: true } } };
  for (const dosage of views(lead + "retake 2 tablets every 6 hours at bedtime PRN", options)) {
    const rows = importCanonicalCourse(dosage).stages[0].administrations;
    expect(rows).toHaveLength(2);
    expect(rows[0].asNeeded).toBeFalsy();
    expect(rows[1].asNeeded).toBe(true);
    expect(rows[1].schedule?.recurrence?.anchors).toEqual(["HS"]);
    expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 9, quantityKind: "maximum" });
  }
});

const reference = { datePolicy: { referenceDate: "2027-01-01" } };
const enRepeat = lead + "repeat 2 tablets twice daily ";
const thRepeat = "กิน 1 เม็ดทันที, กินซ้ำ 2 เม็ด วันละ 2 ครั้ง ";

it.each([
  [enRepeat, "on 2 January 2027", "2027-01-02"],
  [enRepeat, "on 2 January", "2027-01-02"],
  [enRepeat, "on January 2", "2027-01-02"],
  [enRepeat, "on Jan 2, 2027", "2027-01-02"],
  [enRepeat, "on 2027-01-02", "2027-01-02"],
  [enRepeat, "on 02/01/2027", "2027-01-02"],
  [enRepeat, "from 2 January", "2027-01-02/.."],
  [enRepeat, "until 2 January", "../2027-01-02"],
  [thRepeat, "วันที่ 2 มกราคม", "2027-01-02"],
  [thRepeat, "วันที่ 2 มกราคม 2570", "2027-01-02"],
  [thRepeat, "วันที่ 2 ม.ค.", "2027-01-02"],
  [thRepeat, "วันที่ 02/01/2570", "2027-01-02"],
  [thRepeat, "ตั้งแต่วันที่ 2 มกราคม", "2027-01-02/.."],
  [lead + "repeat twice daily ", "on 2 January", "2027-01-02"],
  ["กิน 1 เม็ดทันที, กินซ้ำ วันละ 2 ครั้ง ", "วันที่ 2 มกราคม", "2027-01-02"]
])("keeps an immediate antecedent independent of %s%s PRN", (head, date, normalized) => {
  for (const dosage of views(head + date + " PRN", reference)) {
    const stages = importCanonicalCourse(dosage).stages;
    expect(stages.map(s => s.administrations.length)).toEqual([1]);
    const row = stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.schedule?.recurrence?.anchors).toEqual(["IMD"]);
    expect(row.schedule?.recurrence?.frequency).toBeUndefined();
    expect(row.schedule?.explicitEvents?.length ?? 0).toBe(0);
    const args = row.syntax!.instructionGraph!.actions[0].args;
    if (head === enRepeat || head === thRepeat)
      expect(args[0]).toMatchObject({ role: "amount", quantity: { value: 2, unit: "tab" } });
    expect(args.slice(-3)).toMatchObject([
      { role: "time", coding: { code: "BID" } },
      { role: "time", text: date, normalized, authoredPhrase: true },
      { role: "manner", text: "PRN" }
    ]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    expect(() => calculateTotalUnits({ dosage, ...query })).toThrowError(expect.objectContaining({ code: "timing-required" }));
  }
});

it.each([false, true])("keeps provider-selected date and nominal when acceptsAmount is %s", acceptsAmount => {
  const retake = { code: "retry", display: "Retake", semanticClass: "repeat", procedural: true,
    realizer: "relation-duration" as const, acceptsAmount, definesDose: false };
  const options = { ...reference, instructionActionMap: { retake } };
  for (const dosage of views(lead + "retake 2 tablets twice daily on 2 January 2027 PRN", options)) {
    const row = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(row.asNeeded).toBeFalsy();
    expect(row.syntax!.instructionGraph!.actions[0].args).toMatchObject([
      { role: acceptsAmount ? "amount" : "object", text: "2 tablets" },
      { role: "time", text: "twice daily" }, { role: "time", text: "on 2 January 2027" },
      { role: "manner", text: "PRN" }
    ]);
    expect(nextDueDoses(dosage, query)).toEqual([immediate]);
    if (acceptsAmount) expect(() => calculateTotalUnits({ dosage, ...query }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    else expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(1);
  }
});

it.each([
  "มกราคม ม.ค.", "กุมภาพันธ์ ก.พ.", "มีนาคม มี.ค.", "เมษายน เม.ย.",
  "พฤษภาคม พ.ค.", "มิถุนายน มิ.ย.", "กรกฎาคม ก.ค.", "สิงหาคม ส.ค.",
  "กันยายน ก.ย.", "ตุลาคม ต.ค.", "พฤศจิกายน พ.ย.", "ธันวาคม ธ.ค."
].map((forms, index) => [forms, ("0" + (index + 1)).slice(-2)]))(
  "resolves the registered calendar month in %s for a dated administration", (forms, month) => {
    for (const form of forms.split(" ")) {
      for (const dosage of views("กิน 1 เม็ด วันที่ 2 " + form + " 2570 เวลา 08:00", reference)) {
        const row = importCanonicalCourse(dosage).stages[0].administrations[0];
        expect(row.schedule?.explicitEvents).toEqual(["2027-" + month + "-02"]);
        expect(nextDueDoses(dosage, query)).toEqual(["2027-" + month + "-02T08:00:00+00:00"]);
      }
    }
  }
);
