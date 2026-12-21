import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, listMedicationSurfaceSegmenters,
  nextDueDosesDetailed, parseSig, registerMedicationSurfaceSegmenter, toFhirR5Dosages
} from "../src";
import { thaiWordSegmenter } from "../src/lexer/locales/th";

// Register Thai word partitions observed with two Intl services.
const grouped = [
  "หยอดตาขวา", "ม ล", "เช้าเย็น", "เทลง ฝ่า มือ", "ผสม น้ำ เล็กน้อย แล้ว ถู ให้ เกิด ฟอง",
  "ใช้ ล้าง เฉพาะ อวัยวะ เพศ ภาย นอก", "ห้ามสวน ล้าง ช่อง คลอด"
];
const split = [
  "หยอด ตา ขวา", "มล", "เช้า เย็น", "เท ลง ฝ่ามือ", "ผสม น้ำ เล็ก น้อย แล้ว ถู ให้ เกิด ฟอง",
  "ใช้ ล้าง เฉพาะ อวัยวะ เพศ ภายนอก", "ห้าม สวน ล้าง ช่อง คลอด"
];

function parseWithWords(source: string, words: string[]) {
  const saved = listMedicationSurfaceSegmenters().find(item => item.locale === "th")!;
  const runs = [...words, "ครั้ง ละ", "หยด", "วัน ละ", "ครั้ง", "ใช้", "เขย่า ขวด ก่อน ใช้",
    "แล้ว ล้าง ออก ด้วย น้ำ สะอาด"].map(row => row.split(" "));
  const segment = thaiWordSegmenter(text => {
    let index = 0;
    return (runs.find(parts => parts.join("") === text) ?? [text]).map(segment => {
      const offset = index;
      index += segment.length;
      return { segment, index: offset };
    });
  });
  try {
    registerMedicationSurfaceSegmenter({ ...saved, segment });
    return parseSig(source, { locale: "th" });
  } finally {
    registerMedicationSurfaceSegmenter(saved);
  }
}

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", durationUnit: FhirPeriodUnit.Day, durationValue: 7, limit: 32 };

function views(r: ReturnType<typeof parseWithWords>) {
  return [r.meta.canonical.course!, r.fhir, toFhirR5Dosages(r.fhir, r.course), r.fhirNext]
    .map(input => structuredClone(input));
}

it("keeps the right ophthalmic target and four daily drops across Thai word boundaries", () => {
  const source = "หยอดตาขวา ครั้งละ 1 หยด วันละ 4 ครั้ง";
  for (const words of [grouped, split]) {
    const parsed = parseWithWords(source, words);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const input of views(parsed)) {
      const course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      const members = [];
      for (const stage of course.stages) members.push(...stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0]?.quantity).toMatchObject({ value: 1, unit: "drop" });
      expect(members[0].target?.coding?.[0].code).toBe("1290032005");
      expect(members[0].route?.coding?.[0].code).toBe("54485002");
      expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 4, period: 1, periodUnit: "d" });
      const times = nextDueDosesDetailed(input, query).map(row => row.time.slice(11, 16));
      expect(times.slice(0, 4)).toEqual(["08:00", "12:00", "16:00", "20:00"]);
      expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 28, unit: "drop" });
    }
  }
});

it("keeps one morning and evening cleansing dose and the douching prohibition across Thai word boundaries", () => {
  const source = "ใช้ 1-2 มล. เช้าเย็น เขย่าขวดก่อนใช้ เทลงฝ่ามือ ผสมน้ำเล็กน้อยแล้วถูให้เกิดฟอง ใช้ล้างเฉพาะอวัยวะเพศภายนอก แล้วล้างออกด้วยน้ำสะอาด ห้ามสวนล้างช่องคลอด";
  for (const words of [grouped, split]) {
    for (const input of views(parseWithWords(source, words))) {
      const course = importCanonicalCourse(input);
      expect(course.instruction).toBe(source);
      expect(course.stages).toHaveLength(1);
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(1);
      const member = members[0];
      expect(member.amounts?.[0]?.range).toMatchObject({ low: { value: 1, unit: "mL" }, high: { value: 2, unit: "mL" } });
      expect(member.schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
      const actions = member.syntax!.instructionGraph!.actions.filter(action => action.predicate.lemma !== "use");
      expect(actions.map(action => action.predicate.lemma))
        .toEqual(["shake", "pour", "mix", "rub", "wash", "rinse", "douche"]);
      expect(actions[4].args).toMatchObject([{ role: "site", text: "เฉพาะอวัยวะเพศภายนอก" }]);
      expect(actions[6].polarity).toBe("negate");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ห้ามสวนล้างช่องคลอด");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Do not douche the vagina");
      const days = { ...query, eventClock: { MORN: "08:00", EVE: "18:00" } };
      const times = nextDueDosesDetailed(input, days).map(row => row.time.slice(11, 16));
      expect(times.slice(0, 2)).toEqual(["08:00", "18:00"]);
      expect(calculateTotalUnits({ ...days, dosage: input })).toMatchObject({ totalUnits: 28, unit: "mL", quantityKind: "maximum" });
    }
  }
});

