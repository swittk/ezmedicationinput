import { expect, it } from "vitest";
import {
  getInstructionActionLocaleAdapter, importCanonicalCourse, parseSig, parseSigAsync,
  registerInstructionActionLocaleAdapter
} from "../src";

const measured = [
  "ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ดทุกเช้า 7 วันหรือจนกว่าจะดีขึ้น",
  "ถ้าไข้สูงกว่า 38 ให้กิน 3 เม็ดทุกเช้า 5 วัน",
  "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 2 เม็ดทุกเย็น 3 วัน"
];

it.each(["; ", ", ", " "])("keeps each measured recipient with registered Action wording across %j", async separator => {
  const original = getInstructionActionLocaleAdapter("th");
  const calls: string[] = [];
  const source = measured.join(separator);
  try {
    registerInstructionActionLocaleAdapter({
      ...original,
      parseConditionResolution(body) {
        calls.push(body);
        return original.parseConditionResolution!(body);
      }
    });
    const parsed = parseSig(source, { locale: "th" });
    const seen = calls.splice(0);
    expect(seen.length).toBeGreaterThan(0);
    expect(await parseSigAsync(source, { locale: "th" })).toEqual(parsed);
    expect(calls).toEqual(seen);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const day = input === parsed.meta.canonical.course ? { unit: "d" } : { code: "d" };
      const doses = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(doses).toHaveLength(3);
      for (const [index, name, operation, value, amount, time, days] of [
        [0, "sbp", "lt", 90, 1, "MORN", 7],
        [1, "ไข้", "gt", 38, 3, "MORN", 5],
        [2, "ชีพจร", "lt", 60, 2, "EVE", 3]
      ] as const) {
        expect(doses[index]).toMatchObject({
          predicate: { kind: "measurement", name, operation, value },
          amounts: [{ quantity: { value: amount, unit: "tab" } }],
          schedule: { recurrence: { anchors: [time], courseLength: { value: days, ...day } } }
        });
      }
      expect(doses[2].predicate).toMatchObject({ unit: "ครั้งต่อนาที" });
      expect(doses[0].phaseEnd).toMatchObject({ anchor: "unresolved" });
      expect(doses[1].phaseEnd).toBeUndefined();
      expect(doses[2].phaseEnd).toBeUndefined();
    }
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});

it("propagates the actual provider exception before a measured guard closes", async () => {
  const original = getInstructionActionLocaleAdapter("th");
  const error = new Error("resolution unavailable");
  const source = measured.join("; ");
  try {
    registerInstructionActionLocaleAdapter({
      ...original,
      parseConditionResolution() { throw error; }
    });
    expect(() => parseSig(source, { locale: "th" })).toThrow(error);
    await expect(parseSigAsync(source, { locale: "th" })).rejects.toBe(error);
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});

it("keeps the pulse guard on the last dose after a coded course end and a period", async () => {
  const original = getInstructionActionLocaleAdapter("en");
  const calls: string[] = [];
  const source = "If SBP < 90, take 1 tablet every morning for 7 days or until symptoms improve. " +
    "If temperature > 38, take 3 tablets every morning for 5 days " +
    "If pulse < 60, take 2 tablets every evening for 3 days";
  try {
    registerInstructionActionLocaleAdapter({
      ...original,
      parseConditionResolution(body) {
        calls.push(body);
        return original.parseConditionResolution!(body);
      }
    });
    const parsed = parseSig(source, { locale: "en" });
    const seen = calls.splice(0);
    expect(seen.length).toBeGreaterThan(0);
    expect(await parseSigAsync(source, { locale: "en" })).toEqual(parsed);
    expect(calls).toEqual(seen);
    for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const doses = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(doses).toHaveLength(3);
      for (const [index, name, operation, value, amount, time, days] of [
        [0, "sbp", "lt", 90, 1, "MORN", 7],
        [1, "temperature", "gt", 38, 3, "MORN", 5],
        [2, "pulse", "lt", 60, 2, "EVE", 3]
      ] as const) {
        expect(doses[index]).toMatchObject({
          predicate: { kind: "measurement", name, operation, value },
          amounts: [{ quantity: { value: amount, unit: "tab" } }],
          schedule: { recurrence: { anchors: [time], courseLength: { value: days } } }
        });
      }
      expect(doses[0].phaseEnd).toMatchObject({ anchor: "unresolved" });
      expect(doses[1].phaseEnd).toBeUndefined();
      expect(doses[2].phaseEnd).toBeUndefined();
    }
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});

it("keeps the registered lexical requests and each measured group before a relative time", async () => {
  const original = getInstructionActionLocaleAdapter("th");
  const source = "ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ดทุกเช้าและ 2 เม็ดทุกเย็น " +
    "ถ้าชีพจรต่ำกว่า 60 ครั้งต่อนาที ให้กิน 3 เม็ดก่อนนอน " +
    "ถ้าความดันตัวล่างต่ำกว่า 60 ให้กิน 4 เม็ดตอนเที่ยง";
  const requests: string[] = [];
  try {
    registerInstructionActionLocaleAdapter({
      ...original,
      materialQualifier: { ...original.materialQualifier!, compose() { throw new Error("unexpected material"); } },
      parseConditionPersistence(body) {
        requests.push(body);
        return original.parseConditionPersistence(body);
      }
    });
    const result = parseSig(source, { locale: "th" });
    const order = requests.splice(0);
    expect(order.length).toBeGreaterThan(0);
    expect(await parseSigAsync(source, { locale: "th" })).toEqual(result);
    expect(requests).toEqual(order);
    for (const input of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => row.predicate)).toMatchObject(
        ["sbp", "sbp", "ชีพจร", "ความดันตัวล่าง"].map(name => ({ kind: "measurement", name })));
      expect(rows.map(row => row.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["EVE"], ["HS"], ["NOON"]]);
    }
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});

it.each(["and", "or"])("keeps signed weekdays under a registered condition provider with %s", async word => {
  const original = getInstructionActionLocaleAdapter("en");
  const text = "If SBP < 90, take 1 tablet every morning on Wednesdays " + word +
    " 3 tablets every evening on Saturdays, If pulse < 60, take 2 tablets every morning on Wednesdays";
  const expected = parseSig(text, { locale: "en" });
  const requests: string[] = [];
  try {
    registerInstructionActionLocaleAdapter({
      ...original,
      parseConditionPersistence(body) {
        requests.push(body);
        return original.parseConditionPersistence(body);
      }
    });
    const result = parseSig(text, { locale: "en" });
    const order = requests.splice(0);
    expect(order.length).toBeGreaterThan(0);
    expect(result).toEqual(expected);
    expect(await parseSigAsync(text, { locale: "en" })).toEqual(expected);
    expect(requests).toEqual(order);
  } finally {
    registerInstructionActionLocaleAdapter(original);
  }
});
