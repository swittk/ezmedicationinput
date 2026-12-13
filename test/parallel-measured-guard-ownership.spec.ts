import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, getInstructionActionLocaleAdapter, importCanonicalCourse, nextDueDoses, parseSig,
  registerInstructionActionLocaleAdapter, toFhirR5Dosages
} from "../src";
import type { MedicationCondition } from "../src";

const pressure = "ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ดทุกเช้า 7 วัน";
const fever = "ถ้าไข้สูงกว่า 38 ให้กิน 3 เม็ดทุกเช้า 5 วัน";
const pulse = "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ดทุกเย็น 3 วัน";
const temperature = "If temperature > 38, take 3 tablets every morning for 5 days";
const evening = "If pulse < 60, take 2 tablets every evening for 3 days";
const from = "2027-01-04T00:00:00Z";
const query = {
  from, orderedAt: from, timeZone: "UTC", limit: 4, eventClock: { MORN: "08:00", EVE: "18:00" },
  durationValue: 1, durationUnit: FhirPeriodUnit.Day, evaluateCondition: () => true
};

function views(text: string, locale: string, leftover?: string) {
  const result = parseSig(text, { locale });
  if (leftover) expect(result.meta.leftoverText).toBe(leftover);
  const full = toFhirR5Dosages(result.fhir, result.course);
  return [result.meta.canonical.course, result.fhir, result.fhirNext, full].map(value => JSON.parse(JSON.stringify(value)));
}

it.each(["; ", ". ", ", ", " "])("keeps the measured guard and endpoint with each command across %j", separator => {
  for (const locale of ["en", "th"]) {
    const th = locale === "th";
    const end = th ? "หรือจนกว่าจะดีขึ้น" : "or until symptoms improve";
    const members = th ? [pressure + end, fever, pulse] :
      ["If SBP < 90, take 1 tablet every morning for 7 days " + end, temperature, evening];
    for (const dosage of views(members.join(separator), locale)) {
      const saved = JSON.stringify(dosage);
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(3);
      const names = th ? ["sbp", "ไข้", "ชีพจร"] : ["sbp", "temperature", "pulse"];
      for (let i = 0; i < rows.length; i++) {
        expect(rows[i]).toMatchObject({
          predicate: { kind: "measurement", name: names[i], operation: i === 1 ? "gt" : "lt", value: [90, 38, 60][i] },
          amounts: [{ quantity: { value: [1, 3, 2][i], unit: "tab" } }],
          schedule: { recurrence: {
            anchors: [i === 2 ? "EVE" : "MORN"], courseLength: { value: [7, 5, 3][i], unit: expect.stringMatching(/^(d|days)$/) }
          } }
        });
        expect(rows[i].choice).toBeUndefined();
        if (i === 0) expect(rows[i].phaseEnd).toMatchObject({ anchor: "unresolved", description: end });
        else expect(rows[i].phaseEnd).toBeUndefined();
      }
      expect(() => nextDueDoses(dosage, query)).toThrow(/RelativeTime/);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(/RelativeTime/);
      expect(JSON.stringify(dosage)).toBe(saved);
    }
  }
});

it.each([["en", temperature, evening], ["th", fever, pulse]])(
  "executes adjacent measured commands independently in %s", (locale, first, second) => {
    for (const dosage of views(first + " " + second, locale)) {
      for (const [temp, rate, expected] of [[39, 59, 5], [38, 59, 2], [39, 60, 3], [38, 60, 0]]) {
        const evaluateCondition = (condition: MedicationCondition) => condition.kind === "measurement" &&
          (condition.operation === "gt" ? temp > condition.value : rate < condition.value);
        expect(calculateTotalUnits({ ...query, dosage, evaluateCondition }).totalUnits).toBe(expected);
      }
    }
  });

it("leaves an incomplete endpoint unresolved and retains the two preceding predicates", () => {
  for (const dosage of views(pulse + " " + pressure + "หรือจนกว่า", "th", "หรือ จนกว่า")) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.predicate)).toMatchObject([
      { name: "ชีพจร", value: 60 }, { name: "sbp", value: 90 }
    ]);
    for (const row of rows) expect(row.phaseEnd).toBeUndefined();
  }
});

it("allows an embedded IF in a measurement name", () => {
  for (const dosage of views("If serum IF level > 5, take 1 tablet every morning for 3 days", "en")) {
    expect(importCanonicalCourse(dosage).stages[0].administrations[0].predicate)
      .toMatchObject({ kind: "measurement", name: "serum if level", operation: "gt", value: 5 });
  }
});