it("keeps unknown words intact when their fragments lack a lexical governor", () => {
  for (const text of ["อาจ", "น้ำตา", "น้ำยา", "ยาซอร์บิกซ์", "หยอดตากลมๆ"]) {
    const parts = [{ segment: text, index: 0 }];
    const split = thaiWordSegmenter(() => parts);
    expect(split(text)).toBe(parts);
  }
});

it("leaves trailing digits attached to the final word until a unit is available", () => {
  for (const segment of [thaiWordSegmenter(), thaiWordSegmenter(text => [{ segment: text, index: 0 }])]) {
    expect(Array.from(segment("หยอดตาซ้าย๑"))).toEqual([
      { segment: "หยอด", index: 0 }, { segment: "ตาซ้าย๑", index: 4 }
    ]);
    expect(Array.from(segment("ล้างมือ30"))).toEqual([
      { segment: "ล้าง", index: 0 }, { segment: "มือ30", index: 4 }
    ]);
    for (const word of ["น้ำยา5", "น้ำตา5", "ยาซอร์บิกซ์5", "หยอดตากลมๆ5"]) {
      expect(Array.from(segment(word))).toEqual([{ segment: word, index: 0 }]);
    }
  }
});

it.each([
  ["หยอดตาขวา๑ หยด ก่อนนอน", "right eye", 1, { anchors: ["HS"] }],
  ["หยอดตาซ้าย1 หยด วันละ2 ครั้ง", "left eye", 1, { frequency: 2, period: 1, periodUnit: "d" }],
  ["หยอดตาข้างละ1 หยด วันละ2 ครั้ง", "both eyes", 1, { frequency: 2, period: 1, periodUnit: "d" }],
  ["หยอดหูขวา3 หยด ก่อนนอน", "right ear", 3, { anchors: ["HS"] }]
] as const)("preserves the grouped organ, dose and cadence in %s", (source, site, value, recurrence) => {
  for (const input of views(parseWithWords(source, []))) {
    const course = importCanonicalCourse(input);
    expect(course.instruction).toBe(source);
    expect(course.stages[0].administrations).toMatchObject([{ method: { text: "Instill" }, target: { text: site },
      amounts: [{ quantity: { unit: "drop", value } }], schedule: { recurrence } }]);
  }
});

it.each([
  ["รับประทานครั้งละ๑ ๑/๒ เม็ด วันละ๒ ครั้ง", 1.5],
  ["ให้รับประทานครั้งละ1 เม็ด วันละ2 ครั้ง", 1]
] as const)("recognizes the complete grouped medication verb in %s", (source, value) => {
  for (const input of views(parseWithWords(source, []))) {
    expect(importCanonicalCourse(input).stages[0].administrations).toMatchObject([{ method: { text: "Take" },
      amounts: [{ quantity: { value, unit: "tab" } }], schedule: { recurrence: { frequency: 2, period: 1, periodUnit: "d" } } }]);
    expect(calculateTotalUnits({ ...query, dosage: input })).toMatchObject({ totalUnits: 14 * value, unit: "tab" });
  }
});

it("retains the procedure and the following grouped medication separately", () => {
  for (const input of views(parseWithWords("รอ5 นาที แล้วหยอดตาซ้าย1 หยด", []))) {
    const members = [];
    for (const stage of importCanonicalCourse(input).stages) members.push(...stage.administrations);
    expect(members).toMatchObject([
      { syntax: { instructionGraph: { actions: [{ predicate: { lemma: "wait" },
        args: [{ role: "duration", quantity: { value: 5, unit: "min" } }] }] } } },
      { method: { text: "Instill" }, target: { text: "left eye" }, amounts: [{ quantity: { value: 1, unit: "drop" } }] }
    ]);
  }
});

it("keeps a grouped Measure verb and the exact decimal source", () => {
  const source = "ตวงยา๑.๕ มล.";
  for (const input of views(parseWithWords(source, []))) {
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    const amount = member.syntax?.instructionGraph?.actions[0];
    expect(amount?.predicate.lemma).toBe("measure");
    expect(amount?.args.find(arg => arg.role === "amount")).toMatchObject({
      text: "๑.๕ มล", quantity: { value: 1.5, unit: "mL" }, span: { start: 5, end: 11 }
    });
  }
});

it("preserves both daily amounts when a platform joins a unit with a daypart", () => {
  const parsed = parseWithWords("กินครึ่งเม็ดเช้า 1 เม็ดเย็น", ["กิน ครึ่ง เม็ด เช้า", "เม็ดเย็น"]);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const data of views(parsed)) {
    const members = importCanonicalCourse(data).stages[0].administrations;
    expect(members.map(m => m.amounts?.[0]?.quantity?.value)).toEqual([0.5, 1]);
    expect(members.map(m => m.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["EVE"]]);
    expect(calculateTotalUnits({ ...query, dosage: data }).totalUnits).toBe(10.5);
  }
});

