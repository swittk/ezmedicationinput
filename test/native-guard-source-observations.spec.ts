import { expect, it } from "vitest";
import { tokenize } from "../src/parser";
import { FhirPeriodUnit } from "../src/types";
import type { HpsgSynsem } from "../src/hpsg/signature";
import { sourceLength } from "../src/hpsg/chart";
import { JoinedVector } from "../src/hpsg/source-history";
import { selectClauseDurationSynsem } from "../src/hpsg/duration-valence";

it("measures actual owned lexical source across retained token boundaries", () => {
  const tokens = tokenize("Take 1 tablet, then rinse.");
  const cases = [
    { ranges: [{ start: 0, end: 26 }], length: 22 },
    { ranges: [{ start: 7, end: 13 }], length: 6 },
    { ranges: [{ start: 0, end: 8 }, { start: 7, end: 14 }], length: 12 },
    { ranges: [{ start: 20, end: 26 }, { start: 0, end: 4 }, { start: 7, end: 13 }], length: 16 },
    { ranges: [{ start: 1, end: 3 }, { start: 8, end: 12 }], length: 6 },
    { ranges: [{ start: 4, end: 5 }], length: 0 }
  ];
  for (const fixture of cases) {
    expect(sourceLength(fixture.ranges.slice(), tokens)).toBe(fixture.length);
    for (let split = 1; split < tokens.length; split++) {
      const left = new JoinedVector(tokens.slice(0, 1), tokens.slice(1, split));
      const right = new JoinedVector(tokens.slice(split, split + 1), tokens.slice(split + 1));
      const joined = new JoinedVector(left, right);
      expect(sourceLength(fixture.ranges.slice(), joined)).toBe(fixture.length);
      expect(joined.values).toBeUndefined();
      expect(left.values).toBeUndefined();
      expect(right.values).toBeUndefined();
    }
  }
});

it("preserves duration selection identity while an occurrence remains open", () => {
  const course: HpsgSynsem = {
    head: { schedule: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day,
      duration: 7, durationUnit: FhirPeriodUnit.Day } }, valence: {}, cont: {}
  };
  expect(selectClauseDurationSynsem(course, false)).toBe(course);
  expect(selectClauseDurationSynsem(course)).toBe(course);

  const occurrence: HpsgSynsem = {
    head: { schedule: { administrationDuration: 30, administrationDurationUnit: FhirPeriodUnit.Minute } },
    valence: {}, cont: {}
  };
  const open = selectClauseDurationSynsem(occurrence, false);
  // The existing member equality observes selected semantic identity, even
  // when an open run time has not yet acquired its occurrence allowance.
  expect(open).not.toBe(occurrence);
  expect(open).toStrictEqual(occurrence);
  expect(open.head.schedule?.count).toBeUndefined();
  const closed = selectClauseDurationSynsem(occurrence);
  expect(closed.head.schedule?.count).toBe(1);
  expect(closed.head.schedule?.administrationDuration).toBe(30);
  expect(closed.head.schedule?.administrationDurationUnit).toBe(FhirPeriodUnit.Minute);
  expect(occurrence.head.schedule?.count).toBeUndefined();
  expect(closed.valence).toBe(occurrence.valence);
  expect(closed.cont).toBe(occurrence.cont);
});