const morning = "If SBP < 90, take 1 tablet every morning for 7 days";
it.each([
  ["th", pressure, "หรือกิน 3 เม็ดก่อนนอน", pulse, "HS"],
  ["th", pressure, "หรือกิน 3 เม็ดวันละครั้ง", pulse, ""],
  ["th", pressure, "หรือกิน 3 เม็ดวันละครั้ง,", pulse, ""],
  ["th", pressure, "หรือกิน 3 เม็ดวันละครั้ง และ", pulse, ""],
  ["th", pressure, "หรือกิน 3 เม็ดทุกเช้า", pulse, "MORN"],
  ["en", morning, " or take 3 tablets at bedtime", evening, "HS"],
  ["en", morning, " or take 3 tablets once daily", evening, ""],
  ["en", morning, " or take 3 tablets once daily,", evening, ""],
  ["en", morning, " or take 3 tablets once daily and", evening, ""],
  ["en", morning, " or take 3 tablets every morning", evening, "MORN"]
])("closes both alternatives before the next fronted measurement (%s, %s%s)", (locale, first, option, second, anchor) => {
  for (const dosage of views(first + option + " " + second, locale)) {
    const saved = JSON.stringify(dosage);
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 3, 2]);
    expect(rows.map(r => r.predicate)).toMatchObject([
      { kind: "measurement", name: "sbp", operation: "lt", value: 90 },
      { kind: "measurement", name: "sbp", operation: "lt", value: 90 },
      { kind: "measurement", name: locale === "th" ? "ชีพจร" : "pulse", operation: "lt", value: 60 }
    ]);
    const times = rows.map(r => r.schedule?.recurrence);
    expect(times.map(t => t?.courseLength?.value)).toEqual([7, undefined, 3]);
    expect(times[0]?.anchors).toEqual(["MORN"]);
    expect(times[2]?.anchors).toEqual(["EVE"]);
    if (anchor) expect(times[1]?.anchors).toEqual([anchor]);
    else expect(times[1]).toMatchObject({ frequency: 1, period: 1 });
    const [a, b, c] = rows.map(r => r.choice);
    expect(c).toBeUndefined();
    expect(a!.groupId).toBe(b!.groupId);
    expect(a!.branchId).not.toBe(b!.branchId);
    for (const [choice, amount] of [[a!, 1], [b!, 3]] as const) {
      const selected = { ...query, eventClock: { ...query.eventClock, HS: "22:00" },
        alternativeChoices: { [choice.groupId]: choice.branchId } };
      for (const [sbp, rate] of [[89, 59], [89, 60], [90, 59], [90, 60]]) {
        const evaluateCondition = (p: MedicationCondition) => p.kind === "measurement" &&
          (p.name === "sbp" ? sbp : rate) < p.value;
        expect(calculateTotalUnits({ ...selected, evaluateCondition, dosage }).totalUnits)
          .toEqual((sbp < 90 ? amount : 0) + (rate < 60 ? 2 : 0));
      }
    }
    expect(JSON.stringify(dosage)).toBe(saved);
  }
});

it.each([
  ["en", "If SBP < 90, take 1 tablet every morning If pulse < 60, take 2 tablets every evening or take 3 tablets at bedtime", "pulse"],
  ["th", "ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ดทุกเช้า ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ดทุกเย็นหรือกิน 3 เม็ดก่อนนอน", "ชีพจร"]
])("keeps both alternatives inside the second comparison in %s", (locale, source, name) => {
  const stock = views(source, locale);
  const adapter = getInstructionActionLocaleAdapter(locale);
  let registered;
  try {
    registerInstructionActionLocaleAdapter({ ...adapter, render(...args) { return adapter.render(...args); } });
    registered = views(source, locale);
  } finally {
    registerInstructionActionLocaleAdapter(adapter);
  }
  for (const dosage of [...stock, ...registered]) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(s => s.administrations);
    expect(rows.map(r => r.predicate)).toMatchObject([
      { kind: "measurement", name: "sbp", value: 90 },
      { kind: "measurement", name, value: 60 },
      { kind: "measurement", name, value: 60 }
    ]);
    expect(rows.map(r => r.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["EVE"], ["HS"]]);
    const [first, a, b] = rows.map(r => r.choice);
    expect(first).toBeUndefined();
    expect(a!.groupId).toBe(b!.groupId);
    expect(a!.branchId).not.toBe(b!.branchId);
    for (const [choice, amount] of [[a!, 2], [b!, 3]] as const) {
      for (const [sbp, rate] of [[89, 59], [89, 60], [90, 59], [90, 60]]) {
        const evaluateCondition = (p: MedicationCondition) => p.kind === "measurement" &&
          (p.name === "sbp" ? sbp : rate) < p.value;
        expect(calculateTotalUnits({ ...query, dosage, evaluateCondition, eventClock: { ...query.eventClock, HS: "22:00" },
          alternativeChoices: { [choice.groupId]: choice.branchId } }).totalUnits)
          .toEqual((sbp < 90 ? 1 : 0) + (rate < 60 ? amount : 0));
      }
    }
  }
}, 30000);

it.each([
  ["en", "If SBP < 90, take 1 tablet every morning and 2 tablets every evening If pulse < 60, take 3 tablets at bedtime", "EVE"],
  ["en", "If SBP < 90, take 1 tablet every morning and take 2 tablets at noon, If pulse < 60, take 3 tablets at bedtime", "NOON"],
  ["th", "ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ดทุกเช้าและ 2 เม็ดตอนเที่ยง ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 3 เม็ดก่อนนอน", "NOON"]
])("closes a shared measurement before a new measured command in %s (%s)", (locale, source, time) => {
  for (const dosage of views(source, locale)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.predicate)).toMatchObject([
      { name: "sbp", operation: "lt", value: 90 },
      { name: "sbp", operation: "lt", value: 90 },
      { name: locale === "th" ? "ชีพจร" : "pulse", operation: "lt", value: 60 }
    ]);
    expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["MORN"], [time], ["HS"]]);
    expect(rows.map(row => row.amounts?.[0].quantity?.value)).toEqual([1, 2, 3]);
    expect(rows.every(row => !row.choice)).toBe(true);
    for (const [sbp, rate] of [[89, 59], [89, 60], [90, 59], [90, 60]]) {
      const evaluateCondition = (p: MedicationCondition) => p.kind === "measurement" &&
        (p.name === "sbp" ? sbp : rate) < p.value;
      const eventClock = { ...query.eventClock, NOON: "12:00", HS: "22:00" };
      expect(calculateTotalUnits({ ...query, dosage, evaluateCondition, eventClock }).totalUnits)
        .toBe((sbp < 90 ? 3 : 0) + (rate < 60 ? 3 : 0));
    }
  }
}, 30000);

it("retains the choice of measured dose when only the first alternative names the Method", () => {
  const source = "If SBP < 90, take 1 tablet every morning or 2 tablets every evening If pulse < 60, take 3 tablets at bedtime";
  for (const dosage of views(source, "en")) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    const [a, b, other] = rows.map(r => r.choice);
    expect(rows.map(row => row.predicate)).toMatchObject([{ name: "sbp" }, { name: "sbp" }, { name: "pulse" }]);
    expect(a!.groupId).toBe(b!.groupId);
    expect(a!.branchId).not.toBe(b!.branchId);
    expect(other).toBeUndefined();
    for (const [choice, amount] of [[a!, 1], [b!, 2]] as const) {
      const eventClock = { ...query.eventClock, HS: "22:00" };
      expect(calculateTotalUnits({ ...query, dosage, eventClock,
        alternativeChoices: { [choice.groupId]: choice.branchId } }).totalUnits).toBe(amount + 3);
    }
  }
});

