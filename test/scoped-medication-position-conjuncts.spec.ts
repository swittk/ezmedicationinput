import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

function views(text: string, locale = "en") {
  const parsed = parseSig(text, { locale });
  return [parsed.meta.canonical.course, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhir, parsed.course)]
    .map(input => {
      const stages = importCanonicalCourse(JSON.parse(JSON.stringify(input))).stages;
      const rows: typeof stages[number]["administrations"] = [];
      for (const stage of stages) for (const member of stage.administrations) rows.push(member);
      return rows;
    });
}

it("keeps each meal position and each optional or restrictive guard on its own tablet in repeated programs", () => {
  const text = "Take 1 tablet 30 minutes before breakfast and, if nauseated, 15 minutes after dinner. " +
    "Take 2 tablets 30 minutes before breakfast and only if nauseated, 15 minutes after dinner.";
  for (const rows of views(text)) {
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 1, 2, 2]);
    expect(rows.map(r => r.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCV"], ["ACM"], ["PCV"]]);
    expect(rows.map(r => r.schedule?.recurrence?.offset)).toEqual([30, 15, 30, 15]);
    expect(rows.map(r => r.asNeeded === true)).toEqual([false, true, false, false]);
    expect(rows.map(r => r.predicate?.kind)).toEqual([undefined, undefined, undefined, "state"]);
  }
});

it.each([
  ["en", "Take 1 tablet 30 minutes before breakfast and, only if nauseated, take 2 tablets 15 minutes after dinner"],
  ["th", "กิน 1 เม็ด 30 นาทีก่อนอาหารเช้า และเฉพาะเมื่อคลื่นไส้ ให้กิน 2 เม็ด 15 นาทีหลังอาหารเย็น"]
])("keeps an explicitly different amount inside the second position guard in %s", (locale, text) => {
  for (const rows of views(text, locale)) {
    expect(rows.map(r => r.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(rows.map(r => r.schedule?.recurrence?.anchors)).toEqual([["ACM"], ["PCV"]]);
    expect(rows.map(r => r.asNeeded === true)).toEqual([false, false]);
    expect(rows.map(r => r.predicate?.kind)).toEqual([undefined, "state"]);
  }
});

it("does not grant medication ellipsis across an independent statement", () => {
  for (const rows of views("Take 1 tablet 30 minutes before breakfast. Only if nauseated, 15 minutes after dinner")) {
    const measured = rows.filter(r => r.amounts?.some(a => a.quantity?.value !== undefined));
    expect(measured).toHaveLength(1);
    expect(measured[0].amounts?.[0].quantity?.value).toBe(1);
    expect(measured[0].schedule?.recurrence?.anchors).toEqual(["ACM"]);
    expect(measured[0].predicate).toBeUndefined();
  }
});
