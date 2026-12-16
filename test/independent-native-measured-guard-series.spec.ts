import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, toFhirR5Dosages } from "../src";

it.each(["; ", ". ", ", ", " ", " and "])(
  "keeps independent guarded doses and the first stopping condition across %j",
  separator => {
    const heads = [
      "If SBP < 90, take 1 tablet every morning for 7 days or until symptoms improve",
      "If pulse < 61, take 2 tablets every evening for 3 days",
      "If SBP < 92, take 1 tablet every morning for 7 days",
      "If pulse < 63, take 2 tablets every evening for 3 days",
      "If SBP < 94, take 1 tablet every morning for 7 days",
      "If pulse < 65, take 2 tablets every evening for 3 days"
    ];
    const parsed = parseSig(heads.join(separator));
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const members = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 1, 2, 1, 2]);
      expect(members.map(member => member.predicate?.kind === "measurement" ? member.predicate.value : undefined))
        .toEqual([90, 61, 92, 63, 94, 65]);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["EVE"], ["MORN"], ["EVE"], ["MORN"], ["EVE"]]);
      expect(members.map(member => member.schedule?.recurrence?.period)).toEqual([1, 1, 1, 1, 1, 1]);
      expect(members.map(member => member.schedule?.recurrence?.courseLength?.value)).toEqual([7, 3, 7, 3, 7, 3]);
      expect(members.map(member => member.phaseEnd?.anchor))
        .toEqual(["unresolved", undefined, undefined, undefined, undefined, undefined]);
    }
  },
  15000
);

it.each([", ", "; ", " "])("keeps independent native measured conditions with a local consequent introducer across %j",
  separator => {
    const heads = [
      "ถ้าความดันตัวบนต่ำกว่า 90 ให้กิน 1 เม็ดทุกเช้า 7 วัน",
      "ถ้าชีพจรต่ำกว่า 61 ครั้งต่อนาที ให้กิน 2 เม็ดทุกเย็น 3 วัน",
      "ถ้าความดันตัวบนต่ำกว่า 92 ให้กิน 1 เม็ดทุกเช้า 7 วัน",
      "ถ้าชีพจรต่ำกว่า 63 ครั้งต่อนาที ให้กิน 2 เม็ดทุกเย็น 3 วัน",
      "ถ้าความดันตัวบนต่ำกว่า 94 ให้กิน 1 เม็ดทุกเช้า 7 วัน",
      "ถ้าชีพจรต่ำกว่า 65 ครั้งต่อนาที ให้กิน 2 เม็ดทุกเย็น 3 วัน"
    ];
    const parsed = parseSig(heads.join(separator), { locale: "th" });
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
      const members = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 1, 2, 1, 2]);
      expect(members.map(member => member.predicate?.kind === "measurement" ? member.predicate.value : undefined))
        .toEqual([90, 61, 92, 63, 94, 65]);
      expect(members.map(member => member.schedule?.recurrence?.anchors))
        .toEqual([["MORN"], ["EVE"], ["MORN"], ["EVE"], ["MORN"], ["EVE"]]);
      expect(members.map(member => member.schedule?.recurrence?.period)).toEqual([1, 1, 1, 1, 1, 1]);
      expect(members.map(member => member.schedule?.recurrence?.courseLength?.value)).toEqual([7, 3, 7, 3, 7, 3]);
    }
  }, 15000);

it.each(["; then ", " then "])("keeps amounts, predicates and course lengths on their own ordered members across %j", separator => {
  const heads = [
    "If SBP < 90, take 1 tablet every morning for 7 days",
    "If pulse < 61, take 2 tablets every evening for 3 days",
    "If SBP < 92, take 1 tablet every morning for 7 days",
    "If pulse < 63, take 2 tablets every evening for 3 days",
    "If SBP < 94, take 1 tablet every morning for 7 days",
    "If pulse < 65, take 2 tablets every evening for 3 days"
  ];
  const parsed = parseSig(heads.join(separator));
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const members = importCanonicalCourse(JSON.parse(JSON.stringify(wire))).stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.amounts?.[0]?.quantity?.value)).toEqual([1, 2, 1, 2, 1, 2]);
    expect(members.map(member => member.predicate?.kind === "measurement" ? member.predicate.value : undefined))
      .toEqual([90, 61, 92, 63, 94, 65]);
    expect(members.map(member => member.schedule?.recurrence?.anchors))
      .toEqual([["MORN"], ["EVE"], ["MORN"], ["EVE"], ["MORN"], ["EVE"]]);
    expect(members.map(member => member.schedule?.recurrence?.courseLength?.value)).toEqual([7, 3, 7, 3, 7, 3]);
  }
}, 15000);