it.each([
  ["en", "If SBP < 90, take 1 tablet every morning and 2 tablets at noon and 4 tablets every evening If pulse < 60, take 3 tablets at bedtime"],
  ["th", "ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ดทุกเช้าและ 2 เม็ดตอนเที่ยงและ 4 เม็ดทุกเย็น ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 3 เม็ดก่อนนอน"]
])("binds one Method to all three measured positions before another comparison in %s", (locale, source) => {
  const stock = views(source, locale);
  const adapter = getInstructionActionLocaleAdapter(locale);
  let observed;
  try {
    registerInstructionActionLocaleAdapter({ ...adapter, render(...args) { return adapter.render(...args); } });
    observed = views(source, locale);
  } finally {
    registerInstructionActionLocaleAdapter(adapter);
  }
  for (const dosage of [...stock, ...observed]) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(r => r.predicate)).toMatchObject([
      { name: "sbp", value: 90 }, { name: "sbp", value: 90 }, { name: "sbp", value: 90 },
      { name: locale === "th" ? "ชีพจร" : "pulse", value: 60 }
    ]);
    expect(rows.map(r => r.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["NOON"], ["EVE"], ["HS"]]);
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 2, 4, 3]);
    const eventClock = { ...query.eventClock, NOON: "12:00", HS: "22:00" };
    for (const [sbp, rate] of [[89, 59], [89, 60], [90, 59], [90, 60]]) {
      const evaluateCondition = (p: MedicationCondition) => p.kind === "measurement" &&
        (p.name === "sbp" ? sbp : rate) < p.value;
      expect(calculateTotalUnits({ ...query, dosage, evaluateCondition, eventClock }).totalUnits)
        .toBe((sbp < 90 ? 7 : 0) + (rate < 60 ? 3 : 0));
    }
  }
}, 30000);

it.each([
  ["If SBP < 90, take 1 tablet every morning and 2 tablets every evening",
    "If pulse < 60, take 3 tablets at noon and 4 tablets at bedtime", "sbp", "pulse", false],
  ["If pulse < 60, take 1 tablet every morning or take 2 tablets every evening",
    "If SBP < 90, take 3 tablets at noon and take 4 tablets at bedtime", "pulse", "sbp", true]
] as const)("closes all positions under their own measurement in %s", (first, second, a, b, alternative) => {
  for (const delimiter of [" ", ", ", ". ", "; "]) for (const dosage of views(first + delimiter + second, "en")) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(r => r.predicate)).toMatchObject([a, a, b, b].map(name => ({ kind: "measurement", name })));
    expect(rows.map(r => r.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["EVE"], ["NOON"], ["HS"]]);
    expect(rows.map(r => !!r.choice)).toEqual([alternative, alternative, false, false]);
    for (const index of alternative ? [0, 1] : [0]) {
      const choice = rows[index].choice;
      const alternativeChoices = choice ? { [choice.groupId]: choice.branchId } : undefined;
      for (const active of [a, b, "both", "neither"]) {
        const evaluateCondition = (p: MedicationCondition) => p.kind === "measurement" &&
          (active === "both" || active === p.name);
        const total = (active === a || active === "both" ? (alternative ? index + 1 : 3) : 0) +
          (active === b || active === "both" ? 7 : 0);
        expect(calculateTotalUnits({ ...query, dosage, evaluateCondition, alternativeChoices,
          eventClock: { ...query.eventClock, NOON: "12:00", HS: "22:00" } }).totalUnits).toBe(total);
      }
    }
  }
});

const boundedPrograms = [
  ["en", morning, "take 2 tablets every evening for 3 days", "If pulse < 60, take 3 tablets at bedtime for 2 weeks",
    "take 4 tablets at noon for 1 month", " and ", " or ", "pulse"],
  ["th", pressure, "กิน 2 เม็ดทุกเย็น 3 วัน", "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 3 เม็ดก่อนนอน เป็นเวลา 2 สัปดาห์",
    "กิน 4 เม็ดตอนเที่ยง 1 เดือน", "และ", "หรือ", "ชีพจร"]
] as const;

it.each(boundedPrograms)("separates bounded lists under distinct conditions in %s",
  (locale, first, second, third, fourth, and, or, name) => {
    for (const link of [and, or]) {
      const source = first + link + second + " " + third + link + fourth;
      for (const dosage of views(source, locale)) {
        const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
        expect(rows.map(r => r.predicate)).toMatchObject([
          { name: "sbp" }, { name: "sbp" }, { name }, { name }
        ]);
        expect(rows.map(r => r.schedule?.recurrence?.courseLength?.value)).toEqual([7, 3, 2, 1]);
        const [a, b, c, d] = rows.map(r => r.choice);
        if (link === or) {
          expect(a!.groupId).toBe(b!.groupId);
          expect(c!.groupId).toBe(d!.groupId);
          expect(a!.groupId).not.toBe(c!.groupId);
          expect(a!.branchId).not.toBe(b!.branchId);
          expect(c!.branchId).not.toBe(d!.branchId);
        } else expect([a, b, c, d]).toEqual([undefined, undefined, undefined, undefined]);
        for (const left of link === or ? [a, b] : [undefined]) {
          for (const right of link === or ? [c, d] : [undefined]) {
            const alternativeChoices = left && right
              ? { [left.groupId]: left.branchId, [right.groupId]: right.branchId } : undefined;
            const lowPressure = !left ? 13 : left === a ? 7 : 6;
            const lowPulse = !right ? 98 : right === c ? 42 : 56;
            for (const active of [[], ["sbp"], [name], ["sbp", name]]) {
              const evaluateCondition = (p: MedicationCondition) => p.kind === "measurement" && active.includes(p.name);
              const total = calculateTotalUnits({ ...query, eventClock: { ...query.eventClock, HS: "22:00", NOON: "12:00" },
                durationValue: 14, alternativeChoices, evaluateCondition, dosage });
              expect(total.totalUnits).toBe((active.includes("sbp") ? lowPressure : 0) + (active.includes(name) ? lowPulse : 0));
            }
          }
        }
      }
    }
  });

