import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages } from "../src";

const from = "2027-01-04T00:00:00Z";
const day = { orderedAt: from, from, timeZone: "UTC", limit: 10,
  eventClock: { MORN: "07:15", EVE: "19:30", HS: "21:45" } };

it.each([
  { source: "ทายาที่แขนซ้ายเช้าเย็น ทาที่แขนขวาก่อนนอน.",
    sites: ["left arm", "right arm"], events: [["07:15", 0], ["19:30", 0], ["21:45", 1]] },
  { source: "Apply to the left arm in the morning and evening apply to the right arm at bedtime.",
    sites: ["left arm", "right arm"], events: [["07:15", 0], ["19:30", 0], ["21:45", 1]] },
  { source: "หยอดตาขวาเช้าเย็น หยอดตาซ้ายก่อนนอน.",
    sites: ["right eye", "left eye"], events: [["07:15", 0], ["19:30", 0], ["21:45", 1]] },
  { source: "Apply to the left arm at 08:00 apply to the right arm at 18:00.",
    sites: ["left arm", "right arm"], events: [["08:00", 0], ["18:00", 1]] },
  { source: "Apply to the left arm in the morning apply 1 g to the right arm at bedtime.",
    sites: ["left arm", "right arm"], events: [["07:15", 0], ["21:45", 1]], grams: 1 },
  { source: "Apply to the left arm in the morning, apply to the right arm in the morning.",
    sites: ["left arm", "right arm"], events: [["07:15", 0], ["07:15", 1]] },
  { source: "Apply to the forehead at bedtime do not apply to the eyelids in the morning.",
    sites: ["forehead"], events: [["21:45", 0]] },
  { source: "หยอดตาขวาเช้าเย็น ห้ามหยอดตาซ้ายก่อนนอน.",
    sites: ["right eye"], events: [["07:15", 0], ["19:30", 0]] }
])("keeps each selected treatment site with its own timing in $source", ({ source, sites, events, grams }) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const data of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const dosage = JSON.parse(JSON.stringify(data));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(row => row.target?.text)).toEqual(sites);
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual(sites.map((_, i) => i === 1 ? grams : undefined));
    const due = nextDueDosesDetailed(dosage, day).filter(d => d.time < "2027-01-05");
    expect(due.map(d => [d.time.slice(0, 16), d.administration.target?.text]))
      .toEqual(events.map(([time, site]) => ["2027-01-04T" + time, sites[Number(site)]]));
  }
});

it.each([
  ["ใช้ 2 มล. เช้าเย็น ทาที่แขนซ้ายก่อนนอน.", [2, undefined], ["07:15", "19:30", "21:45"]],
  ["Use 1 spray at 08:00 apply to the left arm at 20:00.", [1, undefined], ["08:00", "20:00"]],
  ["Apply to the left arm every morning take 2 tablets at bedtime.", [undefined, 2], ["07:15", "21:45"]],
  ["Apply 2 g at bedtime apply to the left arm at bedtime.", [2], ["21:45"]],
  ["Mix 2 mL with water apply to the left arm at bedtime.", [2], ["21:45"]]
] as const)("keeps measured administrations and their site complements distinct in %s", (source, amounts, times) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  const site = amounts.length === 1 || amounts[0] === undefined ? 0 : 1;
  for (const data of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
    const dosage = JSON.parse(JSON.stringify(data));
    const { stages } = importCanonicalCourse(dosage);
    expect(stages).toHaveLength(1);
    const rows = stages[0].administrations;
    expect(rows.map(row => row.amounts?.[0]?.quantity?.value)).toEqual(amounts);
    expect(rows.map(row => row.target?.text)).toEqual(amounts.map((_, i) => i === site ? "left arm" : undefined));
    const due = nextDueDosesDetailed(dosage, day).filter(d => d.time < "2027-01-05");
    expect(due.map(d => d.time.slice(11, 16))).toEqual(times);
    for (let i = 0; i < due.length; i++) {
      const member = amounts.length === 1 || i < times.length - 1 ? 0 : 1;
      expect(due[i].administration.amounts?.[0]?.quantity?.value).toBe(amounts[member]);
      expect(due[i].administration.target?.text).toBe(member === site ? "left arm" : undefined);
    }
  }
});

it.each([", ", "; ", ". ", " "])("keeps a fronted position with the next measured site across %j", separator => {
  for (const [start, next, expected] of [
    ["Instill 1 drop in the right eye at 08:00 and 20:00", "at bedtime instill 2 drops in the left eye.",
      [["08:00", "right eye", 1], ["20:00", "right eye", 1], ["21:45", "left eye", 2]]],
    ["หยอดตาขวาครั้งละ 1 หยดเวลา 08:00 และ 20:00", "ก่อนนอนหยอดตาซ้ายครั้งละ 2 หยด.",
      [["08:00", "right eye", 1], ["20:00", "right eye", 1], ["21:45", "left eye", 2]]],
    ["หยอดตาขวา 1 หยด เช้า เย็น", "ก่อนนอนหยอดตาซ้าย 2 หยด.",
      [["07:15", "right eye", 1], ["19:30", "right eye", 1], ["21:45", "left eye", 2]]],
    ["Apply 1 g to the left arm in the morning", "at 20:00 apply 2 g to the right arm.",
      [["07:15", "left arm", 1], ["20:00", "right arm", 2]]]
  ] as const) {
    const source = start + separator + next;
    const p = parseSig(source);
    expect(p.meta.leftoverText, source).toBeFalsy();
    for (const data of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)]) {
      const dosage = JSON.parse(JSON.stringify(data));
      expect(importCanonicalCourse(dosage).instruction, source).toBe(source);
      const due = nextDueDosesDetailed(dosage, day).filter(d => d.time < "2027-01-05");
      expect(due.map(d => [d.time.slice(11, 16), d.administration.target?.text,
        d.administration.amounts?.[0]?.quantity?.value]), source).toEqual(expected);
    }
  }
});

