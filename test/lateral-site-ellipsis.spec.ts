import { describe, expect, it } from "vitest";
import { parseSig, formatSig, importCanonicalCourse, toFhirR5Dosages,
  nextDueDoses, nextDueDosesDetailed, calculateTotalUnits, RouteCode } from "../src/index";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z",
  timeZone: "UTC", eventClock: { MORN: "08:00", HS: "22:00" } };

describe("coordinated lateral-site ellipsis", () => {
  it.each([
    ["explicit", "พ่นจมูกข้างขวา 2 พัฟ ตอนเช้า นาน 3 วัน; พ่นจมูกข้างซ้าย 1 พัฟ ก่อนนอน นาน 3 วัน"],
    ["elliptic", "พ่นจมูกข้างขวา 2 พัฟ ตอนเช้า และข้างซ้าย 1 พัฟ ก่อนนอน นาน 3 วัน"],
    ["English explicit", "Spray 2 puffs into the right nostril in the morning for 3 days; spray 1 puff into the left nostril at bedtime for 3 days."],
    ["English elliptic", "Spray 2 puffs into the right nostril in the morning and 1 puff into the left at bedtime for 3 days."],
    ["Thai explicit bounds", "พ่นจมูกข้างขวา 2 พัฟ ตอนเช้า นาน 3 วัน และข้างซ้าย 1 พัฟ ก่อนนอน นาน 3 วัน"],
    ["English explicit bounds", "Spray 2 puffs into the right nostril in the morning for 3 days and 1 puff into the left at bedtime for 3 days."],
    ["English reversed elliptic", "Spray 1 puff into the left nostril at bedtime and 2 puffs into the right in the morning for 3 days."],
    ["Thai reversed elliptic", "พ่นจมูกข้างซ้าย 1 พัฟ ก่อนนอน และข้างขวา 2 พัฟ ตอนเช้า นาน 3 วัน"]
  ])("keeps the %s side-specific doses and shared course", (_name, source) => {
    const parsed = parseSig(source), parsedBefore = JSON.stringify(parsed);
    const reversed = _name.endsWith("reversed elliptic");
    if (_name === "elliptic" || _name === "English elliptic" || _name.endsWith("explicit bounds") || reversed) {
      const clauses = parsed.meta.canonical.clauses, site = clauses[clauses.length - 1].site!;
      expect(site.range).toBeDefined();
      expect(source.slice(site.range!.start, site.range!.end)).toBe(_name.startsWith("English")
        ? reversed ? "right" : "left"
        : reversed ? "ข้างขวา" : "ข้างซ้าย");
    }
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect.soft(members).toHaveLength(2);
      expect.soft(members.map(member => member.amounts?.[0].quantity)).toMatchObject(
        (reversed ? [1, 2] : [2, 1]).map(value => ({ value, unit: "puff" }))
      );
      expect.soft(members.map(member => member.target?.coding?.[0].code)).toEqual(reversed
        ? ["723608007", "723609004"] : ["723609004", "723608007"]);
      expect.soft(members.map(member => member.route?.coding?.[0].code))
        .toEqual([RouteCode["Nasal route"], RouteCode["Nasal route"]]);
      expect.soft(members.map(member => member.schedule?.recurrence?.anchors)).toEqual(reversed
        ? [["HS"], ["MORN"]] : [["MORN"], ["HS"]]);
      expect.soft(members.map(member => member.schedule?.recurrence?.courseLength?.value)).toEqual([3, 3]);
      expect.soft(nextDueDoses(input, { ...query, limit: 20 })).toEqual([5, 6, 7].flatMap(day => [
        "2026-01-0" + day + "T08:00:00+00:00", "2026-01-0" + day + "T22:00:00+00:00"
      ]));
      expect.soft(nextDueDosesDetailed(input, { ...query, limit: 20 }).map(dose => ({
        time: dose.time, target: dose.administration.target?.coding?.[0].code,
        quantity: dose.administration.amounts[0].quantity
      }))).toMatchObject([5, 6, 7].flatMap(day => [
        { time: "2026-01-0" + day + "T08:00:00+00:00",
          target: "723609004", quantity: { value: 2, unit: "puff" } },
        { time: "2026-01-0" + day + "T22:00:00+00:00",
          target: "723608007", quantity: { value: 1, unit: "puff" } }
      ]));
      expect.soft(calculateTotalUnits({ ...query, dosage: input, durationValue: 5, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 9, unit: "puff" });
      for (const style of ["short", "long"] as const) {
        const en = formatSig(input, style, { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
        expect.soft(en).toContain("right nostril");
        expect.soft(en).toContain("left nostril");
        expect.soft(en).not.toMatch(/[\u0E00-\u0E7F]/u);
        expect.soft(th).toMatch(/รูจมูกขวา/u);
        expect.soft(th).toMatch(/รูจมูกซ้าย/u);
        expect.soft(en).toMatch(/2\s+puffs?(?:(?!left nostril|[;.\n]).)*right nostril/iu);
        expect.soft(en).toMatch(/(?<![\d.])2\s+puffs?(?:(?!left nostril|[;.\n]).)*right nostril/iu);
        expect.soft(en).toMatch(/1\s+puffs?(?:(?!right nostril|[;.\n]).)*left nostril/iu);
        expect.soft(en).toMatch(/(?<![\d.])1\s+puffs?(?:(?!right nostril|[;.\n]).)*left nostril/iu);
        expect.soft(th).toMatch(/(?:2\s*พัฟ(?:(?!รูจมูกซ้าย|[;.\n]).)*รูจมูกขวา|รูจมูกขวา(?:(?!รูจมูกซ้าย|[;.\n]).)*2\s*พัฟ)/u);
        expect.soft(th).toMatch(/(?:(?<![\d.])2\s*พัฟ(?:(?!รูจมูกซ้าย|[;.\n]).)*รูจมูกขวา|รูจมูกขวา(?:(?!รูจมูกซ้าย|[;.\n]).)*(?<![\d.])2\s*พัฟ)/u);
        expect.soft(th).toMatch(/(?:1\s*พัฟ(?:(?!รูจมูกขวา|[;.\n]).)*รูจมูกซ้าย|รูจมูกซ้าย(?:(?!รูจมูกขวา|[;.\n]).)*1\s*พัฟ)/u);
        expect.soft(th).toMatch(/(?:(?<![\d.])1\s*พัฟ(?:(?!รูจมูกขวา|[;.\n]).)*รูจมูกซ้าย|รูจมูกซ้าย(?:(?!รูจมูกขวา|[;.\n]).)*(?<![\d.])1\s*พัฟ)/u);
        expect.soft(en).toMatch(/(?:^|[;\n])(?![^;\n]*left nostril)(?=[^;\n]*(?<![\d.])2\s+puffs?)(?=[^;\n]*right nostril)(?=[^;\n]*(?:morning|MORN))[^;\n]+/iu);
        expect.soft(en).toMatch(/(?:^|[;\n])(?![^;\n]*right nostril)(?=[^;\n]*(?<![\d.])1\s+puffs?)(?=[^;\n]*left nostril)(?=[^;\n]*(?:bedtime|HS))[^;\n]+/iu);
        expect.soft(th).toMatch(/(?:^|[;\n])(?![^;\n]*รูจมูกซ้าย)(?=[^;\n]*(?<![\d.])2\s*พัฟ)(?=[^;\n]*รูจมูกขวา)(?=[^;\n]*เช้า)[^;\n]+/u);
        expect.soft(th).toMatch(/(?:^|[;\n])(?![^;\n]*รูจมูกขวา)(?=[^;\n]*(?<![\d.])1\s*พัฟ)(?=[^;\n]*รูจมูกซ้าย)(?=[^;\n]*ก่อนนอน)[^;\n]+/u);
        for (const [text, sides, duration, shared] of [
          [en, ["right nostril", "left nostril"], /(?:for\s+3\s+days?|x\s*3\s*d(?:ays?)?)(?![a-z])/iu,
            /^\s*(?:for\s+3\s+days?|x\s*3\s*d(?:ays?)?)\s*[:,]/iu],
          [th, ["รูจมูกขวา", "รูจมูกซ้าย"], /(?:(?:นาน|เป็นเวลา)?\s*3\s*วัน|x\s*3\s*d(?![a-z]))/iu,
            /^\s*(?:นาน|เป็นเวลา)\s*3\s*วัน\s*[:,]/u]
        ] as const) {
          const directions = text.split(/[;\n]/u);
          const sharedCourse = shared.test(text) ||
            (text.includes(sides[0]) && text.includes(sides[1]) &&
              (text === en ? /both (?:nostrils|directions)[^.]*for\s+3\s+days?/iu : /ทั้งสอง[^.]*3\s*วัน/u).test(text));
          expect.soft(sharedCourse || sides.every(side =>
            directions.some(direction => direction.includes(side) && duration.test(direction)))).toBe(true);
          if (text === th) {
            const exactThreeDays = /(?:(?:นาน|เป็นเวลา)?\s*(?<![\d.๐-๙])3\s*วัน|x\s*(?<![\d.๐-๙])3\s*d(?![a-z]))/iu;
            const exactShared = /^\s*(?:นาน|เป็นเวลา)\s*3\s*วัน\s*[:,]/u.test(text) ||
              (text.includes(sides[0]) && text.includes(sides[1]) &&
                /ทั้งสอง[^.]*(?<![\d.๐-๙])3\s*วัน/u.test(text));
            expect.soft(exactShared || sides.every(side =>
              directions.some(direction => direction.includes(side) && exactThreeDays.test(direction)))).toBe(true);
          }
        }
        expect.soft(en.indexOf(reversed ? "left nostril" : "right nostril"))
          .toBeLessThan(en.indexOf(reversed ? "right nostril" : "left nostril"));
        expect.soft(th.indexOf(reversed ? "รูจมูกซ้าย" : "รูจมูกขวา"))
          .toBeLessThan(th.indexOf(reversed ? "รูจมูกขวา" : "รูจมูกซ้าย"));
      }
      expect.soft(course.instruction).toBe(source);
      expect.soft(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(parsedBefore);
  });
  it.each(["ข้างซ้าย 1 พัฟ ก่อนนอน", "1 puff into the left at bedtime."])(
    "does not invent anatomy without an antecedent: %s", source => {
      const parsed = parseSig(source), members = parsed.meta.canonical.course!.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      expect(members[0].target?.coding).toBeUndefined();
      expect(members[0].route?.coding?.[0].code).not.toBe(RouteCode["Nasal route"]);
    });

  it.each(["map", "selection", "resolver"] as const)("preserves an exact configured uncoded %s site over anatomical ellipsis", variant => {
    const source = "Spray 2 puffs into the right nostril in the morning and 1 puff into the left at bedtime.";
    const definition = { text: "configured chamber" };
    const options = variant === "map" ? { siteCodeMap: { left: definition } }
      : variant === "selection" ? { siteCodeSelections: [{ text: "left", resolution: definition }] }
      : { siteCodeResolvers: (request: { text: string }) => request.text === "left" ? definition : undefined };
    const before = JSON.stringify(options), parsed = parseSig(source, options);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(2);
      expect(members[1].target?.text).toBe("configured chamber");
      expect(members[1].target?.coding).toBeUndefined();
    }
    expect(JSON.stringify(options)).toBe(before);
  });

  it("localizes registered Thai nominals while retaining an authored English synonym", () => {
    const parsed = parseSig("Spray 1 puff into the left naris at bedtime.");
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].target?.text).toBe("left naris");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("left naris");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("รูจมูกซ้าย");
    }
  });

  it.each([
    "Instill 1 drop in the left eye and right 2 drops daily, at 8 am",
    "Instill 1 drop in the left eye and right 2 drops daily at 8 am"
  ])("retains an admitted side through the selected clock continuation: %s", source => {
    const parsed = parseSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0].quantity)).toMatchObject([
        { value: 1, unit: "drop" }, { value: 2, unit: "drop" }
      ]);
      expect(members.map(member => member.target?.coding?.[0].code)).toEqual(["1290031003", "1290032005"]);
      expect(members.map(member => member.schedule?.recurrence)).toMatchObject([
        { frequency: 1, period: 1, periodUnit: "d", clocks: ["08:00:00"] },
        { frequency: 1, period: 1, periodUnit: "d", clocks: ["08:00:00"] }
      ]);
      const due = nextDueDosesDetailed(input, { ...query, limit: 2 });
      expect(due.map(item => item.time)).toEqual(["2026-01-05T08:00:00+00:00", "2026-01-05T08:00:00+00:00"]);
      expect(due.map(item => item.administration.target?.coding?.[0].code)).toEqual(["1290031003", "1290032005"]);
      expect(due.map(item => ({ time: item.time, eye: item.administration.target?.coding?.[0].code,
        quantity: item.administration.amounts?.[0].quantity }))).toMatchObject([
        { time: "2026-01-05T08:00:00+00:00", eye: "1290031003", quantity: { value: 1, unit: "drop" } },
        { time: "2026-01-05T08:00:00+00:00", eye: "1290032005", quantity: { value: 2, unit: "drop" } }
      ]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 6, unit: "drop" });
      for (const style of ["short", "long"] as const) {
        const en = formatSig(input, style, { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
        expect(en).toContain("left eye"); expect(en).toContain("right eye");
        expect(th).toContain("ตาซ้าย"); expect(th).toContain("ตาขวา");
        // A shared clause may own both sides; otherwise each direction owns its clock.
        const enDirections = en.split(/[;\n]/u), thDirections = th.split(/[;\n]/u);
        for (const side of ["left eye", "right eye"]) {
          const direction = enDirections.find(value => value.includes(side));
          expect(direction).toMatch(/(?:08:00|8(?::00)?\s*a\.?m\.?)/iu);
          expect.soft(direction).toMatch(/\b(?:once (?:daily|a day)|every day|QD|1x\s*\/\s*d|1\s*\/\s*d)\b/iu);
        }
        for (const side of ["ตาซ้าย", "ตาขวา"]) {
          const direction = thDirections.find(value => value.includes(side));
          expect(direction).toContain("08:00");
          expect.soft(direction).toMatch(/(?:วันละ\s*(?:1\s*)?ครั้ง|ทุกวัน)/u);
        }
        expect(en).toMatch(/1\s+drops?(?:(?!right eye|[;.\n]).)*left eye/iu);
        expect(en).toMatch(/(?<![\d.])1\s+drops?(?:(?!right eye|[;.\n]).)*left eye/iu);
        expect(en).toMatch(/2\s+drops?(?:(?!left eye|[;.\n]).)*right eye/iu);
        expect(en).toMatch(/(?<![\d.])2\s+drops?(?:(?!left eye|[;.\n]).)*right eye/iu);
        expect(th).toMatch(/(?:1\s*หยด(?:(?!ตาขวา|[;.\n]).)*ตาซ้าย|ตาซ้าย(?:(?!ตาขวา|[;.\n]).)*1\s*หยด)/u);
        expect(th).toMatch(/(?:(?<![\d.])1\s*หยด(?:(?!ตาขวา|[;.\n]).)*ตาซ้าย|ตาซ้าย(?:(?!ตาขวา|[;.\n]).)*(?<![\d.])1\s*หยด)/u);
        expect(th).toMatch(/(?:2\s*หยด(?:(?!ตาซ้าย|[;.\n]).)*ตาขวา|ตาขวา(?:(?!ตาซ้าย|[;.\n]).)*2\s*หยด)/u);
        expect(th).toMatch(/(?:(?<![\d.])2\s*หยด(?:(?!ตาซ้าย|[;.\n]).)*ตาขวา|ตาขวา(?:(?!ตาซ้าย|[;.\n]).)*(?<![\d.])2\s*หยด)/u);
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    const selectedSite = parsed.meta.canonical.clauses[1].site!;
    expect(source.slice(selectedSite.range!.start, selectedSite.range!.end)).toBe("right");
    expect(JSON.stringify(parsed)).toBe(saved);
  });

  it("separates full and abbreviated targets with distinct doses and local site codes", () => {
    for (const right of ["right", "right eye"]) for (const both of [false, true]) {
      const siteCodeMap = {
        ...(both ? { "left eye": { text: "left eye", coding: { system: "urn:clinic", code: "OS" } } } : {}),
        "right eye": { text: "right eye", coding: { system: "urn:clinic", code: "OD" },
          i18n: { en: "right eye (clinic)", th: "ตาขวาของคลินิก" } }
      };
      const saved = structuredClone(siteCodeMap);
      const parsed = parseSig("Instill 1 drop in the left eye and " + right + " 2 drops daily, at 8 am", { siteCodeMap });
      for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
        const before = structuredClone(input);
        const due = nextDueDosesDetailed(input, { ...query, limit: 2 });
        expect(due.map(item => [item.time, item.administration.target?.coding?.[0].code,
          item.administration.amounts?.[0].quantity?.value])).toEqual([
          ["2026-01-05T08:00:00+00:00", both ? "OS" : "1290031003", 1],
          ["2026-01-05T08:00:00+00:00", "OD", 2]
        ]);
        expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 3, unit: "drop" });
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ตาขวาของคลินิก");
        expect(input).toStrictEqual(before);
      }
      expect(siteCodeMap).toStrictEqual(saved);
    }
  });

  it("keeps the selected anatomy through a second lateral conjunction", () => {
    const source = "Instill 1 drop in the left eye each morning and right 2 drops each morning and left 1 drop at bedtime";
    const parsed = parseSig(source), saved = JSON.stringify(parsed);
    for (const input of [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members.map(member => member.amounts?.[0].quantity)).toMatchObject([
        { value: 1, unit: "drop" }, { value: 2, unit: "drop" }, { value: 1, unit: "drop" }
      ]);
      expect(members.map(member => member.target?.coding?.[0].code)).toEqual(["1290031003", "1290032005", "1290031003"]);
      expect(members.map(member => member.schedule?.recurrence?.anchors)).toEqual([["MORN"], ["MORN"], ["HS"]]);
      expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual([
        "2026-01-05T08:00:00+00:00", "2026-01-05T08:00:00+00:00", "2026-01-05T22:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 4, unit: "drop" });
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toContain(locale === "en" ? "left eye" : "ตาซ้าย");
        expect(text).toContain(locale === "en" ? "right eye" : "ตาขวา");
        const directions = text.split(/[;.\n]/u);
        const expected = locale === "en"
          ? [{ amount: /(?<![\d.])1\s+drops?/iu, side: "left eye", time: "morning" },
            { amount: /(?<![\d.])2\s+drops?/iu, side: "right eye", time: "morning" },
            { amount: /(?<![\d.])1\s+drops?/iu, side: "left eye", time: "bedtime" }]
          : [{ amount: /(?<![\d.])1\s*หยด/u, side: "ตาซ้าย", time: "เช้า" },
            { amount: /(?<![\d.])2\s*หยด/u, side: "ตาขวา", time: "เช้า" },
            { amount: /(?<![\d.])1\s*หยด/u, side: "ตาซ้าย", time: "ก่อนนอน" }];
        for (const { amount, side, time } of expected) {
          const otherSide = locale === "en" ? side === "left eye" ? "right eye" : "left eye"
            : side === "ตาซ้าย" ? "ตาขวา" : "ตาซ้าย";
          expect(directions.some(direction => amount.test(direction) && direction.includes(side) &&
            direction.includes(time) && !direction.includes(otherSide))).toBe(true);
        }
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(saved);
  });

});