it.each(boundedPrograms)("shares a trailing duration only within its measured command in %s",
  (locale, first, _second, _third, _fourth, and, or, name) => {
    const th = locale === "th";
    const evening = th ? "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ดทุกเย็น" :
      "If pulse < 60, take 2 tablets every evening";
    const bedtime = th ? "กิน 3 เม็ดก่อนนอน 3 วัน" : "take 3 tablets at bedtime for 3 days";
    for (const link of [and, or]) {
      for (const dosage of views(first + " " + evening + link + bedtime, locale)) {
        const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
        expect(rows.map(r => r.predicate)).toMatchObject([{ name: "sbp" }, { name }, { name }]);
        expect(rows.map(r => r.schedule?.recurrence?.courseLength?.value)).toEqual([7, 3, 3]);
        const [, a, b] = rows.map(r => r.choice);
        if (link === or) {
          expect(a!.groupId).toBe(b!.groupId);
          expect(a!.branchId).not.toBe(b!.branchId);
        } else expect([a, b]).toEqual([undefined, undefined]);
        for (const choice of link === or ? [a, b] : [undefined]) {
          const options = { ...query, dosage, durationValue: 10, limit: 20,
            eventClock: { ...query.eventClock, HS: "22:00" },
            alternativeChoices: choice && { [choice.groupId]: choice.branchId } };
          expect(calculateTotalUnits(options).totalUnits).toBe(!choice ? 22 : choice === a ? 13 : 16);
          expect(nextDueDoses(dosage, options).map(time => time.slice(5, 10))).toEqual([
            ...Array(choice ? 2 : 3).fill("01-04"), ...Array(choice ? 2 : 3).fill("01-05"),
            ...Array(choice ? 2 : 3).fill("01-06"), "01-07", "01-08", "01-09", "01-10"
          ]);
        }
      }
    }
  });

it.each([" ", ", ", ". ", "; "])("keeps each comparison's own interval and count across %j", separator => {
  for (const locale of ["en", "th"]) {
    const th = locale === "th";
    const names = th ? ["sbp", "ชีพจร", "ไข้"] : ["sbp", "pulse", "temperature"];
    const commands = th ? [
      "ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ด", "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ด", "ถ้าไข้สูงกว่า 38 ให้กิน 3 เม็ด"
    ] : ["If SBP < 90, take 1 tablet", "If pulse < 60, take 2 tablets", "If temperature > 38, take 3 tablets"];
    for (const interval of [true, false]) {
      const times = interval ? th ? ["ทุก 8 ชั่วโมง", "ทุก 12 ชั่วโมง"] : [" every 8 hours", " every 12 hours"]
        : th ? ["วันละ 2 ครั้ง", "วันละครั้ง"] : [" twice daily", " once daily"];
      const text = commands.map((command, i) => command + times[i % 2]).join(separator);
      for (const dosage of views(text, locale)) {
        const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
        expect(rows.map(r => r.predicate)).toMatchObject(names.map((name, i) => ({
          kind: "measurement", name, operation: i === 2 ? "gt" : "lt", value: [90, 60, 38][i]
        })));
        expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 2, 3]);
        for (const i of [0, 1, 2]) {
          const evaluateCondition = (p: MedicationCondition) => p.kind === "measurement" && p.name === names[i];
          const total = calculateTotalUnits({ ...query, dosage, evaluateCondition });
          expect(total.totalUnits).toEqual((interval ? [3, 4, 9] : [2, 2, 6])[i]);
        }
      }
    }
  }
});

it.each([" ", ", ", ". ", "; "])("keeps the route on each measured administration across %j", separator => {
  const first = "If SBP < 90, take 1 tablet";
  const next = "If pulse < 60, take 2 tablets";
  for (const [am, pm] of [[" orally every morning", " orally every evening"],
    [" every morning by mouth", " every evening by mouth"]]) {
    const text = first + am + " and 3 tablets" + pm + separator + next + pm;
    for (const dosage of views(text, "en")) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 3, 2]);
      expect(rows.map(r => r.route?.coding?.[0].code)).toEqual(["26643006", "26643006", "26643006"]);
      expect(rows.map(r => r.predicate)).toMatchObject([{ name: "sbp" }, { name: "sbp" }, { name: "pulse" }]);
      expect(rows.map(r => r.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["EVE"], ["EVE"]]);
      const evaluateCondition = (p: MedicationCondition) => p.kind === "measurement" && p.name === "sbp";
      expect(calculateTotalUnits({ ...query, dosage, evaluateCondition }).totalUnits).toBe(4);
    }
  }
});

it.each(["en", "th"])("distinguishes untimed amounts and independently bounded cadences in %s", locale => {
  const th = locale === "th";
  const a = th ? "ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ด" : "If SBP < 90, take 1 tablet";
  const b = th ? "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ด" : "If pulse < 60, take 2 tablets";
  const route = th ? " ทางปาก" : " by mouth";
  const x = th ? "วันละ 2 ครั้ง 7 วัน" : " twice daily for 7 days";
  const y = th ? "วันละครั้ง 5 วัน" : " once daily for 5 days";
  for (const text of [a + " " + b, a + route + ", " + b + route, a + route + x + " " + b + route + y]) {
    for (const dosage of views(text, locale)) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows.map(r => r.predicate)).toMatchObject([{ name: "sbp" }, { name: th ? "ชีพจร" : "pulse" }]);
      expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      if (text.endsWith(y)) {
        expect(rows.map(r => r.schedule?.recurrence?.courseLength?.value)).toEqual([7, 5]);
        expect(calculateTotalUnits({ ...query, durationValue: 7, dosage }).totalUnits).toBe(24);
      } else expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(expect.objectContaining({ code: "timing-required" }));
    }
  }
});