it.each([
  ["Apply to the right leg every morning and evening apply to the left leg at 22:00.",
    "right leg", "left leg", ["07:15", "19:30", "22:00"]],
  ["ทาที่ขาขวาตอนเช้าและตอนเย็น ทาที่ขาซ้ายก่อนนอน.",
    "right leg", "left leg", ["07:15", "19:30", "21:45"]],
  ["ทายาที่แขนขวาทุกเช้าและเย็น ทาที่แขนซ้ายก่อนนอน.",
    "right arm", "left arm", ["07:15", "19:30", "21:45"]],
  ["Apply to the right arm before breakfast and dinner apply to the left arm at bedtime.",
    "right arm", "left arm", ["07:30", "18:00", "21:45"]],
  ["Instill 1 drop in the left eye in the morning and evening instill 2 drops in the right eye at bedtime.",
    "left eye", "right eye", ["07:15", "19:30", "21:45"]],
  ["Apply to the right arm in the morning and in the evening apply to the left arm.",
    "right arm", "left arm", ["07:15", "19:30"]],
  ["Apply to the right arm in the morning and evening apply to the left arm on Monday.",
    "right arm", "left arm", ["07:15", "19:30"]]
] as const)("keeps a coordinated time with its independently timed site in %s", (source, first, second, times) => {
  const p = parseSig(source);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const data of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(data));
    expect(importCanonicalCourse(dosage).instruction).toBe(source);
    const due = nextDueDosesDetailed(dosage, day).filter(d => d.time < "2027-01-05");
    expect(due.map(d => [d.time.slice(11, 16), d.administration.target?.text]))
      .toEqual(times.map((t, i) => [t, i + 1 === times.length ? second : first]));
    if (first === "left eye")
      expect(due.map(d => d.administration.amounts?.[0]?.quantity?.value)).toEqual([1, 1, 2]);
  }
});

it.each([
  ["Take 3 tablets in the morning and evening take 1 tablet at bedtime.", 3, 1, "21:45"],
  ["Apply 2 g in the morning and evening apply 1 g at bedtime.", 2, 1, "21:45"],
  ["รับประทาน 1 เม็ด ตอนเช้าและตอนเย็น รับประทาน 2 เม็ด ก่อนนอน.", 1, 2, "21:45"],
  ["Take 2 tablets in the morning and evening take 1 tablet at 22:15.", 2, 1, "22:15"]
] as const)("keeps each selected time with its measured action in %s", (source, first, second, final) => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
    const dosage = JSON.parse(JSON.stringify(view));
    expect(importCanonicalCourse(dosage).instruction).toBe(source);
    const due = nextDueDosesDetailed(dosage, day).filter(d => d.time < "2027-01-05");
    expect(due.map(d => [d.time.slice(11, 16), d.administration.amounts?.[0]?.quantity?.value]))
      .toEqual([["07:15", first], ["19:30", first], [final, second]]);
  }
});

it("retains a fronted event when the following measured action has no time of its own", () => {
  const parsed = parseSig("Take 2 tablets in the morning and evening take 1 tablet.");
  const due = nextDueDosesDetailed(parsed.fhirNext, day).filter(d => d.time < "2027-01-05");
  expect(due.map(d => [d.time.slice(11, 16), d.administration.amounts?.[0]?.quantity?.value]))
    .toEqual([["07:15", 2], ["19:30", 1]]);
});

it.each([
  ["Apply to the clinic zone at 08:00 apply to the clinic patch at 18:00.",
    ["practice-A", "practice-B"], ["08:00:00", "18:00:00"]],
  ["ทาที่แขนซ้ายเวลา 08:00 ทาที่แขนขวาเวลา 18:00.",
    ["53120007:272741003=7771000", "53120007:272741003=24028007"], ["08:00:00", "18:00:00"]]
] as const)("retains every distinct selected site with only its own time: %s", (source, targets, times) => {
  const p = parseSig(source, { siteCodeMap: {
    "clinic zone": { text: "clinic zone", coding: { system: "urn:clinic", code: "practice-A" } },
    "clinic patch": { text: "clinic patch", coding: { system: "urn:clinic", code: "practice-B" } }
  } });
  expect(p.meta.leftoverText).toBeFalsy();
  for (const data of [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhirNext)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(data))).stages[0].administrations;
    expect(rows.map(r => r.target?.coding?.[0].code)).toEqual(targets);
    expect(rows.map(r => r.schedule?.recurrence?.clocks)).toEqual(times.map(t => [t]));
    expect(rows.every(r => !r.amounts?.length)).toBe(true);
  }
});

it("keeps a complete three-position group on its own separately authored Site", () => {
  const parsed = parseSig("ทายาที่แขนซ้ายเช้ากลางวันเย็น ทาที่แขนขวาก่อนนอน.");
  expect(parsed.meta.leftoverText).toBeFalsy();
  const r6 = JSON.parse(JSON.stringify(parsed.fhirNext));
  for (const view of [parsed.meta.canonical.course!, parsed.fhir, r6, toFhirR5Dosages(r6)]) {
    const rows = importCanonicalCourse(JSON.parse(JSON.stringify(view))).stages.flatMap(stage => stage.administrations);
    expect(rows.map(row => [row.target?.text, row.schedule?.recurrence?.anchors])).toEqual([
      ["left arm", ["MORN", "NOON", "EVE"]], ["right arm", ["HS"]]
    ]);
    expect(rows.every(row => !row.amounts?.length)).toBe(true);
  }
});
