import { expect, it } from "vitest";
import { formatSig, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

function views(source: string) {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, structuredClone(toFhirR5Dosages(parsed.fhir, parsed.course)),
    structuredClone(parsed.fhirNext)];
}

it.each([
  ["", "right", "1290032005"],
  [" in the left eye", "left", "1290031003"]
])("names a single recipient for the two drops repeated%s", (site, side, code) => {
  const source = "Instill 1 drop into the right eye now, then repeat 2 drops" + site + " every 8 hours";
  for (const input of views(source)) {
    const [first, repeat] = importCanonicalCourse(input).stages.map(s => s.administrations[0]);
    expect(first.target?.coding?.[0].code).toBe("1290032005");
    expect(repeat.target?.coding?.[0].code).toBe(code);
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(en.match(/\b(?:left|right) eye\b/giu)).toEqual(["right eye", side + " eye"]);
    expect(en).toMatch(/1 drop.*right eye.*2 drops every 8 hours in the (?:right|left) eye\.$/iu);
  }
});

it.each([
  ["at least 45 minutes", 1, "อย่างน้อย 45 นาที"],
  ["at most 45 minutes", 0, "ไม่เกิน 45 นาที"],
  ["1 hour", 1, "1 ชั่วโมง"]
] as const)("keeps the %s hold with the matching dose", (target, held, th) => {
  const source = "Take 1 tablet 30 minutes or 1 hour before breakfast. If dizzy, hold the dose " + target + " before breakfast.";
  for (const input of views(source)) {
    for (const locale of ["en", "th"] as const) {
      const label = formatSig(input, "long", { locale, realizationMode: "normalized" });
      const options = label.split(locale === "en" ? / or /iu : / หรือ /u);
      expect(options).toHaveLength(2);
      const reference = locale === "en" ? /hold.*$/iu : /งด.*$/u;
      const warning = options[held].match(reference)?.[0];
      expect(warning).toContain(locale === "en" ? target + " before breakfast" : th + "ก่อนอาหารเช้า");
      expect(options[1 - held]).not.toMatch(reference);
    }
  }
});

it("keeps both dinner options and the common clock on Monday without the prior breakfast dose", () => {
  const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner at 20:00 for 7 days, " +
    "then take 3 tablets at the same times every Monday except the morning dose";
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-18T00:00:00Z",
    timeZone: "UTC", eventClock: { CM: "08:00", CV: "18:00" }, limit: 2 };
  for (const input of views(source)) {
    const course = importCanonicalCourse(input);
    const members = course.stages[0].administrations.filter(m => m.choice);
    expect(members).toHaveLength(2);
    for (const [index, m] of members.entries()) {
      const choice = m.choice!;
      const plan = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId } };
      expect(nextDueDosesDetailed(input, plan).map(e => [e.time.slice(8, 16), e.administration.amounts?.[0]?.quantity?.value]))
        .toEqual([[index ? "18T19:00" : "18T17:30", 3], ["18T20:00", 3]]);
    }
    const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" }).split("From 7 days after treatment start onward: ")[1];
    const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" }).split("ตั้งแต่7 วันหลังเริ่มการรักษาเป็นต้นไป: ")[1];
    expect(en.match(/3 tablets.*?(?:8:00 pm|before dinner|after dinner) on Monday/giu)).toHaveLength(3);
    expect(th.match(/3 เม็ด.*?(?:20:00|ก่อนอาหารเย็น 30 นาที|หลังอาหารเย็น 1 ชั่วโมง) ในวันจันทร์/gu)).toHaveLength(3);
    expect(en).not.toMatch(/breakfast|daily/i);
    expect(th).not.toMatch(/อาหารเช้า|ทุกวัน/u);
  }
});