it.each(["en", "th"])("binds weekday restrictions to their own measured recipients in %s", locale => {
  const th = locale === "th";
  const a = th ? "ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ดทุกเช้าวันพุธ" :
    "If SBP < 90, take 1 tablet every morning on Wednesdays";
  const b = th ? "3 เม็ดทุกเย็นวันเสาร์" : "3 tablets every evening on Saturdays";
  const c = th ? "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ดทุกเช้าวันพุธ" :
    "If pulse < 60, take 2 tablets every morning on Wednesdays";
  for (const alternative of [false, true]) {
    const link = alternative ? th ? " หรือ " : " or " : th ? " และ " : " and ";
    for (const dosage of views(a + link + b + " " + c, locale)) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows.map(r => r.predicate)).toMatchObject([{ name: "sbp" }, { name: "sbp" }, { name: th ? "ชีพจร" : "pulse" }]);
      expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 3, 2]);
      expect(rows.map(r => r.schedule?.recurrence)).toMatchObject([
        { anchors: ["MORN"], dayOfWeek: ["wed"] }, { anchors: ["EVE"], dayOfWeek: ["sat"] },
        { anchors: ["MORN"], dayOfWeek: ["wed"] }
      ]);
      const week = { ...query, durationValue: 7, dosage };
      expect(rows[2].choice).toBeUndefined();
      if (!alternative) {
        expect(calculateTotalUnits(week).totalUnits).toBe(6);
        const evaluateCondition = (p: MedicationCondition) => p.kind === "measurement" && p.name === "sbp";
        expect(calculateTotalUnits({ ...week, evaluateCondition }).totalUnits).toBe(4);
      } else {
        expect(() => calculateTotalUnits(week)).toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
        expect(rows[0].choice!.groupId).toBe(rows[1].choice!.groupId);
        for (const i of [0, 1]) {
          const choice = rows[i].choice!;
          expect(calculateTotalUnits({ ...week, alternativeChoices: { [choice.groupId]: choice.branchId } }).totalUnits)
            .toBe(i === 0 ? 3 : 5);
        }
      }
    }
  }
});

it.each(["en", "th"])("keeps distinct clocks and course limits under the selected measurement in %s", locale => {
  const th = locale === "th";
  const first = th ? "ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ด" : "If SBP < 90, take 1 tablet";
  const second = th ? "3 เม็ด" : "3 tablets";
  const third = th ? "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ด" : "If pulse < 60, take 2 tablets";
  const am = th ? " เวลา 08:00" : " at 8 am", pm = th ? " เวลา 18:00" : " at 6 pm";
  const long = th ? " เป็นเวลา 7 วัน" : " for 7 days", short = th ? " เป็นเวลา 3 วัน" : " for 3 days";
  const and = th ? " และ " : " and ", or = th ? " หรือ " : " or ";
  for (const [a, link, b, sep, c, lengths, total] of [
    [am + long, and, pm + short, " ", am + short, [7, 3, 3], 22],
    [am + long, or, pm + short, ", ", am + short, [7, 3, 3], undefined],
    [am + long, and, pm, ". ", am + short, [7, undefined, 3], 34],
    [am, and, pm + short, "; ", am + short, [3, 3, 3], 18],
    [long, and, short, " ", short, [7, 3, 3], undefined]
  ] as const) {
    for (const dosage of views(first + a + link + second + b + sep + third + c, locale)) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows.map(r => r.predicate)).toMatchObject([{ name: "sbp" }, { name: "sbp" }, { name: th ? "ชีพจร" : "pulse" }]);
      expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 3, 2]);
      expect(rows.map(r => r.schedule?.recurrence?.courseLength?.value)).toEqual(lengths);
      expect(rows[2].choice).toBeUndefined();
      const week = { ...query, durationValue: 7, dosage };
      if (a === long) {
        expect(() => calculateTotalUnits(week)).toThrow(expect.objectContaining({ code: "timing-required" }));
        continue;
      }
      expect(rows.map(r => r.schedule?.recurrence?.clocks)).toEqual([["08:00:00"], ["18:00:00"], ["08:00:00"]]);
      if (link === or) {
        expect(() => calculateTotalUnits(week)).toThrow(expect.objectContaining({ code: "alternative-choice-required" }));
        for (const i of [0, 1]) {
          const choice = rows[i].choice!;
          expect(calculateTotalUnits({ ...week, alternativeChoices: { [choice.groupId]: choice.branchId } }).totalUnits)
            .toBe(i === 0 ? 13 : 15);
        }
      } else {
        expect(calculateTotalUnits(week).totalUnits).toBe(total);
        const evaluateCondition = (p: MedicationCondition) => p.kind === "measurement" && p.name !== "sbp";
        expect(calculateTotalUnits({ ...week, evaluateCondition }).totalUnits).toBe(6);
      }
    }
  }
});

it.each(["en", "th"])("keeps an earlier weekday local when the next measured dose has none in %s", locale => {
  const text = locale === "th" ?
    "ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ดทุกเช้าวันพุธ และ 3 เม็ดทุกเย็น ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ดทุกเย็นวันเสาร์" :
    "If SBP < 90, take 1 tablet every morning on Wednesdays and 3 tablets every evening " +
    "If pulse < 60, take 2 tablets every evening on Saturdays";
  for (const dosage of views(text, locale)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(r => r.schedule?.recurrence?.dayOfWeek)).toEqual([["wed"], undefined, ["sat"]]);
    expect(rows.map(r => r.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["EVE"], ["EVE"]]);
    const week = { ...query, durationValue: 7, dosage };
    const evaluateCondition = (p: MedicationCondition) => p.kind === "measurement" && p.name === "sbp";
    expect(calculateTotalUnits({ ...week, evaluateCondition }).totalUnits).toBe(22);
    expect(calculateTotalUnits(week).totalUnits).toBe(24);
  }
});

