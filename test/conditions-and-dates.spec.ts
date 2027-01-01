import { describe, expect, it } from "vitest";
import { formatSig, parseSig } from "../src";

const saved = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

/** The label from the parsed order and from both saved FHIR versions. */
function labels(source: string, locale: "en" | "th"): string[] {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, saved(parsed.fhir), saved(parsed.fhirNext)]
    .map(view => formatSig(view, "long", { locale }));
}

function expectLabels(source: string, english: string, thai: string): void {
  for (const label of labels(source, "en")) expect(label).toBe(english);
  for (const label of labels(source, "th")) expect(label).toBe(thai);
}

describe("reasons listed without \"or\"", () => {
  it.each([
    ["Take 1 tablet every 6 hours as needed for pain, fever", "Take 1 tablet orally every 6 hours as needed for pain or fever.", "รับประทานครั้งละ 1 เม็ด ทุก 6 ชั่วโมง ใช้เมื่อปวดหรือมีไข้."],
    ["Take 1 tablet as needed for pain, fever, or headache", "Take 1 tablet orally as needed for pain, fever or headache.", "รับประทานครั้งละ 1 เม็ด ใช้เมื่อปวดหรือมีไข้หรือปวดศีรษะ."],
    ["1 tab po prn nausea vomiting", "Take 1 tablet orally as needed for nausea or vomiting.", "รับประทานครั้งละ 1 เม็ด ใช้เมื่อคลื่นไส้หรืออาเจียน."],
    ["1 tab po prn dry cough", "Take 1 tablet orally as needed for dry cough.", "รับประทานครั้งละ 1 เม็ด ใช้เมื่อไอแห้ง."]
  ])("%s", expectLabels);

  it.each(["chest pain", "itching rash", "allergy rash", "stomach pain"])("leaves one complaint whole: %s", reason => {
    for (const label of labels(`Take 1 tablet as needed for ${reason}`, "en")) expect(label).toBe(`Take 1 tablet orally as needed for ${reason}.`);
  });

  it("keeps advice after the comma separate", () => {
    for (const label of labels("Take 1 tablet as needed for pain, avoid alcohol", "en")) {
      expect(label).toContain("as needed for pain.");
      expect(label).toContain("Avoid alcoholic drinks.");
    }
  });
});

describe("a condition of the patient is not a second direction", () => {
  it.each([
    ["Take 1 tablet if not eating", "Take 1 tablet orally as needed if not eating.", "รับประทานครั้งละ 1 เม็ด ใช้เมื่อไม่ได้รับประทานอาหาร."],
    ["Hold insulin if not eating", "Hold insulin if not eating.", "งดอินซูลินถ้าไม่ได้รับประทานอาหาร."],
    ["Do not apply if skin is broken", "Do not apply if skin is broken.", "ห้ามทาถ้าผิวหนังมีแผล."]
  ])("%s", expectLabels);

  it("does not order the patient to swallow", () => {
    for (const label of labels("Take 1 tablet if able to swallow", "en")) expect(label).toBe("Take 1 tablet orally as needed if able to swallow.");
  });

  it("reads not yet asleep in Thai", () => {
    for (const label of labels("รับประทาน 1 เม็ด ถ้ายังไม่หลับ", "th")) expect(label).toBe("รับประทานครั้งละ 1 เม็ด ใช้เมื่อยังไม่หลับ.");
  });
});

describe("dates of the month", () => {
  it.each([
    ["Take 1 tablet on the first day of each month", [1]],
    ["Take 1 tablet on the 1st and 15th of every month", [1, 15]],
    ["Take 1 tablet for the first 5 days of each month", [1, 2, 3, 4, 5]],
    ["Take 1 tablet daily from the 1st to the 3rd of each month", [1, 2, 3]]
  ])("%s", (source, days) => {
    expect(parseSig(source).meta.canonical.clauses[0].schedule?.dayOfMonth).toEqual(days);
    for (const label of labels(source, "th")) expect(label).not.toMatch(/[a-z]/iu);
  });

  it("does not take a weekday or a plain course for a date", () => {
    for (const source of ["Take 1 tablet on the first Monday of each month", "Take 1 tablet for the first 5 days"])
      expect(parseSig(source).meta.canonical.clauses[0].schedule?.dayOfMonth).toBeUndefined();
  });
});

it.each([
  ["Avoid milk, antacids and iron", "Avoid milk, antacids and iron.", "งดนม, ยาลดกรด และธาตุเหล็ก."],
  ["Do not take with antacids, iron or dairy products", "Do not take with antacids, iron or dairy products.", "ห้ามรับประทานร่วมกับยาลดกรด, ธาตุเหล็ก หรือผลิตภัณฑ์นม."]
])("translates every item to avoid: %s", expectLabels);

it("still codes a finding that a medicine may cause", () => {
  for (const [source, code] of [["May cause vomiting", "422400008"], ["May cause loose stools", "62315008"]] as const)
    expect(parseSig(source).meta.canonical.clauses[0].instructionGraph?.actions[0].args[0].coding?.code).toBe(code);
});

it.each([
  ["Rinse mouth 15 mL twice daily after brushing teeth", "Rinse mouth with 15 mL twice daily after brushing teeth.", "บ้วนปาก 15 มิลลิลิตร วันละ 2 ครั้ง หลังแปรงฟัน."],
  ["Gargle 15 mL twice daily after brushing teeth", "Gargle 15 mL twice daily after brushing teeth.", "กลั้วคอครั้งละ 15 มิลลิลิตร วันละ 2 ครั้ง หลังแปรงฟัน."]
])("keeps the event with the rinse: %s", expectLabels);
