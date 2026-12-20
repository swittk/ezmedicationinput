import { expect, it } from "vitest";
import { parseSig, importCanonicalCourse, nextDueDoses, toFhirR5Dosages, projectCanonicalCourse } from "../src";

const options = { siteCodeMap: { "unit port": { coding: {
  system: "https://example.invalid/sites", code: "UP", display: "Unit port"
} } } };
const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 1, eventClock: { CV: "18:30", CM: "08:00" } };

it.each([
  ["Instill 2 drops in the right eye 30 minutes after dinner", 2, "1290032005", "PCV", 30, "19:00"],
  ["Apply 1 g to skin 30 minutes before breakfast", 1, "181469002", "ACM", 30, "07:30"],
  ["Instill 2 drops in the unit port 15 minutes before breakfast", 2, "UP", "ACM", 15, "07:45"],
  ["หยอด 2 หยดในตาขวา 30 นาทีหลังอาหารเย็น", 2, "1290032005", "PCV", 30, "19:00"]
] as const)("keeps the exact location, amount and Event displacement in %s", (source, quantity, site, anchor, offset, due) => {
  const parsed = parseSig(source, options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const copy = JSON.parse(JSON.stringify(wire));
    const members = importCanonicalCourse(copy).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    expect(members[0].amounts?.[0].quantity.value).toBe(quantity);
    expect(members[0].target?.coding?.[0].code).toBe(site);
    expect(members[0].schedule?.recurrence).toMatchObject({ anchors: [anchor], offset });
    expect(nextDueDoses(copy, query)).toEqual(["2027-01-01T" + due + ":00+00:00"]);
  }
});

const rightEye = "Instill 2 drops in the right eye 30 minutes after dinner";
const leftEye = "Instill 1 drop in the left eye 15 minutes before breakfast";
const noon = "Take 1 tablet at noon";
const right = [2, "1290032005", "PCV", 30] as const, left = [1, "1290031003", "ACM", 15] as const;
const tablet = [1, undefined, "NOON", undefined] as const;

it.each([
  [rightEye + ". " + noon, [right, tablet], ["12:00", "19:00"]],
  [noon + ". " + rightEye, [tablet, right], ["12:00", "19:00"]],
  [leftEye + ". " + rightEye, [left, right], ["07:45", "19:00"]],
  [rightEye + ". " + leftEye, [right, left], ["07:45", "19:00"]],
  ["Instill 2 drops in the unit port 30 minutes after dinner. " + noon,
    [[2, "UP", "PCV", 30], tablet], ["12:00", "19:00"]],
  ["หยอด 2 หยดในตาขวา 30 นาทีหลังอาหารเย็น. รับประทาน 1 เม็ดตอนเที่ยง",
    [right, tablet], ["12:00", "19:00"]]
] as const)("keeps separately owned amounts, locations and positions in %s", (source, expected, times) => {
  const parsed = parseSig(source, options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const copy = JSON.parse(JSON.stringify(wire));
    const members = importCanonicalCourse(copy).stages.flatMap(stage => stage.administrations);
    expect(members.map(row => [row.amounts?.[0].quantity.value, row.target?.coding?.[0].code,
      row.schedule?.recurrence?.anchors?.[0], row.schedule?.recurrence?.offset])).toEqual(expected);
    expect(nextDueDoses(copy, { ...query, limit: 2 })).toEqual(times.map(hour => "2027-01-01T" + hour + ":00+00:00"));
  }
});

it.each([
  ["Instill 2 drops in the right eye after dinner. Stamp label.", "1290032005", "PCV", undefined, "Stamp label"],
  [rightEye + ". Stamp label.", "1290032005", "PCV", 30, "Stamp label"],
  ["Instill 2 drops in the unit port 30 minutes after dinner. Stamp label.", "UP", "PCV", 30, "Stamp label"],
  ["หยอด 2 หยดในตาขวา 30 นาทีหลังอาหารเย็น. Stamp label.", "1290032005", "PCV", 30, "Stamp label"],
  ["Instill 2 drops into both eyes at bedtime. Store at 2-9 K.", "40638003", "HS", undefined, "Store at 2-9 K"]
] as const)("keeps the Action's Site and Time when a separate note follows: %s", (source, site, anchor, offset, note) => {
  const parsed = parseSig(source, options);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const rows = projectCanonicalCourse(course).fhir;
    expect(rows).toHaveLength(1);
    expect(rows[0].doseAndRate?.[0].doseQuantity?.value).toBe(2);
    expect(rows[0].site?.coding?.[0].code).toBe(site);
    expect(rows[0].timing?.repeat?.when).toEqual([anchor]);
    expect(rows[0].timing?.repeat?.offset).toBe(offset);
    expect(rows[0].additionalInstruction?.map(a => a.text)).toEqual([note]);
  }
});

it("leaves unsupported content uncoded without losing the dose before it", () => {
  const source = rightEye + ". Due to an unforeseen cause.";
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeFalsy();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir,
      toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext]) {
    const copy = JSON.parse(JSON.stringify(wire));
    const rows = importCanonicalCourse(copy).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity.value).toBe(2);
    expect(rows[0].target?.coding?.[0].code).toBe("1290032005");
    expect(rows[0].additionalInstructions?.map(note => [note.text, note.coding])).toEqual([
      ["Due to an unforeseen cause", undefined]
    ]);
    expect(rows[0].syntax?.instructionGraph?.actions ?? []).toHaveLength(0);
    expect(rows[0].schedule?.recurrence).toMatchObject({ anchors: ["PCV"], offset: 30 });
    expect(nextDueDoses(copy, query)).toEqual(["2027-01-01T19:00:00+00:00"]);
  }
});