it("keeps the measured phase change and the side selected by the original eye instruction", () => {
  const source = "หยอดตาขวา 1 หยด ทุก 2 ชั่วโมง 7 วัน แล้วลดเหลือวันละ 4 ครั้ง อีก 7 วัน";
  const parsed = parseWithWords(source, ["หยอดตาขวา", "ทุก", "ชั่วโมง", "แล้ว ลดเหลือ วัน ละ", "อีก"]);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const data of views(parsed)) {
    const stages = importCanonicalCourse(data).stages;
    expect(stages).toHaveLength(2);
    expect(stages[0].administrations[0].schedule?.recurrence?.period).toBe(2);
    expect(stages[1].administrations[0].schedule?.recurrence?.frequency).toBe(4);
    expect(calculateTotalUnits({ ...query, dosage: data, durationValue: 14 }).totalUnits).toBe(112);
  }
});

it("keeps a pressure action when the platform joins its verb to the anatomical noun", () => {
  const source = "กดรูเปิดท่อน้ำตา 1 นาที.";
  for (const cut of ["กดรู เปิด ท่อ น้ำ ตา", "กด รู เปิด ท่อ น้ำตา"]) {
    const result = parseWithWords(source, [cut, "นาที"]);
    expect(result.meta.leftoverText).toBeUndefined();
    const member = result.meta.canonical.course!.stages[0].administrations[0];
    expect(member.syntax!.instructionGraph!.actions).toMatchObject([{
      predicate: { lemma: "press" },
      args: [{ role: "object", text: "รูเปิดท่อน้ำตา" },
        { role: "duration", quantity: { value: 1, unit: "min" } }]
    }]);
    expect(member.amounts).toBeUndefined();
  }
});

it.each([
  { parts: ["ทุก", "วัน", "อังคารถ้าเวียน", "ศีรษะ"], expected: ["ทุก", "วัน", "อังคาร", "ถ้า", "เวียนศีรษะ"] },
  { parts: ["หากเวียน", "ศีรษะ"], expected: ["หาก", "เวียนศีรษะ"] }
])("restores a conditional marker across a platform cut inside the finding $parts", ({ parts, expected }) => {
  const source = parts.join("");
  const split = thaiWordSegmenter(() => parts.map((segment, i) => ({
    segment, index: parts.slice(0, i).join("").length
  })));
  const words = Array.from(split(source));
  expect(words.map(w => w.segment)).toEqual(expected);
  for (const word of words)
    expect(source.slice(word.index, word.index + word.segment.length)).toBe(word.segment);
});

it.each([
  { words: ["หัก", "บด"] },
  { words: ["ทุบ", "เคี้ยว"] }
])("preserves the lexical boundaries of adjacent activity words $words", ({ words }) => {
  const source = words.join("");
  const split = thaiWordSegmenter(text => [{ segment: text, index: 0 }]);
  expect(Array.from(split(source))).toEqual([
    { segment: words[0], index: 0 }, { segment: words[1], index: words[0].length }
  ]);
  const noun = "เครื่อง" + words[1];
  expect(Array.from(split(noun))).toEqual([{ segment: noun, index: 0 }]);
});

it("keeps a calendar onset executable when a word breaker divides its marker", () => {
  const source = "รับประทาน 1 เม็ด ทุกวัน วันที่ 28/9/2569 เป็นต้นไป";
  for (const marker of ["เป็นต้น ไป", "เป็น ต้น ไป", "เป็นต้นไป"]) {
    const parsed = parseWithWords(source, ["รับ ประทาน", "เม็ด", "ทุก วัน", "วัน ที่", marker]);
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.items[0].fhir.timing?.repeat?.boundsPeriod?.start).toBe("2026-09-28");
    for (const dosage of views(parsed)) {
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: 7, unit: "tab" });
    }
  }
});

it.each([
  ["วันละมากกว่า 3 ครั้ง", "วัน ละมา กก ว่า"],
  ["วันละมากกว่า 3 ครั้ง", "วัน ละ มากกว่า"],
  ["สัปดาห์ละมากกว่าสามครั้ง", "สัปดาห์ ละมา กก ว่า สาม ครั้ง"],
  ["เดือนละมากกว่า 3 ครั้ง", "เดือน ละมา กก ว่า"]
])("keeps a distributive comparator and its observed count together in %s (%s)", (count, partition) => {
  const reason = "อาเจียน" + count;
  const source = "กิน 1 เม็ด ทุก 6 ชั่วโมง ถ้า" + reason + " ไม่เกิน 2 ครั้ง";
  const parsed = parseWithWords(source, ["ถ้า อาเจียน " + partition, "ไม่ เกิน"]);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const input of views(parsed)) {
    const course = importCanonicalCourse(input);
    expect(course.instruction).toBe(source);
    expect(course.stages.map(s => s.administrations.length)).toEqual([1]);
    const row = course.stages[0].administrations[0];
    expect(row.syntax?.prn?.reasons?.map(r => r.text)).toEqual([reason]);
    expect(row.schedule?.recurrence).toMatchObject({ countMax: 2, period: 6, periodUnit: "h" });
    expect(row.schedule?.recurrence?.occurrenceCap).toBeUndefined();
    expect(nextDueDosesDetailed(input, query).map(d => d.asNeeded)).toEqual([true, true]);
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(2);
  }
});
