import { expect, it } from "vitest";
import { AdviceArgumentRole, formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src/index";

it("gives a timed cleansing site to the selected primary procedure in both languages", () => {
  const parsed = parseSig("Rinse the wound every morning");
  const course = importCanonicalCourse(parsed);
  const row = course.stages[0].administrations[0];
  expect(row.method?.text).toBe("Rinse");
  expect(row.target?.text).toBe("wound");
  expect(row.schedule?.recurrence).toMatchObject({ anchors: ["MORN"], period: 1, periodUnit: "d" });
  const projection = projectCanonicalCourse(course);
  const wire = JSON.parse(JSON.stringify(projection)) as typeof projection;
  for (const view of [row, wire.fhir, wire.fhirNext]) {
    expect(formatSig(view, "long", { locale: "en" })).toBe("Rinse the wound daily in the morning.");
    expect(formatSig(view, "long", { locale: "th" })).toBe("ล้างบริเวณแผล ทุกวัน ตอนเช้า.");
  }
});

it("keeps coordinated positions, an explicit clock, and PRN on their respective sites", () => {
  function row(source: string) {
    return importCanonicalCourse(parseSig(source)).stages[0].administrations[0];
  }
  const pair = row("Rinse the wound every morning and evening");
  expect(pair.schedule?.recurrence?.anchors).toEqual(["MORN", "EVE"]);
  expect(pair.method?.text).toBe("Rinse");
  const clock = row("Rinse the hands every morning at 8 am");
  expect(clock.schedule?.recurrence?.clocks).toEqual(["08:00:00"]);
  expect(formatSig(clock, "long", { locale: "en" })).toBe("Rinse the hands daily at 8:00 am.");
  const prn = row("Rinse the face every morning as needed");
  expect(prn.asNeeded).toBe(true);
  expect(formatSig(prn, "long", { locale: "en" })).toBe("Rinse the face daily in the morning as needed.");
});

it("applies the locative only to the measured procedure's site", () => {
  const parsed = parseSig("Rinse 5 mL to the face every morning");
  const row = importCanonicalCourse(parsed).stages[0].administrations[0];
  const args = row.syntax?.instructionGraph?.actions[0].args;
  expect(args).toContainEqual(expect.objectContaining({ role: "site", relation: "to", text: "the face" }));
  expect(args).toContainEqual(expect.objectContaining({ role: "time", text: "every morning" }));
  expect(formatSig(row, "long", { locale: "en" })).toBe("Rinse 5 mL daily in the morning to the face.");
  expect(formatSig(row, "long", { locale: "th" })).toBe("ล้างครั้งละ 5 มิลลิลิตร ทุกวัน ตอนเช้า บริเวณใบหน้า.");
});

it("keeps the quantified event local to a warning or an independent instruction", () => {
  for (const [source, thai] of [
    ["Do not rinse the wound every morning", "ห้ามล้างแผลทุกเช้า."],
    ["Clean hands every morning", "ทำความสะอาดมือทุกเช้า."]
  ]) {
    const row = importCanonicalCourse(parseSig(source)).stages[0].administrations[0];
    expect(row.schedule).toBeUndefined();
    expect(formatSig(row, "long", { locale: "en" })).toBe(source + ".");
    expect(formatSig(row, "long", { locale: "th" })).toBe(thai);
  }
});

it("keeps a complete registered site as one argument", () => {
  const parsed = parseSig("Rinse the arm every evening", { instructionConceptMap: {
    "the arm every evening": { role: AdviceArgumentRole.Site, code: "arm-custom", display: "Clinic arm" }
  } });
  const row = importCanonicalCourse(parsed).stages[0].administrations[0];
  expect(row.syntax?.instructionGraph?.actions[0].args).toMatchObject([
    { role: "site", conceptId: "arm-custom", text: "the arm every evening" }
  ]);
});