it.each(["en", "th"])("binds each measured site and cadence to its own condition in %s", locale => {
  const th = locale === "th";
  const first = th ? "ถ้าความดันตัวบนต่ำกว่า 90 ให้หยอดตาขวา 1 หยด" :
    "If SBP < 90, instill 1 drop in the right eye";
  const second = th ? "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้หยอดตาซ้าย 2 หยด" :
    "If pulse < 60, instill 2 drops in the left eye";
  const morning = th ? "ทุกเช้า" : " every morning", evening = th ? "ทุกเย็น" : " every evening";
  const twice = th ? "วันละ 2 ครั้ง" : " twice daily", once = th ? "วันละครั้ง" : " once daily";
  const long = th ? " เป็นเวลา 7 วัน" : " for 7 days", short = th ? " เป็นเวลา 3 วัน" : " for 3 days";
  for (const [a, sep, b, right, left] of [
    [twice, " ", once, 14, 14],
    [twice + long, ", ", once + short, 14, 6],
    [morning + long, "; ", evening + short, 7, 6],
    ["", " ", "", 0, 0]
  ] as const) {
    for (const dosage of views(first + a + sep + second + b, locale)) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows.map(r => r.predicate)).toMatchObject([{ name: "sbp" }, { name: th ? "ชีพจร" : "pulse" }]);
      expect(rows.map(r => r.target?.coding?.[0]?.code)).toEqual(["1290032005", "1290031003"]);
      expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 2]);
      const week = { ...query, durationValue: 7, dosage };
      if (!a) {
        expect(() => calculateTotalUnits(week)).toThrow(expect.objectContaining({ code: "timing-required" }));
        continue;
      }
      for (const [mask, total] of [0, right, left, right + left].entries()) {
        const evaluateCondition = (p: MedicationCondition) =>
          p.kind === "measurement" && Boolean(mask & (p.name === "sbp" ? 1 : 2));
        expect(calculateTotalUnits({ ...week, evaluateCondition }).totalUnits).toBe(total);
      }
    }
  }
});

it.each([" ", ", ", ". ", "; "])("binds each trailing need to its own measured command across %j", separator => {
  for (const locale of ["en", "th"]) {
    const th = locale === "th";
    const commands = th ? [
      "ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ด เมื่อจำเป็น",
      "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ด เมื่อจำเป็น",
      "ถ้าไข้สูงกว่า 38 ให้กิน 3 เม็ด เมื่อจำเป็น"
    ] : [
      "If SBP < 90, take 1 tablet as needed",
      "If pulse < 60, take 2 tablets as needed",
      "If temperature > 38, take 3 tablets as needed"
    ];
    const names = th ? ["sbp", "ชีพจร", "ไข้"] : ["sbp", "pulse", "temperature"];
    for (const dosage of views(commands.join(separator), locale)) {
      const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(3);
      for (let i = 0; i < rows.length; i++) {
        expect(rows[i]).toMatchObject({
          amounts: [{ quantity: { value: i + 1, unit: "tab" } }], asNeeded: true,
          predicate: { kind: "measurement", name: names[i], operation: i === 2 ? "gt" : "lt", value: [90, 60, 38][i] },
          syntax: { rawText: commands[i] }
        });
        expect(rows[i].choice).toBeUndefined();
      }
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(/frequency or dosing time/i);
    }
  }
});

it.each([0, 1])("keeps an explicit need local to command %i with registered actions", index => {
  for (const locale of ["en", "th"]) {
    const th = locale === "th";
    const commands = th ? ["ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ด", "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ด"] :
      ["If SBP < 90, take 1 tablet", "If pulse < 60, take 2 tablets"];
    commands[index] += th ? " เมื่อจำเป็น" : " PRN";
    const original = getInstructionActionLocaleAdapter(locale)!;
    try {
      registerInstructionActionLocaleAdapter({ ...original });
      for (const dosage of views(commands.join(" "), locale)) {
        const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
        expect(rows.map(a => a.syntax?.rawText)).toEqual(commands);
        expect(rows[index].asNeeded).toBe(true);
        expect(rows[1 - index].asNeeded).toBeUndefined();
        expect(rows[0].predicate).toMatchObject({ kind: "measurement", name: "sbp" });
        expect(rows[1].predicate).toMatchObject({ kind: "measurement", name: th ? "ชีพจร" : "pulse" });
      }
    } finally {
      registerInstructionActionLocaleAdapter(original);
    }
  }
});

it.each(["en", "th"])("keeps a local need separate from a coordinated measurement in %s", locale => {
  const th = locale === "th";
  const commands = th ? ["ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ด", "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ด"] :
    ["If SBP < 90, take 1 tablet", "If pulse < 60, take 2 tablets"];
  const need = th ? " เมื่อจำเป็น" : " as needed";
  for (const alternative of [false, true]) {
    const link = alternative ? (th ? " หรือ " : " or ") : (th ? " และ " : " and ");
    for (const index of [0, 1]) {
      const parts = commands.slice();
      parts[index] += need;
      for (const dosage of views(parts.join(link), locale)) {
        const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
        expect(rows.map(row => row.syntax?.rawText)).toEqual(parts);
        expect(rows[0]).toMatchObject({ predicate: { name: "sbp", value: 90 }, amounts: [{ quantity: { value: 1 } }] });
        expect(rows[1]).toMatchObject({ predicate: { name: th ? "ชีพจร" : "pulse", value: 60 }, amounts: [{ quantity: { value: 2 } }] });
        expect(rows[index].asNeeded).toBe(true);
        expect(rows[1 - index].asNeeded).toBeUndefined();
        if (alternative) {
          expect(rows[0].choice?.groupId).toBeTruthy();
          expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
          expect(rows[1].choice?.branchId).not.toBe(rows[0].choice?.branchId);
          expect(() => nextDueDoses(dosage, query)).toThrow(/alternativeChoices/);
          expect(() => calculateTotalUnits({ ...query, dosage })).toThrow(/alternativeChoices/);
        } else {
          expect(rows[0].choice).toBeUndefined();
          expect(rows[1].choice).toBeUndefined();
        }
      }
    }
  }
});

