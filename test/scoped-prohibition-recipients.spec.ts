import { expect, it } from "vitest";
import { calculateTotalUnits, EventTiming, formatSig, importCanonicalCourse, nextDueDoses,
  parseSig, toFhirR5Dosages } from "../src";
import { parseClauseSign } from "../src/parser";

it("keeps both negative predicates with each individually measured recipient", () => {
  const en = "1 tab PO morning and 1 tab PO evening; do not crush or chew";
  const th = "รับประทาน 1 เม็ด เช้า และ 1 เม็ด เย็น; ห้ามเคี้ยวและห้ามบด";
  for (const [source, locale] of [[en, "en"], [th, "th"]] as const) {
    const sign = parseClauseSign(source, { locale, realizationMode: "roundtrip" })!;
    const recipients = sign.synsem.cont.utterance!.members;
    expect(recipients).toHaveLength(2);
    for (const recipient of recipients)
      expect(recipient.synsem.valence.instructionActions?.filter(a => a.polarity === "negate")
        .map(a => a.predicate.lemma).sort()).toEqual(["chew", "crush"]);
    const p = parseSig(source, { locale, realizationMode: "roundtrip" });
    const start = "2027-01-04T00:00:00Z";
    const query = { orderedAt: start, from: start, timeZone: "UTC", limit: 2,
      eventClock: { [EventTiming.Morning]: "08:00", [EventTiming.Evening]: "18:00" } };
    for (const v of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const x = structuredClone(v);
      const rows = importCanonicalCourse(x).stages.flatMap(s => s.administrations);
      expect(rows).toHaveLength(2);
      for (const row of rows)
        expect(row.syntax?.instructionGraph?.actions?.filter(a => a.polarity === "negate")
          .map(a => a.predicate.lemma).sort()).toEqual(["chew", "crush"]);
      expect(nextDueDoses(x, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-04T18:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: x, ...query, durationUnit: "d", durationValue: 7 }))
        .toMatchObject({ totalUnits: 14, unit: "tab" });
      expect(x).toEqual(v);
    }
    for (const row of p.fhir) {
      const text = formatSig(row, "long", { locale, realizationMode: "roundtrip" });
      expect(text).toMatch(locale === "en" ? /do not chew/i : /ห้ามเคี้ยว/);
      expect(text).toMatch(locale === "en" ? /do not crush/i : /ห้ามบด/);
    }
  }
});

it("retains one recipient when one measured dose supplies two times and a warning", () => {
  const p = parseSig("Take 1 tablet in the morning and in the evening. Do not crush or chew.");
  expect(p.fhir).toHaveLength(1);
  const text = formatSig(p.fhir[0], "long", { locale: "en", realizationMode: "normalized" });
  expect(text).toMatch(/morning.*evening/i);
  expect(text).toMatch(/do not crush.*do not chew/i);
});
