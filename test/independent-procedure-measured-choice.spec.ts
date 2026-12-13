import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig, projectCanonicalCourse } from "../src";

const food = "take 1 tablet with food once daily";
const bedtime = "take 2 tablets at bedtime";
const twice = "take 2 tablets with food twice daily";

it.each([
  { first: food, second: bedtime, link: "or" },
  { first: bedtime, second: food, link: "or" },
  { first: food, second: twice, link: "or" },
  { first: food, second: bedtime, link: "and" }
])("keeps each signed argument in $first $link $second", ({ first, second, link }) => {
  const result = parseSig("Use twice daily; " + first + " " + link + " " + second + ".", { locale: "en" });
  expect(result.meta.leftoverText).toBeUndefined();
  expect(result.warnings).toEqual([]);
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(course.stages).toHaveLength(1);
    const rows = course.stages[0].administrations;
    expect(rows).toHaveLength(3);
    expect(rows[0].choice).toBeUndefined();
    expect(rows[0].schedule?.recurrence?.frequency).toBe(2);
    if (link === "or") {
      expect(rows[1].choice?.groupId).toBeTruthy();
      expect(rows[2].choice?.groupId).toBe(rows[1].choice?.groupId);
      expect(rows[2].choice?.branchId).not.toBe(rows[1].choice?.branchId);
    } else {
      expect(rows[1].choice).toBeUndefined();
      expect(rows[2].choice).toBeUndefined();
    }
    const dosages = projectCanonicalCourse(course).fhir;
    for (let i = 1; i <= 2; i++) {
      const phrase = i === 1 ? first : second;
      expect(rows[i].amounts?.[0].quantity).toMatchObject({ value: phrase === food ? 1 : 2, unit: "tab" });
      if (phrase === bedtime) {
        expect(dosages[i].timing?.repeat?.when).toEqual(["HS"]);
      } else {
        expect(dosages[i].additionalInstruction?.[0].text).toBe("Take with food");
        expect(dosages[i].timing?.repeat?.frequency).toBe(phrase === twice ? 2 : 1);
      }
    }
  }
});

it("binds a cadence on a middle choice before the next measured Action", () => {
  const result = parseSig("Use twice daily; " + food + " or " + twice +
    " or take 3 tablets at bedtime.", { locale: "en" });
  expect(result.meta.leftoverText).toBeUndefined();
  expect(result.warnings).toEqual([]);
  for (const wire of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    const rows = projectCanonicalCourse(course).fhir;
    expect(members).toHaveLength(4);
    expect(members[0].choice).toBeUndefined();
    expect(rows[0].timing?.repeat?.frequency).toBe(2);
    const group = members[1].choice?.groupId;
    expect(group).toBeTruthy();
    const branches = new Set<string>();
    for (let i = 1; i <= 3; i++) {
      const member = members[i];
      expect(member.choice?.groupId).toBe(group);
      expect(member.choice?.branchId).toBeTruthy();
      branches.add(member.choice!.branchId);
      expect(member.amounts?.[0].quantity).toMatchObject({ value: i, unit: "tab" });
      if (i < 3) {
        expect(rows[i].additionalInstruction?.[0].text).toBe("Take with food");
        expect(rows[i].timing?.repeat?.frequency).toBe(i);
      }
    }
    expect(branches.size).toBe(3);
    expect(rows[3].timing?.repeat?.when).toEqual(["HS"]);
  }
});

it.each([
  { locale: "en", join: " or ", first: food, second: twice, last: "take 3 tablets with food once daily", choice: true },
  { locale: "en", join: " or ", first: "take 1 tablet once daily with food",
    second: "take 2 tablets twice daily with food", last: "take 3 tablets once daily with food", choice: true },
  { locale: "th", join: " และ ", first: "กิน 1 เม็ด วันละ 1 ครั้ง พร้อมอาหาร",
    second: "กิน 2 เม็ดพร้อมอาหาร วันละ 2 ครั้ง", last: "กิน 3 เม็ด วันละ 1 ครั้ง พร้อมอาหาร", choice: false },
  { locale: "th", join: " และ ", first: "กิน 1 เม็ดพร้อมอาหาร วันละ 1 ครั้ง",
    second: "กิน 2 เม็ดพร้อมอาหาร วันละ 2 ครั้ง", last: "กิน 3 เม็ดพร้อมอาหาร วันละ 1 ครั้ง", choice: false }
] as const)("keeps every measured argument and cadence in $locale without a preceding procedure",
({ locale, join, first, second, last, choice }) => {
  const parsed = parseSig([first, second, last].join(join) + ".", { locale });
  expect(parsed.meta.leftoverText).toBeUndefined();
  expect(parsed.warnings).toEqual([]);
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(3);
    const rows = projectCanonicalCourse(course).fhir;
    const branches = new Set<string>();
    for (let i = 0; i < members.length; i++) {
      const member = members[i];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: i + 1, unit: "tab" });
      expect(rows[i].additionalInstruction?.[0].text).toBe("Take with food");
      expect(rows[i].timing?.repeat?.frequency).toBe(i === 1 ? 2 : 1);
      expect(rows[i].timing?.repeat?.when).toBeUndefined();
      if (choice) {
        expect(member.choice?.groupId).toBeTruthy();
        expect(member.choice?.groupId).toBe(members[0].choice?.groupId);
        expect(member.choice?.branchId).toBeTruthy();
        branches.add(member.choice!.branchId);
      } else expect(member.choice).toBeUndefined();
    }
    if (choice) expect(branches.size).toBe(3);
  }
});

it.each([
  ["en", "Take 1 tablet with water once daily or take 2 tablets with milk twice daily."],
  ["th", "กิน 1 เม็ดพร้อมน้ำ วันละ 1 ครั้ง หรือ กิน 2 เม็ดพร้อมนม วันละ 2 ครั้ง."]
])("keeps a selected Substance on each measured alternative in %s", (locale, source) => {
  const parsed = parseSig(source, { locale });
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const wire of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(wire)));
    const rows = projectCanonicalCourse(course).fhir;
    expect(rows.map(row => row.additionalInstruction?.[0].text)).toEqual(["Take with water", "Take with milk"]);
    expect(rows.map(row => row.timing?.repeat?.frequency)).toEqual([1, 2]);
    const members = course.stages[0].administrations;
    expect(members.map(m => m.amounts?.[0].quantity?.value)).toEqual([1, 2]);
    expect(members[0].choice?.groupId).toBeTruthy();
    expect(members[1].choice?.groupId).toBe(members[0].choice?.groupId);
    expect(members[1].choice?.branchId).not.toBe(members[0].choice?.branchId);
  }
});