it.each(["en", "th"])("keeps both daily doses in one guarded branch of a three-way choice in %s", locale => {
  const th = locale === "th";
  const commands = th ? [
    "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ด เวลา 08:00 เป็นเวลา 3 วัน",
    "ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ด เวลา 08:00 เป็นเวลา 7 วัน และ 3 เม็ด เวลา 18:00 เป็นเวลา 3 วัน",
    "ถ้าไข้สูงกว่า 38 ให้กิน 3 เม็ด วันละ 2 ครั้ง"
  ] : [
    "If pulse < 60, take 2 tablets at 8 am for 3 days",
    "If SBP < 90, take 1 tablet at 8 am for 7 days and 3 tablets at 6 pm for 3 days",
    "If temperature > 38, take 3 tablets twice daily"
  ];
  const names = th ? ["ชีพจร", "sbp", "sbp", "ไข้"] : ["pulse", "sbp", "sbp", "temperature"];
  for (const dosage of views(commands.join(th ? " หรือ " : " or "), locale)) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([2, 1, 3, 3]);
    expect(rows.map(row => row.predicate?.kind === "measurement" && row.predicate.name)).toEqual(names);
    const group = rows[0].choice!.groupId;
    expect(rows.every(row => row.choice?.groupId === group && !row.choice.nested)).toBe(true);
    expect(rows[1].choice!.branchId).toBe(rows[2].choice!.branchId);
    expect(new Set(rows.map(row => row.choice!.branchId)).size).toBe(3);
    for (const [index, units, count] of [[0, 6, 3], [1, 16, 10], [3, 42, 14]]) {
      const options = { ...query, limit: 16, durationValue: 7,
        frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } },
        alternativeChoices: { [group]: rows[index].choice!.branchId } };
      for (const active of [true, false]) {
        const evaluateCondition = (condition: MedicationCondition) => condition.kind === "measurement" &&
          (condition.name === names[index]) === active;
        const selected = { ...options, evaluateCondition };
        expect(calculateTotalUnits({ ...selected, dosage }).totalUnits).toBe(active ? units : 0);
        expect(nextDueDoses(dosage, selected).filter(date => date < "2027-01-11")).toHaveLength(active ? count : 0);
      }
    }
  }
});

it.each(["en", "th"])("keeps the selected finding with its own measured administration in %s", locale => {
  const th = locale === "th";
  const commands = th ? ["ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ด", "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ด"] :
    ["If SBP < 90, take 1 tablet", "If pulse < 60, take 2 tablets"];
  const reasons = th ? ["ปวด", "มีไข้"] : ["pain", "fever"];
  const original = getInstructionActionLocaleAdapter(locale)!;
  for (const link of [" ", th ? " และ " : " and ", th ? " หรือ " : " or "]) {
    for (const both of [true, false]) {
      const parts = commands.map((command, i) => !both && !i ? command :
        command + (th ? " เมื่อ" : " as needed for ") + reasons[i]);
      try {
        if (!both) registerInstructionActionLocaleAdapter({ ...original });
        for (const dosage of views(parts.join(link), locale)) {
          const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
          expect(rows.map(row => row.syntax?.rawText)).toEqual(parts);
          expect(rows[0]).toMatchObject({ predicate: { name: "sbp", value: 90 }, amounts: [{ quantity: { value: 1 } }] });
          expect(rows[1]).toMatchObject({ predicate: { name: th ? "ชีพจร" : "pulse", value: 60 }, amounts: [{ quantity: { value: 2 } }] });
          expect(rows.map(row => row.asNeeded)).toEqual([both || undefined, true]);
          expect(rows.map(row => row.syntax?.prn?.reason?.text)).toEqual([both ? reasons[0] : undefined, reasons[1]]);
          expect(rows.map(row => row.syntax?.prn?.reason?.coding?.code)).toEqual([both ? "22253000" : undefined, "386661006"]);
          if (link === (th ? " หรือ " : " or ")) {
            expect(rows[0].choice?.groupId).toBeTruthy();
            expect(rows[0].choice?.groupId).toBe(rows[1].choice?.groupId);
            expect(rows[0].choice?.branchId).not.toBe(rows[1].choice?.branchId);
            expect(() => nextDueDoses(dosage, query)).toThrow(/alternativeChoices/);
          } else {
            expect(rows.every(row => !row.choice)).toBe(true);
            expect(nextDueDoses(dosage, query)).toEqual([]);
          }
        }
      } finally {
        if (!both) registerInstructionActionLocaleAdapter(original);
      }
    }
  }
});

it("preserves a clinic's own finding codes across adjacent measured commands", () => {
  const source = "ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ด เมื่อปวด ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ด เมื่อมีไข้";
  const p = parseSig(source, { locale: "th", prnReasonMap: {
    ปวด: { text: "ปวด", coding: { system: "urn:clinic", code: "ache" } },
    มีไข้: { text: "มีไข้", coding: { system: "urn:clinic", code: "high-temp" } }
  } });
  for (const dosage of [p.meta.canonical.course, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(dosage))).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => row.syntax?.prn?.reason?.coding)).toMatchObject([
      { system: "urn:clinic", code: "ache" }, { system: "urn:clinic", code: "high-temp" }
    ]);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
  }
});

it.each(["en", "th"])("keeps each fronted indication on its own measured action in %s", locale => {
  const th = locale === "th";
  const parts = th ? ["ถ้าเวียนศีรษะหยอดตาขวา 1 หยดทุกเช้า", "ถ้าคลื่นไส้หยอดตาซ้าย 2 หยดทุกเย็น"] :
    ["If dizzy, instill 1 drop in the right eye every morning", "If nauseated, instill 2 drops in the left eye every evening"];
  const original = getInstructionActionLocaleAdapter(locale)!;
  for (const link of [" ", ", ", "; ", ". ", th ? " และ " : " and ", th ? " หรือ " : " or "]) {
    const alternative = link === (th ? " หรือ " : " or ");
    try {
      if (alternative) registerInstructionActionLocaleAdapter({ ...original });
      for (const dosage of views(parts.join(link), locale)) {
        const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
        expect(rows.map(a => a.amounts?.[0]?.quantity?.value)).toEqual([1, 2]);
        expect(rows.map(a => a.syntax?.prn?.reasons?.map(r => r.text))).toEqual(
          th ? [["เวียนศีรษะ"], ["คลื่นไส้"]] : [["dizziness"], ["nauseated"]]);
        expect(rows.map(a => a.target?.coding?.[0]?.code)).toEqual(["1290032005", "1290031003"]);
        expect(rows.map(a => a.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["EVE"]]);
        expect(rows.every(a => a.asNeeded && !a.predicate)).toBe(true);
        if (alternative) {
          expect(rows[0].choice?.groupId).toBeTruthy();
          expect(rows[1].choice?.groupId).toBe(rows[0].choice?.groupId);
          expect(rows[1].choice?.branchId).not.toBe(rows[0].choice?.branchId);
        } else expect(rows.every(a => !a.choice)).toBe(true);
      }
    } finally {
      if (alternative) registerInstructionActionLocaleAdapter(original);
    }
  }
});

it("preserves the authored indication and clinic lookup for each adjacent action in either order", () => {
  const original = getInstructionActionLocaleAdapter("en")!;
  const parts = ["If dizzy, take 1 tablet twice daily", "If nauseated, take 2 tablets once daily"];
  try {
    registerInstructionActionLocaleAdapter({ ...original });
    for (const order of [[0, 1], [1, 0]]) {
      const source = order.map(i => parts[i]);
      const calls: string[] = [];
      const parsed = parseSig(source.join(" "), { prnReasonResolvers: request => {
        calls.push(request.text);
        return { text: request.text, coding: { system: "urn:clinic", code: "clinic-" + request.text } };
      } });
      expect(parsed.meta.leftoverText).toBeFalsy();
      expect(calls).toEqual(order.map(i => ["dizziness", "nauseated"][i]));
      const course = parsed.meta.canonical.course!;
      expect(course.stages.flatMap(s => s.administrations).map(a => a.syntax?.rawText)).toEqual(source);
      for (const dosage of [course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]) {
        const rows = importCanonicalCourse(JSON.parse(JSON.stringify(dosage))).stages.flatMap(s => s.administrations);
        expect(rows.map(a => a.amounts?.[0]?.quantity?.value)).toEqual(order.map(i => i + 1));
        expect(rows.map(a => a.schedule?.recurrence?.frequency)).toEqual(order.map(i => 2 - i));
        expect(rows.map(a => a.syntax?.prn?.reason?.coding?.code)).toEqual(calls.map(text => "clinic-" + text));
      }
    }
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});

it("does not infer a second administration from a trailing indication alone", () => {
  const course = parseSig("If dizzy, take 1 tablet if nauseated").meta.canonical.course!;
  const rows = course.stages.flatMap(stage => stage.administrations);
  expect(rows).toHaveLength(1);
  expect(rows[0].syntax?.prn?.reasons?.map(r => r.text)).toEqual(["dizziness", "nauseated"]);
});

it.each(["en", "th"])("keeps a symptom and a numeric threshold on separate timed doses in %s", locale => {
  const th = locale === "th";
  const indication = th ? "ถ้าเวียนศีรษะกิน 1 เม็ดทุกเช้า" : "If dizzy, take 1 tablet every morning";
  const threshold = th ? "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ดทุกเย็น" :
    "If pulse < 60, take 2 tablets every evening";
  const original = getInstructionActionLocaleAdapter(locale)!;
  for (const order of [[indication, threshold], [threshold, indication]]) {
    const first = order[0] === indication ? 0 : 1;
    for (const link of [" ", th ? " และ " : " and ", th ? " หรือ " : " or "]) {
      const choice = link === (th ? " หรือ " : " or ");
      try {
        if (first || choice) registerInstructionActionLocaleAdapter({ ...original });
        for (const dosage of views(order.join(link), locale)) {
          const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
          expect(rows).toHaveLength(2);
          const prn = rows[first], pulse = rows[1 - first];
          expect(prn).toMatchObject({
            amounts: [{ quantity: { value: 1, unit: "tab" } }], asNeeded: true,
            syntax: { prn: { reason: { coding: { code: "404640003" } } } },
            schedule: { recurrence: { anchors: ["MORN"] } }
          });
          expect(prn.predicate).toBeUndefined();
          expect(pulse).toMatchObject({
            amounts: [{ quantity: { value: 2, unit: "tab" } }],
            predicate: { name: th ? "ชีพจร" : "pulse", operation: "lt", value: 60 },
            schedule: { recurrence: { anchors: ["EVE"] } }
          });
          expect(pulse.asNeeded).toBeFalsy();
          if (choice) {
            expect(prn.choice?.groupId).toBeTruthy();
            expect(prn.choice?.groupId).toBe(pulse.choice?.groupId);
            expect(prn.choice?.branchId).not.toBe(pulse.choice?.branchId);
          } else {
            expect(rows.every(a => !a.choice)).toBe(true);
            for (const eligible of [false, true]) {
              const q = { ...query, evaluateCondition: () => eligible };
              expect(calculateTotalUnits({ ...q, dosage }).totalUnits).toBe(eligible ? 3 : 1);
              expect(nextDueDoses(dosage, q)[0]).toBe("2027-01-04T08:00:00+00:00");
            }
          }
        }
      } finally {
        if (first || choice) registerInstructionActionLocaleAdapter(original);
      }
    }
  }
});

it("keeps a measured dose between indicated doses outside either indication", () => {
  const source = "If dizzy, take 1 tablet If pulse < 60, take 2 tablets If nauseated, take 3 tablets";
  for (const dosage of views(source, "en")) {
    const rows = importCanonicalCourse(dosage).stages.flatMap(stage => stage.administrations);
    expect(rows.map(a => a.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 3]);
    expect(rows.map(a => a.predicate?.name)).toEqual([undefined, "pulse", undefined]);
    expect(rows.map(a => a.syntax?.prn?.reason?.text)).toEqual(["dizziness", undefined, "nauseated"]);
  }
});
