import { getQuantityComparator } from "../src/fhir-quantity-operator";
import type { MedicationCondition } from "../src/types";
import { describe, expect, it, vi } from "vitest";
import { parseSig as parsePublicSig, nextDueDoses, nextDueDosesDetailed, calculateTotalUnits, evaluateMedicationCondition, toDosageDetails, toFhirR5Dosages, formatSig, formatParseBatch } from "../src/index";
import { parseSig } from "./helpers/r5-parser";
import { TIMING_EVENT_WINDOW_EXTENSION_URL } from "../src/fhir";
import { COURSE_CYCLE_COUNT_EXTENSION_URL, getCourseCycleCount } from "../src/dosage-course";
import {
  EventTiming, FhirDosage, FhirR6DosageInstruction, FhirR6RelativeTime, NextDueDoseOptions,
  FhirPeriodUnit, FhirDayOfWeek
} from "../src/types";
import { normalizeClock } from "../src/execution/calendar";
import { lexInput } from "../src/lexer/lex";
import { parseClauseState } from "../src/parser";
import { createBoundaryPlan } from "../src/regimen/planner";
import { buildRegimenGraph } from "../src/regimen/regimen";
import { scopeSequentialPhaseSemantics } from "../src/regimen/regimen";
import { anchoredScheduleDurationEnd } from "../src/regimen/regimen";
import { buildCanonicalParallelRegimen } from "../src/regimen/parallel-course";
import { courseFromAdministrations, courseFromParallel } from "../src/canonical/compile";
import { clauseForAdministration } from "../src/canonical/compile";
import { courseFromPartialParallel } from "../src/canonical/compile";
import { courseToR5 } from "../src/adapters/canonical-course";
import { courseToR6 } from "../src/adapters/canonical-course";
import { courseFromR6 } from "../src/adapters/canonical-course";
import { toEzDosages } from "../src/index";
import { fromFhir } from "../src/index";
import { TIMING_OCCURRENCE_CAP_EXTENSION_URL } from "../src/index";
import { projectCanonicalCourse } from "../src/index";
import { importCanonicalCourse } from "../src/index";
import type { CanonicalAdministration } from "../src/canonical/course";
import type { CanonicalCourse } from "../src/canonical/course";
import type { CanonicalBoundary } from "../src/canonical/course";
import { FhirPeriodUnit as Unit } from "../src/types";
import { describe as round38_execution20_describe } from "vitest";
import { expect as round38_execution20_expect } from "vitest";
import { it as round38_execution20_it } from "vitest";
import { calculateTotalUnits as round38_execution20_calculateTotalUnits } from "../src/index";
import { nextDueDoses as round38_execution20_nextDueDoses } from "../src/index";
import { parseSig as round38_execution20_parseSig } from "../src/index";
import { toFhirR5Dosages as round38_execution20_toFhirR5Dosages } from "../src/index";
import type { CanonicalAdministration as round38_execution20_CanonicalAdministration } from "../src/canonical/course";
import type { CanonicalCourse as round38_execution20_CanonicalCourse } from "../src/canonical/course";
import { FhirPeriodUnit as round38_execution20_FhirPeriodUnit } from "../src/types";
import type { FhirDosage as round38_execution20_FhirDosage } from "../src/types";
import type { FhirR6DosageInstruction as round38_execution20_FhirR6DosageInstruction } from "../src/types";
import { addCalendarDaysAtClock as round38_execution20_addCalendarDaysAtClock } from "../src/execution/calendar";
import { addCalendarMonths as round38_execution20_addCalendarMonths } from "../src/execution/calendar";
import { getTimeParts as round38_execution20_getTimeParts } from "../src/execution/calendar";

const EVENT_CLOCK = {
  [EventTiming.Morning]: "08:00",
  [EventTiming.Noon]: "12:00",
  [EventTiming.Afternoon]: "15:00",
  [EventTiming.Evening]: "18:00",
  [EventTiming.Night]: "22:00",
  [EventTiming["Before Sleep"]]: "22:00",
  [EventTiming.Breakfast]: "08:00",
  [EventTiming.Lunch]: "12:30",
  [EventTiming.Dinner]: "18:30"
};

const MEAL_OFFSETS = {
  [EventTiming["Before Meal"]]: -30,
  [EventTiming["After Meal"]]: 30,
  [EventTiming["After Breakfast"]]: 30,
  [EventTiming["After Lunch"]]: 30,
  [EventTiming["After Dinner"]]: 30
};

const BASE_OPTIONS = {
  timeZone: "UTC",
  eventClock: EVENT_CLOCK,
  mealOffsets: MEAL_OFFSETS
} as const satisfies Pick<NextDueDoseOptions, "timeZone" | "eventClock" | "mealOffsets">;

/**
 * Adds a duration to an ISO timestamp in UTC for deterministic test windows.
 *
 * @param fromIso ISO timestamp baseline.
 * @param value Duration magnitude.
 * @param unit Duration unit.
 * @returns End timestamp in UTC.
 */
function addDurationUtc(fromIso: string, value: number, unit: FhirPeriodUnit): Date {
  const from = new Date(fromIso);
  const next = new Date(from.getTime());
  if (unit === FhirPeriodUnit.Second) next.setUTCSeconds(next.getUTCSeconds() + value);
  else if (unit === FhirPeriodUnit.Minute) next.setUTCMinutes(next.getUTCMinutes() + value);
  else if (unit === FhirPeriodUnit.Hour) next.setUTCHours(next.getUTCHours() + value);
  else if (unit === FhirPeriodUnit.Day) next.setUTCDate(next.getUTCDate() + value);
  else if (unit === FhirPeriodUnit.Week) next.setUTCDate(next.getUTCDate() + value * 7);
  else if (unit === FhirPeriodUnit.Month) next.setUTCMonth(next.getUTCMonth() + value);
  else if (unit === FhirPeriodUnit.Year) next.setUTCFullYear(next.getUTCFullYear() + value);
  return next;
}

/**
 * Uses `nextDueDoses` as a generation oracle to count doses within a finite window.
 *
 * @param dosage Dosage schedule to expand.
 * @param from Inclusive window start.
 * @param durationValue Window size magnitude.
 * @param durationUnit Window size unit.
 * @returns Number of generated doses inside `[from, end)`.
 */
function expectedCountFromGenerator(
  dosage: FhirDosage,
  from: string,
  durationValue: number,
  durationUnit: FhirPeriodUnit
): number {
  const start = new Date(from);
  const end = addDurationUtc(from, durationValue, durationUnit);
  const windowDays = Math.max(
    1,
    Math.ceil((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000))
  );
  const limit = Math.min(2000, Math.max(256, windowDays * 24));
  const generated = nextDueDoses(dosage, {
    ...BASE_OPTIONS,
    orderedAt: from,
    from,
    limit
  });
  return generated.filter((iso) => {
    const at = new Date(iso);
    return at >= start && at < end;
  }).length;
}

describe("nextDueDoses", () => {
  it("anchors to explicit meal timings", () => {
    const dosage: FhirDosage = {
      timing: {
        repeat: {
          when: [
            EventTiming["After Breakfast"],
            EventTiming["After Lunch"],
            EventTiming["After Dinner"],
            EventTiming["Before Sleep"]
          ]
        }
      }
    };

    const results = nextDueDoses(dosage, {
      ...BASE_OPTIONS,
      orderedAt: "2024-01-01T09:00:00Z",
      from: "2024-01-01T10:00:00Z",
      limit: 4
    });

    expect(results).toEqual([
      "2024-01-01T13:00:00+00:00",
      "2024-01-01T19:00:00+00:00",
      "2024-01-01T22:00:00+00:00",
      "2024-01-02T08:30:00+00:00"
    ]);
  });

  it("handles q6h interval stepping", () => {
    const dosage: FhirDosage = {
      timing: {
        repeat: {
          period: 6,
          periodUnit: FhirPeriodUnit.Hour
        }
      }
    };

    const results = nextDueDoses(dosage, {
      ...BASE_OPTIONS,
      orderedAt: "2024-01-01T09:05:00Z",
      from: "2024-01-01T10:00:00Z",
      limit: 4
    });

    expect(results).toEqual([
      "2024-01-01T15:05:00+00:00",
      "2024-01-01T21:05:00+00:00",
      "2024-01-02T03:05:00+00:00",
      "2024-01-02T09:05:00+00:00"
    ]);
  });

  it("stops generating interval doses once the count limit is met", () => {
    const dosage: FhirDosage = {
      timing: {
        repeat: {
          period: 1,
          periodUnit: FhirPeriodUnit.Hour,
          count: 3
        }
      }
    };

    const results = nextDueDoses(dosage, {
      ...BASE_OPTIONS,
      orderedAt: "2024-01-01T09:00:00Z",
      from: "2024-01-01T09:00:00Z",
      limit: 10
    });

    expect(results).toEqual([
      "2024-01-01T09:00:00+00:00",
      "2024-01-01T10:00:00+00:00",
      "2024-01-01T11:00:00+00:00"
    ]);
  });

  it("caps future generation at the parsed dosage duration window", () => {
    const parsed = parseSig("1 tab po od for 7 days", { context: { dosageForm: "tab" } });

    const results = nextDueDoses(parsed.fhir, {
      ...BASE_OPTIONS,
      orderedAt: "2024-01-01T00:00:00Z",
      from: "2024-01-05T00:00:00Z",
      limit: 10
    });

    expect(results).toEqual([
      "2024-01-05T09:00:00+00:00",
      "2024-01-06T09:00:00+00:00",
      "2024-01-07T09:00:00+00:00"
    ]);
  });

  it("caps future generation for month-based duration windows", () => {
    const parsed = parseSig("1 tab po monthly for 2 months", {
      context: { dosageForm: "tab" }
    });

    const results = nextDueDoses(parsed.fhir, {
      ...BASE_OPTIONS,
      orderedAt: "2024-01-01T09:00:00Z",
      from: "2024-01-15T00:00:00Z",
      limit: 10
    });

    expect(results).toEqual([
      "2024-02-01T09:00:00+00:00"
    ]);
  });

  it("respects doses consumed before the evaluation window when priorCount is provided", () => {
    const dosage: FhirDosage = {
      timing: {
        repeat: {
          period: 1,
          periodUnit: FhirPeriodUnit.Day,
          count: 5
        }
      }
    };

    const results = nextDueDoses(dosage, {
      ...BASE_OPTIONS,
      orderedAt: "2024-01-01T09:00:00Z",
      from: "2024-01-04T09:00:00Z",
      priorCount: 3,
      limit: 5
    });

    expect(results).toEqual([
      "2024-01-04T09:00:00+00:00",
      "2024-01-05T09:00:00+00:00"
    ]);
  });

  it("respects doses consumed before the evaluation window when priorCount is not provided", () => {
    const dosage: FhirDosage = {
      timing: {
        repeat: {
          count: 8,
          timeOfDay: ['08:00', '16:00']
        },
      }
    };

    const results = nextDueDoses(dosage, {
      ...BASE_OPTIONS,
      orderedAt: "2024-01-01T00:00:00Z",
      from: "2024-01-03T12:00:00Z",
      limit: 5
    });

    expect(results).toEqual([
      "2024-01-03T16:00:00+00:00",
      "2024-01-04T08:00:00+00:00",
      "2024-01-04T16:00:00+00:00",
    ]);
  });

  it("respects doses entirely consumed before the evaluation window when priorCount is not provided", () => {
    const dosage: FhirDosage = {
      timing: {
        repeat: {
          count: 8,
          timeOfDay: ['08:00', '16:00']
        },
      }
    };

    const results = nextDueDoses(dosage, {
      ...BASE_OPTIONS,
      orderedAt: "2024-01-01T00:00:00Z",
      from: "2024-01-05T12:00:00Z",
      limit: 5
    });

    expect(results).toEqual([]);
  });

  it("uses frequency defaults when no timing anchors exist", () => {
    const dosage: FhirDosage = {
      timing: {
        code: { coding: [{ code: "BID" }] },
        repeat: {
          frequency: 2,
          period: 1,
          periodUnit: FhirPeriodUnit.Day,
          dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Tuesday]
        }
      }
    };

    const results = nextDueDoses(dosage, {
      ...BASE_OPTIONS,
      orderedAt: "2024-01-01T00:00:00Z",
      from: "2024-01-01T05:00:00Z",
      limit: 4
    });

    expect(results).toEqual([
      "2024-01-01T08:00:00+00:00",
      "2024-01-01T20:00:00+00:00",
      "2024-01-02T08:00:00+00:00",
      "2024-01-02T20:00:00+00:00"
    ]);
  });

  it("infers default clocks for unsupported daily frequency schedules", () => {
    const dosage: FhirDosage = {
      timing: {
        repeat: {
          frequency: 5,
          period: 1,
          periodUnit: FhirPeriodUnit.Day
        }
      }
    };

    const results = nextDueDoses(dosage, {
      ...BASE_OPTIONS,
      orderedAt: "2024-01-01T00:00:00Z",
      from: "2024-01-01T05:00:00Z",
      limit: 5
    });

    expect(results).toEqual([
      "2024-01-01T08:00:00+00:00",
      "2024-01-01T11:00:00+00:00",
      "2024-01-01T14:00:00+00:00",
      "2024-01-01T17:00:00+00:00",
      "2024-01-01T20:00:00+00:00"
    ]);
  });

  it("uses the named meal fallback clocks before generic frequency defaults", () => {
    const dosage: FhirDosage = {
      timing: {
        code: { coding: [{ code: "BID" }] },
        repeat: {
          frequency: 2,
          period: 1,
          periodUnit: FhirPeriodUnit.Day,
          when: [EventTiming["After Breakfast"], EventTiming["After Dinner"]]
        }
      }
    };

    const results = nextDueDoses(dosage, {
      timeZone: "utc",
      orderedAt: "2024-01-01T00:00:00Z",
      from: "2024-01-01T05:00:00Z",
      limit: 4
    });

    expect(results).toEqual([
      "2024-01-01T08:30:00+00:00",
      "2024-01-01T19:00:00+00:00",
      "2024-01-02T08:30:00+00:00",
      "2024-01-02T19:00:00+00:00"
    ]);
  });

  it("derives prior count from the same named meal fallback clocks", () => {
    const dosage: FhirDosage = {
      timing: {
        code: { coding: [{ code: "BID" }] },
        repeat: {
          count: 8,
          frequency: 2,
          period: 1,
          periodUnit: FhirPeriodUnit.Day,
          when: [EventTiming["After Breakfast"], EventTiming["After Dinner"]]
        }
      }
    };

    const results = nextDueDoses(dosage, {
      timeZone: "utc",
      orderedAt: "2024-01-01T00:00:00Z",
      from: "2024-01-03T12:00:00Z",
      limit: 5
    });

    expect(results).toEqual([
      "2024-01-03T19:00:00+00:00",
      "2024-01-04T08:30:00+00:00",
      "2024-01-04T19:00:00+00:00"
    ]);
  });

  it("expands generic AC tokens using meal offsets", () => {
    const dosage: FhirDosage = {
      timing: {
        repeat: {
          when: [EventTiming["Before Meal"]]
        }
      }
    };

    const results = nextDueDoses(dosage, {
      ...BASE_OPTIONS,
      orderedAt: "2024-01-01T07:00:00Z",
      from: "2024-01-01T07:15:00Z",
      limit: 3
    });

    expect(results).toEqual([
      "2024-01-01T07:30:00+00:00",
      "2024-01-01T12:00:00+00:00",
      "2024-01-01T18:00:00+00:00"
    ]);
  });

  it("applies explicit FHIR event offsets in the direction encoded by when", () => {
    const beforeMeal = parseSig("กินก่อนอาหารครึ่งชั่วโมง", { locale: "th" });
    expect(nextDueDoses(beforeMeal.fhir, {
      ...BASE_OPTIONS,
      orderedAt: "2024-01-01T06:00:00Z",
      from: "2024-01-01T07:00:00Z",
      limit: 3
    })).toEqual([
      "2024-01-01T07:30:00+00:00",
      "2024-01-01T12:00:00+00:00",
      "2024-01-01T18:00:00+00:00"
    ]);

    const afterMeal = parseSig("กินหลังอาหาร 1 ชั่วโมง", { locale: "th" });
    expect(nextDueDoses(afterMeal.fhir, {
      ...BASE_OPTIONS,
      orderedAt: "2024-01-01T06:00:00Z",
      from: "2024-01-01T07:00:00Z",
      limit: 3
    })).toEqual([
      "2024-01-01T09:00:00+00:00",
      "2024-01-01T13:30:00+00:00",
      "2024-01-01T19:30:00+00:00"
    ]);
  });

  it("respects count limits for anchored event timings", () => {
    const dosage: FhirDosage = {
      timing: {
        repeat: {
          when: [EventTiming.Breakfast, EventTiming.Dinner],
          count: 2
        }
      }
    };

    const results = nextDueDoses(dosage, {
      ...BASE_OPTIONS,
      orderedAt: "2024-01-01T06:00:00Z",
      from: "2024-01-01T07:00:00Z",
      limit: 5
    });

    expect(results).toEqual([
      "2024-01-01T08:00:00+00:00",
      "2024-01-01T18:30:00+00:00"
    ]);
  });

  it("respects weekly intervals and day filters", () => {
    const dosage: FhirDosage = {
      timing: {
        repeat: {
          period: 1,
          periodUnit: FhirPeriodUnit.Week,
          dayOfWeek: [FhirDayOfWeek.Monday]
        }
      }
    };

    const results = nextDueDoses(dosage, {
      ...BASE_OPTIONS,
      orderedAt: "2024-01-01T09:00:00Z",
      from: "2024-01-03T00:00:00Z",
      limit: 3
    });

    expect(results).toEqual([
      "2024-01-08T09:00:00+00:00",
      "2024-01-15T09:00:00+00:00",
      "2024-01-22T09:00:00+00:00"
    ]);
  });

  it("treats bare day-of-week schedules as weekly recurrences", () => {
    const parsed = parseSig("1 tab po every monday", { context: { dosageForm: "tab" } });

    const results = nextDueDoses(parsed.fhir, {
      ...BASE_OPTIONS,
      orderedAt: "2024-01-01T09:00:00Z",
      from: "2024-01-03T00:00:00Z",
      limit: 3
    });

    expect(results).toEqual([
      "2024-01-08T09:00:00+00:00",
      "2024-01-15T09:00:00+00:00",
      "2024-01-22T09:00:00+00:00"
    ]);
  });

  it("emits immediate doses when IMD is present", () => {
    const dosage: FhirDosage = {
      timing: {
        repeat: {
          when: [EventTiming.Immediate]
        }
      }
    };

    const results = nextDueDoses(dosage, {
      ...BASE_OPTIONS,
      orderedAt: "2024-01-01T11:00:00Z",
      from: "2024-01-01T09:00:00Z"
    });

    expect(results).toEqual(["2024-01-01T11:00:00+00:00"]);
  });

  it("uses from as the baseline when orderedAt is omitted", () => {
    const dosage: FhirDosage = {
      timing: {
        repeat: {
          period: 8,
          periodUnit: FhirPeriodUnit.Hour
        }
      }
    };

    const results = nextDueDoses(dosage, {
      ...BASE_OPTIONS,
      from: "2024-01-01T00:00:00Z",
      limit: 3
    });

    expect(results).toEqual([
      "2024-01-01T00:00:00+00:00",
      "2024-01-01T08:00:00+00:00",
      "2024-01-01T16:00:00+00:00"
    ]);
  });

  it("emits a single anchored due dose for bare one-time schedules", () => {
    const parsed = parseSig("insert 1 tab pv once", { context: { dosageForm: "tab" } });

    const results = nextDueDoses(parsed.fhir, {
      ...BASE_OPTIONS,
      orderedAt: "2024-01-01T09:00:00Z",
      from: "2024-01-01T09:00:00Z",
      limit: 5
    });

    expect(results).toEqual(["2024-01-01T09:00:00+00:00"]);
  });

  it("returns the anchored due date for one-time schedules when instruction text is non-relational", () => {
    const parsed = parseSig("take 1 tab po once, take slowly", {
      context: { dosageForm: "tab" }
    });

    const results = nextDueDoses(parsed.fhir, {
      ...BASE_OPTIONS,
      orderedAt: "2024-01-01T09:00:00Z",
      from: "2024-01-01T09:00:00Z",
      limit: 5
    });

    expect(results).toEqual(["2024-01-01T09:00:00+00:00"]);
  });

  it("does not invent due dates for one-time schedules gated by unresolved relational instructions", () => {
    const parsed = parseSig("insert 1 tab pv once after menstruation ends", {
      context: { dosageForm: "tab" }
    });

    const results = nextDueDoses(parsed.fhir, {
      ...BASE_OPTIONS,
      orderedAt: "2024-01-01T09:00:00Z",
      from: "2024-01-01T09:00:00Z",
      limit: 5
    });

    expect(results).toEqual([]);
  });
});

describe("calculateTotalUnits", () => {
  const dosageBID: FhirDosage = {
    doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
    timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } }
  };

  it("counts exact Timing.event doses and respects boundsPeriod.start", () => {
    const exact: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 2, unit: "tab" } }],
      timing: {
        event: ["2024-01-02", "2024-01-04", "2024-01-10"]
      }
    };
    expect(calculateTotalUnits({
      dosage: exact,
      from: "2024-01-01T00:00:00Z",
      durationValue: 7,
      durationUnit: FhirPeriodUnit.Day,
      timeZone: "UTC"
    }).totalUnits).toBe(4);

    const bounded: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: {
        repeat: {
          frequency: 1,
          period: 1,
          periodUnit: FhirPeriodUnit.Day,
          timeOfDay: ["08:00"],
          boundsPeriod: { start: "2024-01-03" }
        }
      }
    };
    expect(calculateTotalUnits({
      dosage: bounded,
      from: "2024-01-01T00:00:00Z",
      durationValue: 5,
      durationUnit: FhirPeriodUnit.Day,
      timeZone: "UTC"
    }).totalUnits).toBe(3);
  });

  it("calculates total for cream (weight/weight)", () => {
    const res = calculateTotalUnits({
      dosage: dosageBID,
      from: "2024-01-01T08:00:00Z",
      durationValue: 7,
      durationUnit: FhirPeriodUnit.Day,
      timeZone: "UTC",
      context: {
        dosageForm: "cream",
        strength: "1%",
        containerValue: 30,
        containerUnit: "g"
      }
    });
    expect(res.totalUnits).toBe(14);
    expect(res.totalContainers).toBe(1);
  });

  it("calculates total for solution (weight/volume bridge)", () => {
    const dosage: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 500, unit: "mg" } }],
      timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } }
    };
    const res = calculateTotalUnits({
      dosage,
      from: "2024-01-01T08:00:00Z",
      durationValue: 10,
      durationUnit: FhirPeriodUnit.Day,
      timeZone: "UTC",
      context: {
        dosageForm: "oral solution",
        strength: "2%",
        containerValue: 100,
        containerUnit: "mL"
      }
    });
    expect(res.totalUnits).toBe(10000);
    expect(res.totalContainers).toBe(5);
  });

  it("handles composite strengths in context", () => {
    const dosage: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 480, unit: "mg" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } }
    };
    const res = calculateTotalUnits({
      dosage,
      from: "2024-01-01T08:00:00Z",
      durationValue: 1,
      durationUnit: FhirPeriodUnit.Day,
      timeZone: "UTC",
      context: {
        strength: "400 mg/5mL + 80 mg/5mL",
        containerValue: 100,
        containerUnit: "mL"
      }
    });
    expect(res.totalUnits).toBe(480);
    expect(res.totalContainers).toBeUndefined();
  });

  it("handles complex interval stepping (q3d) for 10 days", () => {
    // Doses at: d0, d3, d6, d9 -> 4 doses total
    const dosage: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { period: 3, periodUnit: FhirPeriodUnit.Day } }
    };
    const res = calculateTotalUnits({
      dosage,
      from: "2024-01-01T08:00:00Z",
      durationValue: 10,
      durationUnit: FhirPeriodUnit.Day,
      timeZone: "UTC"
    });
    expect(res.totalUnits).toBe(4);
  });

  it("calculates one-time schedules as a single dose instead of a daily course", () => {
    const parsed = parseSig("insert 1 tab pv once", { context: { dosageForm: "tab" } });

    const res = calculateTotalUnits({
      dosage: parsed.fhir,
      from: "2024-01-01T09:00:00Z",
      durationValue: 30,
      durationUnit: FhirPeriodUnit.Day,
      timeZone: "UTC"
    });

    expect(res.totalUnits).toBe(1);
  });

  it("reports one-time activity capacity without inventing a scheduled dose", () => {
    const parsed = parseSig("insert 1 tab pv once after menstruation ends", {
      context: { dosageForm: "tab" }
    });
    const options = {
      dosage: parsed.fhir,
      from: "2024-01-01T09:00:00Z",
      durationValue: 30,
      durationUnit: FhirPeriodUnit.Day,
      timeZone: "UTC"
    };
    expect(nextDueDoses(parsed.fhir, options)).toEqual([]);
    expect(calculateTotalUnits(options)).toMatchObject({
      totalUnits: 1, quantityKind: "maximum"
    });
  });

  it("caps count-limited minute intervals for calculateTotalUnits", () => {
    const parsed = parseSig("1 drop ou q15min x 8 doses");

    const res = calculateTotalUnits({
      dosage: parsed.fhir,
      from: "2024-01-01T09:00:00Z",
      durationValue: 1,
      durationUnit: FhirPeriodUnit.Day,
      timeZone: "UTC"
    });

    expect(res.totalUnits).toBe(16);
  });

  it("multiplies bilateral ophthalmic drop counts per eye", () => {
    const parsed = parseSig("1 drop ou q2h");

    const res = calculateTotalUnits({
      dosage: parsed.fhir,
      from: "2024-01-01T09:00:00Z",
      durationValue: 1,
      durationUnit: FhirPeriodUnit.Day,
      timeZone: "UTC",
      context: {
        dosageForm: "eye drops, solution",
        containerValue: 5,
        containerUnit: "mL"
      }
    });

    expect(res.totalUnits).toBe(24);
    expect(res.totalApproximateQuantity?.value).toBe(1.2);
    expect(res.totalApproximateQuantity?.unit).toBe("mL");
    expect(res.totalContainers).toBe(1);
  });

  it("multiplies bilateral nasal sprays per nostril", () => {
    const parsed = parseSig("1 spray each nostril bid", {
      context: { dosageForm: "nasal spray, solution" }
    });

    const res = calculateTotalUnits({
      dosage: parsed.fhir,
      from: "2024-01-01T09:00:00Z",
      durationValue: 7,
      durationUnit: FhirPeriodUnit.Day,
      timeZone: "UTC",
      context: { dosageForm: "nasal spray, solution" }
    });

    expect(parsed.fhir.site?.text).toBe("both nostrils");
    expect(res.totalUnits).toBe(28);
  });

  it("infers administration target count from coded bilateral sites when no site extension is present", () => {
    const dosage = {
        doseAndRate: [{ doseQuantity: { value: 1, unit: "drop" } }],
        timing: { repeat: { period: 2, periodUnit: FhirPeriodUnit.Hour } },
        site: {
          coding: [
            {
              system: "http://snomed.info/sct",
              code: "40638003",
              display: "Structure of both eyes"
            }
          ]
        }
    };
    const member = importCanonicalCourse(dosage).stages[0].administrations[0];
    expect(member.targetCount).toBe(2);
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "drop" });
    const res = calculateTotalUnits({ dosage,
      from: "2024-01-01T09:00:00Z",
      durationValue: 1,
      durationUnit: FhirPeriodUnit.Day,
      timeZone: "UTC",
      context: {
        dosageForm: "eye drops, solution"
      }
    });

    expect(res.totalUnits).toBe(12);
  });

  it("caps count-limited fractional-hour intervals for calculateTotalUnits", () => {
    const parsed = parseSig("1 tab po q0.5h x3 times", { context: { dosageForm: "tab" } });

    const res = calculateTotalUnits({
      dosage: parsed.fhir,
      from: "2024-01-01T09:00:00Z",
      durationValue: 1,
      durationUnit: FhirPeriodUnit.Day,
      timeZone: "UTC"
    });

    expect(res.totalUnits).toBe(3);
  });

  it("handles complex weekly schedules with dayOfWeek", () => {
    // Three administrations per week on Mon/Wed/Fri for 2 weeks = 6 doses
    const dosage: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: {
        repeat: {
          frequency: 3,
          period: 1,
          periodUnit: FhirPeriodUnit.Week,
          dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Wednesday, FhirDayOfWeek.Friday]
        }
      }
    };
    const res = calculateTotalUnits({
      dosage,
      from: "2024-01-01T08:00:00Z", // Monday
      durationValue: 2,
      durationUnit: FhirPeriodUnit.Week,
      timeZone: "UTC"
    });
    expect(res.totalUnits).toBe(6);
  });

  it("respects multi-week cadence when dayOfWeek is present", () => {
    // Every 2 weeks on Monday for 8 weeks = 4 doses
    const dosage: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: {
        repeat: {
          period: 2,
          periodUnit: FhirPeriodUnit.Week,
          dayOfWeek: [FhirDayOfWeek.Monday]
        }
      }
    };
    const res = calculateTotalUnits({
      dosage,
      from: "2024-01-01T08:00:00Z", // Monday
      durationValue: 8,
      durationUnit: FhirPeriodUnit.Week,
      timeZone: "UTC"
    });
    expect(res.totalUnits).toBe(4);
  });

  it("counts bare day-of-week schedules as weekly recurrences", () => {
    const parsed = parseSig("1 tab po every monday", { context: { dosageForm: "tab" } });

    const res = calculateTotalUnits({
      dosage: parsed.fhir,
      from: "2024-01-01T09:00:00Z",
      durationValue: 4,
      durationUnit: FhirPeriodUnit.Week,
      timeZone: "UTC"
    });

    expect(res.totalUnits).toBe(4);
  });

  it("respects hourly intervals constrained by dayOfWeek", () => {
    // q6h on Tuesdays only over 2 weeks:
    // Tue Jan 2 + Tue Jan 9 => 2 days * 4 doses/day = 8 doses
    const dosage: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: {
        repeat: {
          period: 6,
          periodUnit: FhirPeriodUnit.Hour,
          dayOfWeek: [FhirDayOfWeek.Tuesday]
        }
      }
    };
    const res = calculateTotalUnits({
      dosage,
      from: "2024-01-01T00:00:00Z",
      durationValue: 2,
      durationUnit: FhirPeriodUnit.Week,
      timeZone: "UTC"
    });
    expect(res.totalUnits).toBe(8);
  });

  it("calculates syrup bottles for non-daily weekly schedules", () => {
    // 10 mL weekly for 10 weeks = 100 mL total; 60 mL bottle => 2 bottles
    const dosage: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }],
      timing: { repeat: { period: 1, periodUnit: FhirPeriodUnit.Week } }
    };
    const res = calculateTotalUnits({
      dosage,
      from: "2024-01-01T08:00:00Z",
      durationValue: 10,
      durationUnit: FhirPeriodUnit.Week,
      timeZone: "UTC",
      context: {
        containerValue: 60,
        containerUnit: "mL"
      }
    });
    expect(res.totalUnits).toBe(100);
    expect(res.totalContainers).toBe(2);
  });

  it("handles anchored event timings (Breakfast + Dinner) for 5 days", () => {
    // 2 doses/day * 5 days = 10 doses
    const dosage: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { when: [EventTiming.Breakfast, EventTiming.Dinner] } }
    };
    const res = calculateTotalUnits({
      dosage,
      from: "2024-01-01T00:00:00Z",
      durationValue: 5,
      durationUnit: FhirPeriodUnit.Day,
      timeZone: "UTC",
      eventClock: EVENT_CLOCK
    });
    expect(res.totalUnits).toBe(10);
  });

  it("handles PRN (asNeeded)", () => {
    const dosage: FhirDosage = {
      asNeeded: true,
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 4, periodUnit: FhirPeriodUnit.Hour } }
    };
    const res = calculateTotalUnits({
      dosage,
      from: "2024-01-01T00:00:00Z",
      durationValue: 1,
      durationUnit: FhirPeriodUnit.Day,
      timeZone: "UTC"
    });
    expect(res.totalUnits).toBe(6); // 24/4 = 6 doses
  });

  it("handles very complex percentage strength with different units", () => {
    // 500mg/dL = 5mg/mL
    // 5mg/mL + 5mg/mL = 10mg/mL
    // Dose 20mg BID for 5 days = 200mg total.
    // 200mg @ 10mg/mL = 20mL.
    // Container 15mL -> 2 containers.
    const dosage: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 20, unit: "mg" } }],
      timing: { repeat: { frequency: 2, period: 1, periodUnit: FhirPeriodUnit.Day } }
    };
    const res = calculateTotalUnits({
      dosage,
      from: "2024-01-01T08:00:00Z",
      durationValue: 5,
      durationUnit: FhirPeriodUnit.Day,
      timeZone: "UTC",
      context: {
        strength: "500 mg/dL + 5 mg/mL",
        containerValue: 15,
        containerUnit: "mL"
      }
    });
    expect(res.totalUnits).toBe(200);
    expect(res.totalContainers).toBeUndefined();
  });

  it("matches generated schedules for weird non-daily timing combinations", () => {
    const scenarios: Array<{
      name: string;
      from: string;
      durationValue: number;
      durationUnit: FhirPeriodUnit;
      dosage: FhirDosage;
      doseValue: number;
    }> = [
      {
        name: "q6h",
        from: "2024-01-01T00:00:00Z",
        durationValue: 2,
        durationUnit: FhirPeriodUnit.Day,
        doseValue: 1,
        dosage: {
          doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
          timing: { repeat: { period: 6, periodUnit: FhirPeriodUnit.Hour } }
        }
      },
      {
        name: "q6h Tuesday only",
        from: "2024-01-01T00:00:00Z",
        durationValue: 2,
        durationUnit: FhirPeriodUnit.Week,
        doseValue: 1,
        dosage: {
          doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
          timing: {
            repeat: {
              period: 6,
              periodUnit: FhirPeriodUnit.Hour,
              dayOfWeek: [FhirDayOfWeek.Tuesday]
            }
          }
        }
      },
      {
        name: "q36h",
        from: "2024-01-01T00:00:00Z",
        durationValue: 12,
        durationUnit: FhirPeriodUnit.Day,
        doseValue: 1,
        dosage: {
          doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
          timing: { repeat: { period: 36, periodUnit: FhirPeriodUnit.Hour } }
        }
      },
      {
        name: "q2d monday wednesday friday only",
        from: "2024-01-01T08:00:00Z",
        durationValue: 28,
        durationUnit: FhirPeriodUnit.Day,
        doseValue: 1,
        dosage: {
          doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
          timing: {
            repeat: {
              period: 2,
              periodUnit: FhirPeriodUnit.Day,
              dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Wednesday, FhirDayOfWeek.Friday]
            }
          }
        }
      },
      {
        name: "weekly mon wed fri",
        from: "2024-01-01T08:00:00Z",
        durationValue: 3,
        durationUnit: FhirPeriodUnit.Week,
        doseValue: 1,
        dosage: {
          doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
          timing: {
            repeat: {
              period: 1,
              periodUnit: FhirPeriodUnit.Week,
              dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Wednesday, FhirDayOfWeek.Friday]
            }
          }
        }
      },
      {
        name: "every 2 weeks monday",
        from: "2024-01-01T08:00:00Z",
        durationValue: 10,
        durationUnit: FhirPeriodUnit.Week,
        doseValue: 1,
        dosage: {
          doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
          timing: {
            repeat: {
              period: 2,
              periodUnit: FhirPeriodUnit.Week,
              dayOfWeek: [FhirDayOfWeek.Monday]
            }
          }
        }
      },
      {
        name: "monthly anchored cadence",
        from: "2024-01-01T08:00:00Z",
        durationValue: 6,
        durationUnit: FhirPeriodUnit.Month,
        doseValue: 1,
        dosage: {
          doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
          timing: {
            repeat: {
              period: 1,
              periodUnit: FhirPeriodUnit.Month
            }
          }
        }
      },
      {
        name: "timeOfDay + day filter",
        from: "2024-01-01T00:00:00Z",
        durationValue: 14,
        durationUnit: FhirPeriodUnit.Day,
        doseValue: 1,
        dosage: {
          doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
          timing: {
            repeat: {
              dayOfWeek: [FhirDayOfWeek.Tuesday, FhirDayOfWeek.Thursday],
              timeOfDay: ["08:00", "20:00"]
            }
          }
        }
      },
      {
        name: "when before meal",
        from: "2024-01-01T00:00:00Z",
        durationValue: 5,
        durationUnit: FhirPeriodUnit.Day,
        doseValue: 1,
        dosage: {
          doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
          timing: { repeat: { when: [EventTiming["Before Meal"]] } }
        }
      },
      {
        name: "when before sleep",
        from: "2024-01-01T00:00:00Z",
        durationValue: 5,
        durationUnit: FhirPeriodUnit.Day,
        doseValue: 1,
        dosage: {
          doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
          timing: { repeat: { when: [EventTiming["Before Sleep"]] } }
        }
      },
      {
        name: "TID with explicit day filter",
        from: "2024-01-01T00:00:00Z",
        durationValue: 10,
        durationUnit: FhirPeriodUnit.Day,
        doseValue: 1,
        dosage: {
          doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
          timing: {
            repeat: {
              frequency: 3,
              period: 1,
              periodUnit: FhirPeriodUnit.Day,
              dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Tuesday, FhirDayOfWeek.Wednesday]
            }
          }
        }
      }
    ];

    for (const scenario of scenarios) {
      const expectedCount = expectedCountFromGenerator(
        scenario.dosage,
        scenario.from,
        scenario.durationValue,
        scenario.durationUnit
      );
      const actual = calculateTotalUnits({
        dosage: scenario.dosage,
        from: scenario.from,
        durationValue: scenario.durationValue,
        durationUnit: scenario.durationUnit,
        ...BASE_OPTIONS
      });
      expect(actual.totalUnits / scenario.doseValue, scenario.name).toBe(expectedCount);
    }
  });

  it("uses the first matching weekday as a best-effort monthly interpretation when no ordinal is supplied", () => {
    const dosage: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: {
        frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Month,
        dayOfWeek: [FhirDayOfWeek.Monday]
      } }
    };
    expect(nextDueDoses(dosage, {
      ...BASE_OPTIONS, from: "2024-01-01T08:00:00Z", orderedAt: "2024-01-01T08:00:00Z",
      limit: 3
    })).toEqual([
      "2024-01-01T08:00:00+00:00",
      "2024-02-05T08:00:00+00:00",
      "2024-03-04T08:00:00+00:00"
    ]);
    expect(calculateTotalUnits({
      dosage, from: "2024-01-01T08:00:00Z",
      durationValue: 2, durationUnit: FhirPeriodUnit.Month, ...BASE_OPTIONS
    }).totalUnits).toBe(2);
  });

  it("calculates liquid containers for monthly cadence with strength conversion", () => {
    // 250 mg monthly x3 months = 750 mg total.
    // Strength 125 mg/5 mL = 25 mg/mL -> total 30 mL.
    // 15 mL bottles => 2 bottles.
    const dosage: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 250, unit: "mg" } }],
      timing: { repeat: { period: 1, periodUnit: FhirPeriodUnit.Month } }
    };
    const res = calculateTotalUnits({
      dosage,
      from: "2024-01-01T08:00:00Z",
      durationValue: 3,
      durationUnit: FhirPeriodUnit.Month,
      timeZone: "UTC",
      context: {
        strength: "125 mg/5 mL",
        containerValue: 15,
        containerUnit: "mL"
      }
    });
    expect(res.totalUnits).toBe(750);
    expect(res.totalContainers).toBe(2);
  });

  it("calculates liquid containers for filtered biweekly cadence", () => {
    // 10 mL every 2 weeks on Monday for 9 weeks => 5 doses => 50 mL.
    // 30 mL bottle => 2 bottles.
    const dosage: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }],
      timing: {
        repeat: {
          period: 2,
          periodUnit: FhirPeriodUnit.Week,
          dayOfWeek: [FhirDayOfWeek.Monday]
        }
      }
    };
    const res = calculateTotalUnits({
      dosage,
      from: "2024-01-01T08:00:00Z",
      durationValue: 9,
      durationUnit: FhirPeriodUnit.Week,
      timeZone: "UTC",
      context: {
        containerValue: 30,
        containerUnit: "mL"
      }
    });
    expect(res.totalUnits).toBe(50);
    expect(res.totalContainers).toBe(2);
  });
});


describe("mixed event and fixed-clock quantities remain distinct across R5/R6", () => {
  it("executes and counts a before-meal whole dose plus an independently measured bedtime half dose", () => {
    const dosages: FhirDosage[] = [
      {
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { when: [EventTiming["Before Meal"]] } }
      },
      {
        doseAndRate: [{ doseQuantity: { value: 0.5, unit: "tab" } }],
        timing: { repeat: { timeOfDay: ["22:00:00"] } }
      }
    ];
    const course = toDosageDetails(dosages);
    const representations = [dosages, course, toFhirR5Dosages(course)];
    const opts = {
      timeZone: "Asia/Bangkok",
      from: "2026-11-02T00:00:00+07:00",
      orderedAt: "2026-11-02T00:00:00+07:00",
      eventClock: {
        [EventTiming.Breakfast]: "08:00",
        [EventTiming.Lunch]: "12:30",
        [EventTiming.Dinner]: "18:30"
      },
      mealOffsets: { [EventTiming["Before Meal"]]: -30 }
    };
    for (const regimen of representations) {
      expect(nextDueDoses(regimen, { ...opts, limit: 4 })).toEqual([
        "2026-11-02T07:30:00+07:00",
        "2026-11-02T12:00:00+07:00",
        "2026-11-02T18:00:00+07:00",
        "2026-11-02T22:00:00+07:00"
      ]);
      expect(calculateTotalUnits({
        dosage: regimen, ...opts,
        durationValue: 21, durationUnit: FhirPeriodUnit.Day
      }).totalUnits).toBe(73.5);
    }
  });
});


describe("typed step addition without changing the baseline administrations", () => {
  it("executes an explicit week-two added dose with the baseline continued, in R6 and strict R5", () => {
    const relativeDay = (day: number) => ({
      contextCode: { coding: [{
        system: "http://hl7.org/fhir/evidence-variable-event",
        code: "treatment-start", display: "Start of Treatment"
      }] },
      offsetDuration: { value: day, unit: "d", system: "http://unitsofmeasure.org", code: "d" }
    });
    const component = (value: number, clocks: string[]) => ({
      timing: { repeat: { timeOfDay: clocks.map(clock => clock + ":00") } },
      doseAndRate: [{ doseQuantity: { value, unit: "tab" } }]
    });
    const course: FhirR6DosageInstruction = {
      step: [
        {
          end: relativeDay(7),
          component: [component(1, ["08:00", "20:00"])]
        },
        {
          start: relativeDay(7), end: relativeDay(14),
          component: [
            component(1, ["08:00", "20:00"]),
            component(0.5, ["14:00"])
          ]
        }
      ]
    };
    const representations = [
      course,
      toFhirR5Dosages(course),
      toDosageDetails(toFhirR5Dosages(course))
    ];
    const orderedAt = "2026-11-02T00:00:00+07:00";
    for (const dosage of representations) {
      const dueOn = (date: string) => nextDueDoses(dosage, {
        timeZone: "Asia/Bangkok", orderedAt,
        from: date + "T00:00:00+07:00", limit: 12
      }).filter(value => value.startsWith(date)).map(value => value.slice(11, 16));
      expect(dueOn("2026-11-02")).toEqual(["08:00", "20:00"]);
      expect(dueOn("2026-11-09")).toEqual(["08:00", "14:00", "20:00"]);
      expect(dueOn("2026-11-16")).toEqual([]);
      expect(calculateTotalUnits({
        dosage, timeZone: "Asia/Bangkok",
        from: orderedAt, orderedAt,
        durationValue: 21, durationUnit: FhirPeriodUnit.Day
      }).totalUnits).toBe(31.5);
    }
  });
});


describe("typed waking-hours baseline and independent optional bedtime administration", () => {
  it("keeps a separate optional bedtime half-tablet out of the waking-hour base condition", () => {
    const course: FhirR6DosageInstruction = {
      step: [{ component: [
        {
          doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
          timing: { repeat: {
            period: 4, periodUnit: FhirPeriodUnit.Hour,
            extension: [{
              url: TIMING_EVENT_WINDOW_EXTENSION_URL,
              extension: [
                { url: "start", valueCode: EventTiming.Wake },
                { url: "end", valueCode: EventTiming["Before Sleep"] }
              ]
            }]
          } }
        },
        {
          doseAndRate: [{ doseQuantity: { value: 0.5, unit: "tab" } }],
          timing: { repeat: { when: [EventTiming["Before Sleep"]] } },
          asNeeded: true,
          asNeededFor: [{ text: "symptoms persist" }]
        }
      ] }]
    };
    const start = "2026-11-02T00:00:00+07:00";
    for (const dosage of [
      course,
      toFhirR5Dosages(course),
      toDosageDetails(toFhirR5Dosages(course))
    ]) {
      expect(nextDueDoses(dosage, {
        orderedAt: start, from: start, timeZone: "Asia/Bangkok",
        eventClock: {
          [EventTiming.Wake]: "06:30",
          [EventTiming["Before Sleep"]]: "22:00"
        },
        limit: 5
      })).toEqual([
        "2026-11-02T06:30:00+07:00",
        "2026-11-02T10:30:00+07:00",
        "2026-11-02T14:30:00+07:00",
        "2026-11-02T18:30:00+07:00",
        "2026-11-02T22:00:00+07:00"
      ]);
      expect(calculateTotalUnits({
        dosage, orderedAt: start, from: start,
        timeZone: "Asia/Bangkok",
        eventClock: {
          [EventTiming.Wake]: "06:30",
          [EventTiming["Before Sleep"]]: "22:00"
        },
        durationValue: 7,
        durationUnit: FhirPeriodUnit.Day
      })).toMatchObject({
        totalUnits: 31.5, unit: "tab", quantityKind: "maximum"
      });
    }
  });
});


describe("finite waking and bedtime phase followed by an added noon administration", () => {
  it("executes a second-week noon event without dropping the original waking and bedtime doses", () => {
    const relativeDay = (day: number) => ({
      contextCode: { coding: [{
        system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start"
      }] },
      offsetDuration: { value: day, unit: "d" }
    });
    const oneTablet = (event: EventTiming) => ({
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { when: [event] } }
    });
    const course: FhirR6DosageInstruction = {
      step: [
        {
          end: relativeDay(7),
          component: [
            oneTablet(EventTiming.Wake),
            oneTablet(EventTiming["Before Sleep"])
          ]
        },
        {
          start: relativeDay(7),
          component: [
            oneTablet(EventTiming.Wake),
            oneTablet(EventTiming.Noon),
            oneTablet(EventTiming["Before Sleep"])
          ]
        }
      ]
    };
    const start = "2026-11-02T00:00:00+07:00";
    for (const dosage of [
      course,
      toFhirR5Dosages(course),
      toDosageDetails(toFhirR5Dosages(course))
    ]) {
      const times = (date: string) => nextDueDoses(dosage, {
        orderedAt: start,
        from: date + "T00:00:00+07:00",
        timeZone: "Asia/Bangkok",
        eventClock: {
          [EventTiming.Wake]: "06:30",
          [EventTiming.Noon]: "12:00",
          [EventTiming["Before Sleep"]]: "22:00"
        },
        limit: 12
      }).filter(time => time.startsWith(date)).map(time => time.slice(11, 16));
      expect(times("2026-11-02")).toEqual(["06:30", "22:00"]);
      expect(times("2026-11-09")).toEqual(["06:30", "12:00", "22:00"]);
      expect(calculateTotalUnits({
        dosage, from: start, orderedAt: start,
        timeZone: "Asia/Bangkok",
        eventClock: {
          [EventTiming.Wake]: "06:30",
          [EventTiming.Noon]: "12:00",
          [EventTiming["Before Sleep"]]: "22:00"
        },
        durationValue: 14,
        durationUnit: FhirPeriodUnit.Day
      }).totalUnits).toBe(35);
    }
  });
});


describe("waking-hours overnight shifts", () => {
  const course: FhirR6DosageInstruction = {
    step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: {
        period: 3, periodUnit: FhirPeriodUnit.Hour,
        extension: [{
          url: TIMING_EVENT_WINDOW_EXTENSION_URL,
          extension: [
            { url: "start", valueCode: EventTiming.Wake },
            { url: "end", valueCode: EventTiming["Before Sleep"] }
          ]
        }]
      } }
    }] }]
  };
  const variants = [
    course, toFhirR5Dosages(course), toDosageDetails(toFhirR5Dosages(course))
  ];
  const options = {
    timeZone: "Asia/Bangkok" as const,
    orderedAt: "2026-11-02T00:00:00+07:00",
    eventClock: {
      [EventTiming.Wake]: "22:00",
      [EventTiming["Before Sleep"]]: "07:00"
    }
  };

  it("continues the previous wake-day window after midnight without daytime administrations", () => {
    for (const dosage of variants) {
      expect(nextDueDoses(dosage, {
        ...options,
        from: "2026-11-03T00:00:00+07:00",
        limit: 5
      })).toEqual([
        "2026-11-03T01:00:00+07:00",
        "2026-11-03T04:00:00+07:00",
        "2026-11-03T22:00:00+07:00",
        "2026-11-04T01:00:00+07:00",
        "2026-11-04T04:00:00+07:00"
      ]);
    }
  });

  it("admits overnight administrations after a midnight order", () => {
    for (const dosage of variants) {
      expect(nextDueDoses(dosage, {
        ...options,
        from: "2026-11-02T00:00:00+07:00",
        limit: 4
      })).toEqual([
        "2026-11-02T01:00:00+07:00",
        "2026-11-02T04:00:00+07:00",
        "2026-11-02T22:00:00+07:00",
        "2026-11-03T01:00:00+07:00"
      ]);
    }
  });

  it("anchors weekday filtering to the waking date rather than post-midnight clock date", () => {
    const mondayCourse: FhirR6DosageInstruction = {
      step: [{ component: [{
        ...course.step[0].component[0],
        timing: { repeat: {
          ...course.step[0].component[0].timing?.repeat,
          dayOfWeek: [FhirDayOfWeek.Monday]
        } }
      }] }]
    };
    for (const dosage of [mondayCourse, toFhirR5Dosages(mondayCourse)]) {
      expect(nextDueDoses(dosage, {
        ...options,
        from: "2026-11-03T00:00:00+07:00",
        limit: 3
      })).toEqual([
        "2026-11-03T01:00:00+07:00",
        "2026-11-03T04:00:00+07:00",
        "2026-11-09T22:00:00+07:00"
      ]);
    }
  });

  it("preserves ordinary daytime windows and rejects identical wake/sleep clocks", () => {
    for (const dosage of variants) {
      expect(nextDueDoses(dosage, {
        ...options,
        from: "2026-11-02T00:00:00+07:00",
        limit: 3,
        eventClock: {
          [EventTiming.Wake]: "06:30",
          [EventTiming["Before Sleep"]]: "22:00"
        }
      })).toEqual([
        "2026-11-02T06:30:00+07:00",
        "2026-11-02T09:30:00+07:00",
        "2026-11-02T12:30:00+07:00"
      ]);
      expect(() => nextDueDoses(dosage, {
        ...options,
        from: "2026-11-02T00:00:00+07:00",
        limit: 1,
        eventClock: {
          [EventTiming.Wake]: "22:00",
          [EventTiming["Before Sleep"]]: "22:00"
        }
      })).toThrow("WAKE precedes HS");
    }
  });

  it("counts overnight administrations only within the requested finite treatment window", () => {
    for (const dosage of variants) {
      expect(calculateTotalUnits({
        dosage,
        ...options,
        from: "2026-11-02T00:00:00+07:00",
        durationValue: 2,
        durationUnit: FhirPeriodUnit.Day
      }).totalUnits).toBe(6);
    }
  });
});


describe("repeating R6 course intervals crossing cycle boundaries", () => {
  const orderedAt = "2026-11-02T00:00:00+07:00";
  const relative = (value: number) => ({
    contextCode: { coding: [{
      system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start"
    }] },
    offsetDuration: { value, unit: "d", system: "http://unitsofmeasure.org", code: "d" }
  });
  const makeCycle = (start: number, end: number): FhirR6DosageInstruction => ({
    repeatCycle: { value: 14, unit: "d", code: "d" },
    step: [{ start: relative(start), end: relative(end), component: [{
      timing: { repeat: { timeOfDay: ["08:00:00"] } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }]
    }] }]
  });
  const on = (dosage: FhirR6DosageInstruction | FhirDosage[], day: string) =>
    nextDueDoses(dosage, {
      orderedAt, from: day + "T00:00:00+07:00",
      timeZone: "Asia/Bangkok", limit: 6
    }).filter(ts => ts.startsWith(day));

  it("retains the active prior-cycle dose after a new cycle begins", () => {
    const course = makeCycle(7, 21);
    for (const dosage of [course, toFhirR5Dosages(course)]) {
      expect(on(dosage, "2026-11-02")).toEqual([]);
      for (const day of ["2026-11-09", "2026-11-16", "2026-11-23", "2026-11-29"]) {
        expect(on(dosage, day)).toEqual([day + "T08:00:00+07:00"]);
      }
      expect(calculateTotalUnits({
        dosage, orderedAt, from: orderedAt, timeZone: "Asia/Bangkok",
        durationValue: 28, durationUnit: FhirPeriodUnit.Day
      }).totalUnits).toBe(21);
    }
  });

  it("retains a genuine seven-day rest in an ordinary 7-on/7-off cycle", () => {
    const course = makeCycle(0, 7);
    for (const dosage of [course, toFhirR5Dosages(course)]) {
      expect(on(dosage, "2026-11-02")).toEqual(["2026-11-02T08:00:00+07:00"]);
      expect(on(dosage, "2026-11-09")).toEqual([]);
      expect(on(dosage, "2026-11-16")).toEqual(["2026-11-16T08:00:00+07:00"]);
      expect(calculateTotalUnits({
        dosage, orderedAt, from: orderedAt, timeZone: "Asia/Bangkok",
        durationValue: 28, durationUnit: FhirPeriodUnit.Day
      }).totalUnits).toBe(14);
    }
  });
  it("merges overlapping cycles chronologically without deduplicating administrations", () => {
    const course = makeCycle(0, 21);
    for (const dosage of [course, toFhirR5Dosages(course)]) {
      expect(nextDueDoses(dosage, {
        orderedAt, from: "2026-11-16T00:00:00+07:00", timeZone: "Asia/Bangkok", limit: 3
      })).toEqual([
        "2026-11-16T08:00:00+07:00", "2026-11-16T08:00:00+07:00",
        "2026-11-17T08:00:00+07:00"
      ]);
      expect(calculateTotalUnits({ dosage, orderedAt, from: orderedAt,
        timeZone: "Asia/Bangkok", durationValue: 28, durationUnit: FhirPeriodUnit.Day
      }).totalUnits).toBe(35);
      expect(calculateTotalUnits({ dosage, orderedAt, from: "2026-11-16T00:00:00+07:00",
        timeZone: "Asia/Bangkok", durationValue: 7, durationUnit: FhirPeriodUnit.Day
      }).totalUnits).toBe(14);
    }
  });

  it("keeps a finite delayed component even when its onset is after one whole cycle", () => {
    const course = makeCycle(21, 28);
    for (const dosage of [course, toFhirR5Dosages(course)]) {
      expect(nextDueDoses(dosage, { orderedAt, from: orderedAt,
        timeZone: "Asia/Bangkok", limit: 1
      })).toEqual(["2026-11-23T08:00:00+07:00"]);
      expect(calculateTotalUnits({ dosage, orderedAt, from: orderedAt,
        timeZone: "Asia/Bangkok", durationValue: 42, durationUnit: FhirPeriodUnit.Day
      }).totalUnits).toBe(14);
    }
  });

  it("does not accumulate unbounded daily administrations at each cycle restart", () => {
    const course = makeCycle(0, 7);
    delete course.step[0].end;
    for (const dosage of [course, toFhirR5Dosages(course)]) {
      expect(on(dosage, "2026-11-16")).toEqual(["2026-11-16T08:00:00+07:00"]);
      expect(calculateTotalUnits({ dosage, orderedAt, from: orderedAt,
        timeZone: "Asia/Bangkok", durationValue: 28, durationUnit: FhirPeriodUnit.Day
      }).totalUnits).toBe(28);
    }
  });

  it("preserves calendar-month offsets rather than treating each month as thirty days", () => {
    const month = (value: number) => ({ ...relative(value),
      offsetDuration: { value, unit: "mo", code: "mo" }
    });
    const course = makeCycle(0, 7);
    course.repeatCycle = { value: 1, unit: "mo", code: "mo" };
    course.step[0].start = month(1);
    course.step[0].end = month(2);
    const monthStart = "2026-11-01T00:00:00+07:00";
    for (const dosage of [course, toFhirR5Dosages(course)]) {
      expect(nextDueDoses(dosage, { orderedAt: monthStart, from: "2027-01-01T00:00:00+07:00",
        timeZone: "Asia/Bangkok", limit: 1
      })).toEqual(["2027-01-01T08:00:00+07:00"]);
      expect(calculateTotalUnits({ dosage, orderedAt: monthStart, from: monthStart,
        timeZone: "Asia/Bangkok", durationValue: 3, durationUnit: FhirPeriodUnit.Month
      }).totalUnits).toBe(62);
    }
  });

  it("bounds each independent concurrent component within a repeated step", () => {
    const course = makeCycle(0, 7);
    delete course.step[0].end;
    course.step[0].component[0].timing!.repeat!.boundsDuration = {
      value: 21, unit: "d", code: "d"
    };
    course.step[0].component.push({
      timing: { repeat: { timeOfDay: ["20:00:00"] } },
      doseAndRate: [{ doseQuantity: { value: 0.5, unit: "tab" } }]
    });
    for (const dosage of [course, toFhirR5Dosages(course)]) {
      expect(on(dosage, "2026-11-16")).toEqual([
        "2026-11-16T08:00:00+07:00", "2026-11-16T08:00:00+07:00",
        "2026-11-16T20:00:00+07:00"
      ]);
      expect(calculateTotalUnits({ dosage, orderedAt, from: orderedAt,
        timeZone: "Asia/Bangkok", durationValue: 28, durationUnit: FhirPeriodUnit.Day
      }).totalUnits).toBe(49);
    }
  });

  it("stops the already-supported three-cycle instruction after the third course", () => {
    const parsed = parseSig("1 tab daily for 7 days then stop for 7 days repeat for 3 cycles");
    expect(getCourseCycleCount(parsed.fhirNext)).toBe(3);
    expect(parsed.fhirNext.step[0].count).toBeUndefined();
    for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      expect(nextDueDoses(dosage, { orderedAt, from: "2026-12-14T00:00:00+07:00",
        timeZone: "Asia/Bangkok", limit: 3
      })).toEqual([]);
      expect(calculateTotalUnits({ dosage, orderedAt, from: orderedAt,
        timeZone: "Asia/Bangkok", durationValue: 56, durationUnit: FhirPeriodUnit.Day
      }).totalUnits).toBe(21);
    }
  });

  it("keeps the last counted cycle's finite tail but never starts a fourth cycle", () => {
    const course = makeCycle(7, 21);
    course.modifierExtension = [{ url: COURSE_CYCLE_COUNT_EXTENSION_URL, valueInteger: 3 }];
    for (const dosage of [course, toFhirR5Dosages(course)]) {
      expect(on(dosage, "2026-12-14")).toEqual(["2026-12-14T08:00:00+07:00"]);
      expect(on(dosage, "2026-12-21")).toEqual([]);
      expect(calculateTotalUnits({ dosage, orderedAt, from: orderedAt,
        timeZone: "Asia/Bangkok", durationValue: 70, durationUnit: FhirPeriodUnit.Day
      }).totalUnits).toBe(42);
    }
  });

  it.each([", then stop for 7 days; repeat", "; then stop for 7 days. Repeat", ". Then stop for 7 days, repeat"])(
    "preserves a counted source cycle across normal punctuation: %s", tail => {
      const input = "Take 1 tablet daily for 7 days" + tail + " for 3 cycles.";
      const parsed = parseSig(input);
      expect(parsed.fhirNext.repeatCycle?.value).toBe(14);
      expect(getCourseCycleCount(parsed.fhirNext)).toBe(3);
      expect(parsed.fhirNext.step[0].count).toBeUndefined();
      expect(parsed.fhirNext.renderedInstruction).toBe(input);
      for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
        expect(nextDueDoses(dosage, { orderedAt, from: "2026-12-14T00:00:00+07:00",
          timeZone: "Asia/Bangkok", limit: 3
        })).toEqual([]);
        expect(calculateTotalUnits({ dosage, orderedAt, from: orderedAt,
          timeZone: "Asia/Bangkok", durationValue: 56, durationUnit: FhirPeriodUnit.Day
        }).totalUnits).toBe(21);
      }
    }
  );

  it.each([1, 3])("shows a source-less cycle count of %i in both languages", count => {
    const course = makeCycle(0, 7);
    course.modifierExtension = [{ url: COURSE_CYCLE_COUNT_EXTENSION_URL, valueInteger: count }];
    for (const input of [course, toFhirR5Dosages(course)]) {
      expect(formatSig(input, "long", { locale: "en" }))
        .toContain(count + (count === 1 ? " cycle" : " cycles"));
      expect(formatSig(input, "long", { locale: "th" })).toContain(count + " รอบ");
    }
  });

});

describe("scalar R5 retained-course execution parity", () => {
  const options = {
    timeZone: "Asia/Bangkok",
    orderedAt: "2026-11-02T00:00:00+07:00",
    from: "2026-11-02T00:00:00+07:00"
  };
  const course = parseSig("Take 1 tablet at 08:00 for 7 days then stop for 7 days repeat for 3 cycles").fhirNext;

  it("keeps later active cycles and the final cycle bound when one retained R5 row is supplied", () => {
    const row = toFhirR5Dosages(course)[0];
    for (const dosage of [row, { ...row, text: undefined, patientInstruction: undefined }]) {
      expect(nextDueDoses(dosage, {
        ...options, from: "2026-11-16T00:00:00+07:00", limit: 2
      })).toEqual(["2026-11-16T08:00:00+07:00", "2026-11-17T08:00:00+07:00"]);
      expect(nextDueDoses(dosage, {
        ...options, from: "2026-12-14T00:00:00+07:00", limit: 2
      })).toEqual([]);
    }
  });

  it("counts three active weeks as 21 tablets rather than only the first seven", () => {
    const row = toFhirR5Dosages(course)[0];
    for (const dosage of [course, [row], row, { ...row, text: undefined, patientInstruction: undefined }]) {
      expect(calculateTotalUnits({
        ...options, dosage, durationValue: 56, durationUnit: FhirPeriodUnit.Day
      }).totalUnits).toBe(21);
    }
  });

  it("preserves a delayed source-less start for a single retained course row", () => {
    const day = (value: number) => ({
      contextCode: { coding: [{
        system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start"
      }] },
      offsetDuration: { value, unit: "d", code: "d" }
    });
    const delayed: FhirR6DosageInstruction = { step: [{
      start: day(14), end: day(21), component: [{
        timing: { repeat: { timeOfDay: ["08:00:00"] } },
        doseAndRate: [{ doseQuantity: { value: 0.5, unit: "tab" } }]
      }]
    }] };
    const row = toFhirR5Dosages(delayed)[0];
    expect(nextDueDoses(row, { ...options, limit: 2 })).toEqual([
      "2026-11-16T08:00:00+07:00", "2026-11-17T08:00:00+07:00"
    ]);
    expect(calculateTotalUnits({
      ...options, dosage: row, durationValue: 28, durationUnit: FhirPeriodUnit.Day
    }).totalUnits).toBe(3.5);
  });
});

describe("execution follows typed course semantics rather than narrative reparsing", () => {
  const options = {
    timeZone: "Asia/Bangkok",
    orderedAt: "2026-11-02T00:00:00+07:00",
    from: "2026-11-16T00:00:00+07:00",
    limit: 2
  };
  it.each(["text", "patientInstruction"] as const)("does not invent additional cycles from retained %s", field => {
    const dosage: FhirDosage = {
      [field]: "Take 1 tablet daily for 7 days, then stop for 7 days and repeat.",
      timing: { repeat: {
        timeOfDay: ["08:00:00"], boundsDuration: { value: 7, unit: "d", code: "d" }
      } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }]
    };
    // Narrative survives an edit/import, but cannot recreate absent cycle fields.
    expect(nextDueDoses(dosage, options)).toEqual([]);
    expect(calculateTotalUnits({
      ...options, from: options.orderedAt, dosage,
      durationValue: 56, durationUnit: FhirPeriodUnit.Day
    }).totalUnits).toBe(7);
    expect(dosage[field]).toBe("Take 1 tablet daily for 7 days, then stop for 7 days and repeat.");
  });
});

describe("monthly execution does not reparse retained narrative", () => {
  it.each(["text", "patientInstruction"] as const)("keeps the structured monthly anchor when stale %s is present", field => {
    const dosage: FhirDosage = {
      [field]: "Take on the first Monday of each month.",
      timing: { repeat: {
        period: 1, periodUnit: FhirPeriodUnit.Month,
        dayOfWeek: [FhirDayOfWeek.Monday], timeOfDay: ["08:00:00"],
        boundsPeriod: { start: "2026-11-09" }
      } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }]
    };
    const options = {
      timeZone: "Asia/Bangkok", orderedAt: "2026-11-09T00:00:00+07:00",
      from: "2026-11-09T00:00:00+07:00", limit: 3
    };
    for (const input of [dosage, toDosageDetails([dosage]), toFhirR5Dosages(toDosageDetails([dosage]))]) {
      expect(nextDueDoses(input, options)).toEqual([
        "2026-11-09T08:00:00+07:00", "2026-12-14T08:00:00+07:00", "2027-01-11T08:00:00+07:00"
      ]);
    }
    expect(dosage[field]).toBe("Take on the first Monday of each month.");
  });
});

describe("one-time activity timing is owned by HPSG, not counseling text", () => {
  const options = {
    timeZone: "Asia/Bangkok",
    orderedAt: "2026-11-02T08:00:00+07:00",
    from: "2026-11-02T08:00:00+07:00", limit: 2
  };
  it.each(["Do not drive after taking.", "Do not lie down after taking."])(
    "does not cancel a one-time administration because of separate advice: %s", advice => {
      const parsed = parseSig("Take 1 tablet once. " + advice);
      for (const dosage of [parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
        expect(nextDueDoses(dosage, options)).toEqual(["2026-11-02T08:00:00+07:00"]);
        expect(calculateTotalUnits({ ...options, dosage,
          durationValue: 1, durationUnit: FhirPeriodUnit.Day
        }).totalUnits).toBe(1);
      }
      expect(parsed.longText.toLowerCase()).toContain(advice.toLowerCase().replace(/\.$/u, ""));
    }
  );

  it.each(["menstruation ends", "menstruation finishes", "dressing change"])(
    "keeps an administration-owned unresolved activity anchor without relying on source prose: %s", activity => {
      const parsed = parseSig("Insert 1 tablet vaginally once after " + activity + ".");
      expect(parsed.meta.canonical.clauses[0].schedule?.activityTiming).toEqual([
        expect.objectContaining({ relation: "after", activity: expect.objectContaining({ text: activity }) })
      ]);
      const dosage = { ...parsed.fhir, text: undefined, patientInstruction: undefined, additionalInstruction: undefined };
      for (const input of [dosage, toDosageDetails([dosage]), toFhirR5Dosages(toDosageDetails([dosage]))]) {
        expect(nextDueDoses(input, options)).toEqual([]);
        expect(calculateTotalUnits({ ...options, dosage: input,
          durationValue: 1, durationUnit: FhirPeriodUnit.Day
        })).toMatchObject({
          totalUnits: 1, unit: "tab", quantityKind: "maximum",
          explanation: expect.stringContaining("activity trigger")
        });
      }
      expect(parsed.longText.toLowerCase()).toContain(activity);
    }
  );

  it("keeps a one-time unresolved activity as future supply capacity, not a timed event", () => {
    const dosage = parseSig("Insert 1 tablet vaginally once after menstruation ends.").fhir;
    const base = { ...options, from: "2026-11-10T08:00:00+07:00",
      durationValue: 1, durationUnit: FhirPeriodUnit.Day };
    expect(nextDueDoses(dosage, base)).toEqual([]);
    expect(calculateTotalUnits({ ...base, dosage })).toMatchObject({
      totalUnits: 1, quantityKind: "maximum"
    });
    expect(calculateTotalUnits({ ...base, dosage, priorCount: 1 })).toMatchObject({
      totalUnits: 0, quantityKind: "maximum"
    });
    expect(calculateTotalUnits({ ...base, dosage,
      priorDoseTimes: ["2026-11-03T08:00:00+07:00"]
    })).toMatchObject({ totalUnits: 0, quantityKind: "maximum" });
    expect(calculateTotalUnits({ ...base, dosage,
      from: "2026-11-01T08:00:00+07:00"
    })).toMatchObject({ totalUnits: 0, quantityKind: "maximum" });
  });

  it.each(["patientInstruction", "additionalInstruction"] as const)(
    "does not let imported %s veto a structured one-time dated dose", field => {
      const advice = "Do not drive after taking.";
      const dosage: FhirDosage = {
        timing: { repeat: { count: 1, boundsPeriod: { start: options.orderedAt } } },
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        ...(field === "patientInstruction" ? { patientInstruction: advice } : { additionalInstruction: [{ text: advice }] })
      };
      expect(nextDueDoses(dosage, options)).toEqual(["2026-11-02T08:00:00+07:00"]);
      expect(calculateTotalUnits({ ...options, dosage,
        durationValue: 1, durationUnit: FhirPeriodUnit.Day
      }).totalUnits).toBe(1);
    }
  );
});

describe("Thai one-time event ownership", () => {
  it.each([
    { input: "รับประทาน 1 เม็ด ครั้งเดียวหลังฟอกไต", due: [], activity: true },
    { input: "รับประทาน 1 เม็ด ครั้งเดียว ห้ามขับรถหลังรับประทานยา", due: ["2026-11-02T08:00:00+07:00"], activity: false }
  ])("keeps activity timing distinct from separate counseling: $input", ({ input, due, activity }) => {
    const parsed = parseSig(input, { locale: "th" });
    expect(Boolean(parsed.meta.canonical.clauses[0].schedule?.activityTiming?.length)).toBe(activity);
    for (const dosage of [parsed.fhir, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      expect(nextDueDoses(dosage, {
        timeZone: "Asia/Bangkok", orderedAt: "2026-11-02T08:00:00+07:00",
        from: "2026-11-02T08:00:00+07:00", limit: 1
      })).toEqual(due);
    }
    expect(parsed.input).toBe(input);
  });
});


describe("selective withholding targets individual administrations", () => {
  const orderedAt = "2026-11-02T00:00:00+07:00";
  it.each([
    ["Take 1 tablet at 08:00 and 20:00 daily, but hold only the 20:00 dose if blood pressure is below 100 mmHg.", "08:00"],
    ["Take 1 tablet at 08:00 and 20:00 daily, but hold only the 08:00 dose if blood pressure is below 100 mmHg.", "20:00"],
    ["Take 1 tablet at 08:00 and 20:00 daily, but hold the evening dose if blood pressure is below 100 mmHg.", "08:00"],
    ["Take 1 tablet at 08:00 and 20:00 daily. If blood pressure is below 100 mmHg, hold the evening dose only.", "08:00"],
    ["Take 1 tablet at 08:00 and 20:00 daily, but hold 20:00 if blood pressure is below 100 mmHg.", "08:00"],
    ["Take 1 tablet at 08:00 and 20:00 daily, but hold only 20:00 if blood pressure is below 100 mmHg.", "08:00"],
    ["Take 1 tablet at 08:00 and 20:00 daily. Omit PM if blood pressure is below 100 mmHg.", "08:00"]
  ])("does not suppress the unaffected scheduled dose: %s", (input, unaffected) => {
    const parsed = parseSig(input);
    for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const on = (bp: number) => nextDueDoses(dosage, {
        orderedAt, from: orderedAt, timeZone: "Asia/Bangkok", limit: 6,
        evaluateCondition: condition => evaluateMedicationCondition(condition, { "blood pressure": bp })
      }).filter(value => value.startsWith("2026-11-02")).map(value => value.slice(11,16));
      expect(on(90)).toEqual([unaffected]);
      expect(on(110)).toEqual(["08:00", "20:00"]);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
    expect(parsed.fhirNext.step[0].component).toHaveLength(2);
  });

  it.each([
    "Take 1 tablet at 08:00 and 20:00 every day, except omit the evening dose on Sundays.",
    "Take 1 tablet at 08:00 and 20:00 every day, except omit the 20:00 dose on Sundays.",
    "Take 1 tablet at 08:00 and 20:00 every day. Omit the evening dose every Sunday.",
    "Take 1 tablet at 08:00 and 20:00 every day. On Sundays omit the 20:00 dose.",
    "Take 1 tablet at 08:00 and 20:00 every day; skip 20:00 on Sundays.",
    "Take 1 tablet at 08:00 and 20:00 every day. Do not take the evening tablet on Sundays."
  ])("keeps morning dosing on a day with a selected evening omission: %s", input => {
    const parsed = parseSig(input);
    for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const on = (day: string) => nextDueDoses(dosage, {
        orderedAt, from: day + "T00:00:00+07:00", timeZone: "Asia/Bangkok", limit: 6
      }).filter(value => value.startsWith(day)).map(value => value.slice(11,16));
      expect(on("2026-11-08")).toEqual(["08:00"]);
      expect(on("2026-11-09")).toEqual(["08:00", "20:00"]);
      expect(calculateTotalUnits({ dosage, orderedAt, from: orderedAt,
        timeZone: "Asia/Bangkok", durationValue: 7, durationUnit: FhirPeriodUnit.Day
      }).totalUnits).toBe(13);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
  });
  it("retains both slots of an explicit all-dose hold and does not reinterpret a physical hold", () => {
    const all = parseSig("Take 1 tablet at 08:00 and 20:00 daily; hold all doses if blood pressure is below 100 mmHg.");
    const base = { orderedAt, from: orderedAt, timeZone: "Asia/Bangkok", limit: 3 };
    expect(nextDueDoses(all.fhirNext, { ...base, evaluateCondition: condition =>
      evaluateMedicationCondition(condition, { "blood pressure": 90 }) })).toEqual([]);
    const physical = parseSig("Take 1 tablet at 08:00 and 20:00 daily. Hold your breath during inhalation.");
    expect(nextDueDoses(physical.fhirNext, { ...base, evaluateCondition: () => false })
      .filter(value => value.startsWith("2026-11-02")).map(value => value.slice(11,16)))
      .toEqual(["08:00", "20:00"]);
  });

  it("partitions a selected meal-event dose without losing its before-meal relation", () => {
    const source = "Take 1 tablet before breakfast and dinner daily; hold the dinner dose if blood pressure is below 100 mmHg.";
    const parsed = parseSig(source);
    expect(parsed.fhirNext.step[0].component.map(component => component.timing?.repeat?.when))
      .toEqual([["ACM"], ["ACV"]]);
    for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const base = { orderedAt, from: orderedAt, timeZone: "Asia/Bangkok",
        eventClock: { CM: "08:00", CV: "18:00" }, limit: 5 };
      const on = (bp: number) => nextDueDoses(dosage, { ...base,
        evaluateCondition: condition => evaluateMedicationCondition(condition, { "blood pressure": bp })
      }).filter(value => value.startsWith("2026-11-02")).map(value => value.slice(11,16));
      // No numeric offset was supplied: preserve the relative event codes
      // while using the configured anchors, rather than inventing 30 minutes.
      expect(on(90)).toEqual(["08:00"]);
      expect(on(110)).toEqual(["08:00", "18:00"]);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

});


describe("symptom-conditioned withholding keeps positive PRN distinct", () => {
  const orderedAt = "2026-11-02T00:00:00+07:00";
  const evaluate = (present: boolean) => (condition: MedicationCondition): boolean => {
    const visit = (value: MedicationCondition): boolean => value.kind === "not" ? !visit(value.condition) :
      value.kind === "all" ? value.conditions.every(visit) :
      value.kind === "any" ? value.conditions.some(visit) : present;
    return visit(condition);
  };
  it.each([
    "Take 1 tablet at 08:00 daily. If dizzy, hold the morning dose.",
    "Take 1 tablet at 08:00 daily. On days with dizziness, hold the morning dose.",
    "Take 1 tablet at 08:00 daily. If dizzy, omit the morning dose."
  ])("uses the existing typed withholding action to license the conditional predicate: %s", source => {
    const parsed = parsePublicSig(source);
    for (const dosage of [parsed.fhirNext, parsed.fhir, toFhirR5Dosages(parsed.fhirNext)]) {
      const options = { orderedAt, from: orderedAt, timeZone: "Asia/Bangkok", limit: 2 };
      expect(nextDueDoses(dosage, { ...options, evaluateCondition: evaluate(true) })).toEqual([]);
      expect(nextDueDoses(dosage, { ...options, evaluateCondition: evaluate(false) })[0])
        .toBe("2026-11-02T08:00:00+07:00");
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });
  it.each([
    "Take 1 tablet at 08:00 daily. If dizzy, hold your breath.",
    "Take 1 tablet at 08:00 daily. If dizzy, do not hold the morning dose."
  ])("does not invent a medication-withholding guard for a different action sense: %s", source => {
    const parsed = parsePublicSig(source);
    expect(nextDueDoses(parsed.fhirNext, { orderedAt, from: orderedAt,
      timeZone: "Asia/Bangkok", limit: 1, evaluateCondition: evaluate(true) })[0])
      .toBe("2026-11-02T08:00:00+07:00");
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });
});


describe("later counseling never changes an earlier selective withholding guard", () => {
  const orderedAt = "2026-11-02T00:00:00+07:00";
  it.each(["avoid alcohol", "งดสุรา", "ห้ามขับรถหลังรับประทานยา", "do not drive"])(
    "keeps the clinical guard and dose target when adding unrelated counseling: %s", advice => {
      const input = "1 tab PO at 08:00 and 20:00 x14d; HOLD 20:00 dose if SBP <100; " + advice;
      const parsed = parsePublicSig(input);
      for (const dosage of [parsed.fhirNext, parsed.fhir, toFhirR5Dosages(parsed.fhirNext)]) {
        for (const sbp of [90, 130]) {
          const options = { orderedAt, from: orderedAt, timeZone: "Asia/Bangkok",
            evaluateCondition: (condition: MedicationCondition) => evaluateMedicationCondition(condition, { sbp }), limit: 4 };
          expect(nextDueDoses(dosage, options).filter(value => value.startsWith("2026-11-02"))
            .map(value => value.slice(11,16))).toEqual(sbp < 100 ? ["08:00"] : ["08:00", "20:00"]);
          expect(calculateTotalUnits({ dosage, ...options, durationValue: 28, durationUnit: FhirPeriodUnit.Day }).totalUnits)
            .toBe(sbp < 100 ? 14 : 28);
        }
      }
      expect(parsed.fhirNext.renderedInstruction).toBe(input);
    }
  );
});

describe("whole-week civil cadence with an authored weekday", () => {
  it.each([
    { name: "seven days and Monday", period: 7, periodUnit: FhirPeriodUnit.Day, weekday: true, clock: true,
      dates: ["2026-01-12", "2026-01-19"], total: 2 },
    { name: "fourteen days and Monday", period: 14, periodUnit: FhirPeriodUnit.Day, weekday: true, clock: true,
      dates: ["2026-01-12", "2026-01-26"], total: 1 },
    { name: "one week and Monday", period: 1, periodUnit: FhirPeriodUnit.Week, weekday: true, clock: true,
      dates: ["2026-01-12", "2026-01-19"], total: 2 },
    { name: "seven days and Monday without a clock", period: 7, periodUnit: FhirPeriodUnit.Day, weekday: true, clock: false,
      dates: ["2026-01-12", "2026-01-19"], total: 2 },
    { name: "seven days without a weekday", period: 7, periodUnit: FhirPeriodUnit.Day, weekday: false, clock: true,
      dates: ["2026-01-06", "2026-01-13"], total: 2 }
  ])("keeps the selected dates for $name", ({ period, periodUnit, weekday, clock, dates, total }) => {
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period, periodUnit,
        ...(weekday ? { dayOfWeek: [FhirDayOfWeek.Monday] } : {}),
        ...(clock ? { timeOfDay: ["09:00:00"] } : {}) } }
    };
    const r6: FhirR6DosageInstruction = { step: [{ component: [JSON.parse(JSON.stringify(row))] }] };
    const query = { orderedAt: "2026-01-06T00:00:00Z", from: "2026-01-06T00:00:00Z",
      timeZone: "UTC", limit: 2 };
    for (const input of [row, r6, importCanonicalCourse(row)]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      const expected = dates.map(date => date + (clock ? "T09:00:00+00:00" : "T00:00:00+00:00"));
      expect(nextDueDoses(input, query)).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 14, durationUnit: "d" }))
        .toMatchObject({ totalUnits: total, unit: "tab" });
      expect(course.stages[0].administrations[0].schedule?.recurrence).toMatchObject({ period, periodUnit });
      expect(JSON.stringify(input)).toBe(saved);
    }
  });
});

describe("elapsed intervals retain a single explicit clock as their phase anchor", () => {
  const start = "2026-11-02T00:00:00+07:00";
  const base = { orderedAt: start, from: start, timeZone: "Asia/Bangkok", limit: 40 };
  it.each([
    ["1 tab PO q48h at 08:00 x14d", 48, "08:00:00", 14, 7],
    ["1 tab PO q12h at 08:00 x7d", 12, "08:00:00", 7, 14],
    ["1 tab PO q8h at 06:00 x7d", 8, "06:00:00", 7, 21]
  ] as const)("does not degrade %s into one dose every day", (input, hours, clock, days, total) => {
    const parsed = parseSig(input);
    const plain: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: hours, periodUnit: FhirPeriodUnit.Hour,
        timeOfDay: [clock], boundsDuration: { value: days, unit: "d", code: "d" } } } };
    const course = toDosageDetails([parsed.fhir]);
    const anchor = new Date("2026-11-02T" + clock + "+07:00").getTime();
    const expected = Array.from({ length: total }, (_, i) => anchor + i * hours * 3600000);
    for (const dosage of [plain, parsed.fhir, course, toFhirR5Dosages(course), toDosageDetails(toFhirR5Dosages(course))]) {
      expect(nextDueDoses(dosage, base).map(Date.parse)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...base, durationValue: days, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(total);
    }
  });

  it("does not reanchor a 48-hour regimen when querying a later day", () => {
    const dosage = parseSig("1 tab PO q48h at 08:00 x14d").fhir;
    expect(nextDueDoses(dosage, { ...base, from: "2026-11-03T00:00:00+07:00", limit: 2 })).toEqual([
      "2026-11-04T08:00:00+07:00", "2026-11-06T08:00:00+07:00"
    ]);
  });

  it("derives prior count from the interval rather than one occurrence per clock day", () => {
    const dosage: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { count: 3, period: 12, periodUnit: FhirPeriodUnit.Hour, timeOfDay: ["08:00:00"] } } };
    const options = { ...base, from: "2026-11-03T00:00:00+07:00" };
    expect(nextDueDoses(dosage, options)).toEqual(["2026-11-03T08:00:00+07:00"]);
    expect(calculateTotalUnits({ dosage, ...options, durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(1);
  });

  it.each([
    { boundsStart: "2026-01-01T00:00:00Z", firstDay: "2026-01-03" },
    { boundsStart: "2026-01-03T09:00:00Z", firstDay: "2026-01-04" }
  ])("uses one elapsed count origin after order and bounds: $boundsStart", ({ boundsStart, firstDay }) => {
    const row: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { count: 2, period: 8, periodUnit: FhirPeriodUnit.Hour,
        timeOfDay: ["08:00:00"], boundsPeriod: { start: boundsStart } } }
    };
    const r6: FhirR6DosageInstruction = { step: [{ component: [JSON.parse(JSON.stringify(row))] }] };
    const expected = [firstDay + "T08:00:00+00:00", firstDay + "T16:00:00+00:00"];
    const query = { orderedAt: "2026-01-02T09:00:00Z", from: "2026-01-02T09:00:00Z",
      timeZone: "UTC", limit: 4 };
    for (const input of [row, r6, importCanonicalCourse(row)]) {
      const saved = JSON.stringify(input);
      expect(nextDueDoses(input, query)).toEqual(expected);
      const opening = { ...query, from: firstDay + "T08:00:00Z" };
      expect(nextDueDoses(input, opening)).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...opening, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      const later = { ...query, from: firstDay + "T09:00:00Z" };
      expect(nextDueDoses(input, later)).toEqual([expected[1]]);
      expect(calculateTotalUnits({ dosage: input, ...later, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(JSON.stringify(input)).toBe(saved);
    }
  });

  it("starts a new explicit-clock interval at each finite phase boundary", () => {
    const parsed = parseSig("1 tab PO q12h at 08:00 x7d then 1 tab PO q24h at 08:00 x7d");
    const course = toDosageDetails(parsed.items.map(item => item.fhir));
    for (const dosage of [course, toFhirR5Dosages(course)]) {
      expect(nextDueDoses(dosage, { ...base, limit: 2 })).toEqual([
        "2026-11-02T08:00:00+07:00", "2026-11-02T20:00:00+07:00"
      ]);
      expect(nextDueDoses(dosage, { ...base, from: "2026-11-09T00:00:00+07:00", limit: 2 })).toEqual([
        "2026-11-09T08:00:00+07:00", "2026-11-10T08:00:00+07:00"
      ]);
      expect(calculateTotalUnits({ dosage, ...base, durationValue: 28, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(21);
    }
  });

  it("honors treatment onset and preserves ordinary calendar-day and explicit-list schedules", () => {
    const hourly = parseSig("1 tab PO q12h at 08:00 x7d").fhir;
    expect(nextDueDoses(hourly, { ...base, orderedAt: "2026-11-02T12:00:00+07:00", from: "2026-11-02T12:00:00+07:00", limit: 2 })).toEqual([
      "2026-11-03T08:00:00+07:00", "2026-11-03T20:00:00+07:00"
    ]);
    expect(calculateTotalUnits({ dosage: parseSig("1 tab PO qod at 08:00 x14d").fhir,
      ...base, durationValue: 14, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(7);
    expect(calculateTotalUnits({ dosage: parseSig("1 tab PO at 08:00 and 20:00 x7d").fhir,
      ...base, durationValue: 7, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(14);
  });

  it("keeps hourly elapsed intervals distinct from daily wall-clock lists across DST", () => {
    const options = { timeZone: "America/New_York", orderedAt: "2024-03-09T00:00:00-05:00", from: "2024-03-09T00:00:00-05:00", limit: 4 };
    const hourly = parseSig("1 tab PO q12h at 08:00 x3d").fhir;
    expect(nextDueDoses(hourly, options)).toEqual([
      "2024-03-09T08:00:00-05:00", "2024-03-09T20:00:00-05:00",
      "2024-03-10T09:00:00-04:00", "2024-03-10T21:00:00-04:00"
    ]);
    const clocks = parseSig("1 tab PO at 08:00 and 20:00 x3d").fhir;
    expect(nextDueDoses(clocks, options)).toEqual([
      "2024-03-09T08:00:00-05:00", "2024-03-09T20:00:00-05:00",
      "2024-03-10T08:00:00-04:00", "2024-03-10T20:00:00-04:00"
    ]);
  });
});


describe("registered medication nouns in withholding conditions", () => {
  const orderedAt = "2026-11-02T00:00:00+07:00";
  it.each([
    "1 tab PO at 08:00 x7d; งดยาหาก SBP <90",
    "1 tab PO at 08:00 x7d; ถ้า SBP<90 ให้งดยา",
    "1 tab PO at 08:00 x7d; avoid medication if SBP <90"
  ])("binds a conditional registered avoidance action to the prescribed medication: %s", source => {
    const parsed = parsePublicSig(source);
    for (const dosage of [parsed.fhirNext, parsed.fhir, toFhirR5Dosages(parsed.fhirNext)]) {
      const on = (sbp: number) => nextDueDoses(dosage, { orderedAt, from: orderedAt,
        timeZone: "Asia/Bangkok", limit: 2,
        evaluateCondition: condition => evaluateMedicationCondition(condition, { sbp }) });
      expect(on(80)).toEqual([]);
      expect(on(130)[0]).toBe("2026-11-02T08:00:00+07:00");
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("retains Thai symptom-condition withholding on the medication object", () => {
    const source = "1 tab PO at 08:00 x7d; ถ้าเวียนศีรษะ ให้งดยา";
    const parsed = parsePublicSig(source);
    const evaluator = (present: boolean) => (condition: MedicationCondition) =>
      condition.kind === "not" ? !present : present;
    for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const options = { orderedAt, from: orderedAt, timeZone: "Asia/Bangkok", limit: 2 };
      expect(nextDueDoses(dosage, { ...options, evaluateCondition: evaluator(true) })).toEqual([]);
      expect(nextDueDoses(dosage, { ...options, evaluateCondition: evaluator(false) })[0]).toContain("08:00:00");
    }
  });

  it("uses the same contextual-day daughter as an inverse guard under HOLD", () => {
    const source = "1 tab PO at 08:00 x7d; HOLD on dialysis days";
    const parsed = parsePublicSig(source);
    const evaluate = (member: boolean) => (condition: MedicationCondition) => condition.kind === "not" ? !member : member;
    for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const options = { orderedAt, from: orderedAt, timeZone: "Asia/Bangkok", limit: 2 };
      expect(nextDueDoses(dosage, { ...options, evaluateCondition: evaluate(true) })).toEqual([]);
      expect(nextDueDoses(dosage, { ...options, evaluateCondition: evaluate(false) })[0]).toContain("08:00:00");
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each(["avoid food if SBP <90", "hold your breath if SBP <90", "hold your breath on dialysis days"])(
    "does not turn a different procedural object into a medication guard: %s", advice => {
      const parsed = parsePublicSig("1 tab PO at 08:00 x7d; " + advice);
      expect(nextDueDoses(parsed.fhirNext, { orderedAt, from: orderedAt, timeZone: "Asia/Bangkok", limit: 1,
        evaluateCondition: () => false })[0]).toBe("2026-11-02T08:00:00+07:00");
    }
  );

  it("keeps a second PRN administration's explicit numeric IF separate from its standing dose", () => {
    const source = "1 tab PO at 08:00 x14d; 0.5 tab PO at 20:00 PRN if SBP >160";
    const parsed = parsePublicSig(source);
    for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) for (const sbp of [130, 170]) {
      const due = nextDueDoses(dosage, { orderedAt, from: orderedAt, timeZone: "Asia/Bangkok", limit: 4,
        evaluateCondition: condition => evaluateMedicationCondition(condition, { sbp })
      }).filter(value => value.startsWith("2026-11-02")).map(value => value.slice(11,16));
      expect(due).toEqual(sbp > 160 ? ["08:00", "20:00"] : ["08:00"]);
    }
  });
});


describe("conditional counseling keeps the standing medication scheduled", () => {
  const orderedAt = "2026-11-02T00:00:00+07:00";
  it.each([
    "รับประทานก่อนอาหาร หากคลื่นไส้ให้รับประทานพร้อมอาหาร",
    "หากคลื่นไส้ให้แจ้งแพทย์",
    "if nauseated, contact the doctor"
  ])("keeps a conditional advice action out of the standing dose's PRN/timing: %s", advice => {
    const source = "1 tab PO at 07:00,12:00,18:00 x7d; " + advice;
    const parsed = parsePublicSig(source);
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].asNeeded).not.toBe(true);
    expect(parsed.fhir[0].asNeededFor).toBeUndefined();
    expect(parsed.fhir[0].timing?.repeat?.when ?? []).not.toContain("C");
    for (const dosage of [parsed.fhirNext, parsed.fhir, toFhirR5Dosages(parsed.fhirNext)]) {
      expect(nextDueDoses(dosage, { orderedAt, from: orderedAt, timeZone: "Asia/Bangkok", limit: 3,
        evaluateCondition: () => false }).map(value => value.slice(11,16)))
        .toEqual(["07:00", "12:00", "18:00"]);
      expect(calculateTotalUnits({ dosage, orderedAt, from: orderedAt,
        timeZone: "Asia/Bangkok", durationValue: 28, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(21);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it("does not let later advice arguments erase a preceding numeric HOLD predicate", () => {
    const source = "1 tab PO qAM; HOLD if SBP <100 mmHg; วัดความดันก่อนกินยา หากเวียนศีรษะให้ติดต่อแพทย์";
    const parsed = parsePublicSig(source);
    for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const options = { orderedAt, from: orderedAt, timeZone: "Asia/Bangkok", eventClock: { MORN: "08:00" }, limit: 1 };
      expect(nextDueDoses(dosage, { ...options,
        evaluateCondition: condition => evaluateMedicationCondition(condition, { sbp: 90 }) })).toEqual([]);
      expect(nextDueDoses(dosage, { ...options,
        evaluateCondition: condition => evaluateMedicationCondition(condition, { sbp: 130 }) })[0])
        .toBe("2026-11-02T08:00:00+07:00");
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
  });

  it.each(["Take 1 tablet if nausea.", "If nausea, take 1 tablet.", "Take 1 tablet PRN nausea."])(
    "keeps a genuinely conditional medication administration PRN: %s", source => {
      expect(parsePublicSig(source).fhir[0].asNeeded).toBe(true);
    }
  );
});


{

const parseSig = parsePublicSig;


const freshExecutionInput = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const origin = "2026-01-01T00:00:00Z";
const options = { from: origin, orderedAt: origin, timeZone: "UTC" };
const dose = (value = 1): CanonicalAdministration => ({
  kind: "administration", amounts: [{ quantity: { value, unit: "tab" } }],
  schedule: { recurrence: { frequency: 1, period: 1, periodUnit: Unit.Day, clocks: ["09:00:00"] } },
});
const supply = (dosage: CanonicalAdministration | CanonicalCourse, days: number, extra = {}) =>
  calculateTotalUnits({ ...options, dosage, durationValue: days, durationUnit: Unit.Day, ...extra });
const relative = (value: number, unit = "d") => ({
  anchor: "treatment-start" as const, displacement: { value, unit },
});
const capacity = (count = 2): CanonicalAdministration => ({
  ...dose(), asNeeded: true,
  amounts: [{ range: { low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } } }],
  schedule: { recurrence: { countMax: count,
    occurrenceCap: { max: 2, period: 1, periodUnit: Unit.Day } } },
  limits: [{ scope: "period", amount: { value: 3, unit: "tab" }, period: { value: 24, unit: "h" } }],
});


describe("scoped maximum quantities retain all usable information", () => {
  it.each([false, true])("intersects exact lifetime ceilings regardless of order (%s)", reverse => {
    const input = dose();
    const values = reverse ? [20, 10] : [10, 20];
    input.limits = values.map(value => ({ scope: "lifetime", amount: { value, unit: "tab" } }));
    expect(supply(input, 30).totalUnits).toBe(10);
    expect(supply(input, 30).explanation).not.toContain("could not be applied");
  });
  it.each([false, true])("keeps the known lifetime ceiling beside an incomplete quantity (%s)", reverse => {
    const input = dose();
    input.limits = [{ scope: "lifetime", amount: { value: 10, unit: "tab" } },
      { scope: "lifetime", amount: { unit: "tab" } }];
    if (reverse) input.limits!.reverse();
    expect(supply(input, 14)).toMatchObject({ totalUnits: 10, quantityKind: "maximum" });
    expect(supply(input, 14).explanation).toContain("could not be applied");
    expect(input.limits).toHaveLength(2);
  });
  it("normalizes compatible mass ceilings and leaves incompatible information unresolved", () => {
    const input = dose(500); input.amounts![0].quantity!.unit = "mg";
    input.limits = [{ scope: "lifetime", amount: { value: 2, unit: "g" } },
      { scope: "lifetime", amount: { value: 1500, unit: "mg" } },
      { scope: "lifetime", amount: { value: 1, unit: "mL" } }];
    expect(supply(input, 10).totalUnits).toBe(1500);
    expect(supply(input, 10).explanation).toContain("could not be applied");
    expect(input.limits[2].amount!.unit).toBe("mL");
  });
  it("uses the live supported R5 maximum after lifting", () => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 2, period: 1, periodUnit: Unit.Day, timeOfDay: ["08:00:00", "20:00:00"] } },
      maxDosePerPeriod: [{ numerator: { value: 2, unit: "tab" }, denominator: { value: 1, unit: "d" } }] };
    const lifted = toEzDosages([row])[0];
    const edited = { ...lifted,
      maxDosePerPeriod: [{ numerator: { value: 1, unit: "tab" }, denominator: { value: 1, unit: "d" } }] };
    expect(nextDueDoses(edited, { ...options, limit: 2 })).toEqual([
      "2026-01-01T08:00:00+00:00", "2026-01-02T08:00:00+00:00",
    ]);
  });
});

describe("finite use capacity allocates actual feasible quantities", () => {
  it.each([[1, 1, 2], [2, 1, 3], [2, 2, 4], [3, 2, 5], [4, 2, 6]])(
    "%s uses over %s days has maximum %s tablets", (count, days, expected) => {
      expect(supply(capacity(count), days).totalUnits).toBe(expected);
    });
  it("keeps scarce full doses feasible under a second longer rolling ceiling", () => {
    const input = capacity(2);
    input.limits!.push({ scope: "period", amount: { value: 4, unit: "tab" }, period: { value: 48, unit: "h" } });
    expect(supply(input, 2).totalUnits).toBe(4);
  });
  it("reserves two scarce uses for unequal future capacity windows", () => {
    const member = capacity(3); // One recorded administration leaves two uses.
    member.limits!.push({ scope: "period", amount: { value: 3.5, unit: "tab" }, period: { value: 48, unit: "h" } });
    // Prior2 expires from the24h cap atJan1 01:00, then the48h cap
    // atJan2 01:00. Quantities1.5 and2 atthose times attain the3.5 cap.
    expect(supply(member, 2, { priorDoseTimes: ["2025-12-31T01:00:00Z"] }).totalUnits).toBe(3.5);
  });
  it("optimizes the remaining dose after a full upper dose", () => {
    const member = capacity(2); member.amounts![0].range!.high!.value = 3;
    member.limits = [{ scope: "period", amount: { value: 4, unit: "tab" }, period: { value: 24, unit: "h" } },
      { scope: "period", amount: { value: 5, unit: "tab" }, period: { value: 48, unit: "h" } }];
    // Three atday0 plus two atday1; the48h maximum proves five is optimal.
    expect(supply(member, 2).totalUnits).toBe(5);
  });
  it.each([true, false])("solves quantities jointly across separate daily slots (explicit count%s)", finite => {
    const member = capacity(2); member.amounts![0].range!.low!.value = 1.5;
    member.schedule!.recurrence!.occurrenceCap!.max = 1;
    if (!finite) member.schedule!.recurrence!.countMax = undefined;
    member.limits![0].period = { value: 48, unit: "h" };
    expect(supply(member, 2).totalUnits).toBe(3); //1.5 on each day.
  });
  it("solves fractional doses jointly under a calendar-month allowance", () => {
    const member = capacity(2); member.amounts![0].range!.low!.value = 1.5;
    member.schedule!.recurrence!.occurrenceCap!.max = 1;
    member.limits![0].period = { value: 1, unit: "mo" };
    expect(supply(member, 2).totalUnits).toBe(3);
  });
  it("retains a feasible strict-low optimum instead of assigning a forbidden endpoint", () => {
    const member = capacity(2); member.amounts![0].range!.low!.comparator = ">";
    expect(supply(member, 1).totalUnits).toBe(3); //1.5+1.5, each strictly greater than one.
  });
  it("handles a repeated calendar release after a cutoff re-enters history", () => {
    const member = capacity(3);
    member.limits = [{ scope: "period", amount: { value: 4, unit: "tab" }, period: { value: 1, unit: "mo" } },
      { scope: "period", amount: { value: 2, unit: "tab" }, period: { value: 24, unit: "h" } }];
    const query = { ...options, dosage: member, from: "2026-03-30T07:20:00Z", orderedAt: "2026-03-30T07:20:00Z",
      priorDoseTimes: ["2026-02-28T07:30:00Z", "2026-03-30T07:15:00Z"], durationUnit: Unit.Minute };
    expect(calculateTotalUnits({ ...query, durationValue: 1450 }).totalUnits).toBe(0);
    expect(calculateTotalUnits({ ...query, durationValue: 1460 }).totalUnits).toBe(2);
  });
  it("proves an ordinary large full-dose plan without entering bounded search", () => {
    const member = capacity(50); member.schedule!.recurrence!.occurrenceCap!.max = 50;
    member.limits![0].amount!.value = 100;
    expect(supply(member, 1).totalUnits).toBe(100);
  });
  it("reports a supply-only exact-planning bound without altering the source", () => {
    const member = capacity(33); member.schedule!.recurrence!.occurrenceCap!.max = 1;
    member.amounts![0].range!.low!.value = 1.5;
    member.limits![0].amount!.value = 65; member.limits![0].period = { value: 66, unit: "d" };
    const source = JSON.stringify(member);
    expect(() => supply(member, 33)).toThrow(/32-slot or 50,000-state/);
    expect(JSON.stringify(member)).toBe(source);
    expect(nextDueDoses(member, { ...options, limit: 1 })).toEqual([]);
  });
  it("retains untimed capacity in an explicitly one-civil-day phase", () => {
    const member = capacity(2); member.schedule!.recurrence!.courseLength = { value: 1, unit: "d" };
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "d" },
      stages: [{ administrations: [member] }] };
    expect(supply(course, 2).totalUnits).toBe(6);
  });
  it("does not fit two strict lower doses into one three-tablet window", () => {
    const input = capacity(2); input.amounts![0].range!.low = { value: 1.5, comparator: ">", unit: "tab" };
    expect(supply(input, 1).totalUnits).toBe(2);
    expect(supply(input, 2).totalUnits).toBe(4);
  });
});

describe("civil boundaries retain the intended instant", () => {
  it("retains milliseconds at a zero-day treatment start", () => {
    const member = dose(); member.schedule = { recurrence: { count: 1 } };
    const course: CanonicalCourse = { kind: "course", stages: [{ start: relative(0), administrations: [member] }] };
    const at = "2026-01-01T08:00:00.500Z";
    expect(nextDueDoses(course, { from: at, orderedAt: at, timeZone: "UTC", limit: 1 }))
      .toEqual(["2026-01-01T08:00:00.500+00:00"]);
  });
  it("repeats an implicit first-day start by civil days across spring DST", () => {
    const member = dose(); member.schedule!.recurrence!.clocks = ["08:30:00"];
    const course: CanonicalCourse = { kind: "course", stages: [{
      count: 3, end: relative(1), administrations: [member],
    }] };
    const config = { from: "2026-03-07T09:00:00-05:00", orderedAt: "2026-03-07T09:00:00-05:00",
      timeZone: "America/New_York" };
    expect(nextDueDoses(course, { ...config, limit: 4 })).toEqual([
      "2026-03-08T08:30:00-04:00", "2026-03-09T08:30:00-04:00", "2026-03-10T08:30:00-04:00",
    ]);
    expect(calculateTotalUnits({ ...config, dosage: course, durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe(3);
  });
  it("uses the first midnight of a folded date-only start", () => {
    const input = dose(); input.schedule = { explicitEvents: ["2021-10-28T21:30:00Z"],
      recurrence: { calendarWindow: { start: "2021-10-29", end: "2021-10-29" } } };
    expect(nextDueDoses(input, { from: "2021-10-28T21:00:00Z", timeZone: "Asia/Amman", limit: 1 }))
      .toEqual(["2021-10-29T00:30:00+03:00"]);
  });
  it.each([Unit.Day, Unit.Week])("preserves fractional seconds in a civil %s supply horizon", unit => {
    const day = unit === Unit.Day ? "2026-01-02" : "2026-01-08";
    const input = dose(); input.schedule = { explicitEvents: [
      day + "T12:00:00.250Z", day + "T12:00:00.500Z",
    ] };
    expect(calculateTotalUnits({ ...options, dosage: input, from: "2026-01-01T12:00:00.500Z",
      durationValue: 1, durationUnit: unit }).totalUnits).toBe(1);
    for (const [fraction, expected] of [["250", 1], ["500", 0]] as const) {
      const single = { ...input, schedule: { explicitEvents: [day + "T12:00:00." + fraction + "Z"] } };
      expect(calculateTotalUnits({ ...options, dosage: single, from: "2026-01-01T12:00:00.500Z",
        durationValue: 1, durationUnit: unit }).totalUnits).toBe(expected);
    }
  });
});

describe("overlapping cycles use one chronological admission stream", () => {
  it("compares authored clocks with the inferred upper-frequency plan in a short query", () => {
    const member = dose(); member.schedule!.recurrence = { frequency: 1, frequencyMax: 2,
      period: 1, periodUnit: Unit.Day, clocks: ["06:00:00"], courseLength: { value: 2, unit: "d" } };
    member.limits = [{ scope: "period", amount: { value: 4, unit: "tab" }, period: { value: 24, unit: "h" } }];
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "d" },
      stages: [{ administrations: [member] }] };
    const query = { ...options, from: "2026-01-02T06:00:00Z", limit: 2 };
    expect(nextDueDoses(course, query)).toEqual(["2026-01-02T06:00:00+00:00", "2026-01-02T06:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: course, durationValue: 1, durationUnit: Unit.Hour }).totalUnits).toBe(2);
  });
  it("fills the shared ranged ceiling over full days and still compares a short authored window", () => {
    const member = dose();
    member.amounts = [{ range: { low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } } }];
    member.schedule!.recurrence = { frequency: 1, frequencyMax: 2, period: 1, periodUnit: Unit.Day,
      clocks: ["09:00:00"], courseLength: { value: 2, unit: "d" } };
    member.limits = [{ scope: "period", amount: { value: 4, unit: "tab" }, period: { value: 1, unit: "d" } }];
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "d" },
      stages: [{ administrations: [member] }] };
    expect(supply(course, 2).totalUnits).toBe(8);
    expect(calculateTotalUnits({ ...options, dosage: course, from: "2026-01-02T09:00:00Z",
      durationValue: 1, durationUnit: Unit.Hour }).totalUnits).toBe(4);
  });
  it("does not use a retained inapplicable cap to discard a larger authored plan", () => {
    const member = dose();
    member.amounts = [{ range: { low: { value: 2, unit: "tab" }, high: { value: 3, unit: "tab" } } }];
    member.schedule!.recurrence = { frequency: 1, frequencyMax: 2, period: 1, periodUnit: Unit.Day,
      clocks: ["06:00:00", "09:00:00"], courseLength: { value: 2, unit: "d" } };
    member.limits = [{ scope: "period", amount: { value: 1, unit: "tab" }, period: { value: 1, unit: "d" } }];
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "d" },
      stages: [{ administrations: [member] }] };
    expect(calculateTotalUnits({ ...options, dosage: course, from: "2026-01-01T05:00:00Z",
      durationValue: 5, durationUnit: Unit.Hour }).totalUnits).toBe(6);
  });
  it("detects elapsed-phase overlap first introduced by a later shortened civil cycle", () => {
    const member = dose(); member.schedule!.recurrence = { frequency: 2, period: 1, periodUnit: Unit.Day,
      clocks: ["00:00:00", "00:30:00"], courseLength: { value: 24, unit: "h" } };
    member.limits = [{ scope: "period", amount: { value: 2, unit: "tab" }, period: { value: 2, unit: "h" } }];
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "d" },
      stages: [{ administrations: [member] }] };
    const query = { from: "2026-03-09T00:00:00-04:00", orderedAt: "2026-03-06T00:00:00-05:00",
      timeZone: "America/New_York", limit: 2 };
    expect(nextDueDoses(course, query)).toEqual(["2026-03-09T00:00:00-04:00", "2026-03-09T00:00:00-04:00"]);
    expect(nextDueDoses(course, { ...query, limit: 3 })).toEqual([
      "2026-03-09T00:00:00-04:00", "2026-03-09T00:00:00-04:00", "2026-03-10T00:00:00-04:00"
    ]);
    expect(calculateTotalUnits({ ...query, dosage: course, durationValue: 1, durationUnit: Unit.Hour }).totalUnits).toBe(2);
  });
});

describe("historical and shifted anchors use the same recurrence as scheduling", () => {
  it("consumes all waking-hour interval events before a late finite-count query", () => {
    const member = dose(); member.schedule!.recurrence = { count: 4, frequency: 1,
      period: 4, periodUnit: Unit.Hour, anchors: [EventTiming.Wake] };
    const query = { ...options, from: "2026-01-01T17:00:00Z", eventClock: { WAKE: "08:00", HS: "20:00" }, limit: 5 };
    expect(nextDueDoses(member, query)).toEqual(["2026-01-02T08:00:00+00:00"]);
    expect(nextDueDoses(member, { ...query, priorCount: 2 })).toEqual([
      "2026-01-02T08:00:00+00:00", "2026-01-02T12:00:00+00:00",
    ]);
    expect(supply(member, 1, query).totalUnits).toBe(1);
  });
  it("includes a previous dinner's positive offset after midnight", () => {
    const member = dose(); member.schedule!.recurrence!.anchors = [EventTiming["After Dinner"]];
    member.schedule!.recurrence!.clocks = undefined;
    const query = { ...options, from: "2026-01-02T00:00:00Z", eventClock: { CV: "23:45" }, mealOffsets: { PCV: 30 }, limit: 1 };
    expect(nextDueDoses(member, query)).toEqual(["2026-01-02T00:15:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: member, durationValue: 1, durationUnit: Unit.Hour }).totalUnits).toBe(1);
    const counted = { ...member, schedule: { ...member.schedule,
      recurrence: { ...member.schedule!.recurrence, count: 2 } } };
    expect(nextDueDoses(counted, { ...query, from: "2026-01-03T00:00:00Z", limit: 2 }))
      .toEqual(["2026-01-03T00:15:00+00:00"]);
  });
  it.each([1, 2])("counts a recorded historical administration once with cap %s", ceiling => {
    const member = dose(); member.schedule!.recurrence!.count = 2;
    member.limits = [{ scope: "period", amount: { value: ceiling, unit: "tab" }, period: { value: 24, unit: "h" } }];
    const query = { ...options, from: "2026-01-02T00:00:00Z", priorDoseTimes: ["2026-01-01T09:00:00Z"], limit: 3 };
    expect(nextDueDoses(member, query)).toEqual(["2026-01-02T09:00:00+00:00"]);
    expect(nextDueDoses(member, { ...query, priorCount: 2 })).toEqual([]);
  });
});

describe("supply context applies to actual admission", () => {
  it("uses concentration when enforcing a mass maximum on a volume dose", () => {
    const member = dose(5); member.amounts![0].quantity!.unit = "mL";
    member.schedule!.recurrence = { frequency: 1, period: 6, periodUnit: Unit.Hour };
    member.limits = [{ scope: "period", amount: { value: 200, unit: "mg" }, period: { value: 24, unit: "h" } }];
    expect(supply(member, 1, { context: { strengthRatio: {
      numerator: { value: 100, unit: "mg" }, denominator: { value: 5, unit: "mL" },
    } } }).totalUnits).toBe(10);
    expect(supply(member, 1).totalUnits).toBe(20);
    expect(supply(member, 1).explanation).toContain("could not be applied");
  });
});


describe("round23 execution families", () => {
  const origin = "2026-01-01T00:00:00Z";
  const options = { from: origin, orderedAt: origin, timeZone: "UTC" };
  const relative = (value: number, unit = "d") => ({
    anchor: "treatment-start" as const, displacement: { value, unit },
  });
  const dose = (value = 1): CanonicalAdministration => ({
    kind: "administration", amounts: [{ quantity: { value, unit: "tab" } }],
    schedule: { recurrence: { frequency: 1, period: 1, periodUnit: Unit.Day, clocks: ["08:00:00"] } },
  });
  const ranged = (low = 1.5, high = 2, maximum = 3, hours = 48): CanonicalAdministration => ({
    ...dose(), amounts: [{ range: { low: { value: low, unit: "tab" }, high: { value: high, unit: "tab" } } }],
    limits: [{ scope: "period", amount: { value: maximum, unit: "tab" }, period: { value: hours, unit: "h" } }],
  });
  const supply = (dosage: CanonicalAdministration | CanonicalCourse, days: number, extra = {}) =>
    calculateTotalUnits({ ...options, dosage, durationValue: days, durationUnit: Unit.Day, ...extra });

  describe("calendar and clock identity", () => {
    it.each(["d", "wk", "mo", "a"])("keeps a zero-%s boundary at the second fall-back instant", unit => {
      const member = dose(); member.schedule!.recurrence = { count: 1 };
      const course: CanonicalCourse = { kind: "course", stages: [{ start: relative(0, unit), administrations: [member] }] };
      const anchor = "2026-11-01T06:30:00Z";
      const opts = { from: anchor, orderedAt: anchor, timeZone: "America/New_York", limit: 3 };
      expect(nextDueDoses(course, opts)).toEqual(["2026-11-01T01:30:00-05:00"]);
      expect(supply(course, 1, opts).totalUnits).toBe(1);
    });
    it("orders a midnight clock before the previous dinner's shifted clock", () => {
      const member = dose(); member.schedule!.recurrence!.clocks = ["00:15:00"];
      member.schedule!.recurrence!.anchors = [EventTiming["After Dinner"]];
      const opts = { ...options, from: "2026-01-02T00:00:00Z", eventClock: { CV: "23:30" }, mealOffsets: { PCV: 60 } };
      expect(nextDueDoses(member, { ...opts, limit: 1 })).toEqual(["2026-01-02T00:15:00+00:00"]);
      expect(nextDueDoses(member, { ...opts, limit: 4 })).toEqual([
        "2026-01-02T00:15:00+00:00", "2026-01-02T00:30:00+00:00",
        "2026-01-03T00:15:00+00:00", "2026-01-03T00:30:00+00:00",
      ]);
      const capped: CanonicalAdministration = JSON.parse(JSON.stringify(member));
      capped.schedule!.recurrence!.occurrenceCap = { max: 1, period: 1, periodUnit: Unit.Day };
      expect(nextDueDoses(capped, { ...opts, limit: 2 })).toEqual([
        "2026-01-02T00:15:00+00:00", "2026-01-03T00:15:00+00:00",
      ]);
    });
    it("normalizes an extracted native active-window component like its complete course", () => {
      const wire: FhirR6DosageInstruction = { step: [{ component: [{
        timing: { repeat: { frequency: 21, period: 28, periodUnit: Unit.Day,
          startOffset: { value: 2, unit: "d", code: "d" }, endOffset: { value: 5, unit: "d", code: "d" } } },
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      }] }] };
      const batch = fromFhir(wire), native = batch.items[0].meta.canonical.administration!;
      const anchor = "2026-11-02T00:00:00+07:00";
      const opts = { from: anchor, orderedAt: anchor, timeZone: "Asia/Bangkok", limit: 3 };
      for (const input of [wire, toFhirR5Dosages(wire), batch, native]) {
        expect(nextDueDoses(input, opts)).toEqual([
          "2026-11-04T00:00:00+07:00", "2026-11-05T00:00:00+07:00", "2026-11-06T00:00:00+07:00",
        ]);
        expect(calculateTotalUnits({ dosage: input, ...opts, durationValue: 2, durationUnit: Unit.Day }).totalUnits).toBe(0);
        expect(calculateTotalUnits({ dosage: input, ...opts, durationValue: 28, durationUnit: Unit.Day }).totalUnits).toBe(21);
      }
    });
  });

  describe("quantity dimensions and scoped ceilings", () => {
    it.each(["มิลลิลิตร", undefined])("keeps the coded rate-ratio numerator dimension with display %s", unit => {
      const member = dose();
      member.amounts = [{ rateRatio: { numerator: { value: 10, code: "mL", system: "http://unitsofmeasure.org", unit },
        denominator: { value: 1, code: "h", system: "http://unitsofmeasure.org", unit: "hour" } } }];
      member.schedule!.recurrence = { frequency: 2, period: 1, periodUnit: Unit.Day,
        clocks: ["08:00:00", "20:00:00"], occurrenceDuration: 1, occurrenceDurationUnit: Unit.Hour };
      member.limits = [{ scope: "period", amount: { value: 10, unit: "mL" }, period: { value: 24, unit: "h" } }];
      expect(nextDueDoses(member, { ...options, limit: 2 })).toEqual([
        "2026-01-01T08:00:00+00:00", "2026-01-02T08:00:00+00:00",
      ]);
      expect(supply(member, 1).totalUnits).toBe(10);
    });
    it.each(["tablet ", " TABLETS", "tab"])("applies a range maximum expressed as %s", unit => {
      const member = ranged(1, 3); member.limits = [{ scope: "administration", amount: { value: 2, unit } }];
      expect(supply(member, 1).totalUnits).toBe(2);
      const lifetime = freshExecutionInput(member);
      lifetime.limits = [{ scope: "lifetime", amount: { value: 2, unit } }];
      expect(supply(lifetime, 3).totalUnits).toBe(2);
    });
    it("retains an incompatible ceiling without treating it as a numeric tablet cap", () => {
      const member = ranged(1, 3); member.limits = [{ scope: "administration", amount: { value: 2, unit: "mL" } }];
      expect(supply(member, 1).totalUnits).toBe(3);
      expect(supply(member, 1).explanation).toContain("could not be applied");
      expect(member.limits[0].amount).toEqual({ value: 2, unit: "mL" });
    });
  });

  describe("joint ranged allocation", () => {
    it("allocates 1.5 plus 1.5 across two authored clocks", () => {
      const member = ranged();
      member.schedule!.recurrence = { frequency: 2, period: 1, periodUnit: Unit.Day, clocks: ["08:00:00", "20:00:00"] };
      expect(nextDueDoses(member, { ...options, limit: 2 })).toEqual([
        "2026-01-01T08:00:00+00:00", "2026-01-01T20:00:00+00:00"
      ]);
      expect(supply(member, 1).totalUnits).toBe(3);
    });
    it("jointly allocates across daily repeated phases", () => {
      const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "d" },
        stages: [{ start: relative(0), end: relative(1), administrations: [ranged()] }] };
      expect(supply(course, 2).totalUnits).toBe(3);
      expect(supply(course, 4).totalUnits).toBe(6);
    });
    it("maximizes total quantity separately from admitting the most feasible clocks", () => {
      // Consecutive days share a 36-hour cap; day 1 and day 3 do not.
      // Three 1-tablet doses are feasible, but the true maximum is 2 + 0 + 2.
      expect(supply(ranged(1, 2, 2, 36), 3).totalUnits).toBe(4);
    });
    it("keeps the all-slot proof for a longer alternating quantity plan", () => {
      expect(supply(ranged(1, 2, 3, 48), 50).totalUnits).toBe(75);
    });
    it("intersects multiple rolling windows while allocating the timed range", () => {
      const member = ranged();
      member.limits!.push({ scope: "period", amount: { value: 4.5, unit: "tab" }, period: { value: 72, unit: "h" } });
      expect(supply(member, 4).totalUnits).toBe(6);
    });
    it("keeps a finite counted phase completion after joint quantity allocation", () => {
      const member = ranged(); member.schedule!.recurrence!.count = 2;
      const successor = dose(); successor.schedule!.recurrence!.clocks = ["09:00:00"];
      successor.schedule!.recurrence!.count = 1;
      const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 4, unit: "d" },
        stages: [{ administrations: [member] }, { administrations: [successor] }] };
      expect(supply(course, 2).totalUnits).toBe(4);
    });
    it("enforces strict upper endpoints on timed plans and accepts an interior optimum", () => {
      const member = ranged(1, 2); member.amounts![0].range!.high!.comparator = "<";
      expect(() => supply(member, 1)).toThrow(/no attainable maximum/);
      expect(supply(member, 2).totalUnits).toBe(3);
    });
    it("deduplicates recorded ranged history in repeated chronological supply too", () => {
      const member = ranged(1, 2, 6, 72); member.schedule!.recurrence!.count = 3;
      const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 7, unit: "d" },
        stages: [{ start: relative(0), end: relative(7), administrations: [member] }] };
      expect(supply(course, 1, { from: "2026-01-03T00:00:00Z",
        priorDoseTimes: ["2026-01-01T08:00:00Z"] }).totalUnits).toBe(2);
    });
    it("counts an actual administration once while replaying unmatched finite opportunities", () => {
      const member = ranged(1, 2, 6, 72); member.schedule!.recurrence!.count = 3;
      expect(supply(member, 1, { from: "2026-01-03T00:00:00Z", priorDoseTimes: ["2026-01-01T08:00:00Z"] }).totalUnits).toBe(2);
      expect(supply(member, 1, { from: "2026-01-03T00:00:00Z", priorCount: 1,
        priorDoseTimes: ["2026-01-01T08:00:00Z"] }).totalUnits).toBe(2);
      expect(supply(member, 1, { from: "2026-01-03T00:00:00Z", priorCount: 3,
        priorDoseTimes: ["2026-01-01T08:00:00Z"] }).totalUnits).toBe(0);
    });
    it("distinguishes an unattained strict upper supremum from a smaller attainable maximum", () => {
      const member = ranged(1, 2, 3, 24); member.asNeeded = true;
      member.schedule!.recurrence = { occurrenceCap: { max: 1, period: 1, periodUnit: Unit.Day } };
      member.amounts![0].range!.high!.comparator = "<";
      expect(() => supply(member, 1)).toThrow(/no attainable maximum/);
      const inclusive: CanonicalAdministration = JSON.parse(JSON.stringify(member));
      inclusive.amounts![0].range!.high!.comparator = "<=";
      expect(supply(inclusive, 1).totalUnits).toBe(2);
      const periodLimited: CanonicalAdministration = JSON.parse(JSON.stringify(member));
      periodLimited.limits![0].amount!.value = 1.5;
      expect(supply(periodLimited, 1).totalUnits).toBe(1.5);
      const administrationLimited: CanonicalAdministration = JSON.parse(JSON.stringify(member));
      administrationLimited.limits = [{ scope: "administration", amount: { value: 1.5, unit: "tab" } },
        { scope: "period", amount: { value: 3, unit: "tab" }, period: { value: 24, unit: "h" } }];
      expect(supply(administrationLimited, 1).totalUnits).toBe(1.5);
    });
  });

  describe("untimed capacity inside repeated windows", () => {
    const prn = (): CanonicalAdministration => ({ ...dose(), asNeeded: true,
      schedule: { recurrence: { occurrenceCap: { max: 1, period: 1, periodUnit: Unit.Day } } } });
    it("retains seven daily PRN allowances without creating due times", () => {
      const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "wk" },
        stages: [{ start: relative(0), end: relative(7), administrations: [prn()] }] };
      expect(supply(course, 7)).toMatchObject({ totalUnits: 7, quantityKind: "maximum" });
      expect(supply(course, 14).totalUnits).toBe(14);
      expect(nextDueDoses(course, { ...options, limit: 3 })).toEqual([]);
    });
    it.each([undefined, 1])("allocates untimed ranges jointly across windows with countMax %s", countMax => {
      const member = ranged(); member.asNeeded = true;
      member.schedule!.recurrence = { occurrenceCap: { max: 1, period: 1, periodUnit: Unit.Day } };
      member.schedule!.recurrence!.countMax = countMax;
      const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "d" },
        stages: [{ start: relative(0), end: relative(1), administrations: [member] }] };
      expect(supply(course, 2).totalUnits).toBe(3);
      const bounded: CanonicalCourse = JSON.parse(JSON.stringify(course));
      const boundedMember = bounded.stages[0].administrations[0];
      boundedMember.amounts![0].range!.low!.value = 1;
      boundedMember.amounts![0].range!.high!.comparator = "<";
      expect(supply(bounded, 2).totalUnits).toBe(3);
      expect(nextDueDoses(bounded, { ...options, limit: 2 })).toEqual([]);
    });
    it("keeps each binding two-day count budget while maximizing ranged supply", () => {
      const member = ranged(1.5, 2, 3, 96); member.asNeeded = true;
      member.schedule!.recurrence = { countMax: 1, occurrenceCap: { max: 1, period: 1, periodUnit: Unit.Day } };
      const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 2, unit: "d" },
        stages: [{ start: relative(0), end: relative(2), administrations: [member] }] };
      const retained = JSON.stringify(course);
      // One dose per source window: 1.5 in days 1–2 and 1.5 in days 3–4.
      expect(supply(course, 4).totalUnits).toBe(3);
      expect(supply(course, 2).totalUnits).toBe(2);
      expect(supply(course, 95, { from: "2026-01-01T09:00:00Z", durationUnit: Unit.Hour,
        priorDoseTimes: ["2026-01-01T08:00:00Z"] }).totalUnits).toBe(0);
      expect(nextDueDoses(course, { ...options, limit: 3 })).toEqual([]);
      expect(member.schedule?.recurrence?.countMax).toBe(1);
      expect(JSON.stringify(course)).toBe(retained);
    });
    it("combines timed and untimed members in their resolved windows", () => {
      const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "wk" },
        stages: [{ start: relative(0), end: relative(7), administrations: [prn(), dose(2)] }] };
      expect(supply(course, 7)).toMatchObject({ totalUnits: 21, quantityKind: "maximum" });
      expect(nextDueDoses(course, { ...options, limit: 2 })).toEqual([
        "2026-01-01T08:00:00+00:00", "2026-01-02T08:00:00+00:00",
      ]);
    });
  });

});

describe("review 24: phase history, dimensions, and independent supply oracles", () => {
  it("retains mixed-unit parallel duration ranges without a day-one cut", () => {
    const text = "1 drop OD q2h x1d then 1 drop OD QID; 1 drop OS QID x1mo then 1 drop OS BID";
    const plan = createBoundaryPlan(text);
    const states = plan.segments.map(segment => parseClauseState(segment.text));
    const graph = buildRegimenGraph(plan, plan.segments);
    scopeSequentialPhaseSemantics(states, plan.segments, graph, text);
    const clauses = states.map(state => state.primaryClause);
    clauses[0].schedule!.durationMax = 1;
    clauses[0].schedule!.durationMaxUnit = "wk";
    expect(buildCanonicalParallelRegimen(clauses, plan.segments, plan, graph).kind).toBe("unresolved");
    expect(clauses[0].schedule).toMatchObject({
      period: 2, periodUnit: "h", duration: 1, durationUnit: "d", durationMax: 1, durationMaxUnit: "wk",
    });
    clauses[0].schedule!.durationMaxUnit = "d";
    const exact = buildCanonicalParallelRegimen(clauses, plan.segments, plan, graph);
    expect(exact.kind).toBe("resolved");
    if (exact.kind === "resolved") {
      expect(exact.stages[0].end).toEqual({ value: 1, unit: "d" });
      expect(exact.stages[0].components[0].clause.schedule).toMatchObject({
        duration: 1, durationUnit: "d", durationMax: 1, durationMaxUnit: "d"
      });
    }
    clauses[0].schedule!.durationIsRange = true;
    clauses[0].schedule!.durationMax = undefined;
    clauses[0].schedule!.durationMaxUnit = undefined;
    expect(buildCanonicalParallelRegimen(clauses, plan.segments, plan, graph).kind).toBe("unresolved");
    expect(clauses[0].schedule).toMatchObject({ duration: 1, durationUnit: "d", durationIsRange: true });
  });
  it.each(["approximate", "range"] as const)("preserves independent origins from a typed %s duration compiler input", kind => {
    // This is the typed clause/compiler boundary, not a claim that the public
    // grammar parses an approximate-duration surface or a native editing API.
    const text = "1 drop OS QID x10d then 1 drop OS BID; 1 drop OD BID x7d then 1 drop OD QID";
    const plan = createBoundaryPlan(text);
    const states = plan.segments.map(segment => parseClauseState(segment.text));
    const graph = buildRegimenGraph(plan, plan.segments);
    scopeSequentialPhaseSemantics(states, plan.segments, graph, text);
    const clauses = states.map(state => state.primaryClause);
    if (kind === "approximate") clauses[0].schedule!.durationComparator = "~";
    else {
      clauses[0].schedule!.durationMax = 14;
      clauses[0].schedule!.durationMaxUnit = Unit.Day;
      clauses[0].schedule!.durationIsRange = true;
    }
    const parallel = buildCanonicalParallelRegimen(clauses, plan.segments, plan, graph);
    expect(parallel.kind).toBe("unresolved");
    if (parallel.kind !== "unresolved") return;
    const native = courseFromPartialParallel(parallel, plan.segments.map(segment => segment.text), text);
    const projected = projectCanonicalCourse(native);
    for (const [label, course] of [["native", native], ["R6", courseFromR6(projected.fhirNext)],
      ["stored R5", importCanonicalCourse(JSON.parse(JSON.stringify(projected.fhir)))]] as const) {
      const members = course.stages.reduce<CanonicalAdministration[]>((all, stage) => all.concat(stage.administrations), []);
      const right = members.filter(a => a.target?.text === "right eye");
      const left = members.filter(a => a.target?.text === "left eye");
      expect(right, label).toHaveLength(2); expect(left, label).toHaveLength(2);
      expect(right[0].schedule?.recurrence?.courseLength?.value, label).toBe(7);
      expect(right[1].phaseOrigin?.value, label).toBe(7);
      expect(right[1].phaseOrigin?.code ?? right[1].phaseOrigin?.unit, label).toBe("d");
      expect(left[1].phaseStart?.anchor, label).toBe("unresolved");
      expect(left[1].phaseOrigin, label).toBeUndefined();
      if (kind === "approximate") {
        const length = left[0].schedule?.recurrence?.courseLength;
        expect(length, label).toMatchObject({ value: 10, comparator: "~" });
        expect(length?.code ?? length?.unit, label).toBe("d");
      } else {
        const range = left[0].schedule?.recurrence?.courseLengthRange;
        expect(range, label).toMatchObject({ low: { value: 10 }, high: { value: 14 } });
        expect(range?.low?.code ?? range?.low?.unit, label).toBe("d");
        expect(range?.high?.code ?? range?.high?.unit, label).toBe("d");
      }
      expect(nextDueDoses(right[1], { ...options, limit: 4 }), label).toEqual([
        "2026-01-08T08:00:00+00:00", "2026-01-08T12:00:00+00:00",
        "2026-01-08T16:00:00+00:00", "2026-01-08T20:00:00+00:00",
      ]);
      expect(() => nextDueDoses(course, options), label).toThrow(/treatment-start offset/);
    }
  });

  const infusionRatio = (n?: "<" | "<=" | ">" | ">=", d?: "<" | "<=" | ">" | ">="): CanonicalAdministration => ({
    ...dose(), amounts: [{ rateRatio: {
      numerator: { value: 10, unit: "mL", comparator: n }, denominator: { value: 1, unit: "h", comparator: d },
    } }],
    schedule: { recurrence: { count: 1, clocks: ["09:00:00"],
      occurrenceDuration: 2, occurrenceDurationUnit: Unit.Hour } },
  });
  it("uses the reciprocal denominator bound for rate-ratio supply", () => {
    expect(supply(infusionRatio(), 1)).toMatchObject({ totalUnits: 20, unit: "mL" });
    expect(supply(infusionRatio(undefined, ">="), 1))
      .toMatchObject({ totalUnits: 20, unit: "mL", quantityKind: "maximum" });
    expect(() => supply(infusionRatio(undefined, "<="), 1)).toThrow(/lower bound/);
  });
  it("combines only determined numerator and denominator bounds", () => {
    expect(supply(infusionRatio("<=", ">="), 1)).toMatchObject({ totalUnits: 20, quantityKind: "maximum" });
    expect(() => supply(infusionRatio(">=", "<="), 1)).toThrow(/lower bound/);
    expect(() => supply(infusionRatio("<=", "<="), 1)).toThrow(/rate ratio.*bound/i);
    expect(() => supply(infusionRatio(">=", ">="), 1)).toThrow(/rate ratio.*bound/i);
  });
  const loadingCourse = (count = 1): CanonicalCourse => {
    const loading = dose(2); loading.schedule!.recurrence!.count = count;
    return { kind: "course", stages: [{ administrations: [loading] }, { administrations: [dose()] }] };
  };
  it.each([undefined, 1])("opens maintenance after recorded loading (priorCount=%s)", priorCount => {
    expect(nextDueDoses(loadingCourse(), { ...options, from: "2026-01-02T00:00:00Z",
      priorCount, priorDoseTimes: ["2026-01-01T09:00:00Z"], limit: 2 })).toEqual([
      "2026-01-02T09:00:00+00:00", "2026-01-03T09:00:00+00:00",
    ]);
  });
  it("uses delayed actual loading completion and keeps no-history cadence", () => {
    expect(nextDueDoses(loadingCourse(), { ...options, from: "2026-01-04T00:00:00Z",
      priorCount: 1, priorDoseTimes: ["2026-01-03T15:00:00Z"], limit: 2 })).toEqual([
      "2026-01-04T09:00:00+00:00", "2026-01-05T09:00:00+00:00",
    ]);
    expect(nextDueDoses(loadingCourse(), { ...options, limit: 3 })).toEqual([
      "2026-01-01T09:00:00+00:00", "2026-01-02T09:00:00+00:00", "2026-01-03T09:00:00+00:00",
    ]);
  });
  it("finishes the remaining loading dose before maintenance", () => {
    expect(nextDueDoses(loadingCourse(2), { ...options, from: "2026-01-02T00:00:00Z",
      priorCount: 1, priorDoseTimes: ["2026-01-01T09:00:00Z"], limit: 3 })).toEqual([
      "2026-01-02T09:00:00+00:00", "2026-01-03T09:00:00+00:00", "2026-01-04T09:00:00+00:00",
    ]);
  });
  it("calculates an upper-duration-only infusion inside a bounded course", () => {
    const infusion: CanonicalAdministration = { ...dose(), amounts: [{ rate: { value: 10, unit: "mL/h" } }],
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: Unit.Day, clocks: ["09:00:00"],
        occurrenceDurationMax: 2, occurrenceDurationUnit: Unit.Hour } } };
    const course: CanonicalCourse = { kind: "course", stages: [
      { start: relative(0), end: relative(2), administrations: [infusion] },
    ] };
    expect(supply(course, 2)).toMatchObject({ totalUnits: 40, unit: "mL", quantityKind: "maximum" });
    expect(supply(course, 2).explanation).toContain("upper bound of the infusion-duration range");
    const incomplete: CanonicalCourse = JSON.parse(JSON.stringify(course));
    incomplete.stages[0].administrations[0].schedule!.recurrence!.occurrenceDurationMax = undefined;
    expect(() => supply(incomplete, 2)).toThrow(/infusion duration/i);
  });
  it.each([false, true])("counts eligible calendar doses in an explicit stage (later=%s)", later => {
    const member = dose();
    member.schedule!.recurrence!.calendarWindow = { start: "2026-01-01", end: "2026-01-10" };
    member.schedule!.recurrence!.count = 2;
    const course: CanonicalCourse = { kind: "course", stages: [
      ...(later ? [{ start: relative(0), end: relative(1), administrations: [dose(3)] }] : []),
      { start: relative(3), administrations: [member] },
    ] };
    const from = "2026-01-02T00:00:00Z";
    expect(nextDueDoses(course, { ...options, from, limit: 5 })).toEqual([
      "2026-01-04T09:00:00+00:00", "2026-01-05T09:00:00+00:00",
    ]);
    expect(supply(course, 8, { from }).totalUnits).toBe(2);
    expect(nextDueDoses(course, { ...options, from: "2026-01-05T00:00:00Z",
      priorDoseTimes: ["2026-01-02T09:00:00Z"], limit: 5 })).toEqual(["2026-01-05T09:00:00+00:00"]);
  });
  it("separates first-stage calendar cadence from explicit eligibility", () => {
    const member = dose();
    member.schedule!.recurrence!.calendarWindow = { start: "2026-01-01", end: "2026-01-10" };
    const course: CanonicalCourse = { kind: "course", stages: [
      { start: relative(3), end: relative(6), administrations: [member] },
    ] };
    expect(nextDueDoses(course, { ...options, limit: 10 })).toEqual([
      "2026-01-04T09:00:00+00:00", "2026-01-05T09:00:00+00:00", "2026-01-06T09:00:00+00:00",
    ]);
    expect(supply(course, 7).totalUnits).toBe(3);
    const withoutStageStart = { ...course, stages: [{ ...course.stages[0], start: undefined }] };
    expect(nextDueDoses(withoutStageStart, { ...options, limit: 1 })).toEqual(["2026-01-01T09:00:00+00:00"]);
  });
  it("keeps pre-query PRN allowance but consumes recorded administrations", () => {
    const member = dose(); member.asNeeded = true;
    member.schedule!.recurrence!.count = 2;
    member.schedule!.recurrence!.courseLength = { value: 7, unit: "d" };
    member.limits = [{ scope: "period", amount: { value: 1, unit: "tab" }, period: { value: 1, unit: "d" } }];
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "d" },
      cycleCount: 1, stages: [{ administrations: [member] }] };
    const late = { from: "2026-01-03T00:00:00Z" };
    expect(nextDueDoses(course, { ...options, ...late, limit: 3 })).toEqual([
      "2026-01-03T09:00:00+00:00", "2026-01-04T09:00:00+00:00",
    ]);
    expect(supply(course, 2, late).totalUnits).toBe(2);
    const recorded = { ...late, priorDoseTimes: ["2026-01-02T09:00:00Z"] };
    expect(nextDueDoses(course, { ...options, ...recorded, limit: 3 })).toEqual(["2026-01-03T09:00:00+00:00"]);
    expect(supply(course, 2, recorded).totalUnits).toBe(1);
    const delayedRecorded = { ...late, priorDoseTimes: ["2026-01-01T12:00:00Z"] };
    expect(nextDueDoses(course, { ...options, ...delayedRecorded, limit: 3 }))
      .toEqual(["2026-01-03T09:00:00+00:00"]);
    expect(supply(course, 2, delayedRecorded).totalUnits).toBe(1);
    const scheduled: CanonicalCourse = { ...course, stages: [{ ...course.stages[0],
      administrations: [{ ...member, asNeeded: false }],
    }] };
    expect(nextDueDoses(scheduled, { ...options, ...late, limit: 3 })).toEqual([]);
    expect(supply(scheduled, 2, late).totalUnits).toBe(0);
  });
  it("opens maintenance from the recorded completion of a capped PRN loading phase", () => {
    const loading = dose(); loading.asNeeded = true;
    loading.schedule!.recurrence!.count = 1;
    loading.schedule!.recurrence!.courseLength = { value: 7, unit: "d" };
    loading.limits = [{ scope: "period", amount: { value: 1, unit: "tab" }, period: { value: 1, unit: "d" } }];
    const maintenance = dose(2);
    maintenance.schedule!.recurrence!.courseLength = { value: 3, unit: "d" };
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "d" }, cycleCount: 1,
      stages: [{ administrations: [loading] }, { administrations: [maintenance] }] };
    const history = { from: "2026-01-02T00:00:00Z", priorDoseTimes: ["2026-01-01T12:00:00Z"] };
    expect(nextDueDoses(course, { ...options, ...history, limit: 2 })).toEqual([
      "2026-01-02T09:00:00+00:00", "2026-01-03T09:00:00+00:00",
    ]);
    expect(supply(course, 2, history).totalUnits).toBe(4);
  });

  it.each([[2, 2], [3, 1]])("rejects conflicting BID and %s per %s days in both APIs", (frequency, period) => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { code: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "BID" }] },
        repeat: { frequency, period, periodUnit: Unit.Day } } };
    const currentR6: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: row.doseAndRate, timing: row.timing,
    }] }] };
    for (const input of [row, currentR6]) {
      const original = JSON.stringify(input);
      expect(() => nextDueDoses(input, { ...options, limit: 4 })).toThrow(/timing code.*repeat/i);
      expect(() => calculateTotalUnits({ ...options, dosage: input, durationValue: 2, durationUnit: Unit.Day }))
        .toThrow(/timing code.*repeat/i);
      expect(JSON.stringify(input)).toBe(original);
    }
  });
  it.each(["full", "missing period", "code only"])("preserves compatible/incomplete BID clocks (%s)", variant => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { code: { coding: [{ code: "BID" }] }, ...(variant === "code only" ? {} : {
        repeat: { frequency: 2, ...(variant === "full" ? { period: 1, periodUnit: Unit.Day } : {}) },
      }) } };
    const currentR6: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: row.doseAndRate, timing: row.timing,
    }] }] };
    for (const input of [row, currentR6]) {
      const before = JSON.stringify(input);
      expect(nextDueDoses(input, { ...options, limit: 2 })).toEqual([
        "2026-01-01T08:00:00+00:00", "2026-01-01T20:00:00+00:00",
      ]);
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 2, durationUnit: Unit.Day }).totalUnits).toBe(4);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it.each([
    { period: 24, periodUnit: Unit.Hour },
    { period: 1, periodUnit: Unit.Week },
    { frequency: 2, periodUnit: Unit.Hour },
  ])("completes BID by dimensional cadence with partial repeat %j", repeat => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { code: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "BID" }] },
        repeat } };
    const r6: FhirR6DosageInstruction = { step: [{ component: [{ doseAndRate: row.doseAndRate, timing: row.timing }] }] };
    for (const dosage of [row, r6]) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, { ...options, limit: 2 })).toEqual([
        "2026-01-01T08:00:00+00:00", "2026-01-01T20:00:00+00:00",
      ]);
      expect(calculateTotalUnits({ ...options, dosage, durationValue: 2, durationUnit: Unit.Day }).totalUnits).toBe(4);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it.each([
    { name: "authored hours", repeat: { period: 2, periodUnit: Unit.Hour } },
    { name: "equivalent minutes", repeat: { period: 120, periodUnit: Unit.Minute } },
    { name: "frequency only", repeat: { frequency: 1 } },
    { name: "period only", repeat: { period: 2 } },
    { name: "unit only", repeat: { periodUnit: Unit.Minute } },
  ])("keeps hourly interval meaning with $name", ({ repeat }) => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: {
      code: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "Q2H" }] },
      repeat,
    } };
    const r6: FhirR6DosageInstruction = { step: [{ component: [{ doseAndRate: row.doseAndRate, timing: row.timing }] }] };
    for (const dosage of [row, r6]) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, { ...options, limit: 4 })).toEqual([
        "2026-01-01T00:00:00+00:00", "2026-01-01T02:00:00+00:00",
        "2026-01-01T04:00:00+00:00", "2026-01-01T06:00:00+00:00",
      ]);
      expect(calculateTotalUnits({ ...options, dosage, durationValue: 2, durationUnit: Unit.Day }).totalUnits).toBe(24);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it.each(["foreign", "conflicting"] as const)("retains the existing %s timing code boundary during cadence completion", variant => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: {
      code: { coding: [{ system: variant === "foreign" ? "urn:clinic:timing"
        : "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "BID" }] },
      repeat: { period: 24, periodUnit: Unit.Hour, ...(variant === "conflicting" ? { frequency: 1 } : {}) },
    } };
    const before = JSON.stringify(row);
    if (variant === "foreign") {
      expect(nextDueDoses(row, { ...options, limit: 2 })).toEqual([
        "2026-01-01T00:00:00+00:00", "2026-01-02T00:00:00+00:00",
      ]);
      expect(calculateTotalUnits({ ...options, dosage: row, durationValue: 2, durationUnit: Unit.Day }).totalUnits).toBe(2);
    } else {
      expect(() => nextDueDoses(row, { ...options, limit: 2 })).toThrow(/timing code.*repeat/i);
      expect(() => calculateTotalUnits({ ...options, dosage: row, durationValue: 2, durationUnit: Unit.Day }))
        .toThrow(/timing code.*repeat/i);
    }
    expect(JSON.stringify(row)).toBe(before);
  });

  it("subtracts the upper assumed prior ranged amount from the lifetime ceiling", () => {
    const member = dose();
    member.amounts = [{ range: { low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } } }];
    member.limits = [{ scope: "lifetime", amount: { value: 6, unit: "tab" } }];
    const before = JSON.stringify(member);
    expect(supply(member, 10).totalUnits).toBe(6);
    expect(supply(member, 10, { priorDoseTimes: ["2025-12-31T09:00:00Z"] }).totalUnits).toBe(4);
    expect(supply(member, 10, { priorDoseTimes: ["2025-12-30T09:00:00Z", "2025-12-31T09:00:00Z"] }).totalUnits).toBe(2);
    expect(JSON.stringify(member)).toBe(before);
  });
});

describe("round 25 execution boundary and history oracles", () => {
  it.each([1, 2])("replays %s actual PRN loading doses when no nominal clock lies inside its window", count => {
    const loading = dose(); loading.asNeeded = true;
    loading.schedule!.recurrence = { frequency: 1, period: 1, periodUnit: Unit.Day,
      clocks: ["08:00:00"], count, courseLength: { value: 23, unit: "h" } };
    loading.limits = [{ scope: "period", amount: { value: count, unit: "tab" }, period: { value: 1, unit: "d" } }];
    const maintenance = dose(2); maintenance.schedule!.recurrence!.clocks = ["10:00:00"];
    maintenance.schedule!.recurrence!.courseLength = { value: 3, unit: "d" };
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "d" }, cycleCount: 1,
      stages: [{ administrations: [loading] }, { administrations: [maintenance] }] };
    const query = { orderedAt: "2026-01-01T08:30:00Z", from: "2026-01-01T09:15:00Z", timeZone: "UTC", limit: 2 };
    const actual = count === 1 ? ["2026-01-01T09:00:00Z"] :
      ["2026-01-01T09:00:00Z", "2026-01-01T09:05:00Z"];
    expect(nextDueDoses(course, { ...query, priorDoseTimes: actual })).toEqual([
      "2026-01-01T10:00:00+00:00", "2026-01-02T10:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ ...query, dosage: course, priorDoseTimes: actual,
      durationValue: 4, durationUnit: Unit.Hour }).totalUnits).toBe(2);
    if (count === 2)
      expect(nextDueDoses(course, { ...query, limit: 1, priorDoseTimes: actual.slice(0, 1) }))
        .toEqual(["2026-01-02T10:00:00+00:00"]);
    expect(nextDueDoses(course, { ...query, limit: 1 })).toEqual(["2026-01-02T10:00:00+00:00"]);
    expect(nextDueDoses(course, { ...query, limit: 1, priorDoseTimes: ["2026-01-01T08:00:00Z"] }))
      .toEqual(["2026-01-02T10:00:00+00:00"]);
  });

  const shiftedBedtime = (): CanonicalAdministration => ({
    ...dose(), schedule: { recurrence: { frequency: 1, period: 1, periodUnit: Unit.Day,
      anchors: [EventTiming["Before Sleep"]], offset: 60 } },
  });
  const bedtime = { eventClock: { [EventTiming["Before Sleep"]]: "00:30" } };
  it("counts a negative-shift administration before a later nominal anchor", () => {
    const member = shiftedBedtime(); member.schedule!.recurrence!.count = 2;
    const query = { orderedAt: "2026-01-01T23:00:00Z", from: "2026-01-02T00:00:00Z", timeZone: "UTC", ...bedtime };
    expect(nextDueDoses(member, { ...query, limit: 5 })).toEqual(["2026-01-02T23:30:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: member, durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe(1);
  });
  it("includes an in-window administration whose bedtime anchor is beyond the supply end", () => {
    const member = shiftedBedtime();
    const query = { orderedAt: "2026-01-01T23:00:00Z", from: "2026-01-01T23:00:00Z", timeZone: "UTC", ...bedtime };
    expect(nextDueDoses(member, { ...query, limit: 1 })).toEqual(["2026-01-01T23:30:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: member, durationValue: 1, durationUnit: Unit.Hour }).totalUnits).toBe(1);
    expect(calculateTotalUnits({ ...query, dosage: member, durationValue: 30, durationUnit: Unit.Minute }).totalUnits).toBe(0);
  });

  it.each([1, 2])("finds ongoing elapsed frequency periods independently of limit %s", limit => {
    const member = dose(); member.schedule!.recurrence = { frequency: 2, period: 24, periodUnit: Unit.Hour };
    const query = { orderedAt: "2025-01-01T00:00:00Z", from: "2026-02-01T00:00:00Z", timeZone: "UTC" };
    expect(nextDueDoses(member, { ...query, limit })).toEqual([
      "2026-02-01T00:00:00+00:00", "2026-02-01T12:00:00+00:00",
    ].slice(0, limit));
  });
  it("keeps calendar period lookup out of the result enumeration budget", () => {
    const member = dose(); member.schedule!.recurrence = { frequency: 2, period: 2, periodUnit: Unit.Day };
    expect(nextDueDoses(member, { orderedAt: "2024-01-01T08:00:00Z", from: "2026-02-01T00:00:00Z",
      timeZone: "UTC", limit: 1 })).toEqual(["2026-02-01T08:00:00+00:00"]);
  });

  it("subtracts recorded in-phase PRN use from supply as well as due opportunities", () => {
    const member = dose(); member.asNeeded = true; member.schedule!.recurrence!.count = 2;
    const late = { from: "2026-01-02T00:00:00Z" };
    const history = { ...late, priorDoseTimes: ["2026-01-01T09:00:00Z"] };
    expect(nextDueDoses(member, { ...options, ...history, limit: 4 })).toEqual(["2026-01-02T09:00:00+00:00"]);
    expect(supply(member, 3, history).totalUnits).toBe(1);
    expect(supply(member, 3, late).totalUnits).toBe(2);
    expect(supply(member, 3, { ...late, priorDoseTimes: ["2025-12-31T09:00:00Z"] }).totalUnits).toBe(2);
    expect(supply(member, 3, { ...history, priorCount: 0 }).totalUnits).toBe(2);
  });

  it.each([false, true])("compares alternative chronological plans by quantity in a common unit (reverse %s)", reverse => {
    const grams = dose(); grams.amounts![0].quantity = { value: 1, unit: "g" };
    grams.schedule!.recurrence = { frequency: 1, frequencyMax: 2, period: 1, periodUnit: Unit.Day,
      clocks: ["06:00:00"], courseLength: { value: 2, unit: "d" } };
    grams.limits = [{ scope: "period", amount: { value: 2, unit: "g" }, period: { value: 1, unit: "d" } }];
    const milligrams = dose(); milligrams.amounts![0].quantity = { value: 100, unit: "mg" };
    milligrams.schedule!.recurrence!.clocks = ["06:30:00"];
    milligrams.schedule!.recurrence!.courseLength = { value: 2, unit: "d" };
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "d" }, cycleCount: 1,
      stages: [{ administrations: reverse ? [milligrams, grams] : [grams, milligrams] }] };
    expect(calculateTotalUnits({ ...options, from: "2026-01-01T06:00:00Z",
      dosage: course, durationValue: 1, durationUnit: Unit.Hour })).toMatchObject({ totalUnits: 1.1, unit: "g" });
  });

  it("preserves an unlowered fractional terminal duration in all parallel projections", () => {
    const text = "1 drop OD q2h for 7 days then 1 drop OD BID for 1.5 days; 1 drop OS QID for 1 month then 1 drop OS BID";
    const plan = createBoundaryPlan(text);
    const states = plan.segments.map(segment => parseClauseState(segment.text));
    const graph = buildRegimenGraph(plan, plan.segments);
    scopeSequentialPhaseSemantics(states, plan.segments, graph, text);
    const clauses = states.map(state => state.primaryClause);
    expect(clauses[1].schedule).toMatchObject({ duration: 1.5, durationUnit: "d", frequency: 2 });
    const parallel = buildCanonicalParallelRegimen(clauses, plan.segments, plan, graph);
    expect(parallel.kind).toBe("resolved");
    if (parallel.kind !== "resolved") return;
    const canonical = courseFromParallel(parallel, plan.segments.map(segment => segment.text), text);
    const projected = projectCanonicalCourse(canonical);
    const terminal = canonical.stages.reduce<CanonicalAdministration[]>((all, stage) => all.concat(stage.administrations), [])
      .filter(member => member.target?.text === "right eye" &&
        member.schedule?.recurrence?.frequency === 2 && member.phaseOrigin?.value === 7);
    expect(terminal.length).toBeGreaterThan(0);
    for (const member of terminal) expect(member.schedule?.recurrence?.courseLength).toMatchObject({ value: 1.5, unit: "d" });
    for (const rows of [projected.fhir, (projected.fhirNext.step ?? []).flatMap(step => step.component)]) {
      const terminalRows = rows.filter(row => {
        const site = row.site;
        const text = site && "concept" in site ? site.concept?.text : site && "text" in site ? site.text : undefined;
        return text === "right eye" && row.timing?.repeat?.frequency === 2;
      });
      expect(terminalRows.length).toBe(terminal.length);
      for (const row of terminalRows)
        expect(row.timing?.repeat?.boundsDuration).toMatchObject({ value: 1.5, code: "d" });
    }
  });

  it("selects the period-specific institutional frequency mapping without adding generic clocks", () => {
    const member = dose(); member.schedule!.recurrence = { frequency: 2, period: 1, periodUnit: Unit.Day };
    const config = { frequencyDefaults: { byFrequency: { "freq:2/per:1d": ["07:00", "19:00"] } } };
    expect(nextDueDoses(member, { ...options, ...config, limit: 2 })).toEqual([
      "2026-01-01T07:00:00+00:00", "2026-01-01T19:00:00+00:00",
    ]);
    expect(supply(member, 1, config).totalUnits).toBe(2);
    expect(nextDueDoses(member, { ...options, limit: 2 })).toEqual([
      "2026-01-01T08:00:00+00:00", "2026-01-01T20:00:00+00:00",
    ]);
  });

  it.each(["ordinary", "repeated", "explicit end"] as const)("gives independently delayed members their full authored course (%s)", mode => {
    const early = dose(); early.schedule!.recurrence!.courseLength = { value: 7, unit: "d" };
    const late = dose(2); late.delayMinutes = 2 * 1440;
    late.schedule!.recurrence!.courseLength = { value: 7, unit: "d" };
    if (mode === "repeated") {
      early.limits = [{ scope: "period", amount: { value: 100, unit: "tab" }, period: { value: 1, unit: "d" } }];
      late.limits = early.limits;
    }
    const course = courseFromAdministrations([early, late], "");
    expect(course.stages[0].end).toBeUndefined();
    if (mode === "explicit end") course.stages[0].end = relative(4);
    if (mode === "repeated") {
      course.cycleInterval = { value: 7, unit: "d" }; course.cycleCount = 1;
    }
    const expected = Array.from({ length: mode === "explicit end" ? 4 : 9 }, (_, i) => {
      const at = "2026-01-" + String(i + 1).padStart(2, "0") + "T09:00:00+00:00";
      return [...(i < 7 ? [at] : []), ...(i >= 2 ? [at] : [])];
    }).flat();
    for (const [label, input] of [["canonical", course], ["R5", courseToR5(course)], ["R6", courseToR6(course)]] as const) {
      expect(nextDueDoses(input, { ...options, limit: 20 }), label).toEqual(expected);
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 14, durationUnit: Unit.Day }).totalUnits, label).toBe(mode === "explicit end" ? 8 : 21);
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 7, durationUnit: Unit.Day }).totalUnits, label).toBe(mode === "explicit end" ? 8 : 17);
    }
  });

  it.each(["lower", "exact", "upper"] as const)("uses only an actual upper course boundary (%s)", kind => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: Unit.Day, timeOfDay: ["09:00:00"],
        ...(kind === "exact" ? { boundsDuration: { value: 5, code: "d" } }
          : { boundsRange: { [kind === "lower" ? "low" : "high"]: { value: 5, code: "d" } } }),
      } } };
    const original = JSON.stringify(row);
    expect(calculateTotalUnits({ ...options, dosage: row, durationValue: 7, durationUnit: Unit.Day }).totalUnits)
      .toBe(kind === "lower" ? 7 : 5);
    expect(nextDueDoses(row, { ...options, from: "2026-01-06T00:00:00Z", limit: 1 }))
      .toEqual(kind === "lower" ? ["2026-01-06T09:00:00+00:00"] : []);
    expect(JSON.stringify(row)).toBe(original);
  });
  it.each(["<", "<=", ">", ">="] as const)("refuses due timestamps for an unresolved %s cap period while explaining supply", comparator => {
    const member = dose();
    member.limits = [{ scope: "period", amount: { value: 1, unit: "tab" },
      period: { value: 2, unit: "d", comparator } }];
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 7, unit: "d" }, cycleCount: 1,
      stages: [{ administrations: [{ ...member, schedule: { recurrence: {
        ...member.schedule!.recurrence, courseLength: { value: 4, unit: "d" },
      } } }] }] };
    for (const input of [member, course]) {
      const original = JSON.stringify(input);
      // Even if shared caller options also contain a supply horizon, the due
      // API cannot silently return a schedule with an unresolved ceiling.
      const query = { ...options, durationValue: 4, durationUnit: Unit.Day, limit: 4 };
      expect(() => nextDueDoses(input, query))
        .toThrow(expect.objectContaining({ code: "unresolved-cap-period" }));
      expect(supply(input, 4)).toMatchObject({ totalUnits: 4, quantityKind: "maximum",
        explanation: expect.stringContaining("could not be applied") });
      expect(JSON.stringify(input)).toBe(original);
    }
  });

  it.each([undefined, "~"] as const)("uses the nominal exact/approximate cap period (%s)", comparator => {
    const member = dose();
    member.limits = [{ scope: "period", amount: { value: 1, unit: "tab" },
      period: { value: 2, unit: "d", ...(comparator ? { comparator } : {}) } }];
    expect(nextDueDoses(member, { ...options, limit: 2 })).toEqual([
      "2026-01-01T09:00:00+00:00", "2026-01-03T09:00:00+00:00",
    ]);
    expect(supply(member, 4).totalUnits).toBe(2);
  });

});


describe("round 26 execution admission and calendar oracles", () => {
  it.each([undefined, true, false])("preserves an R6 PRN indication separately from its flag (%s)", flag => {
    const wire: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      asNeededFor: [{ text: "pain" }], ...(flag === undefined ? {} : { asNeeded: flag }),
    }] }] };
    const before = JSON.stringify(wire);
    const imported = fromFhir(wire, { realizationMode: "normalized", locale: "en" });
    const clause = clauseForAdministration(courseFromR6(wire, true).stages[0].administrations[0]);
    if (flag === false) {
      expect(clause.prn).toBeUndefined();
      expect(imported.longText).not.toMatch(/as needed/i);
    } else {
      expect(clause.prn).toMatchObject({ enabled: true, reasons: [{ text: "pain" }] });
      expect(imported.longText).toMatch(/as needed.*pain/i);
    }
    expect(imported.fhirNext.step![0].component[0].asNeeded).toBe(flag);
    expect(imported.fhirNext.step![0].component[0].asNeededFor).toEqual([{ text: "pain" }]);
    expect(JSON.stringify(wire)).toBe(before);
  });

  it.each([
    [undefined, true, true], [true, false, true], [false, true, false], [undefined, false, false],
  ] as const)("uses reason-only PRN semantics without decoded source context (%s/%s)", (flag, reason, prn) => {
    const wire: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { count: 2, frequency: 1, period: 1, periodUnit: Unit.Day, timeOfDay: ["09:00:00"] } },
      ...(reason ? { asNeededFor: [{ text: "pain" }] } : {}), ...(flag === undefined ? {} : { asNeeded: flag }),
    }] }] };
    const query = { ...options, from: "2026-01-03T00:00:00Z", limit: 4 };
    const native = courseFromR6(wire);
    expect(native.stages[0].administrations[0].syntax).toBeUndefined();
    for (const input of [wire, native]) {
      expect(nextDueDoses(input, query)).toEqual(prn ? [
        "2026-01-03T09:00:00+00:00", "2026-01-04T09:00:00+00:00",
      ] : []);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: prn ? 2 : 0, quantityKind: prn ? "maximum" : "scheduled" });
      if (prn) {
        const history = { ...query, priorDoseTimes: ["2026-01-01T09:00:00Z"] };
        expect(nextDueDoses(input, history)).toEqual(["2026-01-03T09:00:00+00:00"]);
        expect(calculateTotalUnits({ ...history, dosage: input, durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe(1);
      }
    }
    expect(courseToR6(native).step![0].component[0].asNeeded).toBe(flag);
  });

  it.each([undefined, "~", ">=", "<="] as const)("only derives an exact anchored date for an exact duration (%s)", comparator => {
    const schedule = { boundsStart: "2026-12-01", duration: 7, durationUnit: Unit.Day,
      durationComparator: comparator };
    expect(anchoredScheduleDurationEnd(schedule)).toBe(comparator ? undefined : "2026-12-07");
    expect(schedule).toEqual({ boundsStart: "2026-12-01", duration: 7,
      durationUnit: Unit.Day, durationComparator: comparator });
  });

  it("does not turn a minimum-only or mixed-unit duration range into an exact end", () => {
    const lower = { boundsStart: "2026-12-01", duration: 1, durationUnit: Unit.Week, durationIsRange: true };
    expect(anchoredScheduleDurationEnd(lower)).toBeUndefined();
    expect(anchoredScheduleDurationEnd({ ...lower, durationMax: 1, durationMaxUnit: Unit.Month })).toBeUndefined();
    expect(anchoredScheduleDurationEnd({ ...lower, durationMax: 1, durationMaxUnit: Unit.Week })).toBe("2026-12-07");
  });

  it("uses the absolute member start clock for its civil-day duration cap", () => {
    const member = dose();
    member.schedule!.recurrence = { frequency: 1, period: 1, periodUnit: Unit.Day, clocks: ["08:00:00"],
      calendarWindow: { start: "2026-01-01T09:00:00Z" }, courseLength: { value: 1, unit: "d" } };
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 2, unit: "d" }, cycleCount: 1,
      stages: [{ start: relative(0), administrations: [member] }] };
    expect(nextDueDoses(course, { ...options, limit: 3 })).toEqual(["2026-01-02T08:00:00+00:00"]);
    expect(supply(course, 2).totalUnits).toBe(1);
    expect(supply(course, 1).totalUnits).toBe(0);
  });

  it.each(["quantity", "range", "rate", "ratio"] as const)("admits the resolved per-kg %s amount before shared cap accounting", kind => {
    const member = dose();
    member.amounts = kind === "quantity" ? [{ quantity: { value: 1, unit: "mg/kg" } }] :
      kind === "range" ? [{ range: { low: { value: 0.5, unit: "mg/kg" }, high: { value: 1, unit: "mg/kg" } } }] :
      kind === "rate" ? [{ rate: { value: 0.5, unit: "mg/kg/h" } }] :
      [{ rateRatio: { numerator: { value: 1, unit: "mg/kg" }, denominator: { value: 2, unit: "h" } } }];
    member.schedule!.recurrence!.courseLength = { value: 2, unit: "d" };
    if (kind === "rate" || kind === "ratio") {
      member.schedule!.recurrence!.occurrenceDuration = 2;
      member.schedule!.recurrence!.occurrenceDurationUnit = Unit.Hour;
    }
    member.limits = [{ scope: "period", amount: { value: 100, unit: "mg" }, period: { value: 24, unit: "h" } }];
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "d" },
      stages: [{ administrations: [member] }] };
    const before = JSON.stringify(course);
    // At 70 kg the range is 35–70 mg. The independent maximum is
    // 70 + (35 + 65) + (35 + 65) = 270 mg under each 100 mg/24h cap.
    expect(supply(course, 3, { patientWeightKg: 70 })).toMatchObject({
      totalUnits: kind === "range" ? 270 : 210, unit: "mg",
    });
    expect(supply(course, 3).unit).toBe("mg/kg");
    expect(JSON.stringify(course)).toBe(before);
  });

  it("requires dated history when a count cannot identify its repeated-phase quota", () => {
    const member = dose(); member.asNeeded = true; member.schedule!.recurrence!.count = 2;
    member.limits = [{ scope: "period", amount: { value: 2, unit: "tab" }, period: { value: 1, unit: "d" } }];
    const course: CanonicalCourse = { kind: "course", stages: [{ count: 2, administrations: [member] }] };
    const query = { ...options, from: "2026-01-02T00:00:00Z", limit: 4 };
    const original = JSON.stringify(course);
    expect(() => nextDueDoses(course, { ...query, priorCount: 1 })).toThrow(expect.objectContaining({
      code: "repeated-course-history-needs-timestamps",
    }));
    expect(() => supply(course, 4, { ...query, priorCount: 1 })).toThrow(expect.objectContaining({
      code: "repeated-course-history-needs-timestamps",
    }));
    expect(JSON.stringify(course)).toBe(original);
    expect(nextDueDoses(course, { ...query, priorDoseTimes: ["2026-01-01T09:00:00Z"] })).toEqual([
      "2026-01-02T09:00:00+00:00", "2026-01-03T09:00:00+00:00", "2026-01-04T09:00:00+00:00",
    ]);
    expect(nextDueDoses(member, { ...query, priorCount: 1 })).toEqual(["2026-01-02T09:00:00+00:00"]);
    expect(nextDueDoses(course, { ...options, priorCount: 0, limit: 2 })).toEqual([
      "2026-01-01T09:00:00+00:00", "2026-01-02T09:00:00+00:00",
    ]);
  });


  it("counts PRN history only after the authored calendar start", () => {
    const member = dose(); member.asNeeded = true;
    member.schedule!.recurrence!.count = 1;
    member.schedule!.recurrence!.calendarWindow = { start: "2026-01-03" };
    const query = { ...options, from: "2026-01-03T00:00:00Z", priorDoseTimes: ["2026-01-02T09:00:00Z"] };
    expect(nextDueDoses(member, { ...query, limit: 3 })).toEqual(["2026-01-03T09:00:00+00:00"]);
    expect(supply(member, 2, query).totalUnits).toBe(1);
    expect(nextDueDoses(member, { ...query, from: "2026-01-04T00:00:00Z",
      priorDoseTimes: ["2026-01-03T09:00:00Z"], limit: 3 })).toEqual([]);
  });

  it("finds the monthly allowance before a target skipped-midnight cutoff retreats", () => {
    const member: CanonicalAdministration = { ...dose(),
      schedule: { recurrence: { occurrenceCap: { max: 1, period: 1, periodUnit: Unit.Day } } },
      limits: [{ scope: "period", amount: { value: 1, unit: "tab" }, period: { value: 1, unit: "mo" } }],
    };
    expect(calculateTotalUnits({ dosage: member, from: "2026-10-06T00:10:00-03:00",
      orderedAt: "2026-10-06T00:10:00-03:00", timeZone: "America/Santiago",
      durationValue: 1, durationUnit: Unit.Hour,
      priorDoseTimes: ["2026-09-06T01:20:00-03:00"],
    }).totalUnits).toBe(1);
  });

  it.each([1, 4])("orders distributed shifted-clock administrations before spending limit %s", limit => {
    const member = dose();
    member.schedule!.recurrence = { frequency: 4, period: 2, periodUnit: Unit.Day,
      clocks: ["00:15:00"], anchors: [EventTiming["After Dinner"]] };
    const query = { ...options, from: "2026-01-02T00:00:00Z", eventClock: { CV: "23:30" }, mealOffsets: { PCV: 60 } };
    expect(nextDueDoses(member, { ...query, limit })).toEqual([
      "2026-01-02T00:15:00+00:00", "2026-01-02T00:30:00+00:00",
      "2026-01-03T00:15:00+00:00", "2026-01-03T00:30:00+00:00",
    ].slice(0, limit));
    const capped = freshExecutionInput(member);
    capped.schedule!.recurrence!.occurrenceCap = { max: 1, period: 1, periodUnit: Unit.Day };
    expect(nextDueDoses(capped, { ...query, limit: 2 })).toEqual([
      "2026-01-02T00:15:00+00:00", "2026-01-03T00:15:00+00:00",
    ]);
  });
  it("merges negative distributed shifts with later same-day clocks", () => {
    const member = dose(); member.schedule!.recurrence = { frequency: 4, period: 2, periodUnit: Unit.Day,
      clocks: ["23:45:00"], anchors: [EventTiming["Before Sleep"]], offset: 60 };
    expect(nextDueDoses(member, { ...options, from: "2026-01-02T00:00:00Z",
      eventClock: { [EventTiming["Before Sleep"]]: "00:30" }, limit: 4 })).toEqual([
      "2026-01-02T23:30:00+00:00", "2026-01-02T23:45:00+00:00",
      "2026-01-03T23:30:00+00:00", "2026-01-03T23:45:00+00:00",
    ]);
  });
});


describe("round 26 independent track execution", () => {
  it("keeps four-week and one-calendar-month transitions independent", () => {
    const text = "1 drop OD q2h x4wk then qid; 1 drop OS qid x1mo then bid";
    const parsed = parseSig(text);
    const query = { ...options, from: "2026-01-29T00:00:00Z" };
    for (const input of [parsed, parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      // Jan29–31: OD4 + OS4 daily; Feb1–2: OD4 + OS2 daily.
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 5, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 36, unit: "drop" });
      const native = input === parsed ? parsed.meta.canonical.course! : importCanonicalCourse(input);
      const members = native.stages.reduce<CanonicalAdministration[]>((all, stage) => all.concat(stage.administrations), []);
      const right = members.find(a => a.target?.text === "right eye" && a.schedule?.recurrence?.frequency === 4)!;
      const left = members.find(a => a.target?.text === "left eye" && a.schedule?.recurrence?.frequency === 2)!;
      expect(right).toBeDefined(); expect(left).toBeDefined();
      expect(nextDueDoses(right, { ...options, limit: 4 })).toEqual([
        "2026-01-29T08:00:00+00:00", "2026-01-29T12:00:00+00:00",
        "2026-01-29T16:00:00+00:00", "2026-01-29T20:00:00+00:00",
      ]);
      expect(nextDueDoses(left, { ...options, limit: 2 })).toEqual([
        "2026-02-01T08:00:00+00:00", "2026-02-01T20:00:00+00:00",
      ]);
      expect(supply(right, 5, query).totalUnits).toBe(20);
      expect(supply(left, 5, query).totalUnits).toBe(4);
    }
  });

  it.each([false, true])("keeps an unresolved member boundary distinct from a malformed numeric origin (calendar bound %s)", calendar => {
    const member: CanonicalAdministration = { ...dose(),
      phaseStart: { anchor: "unresolved", description: "after the left-eye initial course" } };
    if (calendar) member.schedule!.recurrence!.calendarWindow = { start: "2026-01-01" };
    const before = JSON.stringify(member);
    expect(() => nextDueDoses(member, options)).toThrow(/treatment-start offset/);
    expect(() => supply(member, 2)).toThrow(/treatment-start offset/);
    expect(member.phaseOriginIssue).toBeUndefined();
    expect(JSON.stringify(member)).toBe(before);
  });
});


describe("round 26 relative boundary precision", () => {
  it.each(["member", "step start", "step end"] as const)("requires an exact resolved instant for a %s boundary", role => {
    const configured = (boundary: CanonicalBoundary): CanonicalAdministration | CanonicalCourse =>
      role === "member" ? { ...dose(), phaseStart: boundary } : {
        kind: "course", stages: [{ administrations: [dose()],
          ...(role === "step start" ? { start: boundary } : { end: boundary }) }],
      };
    for (const range of [
      { low: { value: 7, unit: "d" }, high: { value: 10, unit: "d" } },
      { low: { value: 7, unit: "d" } }, { high: { value: 10, unit: "d" } },
    ]) {
      const input = configured({ anchor: "treatment-start", displacementRange: range });
      const before = JSON.stringify(input);
      expect(() => nextDueDoses(input, options)).toThrow(/RelativeTime.*range.*treatment-start offset/);
      expect(() => supply(input, 14)).toThrow(/RelativeTime.*range.*treatment-start offset/);
      expect(JSON.stringify(input)).toBe(before);
    }
    for (const boundary of [
      { anchor: "treatment-start", displacement: { value: 7, unit: "d" } },
      { anchor: "treatment-start", displacementRange: { low: { value: 7, unit: "d" }, high: { value: 7, unit: "d" } } },
      { anchor: "treatment-start", displacementRange: { low: { value: 1, unit: "wk" }, high: { value: 7, unit: "d" } } },
    ] satisfies CanonicalBoundary[]) {
      const input = configured(boundary);
      expect(nextDueDoses(input, { ...options,
        from: role === "step end" ? "2026-01-07T00:00:00Z" : origin, limit: 2 })).toEqual(
          role === "step end" ? ["2026-01-07T09:00:00+00:00"] : [
            "2026-01-08T09:00:00+00:00", "2026-01-09T09:00:00+00:00",
          ]);
      expect(supply(input, 10).totalUnits).toBe(role === "step end" ? 7 : 3);
    }
  });

  it("compares calendar endpoints at the actual anchor instead of averaging months", () => {
    const member: CanonicalAdministration = { ...dose(), phaseStart: { anchor: "treatment-start",
      displacementRange: { low: { value: 1, unit: "mo" }, high: { value: 28, unit: "d" } } } };
    const february = { ...options, orderedAt: "2026-02-01T00:00:00Z", from: "2026-02-01T00:00:00Z" };
    expect(nextDueDoses(member, { ...february, limit: 1 })).toEqual(["2026-03-01T09:00:00+00:00"]);
    expect(calculateTotalUnits({ ...february, dosage: member, durationValue: 29, durationUnit: Unit.Day }).totalUnits).toBe(1);
    expect(() => nextDueDoses(member, options)).toThrow(/RelativeTime.*range.*treatment-start offset/);
    expect(() => supply(member, 35)).toThrow(/RelativeTime.*range.*treatment-start offset/);
  });
});

describe("round27 execution identity and measurement oracles", () => {
  it("retains inferred civil-frequency milliseconds before period fences", () => {
    const member = dose();
    member.schedule = { recurrence: { frequency: 2, period: 2, periodUnit: Unit.Day } };
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [member] }] };
    const anchor = "2026-01-01T08:00:00.500Z";
    const query = { from: anchor, orderedAt: anchor, timeZone: "UTC", limit: 4 };
    for (const input of [course, courseToR5(course), courseToR6(course)]) {
      expect(nextDueDoses(input, query)).toEqual([
        "2026-01-01T08:00:00.500+00:00", "2026-01-02T20:00:00.500+00:00",
        "2026-01-03T08:00:00.500+00:00", "2026-01-04T20:00:00.500+00:00",
      ]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: Unit.Day }).totalUnits).toBe(2);
    }
    // No institution clock list exists for 42/21d: the source-clock
    // distributor must retain the same fraction on both daily slots.
    const dense = dose();
    dense.schedule!.recurrence = { frequency: 42, period: 21, periodUnit: Unit.Day };
    expect(nextDueDoses(dense, query)).toEqual([
      "2026-01-01T08:00:00.500+00:00", "2026-01-01T20:00:00.500+00:00",
      "2026-01-02T08:00:00.500+00:00", "2026-01-02T20:00:00.500+00:00",
    ]);
    expect(calculateTotalUnits({ ...query, dosage: dense, durationValue: 2, durationUnit: Unit.Day }).totalUnits).toBe(4);
    // A fractional civil unit uses elapsed distribution. Twelve hours
    // divided by seven produces 6171428 ms and 12342857 ms offsets after flooring.
    const fractional = dose();
    fractional.schedule!.recurrence = { frequency: 7, period: 0.5, periodUnit: Unit.Day };
    expect(nextDueDoses(fractional, { ...query, limit: 3 })).toEqual([
      "2026-01-01T08:00:00.500+00:00", "2026-01-01T09:42:51.928+00:00",
      "2026-01-01T11:25:43.357+00:00",
    ]);
    const clocked = dose();
    clocked.schedule!.recurrence = { frequency: 2, period: 2, periodUnit: Unit.Day, clocks: ["08:00:00"] };
    expect(nextDueDoses(clocked, { ...query, limit: 2 })).toEqual([
      "2026-01-02T08:00:00+00:00", "2026-01-03T08:00:00+00:00",
    ]);
  });

  it.each(["ratio", "quantity"] as const)("sums recognized coded %s units while preserving localized labels", kind => {
    const infusion = (label: string, code = "mL"): CanonicalAdministration => {
      const quantity = { value: 10, unit: label, code, system: "http://unitsofmeasure.org" };
      return { kind: "administration",
        amounts: [kind === "quantity" ? { quantity } :
          { rateRatio: { numerator: quantity, denominator: { value: 1, unit: "h", code: "h" } } }],
        schedule: { recurrence: { count: 1, occurrenceDuration: 1, occurrenceDurationUnit: Unit.Hour } } };
    };
    const course: CanonicalCourse = { kind: "course", stages: [{
      administrations: [infusion("มิลลิลิตร"), infusion("mL")],
    }] };
    for (const input of [course, courseToR5(course), courseToR6(course)]) {
      const original = JSON.stringify(input);
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 1, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 20, unit: "mL" });
      expect(JSON.stringify(input)).toBe(original);
    }
    const incompatible: CanonicalCourse = { ...course, stages: [{ ...course.stages[0],
      administrations: [course.stages[0].administrations[0], infusion("mg", "mg")],
    }] };
    expect(() => supply(incompatible, 1)).toThrow(expect.objectContaining({ code: "incompatible-dose-units" }));
  });

  it("uses recorded cycle history once while preserving independent overlapping opportunities", () => {
    const member = dose(); member.schedule!.recurrence!.clocks = ["08:00:00"];
    member.limits = [{ scope: "period", amount: { value: 2, unit: "tab" }, period: { value: 48, unit: "h" } }];
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "d" },
      stages: [{ administrations: [member] }] };
    const query = { ...options, from: "2026-01-02T00:00:00Z", limit: 1 };
    for (const input of [course, courseToR5(course), courseToR6(course)]) {
      const recorded = { ...query, priorDoseTimes: ["2026-01-01T08:00:00Z"] };
      expect(nextDueDoses(input, recorded)).toEqual(["2026-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ ...recorded, dosage: input, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(1);
      const earlierActual = { ...query, priorDoseTimes: ["2026-01-01T07:00:00Z"] };
      expect(nextDueDoses(input, earlierActual)).toEqual(["2026-01-02T08:00:00+00:00"]);
      expect(calculateTotalUnits({ ...earlierActual, dosage: input, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(1);
    }
    const extendedCourse = freshExecutionInput(course);
    const extended = extendedCourse.stages[0].administrations[0];
    extended.schedule!.recurrence!.courseLength = { value: 2, unit: "d" };
    extended.limits![0].amount!.value = 3;
    expect(nextDueDoses(extendedCourse, { ...query, limit: 2, priorDoseTimes: ["2026-01-01T08:00:00Z"] }))
      .toEqual(["2026-01-02T08:00:00+00:00", "2026-01-02T08:00:00+00:00"]);
  });

  it.each([1, 2])("leaves unspent actual PRN records available to the next finite repetition (count=%s)", count => {
    const member = dose(); member.asNeeded = true;
    member.schedule!.recurrence!.count = count;
    member.schedule!.recurrence!.courseLength = { value: 7, unit: "d" };
    member.schedule!.recurrence!.occurrenceCap = { max: count, period: 1, periodUnit: Unit.Day };
    const course: CanonicalCourse = { kind: "course", stages: [{ count: 2, administrations: [member] }] };
    const query = { ...options, from: "2026-01-03T00:00:00Z", limit: 3,
      priorDoseTimes: ["2026-01-01T09:00:00Z", "2026-01-02T09:00:00Z"]
        .flatMap(at => Array<string>(count).fill(at)) };
    for (const input of [course, courseToR5(course), courseToR6(course)]) {
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: Unit.Day }).totalUnits).toBe(0);
    }
  });

  it.each([[false, 100, 250], [true, 100, 250], [false, 80, 210], [true, 80, 210]] as const)(
    "intersects the resolved weighted range with its administration maximum (lower-only=%s, period maximum=%s)", (lowerOnly, periodMaximum, totalUnits) => {
    const member = dose();
    member.amounts = [{ range: { low: { value: 0.5, unit: "mg/kg" },
      ...(!lowerOnly ? { high: { value: 1, unit: "mg/kg" } } : {}) } }];
    member.schedule!.recurrence!.courseLength = { value: 2, unit: "d" };
    member.limits = [
      { scope: "period", amount: { value: periodMaximum, unit: "mg" }, period: { value: 24, unit: "h" } },
      { scope: "administration", amount: { value: 50, unit: "mg" } },
    ];
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "d" },
      stages: [{ administrations: [member] }] };
    for (const input of [course, courseToR5(course), courseToR6(course)]) {
      const original = JSON.stringify(input);
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 3, durationUnit: Unit.Day,
        patientWeightKg: 70 })).toMatchObject({ totalUnits, unit: "mg" });
      expect(JSON.stringify(input)).toBe(original);
    }
  });

  it.each([false, true])("qualifies chronological supply with retained course safety and keeps member explanations (PRN=%s)", prn => {
    const member = dose(); member.schedule!.recurrence!.courseLength = { value: 2, unit: "d" };
    member.limits = [{ scope: "period", amount: { value: 2, unit: "tab" }, period: { value: 24, unit: "h" } }];
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "d" },
      safety: { limits: [{ scope: "lifetime", amount: { value: 1, unit: "tab" } }] },
      stages: [{ administrations: [member] }] };
    member.asNeeded = prn;
    for (const input of [course, courseToR5(course), courseToR6(course)]) {
      const result = calculateTotalUnits({ ...options, dosage: input, durationValue: 3, durationUnit: Unit.Day });
      expect(result).toMatchObject({ totalUnits: 5, quantityKind: "maximum" });
      expect(result.explanation).toContain("retained but not evaluated");
      if (prn) expect(result.explanation).toContain("PRN doses may be used less frequently than the available opportunities");
    }
  });
});

describe("previous-phase next-day execution", () => {
  const versions = ["native", "R5", "R6"] as const;
  const boundary: CanonicalBoundary = { anchor: "previous-phase-next-day" };
  const course = (): CanonicalCourse => {
    const loading = dose(); loading.schedule!.recurrence!.count = 5;
    const maintenance = dose();
    maintenance.schedule!.recurrence!.clocks = ["15:00:00"];
    maintenance.schedule!.recurrence!.courseLength = { value: 2, unit: "d" };
    return { kind: "course", cycleInterval: { value: 14, unit: "d" }, cycleCount: 1, stages: [
      { administrations: [loading] },
      { start: boundary, administrations: [maintenance] },
    ] };
  };
  const wire = (value: CanonicalCourse, version: typeof versions[number]) =>
    version === "native" ? value : version === "R5" ? courseToR5(value) : courseToR6(value);

  it.each(versions)("starts the day after five completed morning doses (%s)", version => {
    const input = wire(course(), version), original = JSON.stringify(input);
    expect(nextDueDoses(input, { ...options, limit: 10 })).toEqual([
      "2026-01-01T09:00:00+00:00", "2026-01-02T09:00:00+00:00", "2026-01-03T09:00:00+00:00",
      "2026-01-04T09:00:00+00:00", "2026-01-05T09:00:00+00:00",
      "2026-01-06T15:00:00+00:00", "2026-01-07T15:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 8, durationUnit: Unit.Day }).totalUnits).toBe(7);
    expect(JSON.stringify(input)).toBe(original);
  });

  it.each(versions)("uses completed doses and a midnight duration clock after an evening order (%s)", version => {
    const input = wire(course(), version);
    const query = { from: "2026-01-01T18:00:00Z", orderedAt: "2026-01-01T18:00:00Z", timeZone: "UTC", limit: 10 };
    expect(nextDueDoses(input, query)).toEqual([
      "2026-01-02T09:00:00+00:00", "2026-01-03T09:00:00+00:00", "2026-01-04T09:00:00+00:00",
      "2026-01-05T09:00:00+00:00", "2026-01-06T09:00:00+00:00",
      "2026-01-07T15:00:00+00:00", "2026-01-08T15:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 8, durationUnit: Unit.Day }).totalUnits).toBe(7);
  });

  it.each(versions)("keeps the original successor window during a late query (%s)", version => {
    const input = wire(course(), version);
    const query = { ...options, from: "2026-01-07T12:00:00Z", limit: 4 };
    expect(nextDueDoses(input, query)).toEqual(["2026-01-07T15:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe(1);
  });

  it.each(versions)("uses the next civil date and midnight cap across spring DST (%s)", version => {
    const value = course();
    value.stages[1].administrations[0].schedule!.recurrence!.clocks = ["07:00:00"];
    const input = wire(value, version);
    const query = { orderedAt: "2027-03-09T08:00:00-05:00", from: "2027-03-13T12:00:00-05:00",
      timeZone: "America/New_York", limit: 4 };
    expect(nextDueDoses(input, query)).toEqual([
      "2027-03-14T07:00:00-04:00", "2027-03-15T07:00:00-04:00",
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe(2);
  });

  it.each(versions)("does not add an empty day after an exclusive midnight duration end (%s)", version => {
    const value = course();
    const repeat = value.stages[0].administrations[0].schedule!.recurrence!;
    repeat.count = undefined;
    repeat.courseLength = { value: 5, unit: "d" };
    const input = wire(value, version);
    const query = { ...options, from: "2026-01-06T00:00:00Z", limit: 4 };
    expect(nextDueDoses(input, query)).toEqual(["2026-01-06T15:00:00+00:00", "2026-01-07T15:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe(2);
  });

  it.each(versions)("waits for shared cap admission before opening the next day (%s)", version => {
    const value = course();
    value.stages[0].administrations[0].limits = [
      { scope: "period", amount: { value: 1, unit: "tab" }, period: { value: 48, unit: "h" } },
    ];
    const input = wire(value, version);
    const query = { ...options, from: "2026-01-09T12:00:00Z", limit: 4 };
    expect(nextDueDoses(input, query)).toEqual(["2026-01-10T15:00:00+00:00", "2026-01-11T15:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe(2);
  });

  it.each(versions)("resolves supplied displacement and exact range from the new midnight (%s)", version => {
    const offsets: CanonicalBoundary[] = [
      { ...boundary, displacement: { value: 18, unit: "h" } },
      { ...boundary, displacementRange: { low: { value: 1, unit: "d" }, high: { value: 24, unit: "h" } } },
    ];
    for (const offset of offsets) {
      const value = course(); value.stages[1].start = offset;
      const input = wire(value, version), original = JSON.stringify(input);
      const query = { ...options, from: "2026-01-06T00:00:00Z", limit: 4 };
      expect(nextDueDoses(input, query)).toEqual(["2026-01-07T15:00:00+00:00", "2026-01-08T15:00:00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe(2);
      expect(JSON.stringify(input)).toBe(original);
    }
  });

  it.each(versions)("requires a completed predecessor for a first-stage boundary (%s)", version => {
    const value = course();
    value.stages = [value.stages[1]];
    const input = wire(value, version), original = JSON.stringify(input);
    expect(() => nextDueDoses(input, { ...options, limit: 2 }))
      .toThrow(expect.objectContaining({ code: "previous-phase-required" }));
    expect(() => calculateTotalUnits({ ...options, dosage: input, durationValue: 3, durationUnit: Unit.Day }))
      .toThrow(expect.objectContaining({ code: "previous-phase-required" }));
    expect(JSON.stringify(input)).toBe(original);
  });

  it("retains unsupported offsets without silently dropping their qualifiers or range", () => {
    const invalid: CanonicalBoundary[] = [
      { ...boundary, displacement: { value: 1, unit: "d", comparator: ">=" } },
      { ...boundary, displacementRange: { low: { value: 1, unit: "d" }, high: { value: 2, unit: "d" } } },
      { ...boundary, displacement: { value: 1, unit: "d" },
        displacementRange: { low: { value: 1, unit: "d" }, high: { value: 1, unit: "d" } } },
    ];
    const diagnostics = [
      /requires a treatment-start offset/,
      /range endpoints must resolve to the same treatment-start offset/,
      expect.objectContaining({ code: "phase-boundary-displacement-conflict" }),
    ];
    for (let index = 0; index < invalid.length; index++) {
      const value = course(); value.stages[1].start = invalid[index];
      const original = JSON.stringify(value);
      expect(() => nextDueDoses(value, { ...options, limit: 10 })).toThrow(diagnostics[index]);
      expect(() => supply(value, 10)).toThrow(diagnostics[index]);
      expect(JSON.stringify(value)).toBe(original);
    }
  });

  it("does not use a dependent successor to invent an open predecessor completion", () => {
    const value = course(); value.stages[0].administrations[0].schedule!.recurrence!.count = undefined;
    expect(nextDueDoses(value, { ...options, limit: 3 })).toEqual([
      "2026-01-01T09:00:00+00:00", "2026-01-02T09:00:00+00:00", "2026-01-03T09:00:00+00:00",
    ]);
    expect(supply(value, 3).totalUnits).toBe(3);
  });
});

describe("member previous-phase next-day context", () => {
  const versions = ["native", "R5", "R6"] as const;
  const course = (): CanonicalCourse => {
    const loading = dose(); loading.schedule!.recurrence!.count = 5;
    const nextDay = dose(2);
    nextDay.phaseStart = { anchor: "previous-phase-next-day" };
    nextDay.schedule!.recurrence!.clocks = ["06:00:00"];
    const dayTen = dose(3);
    dayTen.phaseOrigin = { value: 9, unit: "d" };
    dayTen.schedule!.recurrence!.clocks = ["15:00:00"];
    return { kind: "course", stages: [
      { administrations: [loading] }, { administrations: [nextDay, dayTen] },
    ] };
  };
  const wire = (value: CanonicalCourse, version: typeof versions[number]) =>
    version === "native" ? value : version === "R5" ? courseToR5(value) : courseToR6(value);

  it.each(versions)("preserves independent next-day and day10 member timelines and amounts (%s)", version => {
    const input = wire(course(), version), original = JSON.stringify(input);
    const query = { ...options, from: "2026-01-06T00:00:00Z", limit: 8 };
    expect(nextDueDoses(input, query)).toEqual([
      "2026-01-06T06:00:00+00:00", "2026-01-07T06:00:00+00:00", "2026-01-08T06:00:00+00:00",
      "2026-01-09T06:00:00+00:00", "2026-01-10T06:00:00+00:00", "2026-01-10T15:00:00+00:00",
      "2026-01-11T06:00:00+00:00", "2026-01-11T15:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 6, durationUnit: Unit.Day }).totalUnits).toBe(18);
    expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 11, durationUnit: Unit.Day }).totalUnits).toBe(23);
    expect(JSON.stringify(input)).toBe(original);
  });

  it.each(versions)("does not treat a later member clock as same-day eligibility (%s)", version => {
    const value = course();
    value.stages[1].administrations[0].schedule!.recurrence!.clocks = ["15:00:00"];
    const input = wire(value, version);
    const query = { ...options, from: "2026-01-05T12:00:00Z", limit: 2 };
    expect(nextDueDoses(input, query)).toEqual(["2026-01-06T15:00:00+00:00", "2026-01-07T15:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(0);
  });

  it.each(versions)("gives a next-day member its midnight duration clock after an evening order (%s)", version => {
    const value = course();
    value.stages[1].administrations[0].schedule!.recurrence!.courseLength = { value: 2, unit: "d" };
    const input = wire(value, version);
    const query = { orderedAt: "2026-01-01T18:00:00Z", from: "2026-01-07T00:00:00Z", timeZone: "UTC", limit: 3 };
    expect(nextDueDoses(input, query)).toEqual([
      "2026-01-07T06:00:00+00:00", "2026-01-08T06:00:00+00:00", "2026-01-11T15:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe(4);
  });

  it.each(versions)("threads accepted capped completion into the member boundary (%s)", version => {
    const value = course(); value.cycleInterval = { value: 14, unit: "d" }; value.cycleCount = 1;
    value.stages[0].administrations[0].limits = [
      { scope: "period", amount: { value: 1, unit: "tab" }, period: { value: 48, unit: "h" } },
    ];
    const input = wire(value, version);
    const query = { ...options, from: "2026-01-09T12:00:00Z", limit: 3 };
    expect(nextDueDoses(input, query)).toEqual([
      "2026-01-10T06:00:00+00:00", "2026-01-10T15:00:00+00:00", "2026-01-11T06:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: Unit.Day }).totalUnits).toBe(7);
  });

  it.each(versions)("keeps the member's supplied offset relative to its completed predecessor (%s)", version => {
    const value = course();
    value.stages[1].administrations[0].phaseStart!.displacement = { value: 1, unit: "d" };
    const input = wire(value, version), original = JSON.stringify(input);
    const query = { ...options, from: "2026-01-06T00:00:00Z", limit: 2 };
    expect(nextDueDoses(input, query)).toEqual(["2026-01-07T06:00:00+00:00", "2026-01-08T06:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(0);
    expect(JSON.stringify(input)).toBe(original);
  });

  it.each(versions)("does not invent predecessor context for a first-stage member (%s)", version => {
    const value = course(); value.stages = [value.stages[1]];
    const input = wire(value, version), original = JSON.stringify(input);
    expect(() => nextDueDoses(input, { ...options, limit: 2 }))
      .toThrow(expect.objectContaining({ code: "previous-phase-required" }));
    expect(() => calculateTotalUnits({ ...options, dosage: input, durationValue: 3, durationUnit: Unit.Day }))
      .toThrow(expect.objectContaining({ code: "previous-phase-required" }));
    expect(JSON.stringify(input)).toBe(original);
  });
});

describe("round28 execution ownership", () => {
  const versions = ["native", "R5", "R6"] as const;
  const wire = (course: CanonicalCourse, version: typeof versions[number]) =>
    version === "native" ? course : version === "R5" ? courseToR5(course) : courseToR6(course);

  it.each(versions)("keeps QOD on alternate days and rejects contradictory daily recurrence (%s)", version => {
    const member = dose();
    member.schedule = { code: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QOD" }] },
      recurrence: { frequency: 1, period: 2, periodUnit: Unit.Day, clocks: ["09:00:00"] } };
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [member] }] };
    const matching = wire(course, version);
    expect(nextDueDoses(matching, { ...options, limit: 3 })).toEqual([
      "2026-01-01T09:00:00+00:00", "2026-01-03T09:00:00+00:00", "2026-01-05T09:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ ...options, dosage: matching, durationValue: 6, durationUnit: Unit.Day }).totalUnits).toBe(3);
    const conflictingCourse: CanonicalCourse = JSON.parse(JSON.stringify(course));
    conflictingCourse.stages[0].administrations[0].schedule!.recurrence!.period = 1;
    const conflicting = wire(conflictingCourse, version), source = JSON.stringify(conflicting);
    expect(() => nextDueDoses(conflicting, { ...options, limit: 3 }))
      .toThrow(expect.objectContaining({ code: "timing-code-repeat-conflict" }));
    expect(() => calculateTotalUnits({ ...options, dosage: conflicting, durationValue: 2, durationUnit: Unit.Day }))
      .toThrow(expect.objectContaining({ code: "timing-code-repeat-conflict" }));
    expect(JSON.stringify(conflicting)).toBe(source);
  });

  it.each(versions)("uses the member's treatment-relative civil clock after an elapsed stage start (%s)", version => {
    const member = dose();
    member.phaseOrigin = { value: 1, unit: "d" };
    member.schedule!.recurrence!.clocks = ["06:00:00"];
    member.schedule!.recurrence!.courseLength = { value: 1, unit: "d" };
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "wk" }, cycleCount: 1,
      stages: [{ start: relative(20, "h"), administrations: [member] }] };
    const query = { orderedAt: "2026-01-01T08:00:00Z", from: "2026-01-01T08:00:00Z", timeZone: "UTC", limit: 4 };
    for (const origin of [{ value: 1, unit: "d" }, { value: 24, unit: "h" }]) {
      const variant: CanonicalCourse = JSON.parse(JSON.stringify(course));
      variant.stages[0].administrations[0].phaseOrigin = origin;
      const input = wire(variant, version), source = JSON.stringify(input);
      expect(nextDueDoses(input, query)).toEqual(["2026-01-03T06:00:00+00:00"]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe(1);
      expect(JSON.stringify(input)).toBe(source);
    }
    const unshifted: CanonicalCourse = JSON.parse(JSON.stringify(course));
    unshifted.stages[0].administrations[0].phaseOrigin = undefined;
    expect(nextDueDoses(wire(unshifted, version), query)).toEqual(["2026-01-02T06:00:00+00:00"]);
  });

  it.each(versions)("uses actual history, not past PRN opportunities, for disjoint-cycle caps (%s)", version => {
    const member = dose(); member.asNeeded = true;
    member.schedule!.recurrence!.clocks = ["08:00:00"];
    member.limits = [{ scope: "period", amount: { value: 1, unit: "tab" }, period: { value: 48, unit: "h" } }];
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "d" },
      stages: [{ administrations: [member] }] };
    const query = { ...options, from: "2026-01-02T00:00:00Z", limit: 2 };
    const input = wire(course, version), source = JSON.stringify(input);
    expect(nextDueDoses(input, query)).toEqual(["2026-01-02T08:00:00+00:00", "2026-01-04T08:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(1);
    const recorded = { ...query, priorDoseTimes: ["2026-01-01T08:00:00Z"] };
    expect(nextDueDoses(input, recorded)).toEqual(["2026-01-03T08:00:00+00:00", "2026-01-05T08:00:00+00:00"]);
    expect(calculateTotalUnits({ ...recorded, dosage: input, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(0);
    expect(JSON.stringify(input)).toBe(source);
    const scheduledCourse: CanonicalCourse = JSON.parse(JSON.stringify(course));
    scheduledCourse.stages[0].administrations[0].asNeeded = false;
    const scheduled = wire(scheduledCourse, version);
    expect(nextDueDoses(scheduled, query)).toEqual(["2026-01-03T08:00:00+00:00", "2026-01-05T08:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: scheduled, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(0);
  });

  it.each(versions)("repeats the resolved two-day window of a predecessor-relative step (%s)", version => {
    const course: CanonicalCourse = { kind: "course", stages: [
      { end: relative(2), administrations: [dose()] },
      { start: { anchor: "previous-phase-next-day", displacement: { value: 0, unit: "d" } },
        end: relative(4), count: 2, administrations: [dose(2)] },
    ] };
    const input = wire(course, version), source = JSON.stringify(input);
    expect(nextDueDoses(input, { ...options, limit: 12 })).toEqual([
      "2026-01-01T09:00:00+00:00", "2026-01-02T09:00:00+00:00",
      "2026-01-03T09:00:00+00:00", "2026-01-04T09:00:00+00:00",
      "2026-01-05T09:00:00+00:00", "2026-01-06T09:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 9, durationUnit: Unit.Day }).totalUnits).toBe(10);
    expect(JSON.stringify(input)).toBe(source);
  });

  it.each(versions)("completes an implicit single immediate dose only after cap admission (%s)", version => {
    const loading = dose(); loading.schedule = { recurrence: { anchors: [EventTiming.Immediate] } };
    loading.limits = [{ scope: "period", amount: { value: 1, unit: "tab" }, period: { value: 48, unit: "h" } }];
    const maintenance = dose(2); maintenance.schedule!.recurrence!.courseLength = { value: 1, unit: "d" };
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 3, unit: "d" }, cycleCount: 1,
      stages: [{ administrations: [loading] }, { administrations: [maintenance] }] };
    const query = { orderedAt: "2026-01-01T08:00:00Z", from: "2026-01-01T08:00:00Z", timeZone: "UTC", limit: 4 };
    const input = wire(course, version), source = JSON.stringify(input);
    expect(nextDueDoses(input, query)).toEqual(["2026-01-01T08:00:00+00:00", "2026-01-01T09:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(3);
    const blocked = { ...query, priorDoseTimes: ["2025-12-31T08:00:00Z"] };
    expect(nextDueDoses(input, blocked)).toEqual([]);
    expect(calculateTotalUnits({ ...blocked, dosage: input, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(0);
    const recorded = { ...query, from: "2026-01-01T08:30:00Z", priorDoseTimes: ["2026-01-01T08:00:00Z"] };
    expect(nextDueDoses(input, recorded)).toEqual(["2026-01-01T09:00:00+00:00"]);
    expect(calculateTotalUnits({ ...recorded, dosage: input, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(2);
    expect(JSON.stringify(input)).toBe(source);
  });

  it.each(versions)("uses coded physical units for container estimates (%s)", version => {
    const member = dose(); member.schedule!.recurrence!.count = 1;
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [member] }] };
    for (const [value, code, containers] of [[200, "mg", undefined], [200, "mL", 2], [0.2, "L", 2]] as const) {
      member.amounts = [{ quantity: { value, system: "http://unitsofmeasure.org", code } }];
      const inputs = version === "native" ? [course, member] :
        version === "R5" ? [courseToR5(course), courseToR5(course)[0]] : [courseToR6(course)];
      for (const input of inputs) {
        const source = JSON.stringify(input);
        const result = calculateTotalUnits({ ...options, dosage: input, durationValue: 1, durationUnit: Unit.Day,
          context: { containerValue: 120, containerUnit: "mL" } });
        expect(result.totalUnits).toBe(value);
        expect(result.unit).toBe(code);
        expect(result.totalContainers).toBe(containers);
        expect(JSON.stringify(input)).toBe(source);
      }
    }
  });

  it.each(versions)("combines independent member clock maxima but retains shared-cap joint plans (%s)", version => {
    const first = dose(), second = dose();
    for (const [member, clock, condition] of [[first, "06:00:00", "A"], [second, "09:00:00", "B"]] as const) {
      member.schedule!.recurrence = { frequency: 1, frequencyMax: 2, period: 1, periodUnit: Unit.Day,
        clocks: [clock], courseLength: { value: 2, unit: "d" } };
      member.predicate = { kind: "state", name: condition, expected: true };
      member.limits = [{ scope: "period", amount: { value: 1, unit: "tab" }, period: { value: 24, unit: "h" } }];
    }
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "d" }, cycleCount: 1,
      stages: [{ administrations: [first, second] }] };
    const query = { ...options, from: "2026-01-01T06:00:00Z", durationValue: 2.5, durationUnit: Unit.Hour,
      evaluateCondition: (condition: import("../src").MedicationCondition, at: string) =>
        condition.kind === "state" && at.includes(condition.name === "A" ? "T06:00:00" : "T08:00:00") };
    expect(calculateTotalUnits({ ...query, dosage: wire(course, version) }).totalUnits).toBe(2);
    for (const location of ["course", "stage"] as const) {
      const shared = { limits: [{ scope: "period" as const, amount: { value: 1, unit: "tab" }, period: { value: 24, unit: "h" } }] };
      const variant: CanonicalCourse = JSON.parse(JSON.stringify(course));
      variant.safety = location === "course" ? shared : undefined;
      variant.stages[0].safety = location === "stage" ? shared : undefined;
      const input = wire(variant, version), source = JSON.stringify(input);
      expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(1);
      expect(JSON.stringify(input)).toBe(source);
    }
  });

  it.each(versions)("retains a joint repeated-course maximum with overlapping per-member caps (%s)", version => {
    const first = dose(), second = dose();
    for (const [member, clock, name] of [[first, "06:00:00", "A"], [second, "07:00:00", "B"]] as const) {
      member.schedule!.recurrence = { frequency: 1, frequencyMax: 2, period: 1, periodUnit: Unit.Day,
        clocks: [clock], courseLength: { value: 2, unit: "d" } };
      member.predicate = { kind: "state", name, expected: true };
      member.limits = [{ scope: "period", amount: { value: 1, unit: "tab" }, period: { value: 24, unit: "h" } }];
    }
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "d" }, cycleCount: 2,
      stages: [{ administrations: [first, second] }] };
    const query = { ...options, from: "2026-01-01T06:00:00Z", durationValue: 2, durationUnit: Unit.Day,
      evaluateCondition: (condition: import("../src").MedicationCondition, at: string) =>
        condition.kind === "state" && at.includes(condition.name === "A" ? "T06:00:00" : "T07:00:00") };
    for (const shared of [false, true]) {
      const variant = freshExecutionInput(course);
      variant.safety = shared ? { limits: [{ scope: "period", amount: { value: 2, unit: "tab" },
        period: { value: 24, unit: "h" } }] } : undefined;
      const input = wire(variant, version), source = JSON.stringify(input);
      // Each member contributes Jan1 and Jan2 once; the overlapping Jan2 cycle
      // cannot spend either member's 24-hour allowance a second time.
      expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(4);
      expect(JSON.stringify(input)).toBe(source);
    }
  });

  it.each(versions)("opens a next-day member from its own finite track beside an unbounded track (%s)", version => {
    const first = dose(), next = dose(2), independent = dose();
    first.sourceMember = 0; first.phasePredecessors = [];
    first.schedule!.recurrence!.count = 5;
    next.sourceMember = 1; next.phasePredecessors = [0];
    next.phaseStart = { anchor: "previous-phase-next-day" };
    next.schedule!.recurrence!.clocks = ["06:00:00"];
    next.schedule!.recurrence!.courseLength = { value: 2, unit: "d" };
    independent.schedule!.recurrence = { frequency: 2, period: 1, periodUnit: Unit.Day,
      clocks: ["08:00:00", "20:00:00"] };
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [first, next, independent] }] };
    const input = wire(course, version), source = JSON.stringify(input);
    const query = { ...options, from: "2026-01-05T00:00:00Z", limit: 10 };
    expect(nextDueDoses(input, query)).toEqual([
      "2026-01-05T08:00:00+00:00", "2026-01-05T09:00:00+00:00", "2026-01-05T20:00:00+00:00",
      "2026-01-06T06:00:00+00:00", "2026-01-06T08:00:00+00:00", "2026-01-06T20:00:00+00:00",
      "2026-01-07T06:00:00+00:00", "2026-01-07T08:00:00+00:00", "2026-01-07T20:00:00+00:00",
      "2026-01-08T08:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 4, durationUnit: Unit.Day }).totalUnits).toBe(13);
    expect(JSON.stringify(input)).toBe(source);
  });

  it.each(versions)("wakes a same-track successor after accepted capped doses without waiting for an unbounded member (%s)", version => {
    const first = dose(), next = dose(2), independent = dose();
    first.sourceMember = 0; first.phasePredecessors = [];
    first.schedule!.recurrence!.count = 2;
    first.limits = [{ scope: "period", amount: { value: 1, unit: "tab" }, period: { value: 48, unit: "h" } }];
    next.sourceMember = 1; next.phasePredecessors = [0];
    next.phaseStart = { anchor: "previous-phase-next-day" };
    next.schedule!.recurrence!.clocks = ["06:00:00"];
    next.schedule!.recurrence!.courseLength = { value: 2, unit: "d" };
    independent.schedule!.recurrence = { frequency: 2, period: 1, periodUnit: Unit.Day,
      clocks: ["08:00:00", "20:00:00"] };
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 10, unit: "d" }, cycleCount: 1,
      stages: [{ administrations: [first, next, independent] }] };
    const input = wire(course, version), source = JSON.stringify(input);
    expect(nextDueDoses(input, { ...options, from: "2026-01-04T00:00:00Z", limit: 6 })).toEqual([
      "2026-01-04T06:00:00+00:00", "2026-01-04T08:00:00+00:00", "2026-01-04T20:00:00+00:00",
      "2026-01-05T06:00:00+00:00", "2026-01-05T08:00:00+00:00", "2026-01-05T20:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 5, durationUnit: Unit.Day }).totalUnits).toBe(16);
    expect(JSON.stringify(input)).toBe(source);
  });

  it.each(versions)("joins its own accepted predecessors before resuming the later global stage (%s)", version => {
    const first = dose(), second = dose(), next = dose(2), independent = dose(), final = dose(3);
    for (const [member, id, hours] of [[first, 0, 48], [second, 1, 72]] as const) {
      member.sourceMember = id; member.phasePredecessors = [];
      member.schedule!.recurrence!.count = 2;
      member.limits = [{ scope: "period", amount: { value: 1, unit: "tab" }, period: { value: hours, unit: "h" } }];
    }
    next.sourceMember = 2; next.phasePredecessors = [0, 1];
    next.phaseStart = { anchor: "previous-phase-next-day" };
    next.schedule!.recurrence!.clocks = ["06:00:00"];
    next.schedule!.recurrence!.courseLength = { value: 1, unit: "d" };
    independent.schedule!.recurrence = { frequency: 2, period: 1, periodUnit: Unit.Day,
      clocks: ["08:00:00", "20:00:00"], courseLength: { value: 4, unit: "d" } };
    final.schedule!.recurrence!.count = 1;
    final.schedule!.recurrence!.clocks = ["07:00:00"];
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 10, unit: "d" }, cycleCount: 1,
      stages: [{ administrations: [next, second, independent, first] }, { administrations: [final] }] };
    const input = wire(course, version), source = JSON.stringify(input);
    expect(nextDueDoses(input, { ...options, from: "2026-01-05T00:00:00Z", limit: 4 })).toEqual([
      "2026-01-05T06:00:00+00:00", "2026-01-06T07:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 6, durationUnit: Unit.Day }).totalUnits).toBe(17);
    expect(JSON.stringify(input)).toBe(source);
  });

  it.each(versions)("keeps a civil-day start distinct from the treatment clock over DST (%s)", version => {
    const member = dose();
    member.phaseStart = { anchor: "treatment-day-start", displacement: { value: 1, unit: "d" } };
    member.schedule!.recurrence!.clocks = ["06:00:00"];
    member.schedule!.recurrence!.courseLength = { value: 1, unit: "d" };
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [member] }] };
    const query = { orderedAt: "2026-03-07T15:00:00Z", from: "2026-03-07T15:00:00Z",
      timeZone: "America/New_York", limit: 2 };
    const input = wire(course, version), source = JSON.stringify(input);
    expect(nextDueDoses(input, query)).toEqual(["2026-03-08T06:00:00-04:00"]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe(1);
    expect(JSON.stringify(input)).toBe(source);
    const anchored = freshExecutionInput(course);
    anchored.stages[0].administrations[0].phaseStart!.anchor = "treatment-start";
    expect(nextDueDoses(wire(anchored, version), query)).toEqual(["2026-03-09T06:00:00-04:00"]);
  });

  it.each(versions)("retains a known infusion dose without inventing an exact qualified-duration completion (%s)", version => {
    for (const qualifier of ["at most", "at least"]) {
      const parsed = parseSig("Infuse 500 mL over " + qualifier + " 2 hours");
      const first = parsed.meta.canonical.course!.stages[0].administrations[0];
      const next = dose(100);
      next.amounts![0].quantity!.unit = "mL";
      next.schedule!.recurrence!.courseLength = { value: 1, unit: "d" };
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [first] }, { administrations: [next] },
      ] };
      const query = { orderedAt: "2026-01-01T08:00:00Z", from: "2026-01-01T08:00:00Z", timeZone: "UTC", limit: 4 };
      const input = wire(course, version), source = JSON.stringify(input);
      expect(nextDueDoses(input, query)).toEqual(["2026-01-01T08:00:00+00:00"]);
      const total = calculateTotalUnits({ ...query, dosage: input, durationValue: 2, durationUnit: Unit.Day });
      expect(total.totalUnits).toBe(500);
      expect(total.unit).toBe("mL");
      expect(JSON.stringify(input)).toBe(source);
    }
  });

  it("carries the duration's upper or lower bound through rate-derived supply", () => {
    const member = dose();
    member.amounts = [{ rate: { value: 50, system: "http://unitsofmeasure.org", code: "mL/h" } }];
    member.schedule = { recurrence: { count: 1, occurrenceDuration: 2, occurrenceDurationUnit: Unit.Hour,
      occurrenceDurationComparator: "<=" } };
    expect(supply(member, 1)).toMatchObject({ totalUnits: 100, unit: "mL", quantityKind: "maximum" });
    member.schedule.recurrence!.occurrenceDurationComparator = ">=";
    const source = JSON.stringify(member);
    expect(() => supply(member, 1)).toThrow(expect.objectContaining({ code: "dose-amount-lower-bound" }));
    expect(JSON.stringify(member)).toBe(source);
    member.schedule.recurrence!.occurrenceDurationComparator = undefined;
    const exact = supply(member, 1);
    expect(exact).toMatchObject({ totalUnits: 100, unit: "mL" });
    expect(exact.quantityKind).not.toBe("maximum");
  });
});

describe("round 30 execution clinical oracles", () => {
  const versions = ["native", "R6", "persisted R5"] as const;
  const wire = (value: CanonicalCourse, version: typeof versions[number]) =>
    version === "native" ? value : version === "R6" ? courseToR6(value) :
      JSON.parse(JSON.stringify(courseToR5(value))) as FhirDosage[];
  const course = (member: CanonicalAdministration): CanonicalCourse =>
    ({ kind: "course", stages: [{ administrations: [member] }] });
  const gts = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
  const coded = (code: string, system: string | undefined = gts) => {
    const member = dose();
    member.schedule = { code: { coding: [{ code, ...(system ? { system } : {}) }] } };
    return member;
  };

  it.each(versions)("applies equivalent fractional rolling caps and retains cross-cycle history (%s)", version => {
    for (const period of [{ value: 0.5, unit: "d" }, { value: 12, unit: "h" },
      { value: 0.5, unit: "wk" }, { value: 3.5, unit: "d" }]) {
      const member = dose();
      member.schedule!.recurrence!.clocks = ["08:00:00", "16:00:00"];
      member.schedule!.recurrence!.frequency = 2;
      member.limits = [{ scope: "period", amount: { value: 1, unit: "tab" }, period }];
      const input = wire(course(member), version), original = JSON.stringify(input);
      const second = period.unit === "h" || period.value === 0.5 && period.unit === "d"
        ? "2026-01-02T08:00:00+00:00" : "2026-01-05T08:00:00+00:00";
      expect(nextDueDoses(input, { ...options, limit: 2 })).toEqual(["2026-01-01T08:00:00+00:00", second]);
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(1);
      expect(JSON.stringify(input)).toBe(original);
    }
    const member = dose(); member.schedule!.recurrence = { frequency: 1, period: 8, periodUnit: Unit.Hour };
    member.limits = [{ scope: "period", amount: { value: 1, unit: "tab" }, period: { value: 0.5, unit: "d" } }];
    const repeated = course(member); repeated.stages[0].end = relative(8, "h");
    repeated.cycleInterval = { value: 8, unit: "h" }; repeated.cycleCount = 5;
    const query = { from: "2026-01-01T08:00:00Z", orderedAt: "2026-01-01T08:00:00Z", timeZone: "UTC" };
    const input = wire(repeated, version);
    expect(nextDueDoses(input, { ...query, limit: 10 })).toEqual([
      "2026-01-01T08:00:00+00:00", "2026-01-02T00:00:00+00:00", "2026-01-02T16:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 40, durationUnit: Unit.Hour }).totalUnits).toBe(3);
  });

  it.each(versions)("completes capped non-PRN loading from the actual off-clock record (%s)", version => {
    const loading = dose(); loading.schedule!.recurrence = { count: 1, frequency: 1, period: 12, periodUnit: Unit.Hour };
    loading.limits = [{ scope: "period", amount: { value: 1, unit: "tab" }, period: { value: 12, unit: "h" } }];
    const maintenance = dose(2); maintenance.schedule!.recurrence = {
      frequency: 1, period: 12, periodUnit: Unit.Hour, courseLength: { value: 1, unit: "d" },
    };
    const value: CanonicalCourse = { kind: "course", cycleInterval: { value: 3, unit: "d" }, cycleCount: 1,
      stages: [{ administrations: [loading] }, { administrations: [maintenance] }] };
    const query = { orderedAt: "2026-01-01T08:00:00Z", from: "2026-01-01T10:00:00Z", timeZone: "UTC" };
    const input = wire(value, version), original = JSON.stringify(input);
    const actual = { ...query, priorDoseTimes: ["2026-01-01T09:00:00Z"] };
    expect(nextDueDoses(input, { ...actual, limit: 2 })).toEqual([
      "2026-01-01T21:00:00+00:00", "2026-01-02T09:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ ...actual, dosage: input, durationValue: 10.5, durationUnit: Unit.Hour }).totalUnits).toBe(0);
    expect(calculateTotalUnits({ ...actual, dosage: input, durationValue: 12, durationUnit: Unit.Hour }).totalUnits).toBe(2);
    expect(nextDueDoses(input, { ...query, priorDoseTimes: ["2026-01-01T08:00:00Z"], limit: 1 }))
      .toEqual(["2026-01-01T20:00:00+00:00"]);
    expect(nextDueDoses(input, { ...query, priorDoseTimes: ["2025-12-31T19:00:00Z"], limit: 1 }))
      .toEqual(["2026-01-01T20:00:00+00:00"]);
    expect(JSON.stringify(input)).toBe(original);
  });

  it.each(versions)("skips only the waking window whose exact clock is in a DST gap (%s)", version => {
    const member = dose(); member.schedule!.recurrence = {
      frequency: 1, period: 4, periodUnit: Unit.Hour, anchors: [EventTiming.Wake],
    };
    const input = wire(course(member), version), original = JSON.stringify(input);
    const query = { from: "2026-03-07T00:00:00-05:00", orderedAt: "2026-03-07T00:00:00-05:00",
      timeZone: "America/New_York", eventClock: { WAKE: "02:30", HS: "14:00" } };
    expect(nextDueDoses(input, { ...query, limit: 6 })).toEqual([
      "2026-03-07T02:30:00-05:00", "2026-03-07T06:30:00-05:00", "2026-03-07T10:30:00-05:00",
      "2026-03-09T02:30:00-04:00", "2026-03-09T06:30:00-04:00", "2026-03-09T10:30:00-04:00",
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe(6);
    expect(() => nextDueDoses(input, { ...query, limit: 1, eventClock: { WAKE: "14:00", HS: "14:00" } }))
      .toThrow(/WAKE precedes HS/);
    expect(() => nextDueDoses(input, { ...query, limit: 1, eventClock: { WAKE: "14:00:00.5000", HS: "14:00:00.5" } }))
      .toThrow(/WAKE precedes HS/);
    expect(JSON.stringify(input)).toBe(original);
  });

  it.each(versions)("uses configured QOD clocks for alternate-day due, history and supply (%s)", version => {
    const member = coded("QOD"); member.schedule!.recurrence = { frequency: 1, period: 2, periodUnit: Unit.Day, count: 2 };
    const value = course(member), query = { ...options, frequencyDefaults: { byCode: { QOD: ["07:00"] } } };
    const input = wire(value, version), original = JSON.stringify(input);
    expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual([
      "2026-01-01T07:00:00+00:00", "2026-01-03T07:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 8, durationUnit: Unit.Hour }).totalUnits).toBe(1);
    expect(nextDueDoses(input, { ...query, from: "2026-01-01T08:00:00Z", limit: 3 })).toEqual([
      "2026-01-03T07:00:00+00:00",
    ]);
    expect(JSON.stringify(input)).toBe(original);
    expect(nextDueDoses(input, { ...options, limit: 1, frequencyDefaults: { byCode: { QOD: ["07:00"] } } }))
      .toEqual(["2026-01-01T07:00:00+00:00"]);
    const clockCourse = freshExecutionInput(value);
    clockCourse.stages[0].administrations[0].schedule!.recurrence!.clocks = ["10:00:00"];
    expect(nextDueDoses(wire(clockCourse, version), { ...query, limit: 1 })).toEqual(["2026-01-01T10:00:00+00:00"]);
    const uncodedCourse = freshExecutionInput(value);
    uncodedCourse.stages[0].administrations[0].schedule!.code = undefined;
    expect(nextDueDoses(wire(uncodedCourse, version), { ...query, limit: 2 })).toEqual([
      "2026-01-01T00:00:00+00:00", "2026-01-03T00:00:00+00:00",
    ]);
  });

  it.each(versions)("executes bare daily Timing codes without changing authored recurrence (%s)", version => {
    const clocks = { QD: ["09:00"], BID: ["08:00", "20:00"], TID: ["08:00", "14:00", "20:00"],
      QID: ["08:00", "12:00", "16:00", "20:00"], AM: ["08:00"], PM: ["15:00"], QOD: ["09:00"] };
    for (const [code, times] of Object.entries(clocks)) {
      const member = coded(code), input = wire(course(member), version), original = JSON.stringify(input);
      expect(nextDueDoses(input, { ...options, limit: times.length })).toEqual(
        times.map(time => `2026-01-01T${time}:00+00:00`));
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(times.length);
      expect(JSON.stringify(input)).toBe(original);
      expect(member.schedule!.recurrence).toBeUndefined();
    }
    const bid = wire(course(coded("BID")), version);
    expect(nextDueDoses(bid, { ...options, limit: 2, frequencyDefaults: { byCode: { BID: ["07:00", "19:00"] } } }))
      .toEqual(["2026-01-01T07:00:00+00:00", "2026-01-01T19:00:00+00:00"]);
    expect(nextDueDoses(wire(course(coded("WARD", "https://example.org/timing")), version), { ...options, limit: 1 })).toEqual([]);
  });

  it.each(versions)("checks hourly GTS cadence while accepting equivalent period units (%s)", version => {
    const member = coded("Q4H"); member.schedule!.recurrence = { frequency: 1, period: 1, periodUnit: Unit.Day };
    member.schedule!.code!.coding!.unshift({ system: "https://example.org/timing", code: "BID" });
    const value = course(member), input = wire(value, version), original = JSON.stringify(input);
    expect(() => nextDueDoses(input, { ...options, limit: 2 })).toThrow(/timing code.*repeat/i);
    expect(() => calculateTotalUnits({ ...options, dosage: input, durationValue: 1, durationUnit: Unit.Day }))
      .toThrow(/timing code.*repeat/i);
    expect(JSON.stringify(input)).toBe(original);
    for (const [period, periodUnit] of [[4, Unit.Hour], [240, Unit.Minute]] as const) {
      const matchingCourse = freshExecutionInput(value);
      matchingCourse.stages[0].administrations[0].schedule!.recurrence = { frequency: 1, period, periodUnit };
      const matching = wire(matchingCourse, version);
      expect(nextDueDoses(matching, { ...options, limit: 3 })).toEqual([
        "2026-01-01T00:00:00+00:00", "2026-01-01T04:00:00+00:00", "2026-01-01T08:00:00+00:00",
      ]);
      expect(calculateTotalUnits({ ...options, dosage: matching, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(6);
    }
    const rangedCourse = freshExecutionInput(value);
    rangedCourse.stages[0].administrations[0].schedule!.recurrence = { frequency: 1, period: 2, periodMax: 4, periodUnit: Unit.Hour };
    const ranged = wire(rangedCourse, version), rangedSource = JSON.stringify(ranged);
    // Q4H is a concrete cadence inside the authored 2–4 hour range.
    // Maximum supply still uses the independent range ceiling.
    expect(nextDueDoses(ranged, { ...options, limit: 3 })).toEqual([
      "2026-01-01T00:00:00+00:00", "2026-01-01T04:00:00+00:00", "2026-01-01T08:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ ...options, dosage: ranged, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(12);
    expect(JSON.stringify(ranged)).toBe(rangedSource);
    const uncodedCourse = freshExecutionInput(rangedCourse);
    delete uncodedCourse.stages[0].administrations[0].schedule!.code;
    const uncoded = wire(uncodedCourse, version), uncodedSource = JSON.stringify(uncoded);
    expect(nextDueDoses(uncoded, { ...options, limit: 3 })).toEqual([
      "2026-01-01T00:00:00+00:00", "2026-01-01T02:00:00+00:00", "2026-01-01T04:00:00+00:00",
    ]);
    expect(JSON.stringify(uncoded)).toBe(uncodedSource);
  });

  it.each(versions)("keeps local timing codes separate from GTS cadence while honoring institution clocks (%s)", version => {
    const member = coded("BID", "https://example.org/timing");
    member.schedule!.recurrence = { frequency: 1, period: 1, periodUnit: Unit.Day };
    const value = course(member), input = wire(value, version), original = JSON.stringify(input);
    const query = { ...options, frequencyDefaults: { byCode: { BID: ["07:00"] } } };
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
      "2026-01-01T07:00:00+00:00", "2026-01-02T07:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 8, durationUnit: Unit.Hour }).totalUnits).toBe(1);
    expect(nextDueDoses(input, { ...options, limit: 1 })).toEqual(["2026-01-01T09:00:00+00:00"]);
    expect(JSON.stringify(input)).toBe(original);
    for (const system of [gts, undefined]) {
      const standardCourse = freshExecutionInput(value);
      standardCourse.stages[0].administrations[0].schedule!.code = { coding: [{ code: "BID", ...(system ? { system } : {}) }] };
      const standard = wire(standardCourse, version);
      expect(() => nextDueDoses(standard, { ...query, limit: 1 })).toThrow(/timing code.*repeat/i);
    }
  });

  it.each(versions)("preserves authored clock fractions to millisecond precision (%s)", version => {
    for (const [clock, expected] of [["08:30:00.500", "08:30:00.500"],
      ["08:30:00.9996", "08:30:00.999"], ["23:59:59.999999999", "23:59:59.999"],
      ["08:30:59.123", "08:30:59.123"], ["08:30:00.000000001", "08:30:00"]] as const) {
      for (const event of [false, true]) {
        const member = dose(); member.schedule!.recurrence = { count: 1, frequency: 1, period: 1, periodUnit: Unit.Day,
          ...(event ? { anchors: [EventTiming.Morning] } : { clocks: [clock] }) };
        const input = wire(course(member), version), original = JSON.stringify(input);
        const query = { ...options, ...(event ? { eventClock: { MORN: clock } } : {}) };
        expect(nextDueDoses(input, { ...query, limit: 1 })).toEqual([`2026-01-01T${expected}+00:00`]);
        expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(1);
        expect(JSON.stringify(input)).toBe(original);
      }
    }
  });

  it.each(versions)("keeps a fractional exact clock absent on a DST-gap date (%s)", version => {
    const member = dose(); member.schedule!.recurrence!.clocks = ["02:30:00.500"];
    const input = wire(course(member), version);
    const query = { from: "2026-03-08T00:00:00-05:00", orderedAt: "2026-03-08T00:00:00-05:00", timeZone: "America/New_York" };
    expect(nextDueDoses(input, { ...query, limit: 1 })).toEqual(["2026-03-09T02:30:00.500-04:00"]);
    expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(0);
  });

  it.each(versions)("sums zero inactive quantities without choosing their incompatible unit (%s)", version => {
    for (const reverse of [false, true]) {
      const inactive = dose(100); inactive.amounts![0].quantity!.unit = "mg";
      inactive.schedule!.recurrence!.clocks = ["20:00:00"];
      const active = dose(5); active.amounts![0].quantity!.unit = "mL";
      const members = reverse ? [active, inactive] : [inactive, active];
      const value: CanonicalCourse = { kind: "course", stages: [{ administrations: members }] };
      const input = wire(value, version);
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 12, durationUnit: Unit.Hour }))
        .toMatchObject({ totalUnits: 5, unit: "mL" });
      const allInactive = freshExecutionInput(value);
      for (const member of allInactive.stages[0].administrations) member.schedule!.recurrence!.clocks = ["20:00:00"];
      expect(calculateTotalUnits({ ...options, dosage: wire(allInactive, version), durationValue: 12, durationUnit: Unit.Hour }))
        .toMatchObject({ totalUnits: 0, unit: reverse ? "mL" : "mg" });
      const allActive = freshExecutionInput(value);
      for (const member of allActive.stages[0].administrations) member.schedule!.recurrence!.clocks = ["09:00:00"];
      expect(() => calculateTotalUnits({ ...options, dosage: wire(allActive, version), durationValue: 12, durationUnit: Unit.Hour }))
        .toThrow(/Cannot sum medication supply/);
    }
  });
});

describe("round 31 execution clinical oracles", () => {
  const versions = ["native", "R6", "persisted R5"] as const;
  const wire = (value: CanonicalCourse, version: typeof versions[number]) =>
    version === "native" ? value : version === "R6" ? courseToR6(value) :
      JSON.parse(JSON.stringify(courseToR5(value))) as FhirDosage[];
  const course = (member: CanonicalAdministration): CanonicalCourse =>
    ({ kind: "course", stages: [{ administrations: [member] }] });
  const gts = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";

  it.each(versions)("executes fractional-day singleton cadences as elapsed intervals (%s)", version => {
    for (const [period, periodUnit, times, total] of [
      [0.5, Unit.Day, ["00:00", "12:00"], 2],
      [12, Unit.Hour, ["00:00", "12:00"], 2],
      [0.25, Unit.Day, ["00:00", "06:00", "12:00", "18:00"], 4],
      [6, Unit.Hour, ["00:00", "06:00", "12:00", "18:00"], 4],
    ] as const) {
      const member = dose(); member.schedule!.recurrence = { frequency: 1, period, periodUnit };
      const input = wire(course(member), version), original = JSON.stringify(input);
      expect(nextDueDoses(input, { ...options, limit: times.length })).toEqual(
        times.map(time => "2026-01-01T" + time + ":00+00:00"));
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(total);
      expect(JSON.stringify(input)).toBe(original);
    }
    for (const [period, periodUnit] of [[0.5, Unit.Week], [3.5, Unit.Day]] as const) {
      const member = dose(); member.schedule!.recurrence = { frequency: 1, period, periodUnit };
      const input = wire(course(member), version);
      expect(nextDueDoses(input, { ...options, limit: 3 })).toEqual([
        "2026-01-01T00:00:00+00:00", "2026-01-04T12:00:00+00:00", "2026-01-08T00:00:00+00:00",
      ]);
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 7, durationUnit: Unit.Day }).totalUnits).toBe(2);
    }
    const daily = dose(); daily.schedule!.recurrence!.clocks = undefined;
    expect(nextDueDoses(wire(course(daily), version), { ...options, limit: 2 })).toEqual([
      "2026-01-01T09:00:00+00:00", "2026-01-02T09:00:00+00:00",
    ]);
  });

  it.each(versions)("retains explicit events as the complete supply plan beside timing ranges (%s)", version => {
    for (const ranged of [{ periodMax: 2 }, { frequencyMax: 3 }, { periodMax: 2, frequencyMax: 3 }]) {
      const member = dose(); member.schedule = {
        explicitEvents: ["2026-01-01T09:00:00Z"],
        recurrence: { frequency: 1, period: 1, periodUnit: Unit.Day, ...ranged },
      };
      const complete = wire(course(member), version);
      const inputs = version === "native" ? [complete, member] : version === "persisted R5"
        ? [complete, (complete as FhirDosage[])[0]] : [complete];
      for (const input of inputs) {
        const original = JSON.stringify(input);
        expect(nextDueDoses(input, { ...options, limit: 5 })).toEqual(["2026-01-01T09:00:00+00:00"]);
        expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe(1);
        expect(JSON.stringify(input)).toBe(original);
      }
      member.schedule.explicitEvents = undefined;
      expect(calculateTotalUnits({ ...options, dosage: wire(course(member), version),
        durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe("frequencyMax" in ranged ? 9 : 3);
    }
  });

  it.each(versions)("uses hourly GTS spacing for a matching unanchored aggregate frequency (%s)", version => {
    for (const [code, frequency, period, periodUnit, hours, total] of [
      ["Q4H", 6, 1, Unit.Day, ["00", "04", "08"], 6],
      ["Q4H", 12, 2, Unit.Day, ["00", "04", "08"], 6],
      ["Q4H", 3, 12, Unit.Hour, ["00", "04", "08"], 6],
      ["Q6H", 4, 1, Unit.Day, ["00", "06", "12"], 4],
    ] as const) {
      const member = dose(); member.schedule = {
        code: { coding: [{ system: gts, code }] }, recurrence: { frequency, period, periodUnit },
      };
      const input = wire(course(member), version), original = JSON.stringify(input);
      expect(nextDueDoses(input, { ...options, limit: 3 })).toEqual(
        hours.map(hour => "2026-01-01T" + hour + ":00:00+00:00"));
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(total);
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 4, durationUnit: Unit.Hour }).totalUnits).toBe(1);
      expect(JSON.stringify(input)).toBe(original);
    }
    const member = dose(); member.schedule = {
      code: { coding: [{ system: gts, code: "Q4H" }] },
      recurrence: { frequency: 6, period: 1, periodUnit: Unit.Day,
        clocks: ["02:00:00", "06:00:00", "10:00:00", "14:00:00", "18:00:00", "22:00:00"] },
    };
    const authored = wire(course(member), version), original = JSON.stringify(authored);
    expect(nextDueDoses(authored, { ...options, limit: 3 })).toEqual([
      "2026-01-01T02:00:00+00:00", "2026-01-01T06:00:00+00:00", "2026-01-01T10:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ ...options, dosage: authored, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(6);
    expect(JSON.stringify(authored)).toBe(original);
    member.schedule.explicitEvents = ["2026-01-01T11:00:00Z"];
    member.schedule.recurrence!.clocks = undefined;
    const explicit = wire(course(member), version);
    expect(nextDueDoses(explicit, { ...options, limit: 3 })).toEqual(["2026-01-01T11:00:00+00:00"]);
    expect(calculateTotalUnits({ ...options, dosage: explicit, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(1);
  });

  it.each(versions)("finds the first valid elapsed-interval clock after a DST-gap lookahead (%s)", version => {
    for (const [period, periodUnit] of [[4, Unit.Hour], [240, Unit.Minute]] as const) {
      const member = dose(); member.schedule!.recurrence = { frequency: 1, period, periodUnit, clocks: ["02:30:00"] };
      const input = wire(course(member), version), original = JSON.stringify(input);
      const query = { from: "2026-03-09T00:00:00-04:00", orderedAt: "2026-03-07T03:00:00-05:00", timeZone: "America/New_York" };
      expect(nextDueDoses(input, { ...query, limit: 6 })).toEqual([
        "2026-03-09T02:30:00-04:00", "2026-03-09T06:30:00-04:00", "2026-03-09T10:30:00-04:00",
        "2026-03-09T14:30:00-04:00", "2026-03-09T18:30:00-04:00", "2026-03-09T22:30:00-04:00",
      ]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(6);
      expect(calculateTotalUnits({ ...query, from: "2026-03-08T00:00:00-05:00", dosage: input,
        durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(0);
      // An already-valid origin keeps elapsed cadence across the DST change.
      expect(nextDueDoses(input, { ...query, orderedAt: "2026-03-07T00:00:00-05:00", limit: 2 })).toEqual([
        "2026-03-09T03:30:00-04:00", "2026-03-09T07:30:00-04:00",
      ]);
      expect(JSON.stringify(input)).toBe(original);
    }
  });

  it.each(versions)("keeps exact clock fractions through meal offsets and midnight shifts (%s)", version => {
    for (const [clock, event, offsetMinutes, from, expected] of [
      ["17:00:00.111", EventTiming["After Dinner"], 30, origin, "2026-01-01T17:30:00.111+00:00"],
      ["17:00:00.999999999", EventTiming["After Dinner"], 30, origin, "2026-01-01T17:30:00.999+00:00"],
      ["23:45:00.111", EventTiming["After Dinner"], 30, "2026-01-02T00:00:00Z", "2026-01-02T00:15:00.111+00:00"],
      ["00:15:00.111", EventTiming["Before Dinner"], -30, origin, "2026-01-01T23:45:00.111+00:00"],
      ["17:00:00", EventTiming["After Dinner"], 30, origin, "2026-01-01T17:30:00+00:00"],
    ] as const) {
      const member = dose(); member.schedule!.recurrence!.clocks = undefined;
      member.schedule!.recurrence!.anchors = [event];
      const input = wire(course(member), version), original = JSON.stringify(input);
      const query = { ...options, from, eventClock: { CV: clock }, mealOffsets: { [event]: offsetMinutes } };
      expect(nextDueDoses(input, { ...query, limit: 1 })).toEqual([expected]);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(1);
      expect(JSON.stringify(input)).toBe(original);
    }
  });

  it.each(versions)("does not measure an indeterminate rate for nonperiod scheduling limits (%s)", version => {
    for (const scope of ["lifetime", "administration", "period"] as const) {
      const member = dose();
      member.amounts = [{ rateRatio: { numerator: { value: 10, unit: "mL", comparator: "<=" },
        denominator: { value: 1, unit: "h", comparator: "<=" } } }];
      member.schedule!.recurrence!.occurrenceDuration = 1;
      member.schedule!.recurrence!.occurrenceDurationUnit = Unit.Hour;
      member.limits = scope === "period"
        ? [{ scope, expression: { language: "text/plain", expression: "prescribed maximum" }, period: { value: 1, unit: "d" } }]
        : [{ scope, amount: { value: 100, unit: "mL" } }];
      const input = wire(course(member), version), original = JSON.stringify(input);
      expect(nextDueDoses(input, { ...options, limit: 2 })).toEqual([
        "2026-01-01T09:00:00+00:00", "2026-01-02T09:00:00+00:00",
      ]);
      expect(() => calculateTotalUnits({ ...options, dosage: input, durationValue: 1, durationUnit: Unit.Day }))
        .toThrow(expect.objectContaining({ code: "rate-ratio-bound-unresolved" }));
      expect(JSON.stringify(input)).toBe(original);
      member.limits = [{ scope: "period", amount: { value: 100, unit: "mL" }, period: { value: 1, unit: "d" } }];
      expect(() => nextDueDoses(wire(course(member), version), { ...options, limit: 2 }))
        .toThrow(expect.objectContaining({ code: "rate-ratio-bound-unresolved" }));
    }
  });

  it.each(versions)("executes bare QOD on independently dated alternate days (%s)", version => {
    const member = dose(); member.schedule = { code: { coding: [{ system: gts, code: "QOD" }] } };
    const input = wire(course(member), version), original = JSON.stringify(input);
    expect(nextDueDoses(input, { ...options, limit: 3 })).toEqual([
      "2026-01-01T09:00:00+00:00", "2026-01-03T09:00:00+00:00", "2026-01-05T09:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 6, durationUnit: Unit.Day }).totalUnits).toBe(3);
    expect(JSON.stringify(input)).toBe(original);
    expect(member.schedule.recurrence).toBeUndefined();
  });
});


describe("round 32 execution cause-family oracles", () => {
  const ucum = "http://unitsofmeasure.org";
  const forms = (source: FhirR6DosageInstruction) => [
    courseFromR6(source), source,
    JSON.parse(JSON.stringify(toFhirR5Dosages(source))) as FhirDosage[],
  ];
  const daily = { frequency: 1, period: 1, periodUnit: Unit.Day, timeOfDay: ["09:00:00"] };
  const component = (quantity: { value: number; unit?: string }, timing = { repeat: daily }) =>
    ({ doseAndRate: [{ doseQuantity: quantity }], timing });

  it.each(["code only", "localized display", "scaled denominator"])(
    "uses the same concentration meaning for caps and containers (%s)", variant => {
      const source: FhirR6DosageInstruction = { step: [{ component: [{
        ...component({ value: 1, unit: "mL" }, { repeat: { ...daily,
          frequency: 2, timeOfDay: ["08:00:00", "20:00:00"] } }),
        safety: { doseLimit: [{ scope: "period", valueQuantity: { value: 5, unit: "mg" },
          period: { value: 24, code: "h", system: ucum } }] },
      }] }] };
      const context = { strengthRatio: {
        numerator: { value: 5, system: ucum, code: "mg",
          ...(variant === "localized display" ? { unit: "มิลลิกรัม" } : {}) },
        denominator: { value: variant === "scaled denominator" ? 1000 : 1, system: ucum,
          code: variant === "scaled denominator" ? "uL" : "mL",
          ...(variant === "localized display" ? { unit: "มิลลิลิตร" } : {}) },
      }, containerValue: 5, containerUnit: "mg" };
      const original = JSON.stringify({ source, context });
      for (const dosage of forms(source)) {
        expect(calculateTotalUnits({ ...options, dosage, context,
          durationValue: 1, durationUnit: Unit.Day })).toMatchObject({
          totalUnits: 1, unit: "mL", totalContainers: 1,
          totalContainerQuantity: { value: 5, unit: "mg" },
        });
      }
      expect(JSON.stringify({ source, context })).toBe(original);
    });

  it("uses coded concentration endpoints for approximate ingredient mass", () => {
    const source = parseSig("1 drop OD QID").fhirNext;
    const context = { dosageForm: "eye drops", strengthRatio: {
      numerator: { value: 500, code: "ug", system: ucum },
      denominator: { value: 100, code: "mL", system: ucum },
    }, containerValue: 5, containerUnit: "mL" };
    const original = JSON.stringify({ source, context });
    for (const dosage of forms(source)) {
      expect(calculateTotalUnits({ ...options, dosage, context, roundToMultiple: 300,
        durationValue: 1, durationUnit: Unit.Day })).toMatchObject({
        totalUnits: 300, totalApproximateQuantity: { value: 15, unit: "mL" },
        totalApproximateIngredientQuantity: { value: 75, unit: "ug" }, totalContainers: 3,
      });
    }
    expect(JSON.stringify({ source, context })).toBe(original);
  });

  it.each(["absent", "empty timing", "unknown code"])(
    "keeps an absent scalar schedule unknown instead of counting zero (%s)", variant => {
      const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "mL" } }],
        ...(variant === "absent" ? {} : { timing: variant === "empty timing" ? {} :
          { code: { coding: [{ system: "https://example.org/ward", code: "WARD" }] } } }) };
      const source: FhirR6DosageInstruction = { step: [{ component: [row] }] };
      const original = JSON.stringify(source);
      for (const dosage of [row, ...forms(source)]) {
        expect(() => calculateTotalUnits({ ...options, dosage, durationValue: 1, durationUnit: Unit.Day }))
          .toThrow(expect.objectContaining({ code: "timing-required" }));
      }
      expect(JSON.stringify(source)).toBe(original);
    });

  it("keeps executable zero windows, bare codes and explicit events distinct from missing timing", () => {
    const exact: FhirR6DosageInstruction = { step: [{ component: [component({ value: 1, unit: "mL" })] }] };
    for (const dosage of forms(exact))
      expect(calculateTotalUnits({ ...options, dosage, durationValue: 8, durationUnit: Unit.Hour }))
        .toMatchObject({ totalUnits: 0, unit: "mL" });
    for (const timing of [
      { code: { coding: [{ code: "BID" }] } },
      { event: ["2026-01-01T08:00:00Z", "2026-01-01T20:00:00Z"] },
    ]) {
      const source: FhirR6DosageInstruction = { step: [{ component: [{
        doseAndRate: [{ doseQuantity: { value: 1, unit: "mL" } }], timing,
      }] }] };
      for (const dosage of forms(source))
        expect(calculateTotalUnits({ ...options, dosage, durationValue: 1, durationUnit: Unit.Day }))
          .toMatchObject({ totalUnits: 2, unit: "mL" });
    }
  });

  it.each([false, true])("never assigns the measured component's unit to a nonzero unitless amount (reverse %s)", reverse => {
    const rows = [component({ value: 1 }), component({ value: 100, unit: "mg" })];
    if (reverse) rows.reverse();
    const source: FhirR6DosageInstruction = { step: [{ component: rows }] };
    const original = JSON.stringify(source);
    for (const dosage of forms(source))
      expect(() => calculateTotalUnits({ ...options, dosage, durationValue: 1, durationUnit: Unit.Day }))
        .toThrow(expect.objectContaining({ code: "incompatible-dose-units" }));
    expect(JSON.stringify(source)).toBe(original);
  });

  it("sums compatible dimensions while retaining unitless-only quantities and inactive zero members", () => {
    for (const [quantities, expected] of [
      [[{ value: 1 }, { value: 2 }], { totalUnits: 3 }],
      [[{ value: 1, unit: "g" }, { value: 100, unit: "mg" }], { totalUnits: 1.1, unit: "g" }],
      [[{ value: 0 }, { value: 100, unit: "mg" }], { totalUnits: 100, unit: "mg" }],
      [[{ value: 100, unit: "mg" }, { value: 0 }], { totalUnits: 100, unit: "mg" }],
      [[{ value: 0, unit: "mg" }, { value: 2 }], { totalUnits: 2 }],
    ] as const) {
      // A zero contribution is a positive dose whose clock lies outside this query.
      const source: FhirR6DosageInstruction = { step: [{ component: quantities.map(quantity =>
        quantity.value === 0 ? component({ ...quantity, value: 1 },
          { repeat: { ...daily, timeOfDay: ["20:00:00"] } }) : component(quantity)) }] };
      for (const dosage of forms(source)) {
        const result = calculateTotalUnits({ ...options, dosage, durationValue: 12, durationUnit: Unit.Hour });
        expect(result).toMatchObject(expected);
        if (!("unit" in expected)) expect(result.unit).toBeUndefined();
      }
    }
  });

  it.each([[1.5, "h"], [90, "min"], [5400, "s"], [90.5, "min"], [0.5, "s"]] as const)(
    "executes treatment-start +%s %s as an elapsed offset", (value, code) => {
      const offsetMs = value * (code === "h" ? 3600000 : code === "min" ? 60000 : 1000);
      const expected = new Date(Date.parse(origin) + offsetMs).toISOString().replace("Z", "+00:00").replace(".000", "");
      const source: FhirR6DosageInstruction = { step: [{
        start: { contextCode: { coding: [{
          system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start",
        }] }, offsetDuration: { value, code, system: ucum } },
        component: [{ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
          timing: { repeat: { count: 1 } } }],
      }] };
      const original = JSON.stringify(source);
      for (const dosage of forms(source)) {
        expect(nextDueDoses(dosage, { ...options, limit: 2 })).toEqual([expected]);
        expect(calculateTotalUnits({ ...options, dosage, durationValue: 3, durationUnit: Unit.Hour }))
          .toMatchObject({ totalUnits: 1, unit: "tab" });
      }
      expect(JSON.stringify(source)).toBe(original);
    });

  it("keeps conditional opportunities available while the existing supply result explains its assumption", () => {
    const source = parseSig("1 tab daily if SBP > 160").fhirNext;
    const original = JSON.stringify(source);
    for (const dosage of forms(source)) {
      const expected = ["2026-01-01T09:00:00+00:00", "2026-01-02T09:00:00+00:00"];
      expect(nextDueDoses(dosage, { ...options, limit: 2 })).toEqual(expected);
      expect(nextDueDoses(dosage, { ...options, limit: 2, evaluateCondition: () => true })).toEqual(expected);
      expect(nextDueDoses(dosage, { ...options, limit: 2, evaluateCondition: () => false })).toEqual([]);
      expect(nextDueDoses(dosage, { ...options, limit: 2, evaluateCondition: () => undefined })).toEqual([]);
      const maximum = calculateTotalUnits({ ...options, dosage, durationValue: 2, durationUnit: Unit.Day });
      expect(maximum).toMatchObject({ totalUnits: 2, unit: "tab", quantityKind: "maximum" });
      expect(maximum.explanation).toContain("every scheduled clinical condition was assumed true");
      expect(calculateTotalUnits({ ...options, dosage, durationValue: 2, durationUnit: Unit.Day,
        evaluateCondition: () => false }).totalUnits).toBe(0);
    }
    expect(JSON.stringify(source)).toBe(original);
  });

  it.each([
    { name: "empty repeat", repeat: {} },
    { name: "frequency without period", repeat: { frequency: 2 } },
    { name: "frequency with unmeasured period", repeat: { frequency: 2, period: 1 } },
    { name: "multiple uses without cadence", repeat: { count: 2 } },
  ])("keeps $name unknown through scalar and conditional counting", ({ repeat }) => {
    for (const conditional of [false, true]) {
      const source = structuredClone(parseSig(conditional ? "1 tab daily if SBP > 160" : "1 tab daily").fhirNext);
      source.step![0].component[0].timing = { repeat };
      const original = JSON.stringify(source);
      for (const dosage of forms(source))
        expect(() => calculateTotalUnits({ ...options, dosage, durationValue: 1, durationUnit: Unit.Day }))
          .toThrow(expect.objectContaining({ code: "timing-required" }));
      expect(JSON.stringify(source)).toBe(original);
    }
  });

  it("preserves one-time counts and measured infusion supply without recurring cadence", () => {
    const source: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ rateRatio: { numerator: { value: 50, unit: "mL" },
        denominator: { value: 1, unit: "h", code: "h" } } }],
      timing: { repeat: { count: 1, duration: 2, durationUnit: Unit.Hour } },
    }] }] };
    for (const dosage of forms(source))
      expect(calculateTotalUnits({ ...options, dosage, durationValue: 1, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 100, unit: "mL" });
  });
});

describe("round 33 execution history and clock ownership", () => {
  const forms = (source: FhirR6DosageInstruction) => [
    source, JSON.parse(JSON.stringify(toFhirR5Dosages(source))) as FhirDosage[],
    importCanonicalCourse(source),
  ];
  const fixed = (clock: string): FhirR6DosageInstruction => ({ step: [{ component: [{
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 1, period: 4, periodUnit: Unit.Hour, timeOfDay: [clock] } },
  }] }] });

  it.each(["08.5:30", "08:30.5"])("rejects an impossible civil clock before origin search: %s", clock => {
    // Assert the existing clock boundary first so a regression fails without
    // entering the impossible origin search in this synchronous test.
    expect(() => normalizeClock(clock)).toThrow(/Invalid clock/);
    const source = fixed(clock), before = JSON.stringify(source);
    for (const dosage of forms(source)) {
      expect(() => nextDueDoses(dosage, { ...options, limit: 1 })).toThrow(/Invalid clock/);
      expect(() => calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: Unit.Day }))
        .toThrow(/Invalid clock/);
    }
    expect(importCanonicalCourse(source).stages[0].administrations[0].schedule?.recurrence?.clocks)
      .toEqual([clock]);
    expect(JSON.stringify(source)).toBe(before);
  });

  it("retains fractional seconds and advances across a real spring clock gap", () => {
    for (const dosage of forms(fixed("08:30:00.5"))) {
      expect(nextDueDoses(dosage, { ...options, limit: 2 }).map(Date.parse)).toEqual([
        Date.parse("2026-01-01T08:30:00.500Z"), Date.parse("2026-01-01T12:30:00.500Z"),
      ]);
    }
    const query = { from: "2026-03-08T00:00:00-05:00", orderedAt: "2026-03-08T00:00:00-05:00",
      timeZone: "America/New_York", limit: 2 };
    for (const dosage of forms(fixed("02:30:00")))
      expect(nextDueDoses(dosage, query)).toEqual([
        "2026-03-09T02:30:00-04:00", "2026-03-09T06:30:00-04:00",
      ]);
  });

  it.each([false, true])("does not spend conditional replay slots on recorded doses (retained cap %s)", retainedCap => {
    const source = structuredClone(parseSig("1 tab daily if SBP > 160").fhirNext);
    const member = source.step![0].component[0];
    member.timing!.repeat!.count = 2;
    if (retainedCap) member.safety = { doseLimit: [{ scope: "period",
      valueQuantity: { value: 500, unit: "mg" }, period: { value: 1, unit: "d" } }] };
    const before = JSON.stringify(source);
    for (const dosage of forms(source)) {
      const query = { ...options, from: "2026-01-02T00:00:00Z",
        priorDoseTimes: ["2026-01-01T09:00:00Z"], evaluateCondition: () => true, limit: 1 };
      expect(nextDueDoses(dosage, query)).toEqual(["2026-01-02T09:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(1);
      expect(nextDueDoses(dosage, { ...options, limit: 2, evaluateCondition: () => true })).toEqual([
        "2026-01-01T09:00:00+00:00", "2026-01-02T09:00:00+00:00",
      ]);
      expect(nextDueDoses(dosage, { ...query, evaluateCondition: () => false })).toEqual([]);
    }
    expect(JSON.stringify(source)).toBe(before);
  });


  it.each(["native", "R5", "R6"] as const)("completes uncapped loading from recorded history on the chronological route (%s)", version => {
    const loading = dose();
    loading.schedule!.recurrence = { count: 1, frequency: 1, period: 12, periodUnit: Unit.Hour };
    const maintenance = dose(2);
    maintenance.schedule!.recurrence = { frequency: 1, period: 12, periodUnit: Unit.Hour,
      courseLength: { value: 1, unit: "d" } };
    maintenance.limits = [{ scope: "period", amount: { value: 4, unit: "tab" }, period: { value: 12, unit: "h" } }];
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 3, unit: "d" }, cycleCount: 1,
      stages: [{ administrations: [loading] }, { administrations: [maintenance] }] };
    const dosage = version === "native" ? course : version === "R6" ? courseToR6(course) :
      JSON.parse(JSON.stringify(courseToR5(course))) as FhirDosage[];
    const before = JSON.stringify(dosage);
    const query = { orderedAt: "2026-01-01T08:00:00Z", from: "2026-01-01T10:00:00Z", timeZone: "UTC", limit: 2 };
    const recorded = { ...query, priorDoseTimes: ["2026-01-01T09:00:00Z"] };
    expect(nextDueDoses(dosage, recorded)).toEqual([
      "2026-01-01T21:00:00+00:00", "2026-01-02T09:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ dosage, ...recorded, durationValue: 10.5, durationUnit: Unit.Hour }).totalUnits).toBe(0);
    expect(calculateTotalUnits({ dosage, ...recorded, durationValue: 12, durationUnit: Unit.Hour }).totalUnits).toBe(2);
    expect(nextDueDoses(dosage, query)[0]).toBe("2026-01-01T20:00:00+00:00");
    expect(nextDueDoses(dosage, { ...query, priorDoseTimes: ["2025-12-31T09:00:00Z"] })[0])
      .toBe("2026-01-01T20:00:00+00:00");
    expect(JSON.stringify(dosage)).toBe(before);
  });


  it.each(["native", "R5", "R6"] as const)("keeps recorded loading completion within its phase and cycle (%s)", version => {
    const first = dose(), second = dose(), maintenance = dose(2);
    first.schedule!.recurrence = second.schedule!.recurrence =
      { count: 1, frequency: 1, period: 4, periodUnit: Unit.Hour };
    maintenance.schedule!.recurrence = { frequency: 1, period: 4, periodUnit: Unit.Hour,
      courseLength: { value: 1, unit: "d" } };
    maintenance.limits = [{ scope: "period", amount: { value: 4, unit: "tab" }, period: { value: 4, unit: "h" } }];
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 3, unit: "d" }, cycleCount: 2,
      stages: [{ administrations: [first] }, { administrations: [second] }, { administrations: [maintenance] }] };
    const dosage = version === "native" ? course : version === "R6" ? courseToR6(course) :
      JSON.parse(JSON.stringify(courseToR5(course))) as FhirDosage[];
    const query = { orderedAt: "2026-01-01T08:00:00Z", from: "2026-01-04T16:00:00Z", timeZone: "UTC",
      priorDoseTimes: ["2026-01-01T09:00:00Z", "2026-01-01T14:00:00Z",
        "2026-01-04T10:00:00Z", "2026-01-04T15:00:00Z"], limit: 2 };
    // Cycle two: the first actual dose at 10:00 opens the second phase at
    // 14:00. Its actual dose at 15:00 opens maintenance at 19:00. Earlier-cycle records cannot close either phase.
    expect(nextDueDoses(dosage, query)).toEqual([
      "2026-01-04T19:00:00+00:00", "2026-01-04T23:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ dosage, ...query, durationValue: 2, durationUnit: Unit.Hour }).totalUnits).toBe(0);
    expect(calculateTotalUnits({ dosage, ...query, durationValue: 4, durationUnit: Unit.Hour }).totalUnits).toBe(2);
  });
});

it("round33 supplies half a tablet from a spaced Thai fraction", () => {
  const source = "๑ / ๒ เม็ด วันละครั้ง";
  const fraction = lexInput(source).find(token => token.value === 0.5);
  expect(fraction).toMatchObject({ original: "๑ / ๒", sourceText: "๑ / ๒", sourceStart: 0, sourceEnd: 5 });
  const parsed = parseSig(source, { locale: "th" });
  expect(parsed.input).toBe(source);
  expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 0.5, unit: "tab" });
  for (const dosage of [parsed, parsed.fhirNext, JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhirNext)))])
    expect(calculateTotalUnits({ dosage, ...options, durationValue: 7, durationUnit: Unit.Day }).totalUnits).toBe(3.5);
});

describe("round74 duration terminology ownership", () => {
  it.each([
    [{ value: 60, code: "S", system: "http://unitsofmeasure.org" }, true],
    [{ value: 60, code: "s", system: "urn:clinic:duration" }, true],
    [{ value: 60, code: "s", system: "http://unitsofmeasure.org" }, false],
    [{ value: 60, unit: "SECONDS" }, false],
    [{ value: 10, unit: "hours" }, true]
  ] as const)("preserves the course-length unit identity %j", (quantity, admitted) => {
    const source: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: Unit.Day,
        timeOfDay: ["09:00:00"], boundsDuration: quantity } }
    }] }] };
    const rows = toFhirR5Dosages(source), before = JSON.stringify(source);
    for (const input of [source, rows, courseFromR6(source)]) {
      const unresolved = "system" in quantity && (quantity.system !== "http://unitsofmeasure.org" || quantity.code === "S");
      if (unresolved) {
        expect(() => nextDueDoses(input, { ...options, limit: 1 }))
          .toThrow(expect.objectContaining({ code: "course-duration-unresolved" }));
        expect(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 10, durationUnit: Unit.Hour }))
          .toThrow(expect.objectContaining({ code: "course-duration-unresolved" }));
      } else {
        expect(nextDueDoses(input, { ...options, limit: 1 })).toEqual(admitted ? ["2026-01-01T09:00:00+00:00"] : []);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 10, durationUnit: Unit.Hour }).totalUnits)
          .toBe(admitted ? 1 : 0);
      }
    }
    expect(toDosageDetails(rows).step[0].component[0].timing!.repeat!.boundsDuration).toEqual(quantity);
    expect(JSON.stringify(source)).toBe(before);
  });


  it.each(["none", "count", "end"] as const)("does not ignore an unknown upper course duration beside %s", boundary => {
    const authored = { value: 3, unit: "treatment blocks", system: "urn:clinic:duration", code: "d",
      extension: [{ url: "urn:clinic:duration-note", valueString: "Preserve the prescribed duration" }] };
    const source: FhirR6DosageInstruction = { step: [{
      ...(boundary === "end" ? { end: { contextCode: { coding: [{
        system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start",
      }] }, offsetDuration: { value: 2, unit: "d", system: "http://unitsofmeasure.org", code: "d" } } } : {}),
      component: [{ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: { repeat: {
        frequency: 1, period: 1, periodUnit: Unit.Day, timeOfDay: ["09:00:00"],
        ...(boundary === "count" ? { count: 2 } : {}), boundsDuration: authored,
      } } }],
    }] };
    for (const input of [freshExecutionInput(source), courseFromR6(freshExecutionInput(source)),
      freshExecutionInput(toFhirR5Dosages(source))]) {
      const before = JSON.stringify(input);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("treatment blocks");
      expect(() => nextDueDoses(input, { ...options, limit: 5 }))
        .toThrow(expect.objectContaining({ code: "course-duration-unresolved" }));
      expect(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 5, durationUnit: Unit.Day }))
        .toThrow(expect.objectContaining({ code: "course-duration-unresolved" }));
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].timing?.repeat?.boundsDuration)
        .toEqual(authored);
      expect(JSON.stringify(input)).toBe(before);
    }
    const known = freshExecutionInput(source);
    known.step![0].component[0].timing!.repeat!.boundsDuration = { ...authored, unit: "days", system: "http://unitsofmeasure.org" };
    const expected = boundary === "none" ? 3 : 2;
    expect(nextDueDoses(known, { ...options, limit: 5 })).toEqual(Array.from({ length: expected },
      (_, day) => "2026-01-0" + (day + 1) + "T09:00:00+00:00"));
    expect(calculateTotalUnits({ dosage: known, ...options, durationValue: 5, durationUnit: Unit.Day }))
      .toMatchObject({ totalUnits: expected, unit: "tab" });
  });

  it.each(["S", "s"])("keeps an unknown coded repeat cycle unresolved (%s)", code => {
    const source: FhirR6DosageInstruction = { repeatCycle: { value: 60, code,
      system: code === "S" ? "http://unitsofmeasure.org" : "urn:clinic:duration" },
      step: [{ component: [{ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: { repeat: { count: 1 } } }] }] };
    for (const input of [source, toFhirR5Dosages(source), courseFromR6(source)]) {
      expect(() => nextDueDoses(input, { ...options, limit: 2 })).toThrow(/cycle/i);
      expect(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: Unit.Day })).toThrow(/cycle/i);
    }
  });
});

describe("round34 execution boundary regressions", () => {
  const versions = ["native", "R5", "R6"] as const;
  const wire = (course: CanonicalCourse, version: typeof versions[number]) =>
    version === "native" ? course : version === "R5" ? courseToR5(course) : courseToR6(course);

  it.each(versions)("keeps the second fold instant as the first inferred weekly slot (%s)", version => {
    const member = dose();
    member.schedule!.recurrence = { frequency: 2, period: 1, periodUnit: Unit.Week };
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [member] }] };
    const input = wire(course, version), original = JSON.stringify(input);
    const query = { orderedAt: "2026-11-01T06:30:00Z", from: "2026-11-01T06:30:00Z",
      timeZone: "America/New_York" };
    expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual([
      "2026-11-01T01:30:00-05:00", "2026-11-04T01:30:00-05:00", "2026-11-08T01:30:00-05:00",
    ]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: Unit.Week }).totalUnits).toBe(2);
    expect(JSON.stringify(input)).toBe(original);

    // An authored 01:30 still resolves to the first fold, before this order.
    const authored = freshExecutionInput(course);
    authored.stages[0].administrations[0].schedule!.recurrence!.clocks = ["01:30:00"];
    expect(nextDueDoses(wire(authored, version), { ...query, limit: 2 })).toEqual([
      "2026-11-04T01:30:00-05:00", "2026-11-08T01:30:00-05:00",
    ]);
  });

  it.each(versions)("resolves Vienna authored clocks to the first fold instant (%s)", version => {
    const member = dose();
    member.schedule!.recurrence = { frequency: 1, period: 1, periodUnit: Unit.Day, clocks: ["02:30:00"] };
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [member] }] };
    const input = wire(course, version), before = JSON.stringify(input);
    const query = { orderedAt: "2026-10-25T00:00:00Z", from: "2026-10-25T00:00:00Z", timeZone: "Europe/Vienna" };
    expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
      "2026-10-25T02:30:00+02:00", "2026-10-26T02:30:00+01:00"
    ]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: Unit.Hour }).totalUnits).toBe(1);
    expect(nextDueDoses(input, { ...query, from: "2026-10-25T01:00:00Z", limit: 1 }))
      .toEqual(["2026-10-26T02:30:00+01:00"]);
    const gap = { orderedAt: "2026-03-29T00:00:00Z", from: "2026-03-29T00:00:00Z", timeZone: "Europe/Vienna" };
    expect(nextDueDoses(input, { ...gap, limit: 1 })).toEqual(["2026-03-30T02:30:00+02:00"]);
    expect(calculateTotalUnits({ dosage: input, ...gap, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(0);
    expect(JSON.stringify(input)).toBe(before);
  });

  it.each(versions)("repeats a clamped civil month from the resolved prior exclusive end (%s)", version => {
    const maintenance = dose(2);
    maintenance.schedule!.recurrence!.courseLength = { value: 2, unit: "d" };
    const course: CanonicalCourse = { kind: "course", stages: [
      { start: relative(1, "mo"), end: relative(2, "mo"), count: 2, administrations: [dose()] },
      { administrations: [maintenance] },
    ] };
    const input = wire(course, version), original = JSON.stringify(input);
    const query = { from: "2026-01-31T00:00:00Z", orderedAt: "2026-01-31T00:00:00Z", timeZone: "UTC" };
    // First window: Feb 28 through Mar 30. Second: Mar 31 through Apr 29.
    // Maintenance then supplies two tablets on Apr 30 and May 1.
    const expected = [
      "2026-02-28",
      ...Array.from({ length: 31 }, (_, index) => "2026-03-" + ("0" + (index + 1)).slice(-2)),
      ...Array.from({ length: 30 }, (_, index) => "2026-04-" + ("0" + (index + 1)).slice(-2)),
      "2026-05-01",
    ].map(day => day + "T09:00:00+00:00");
    expect(nextDueDoses(input, { ...query, limit: 80 })).toEqual(expected);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 91, durationUnit: Unit.Day }).totalUnits).toBe(65);
    expect(JSON.stringify(input)).toBe(original);
  });

  it.each(versions)("continues the third clamped month from each resolved exclusive end (%s)", version => {
    const maintenance = dose(2);
    maintenance.schedule!.recurrence!.courseLength = { value: 2, unit: "d" };
    const course: CanonicalCourse = { kind: "course", stages: [
      { start: relative(1, "mo"), end: relative(2, "mo"), count: 3, administrations: [dose()] },
      { administrations: [maintenance] },
    ] };
    const input = wire(course, version), original = JSON.stringify(input);
    const query = { from: "2026-01-31T00:00:00Z", orderedAt: "2026-01-31T00:00:00Z", timeZone: "UTC" };
    // Feb28-Mar31, Mar31-Apr30, Apr30-May30: 31 + 30 + 30 daily tablets.
    // The resolved Apr30 end owns the last month, then two tablets on May30/31.
    expect(nextDueDoses(input, { ...query, from: "2026-05-29T00:00:00Z", limit: 5 })).toEqual([
      "2026-05-29T09:00:00+00:00", "2026-05-30T09:00:00+00:00", "2026-05-31T09:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 122, durationUnit: Unit.Day }).totalUnits).toBe(95);
    expect(calculateTotalUnits({ dosage: input, ...query, from: "2026-05-29T00:00:00Z",
      durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe(5);
    expect(JSON.stringify(input)).toBe(original);
  });

  it.each(versions)("retains clamped one-month spans when the first repeated step starts at treatment (%s)", version => {
    const course: CanonicalCourse = { kind: "course", stages: [
      { start: relative(0), end: relative(1, "mo"), count: 3, administrations: [dose()] },
    ] };
    const input = wire(course, version), original = JSON.stringify(input);
    const query = { from: "2026-01-31T00:00:00Z", orderedAt: "2026-01-31T00:00:00Z", timeZone: "UTC" };
    // Jan31-Feb28, Feb28-Mar28, Mar28-Apr28: 28 + 28 + 31 days.
    const expected = ["2026-01-31",
      ...Array.from({ length: 28 }, (_, index) => "2026-02-" + ("0" + (index + 1)).slice(-2)),
      ...Array.from({ length: 31 }, (_, index) => "2026-03-" + ("0" + (index + 1)).slice(-2)),
      ...Array.from({ length: 27 }, (_, index) => "2026-04-" + ("0" + (index + 1)).slice(-2)),
    ].map(day => day + "T09:00:00+00:00");
    expect(nextDueDoses(input, { ...query, limit: 100 })).toEqual(expected);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 91, durationUnit: Unit.Day }).totalUnits).toBe(87);
    expect(JSON.stringify(input)).toBe(original);
  });

  it.each(versions)("keeps a member's treatment-relative weekly origin through repeated civil windows (%s)", version => {
    const member = dose();
    member.phaseStart = relative(1, "mo");
    member.schedule!.recurrence = { frequency: 1, period: 1, periodUnit: Unit.Week, clocks: ["09:00:00"] };
    const course: CanonicalCourse = { kind: "course", stages: [
      { start: relative(1, "mo"), end: relative(2, "mo"), count: 2, administrations: [member] },
    ] };
    const query = { from: "2026-01-31T00:00:00Z", orderedAt: "2026-01-31T00:00:00Z", timeZone: "UTC" };
    // The member is anchored to Feb 28, so the second step window keeps
    // Saturdays Apr 4/11/18/25 instead of restarting weekly cadence Mar 31.
    const days = ["2026-02-28", "2026-03-07", "2026-03-14", "2026-03-21", "2026-03-28",
      "2026-04-04", "2026-04-11", "2026-04-18", "2026-04-25"];
    for (const cutoff of ["none", "calendar", "phase"] as const) {
      const variant: CanonicalCourse = JSON.parse(JSON.stringify(course));
      const limited = variant.stages[0].administrations[0];
      limited.schedule!.recurrence!.calendarWindow = cutoff === "calendar" ? { end: "2026-04-13T00:00:00Z" } : undefined;
      limited.phaseEnd = cutoff === "phase" ? relative(2, "mo") : undefined;
      const input = wire(variant, version), original = JSON.stringify(input);
      const count = cutoff === "phase" ? 5 : cutoff === "calendar" ? 7 : 9;
      const expected = days.slice(0, count).map(day => day + "T09:00:00+00:00");
      expect(nextDueDoses(input, { ...query, limit: 20 })).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 91, durationUnit: Unit.Day }).totalUnits)
        .toBe(count);
      expect(JSON.stringify(input)).toBe(original);
    }
  });

  it.each(versions)("returns zero before a future ranged-frequency or ranged-period window (%s)", version => {
    for (const kind of ["frequency", "period"] as const) {
      const member = dose();
      member.schedule!.recurrence = { frequency: 1, period: 1, periodUnit: Unit.Day,
        ...(kind === "frequency" ? { frequencyMax: 2 } : { periodMax: 2 }),
        clocks: ["09:00:00"], calendarWindow: { start: "2026-01-10T00:00:00Z" } };
      const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [member] }] };
      const input = version === "native" ? member : version === "R5" ? courseToR5(course)[0] : courseToR6(course);
      const original = JSON.stringify(input);
      for (const from of ["2026-01-01T00:00:00Z", "2026-01-09T00:00:00Z"])
        expect(calculateTotalUnits({ ...options, dosage: input, from, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(0);
      expect(calculateTotalUnits({ ...options, dosage: input, from: "2026-01-10T00:00:00Z",
        durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(kind === "frequency" ? 2 : 1);
      expect(JSON.stringify(input)).toBe(original);
    }
  });

  it.each(versions)("withholds untimed PRN calendar capacity when a supplied evaluator is unknown (%s)", version => {
    const parsed = parseSig("Take 1 tablet as needed up to 2 times daily only on dialysis days.");
    const course = importCanonicalCourse(parsed.fhirNext);
    const input = wire(course, version), original = JSON.stringify(input);
    const query = { ...options, dosage: input, durationValue: 3, durationUnit: Unit.Day };
    expect(calculateTotalUnits(query).totalUnits).toBe(6);
    expect(calculateTotalUnits({ ...query, evaluateCondition: () => true }).totalUnits).toBe(6);
    expect(calculateTotalUnits({ ...query, evaluateCondition: () => undefined }).totalUnits).toBe(0);
    expect(calculateTotalUnits({ ...query, evaluateCondition: () => false }).totalUnits).toBe(0);
    expect(calculateTotalUnits({ ...query, evaluateCondition: (_condition, at) =>
      at.startsWith("2026-01-01") ? true : at.startsWith("2026-01-02") ? undefined : false }).totalUnits).toBe(2);
    expect(nextDueDoses(input, { ...options, limit: 1 })).toEqual([]);
    expect(JSON.stringify(input)).toBe(original);
  });

  it.each(versions)("combines independent member clock plans across fixed overlapping cycles (%s)", version => {
    const first = dose(), second = dose();
    for (const [member, clock, name] of [[first, "06:00:00", "A"], [second, "09:00:00", "B"]] as const) {
      member.schedule!.recurrence = { frequency: 1, frequencyMax: 2, period: 1, periodUnit: Unit.Day,
        clocks: [clock], courseLength: { value: 2, unit: "d" } };
      member.predicate = { kind: "state", name, text: name, expected: true };
      member.limits = [{ scope: "period", amount: { value: 1, unit: "tab" }, period: { value: 24, unit: "h" } }];
    }
    const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "d" }, cycleCount: 2,
      stages: [{ administrations: [first, second] }] };
    const input = wire(course, version), original = JSON.stringify(input);
    const query = { ...options, from: "2026-01-02T06:00:00Z", durationValue: 2.5, durationUnit: Unit.Hour,
      evaluateCondition: (condition: import("../src").MedicationCondition, at: string) =>
        condition.kind === "state" && at.includes(condition.name === "A" ? "T06:00:00" : "T08:00:00") };
    // Jan 2 is shared by both cycles. A's authored 06:00 and B's inferred
    // 08:00 are independently feasible: each spends only its own 24-hour cap.
    // Their fixed two-day windows do not couple those clock choices.
    expect(calculateTotalUnits({ ...query, dosage: input }).totalUnits).toBe(2);
    expect(JSON.stringify(input)).toBe(original);
  });
});


describe("round35 execution cap and history oracles", () => {
  const versions = ["native", "R5", "R6"] as const;
  const wire = (member: CanonicalAdministration | CanonicalCourse, version: typeof versions[number]) => {
    const course: CanonicalCourse = member.kind === "course" ? member : { kind: "course", stages: [{ administrations: [member] }] };
    return version === "native" ? member : version === "R5"
      ? JSON.parse(JSON.stringify(courseToR5(course))) as FhirDosage[] : courseToR6(course);
  };
  const ranged = (maximum = 3): CanonicalAdministration => ({
    ...dose(), amounts: [{ range: { low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } } }],
    schedule: { recurrence: { frequency: 1, period: 1, periodUnit: Unit.Day, clocks: ["08:00:00"] } },
    limits: [{ scope: "period", amount: { value: maximum, unit: "tab" }, period: { value: 48, unit: "h" } }],
  });
  it.each(versions)("proves a partial final rolling-cap partition without subset search (%s)", version => {
    const input = wire(ranged(), version), before = JSON.stringify(input);
    // Each adjacent pair supplies at most three. The final unpaired clock
    // can supply at most two: alternating 2,1,...,2 attains the bound.
    for (const [days, total] of [[50, 75], [51, 77], [52, 78], [53, 80]])
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: days, durationUnit: Unit.Day }).totalUnits)
        .toBe(total);
    // Query starts after the last clock; no empty tail partition receives a cap.
    expect(calculateTotalUnits({ ...options, dosage: input, from: "2026-01-01T09:00:00Z",
      durationValue: 51, durationUnit: Unit.Day }).totalUnits).toBe(77);
    expect(JSON.stringify(input)).toBe(before);
  });

  it.each(versions)("counts delayed recorded administrations once before nominal replay (%s)", version => {
    for (const delayMinutes of [0, 120, -120]) {
      const value = dose(); value.delayMinutes = delayMinutes;
      value.schedule!.recurrence = { frequency: 1, period: 1, periodUnit: Unit.Day,
        clocks: ["08:00:00"], count: 2 };
      value.limits = [{ scope: "period", amount: { value: 2, unit: "tab" }, period: { value: 48, unit: "h" } }];
      const input = wire(value, version), before = JSON.stringify(input);
      const clock = delayMinutes === 120 ? "10:00:00" : delayMinutes === -120 ? "06:00:00" : "08:00:00";
      const query = { ...options, from: "2026-01-02T00:00:00Z", priorDoseTimes: ["2026-01-01T" + clock + "Z"], limit: 3 };
      const historyBefore = JSON.stringify(query);
      expect(nextDueDoses(input, query)).toEqual(["2026-01-02T" + clock + "+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(1);
      expect(nextDueDoses(input, { ...query, priorDoseTimes: ["2026-01-01T" + clock + "Z", "2026-01-02T" + clock + "Z"],
        from: "2026-01-03T00:00:00Z" })).toEqual([]);
      expect(JSON.stringify(query)).toBe(historyBefore);
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it.each(versions)("finishes counted ranged loading at its last quantity-admitted event (%s)", version => {
    const loading = ranged(1); loading.schedule!.recurrence!.count = 2;
    const maintenance = dose(2); maintenance.schedule!.recurrence = {
      frequency: 1, period: 1, periodUnit: Unit.Day, clocks: ["08:00:00"], count: 2,
    };
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [loading] }, { administrations: [maintenance] }] };
    const input = wire(course, version), before = JSON.stringify(input);
    // One tablet at Jan 1 08:00 and Jan 3 08:00 completes loading.
    // Maintenance starts at the next authored 08:00, on Jan 4.
    expect(nextDueDoses(input, { ...options, limit: 8 })).toEqual([
      "2026-01-01T08:00:00+00:00", "2026-01-03T08:00:00+00:00",
      "2026-01-04T08:00:00+00:00", "2026-01-05T08:00:00+00:00",
    ]);
    for (const [days, total] of [[2, 1], [3, 2], [4, 4], [5, 6]])
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: days, durationUnit: Unit.Day }).totalUnits).toBe(total);
    expect(JSON.stringify(input)).toBe(before);
    const uncappedCourse = freshExecutionInput(course);
    uncappedCourse.stages[0].administrations[0].limits = undefined;
    const uncapped = wire(uncappedCourse, version);
    expect(nextDueDoses(uncapped, { ...options, limit: 8 })).toEqual([
      "2026-01-01T08:00:00+00:00", "2026-01-02T08:00:00+00:00",
      "2026-01-03T08:00:00+00:00", "2026-01-04T08:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ dosage: uncapped, ...options, durationValue: 4, durationUnit: Unit.Day }).totalUnits).toBe(8);
  });

  it.each(versions)("shares range-cap history and exclusion admission with counted completion (%s)", version => {
    const loading = ranged(1); loading.schedule!.recurrence!.count = 2;
    const maintenance = dose(2); maintenance.schedule!.recurrence = {
      frequency: 1, period: 1, periodUnit: Unit.Day, clocks: ["08:00:00"], count: 1,
    };
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [loading] }, { administrations: [maintenance] }] };
    const input = wire(course, version);
    const query = { ...options, from: "2026-01-02T00:00:00Z", priorDoseTimes: ["2026-01-01T08:00:00Z"], limit: 4 };
    // The recorded dose releases exactly at Jan3 08:00. It consumes the
    // loading count once; the new Jan3 dose completes that phase.
    expect(nextDueDoses(input, query)).toEqual(["2026-01-03T08:00:00+00:00", "2026-01-04T08:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: Unit.Day }).totalUnits).toBe(1);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe(3);
    const excludedCourse = freshExecutionInput(course);
    excludedCourse.stages[0].administrations[0].excludedDates = ["2026-01-03"];
    const excluded = wire(excludedCourse, version);
    expect(nextDueDoses(excluded, { ...options, limit: 4 })).toEqual([
      "2026-01-01T08:00:00+00:00", "2026-01-04T08:00:00+00:00", "2026-01-05T08:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ dosage: excluded, ...options, durationValue: 5, durationUnit: Unit.Day }).totalUnits).toBe(4);
    // A whole-course repeat uses the same count admission without running
    // supply maximization when the caller only requests administration clocks.
    const repeatedCourse = freshExecutionInput(excludedCourse);
    repeatedCourse.cycleInterval = { value: 7, unit: "d" }; repeatedCourse.cycleCount = 1;
    expect(nextDueDoses(wire(repeatedCourse, version), { ...options, limit: 4 })).toEqual([
      "2026-01-01T08:00:00+00:00", "2026-01-04T08:00:00+00:00", "2026-01-05T08:00:00+00:00",
    ]);
  });

  it.each(versions)("retains strict range admission and fractional loading amounts (%s)", version => {
    const loading = ranged(3); loading.amounts![0].range!.low!.value = 1.5;
    loading.schedule!.recurrence!.count = 2;
    const maintenance = dose(2); maintenance.schedule!.recurrence = {
      frequency: 1, period: 1, periodUnit: Unit.Day, clocks: ["08:00:00"], count: 1,
    };
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [loading] }, { administrations: [maintenance] }] };
    expect(nextDueDoses(wire(course, version), { ...options, limit: 4 })).toEqual([
      "2026-01-01T08:00:00+00:00", "2026-01-02T08:00:00+00:00", "2026-01-03T08:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ dosage: wire(course, version), ...options, durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe(5);
    const strictCourse = freshExecutionInput(course), strictLoading = strictCourse.stages[0].administrations[0];
    strictLoading.amounts![0].range!.low = { value: 1, unit: "tab", comparator: ">" };
    strictLoading.limits![0].amount!.value = 2;
    const input = wire(strictCourse, version), before = JSON.stringify(input);
    expect(nextDueDoses(input, { ...options, limit: 4 })).toEqual([
      "2026-01-01T08:00:00+00:00", "2026-01-03T08:00:00+00:00", "2026-01-04T08:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 4, durationUnit: Unit.Day }).totalUnits).toBe(6);
    expect(JSON.stringify(input)).toBe(before);
  });

  it.each(versions)("keeps spaced administration and periodic mass caps in their authored units (%s)", version => {
    const value = dose(); value.amounts = [{ range: {
      low: { value: 500, unit: "mg" }, high: { value: 1500, unit: "mg" },
    } }];
    value.schedule!.recurrence = { frequency: 2, period: 1, periodUnit: Unit.Day, clocks: ["08:00:00", "20:00:00"] };
    value.limits = [
      { scope: "administration", amount: { value: 1, unit: "g " } },
      { scope: "period", amount: { value: 1.5, unit: "g " }, period: { value: 24, unit: "h" } },
    ];
    const input = wire(value, version), before = JSON.stringify(input);
    const result = calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: Unit.Day });
    expect(result).toMatchObject({ totalUnits: 3000, unit: "mg" });
    expect(result.explanation).not.toContain("could not be applied");
    expect(JSON.stringify(input)).toBe(before);
  });

  it.each(versions)("keeps counted delayed points eligible after an immediate predecessor (%s)", version => {
    const immediate = dose(2); immediate.schedule!.recurrence = { anchors: ["IMD"] };
    const delayed = dose(); delayed.schedule!.recurrence = { count: 1 }; delayed.delayMinutes = 720;
    const final = dose(3); final.schedule!.recurrence = { count: 1 }; final.delayMinutes = 60;
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [immediate] }, { administrations: [delayed] }, { administrations: [final] },
    ] };
    const input = wire(course, version), before = JSON.stringify(input);
    const query = { from: "2026-11-21T07:00:00Z", orderedAt: "2026-11-21T08:00:00Z", timeZone: "UTC", limit: 4 };
    expect(nextDueDoses(input, query)).toEqual([
      "2026-11-21T08:00:00+00:00", "2026-11-21T20:00:00+00:00", "2026-11-21T21:00:00+00:00",
    ]);
    expect(nextDueDoses(input, { ...query, from: "2026-11-22T00:00:00Z" })).toEqual([]);
    expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(6);
    expect(JSON.stringify(input)).toBe(before);
  });

  it.each(versions)("uses a single dated successor as the effective open-phase cutoff (%s)", version => {
    const loading = dose(); loading.schedule!.recurrence = {
      frequency: 1, period: 1, periodUnit: Unit.Day, clocks: ["22:00:00"], calendarWindow: { start: "2026-12-01" },
    };
    const maintenance = dose(2); maintenance.schedule!.recurrence = {
      frequency: 1, period: 1, periodUnit: Unit.Day, clocks: ["06:00:00"], calendarWindow: { start: "2026-12-02" },
    };
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [loading] }, { administrations: [maintenance] }] };
    const input = wire(course, version), before = JSON.stringify(input);
    const query = { orderedAt: "2026-12-01T12:00:00Z", from: "2026-11-21T08:00:00Z", timeZone: "UTC" };
    expect(nextDueDoses(input, { ...query, limit: 3 })).toEqual([
      "2026-12-01T22:00:00+00:00", "2026-12-02T06:00:00+00:00", "2026-12-03T06:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ dosage: input, ...query, from: "2026-12-01T00:00:00Z",
      durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe(5);
    expect(JSON.stringify(input)).toBe(before);
    expect(loading.schedule!.recurrence!.count).toBeUndefined();
    expect(loading.schedule!.recurrence!.calendarWindow!.end).toBeUndefined();
    // A real earlier endpoint remains the predecessor's endpoint; the
    // explicit successor still starts on its own date after the gap.
    loading.schedule!.recurrence!.calendarWindow!.end = "2026-12-01T22:00:00Z";
    expect(nextDueDoses(wire(course, version), { ...query, limit: 3 })).toEqual([
      "2026-12-01T22:00:00+00:00", "2026-12-02T06:00:00+00:00", "2026-12-03T06:00:00+00:00",
    ]);
    loading.schedule!.recurrence!.calendarWindow!.end = "2026-12-01T21:00:00Z";
    const earlier = wire(course, version), earlierBefore = JSON.stringify(earlier);
    expect(nextDueDoses(earlier, { ...query, limit: 3 })).toEqual([
      "2026-12-02T06:00:00+00:00", "2026-12-03T06:00:00+00:00", "2026-12-04T06:00:00+00:00",
    ]);
    expect(calculateTotalUnits({ dosage: earlier, ...query, from: "2026-12-01T00:00:00Z",
      durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe(4);
    expect(JSON.stringify(earlier)).toBe(earlierBefore);
  });

  it.each(versions)("intersects compatible spaced mass maxima without changing authored measurements (%s)", version => {
    for (const reverse of [false, true]) {
      const value = dose(500); value.amounts![0].quantity!.unit = "mg";
      value.limits = [{ scope: "lifetime", amount: { value: 1, unit: "g " } },
        { scope: "lifetime", amount: { value: 2000, unit: "mg" } }];
      if (reverse) value.limits.reverse();
      const authored = JSON.stringify(value);
      const authoredLimits = JSON.parse(JSON.stringify(value.limits)) as NonNullable<CanonicalAdministration["limits"]>;
      const input = wire(value, version), before = JSON.stringify(input);
      expect(JSON.stringify(value)).toBe(authored);
      const result = calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: Unit.Day });
      expect(result).toMatchObject({ totalUnits: 1000, unit: "mg" });
      expect(result.explanation).not.toContain("could not be applied");
      expect(JSON.stringify(input)).toBe(before);
      const projected = projectCanonicalCourse({ kind: "course", stages: [{ administrations: [value] }] });
      for (const exported of [projected.fhir, projected.fhirNext])
        expect(importCanonicalCourse(exported).stages[0].administrations[0].limits)
          .toEqual(expect.arrayContaining(authoredLimits.map(limit => expect.objectContaining(limit))));
      expect(JSON.stringify(value)).toBe(authored);
    }
  });

  it.each(versions)("repeats an omitted midnight displacement as civil days across the fall-back (%s)", version => {
    const member = dose(); member.schedule!.recurrence!.clocks = ["00:30:00"];
    for (const explicitZero of [false, true]) {
      const course: CanonicalCourse = { kind: "course", stages: [{
        start: { anchor: "treatment-day-start", ...(explicitZero ? { displacement: { value: 0, unit: "d" } } : {}) },
        end: { anchor: "treatment-day-start", displacement: { value: 1, unit: "d" } },
        count: 2, administrations: [member],
      }] };
      const input = wire(course, version), before = JSON.stringify(input);
      const query = { from: "2026-11-01T04:00:00Z", orderedAt: "2026-11-01T04:00:00Z", timeZone: "America/New_York" };
      expect(nextDueDoses(input, { ...query, limit: 5 })).toEqual([
        "2026-11-01T00:30:00-04:00", "2026-11-02T00:30:00-05:00",
      ]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe(2);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});
}


describe("phase-local supplied count ownership", () => {
  const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  const forms = (course: CanonicalCourse) => [course, fresh(courseToR5(course)),
    fresh(courseToR6(course)), fresh(toFhirR5Dosages(courseToR6(course)))];
  const infusion = (dated: boolean) => parsePublicSig("Infuse 100 mL over 2 hours" +
    (dated ? " starting 2026-11-22 at 08:00" : "") + ", then infuse 50 mL over 1 hour")
    .meta.canonical.course!;

  it.each([false, true])("preserves single-administration completion with an explicit zero count (%s)", dated => {
    const query = { orderedAt: dated ? "2026-11-22T00:00:00Z" : "2026-11-22T08:00:00Z",
      from: "2026-11-22T08:00:00Z", timeZone: "UTC", priorCount: 0, limit: 4 };
    for (const dosage of forms(infusion(dated))) {
      expect(nextDueDoses(dosage, query)).toEqual([
        "2026-11-22T08:00:00+00:00", "2026-11-22T10:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 150, unit: "mL" });
    }
  });

  it.each([{ dated: false, hour: "09" }, { dated: true, hour: "09" }, { dated: true, hour: "10" }])(
    "does not charge recorded loading use to a future infusion ($dated at $hour)", ({ dated, hour }) => {
    const query = { orderedAt: dated ? "2026-11-22T00:00:00Z" : "2026-11-22T08:00:00Z",
      from: "2026-11-22T" + hour + ":00:00Z", timeZone: "UTC", priorCount: 1,
      priorDoseTimes: ["2026-11-22T08:00:00Z"], limit: 4 };
    for (const dosage of forms(infusion(dated))) {
      expect(nextDueDoses(dosage, query)).toEqual(["2026-11-22T10:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 50, unit: "mL" });
    }
  });

  it.each([false, true])("keeps the future finite course's entire scalar or ranged allowance (%s)", ranged => {
    const note = { url: "urn:clinical:phase-history", valueString: "Retain the authored phase" };
    const amount = (value: number) => ranged
      ? { doseRange: { low: { value, unit: "tab" }, high: { value: value * 2, unit: "tab" } } }
      : { doseQuantity: { value, unit: "tab" } };
    const rows: FhirDosage[] = [1, 2].map(value => ({ sequence: value, extension: [note],
      doseAndRate: [amount(value)], timing: { repeat: { count: 2,
        frequency: 1, period: 1, periodUnit: Unit.Day, timeOfDay: ["09:00:00"] } } }));
    const course = importCanonicalCourse(fresh(rows));
    const query = { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-02T00:00:00Z",
      timeZone: "UTC", priorCount: 1, priorDoseTimes: ["2026-01-01T09:00:00Z"], limit: 5 };
    for (const options of [query, { from: query.from, timeZone: "UTC", priorCount: 1, limit: 5 }]) {
      for (const dosage of forms(course)) {
        expect(nextDueDoses(dosage, options)).toEqual([
          "2026-01-02T09:00:00+00:00", "2026-01-03T09:00:00+00:00", "2026-01-04T09:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage, ...options, durationValue: 4, durationUnit: Unit.Day }))
          .toMatchObject({ totalUnits: ranged ? 10 : 5, unit: "tab" });
      }
    }
    expect(courseToR5(course)[1].extension).toContainEqual(note);
  });
});


describe("authored immediate start and integer sequence execution", () => {
  it.each([true, false])("uses the authored start for an immediate dose with an earlier order (%s)", explicitOrder => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { count: 1, when: [EventTiming.Immediate],
        boundsPeriod: { start: "2026-12-05T08:00:00Z" } } } };
    const options = { from: "2026-12-05T00:00:00Z", timeZone: "UTC", limit: 3,
      ...(explicitOrder ? { orderedAt: "2026-12-04T00:00:00Z" } : {}) };
    for (const dosage of [row, [row], { step: [{ component: [row] }] }]) {
      expect(nextDueDoses(dosage, options)).toEqual(["2026-12-05T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(1);
    }
  });

  it("keeps single-row and array supply for an authored zero sequence", () => {
    const row: FhirDosage = { sequence: 0, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: Unit.Day, timeOfDay: ["09:00:00"] } } };
    const query = { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T00:00:00Z", timeZone: "UTC", limit: 1 };
    for (const dosage of [row, [row]]) {
      expect(nextDueDoses(dosage, query)).toEqual(["2026-01-01T09:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(1);
    }
    expect(row.sequence).toBe(0);
  });

  it.each([-2, 0, 1])("orders distinct integer sequences and keeps equal values concurrent (%s)", first => {
    const row = (sequence: number, value: number): FhirDosage => ({ sequence,
      doseAndRate: [{ doseQuantity: { value, unit: "tab" } }],
      timing: { repeat: { count: 1, frequency: 1, period: 1, periodUnit: Unit.Day, timeOfDay: ["09:00:00"] } } });
    const dosage = [row(first + 2, 4), row(first, 1), row(first, 2)];
    const query = { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T00:00:00Z", timeZone: "UTC", limit: 4 };
    expect(nextDueDoses(dosage, query)).toEqual([
      "2026-01-01T09:00:00+00:00", "2026-01-01T09:00:00+00:00", "2026-01-02T09:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage, ...query, durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe(7);
    expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(3);
    expect(calculateTotalUnits({ dosage, ...query, from: "2026-01-02T00:00:00Z",
      durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(4);
    expect(dosage.map(item => item.sequence)).toEqual([first + 2, first, first]);
  });
});


describe("ordinary recurrence and partial-event supply boundaries", () => {
  const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" };
  const forms = (course: CanonicalCourse) => [course, courseToR5(course), courseToR6(course)];
  const member = (): CanonicalAdministration => ({ kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }] });

  it("uses BID clocks when only an upper frequency bound is supplied", () => {
    for (const frequency of [undefined, 2]) {
      const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: {
        code: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "BID" }] },
        repeat: { ...(frequency === undefined ? {} : { frequency }), frequencyMax: 3, period: 1, periodUnit: Unit.Day }
      } };
      for (const input of [row, toDosageDetails([row]), importCanonicalCourse([row])]) {
        expect(nextDueDoses(input, { ...options, limit: 4 })).toEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
          "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
        ]);
        // Numerical supply retains the independent authored upper bound.
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(3);
      }
    }
  });

  it.each([true, false])("excludes impossible weekdays from a partial event window (clock=%s)", clock => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: {
      event: ["2026-11"], repeat: { dayOfWeek: [FhirDayOfWeek.Monday], ...(clock ? { timeOfDay: ["09:00:00"] } : {}) }
    } };
    for (const input of [row, toDosageDetails([row]), importCanonicalCourse([row])]) {
      const query = { dosage: input, orderedAt: "2026-11-01T00:00:00Z", timeZone: "UTC", durationValue: 2, durationUnit: Unit.Hour };
      expect(calculateTotalUnits({ ...query, from: "2026-11-01T08:00:00Z" }).totalUnits).toBe(0);
      expect(() => calculateTotalUnits({ ...query, from: "2026-11-02T08:00:00Z" })).toThrow(/month precision/);
    }
  });

  it("applies a counted cycle phase end to an event-only timing", () => {
    for (const days of [1, 7]) {
      const dose = member(); dose.schedule = { explicitEvents: ["2027-02"] };
      dose.limits = [{ scope: "period", amount: { value: 1, unit: "tab" }, period: { value: 1, unit: "d" } }];
      const course: CanonicalCourse = { kind: "course", cycleInterval: { value: 7, unit: "d" }, cycleCount: 1,
        stages: [{ end: { anchor: "treatment-start", displacement: { value: days, unit: "d" } }, administrations: [dose] }] };
      for (const input of forms(course)) {
        const query = { dosage: input, orderedAt: "2027-01-28T00:00:00Z", from: "2027-02-01T00:00:00Z",
          timeZone: "UTC", durationValue: 1, durationUnit: Unit.Day };
        if (days === 1) expect(calculateTotalUnits(query).totalUnits).toBe(0);
        else expect(() => calculateTotalUnits(query)).toThrow(/month precision/);
      }
    }
  });

  it("keeps zero as a ranged infusion lower bound with a fixed-duration control", () => {
    for (const variant of ["standard", "typed", "exact"] as const) {
      const dose = member(); dose.amounts = [{ rate: { value: 10, unit: "mL/h" } }];
      dose.schedule = { recurrence: { frequency: 2, period: 1, periodUnit: Unit.Day, clocks: ["08:00:00", "20:00:00"],
        ...(variant === "typed" ? { occurrenceDurationRange: { low: { value: 0, unit: "h" }, high: { value: 2, unit: "h" } } }
          : { occurrenceDuration: variant === "exact" ? 2 : 0, occurrenceDurationUnit: Unit.Hour,
            ...(variant === "standard" ? { occurrenceDurationMax: 2 } : {}) }) } };
      dose.limits = [{ scope: "period", amount: { value: 30, unit: "mL" }, period: { value: 24, unit: "h" } }];
      for (const input of forms({ kind: "course", stages: [{ administrations: [dose] }] }))
        // A 1-hour and a 2-hour infusion attain 30 mL; two fixed 2-hour doses cannot both fit the cap.
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: Unit.Day }).totalUnits)
          .toBe(variant === "exact" ? 20 : 30);
    }
  });
});


describe("configured clocks within elapsed frequency periods", () => {
  const options = { orderedAt: "2027-03-13T00:00:00-05:00", from: "2027-03-13T00:00:00-05:00",
    timeZone: "America/New_York", frequencyDefaults: { byFrequency: { "freq:2/per:24h": ["07:00", "18:00"] } } };

  it("uses configured first-cycle positions while retaining a 24-hour elapsed cycle", () => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 2, period: 24, periodUnit: Unit.Hour } } };
    for (const dosage of [row, toDosageDetails([row]), importCanonicalCourse([row])]) {
      expect(nextDueDoses(dosage, { ...options, limit: 4 })).toEqual([
        "2027-03-13T07:00:00-05:00", "2027-03-13T18:00:00-05:00",
        "2027-03-14T08:00:00-04:00", "2027-03-14T19:00:00-04:00"
      ]);
      expect(calculateTotalUnits({ dosage, ...options, from: "2027-03-14T07:30:00-04:00",
        durationValue: 1, durationUnit: Unit.Hour }).totalUnits).toBe(1);
      expect(nextDueDoses(dosage, { ...options, frequencyDefaults: undefined, limit: 2 })).toEqual([
        "2027-03-13T00:00:00-05:00", "2027-03-13T12:00:00-05:00"
      ]);
    }
  });

  it("uses the same configured grid for prior count, remaining due doses and supply", () => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { count: 3, frequency: 2, period: 24, periodUnit: Unit.Hour } } };
    for (const dosage of [row, toDosageDetails([row]), importCanonicalCourse([row])]) {
      const query = { ...options, from: "2027-03-13T13:00:00-05:00" };
      expect(nextDueDoses(dosage, { ...query, limit: 4 })).toEqual([
        "2027-03-13T18:00:00-05:00", "2027-03-14T08:00:00-04:00"
      ]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(2);
    }
  });
});


describe("untimed one-use allowances and supply explanations", () => {
  const versions = ["native", "R5", "R6"] as const;
  const wire = (course: CanonicalCourse, version: typeof versions[number]) =>
    version === "native" ? course : version === "R5" ? courseToR5(course) : courseToR6(course);
  const options = { orderedAt: "2027-01-01T08:00:00Z", from: "2027-01-01T08:00:00Z", timeZone: "UTC" };

  it.each(versions)("keeps one untimed PRN use available until actual consumption (%s)", version => {
    const member: CanonicalAdministration = { kind: "administration", asNeeded: true,
      amounts: [{ quantity: { value: 1, unit: "tab" } }], schedule: { recurrence: { count: 1 } } };
    const input = wire({ kind: "course", stages: [{ administrations: [member] }] }, version);
    const original = JSON.stringify(input);
    expect(nextDueDoses(input, { ...options, limit: 1 })).toEqual([]);
    const query = { ...options, dosage: input, from: "2027-01-01T12:00:00Z", durationValue: 1, durationUnit: Unit.Day };
    expect(calculateTotalUnits(query)).toMatchObject({ totalUnits: 1, quantityKind: "maximum" });
    expect(calculateTotalUnits({ ...query, priorDoseTimes: ["2027-01-01T09:00:00Z"] }).totalUnits).toBe(0);
    expect(calculateTotalUnits({ ...query, priorCount: 1 }).totalUnits).toBe(0);
    expect(JSON.stringify(input)).toBe(original);
    const scheduled = wire({ kind: "course", stages: [{ administrations: [{ ...member, asNeeded: false }] }] }, version);
    expect(nextDueDoses(scheduled, { ...options, limit: 1 })).toEqual(["2027-01-01T08:00:00+00:00"]);
    expect(calculateTotalUnits({ ...query, dosage: scheduled }).totalUnits).toBe(0);
  });

  it.each(versions)("uses the same supported unit normalization for course comparison and conversion (%s)", version => {
    const member = (value: number, unit: string): CanonicalAdministration => ({ kind: "administration",
      amounts: [{ quantity: { value, unit } }], schedule: { recurrence: { count: 1 } } });
    const input = wire({ kind: "course", stages: [{ administrations: [member(1, "g "), member(500, "mg")] }] }, version);
    const original = JSON.stringify(input);
    const query = { ...options, dosage: input, durationValue: 1, durationUnit: Unit.Day };
    expect(calculateTotalUnits(query)).toMatchObject({ totalUnits: 1.5, unit: "g " });
    expect(JSON.stringify(input)).toBe(original);
    const incompatible = wire({ kind: "course", stages: [{ administrations: [member(1, "g "), member(500, "mL")] }] }, version);
    expect(() => calculateTotalUnits({ ...query, dosage: incompatible }))
      .toThrow(expect.objectContaining({ code: "incompatible-dose-units" }));
  });

  it.each(versions)("qualifies a frequency maximum without claiming the inferred clocks supplied the total (%s)", version => {
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{ kind: "administration",
      amounts: [{ quantity: { value: 1, unit: "tab" } }], schedule: { recurrence: {
        frequency: 1, frequencyMax: 2, period: 1, periodUnit: Unit.Day, clocks: ["06:00:00"] } } }] }] };
    const input = wire(course, version), original = JSON.stringify(input);
    const query = { dosage: input, orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T06:00:00Z",
      timeZone: "UTC", durationValue: 1, durationUnit: Unit.Hour };
    const total = calculateTotalUnits(query);
    expect(total).toMatchObject({ totalUnits: 1, quantityKind: "maximum" });
    expect(total.explanation).toContain("frequency range was evaluated for maximum supply");
    expect(total.explanation).not.toContain("upper bound of the prescribed frequency range was used");
    expect(calculateTotalUnits({ ...query, from: query.orderedAt, durationUnit: Unit.Day }).totalUnits).toBe(2);
    expect(JSON.stringify(input)).toBe(original);
  });
});


describe("standard and typed infusion-duration successor uncertainty", () => {
  it.each(["native", "R5", "R6"] as const)("uses one completion rule while preserving determinate windows (%s)", version => {
    for (const variant of ["standard", "typed", "exact"] as const) {
      const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{ kind: "administration",
        amounts: [{ rate: { value: 10, unit: "mL/h" } }], schedule: { recurrence: { count: 1, clocks: ["09:00:00"],
          ...(variant === "typed" ? { occurrenceDurationRange: { low: { value: 1, unit: "h" }, high: { value: 2, unit: "h" } } }
            : { occurrenceDuration: 1, occurrenceDurationUnit: Unit.Hour,
              ...(variant === "standard" ? { occurrenceDurationMax: 2 } : {}) }) } } }] },
        { administrations: [{ kind: "administration", amounts: [{ quantity: { value: 100, unit: "mL" } }],
          schedule: { recurrence: { count: 1, clocks: ["10:30:00"] } } }] }] };
      const input = version === "native" ? course : version === "R5" ? courseToR5(course) : courseToR6(course);
      const original = JSON.stringify(input);
      const query = { dosage: input, orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T09:00:00Z",
        timeZone: "UTC", durationValue: 3, durationUnit: Unit.Hour };
      expect(calculateTotalUnits({ ...query, durationValue: 1.5 }).totalUnits).toBe(variant === "exact" ? 10 : 20);
      if (variant === "exact") {
        expect(calculateTotalUnits(query).totalUnits).toBe(110);
        expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
          "2027-01-01T09:00:00+00:00", "2027-01-01T10:30:00+00:00"
        ]);
      } else expect(() => calculateTotalUnits(query)).toThrow(expect.objectContaining({ code: "course-duration-unresolved" }));
      expect(JSON.stringify(input)).toBe(original);
    }
  });
});


describe("shared current cadence, phase and quantity owners", () => {
  const origin = "2026-01-01T00:00:00Z";
  const query = { orderedAt: origin, from: origin, timeZone: "UTC", limit: 3 };
  const ucum = "http://unitsofmeasure.org";
  const gts = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
  const member = (recurrence: NonNullable<CanonicalAdministration["schedule"]>["recurrence"]): CanonicalAdministration => ({
    kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }], schedule: { recurrence },
  });
  const course = (administration: CanonicalAdministration): CanonicalCourse => ({
    kind: "course", stages: [{ administrations: [administration] }],
  });
  const views = (native: CanonicalCourse) => {
    const wire = projectCanonicalCourse(native);
    return [native, wire.fhir, wire.fhirNext];
  };
  const supply = (dosage: Parameters<typeof nextDueDoses>[0], extra = {}) => calculateTotalUnits({
    dosage, ...query, durationValue: 1, durationUnit: Unit.Day, ...extra,
  });

  it("keeps the elapsed hourly code inside a period range at its authored clock", () => {
    const administration = member({ frequency: 1, period: 4, periodMax: 7,
      periodUnit: Unit.Hour, clocks: ["08:00:00"] });
    administration.schedule!.code = { coding: [{ system: gts, code: "Q4H" }] };
    for (const input of views(course(administration))) {
      const before = JSON.stringify(input);
      expect(nextDueDoses(input, query)).toEqual([
        "2026-01-01T08:00:00+00:00", "2026-01-01T12:00:00+00:00", "2026-01-01T16:00:00+00:00",
      ]);
      expect(supply(input).totalUnits).toBe(4);
      expect(JSON.stringify(input)).toBe(before);
    }
    const daily = member({ frequency: 1, frequencyMax: 3, period: 1, periodUnit: Unit.Day });
    daily.schedule!.code = { coding: [{ system: gts, code: "BID" }] };
    expect(nextDueDoses(daily, { ...query, limit: 2 })).toEqual([
      "2026-01-01T08:00:00+00:00", "2026-01-01T20:00:00+00:00",
    ]);
  });

  it("previews a compatible aggregate hourly code with its elapsed spacing", () => {
    const administration = member({ frequency: 6, period: 1, periodUnit: Unit.Day });
    administration.schedule!.code = { coding: [{ system: gts, code: "Q4H" }] };
    for (const input of views(course(administration))) {
      const before = JSON.stringify(input);
      expect(formatSig(input, "short", { locale: "en", realizationMode: "normalized" })).toContain("Q4H");
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("every 4 hours");
      expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toContain("ทุก 4 ชั่วโมง");
      expect(nextDueDoses(input, query)).toEqual([
        "2026-01-01T00:00:00+00:00", "2026-01-01T04:00:00+00:00", "2026-01-01T08:00:00+00:00",
      ]);
      expect(JSON.stringify(input)).toBe(before);
    }
    const positioned = member({ frequency: 6, period: 1, periodUnit: Unit.Day,
      clocks: ["08:00:00", "10:00:00", "12:00:00", "14:00:00", "16:00:00", "18:00:00"] });
    positioned.schedule!.code = administration.schedule!.code;
    expect(nextDueDoses(positioned, query)).toEqual([
      "2026-01-01T08:00:00+00:00", "2026-01-01T10:00:00+00:00", "2026-01-01T12:00:00+00:00",
    ]);
    expect(formatSig(positioned, "long", { locale: "en" })).not.toContain("every 4 hours");
  });

  it("clips an elapsed undated predecessor without reordering authored starts", () => {
    const first = member({ frequency: 2, period: 1, periodUnit: Unit.Day, clocks: ["08:00:00", "20:00:00"] });
    first.amounts![0].quantity!.unit = "drop";
    const next = member({ frequency: 1, period: 1, periodUnit: Unit.Day, clocks: ["18:00:00"],
      calendarWindow: { start: "2026-12-05" } });
    next.amounts![0].quantity = { value: 2, unit: "drop" };
    const native: CanonicalCourse = { kind: "course", stages: [
      { administrations: [first] }, { administrations: [next] },
    ] };
    for (const input of views(native)) {
      const before = JSON.stringify(input);
      const early = { from: "2026-12-05T07:00:00Z", timeZone: "UTC", limit: 2 };
      expect(nextDueDoses(input, early)).toEqual(["2026-12-05T08:00:00+00:00", "2026-12-05T18:00:00+00:00"]);
      const late = { from: "2026-12-05T19:00:00Z", timeZone: "UTC", limit: 2 };
      expect(nextDueDoses(input, late)).toEqual(["2026-12-06T18:00:00+00:00", "2026-12-07T18:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...late, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(2);
      expect(JSON.stringify(input)).toBe(before);
    }
    const late = { from: "2026-12-05T19:00:00Z", timeZone: "UTC", limit: 1 };
    const repeated = { ...native, stages: [{ ...native.stages[0], count: 2 }, native.stages[1]] };
    expect(nextDueDoses(repeated, late)).toEqual(["2026-12-06T18:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: repeated, ...late, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(2);
    expect(nextDueDoses(course(first), late)).toEqual(["2026-12-05T20:00:00+00:00"]);
    const authored: CanonicalCourse = { ...native, stages: [
      { ...native.stages[0], start: { anchor: "treatment-start", displacement: { value: 1, unit: "d" } } },
      native.stages[1],
    ] };
    expect(() => nextDueDoses(authored, { ...query, orderedAt: "2026-12-05T00:00:00Z" }))
      .toThrow(expect.objectContaining({ code: "invalid-stage-order" }));
  });

  const endOnlyCourse = (): FhirR6DosageInstruction => ({
    renderedInstruction: "Take 1 tablet at 08:00 through 4 December 2026",
    extension: [{ url: "https://example.org/current-order-note", valueString: "Retain current source" }],
    step: [{ id: "ending-phase", component: [{ id: "daily-tablet",
      timing: { repeat: { frequency: 1, period: 1, periodUnit: Unit.Day, timeOfDay: ["08:00:00"],
        boundsPeriod: { end: "2026-12-04T23:59:59Z", _end: { id: "authored-end" } } } },
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab", extension: [
        { url: "https://example.org/quantity-note", valueString: "Retain tablet annotation" },
      ] } }],
    }] }],
  });

  it("retains an end-only daily dose before expiry and returns no remaining scalar supply after it", () => {
    const source = endOnlyCourse(), original = JSON.stringify(source);
    const native = importCanonicalCourse(source), projected = projectCanonicalCourse(native);
    expect(projected.fhirNext.renderedInstruction).toBe(source.renderedInstruction);
    expect(projected.fhirNext.extension).toEqual(expect.arrayContaining(source.extension!));
    const returned = projected.fhirNext.step![0].component![0];
    expect(returned.timing?.repeat?.boundsPeriod).toEqual(source.step![0].component![0].timing!.repeat!.boundsPeriod);
    expect(returned.doseAndRate?.[0].doseQuantity?.extension)
      .toEqual(source.step![0].component![0].doseAndRate![0].doseQuantity!.extension);
    for (const input of [native, projected.fhir[0], source]) {
      const before = JSON.stringify(input);
      const early = { from: "2026-12-04T07:00:00Z", timeZone: "UTC", limit: 3 };
      expect(nextDueDoses(input, early)).toEqual(["2026-12-04T08:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...early, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(1);
      const late = { from: "2026-12-05T07:00:00Z", timeZone: "UTC", limit: 3 };
      expect(nextDueDoses(input, late)).toEqual([]);
      expect(calculateTotalUnits({ dosage: input, ...late, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(0);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(source)).toBe(original);
  });

  it("keeps an expired end-only phase empty before a dated replacement without inventing its start", () => {
    const source = endOnlyCourse();
    source.renderedInstruction += "; then take 2 tablets daily at 08:00 from 5 December 2026";
    source.step!.push({ id: "dated-replacement", component: [{
      timing: { repeat: { frequency: 1, period: 1, periodUnit: Unit.Day, timeOfDay: ["08:00:00"],
        boundsPeriod: { start: "2026-12-05T00:00:00Z" } } },
      doseAndRate: [{ doseQuantity: { value: 2, unit: "tab" } }],
    }] });
    const original = JSON.stringify(source), native = importCanonicalCourse(source);
    for (const input of [native, projectCanonicalCourse(native).fhir, source]) {
      const before = JSON.stringify(input);
      const early = { from: "2026-12-04T07:00:00Z", timeZone: "UTC", limit: 3 };
      expect(nextDueDoses(input, early)).toEqual([
        "2026-12-04T08:00:00+00:00", "2026-12-05T08:00:00+00:00", "2026-12-06T08:00:00+00:00",
      ]);
      expect(calculateTotalUnits({ dosage: input, ...early, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(1);
      const late = { from: "2026-12-05T07:00:00Z", timeZone: "UTC", limit: 3 };
      expect(nextDueDoses(input, late)).toEqual([
        "2026-12-05T08:00:00+00:00", "2026-12-06T08:00:00+00:00", "2026-12-07T08:00:00+00:00",
      ]);
      expect(calculateTotalUnits({ dosage: input, ...late, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(2);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(source)).toBe(original);
  });

  it("keeps an unknown step count active instead of assuming one repetition", () => {
    const first = member({ frequency: 1, period: 1, periodUnit: Unit.Day, clocks: ["08:00:00"] });
    const next = member({ frequency: 1, period: 1, periodUnit: Unit.Day, clocks: ["08:00:00"] });
    next.amounts![0].quantity!.value = 2;
    const ordinary: CanonicalCourse = { kind: "course", stages: [
      { administrations: [first], end: { anchor: "treatment-start", displacement: { value: 1, unit: "d" } } },
      { administrations: [next] },
    ] };
    const unknown: FhirR6DosageInstruction = projectCanonicalCourse(ordinary).fhirNext;
    unknown.step![0]._count = { id: "phase-repetitions", extension: [
      { url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" },
      { url: "https://example.org/current-count-note", valueString: "retain annotation" },
    ] };
    const native = importCanonicalCourse(unknown);
    expect(native.stages[0].countUnresolved).toBe(true);
    const projected = projectCanonicalCourse(native);
    expect(projected.fhirNext.step![0]._count).toEqual(unknown.step![0]._count);
    for (const input of [native, projected.fhir, unknown]) {
      const before = JSON.stringify(input);
      expect(() => nextDueDoses(input, query)).toThrow(expect.objectContaining({ code: "step-repeat-unresolved" }));
      expect(() => supply(input, { durationValue: 3 })).toThrow(expect.objectContaining({ code: "step-repeat-unresolved" }));
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("Phase repetition count is unspecified");
      expect(JSON.stringify(input)).toBe(before);
    }
    const single: FhirR6DosageInstruction = { step: [{ ...unknown.step![0], end: undefined }] };
    const batch = fromFhir(single, { locale: "en", realizationMode: "normalized" });
    expect(formatParseBatch(batch, "long")).toContain("Phase repetition count is unspecified");
    expect(formatSig(toFhirR5Dosages(single)[0], "long", { locale: "en", realizationMode: "normalized" }))
      .toContain("Phase repetition count is unspecified");
    expect(supply(ordinary, { durationValue: 3 }).totalUnits).toBe(5);
    const twice = { ...ordinary, stages: [{ ...ordinary.stages[0], count: 2 }, ordinary.stages[1]] };
    expect(supply(twice, { durationValue: 3 }).totalUnits).toBe(4);
  });

  it("deduplicates a loading instant shared by inferred historical cadence", () => {
    const administration = member({ anchors: [EventTiming.Immediate], frequency: 2,
      period: 48, periodUnit: Unit.Hour, count: 2 });
    for (const input of views(course(administration))) {
      const before = JSON.stringify(input);
      const options = { ...query, from: "2026-01-02T00:00:00Z" };
      expect(nextDueDoses(input, options)).toEqual(["2026-01-02T00:00:00+00:00"]);
      expect(supply(input, options).totalUnits).toBe(1);
      expect(JSON.stringify(input)).toBe(before);
    }
    // A configured first recurrence at 08:00 is distinct from the 00:00 loading instant.
    expect(nextDueDoses(administration, { ...query, from: "2026-01-01T01:00:00Z", config: {
      frequencyDefaults: { byFrequency: { "freq:2/per:48h": ["08:00:00", "20:00:00"] } },
    } })).toEqual(["2026-01-01T08:00:00+00:00"]);
  });

  it("keeps a variable daily count inside its explicit clock window", () => {
    const administration = member({ frequency: 1, frequencyMax: 2, period: 1, periodUnit: Unit.Day,
      clockWindow: { start: "08:00:00", end: "10:00:00" } });
    for (const input of views(course(administration))) {
      const before = JSON.stringify(input);
      expect(nextDueDoses(input, query)).toEqual([
        "2026-01-01T08:00:00+00:00", "2026-01-01T09:00:00+00:00", "2026-01-02T08:00:00+00:00",
      ]);
      expect(supply(input).totalUnits).toBe(2);
      expect(supply(input, { from: "2026-01-01T19:30:00Z", durationValue: 1, durationUnit: Unit.Hour }).totalUnits).toBe(0);
      expect(JSON.stringify(input)).toBe(before);
    }
    const once = member({ frequency: 1, period: 1, periodUnit: Unit.Day,
      clockWindow: { start: "08:00:00", end: "10:00:00" } });
    expect(nextDueDoses(once, { ...query, limit: 2 })).toEqual([
      "2026-01-01T08:00:00+00:00", "2026-01-02T08:00:00+00:00",
    ]);
  });

  it("compares annotations on compound unit components without changing source units", () => {
    const administration = member({ frequency: 2, period: 1, periodUnit: Unit.Day, clocks: ["08:00:00", "20:00:00"] });
    administration.amounts = [{ range: {
      low: { value: 1, unit: "mg{drug}/kg", code: "mg{drug}/kg", system: ucum },
      high: { value: 2, unit: "mg/kg", code: "mg/kg", system: ucum },
    } }];
    administration.limits = [{ scope: "period", amount: { value: 3, unit: "mg/kg", code: "mg/kg", system: ucum },
      period: { value: 24, unit: "h" } }];
    expect(supply(administration)).toMatchObject({ totalUnits: 3, unit: "mg/kg", quantityKind: "maximum" });
    // Wire Range endpoints use one authored code; the cap keeps its distinct
    // unannotated code. Native mixed endpoints remain checked above.
    const wireMember: CanonicalAdministration = { ...administration, amounts: [{ range: {
      low: administration.amounts[0].range!.low,
      high: { ...administration.amounts[0].range!.low, value: 2 },
    } }] };
    for (const input of views(course(wireMember))) {
      const before = JSON.stringify(input);
      expect(supply(input)).toMatchObject({ totalUnits: 3, unit: "mg{drug}/kg", quantityKind: "maximum" });
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(administration.amounts[0].range!.low!.code).toBe("mg{drug}/kg");
  });

  it("omits a global cycle pause when an absolute event can lead its nominal cycle", () => {
    const source = (delayMinutes: number): CanonicalCourse => ({ kind: "course", cycleInterval: { value: 28, unit: "d" },
      stages: [{ end: { anchor: "treatment-start", displacement: { value: 27, unit: "d" } },
        administrations: [{ ...member(undefined), delayMinutes,
          schedule: { explicitEvents: ["2026-01-29T00:30:00Z"] } }] }],
    });
    for (const input of views(source(-60))) {
      const before = JSON.stringify(input);
      expect(nextDueDoses(input, { ...query, from: "2026-01-28T00:00:00Z", limit: 1 }))
        .toEqual(["2026-01-28T23:30:00+00:00"]);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).not.toMatch(/no (?:dose|medication)/i);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(formatSig(source(0), "long", { locale: "en", realizationMode: "normalized" })).toMatch(/no (?:dose|medication)/i);
  });
});


describe("current rolling limits and finite range capacity", () => {
  const ucum = "http://unitsofmeasure.org";
  const quantity = (value: number, code: string) => ({ value, code, system: ucum });
  const options = { orderedAt: "2026-11-01T00:00:00Z", from: "2026-11-01T00:00:00Z", timeZone: "UTC" };
  const member = (): CanonicalAdministration => ({ kind: "administration", amounts: [{ quantity: quantity(5, "mL") }],
    schedule: { recurrence: { frequency: 2, period: 1, periodUnit: Unit.Day,
      clocks: ["08:00:00", "20:00:00"], courseLength: quantity(1, "d") } } });
  const views = (administration: CanonicalAdministration) => {
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [administration] }] };
    return [course, JSON.parse(JSON.stringify(courseToR5(course))) as FhirDosage[],
      JSON.parse(JSON.stringify(courseToR6(course))) as FhirR6DosageInstruction];
  };

  it("uses the registered annotated strength unit without changing the dose or concentration", () => {
    const administration = member();
    administration.limits = [{ scope: "period", amount: quantity(100, "mg"), period: quantity(24, "h") }];
    for (const code of ["mg", "mg{amoxicillin}"]) {
      const context = { strengthRatio: { numerator: quantity(100, code), denominator: quantity(5, "mL") } };
      const originalContext = JSON.stringify(context);
      for (const dosage of views(administration)) {
        const original = JSON.stringify(dosage);
        expect(nextDueDoses(dosage, { ...options, context, limit: 4 })).toEqual(["2026-11-01T08:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage, ...options, context, durationValue: 1, durationUnit: Unit.Day }))
          .toMatchObject({ totalUnits: 5, unit: "mL" });
        expect(JSON.stringify(dosage)).toBe(original);
      }
      expect(JSON.stringify(context)).toBe(originalContext);
    }
  });

  it("retains an open rolling ceiling through ranged admission and maximum attainability", () => {
    const administration = member();
    administration.asNeeded = true;
    administration.amounts = [{ range: { low: quantity(1, "mL"), high: quantity(2, "mL") } }];
    for (const comparator of ["<", "<="] as const) {
      administration.limits = [{ scope: "period", amount: { ...quantity(2, "mL"), comparator }, period: quantity(24, "h") }];
      for (const dosage of views(administration)) {
        const original = JSON.stringify(dosage);
        expect(nextDueDoses(dosage, { ...options, limit: 4 })).toEqual(comparator === "<"
          ? ["2026-11-01T08:00:00+00:00"]
          : ["2026-11-01T08:00:00+00:00", "2026-11-01T20:00:00+00:00"]);
        const supply = () => calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: Unit.Day });
        if (comparator === "<") expect(supply).toThrowError(expect.objectContaining({ code: "ranged-capacity-open-maximum" }));
        else expect(supply()).toMatchObject({ totalUnits: 2, unit: "mL", quantityKind: "maximum" });
        expect(JSON.stringify(dosage)).toBe(original);
      }
    }
    // An independent closed allowance inside the open bound is attainable.
    administration.limits = [
      { scope: "period", amount: { ...quantity(2, "mL"), comparator: "<" }, period: quantity(24, "h") },
      { scope: "lifetime", amount: quantity(1.5, "mL") },
    ];
    for (const dosage of views(administration))
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 1.5, unit: "mL", quantityKind: "maximum" });
    // Untimed capacity uses the same open constraint and creates no due clock.
    administration.schedule = { recurrence: { occurrenceCap: { max: 2, period: 1, periodUnit: Unit.Day } } };
    administration.limits = administration.limits.slice(0, 1);
    for (const dosage of views(administration)) {
      expect(nextDueDoses(dosage, { ...options, limit: 4 })).toEqual([]);
      expect(() => calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: Unit.Day }))
        .toThrowError(expect.objectContaining({ code: "ranged-capacity-open-maximum" }));
    }
  });

  it("resolves upper-only BID at its licensed clocks before counting a partial day", () => {
    for (const frequency of [undefined, 0, 2]) {
      const administration = member();
      administration.amounts = [{ quantity: { value: 1, unit: "tab" } }];
      administration.schedule = { code: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "BID" }] },
        recurrence: { ...(frequency === undefined ? {} : { frequency }), frequencyMax: 2, period: 1, periodUnit: Unit.Day } };
      for (const dosage of views(administration)) {
        const original = JSON.stringify(dosage);
        expect(nextDueDoses(dosage, { ...options, limit: 2 })).toEqual([
          "2026-11-01T08:00:00+00:00", "2026-11-01T20:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: Unit.Hour }).totalUnits).toBe(0);
        expect(calculateTotalUnits({ dosage, ...options, from: "2026-11-01T08:00:00Z", durationValue: 1,
          durationUnit: Unit.Hour }).totalUnits).toBe(1);
        expect(JSON.stringify(dosage)).toBe(original);
      }
    }
  });

  it("excludes all possible partial dates before deciding whether supply needs a resolved event", () => {
    const administration = member();
    administration.amounts = [{ quantity: { value: 1, unit: "tab" } }];
    administration.schedule = { explicitEvents: ["2026-11"], recurrence: { clocks: ["09:00:00"] } };
    administration.excludedDates = ["2026-11-30"];
    for (const dosage of views(administration)) {
      const original = JSON.stringify(dosage);
      expect(calculateTotalUnits({ dosage, from: "2026-11-30T00:00:00Z", timeZone: "UTC", durationValue: 1,
        durationUnit: Unit.Day }).totalUnits).toBe(0);
      expect(nextDueDoses(dosage, { from: "2026-11-30T00:00:00Z", timeZone: "UTC", limit: 2 })).toEqual([]);
      expect(() => calculateTotalUnits({ dosage, from: "2026-11-29T00:00:00Z", timeZone: "UTC", durationValue: 1,
        durationUnit: Unit.Day })).toThrowError(expect.objectContaining({ code: "timing-required" }));
      expect(JSON.stringify(dosage)).toBe(original);
    }
  });

  it("attains a lifetime amount with smaller complete doses across distinct untimed days", () => {
    const administration = member();
    administration.asNeeded = true;
    administration.amounts = [{ range: { low: quantity(2, "mL"), high: quantity(3, "mL") } }];
    administration.schedule = { recurrence: { occurrenceCap: { max: 1, period: 1, periodUnit: Unit.Day } } };
    administration.limits = [{ scope: "lifetime", amount: quantity(4, "mL") }];
    for (const dosage of views(administration)) {
      const original = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, { ...options, limit: 3 })).toEqual([]);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 3, unit: "mL", quantityKind: "maximum" });
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 2, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 4, unit: "mL", quantityKind: "maximum" });
      expect(JSON.stringify(dosage)).toBe(original);
    }
  });
});


describe("elapsed occurrence ceilings share the rolling count ledger", () => {
  const options = { orderedAt: "2026-12-01T18:00:00Z", from: "2026-12-01T18:00:00Z", timeZone: "UTC" };
  const expected = ["2026-12-01T18:00:00+00:00", "2026-12-02T00:00:00+00:00",
    "2026-12-02T18:00:00+00:00", "2026-12-03T00:00:00+00:00"];
  const member = (): CanonicalAdministration => ({ kind: "administration", asNeeded: true,
    amounts: [{ range: { low: { value: 2, unit: "mL" }, high: { value: 3, unit: "mL" } } }],
    schedule: { recurrence: { period: 6, periodUnit: Unit.Hour,
      occurrenceCap: { max: 2, period: 24, periodUnit: Unit.Hour } } } });
  const course = (administration: CanonicalAdministration): CanonicalCourse =>
    ({ kind: "course", stages: [{ administrations: [administration] }] });

  it.each([[24, Unit.Hour], [1440, Unit.Minute]] as const)(
    "keeps elapsed occurrence counts separate from ranged medication quantities (%s %s)", (period, periodUnit) => {
      const administration = member();
      administration.schedule!.recurrence!.occurrenceCap = { max: 2, period, periodUnit };
      administration.limits = [{ scope: "period", amount: { value: 5, unit: "mL" }, period: { value: 24, unit: "h" } }];
      const dosage = course(administration), before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, { ...options, limit: 4 })).toEqual(expected);
      for (const [hours, amount] of [[24, 5], [48, 10]] as const)
        expect(calculateTotalUnits({ dosage, ...options, durationValue: hours, durationUnit: Unit.Hour }))
          .toMatchObject({ totalUnits: amount, unit: "mL", quantityKind: "maximum" });
      expect(JSON.stringify(dosage)).toBe(before);
    });

  it("uses elapsed untimed count capacity without creating doses or midnight resets", () => {
    const administration = member();
    administration.schedule = { recurrence: { occurrenceCap: { max: 2, period: 24, periodUnit: Unit.Hour } } };
    administration.limits = [{ scope: "period", amount: { value: 5, unit: "mL" }, period: { value: 24, unit: "h" } }];
    const dosage = course(administration), before = JSON.stringify(dosage);
    expect(nextDueDoses(dosage, { ...options, limit: 4 })).toEqual([]);
    expect(calculateTotalUnits({ dosage, ...options, durationValue: 24, durationUnit: Unit.Hour }))
      .toMatchObject({ totalUnits: 5, unit: "mL", quantityKind: "maximum" });
    expect(calculateTotalUnits({ dosage, ...options, durationValue: 48, durationUnit: Unit.Hour }))
      .toMatchObject({ totalUnits: 10, unit: "mL", quantityKind: "maximum" });
    expect(JSON.stringify(dosage)).toBe(before);
  });

  it("counts a bilateral administration once while its quantity includes both eyes", () => {
    const administration = member();
    administration.amounts = [{ range: { low: { value: 1, unit: "drop" }, high: { value: 2, unit: "drop" } } }];
    administration.targetCount = 2;
    administration.target = { text: "both eyes", coding: [{ system: "http://snomed.info/sct", code: "40638003" }] };
    administration.limits = [{ scope: "period", amount: { value: 6, unit: "drop" }, period: { value: 24, unit: "h" } }];
    const dosage = course(administration), before = JSON.stringify(dosage);
    expect(nextDueDoses(dosage, { ...options, limit: 4 })).toEqual(expected);
    expect(calculateTotalUnits({ dosage, ...options, durationValue: 24, durationUnit: Unit.Hour }))
      .toMatchObject({ totalUnits: 6, unit: "drop", quantityKind: "maximum" });
    expect(JSON.stringify(dosage)).toBe(before);
  });

  it("retains the elapsed allowance across repeated phase boundaries and actual-dose history", () => {
    const administration = member();
    administration.amounts = [{ quantity: { value: 1, unit: "tab" } }];
    administration.asNeeded = undefined;
    administration.schedule!.recurrence!.courseLength = { value: 12, unit: "h" };
    const dosage: CanonicalCourse = { ...course(administration), cycleInterval: { value: 12, unit: "h" }, cycleCount: 4 };
    const before = JSON.stringify(dosage);
    expect(nextDueDoses(dosage, { ...options, limit: 4 })).toEqual(expected);
    expect(calculateTotalUnits({ dosage, ...options, durationValue: 48, durationUnit: Unit.Hour }).totalUnits).toBe(4);
    const history = { ...options, from: "2026-12-02T06:00:00Z",
      priorDoseTimes: ["2026-12-01T18:00:00Z", "2026-12-02T00:00:00Z"] };
    expect(nextDueDoses(dosage, { ...history, limit: 2 })).toEqual(expected.slice(2));
    expect(calculateTotalUnits({ dosage, ...history, durationValue: 24, durationUnit: Unit.Hour }).totalUnits).toBe(2);
    expect(JSON.stringify(dosage)).toBe(before);
  });
});


describe("shared accepted counts across partitioned clock members", () => {
  const options = { orderedAt: "2026-11-29T18:00:00Z", from: "2026-11-29T18:00:00Z", timeZone: "UTC" };
  const dates = ["2026-11-29T20:00:00+00:00", "2026-11-30T20:00:00+00:00",
    "2026-12-01T08:00:00+00:00", "2026-12-01T20:00:00+00:00"];
  const course = (): CanonicalCourse => ({ kind: "course", stages: [{ administrations: [
    { kind: "administration", sourceMember: 0, text: "1 tablet at 08:00 except Mondays",
      amounts: [{ quantity: { value: 1, unit: "tab" } }], excludedWeekdays: [FhirDayOfWeek.Monday],
      schedule: { recurrence: { clocks: ["08:00:00"], sharedCount: { groupId: "authored-course", count: 4 } } } },
    { kind: "administration", sourceMember: 1, text: "1 tablet at 20:00",
      amounts: [{ quantity: { value: 1, unit: "tab" } }],
      schedule: { recurrence: { clocks: ["20:00:00"], sharedCount: { groupId: "authored-course", count: 4 } } } },
  ] }] });

  it("admits one morning and three evening doses rather than reserving two per clock", () => {
    const native = course();
    for (const dosage of [native, courseToR5(native), courseToR6(native)]) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, { ...options, limit: 5 })).toEqual(dates);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 7, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
      const late = { ...options, from: "2026-12-01T00:00:00Z" };
      expect(nextDueDoses(dosage, { ...late, limit: 5 })).toEqual(dates.slice(2));
      expect(calculateTotalUnits({ dosage, ...late, durationValue: 7, durationUnit: Unit.Day }).totalUnits).toBe(2);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it("spends one actual administration once across both member streams", () => {
    const dosage = course(), before = JSON.stringify(dosage);
    const late = { ...options, from: "2026-12-01T00:00:00Z" };
    const remaining = [...dates.slice(2), "2026-12-02T08:00:00+00:00"];
    for (const history of [{ priorDoseTimes: ["2026-11-30T22:00:00Z"] }, { priorCount: 1 },
      { priorCount: 1, priorDoseTimes: ["2026-11-30T22:00:00Z"] }]) {
      expect(nextDueDoses(dosage, { ...late, ...history, limit: 5 })).toEqual(remaining);
      expect(calculateTotalUnits({ dosage, ...late, ...history, durationValue: 7, durationUnit: Unit.Day }).totalUnits).toBe(3);
    }
    expect(JSON.stringify(dosage)).toBe(before);
  });

  it("retains dated rolling use when its total count is supplied independently", () => {
    const native = course();
    for (const member of native.stages[0].administrations)
      member.limits = [{ scope: "period", amount: { value: 1, unit: "tab" }, period: { value: 24, unit: "h" } }];
    const query = { ...options, from: "2026-12-01T00:00:00Z", priorCount: 1,
      priorDoseTimes: ["2026-11-30T22:00:00Z"] };
    for (const dosage of [native, courseToR5(native), courseToR6(native)]) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, { ...query, limit: 5 })).toEqual([
        "2026-12-02T08:00:00+00:00", "2026-12-03T08:00:00+00:00", "2026-12-04T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: Unit.Day }).totalUnits).toBe(3);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it("keeps both clock streams advancing after a coincident recorded administration", () => {
    const native = course();
    const query = { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-02T00:00:00Z", timeZone: "UTC",
      priorDoseTimes: ["2026-01-01T20:00:00Z"] };
    for (const dosage of [native, courseToR5(native), courseToR6(native)]) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, { ...query, limit: 5 })).toEqual([
        "2026-01-02T08:00:00+00:00", "2026-01-02T20:00:00+00:00", "2026-01-03T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: Unit.Day }).totalUnits).toBe(3);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it("uses a supplied prior count for one identifiable exact-count cycle", () => {
    const native: CanonicalCourse = { kind: "course", cycleInterval: { value: 7, unit: "d" }, cycleCount: 1,
      stages: [{ administrations: [{ kind: "administration", asNeeded: true,
        amounts: [{ quantity: { value: 1, unit: "tab" } }],
        schedule: { recurrence: { clocks: ["09:00:00"], count: 2 } },
        limits: [{ scope: "period", amount: { value: 2, unit: "tab" }, period: { value: 24, unit: "h" } }]
      }] }] };
    const query = { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-02T00:00:00Z", timeZone: "UTC", priorCount: 1 };
    for (const dosage of [native, courseToR5(native), courseToR6(native)]) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, { ...query, limit: 3 })).toEqual(["2026-01-02T09:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: Unit.Day }).totalUnits).toBe(1);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it("applies the shared allowance to ranged amounts and upper count allowances", () => {
    const dosage = course();
    for (const member of dosage.stages[0].administrations) {
      member.amounts = [{ range: { low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } } }];
      member.schedule!.recurrence!.sharedCount = { groupId: "authored-course", countMax: 4 };
    }
    const before = JSON.stringify(dosage);
    expect(nextDueDoses(dosage, { ...options, limit: 5 })).toEqual(dates);
    expect(calculateTotalUnits({ dosage, ...options, durationValue: 7, durationUnit: Unit.Day }))
      .toMatchObject({ totalUnits: 8, unit: "tab", quantityKind: "maximum" });
    expect(JSON.stringify(dosage)).toBe(before);
    for (const member of dosage.stages[0].administrations) member.amounts = [{ quantity: { value: 1, unit: "tab" } }];
    expect(calculateTotalUnits({ dosage, ...options, durationValue: 7, durationUnit: Unit.Day }))
      .toMatchObject({ totalUnits: 4, quantityKind: "maximum", explanation: expect.stringContaining("upper count bound") });
  });

  it.each([
    { label: "binding rolling maximum", high: 2, cap: 2, lifetime: undefined, oneDay: 2, twoDays: 4 },
    { label: "nonbinding rolling maximum", high: 2, cap: 4, lifetime: undefined, oneDay: 4, twoDays: 4 },
    { label: "already maximal fixed range", high: 1, cap: 2, lifetime: undefined, oneDay: 2, twoDays: 2 },
    { label: "binding lifetime maximum", high: 2, cap: 2, lifetime: 3, oneDay: 2, twoDays: 3 },
  ])("keeps later ranged opportunities only while $label can improve supply", ({ high, cap, lifetime, oneDay, twoDays }) => {
    const native: CanonicalCourse = { kind: "course", stages: [{ administrations: ["08:00:00", "20:00:00"].map(
      (clock, sourceMember) => ({ kind: "administration", sourceMember,
        text: `1–${high} mL at ${clock}; at most two uses total`,
        amounts: [{ range: { low: { value: 1, unit: "mL" }, high: { value: high, unit: "mL" } } }],
        schedule: { recurrence: { clocks: [clock], sharedCount: { groupId: "two-use-range", countMax: 2 } } },
        limits: [{ scope: "period", amount: { value: cap, unit: "mL" }, period: { value: 24, unit: "h" } },
          ...(lifetime === undefined ? [] : [{ scope: "lifetime" as const, amount: { value: lifetime, unit: "mL" } }])],
      })) }] };
    const query = { orderedAt: "2026-11-23T00:00:00Z", from: "2026-11-23T00:00:00Z", timeZone: "UTC" };
    const forms = [native, courseToR5(native), courseToR6(native)];
    const snapshots = forms.map(dosage => JSON.stringify(dosage));
    forms.forEach((dosage, index) => {
      // Due clocks admit the first two low-end doses. Maximum supply may instead
      // choose 2 mL on each morning, when the preceding 24-hour use has expired.
      expect(nextDueDoses(dosage, { ...query, limit: 5 })).toEqual([
        "2026-11-23T08:00:00+00:00", "2026-11-23T20:00:00+00:00",
      ]);
      const day = calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: Unit.Day });
      const both = calculateTotalUnits({ dosage, ...query, durationValue: 2, durationUnit: Unit.Day });
      expect(day).toMatchObject({ totalUnits: oneDay, unit: "mL", quantityKind: "maximum" });
      expect(both).toMatchObject({ totalUnits: twoDays, unit: "mL", quantityKind: "maximum" });
      if (high === 2 && cap === 2 && lifetime === undefined)
        expect(calculateTotalUnits({ dosage, ...query, durationValue: 30, durationUnit: Unit.Day }))
          .toMatchObject({ totalUnits: 4, unit: "mL", quantityKind: "maximum" });
      expect(day.explanation).toContain("largest admissible amount within the prescribed dose range");
      expect(both.explanation).toContain("largest admissible amount within the prescribed dose range");
      expect(JSON.stringify(dosage)).toBe(snapshots[index]);
    });
  });

  it("starts a successor after the shared exact count completes", () => {
    const native = course();
    native.stages.push({ administrations: [{ kind: "administration", amounts: [{ quantity: { value: 2, unit: "tab" } }],
      schedule: { recurrence: { clocks: ["12:00:00"], count: 1 } } }] });
    for (const dosage of [native, courseToR5(native), courseToR6(native)]) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, { ...options, limit: 6 })).toEqual([...dates, "2026-12-02T12:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 7, durationUnit: Unit.Day }).totalUnits).toBe(6);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it("renews the shared total at the next authored course cycle", () => {
    const dosage = course();
    dosage.cycleInterval = { value: 7, unit: "d" };
    dosage.cycleCount = 2;
    const before = JSON.stringify(dosage);
    expect(nextDueDoses(dosage, { ...options, limit: 9 })).toEqual([...dates,
      "2026-12-06T20:00:00+00:00", "2026-12-07T20:00:00+00:00",
      "2026-12-08T08:00:00+00:00", "2026-12-08T20:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage, ...options, durationValue: 14, durationUnit: Unit.Day }).totalUnits).toBe(8);
    expect(JSON.stringify(dosage)).toBe(before);
  });
});


describe("conditional shared-course opportunity admission", () => {
  const options = { orderedAt: "2026-11-23T00:00:00Z", from: "2026-11-23T00:00:00Z", timeZone: "UTC" };
  const guard: MedicationCondition = { kind: "not", condition: {
    kind: "measurement", name: "systolicBloodPressure", operation: "lt", value: 90,
    unit: "mmHg", text: "systolic BP is below 90",
  } };
  const course = (): CanonicalCourse => ({ kind: "course", stages: [{ administrations: [
    { kind: "administration", sourceMember: 0, predicate: guard,
      amounts: [{ quantity: { value: 1, unit: "tab" } }],
      schedule: { recurrence: { clocks: ["08:00:00"], sharedCount: { groupId: "conditional-course", count: 4 } } } },
    { kind: "administration", sourceMember: 1,
      amounts: [{ quantity: { value: 1, unit: "tab" } }],
      schedule: { recurrence: { clocks: ["20:00:00"], sharedCount: { groupId: "conditional-course", count: 4 } } } },
  ] }] });
  const evenings = ["2026-11-23T20:00:00+00:00", "2026-11-24T20:00:00+00:00",
    "2026-11-25T20:00:00+00:00", "2026-11-26T20:00:00+00:00"];
  const mornings = evenings.map(at => at.replace("T20:", "T08:"));

  it("evaluates only the morning opportunities inside the shared count or requested supply window", () => {
    const native = course();
    for (const dosage of [native, courseToR5(native), courseToR6(native)]) {
      const before = JSON.stringify(dosage);
      let observed: string[] = [];
      const evaluateCondition = (condition: MedicationCondition, at: string) => {
        expect(condition).toEqual(guard);
        observed.push(at);
        return false;
      };
      expect(nextDueDoses(dosage, { ...options, evaluateCondition, limit: 5 })).toEqual(evenings);
      expect(observed).toEqual(mornings);
      observed = [];
      expect(calculateTotalUnits({ dosage, ...options, evaluateCondition, durationValue: 2, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(observed).toEqual(mornings.slice(0, 2));
      observed = [];
      expect(calculateTotalUnits({ dosage, ...options, evaluateCondition, durationValue: 7, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 4, unit: "tab" });
      expect(observed).toEqual(mornings);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it("evaluates a changing condition at the displaced administration time", () => {
    const dosage = course(), observed: string[] = [];
    dosage.stages[0].administrations[0].delayMinutes = 60;
    const before = JSON.stringify(dosage);
    const evaluateCondition = (_condition: MedicationCondition, at: string) => {
      observed.push(at);
      return Date.parse(at) >= Date.parse("2026-11-24T00:00:00Z");
    };
    expect(nextDueDoses(dosage, { ...options, evaluateCondition, limit: 5 })).toEqual([
      evenings[0], "2026-11-24T09:00:00+00:00", evenings[1], "2026-11-25T09:00:00+00:00",
    ]);
    expect(observed).toEqual(["2026-11-23T09:00:00+00:00", "2026-11-24T09:00:00+00:00", "2026-11-25T09:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage, ...options, evaluateCondition, durationValue: 2, durationUnit: Unit.Day }).totalUnits).toBe(3);
    expect(JSON.stringify(dosage)).toBe(before);
  });

  it("retains recorded accepted use without reevaluating it through the present condition", () => {
    const dosage = course(), observed: string[] = [], before = JSON.stringify(dosage);
    const evaluateCondition = (_condition: MedicationCondition, at: string) => { observed.push(at); return false; };
    const history = { ...options, from: "2026-11-24T00:00:00Z", priorDoseTimes: ["2026-11-23T08:00:00Z"], evaluateCondition };
    expect(nextDueDoses(dosage, { ...history, limit: 5 })).toEqual(evenings.slice(1));
    expect(observed).toEqual(mornings.slice(1));
    expect(calculateTotalUnits({ dosage, ...history, durationValue: 7, durationUnit: Unit.Day }).totalUnits).toBe(3);
    expect(JSON.stringify(dosage)).toBe(before);
  });

  it("finishes a bounded search without inventing completion when all members are withheld", () => {
    const dosage = course();
    dosage.stages[0].administrations[1].predicate = guard;
    dosage.stages.push({ administrations: [{ kind: "administration", amounts: [{ quantity: { value: 2, unit: "tab" } }],
      schedule: { recurrence: { clocks: ["12:00:00"], count: 1 } } }] });
    const before = JSON.stringify(dosage), evaluateCondition = () => false;
    expect(nextDueDoses(dosage, { ...options, evaluateCondition, limit: 5 })).toEqual([]);
    expect(calculateTotalUnits({ dosage, ...options, evaluateCondition, durationValue: 2, durationUnit: Unit.Day }).totalUnits).toBe(0);
    expect(JSON.stringify(dosage)).toBe(before);
  });
});


describe("review814 current finite allowances and supplied cadence endpoints", () => {
  const query = { orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T00:00:00Z", timeZone: "UTC" };
  const course = (administration: CanonicalAdministration): CanonicalCourse => ({ kind: "course", stages: [{ administrations: [administration] }] });
  const member = (recurrence: NonNullable<NonNullable<CanonicalAdministration["schedule"]>["recurrence"]>, value = 1): CanonicalAdministration => ({
    kind: "administration", text: "Retain this current administration", amounts: [{ quantity: { value, unit: "tab" } }], schedule: { recurrence }
  });
  const forms = (native: CanonicalCourse) => [native, courseToR5(native), courseToR6(native)];

  it.each([false, true])("uses only an exact one-use count as an order-time instruction (exact=%s)", exact => {
    const repeat = exact ? { count: 1 } : { countMax: 1 };
    const native = course(member(repeat));
    for (const dosage of forms(native)) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, { ...query, limit: 3 })).toEqual(exact ? ["2026-01-01T00:00:00+00:00"] : []);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 3, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 1, unit: "tab", quantityKind: exact ? "scheduled" : "maximum" });
      const retained = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(retained.schedule?.recurrence).toMatchObject(repeat);
      expect(retained.schedule?.recurrence?.clocks).toBeUndefined();
      const later = { ...query, from: "2026-01-02T00:00:00Z" };
      expect(nextDueDoses(dosage, { ...later, limit: 3 })).toEqual([]);
      expect(calculateTotalUnits({ dosage, ...later, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(exact ? 0 : 1);
      expect(calculateTotalUnits({ dosage, ...later, priorCount: 1, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(0);
      expect(retained.text).toBe(native.stages[0].administrations[0].text);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it.each([false, true])("retains the upper-only interval preview without claiming maximum supply (clock=%s)", clock => {
    const repeat = { frequency: 1, periodMax: 2, periodUnit: Unit.Day, ...(clock ? { clocks: ["09:00:00"] } : {}) };
    const native = course(member(repeat));
    for (const dosage of forms(native)) {
      const before = JSON.stringify(dosage), suffix = clock ? "09:00:00" : "00:00:00";
      expect(nextDueDoses(dosage, { ...query, limit: 3 })).toEqual([1, 3, 5].map(day => `2026-01-0${day}T${suffix}+00:00`));
      // The endpoint still provides its existing useful due preview, but an
      // absent lower interval cannot establish a maximum number of doses.
      expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 3, durationUnit: Unit.Day }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
      const retained = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(retained.schedule?.recurrence).toMatchObject(repeat);
      expect(retained.schedule?.recurrence?.period).toBeUndefined();
      expect(retained.text).toBe(native.stages[0].administrations[0].text);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it("keeps a known scalar container estimate through an equivalent course wrapper", () => {
    const scalar = member({ frequency: 2, period: 1, periodUnit: Unit.Day }, 2);
    const options = { ...query, durationValue: 1, durationUnit: Unit.Day, context: { containerValue: 3 } };
    const expected = calculateTotalUnits({ dosage: scalar, ...options });
    expect(expected).toMatchObject({ totalUnits: 4, unit: "tab", totalContainers: 2 });
    for (const dosage of forms(course(scalar))) {
      const before = JSON.stringify(dosage);
      expect(calculateTotalUnits({ dosage, ...options })).toMatchObject({ totalUnits: 4, unit: "tab", totalContainers: 2 });
      expect(importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.recurrence)
        .toMatchObject({ frequency: 2, period: 1, periodUnit: Unit.Day });
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it.each(["once", "stage", "course"] as const)("shares one count across member origins and resets only at the next %s occurrence", repetition => {
    const sharedCount = { groupId: "two current uses", count: 2 };
    const evening = member({ clocks: ["20:00:00"], sharedCount });
    const morning = member({ clocks: ["08:00:00"], sharedCount, calendarWindow: { start: "2026-01-02" } });
    evening.sourceMember = 0; morning.sourceMember = 1;
    const native: CanonicalCourse = { kind: "course", stages: [{ administrations: [evening, morning], ...(repetition === "stage" ? { count: 2 } : {}) }],
      ...(repetition === "course" ? { cycleInterval: { value: 3, unit: "d" }, cycleCount: 2 } : {}) };
    const options = { ...query, from: "2026-01-01T12:00:00Z", orderedAt: "2026-01-01T12:00:00Z" };
    const expected = ["2026-01-01T20:00:00+00:00", "2026-01-02T08:00:00+00:00",
      ...(repetition === "stage" ? ["2026-01-02T20:00:00+00:00", "2026-01-03T08:00:00+00:00"] :
        repetition === "course" ? ["2026-01-04T20:00:00+00:00", "2026-01-05T08:00:00+00:00"] : [])];
    for (const dosage of forms(native)) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, { ...options, limit: 6 })).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 7, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: expected.length, unit: "tab" });
      expect(nextDueDoses(dosage, { ...options, from: "2026-01-02T00:00:00Z", limit: 6 })).toEqual(expected.slice(1));
      const retained = importCanonicalCourse(dosage).stages[0].administrations;
      expect(retained.map(value => value.schedule?.recurrence?.sharedCount)).toEqual([sharedCount, sharedCount]);
      expect(retained[1].schedule?.recurrence?.calendarWindow?.start).toBe("2026-01-02");
      expect(retained[0].schedule?.recurrence?.count).toBeUndefined();
      expect(retained[1].schedule?.recurrence?.count).toBeUndefined();
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });
});


describe("review814 bounded ranged supply opportunities", () => {
  const start = "2026-01-01T00:00:00Z";
  const options = { orderedAt: start, from: start, timeZone: "UTC", priorDoseTimes: ["2025-12-31T12:00:00Z"] };
  it.each(["terminal", "repeated", "dependent"] as const)("retains later maximum-supply opportunities with %s completion", kind => {
    const ranged: CanonicalAdministration = { kind: "administration", text: "1–2 tablets at 08:00 or 20:00, one use in one day",
      amounts: [{ range: { low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } } }],
      limits: [{ scope: "period", amount: { value: 3, unit: "tab" }, period: { value: 24, unit: "h" } }],
      schedule: { recurrence: { count: 1, clocks: ["08:00:00", "20:00:00"], courseLength: { value: 1, unit: "d" } } } };
    const native: CanonicalCourse = { kind: "course", cycleInterval: { value: 1, unit: "wk" }, cycleCount: 1,
      stages: [{ administrations: [ranged], ...(kind === "repeated" ? { count: 2 } : {}) },
        ...(kind === "dependent" ? [{ administrations: [{ kind: "administration" as const,
          amounts: [{ quantity: { value: 2, unit: "tab" } }],
          schedule: { recurrence: { count: 1, clocks: ["10:00:00"] } } }] }] : [])] };
    const expectedDue = ["2026-01-01T08:00:00+00:00", ...(kind === "terminal" ? [] :
      [kind === "repeated" ? "2026-01-01T20:00:00+00:00" : "2026-01-01T10:00:00+00:00"])];
    for (const dosage of [native, courseToR5(native), courseToR6(native)]) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, { ...options, limit: 4 })).toEqual(expectedDue);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: kind === "terminal" ? 2 : 3, unit: "tab", quantityKind: "maximum" });
      const retained = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(retained.amounts?.[0].range).toMatchObject({ low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } });
      expect(retained.schedule?.recurrence?.count).toBe(1);
      expect(retained.limits?.[0]).toMatchObject({ scope: "period", amount: { value: 3, unit: "tab" }, period: { value: 24, unit: "h" } });
      expect(retained.text).toBe(ranged.text);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });
});


describe("review d41 selected calendar and successor owners", () => {
  const query = { from: "2026-01-01T00:00:00Z", orderedAt: "2026-01-01T09:00:00Z", timeZone: "UTC", limit: 4 };
  const note = { url: "urn:clinic:d41-current-course-note", valueString: "retain current schedule annotations" };
  const member = (recurrence: NonNullable<CanonicalAdministration["schedule"]>["recurrence"], value = 1): CanonicalAdministration => ({
    kind: "administration", text: "Current prescribed tablet schedule", amounts: [{ quantity: { value, unit: "tab" } }],
    schedule: { recurrence }
  });
  const course = (administration: CanonicalAdministration): CanonicalCourse => ({ kind: "course", stages: [{ administrations: [administration] }] });
  const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  const forms = (native: CanonicalCourse) => {
    const r6 = courseToR6(native);
    r6.extension = [...(r6.extension ?? []), note];
    return [native, fresh(toFhirR5Dosages(r6)), fresh(r6)] as const;
  };
  const retainedNote = (dosage: CanonicalCourse | FhirDosage[] | FhirR6DosageInstruction, native: CanonicalCourse) => {
    if (dosage !== native) expect(projectCanonicalCourse(importCanonicalCourse(dosage)).fhirNext.extension).toContainEqual(note);
  };

  it.each(["recurring", "exact one", "upper one"] as const)("lets a month-day selector place its %s allowance", kind => {
    const repeat = { monthDays: [15], ...(kind === "exact one" ? { count: 1 } : kind === "upper one" ? { countMax: 1 } : {}) };
    const native = course(member(repeat));
    const expected = (kind === "recurring" ? ["2026-01-15", "2026-02-15", "2026-03-15", "2026-04-15"] : ["2026-01-15"])
      .map(day => day + "T09:00:00+00:00");
    for (const dosage of forms(native)) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, query)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 0, unit: "tab" });
      expect(calculateTotalUnits({ dosage, ...query, from: "2026-01-15T09:00:00Z", durationValue: 1, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(calculateTotalUnits({ dosage, ...query, from: "2026-02-01T00:00:00Z", durationValue: 28, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: kind === "recurring" ? 1 : 0, unit: "tab" });
      const retained = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(retained.schedule?.recurrence).toMatchObject(repeat);
      expect(retained.schedule?.recurrence?.period).toBeUndefined();
      expect(retained.schedule?.recurrence?.periodUnit).toBeUndefined();
      expect(retained.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(retained.text).toBe(native.stages[0].administrations[0].text);
      retainedNote(dosage, native);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it("keeps the existing weekday fallback and nonpositional one-dose allowances", () => {
    for (const dosage of forms(course(member({ dayOfWeek: [FhirDayOfWeek.Monday] }))))
      expect(nextDueDoses(dosage, { ...query, limit: 3 })).toEqual([
        "2026-01-05T09:00:00+00:00", "2026-01-12T09:00:00+00:00", "2026-01-19T09:00:00+00:00"
      ]);
    for (const exact of [false, true]) for (const dosage of forms(course(member(exact ? { count: 1 } : { countMax: 1 })))) {
      expect(nextDueDoses(dosage, query)).toEqual(exact ? ["2026-01-01T09:00:00+00:00"] : []);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: Unit.Day })).toMatchObject({ totalUnits: 1, unit: "tab" });
    }
  });

  it.each([false, true])("retains an authored monthly period beside a month day, clocked=%s", clocked => {
    const native = course(member({ monthDays: [15], period: 2, periodUnit: Unit.Month,
      ...(clocked ? { clocks: ["08:00:00"] } : {}) }));
    for (const dosage of forms(native)) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, { ...query, limit: 3 })).toEqual(["2026-01-15", "2026-03-15", "2026-05-15"]
        .map(day => day + (clocked ? "T08:00:00+00:00" : "T09:00:00+00:00")));
      expect(importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.recurrence)
        .toMatchObject({ monthDays: [15], period: 2, periodUnit: Unit.Month });
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it.each([false, true])("distinguishes an explicit unresolved later offset from an unstated cutover (%s)", unresolved => {
    const next = member({ frequency: 1, period: 1, periodUnit: Unit.Day }, 2);
    if (unresolved) next.phaseStart = { anchor: "unresolved", description: "Unresolved signed transition" };
    const native: CanonicalCourse = { kind: "course", stages: [
      { administrations: [member({ frequency: 1, period: 1, periodUnit: Unit.Day })] }, { administrations: [next] }
    ] };
    const prefix = ["2026-01-01", "2026-01-02", "2026-01-03"].map(day => day + "T09:00:00+00:00");
    for (const dosage of forms(native)) {
      const before = JSON.stringify(dosage);
      if (unresolved) {
        expect(() => nextDueDoses(dosage, { ...query, limit: 3 })).toThrow(/treatment-start offset/u);
        expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 3, durationUnit: Unit.Day }))
          .toThrow(/treatment-start offset/u);
      } else {
        expect(nextDueDoses(dosage, { ...query, limit: 3 })).toEqual(prefix);
        expect(calculateTotalUnits({ dosage, ...query, durationValue: 3, durationUnit: Unit.Day }))
          .toMatchObject({ totalUnits: 3, unit: "tab", explanation: "A stage without a stated cutover was continued through the requested calculation horizon." });
      }
      const retained = importCanonicalCourse(dosage).stages[1].administrations[0];
      if (unresolved) {
        expect(retained.phaseStart).toMatchObject(next.phaseStart!);
        expect(retained.phaseStart?.displacement).toBeUndefined();
        expect(retained.phaseStart?.displacementRange).toBeUndefined();
      } else expect(retained.phaseStart).toBeUndefined();
      expect(retained.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      retainedNote(dosage, native);
      expect(JSON.stringify(dosage)).toBe(before);
    }
    const selected: CanonicalCourse = { kind: "course", stages: [native.stages[0]] };
    for (const dosage of forms(selected)) {
      expect(nextDueDoses(dosage, { ...query, limit: 3 })).toEqual(prefix);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 3, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 3, unit: "tab" });
    }
  });

  it.each(["none", "standard", "systemless", "aggregate"] as const)("keeps a finite elapsed successor's full duration with %s coding", coding => {
    const next = member({ frequency: coding === "aggregate" ? 6 : 1, period: coding === "aggregate" ? 1 : 4,
      periodUnit: coding === "aggregate" ? Unit.Day : Unit.Hour, courseLength: { value: 8, unit: "h" } });
    if (coding !== "none") next.schedule!.code = { coding: [{ code: "Q4H",
      ...(coding === "systemless" ? {} : { system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation" }) }] };
    const native: CanonicalCourse = { kind: "course", stages: [
      { administrations: [member({ count: 1, clocks: ["08:00:00"] })] }, { administrations: [next] }
    ] };
    const options = { ...query, orderedAt: "2026-01-01T00:00:00Z" };
    for (const dosage of forms(native)) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, options)).toEqual(["08", "12", "16"].map(hour => "2026-01-01T" + hour + ":00:00+00:00"));
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 3, unit: "tab" });
      const retained = importCanonicalCourse(dosage).stages[1].administrations[0];
      expect(retained.schedule?.code).toEqual(next.schedule?.code);
      expect(retained.schedule?.recurrence).toMatchObject(next.schedule!.recurrence!);
      retainedNote(dosage, native);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it.each([0, 120])("keeps %s minutes on a compiled explicit timestamp", delayMinutes => {
    const source = "One tablet at the prescribed dated event, retaining its elapsed displacement";
    const administration: CanonicalAdministration = { kind: "administration", delayMinutes, text: source,
      amounts: [{ quantity: { value: 1, unit: "tab" } }], schedule: { explicitEvents: ["2027-01-07T23:00:00Z"] } };
    const beforeMember = JSON.stringify(administration);
    const native = courseFromAdministrations([administration], source);
    expect(native.stages[0].start).toBeUndefined();
    expect(native.stages[0].administrations[0].delayMinutes).toBe(delayMinutes);
    const options = { from: "2027-01-07T00:00:00Z", orderedAt: "2027-01-01T09:00:00Z", timeZone: "UTC", limit: 3 };
    for (const dosage of forms(native)) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, options)).toEqual([delayMinutes ? "2027-01-08T01:00:00+00:00" : "2027-01-07T23:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: delayMinutes ? 0 : 1, unit: "tab" });
      expect(importCanonicalCourse(dosage).stages[0].administrations[0]).toMatchObject({ delayMinutes,
        schedule: { explicitEvents: ["2027-01-07T23:00:00Z"] } });
      retainedNote(dosage, native);
      expect(JSON.stringify(dosage)).toBe(before);
    }
    expect(JSON.stringify(administration)).toBe(beforeMember);
  });
  it.each([
    [1, ["09:00:00"], ["01T09", "08T09", "15T09", "22T09", "29T09", "2026-02-05T09"]],
    [2, ["09:00:00"], ["01T09", "05T09", "08T09", "12T09", "15T09", "19T09"]],
    [3, ["09:00:00"], ["01T09", "05T09", "08T09", "12T09", "15T09", "19T09"]],
    [1, ["09:00:00", "20:00:00"], ["01T09", "08T09", "15T09", "22T09", "29T09", "2026-02-05T09"]],
    [2, ["09:00:00", "20:00:00"], ["01T09", "01T20", "08T09", "08T20", "15T09", "15T20"]],
    [3, ["09:00:00", "20:00:00"], ["01T09", "01T20", "05T09", "08T09", "08T20", "12T09"]]
  ] as const)("spends %s weekly administrations across the selected clocks %j", (frequency, clocks, points) => {
    const repeat = { frequency, period: 1, periodUnit: Unit.Week,
      dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday], clocks: [...clocks] };
    const native = course(member(repeat));
    const options = { ...query, orderedAt: "2026-01-01T00:00:00Z", limit: 6 };
    const expected = points.map(point => (point.length > 6 ? point : "2026-01-" + point) + ":00:00+00:00");
    const late = "2026-01-03T00:00:00Z";
    for (const dosage of forms(native)) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, options)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 7, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: Math.min(frequency, clocks.length * 2), unit: "tab" });
      expect(nextDueDoses(dosage, { ...options, from: late, limit: expected.filter(at => at > late).length }))
        .toEqual(expected.filter(at => at > late));
      expect(calculateTotalUnits({ dosage, ...options, from: late, durationValue: 5, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: Math.max(0, Math.min(frequency, clocks.length * 2) - clocks.length), unit: "tab" });
      expect(importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.recurrence).toMatchObject(repeat);
      retainedNote(dosage, native);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it("retains the weekly allowance with authored or omitted frequency", () => {
    const options = { ...query, orderedAt: "2026-01-01T00:00:00Z", limit: 3 };
    for (const clocks of [undefined, ["09:00:00"]]) {
      const repeat = { period: 1, periodUnit: Unit.Week, dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday],
        ...(clocks ? { clocks } : { frequency: 1 }) };
      for (const dosage of forms(course(member(repeat)))) {
        expect(nextDueDoses(dosage, options)).toEqual(["01", "08", "15"]
          .map(day => "2026-01-" + day + (clocks ? "T09:00:00+00:00" : "T00:00:00+00:00")));
        expect(calculateTotalUnits({ dosage, ...options, durationValue: 7, durationUnit: Unit.Day }))
          .toMatchObject({ totalUnits: 1, unit: "tab" });
      }
    }
  });

  it.each([false, true])("opens a finite weekly successor after its predecessor before spending allowance (exclusion %s)", excluded => {
    const repeat = { frequency: 1, period: 1, periodUnit: Unit.Week,
      dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday], clocks: ["09:00:00"],
      courseLength: { value: 14, unit: "d" } };
    const successor = { ...member(repeat, 2), ...(excluded ? { excludedDates: ["2026-01-05"] } : {}) };
    const native: CanonicalCourse = { kind: "course", stages: [
      { administrations: [member({ count: 1, clocks: ["09:00:00"] })] },
      { administrations: [successor] }
    ] };
    const options = { ...query, orderedAt: "2026-01-01T00:00:00Z", limit: 5 };
    const expected = (excluded ? ["01", "08", "15"] : ["01", "05", "12"]).map(day => "2026-01-" + day + "T09:00:00+00:00");
    for (const dosage of forms(native)) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, options)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 7, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: excluded ? 1 : 3, unit: "tab", quantityKind: "scheduled" });
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 21, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 5, unit: "tab", quantityKind: "scheduled" });
      expect(nextDueDoses(dosage, { ...options, from: "2026-01-06T00:00:00Z" })).toEqual(expected.filter(at => at >= "2026-01-06"));
      expect(calculateTotalUnits({ dosage, ...options, from: "2026-01-06T00:00:00Z", durationValue: 14, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: excluded ? 4 : 2, unit: "tab" });
      const retained = importCanonicalCourse(dosage).stages[1].administrations[0];
      expect(retained.schedule?.recurrence).toMatchObject(repeat);
      expect(retained.excludedDates ?? []).toEqual(excluded ? ["2026-01-05"] : []);
      expect(retained.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(retained.text).toBe(successor.text);
      retainedNote(dosage, native);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it.each([false, true])("retains the clockless successor's predecessor-based week and duration after opening (exclusion %s)", excluded => {
    const repeat = { frequency: 1, period: 1, periodUnit: Unit.Week,
      dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday], courseLength: { value: 14, unit: "d" } };
    const successor = { ...member(repeat, 2), ...(excluded ? { excludedDates: ["2026-01-05"] } : {}) };
    const native: CanonicalCourse = { kind: "course", stages: [
      { administrations: [member({ count: 1, clocks: ["08:00:00"] })] },
      { administrations: [successor] }
    ] };
    const options = { ...query, orderedAt: "2026-01-01T00:00:00Z", limit: 5 };
    // Clockless cadence and the fourteen-day duration retain the predecessor's
    // Jan 1 origin. Only the first eligibility floor is exclusive of its dose.
    const expected = (excluded ? ["01", "08"] : ["01", "05", "08"]).map(day => "2026-01-" + day + "T08:00:00+00:00");
    for (const dosage of forms(native)) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, options)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 7, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: excluded ? 1 : 3, unit: "tab", quantityKind: "scheduled" });
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 21, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: excluded ? 3 : 5, unit: "tab", quantityKind: "scheduled" });
      expect(nextDueDoses(dosage, { ...options, from: "2026-01-06T00:00:00Z" })).toEqual(expected.filter(at => at >= "2026-01-06"));
      expect(calculateTotalUnits({ dosage, ...options, from: "2026-01-06T00:00:00Z", durationValue: 14, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(nextDueDoses(dosage, { ...options, from: "2026-01-09T00:00:00Z" })).toEqual([]);
      const retained = importCanonicalCourse(dosage).stages[1].administrations[0];
      expect(retained.schedule?.recurrence).toMatchObject(repeat);
      expect(retained.schedule?.recurrence?.clocks).toBeUndefined();
      expect(retained.excludedDates ?? []).toEqual(excluded ? ["2026-01-05"] : []);
      expect(retained.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(retained.text).toBe(successor.text);
      retainedNote(dosage, native);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it("retains a prior-day meal anchor when the successor's actual opening is later", () => {
    const repeat = { frequency: 1, period: 1, periodUnit: Unit.Day,
      anchors: [EventTiming["After Dinner"]], courseLength: { value: 2, unit: "d" } };
    const successor = { ...member(repeat, 2), delayMinutes: -120 };
    const native: CanonicalCourse = { kind: "course", stages: [
      { administrations: [member({ count: 1, clocks: ["23:30:00"] })] },
      { administrations: [successor] }
    ] };
    const options = { ...query, orderedAt: "2026-01-01T00:00:00Z", limit: 5,
      eventClock: { CV: "23:45" }, mealOffsets: { PCV: 180 } };
    // Dinner +3h belongs to the previous civil anchor day. The member's -2h
    // displacement makes the actual next dose 00:45, after the 23:30 loading.
    const expected = ["2026-01-01T23:30:00+00:00", "2026-01-02T00:45:00+00:00", "2026-01-03T00:45:00+00:00"];
    for (const dosage of forms(native)) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, options)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 3, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 5, unit: "tab", quantityKind: "scheduled" });
      expect(nextDueDoses(dosage, { ...options, from: "2026-01-02T01:00:00Z" })).toEqual(expected.slice(2));
      expect(calculateTotalUnits({ dosage, ...options, from: "2026-01-02T01:00:00Z", durationValue: 2, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
      const retained = importCanonicalCourse(dosage).stages[1].administrations[0];
      expect(retained).toMatchObject({ delayMinutes: -120, schedule: { recurrence: repeat } });
      retainedNote(dosage, native);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it("spends weekly slots only after a resolved timestamp opening", () => {
    const repeat = { frequency: 1, period: 1, periodUnit: Unit.Week, count: 3,
      dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday], clocks: ["09:00:00"],
      calendarWindow: { start: "2026-01-01T12:00:00Z" } };
    const native = course(member(repeat));
    const options = { ...query, orderedAt: "2025-12-31T00:00:00Z", limit: 4 };
    const expected = ["05", "08", "15"].map(day => "2026-01-" + day + "T09:00:00+00:00");
    for (const dosage of forms(native)) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, options)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 7, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(nextDueDoses(dosage, { ...options, from: "2026-01-06T00:00:00Z" })).toEqual(expected.slice(1));
      expect(calculateTotalUnits({ dosage, ...options, from: "2026-01-06T00:00:00Z", durationValue: 2, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 0, unit: "tab" });
      expect(nextDueDoses(dosage, { ...options, from: "2026-01-10T00:00:00Z" })).toEqual(expected.slice(2));
      expect(calculateTotalUnits({ dosage, ...options, from: "2026-01-10T00:00:00Z", durationValue: 14, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.recurrence).toMatchObject(repeat);
      retainedNote(dosage, native);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it.each([
    ["Q48H", "every 48 hours", "48", { period: 48, periodUnit: FhirPeriodUnit.Hour }],
    ["Q90MIN", "every 90 minutes", "90", { period: 90, periodUnit: FhirPeriodUnit.Minute }],
    ["Q0.5H", "every 30 minutes", "30", { period: 30, periodUnit: FhirPeriodUnit.Minute }],
    ["Q0.5-1H", "every 30 to 60 minutes", "30 ถึง 60", { period: 30, periodMax: 60, periodUnit: FhirPeriodUnit.Minute }]
  ] as const)("renders existing compact interval code %s through its lexical cadence", (code, english, thaiNumber, repeat) => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { code: { coding: [{ code, ...(code === "Q48H" ? {} : {
        system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation" }) }] } } };
    const native = importCanonicalCourse(row);
    for (const dosage of forms(native)) {
      const before = JSON.stringify(dosage);
      const englishText = formatSig(dosage, "long", { locale: "en" });
      expect(englishText).toContain(english);
      expect(englishText).not.toContain(code);
      const thai = formatSig(dosage, "long", { locale: "th" });
      expect(thai).toContain(thaiNumber);
      expect(thai).toContain(code === "Q48H" ? "ชั่วโมง" : "นาที");
      expect(thai).not.toContain(code);
      expect(importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.code).toEqual(row.timing?.code);
      expect(JSON.stringify(dosage)).toBe(before);
    }
    expect(parseSig("1 tab " + code).fhir.timing?.repeat).toMatchObject(repeat);
  });

  it("keeps compact range grammar and foreign timing codes on their existing owners", () => {
    expect(parseSig("1 tab q0.5-1h").fhir.timing?.repeat)
      .toMatchObject({ period: 30, periodMax: 60, periodUnit: FhirPeriodUnit.Minute });
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { code: { coding: [{ system: "urn:clinic:own-cadence", code: "Q48H" }] } } };
    const before = JSON.stringify(row);
    expect(formatSig(row, "long", { locale: "en" })).not.toContain("every 48 hours");
    expect(importCanonicalCourse(row).stages[0].administrations[0].schedule?.code).toEqual(row.timing?.code);
    expect(JSON.stringify(row)).toBe(before);
  });

  it.each(["missing", "unresolved", "unequal", "zero", "day-zero", "equal"] as const)(
    "resolves the selected %s boundary before an open or finite prefix satisfies the query", kind => {
      const phaseStart: NonNullable<CanonicalAdministration["phaseStart"]> = kind === "unresolved"
        ? { anchor: "unresolved", description: "Retained unknown transition" }
        : kind === "day-zero" ? { anchor: "treatment-day-start" }
        : kind === "equal" || kind === "unequal" ? { anchor: "treatment-start",
          displacementRange: { low: { value: 2, unit: "d" }, high: { value: kind === "equal" ? 2 : 3, unit: "d" } } }
        : { anchor: "treatment-start", displacement: { unit: "d", ...(kind === "zero" ? { value: 0 } : {}) } };
      const unresolved = kind === "missing" || kind === "unresolved" || kind === "unequal";
      const dates = ["01", "02", "03", "04", "05"].map(day => "2026-01-" + day + "T09:00:00+00:00");
      for (const finite of [false, true]) {
        const first = member({ frequency: 1, period: 1, periodUnit: Unit.Day, ...(finite ? { count: 2 } : {}) });
        const next = { ...member({ frequency: 1, period: 1, periodUnit: Unit.Day }, 2), phaseStart };
        const native: CanonicalCourse = { kind: "course", stages: [{ administrations: [first] }, { administrations: [next] }] };
        for (const dosage of forms(native)) {
          const before = JSON.stringify(dosage);
          for (const limit of [1, 3]) {
            if (unresolved) expect(() => nextDueDoses(dosage, { ...query, limit }))
              .toThrow(kind === "unequal" ? /range endpoints must resolve to the same treatment-start offset/u : /requires a treatment-start offset/u);
            else expect(nextDueDoses(dosage, { ...query, limit })).toEqual(dates.slice(0, limit));
          }
          if (unresolved) expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 5, durationUnit: Unit.Day }))
            .toThrow(kind === "unequal" ? /range endpoints must resolve to the same treatment-start offset/u : /requires a treatment-start offset/u);
          else expect(calculateTotalUnits({ dosage, ...query, durationValue: 5, durationUnit: Unit.Day }))
            .toMatchObject({ totalUnits: finite ? 8 : 5, unit: "tab", quantityKind: "scheduled" });
          if (finite && kind === "equal") for (const [day, amount] of [["01", 1], ["02", 1], ["03", 2], ["04", 2], ["05", 2]] as const) {
            expect(calculateTotalUnits({ dosage, ...query, from: "2026-01-" + day + "T00:00:00Z",
              durationValue: 1, durationUnit: Unit.Day })).toMatchObject({ totalUnits: amount, unit: "tab" });
          }
          const retained = importCanonicalCourse(dosage).stages[1].administrations[0];
          expect(retained.phaseStart).toMatchObject(phaseStart);
          if (kind === "missing") expect(retained.phaseStart?.displacement?.value).toBeUndefined();
          expect(retained.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
          retainedNote(dosage, native);
          expect(JSON.stringify(dosage)).toBe(before);
        }
        for (const dosage of forms(course(first))) {
          expect(nextDueDoses(dosage, { ...query, limit: 3 })).toEqual(dates.slice(0, finite ? 2 : 3));
          expect(calculateTotalUnits({ dosage, ...query, durationValue: 5, durationUnit: Unit.Day }))
            .toMatchObject({ totalUnits: finite ? 2 : 5, unit: "tab" });
        }
      }
    });

});


describe("review125 calendar timing codes and nominal event weekdays", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const views = (course: CanonicalCourse) => {
    const projected = projectCanonicalCourse(course);
    return [course, fresh(projected.fhir), fresh(projected.fhirNext)];
  };
  const note = { url: "https://clinic.example/current-timing-note", valueString: "retain this annotation" };
  const system = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
  const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC" };

  it.each([
    ["WK", Unit.Week, 4, ["2026-01-05", "2026-01-12", "2026-01-19", "2026-01-26"]],
    ["MO", Unit.Month, 3, ["2026-01-05", "2026-02-05", "2026-03-05"]],
  ] as const)("executes standard %s at its configured clinic clock without changing the code-only input", (code, unit, count, dates) => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { code: { coding: [{ system, code, id: "current-code", extension: [note] }] } } };
    const native = importCanonicalCourse(row), original = fresh(row);
    const options = { ...query, frequencyDefaults: { byCode: { [code]: ["10:15:00"] } } };
    for (const dosage of views(native)) {
      const before = fresh(dosage);
      expect(nextDueDoses(dosage, { ...options, limit: count }))
        .toEqual(dates.map(date => date + "T10:15:00+00:00"));
      expect(calculateTotalUnits({ dosage, ...options, durationValue: count, durationUnit: unit }))
        .toMatchObject({ totalUnits: count, unit: "tab", quantityKind: "scheduled" });
      const current = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(current.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(current.schedule?.code).toEqual(row.timing!.code);
      expect(current.schedule?.recurrence?.frequency).toBeUndefined();
      expect(current.schedule?.recurrence?.period).toBeUndefined();
      expect(current.schedule?.recurrence?.periodUnit).toBeUndefined();
      expect(dosage).toEqual(before);
    }
    expect(row).toEqual(original);
  });

  it("keeps authored positions and complete cadence authoritative over a calendar timing code", () => {
    const base: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { code: { coding: [{ system, code: "MO", extension: [note] }] } } };
    const cases: { row: FhirDosage; expected: string[] }[] = [
      { row: { ...base, timing: { ...base.timing, event: ["2026-01-06T18:00:00Z"] } },
        expected: ["2026-01-06T18:00:00+00:00"] },
      { row: { ...base, timing: { ...base.timing, repeat: { frequency: 1, period: 1, periodUnit: Unit.Day, timeOfDay: ["18:00:00"] } } },
        expected: ["2026-01-05T18:00:00+00:00", "2026-01-06T18:00:00+00:00"] },
    ];
    for (const { row, expected } of cases) for (const dosage of views(importCanonicalCourse(row))) {
      const before = fresh(dosage), options = { ...query, frequencyDefaults: { byCode: { MO: ["10:15:00"] } } };
      expect(nextDueDoses(dosage, { ...options, limit: expected.length })).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 2, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: expected.length, unit: "tab" });
      expect(importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.code).toEqual(row.timing!.code);
      expect(dosage).toEqual(before);
    }
    const foreign: FhirDosage = { ...base, timing: { code: { coding: [{ system: "https://clinic.example/private", code: "WK" }] } } };
    for (const dosage of views(importCanonicalCourse(foreign))) {
      const before = fresh(dosage), options = { ...query, frequencyDefaults: { byCode: { WK: ["10:15:00"] } } };
      expect(nextDueDoses(dosage, { ...options, limit: 2 })).toEqual([]);
      expect(() => calculateTotalUnits({ dosage, ...options, durationValue: 2, durationUnit: Unit.Week }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
      expect(importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.code).toEqual(foreign.timing!.code);
      expect(dosage).toEqual(before);
    }
  });

  it("keeps a shifted partial event unresolved when its nominal weekday can fall in the query window", () => {
    const member = (event: string, offset: number): CanonicalCourse => ({ kind: "course", stages: [{ administrations: [{
      kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab", extension: [note] } }],
      schedule: { explicitEvents: [event], recurrence: { dayOfWeek: [FhirDayOfWeek.Monday],
        anchors: [EventTiming["Before Sleep"]], offset } },
    }] }] });
    const options = { orderedAt: "2026-12-01T00:00:00Z", from: "2026-12-06T23:00:00Z",
      timeZone: "UTC", eventClock: { HS: "00:30" } };
    for (const event of ["2026-12", "2026-12-07"]) for (const dosage of views(member(event, 60))) {
      const before = fresh(dosage), current = importCanonicalCourse(dosage).stages[0].administrations[0];
      expect(current.schedule?.explicitEvents).toEqual([event]);
      expect(current.schedule?.recurrence).toMatchObject({ dayOfWeek: [FhirDayOfWeek.Monday],
        anchors: [EventTiming["Before Sleep"]], offset: 60 });
      expect(current.amounts?.[0].quantity?.extension).toEqual([note]);
      expect(nextDueDoses(dosage, { ...options, limit: 2 })).toEqual(event === "2026-12" ? [] : ["2026-12-06T23:30:00+00:00"]);
      if (event === "2026-12") expect(() => calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: Unit.Hour }))
        .toThrow(expect.objectContaining({ code: "timing-required" }));
      else expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: Unit.Hour }))
        .toMatchObject({ totalUnits: 1, unit: "tab", quantityKind: "scheduled" });
      expect(dosage).toEqual(before);
    }
    // With no lead, Monday's 00:30 cannot occur inside Sunday 23:00–24:00.
    for (const dosage of views(member("2026-12", 0))) {
      const before = fresh(dosage);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: Unit.Hour }))
        .toMatchObject({ totalUnits: 0, unit: "tab", quantityKind: "scheduled" });
      expect(dosage).toEqual(before);
    }
  });
});


describe("RelativeTime exact unitless zero boundaries", () => {
  const contextCode = { coding: [{
    system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start",
  }] };
  const day = { unit: "day", code: "d", system: "http://unitsofmeasure.org" };
  const note = { url: "https://example.org/current-boundary-note", valueString: "Retain boundary source" };
  const source = "Take 2 tablets daily at 08:00; start and stop relative to treatment start.";
  const query = { orderedAt: "2026-11-21T12:00:00Z", from: "2026-11-21T12:00:00Z", timeZone: "UTC", limit: 5 };
  const fixture = (offsetDuration: FhirR6RelativeTime["offsetDuration"]): FhirR6DosageInstruction => ({
    renderedInstruction: source,
    step: [{ start: { contextCode, ...(offsetDuration ? { offsetDuration } : {}), extension: [note] },
      end: { contextCode, offsetDuration: { ...day, value: 2 } },
      component: [{ timing: { repeat: { frequency: 1, period: 1, periodUnit: Unit.Day, timeOfDay: ["08:00:00"] } },
        doseAndRate: [{ doseQuantity: { value: 2, unit: "tab", extension: [note] } }] }],
    }],
  });
  const cases: { label: string; offset: FhirR6RelativeTime["offsetDuration"]; error?: RegExp }[] = [
    { label: "unitless zero", offset: { value: 0 } },
    { label: "coded zero days", offset: { ...day, value: 0 } },
    { label: "absent offset", offset: undefined, error: /requires a treatment-start offset/u },
    { label: "missing magnitude", offset: day, error: /requires a treatment-start offset/u },
    { label: "positive unitless offset", offset: { value: 1 }, error: /Unsupported R6 treatment-start time unit/u },
  ];

  it.each(cases)("executes only an exact known boundary: $label", ({ offset, error }) => {
    const current = fixture(offset), original = JSON.stringify(current);
    const native = importCanonicalCourse(current), projected = projectCanonicalCourse(native);
    const forms = [current, native, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))];
    for (const dosage of forms) {
      const before = JSON.stringify(dosage);
      if (error) {
        expect(() => nextDueDoses(dosage, query)).toThrow(error);
        expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 4, durationUnit: Unit.Day })).toThrow(error);
      } else {
        expect(nextDueDoses(dosage, query)).toEqual([
          "2026-11-22T08:00:00+00:00", "2026-11-23T08:00:00+00:00",
        ]);
        expect(calculateTotalUnits({ dosage, ...query, durationValue: 4, durationUnit: Unit.Day }))
          .toMatchObject({ totalUnits: 4, unit: "tab", quantityKind: "scheduled" });
        expect(formatSig(dosage, "long", { locale: "en" })).toContain("From treatment start until 2 days after treatment start");
        expect(formatSig(dosage, "long", { locale: "th" })).toContain("ตั้งแต่เริ่มการรักษา");
      }
      const retained = projectCanonicalCourse(importCanonicalCourse(dosage)).fhirNext;
      expect(retained.renderedInstruction).toBe(source);
      expect(retained.step![0].start?.offsetDuration).toEqual(offset);
      expect(retained.step![0].start?.extension).toEqual([note]);
      expect(retained.step![0].end).toEqual(current.step![0].end);
      expect(retained.step![0].component[0].doseAndRate![0].doseQuantity)
        .toEqual(current.step![0].component[0].doseAndRate![0].doseQuantity);
      expect(retained.step![0].component[0].timing?.repeat).toEqual(current.step![0].component[0].timing?.repeat);
      expect(JSON.stringify(dosage)).toBe(before);
    }
    expect(JSON.stringify(current)).toBe(original);
  });
});


describe("shared execution policy for qualified limits and authored opportunities", () => {
  const quantity = (value: number) => ({ value, unit: "tab" });
  const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 9 };
  const views = (input: CanonicalCourse | FhirR6DosageInstruction | FhirDosage[]) => {
    const native = importCanonicalCourse(input), projected = projectCanonicalCourse(native);
    return [native, structuredClone(projected.fhir), structuredClone(projected.fhirNext)];
  };

  it.each([
    { operator: "<" as const, dose: 1, limit: 4, prior: 0, expected: 3 },
    { operator: "<=" as const, dose: 1, limit: 4, prior: 0, expected: 4 },
    { operator: "<" as const, dose: 1, limit: 4, prior: 1, expected: 2 },
    { operator: "<=" as const, dose: 1, limit: 4, prior: 1, expected: 3 },
    { operator: "<" as const, dose: 2, limit: 5, prior: 0, expected: 4 },
    { operator: "<" as const, dose: 2, limit: 4, prior: 0, expected: 2 }
  ])("counts whole fixed doses below lifetime $operator $limit with $prior prior administrations", ({ operator, dose, limit, prior, expected }) => {
    const note = { url: "urn:clinic:lifetime-note", valueString: "authored limit" };
    const cap = { value: limit, unit: "tab", comparator: operator, extension: [note] };
    const source: FhirR6DosageInstruction = { step: [{ component: [{
      doseAndRate: [{ doseQuantity: quantity(dose) }],
      timing: { repeat: { count: 5, frequency: 1, period: 1, periodUnit: Unit.Day, timeOfDay: ["09:00:00"] } },
      safety: { doseLimit: [{ scope: "lifetime", valueQuantity: cap }] }
    }] }] };
    for (const input of views(source)) {
      const before = structuredClone(input);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 5, durationUnit: "d",
        ...(prior ? { priorDoseTimes: ["2026-01-04T09:00:00Z"] } : {}) }).totalUnits).toBe(expected);
      // A supply allowance does not add a new lifetime scheduling veto.
      expect(nextDueDoses(input, query)).toHaveLength(5);
      const projected = projectCanonicalCourse(importCanonicalCourse(input));
      expect(projected.fhirNext.step![0].component[0].safety!.doseLimit![0].valueQuantity).toEqual(cap);
      const strictCap = projected.fhir[0].maxDosePerLifetime!;
      expect(strictCap).toMatchObject({ value: limit, unit: "tab" });
      expect(strictCap.comparator).toBeUndefined();
      expect(getQuantityComparator(strictCap)).toBe(operator);
      expect(strictCap.extension).toContainEqual(note);
      expect(input).toEqual(before);
    }
  });

  it.each([false, true])("uses the same alternate-day grid for weekly and daily QOD forms, authored clock=%s", authoredClock => {
    const from = "2026-01-05T12:00:00Z";
    const options = { ...query, from, orderedAt: from, frequencyDefaults: { byCode: { QOD: ["09:00"] } } };
    const expected = [7, 9, 11, 13, 15, 17, 19, 21, 23].map(day => `2026-01-${String(day).padStart(2, "0")}T09:00:00+00:00`);
    for (const [period, periodUnit] of [[14, Unit.Day], [2, Unit.Week]] as const) {
      const recurrence = { frequency: 7, period, periodUnit, ...(authoredClock ? { clocks: ["09:00:00"] } : {}) };
      const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{ kind: "administration",
        amounts: [{ quantity: quantity(1) }], schedule: { recurrence,
          code: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QOD" }] } }
      }] }] };
      for (const input of views(course)) {
        const before = structuredClone(input);
        expect(nextDueDoses(input, options)).toEqual(expected);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 16, durationUnit: "d" }).totalUnits).toBe(8);
        expect(importCanonicalCourse(input).stages[0].administrations[0].schedule!.recurrence).toMatchObject(recurrence);
        expect(input).toEqual(before);
      }
    }
  });

  it.each([
    { morning: 4, evening: 1, countMax: 2, oneDay: 2, nextDay: true },
    { morning: 4, evening: 3, countMax: 2, oneDay: 3, nextDay: false },
    { morning: 4, evening: 4, countMax: 2, oneDay: 4, nextDay: false },
    { morning: 1, evening: 4, countMax: 2, oneDay: 3, nextDay: false },
    { morning: 1, evening: 4, countMax: 1, oneDay: 2, nextDay: false }
  ])("uses each shared ranged member's own rolling cap: $morning/$evening, count $countMax", ({ morning, evening, countMax, oneDay, nextDay }) => {
    const member = (clock: string, cap: number): CanonicalAdministration => ({ kind: "administration",
      amounts: [{ range: { low: quantity(1), high: quantity(2) } }],
      schedule: { recurrence: { clocks: [clock], sharedCount: { groupId: "morning-evening", countMax } } },
      limits: [{ scope: "period", amount: quantity(cap), period: { value: 24, unit: "h" } }] });
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [member("08:00:00", morning), member("20:00:00", evening)] }] };
    for (const input of views(course)) {
      const before = structuredClone(input);
      expect(nextDueDoses(input, { ...query, limit: 2 })).toEqual(countMax === 1
        ? ["2026-01-05T08:00:00+00:00"]
        : ["2026-01-05T08:00:00+00:00", nextDay ? "2026-01-06T08:00:00+00:00" : "2026-01-05T20:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d" }).totalUnits).toBe(oneDay);
      // Later eligible opportunities may attain the full count/range bound.
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 30, durationUnit: "d" }).totalUnits).toBe(countMax * 2);
      expect(importCanonicalCourse(input).stages[0].administrations.map(a => a.limits![0].amount!.value)).toEqual([morning, evening]);
      expect(input).toEqual(before);
    }
  });

  it.each(["fixed", "range", "capped-range", "shared-course", "unanchored"] as const)("keeps the meal opportunity set in the %s upper-frequency supply plan", kind => {
    const anchored = kind !== "unanchored", ranged = kind === "range" || kind === "capped-range";
    const source: FhirDosage = {
      doseAndRate: [ranged ? { doseRange: { low: quantity(1), high: quantity(2) } } : { doseQuantity: quantity(1) }],
      timing: { repeat: { frequency: 1, frequencyMax: 2, period: 1, periodUnit: Unit.Day,
        ...(anchored ? { when: [EventTiming["Before Breakfast"]] } : {}) } },
      ...(kind === "capped-range" ? { maxDosePerPeriod: [{ numerator: quantity(4), denominator: { value: 24, unit: "h" } }] } : {})
    };
    const native: CanonicalCourse = kind === "shared-course" ? {
      kind: "course", stages: [{ administrations: [EventTiming["Before Breakfast"], EventTiming["Before Lunch"]].map(anchor => ({
        kind: "administration", amounts: [{ quantity: quantity(1) }], schedule: { recurrence: {
          frequency: 1, frequencyMax: 2, period: 1, periodUnit: Unit.Day, anchors: [anchor],
          sharedCount: { groupId: "meals", countMax: 2 }
        } }
      })) }]
    } : importCanonicalCourse([source]);
    const options = { ...query, eventClock: { ACM: "07:30", ACD: "11:30", ACV: "17:30" } };
    for (const input of views(native)) {
      const before = structuredClone(input);
      expect(calculateTotalUnits({ dosage: input, ...options, from: "2026-01-05T08:00:00Z", durationValue: 1, durationUnit: "h" }).totalUnits).toBe(anchored ? 0 : 1);
      expect(calculateTotalUnits({ dosage: input, ...options, from: "2026-01-05T07:00:00Z", durationValue: 1, durationUnit: "h" }).totalUnits).toBe(anchored ? ranged ? 2 : 1 : 0);
      expect(input).toEqual(before);
    }
  });

  it.each([{ days: 3, pause: true, start: 10, total: 14 }, { days: 2, pause: true, start: 9, total: 12 },
    { days: 3, pause: false, start: 8, total: 14 }])("starts after the complete coordinated phase and its pause: $days/$pause", ({ days, pause, start, total }) => {
    const sig = `1 tablet at 08:00 daily for 2 days and 2 tablets at 20:00 daily for ${days} days, ${pause ? "then stop for 2 days, " : ""}then 3 tablets daily at 08:00 for 2 days`;
    const parsed = parsePublicSig(sig);
    for (const input of views(importCanonicalCourse(parsed))) {
      const before = structuredClone(input), expectedStart = `2026-01-${String(start).padStart(2, "0")}T08:00:00+00:00`;
      const due = nextDueDoses(input, { ...query, limit: 12 });
      expect(due.slice(-2)).toEqual([expectedStart, `2026-01-${String(start + 1).padStart(2, "0")}T08:00:00+00:00`]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 9, durationUnit: "d" }).totalUnits).toBe(total);
      if (pause) expect(calculateTotalUnits({ dosage: input, ...query, from: `2026-01-${String(days + 5).padStart(2, "0")}T00:00:00Z`, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(0);
      expect(importCanonicalCourse(input).instruction).toBe(sig);
      expect(input).toEqual(before);
    }
  });
});


describe("shared occurrence ranges use each administration's endpoints", () => {
  const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 6 };
  it.each([
    { label: "ascending", a: [1, 2], b: [2, 3], caps: [5, 5], count: 2, shared: true, total: 5, long: 6 },
    { label: "descending", a: [2, 3], b: [1, 2], caps: [5, 5], count: 2, shared: true, total: 5, long: 6 },
    { label: "tighter later cap", a: [2, 3], b: [1, 2], caps: [5, 3], count: 2, shared: true, total: 3, long: 6 },
    { label: "uniform", a: [1, 2], b: [1, 2], caps: [5, 5], count: 2, shared: true, total: 4, long: 4 },
    { label: "uncapped", a: [1, 2], b: [2, 3], caps: [], count: 2, shared: true, total: 5, long: 6 },
    { label: "independent", a: [1, 2], b: [2, 3], caps: [5, 5], count: 2, shared: false, total: 5, long: 5 },
    { label: "one-use later maximum", a: [1, 2], b: [2, 3], caps: [5, 5], count: 1, shared: true, total: 3, long: 3 },
    { label: "one-use earlier maximum", a: [2, 3], b: [1, 2], caps: [5, 5], count: 1, shared: true, total: 3, long: 3 }
  ])("retains member bounds through chronological admission and allocation: $label", config => {
    const members = [config.a, config.b].map((values, index): CanonicalAdministration => ({
      kind: "administration", sourceMember: index,
      amounts: [{ range: { low: { value: values[0], unit: "tab" }, high: { value: values[1], unit: "tab" } } }],
      schedule: { recurrence: { clocks: [index ? "20:00:00" : "08:00:00"], count: 1,
        ...(config.shared ? { sharedCount: { groupId: "two-doses", countMax: config.count } } : {}) } },
      ...(config.caps[index] === undefined ? {} : { limits: [{ scope: "period", amount: { value: config.caps[index], unit: "tab" },
        period: { value: 24, unit: "h" } }] })
    }));
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: members }] };
    const projected = projectCanonicalCourse(course);
    for (const dosage of [course, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
      const before = structuredClone(dosage);
      expect(nextDueDoses(dosage, query)).toEqual((config.count === 1 ? ["08"] : ["08", "20"])
        .map(hour => `2026-01-05T${hour}:00:00+00:00`));
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: "d" }).totalUnits).toBe(config.total);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 30, durationUnit: "d" }).totalUnits).toBe(config.long);
      const retained = importCanonicalCourse(dosage).stages[0].administrations;
      expect(retained.map(member => member.amounts[0].range)).toMatchObject(members.map(member => member.amounts[0].range));
      expect(retained.map(member => member.limits?.[0].amount?.value)).toEqual(config.caps.length ? config.caps : [undefined, undefined]);
      expect(dosage).toEqual(before);
    }
  });
});


describe("shared quantities retain exact fixed member bounds", () => {
  const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 6 };
  it.each([
    { label: "fixed first", amounts: [1, [2, 3]], total: 4 },
    { label: "fixed last", amounts: [[2, 3], 1], total: 4 },
    { label: "fixed between ranges", amounts: [[1, 2], 5, [2, 3]], total: 8 },
    { label: "all fixed", amounts: [1, 5, 2], total: 6 },
    { label: "all ranged", amounts: [[1, 2], [2, 3]], total: 5 }
  ])("admits and allocates the actual quantities: $label", ({ amounts, total }) => {
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: amounts.map((amount, index) => ({
      kind: "administration", sourceMember: index,
      amounts: [typeof amount === "number" ? { quantity: { value: amount, unit: "tab" } }
        : { range: { low: { value: amount[0], unit: "tab" }, high: { value: amount[1], unit: "tab" } } }],
      schedule: { recurrence: { clocks: [["08:00:00", "14:00:00", "20:00:00"][index]], count: 1,
        sharedCount: { groupId: "two-uses", countMax: 2 } } },
      limits: [{ scope: "period", amount: { value: 9, unit: "tab" }, period: { value: 24, unit: "h" } }]
    })) }] };
    const projected = projectCanonicalCourse(course);
    for (const dosage of [course, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
      const before = structuredClone(dosage);
      expect(nextDueDoses(dosage, query)).toEqual(["2026-01-05T08:00:00+00:00", "2026-01-05T14:00:00+00:00"]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: "d" }).totalUnits).toBe(total);
      expect(importCanonicalCourse(dosage).stages[0].administrations.map(member => member.amounts))
        .toMatchObject(course.stages[0].administrations.map(member => member.amounts));
      expect(dosage).toEqual(before);
    }
  });
  it.each([15, 17, 30])("retains fixed-only supply over %s days", days => {
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [1, 2].map((value, index) => ({
      kind: "administration", amounts: [{ quantity: { value, unit: "tab" } }],
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: Unit.Day,
        clocks: [index ? "20:00:00" : "08:00:00"],
        sharedCount: { groupId: "fixed-course", countMax: days * 2 } } }
    })) }] };
    const projected = projectCanonicalCourse(course);
    for (const dosage of [course, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
      const before = structuredClone(dosage);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: days, durationUnit: "d" }).totalUnits).toBe(days * 3);
      expect(nextDueDoses(dosage, { ...query, limit: days * 2 })).toHaveLength(days * 2);
      expect(dosage).toEqual(before);
    }
  });
  it.each([true, false])("keeps fixed volume independent of a duration range: %s", ranged => {
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [100, 200].map((value, index) => ({
      kind: "administration", amounts: [{ quantity: { value, unit: "mL" } }],
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: Unit.Day,
        clocks: [index ? "20:00:00" : "08:00:00"], sharedCount: { groupId: "infusion-course", countMax: 30 },
        ...(ranged ? { occurrenceDurationRange: { low: { value: 1, unit: "h" }, high: { value: 2, unit: "h" } } }
          : { occurrenceDuration: 1, occurrenceDurationUnit: Unit.Hour }) } }
    })) }] };
    const projected = projectCanonicalCourse(course);
    for (const dosage of [course, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
      const before = structuredClone(dosage);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 15, durationUnit: "d" }).totalUnits).toBe(4500);
      expect(nextDueDoses(dosage, { ...query, limit: 30 })).toHaveLength(30);
      expect(dosage).toEqual(before);
    }
  });

});


describe("shared quantity comparison units", () => {
  const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 2 };
  it.each([
    { label: "fixed mg and g", low: [100, 0.2], high: undefined, units: ["mg", "g"], cap: 500, capUnit: "mg", total: 300, unit: "mg", count: 2 },
    { label: "fixed g and mg", low: [0.2, 100], high: undefined, units: ["g", "mg"], cap: 0.5, capUnit: "g", total: 0.3, unit: "g", count: 2 },
    { label: "ranged mg and g", low: [100, 0.2], high: [200, 0.3], units: ["mg", "g"], cap: 400, capUnit: "mg", total: 400, unit: "mg", count: 2 },
    { label: "ranged g and mg", low: [0.1, 200], high: [0.2, 300], units: ["g", "mg"], cap: 0.4, capUnit: "g", total: 0.4, unit: "g", count: 2 },
    { label: "fixed then ranged", low: [100, 0.2], high: [undefined, 0.3], units: ["mg", "g"], cap: 400, capUnit: "mg", total: 400, unit: "mg", count: 2 },
    { label: "one-use largest actual amount", low: [100, 0.2], high: [undefined, 0.3], units: ["mg", "g"], cap: 400, capUnit: "mg", total: 0.3, unit: "g", count: 1 },
    { label: "fixed mL and L", low: [100, 0.2], high: undefined, units: ["mL", "L"], cap: 500, capUnit: "mL", total: 300, unit: "mL", count: 2 }
  ])("compares quantities without rewriting authored units: $label", config => {
    const course: CanonicalCourse = { kind: "course", instruction: config.label, stages: [{ administrations: config.low.map((value, index) => {
      const quantity = { value, unit: config.units[index] }, high = config.high?.[index];
      return { kind: "administration", amounts: [high === undefined ? { quantity }
        : { range: { low: quantity, high: { value: high, unit: config.units[index] } } }],
        schedule: { recurrence: { clocks: [index ? "20:00:00" : "08:00:00"], count: 1,
          sharedCount: { groupId: "two-quantities", countMax: config.count } } },
        limits: [{ scope: "period", amount: { value: config.cap, unit: config.capUnit }, period: { value: 24, unit: "h" } }] };
    }) }] };
    const wire = projectCanonicalCourse(course);
    for (const dosage of [course, JSON.parse(JSON.stringify(wire.fhir)), JSON.parse(JSON.stringify(wire.fhirNext))]) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, query)).toEqual((config.count === 1 ? ["08"] : ["08", "20"])
        .map(hour => `2026-01-05T${hour}:00:00+00:00`));
      const supply = calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: "d" });
      expect(supply.totalUnits).toBeCloseTo(config.total, 9);
      expect(supply.unit).toBe(config.unit);
      const restored = importCanonicalCourse(dosage);
      expect(restored.stages[0].administrations.map(member => member.amounts))
        .toMatchObject(course.stages[0].administrations.map(member => member.amounts));
      expect(restored.instruction).toBe(config.label);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });
  it("keeps uncapped count-only timestamps independent of product-strength conversion", () => {
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: ["tab", "mL"].map((unit, index) => ({
      kind: "administration", amounts: [{ quantity: { value: 1, unit } }],
      schedule: { recurrence: { clocks: [index ? "20:00:00" : "08:00:00"], count: 1,
        sharedCount: { groupId: "two-uses", countMax: 2 } } }
    })) }] };
    const wire = projectCanonicalCourse(course);
    for (const dosage of [course, JSON.parse(JSON.stringify(wire.fhir)), JSON.parse(JSON.stringify(wire.fhirNext))])
      expect(nextDueDoses(dosage, query)).toEqual(["2026-01-05T08:00:00+00:00", "2026-01-05T20:00:00+00:00"]);
  });
});


describe("shared measured infusion quantities", () => {
  const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 2 };
  it.each(["rate", "ratio", "fixed-then-rate", "variable-duration"] as const)(
    "shares the existing measured quantity for %s", form => {
      const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [100, 500].map((value, index) => {
        const unit = index && form !== "rate" ? "L" : "mL", scale = unit === "L" ? 0.001 : 1;
        const amount = form === "fixed-then-rate" && !index ? { quantity: { value, unit } }
          : form === "ratio" ? { rateRatio: { numerator: { value: value * scale, unit }, denominator: { value: 1, unit: "h" } } }
          : { rate: { value: value * scale, unit: unit + "/h" } };
        return { kind: "administration", amounts: [amount],
          schedule: { recurrence: { clocks: [index ? "20:00:00" : "08:00:00"], count: 1,
            sharedCount: { groupId: "two-infusions", countMax: 2 },
            ...(form === "variable-duration" ? { occurrenceDurationRange: { low: { value: 1, unit: "h" }, high: { value: 2, unit: "h" } } }
              : { occurrenceDuration: 1, occurrenceDurationUnit: Unit.Hour }) } },
          limits: [{ scope: "period", amount: { value: 900, unit: "mL" }, period: { value: 24, unit: "h" } }] };
      }) }] };
      const wire = projectCanonicalCourse(course);
      for (const dosage of [course, JSON.parse(JSON.stringify(wire.fhir)), JSON.parse(JSON.stringify(wire.fhirNext))]) {
        const before = JSON.stringify(dosage);
        expect(nextDueDoses(dosage, query)).toEqual(["2026-01-05T08:00:00+00:00", "2026-01-05T20:00:00+00:00"]);
        const supply = calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: "d" });
        expect(supply.totalUnits).toBeCloseTo(form === "variable-duration" ? 900 : 600, 9);
        expect(supply.unit).toBe("mL");
        expect(importCanonicalCourse(dosage).stages[0].administrations.map(member => member.amounts))
          .toMatchObject(course.stages[0].administrations.map(member => member.amounts));
        expect(JSON.stringify(dosage)).toBe(before);
      }
    });
});


describe("converted maxima and repeated civil duration ownership", () => {
  const query = { from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 8 };
  const views = (course: CanonicalCourse) => {
    const wire = projectCanonicalCourse(course);
    return [course, JSON.parse(JSON.stringify(wire.fhir)), JSON.parse(JSON.stringify(wire.fhirNext))];
  };
  it.each([false, true])("retains a strict converted lifetime maximum in either order: %s", reverse => {
    const limits: NonNullable<CanonicalAdministration["limits"]> = [
      { scope: "lifetime", amount: { value: 0.009, unit: "mg" } },
      { scope: "lifetime", amount: { value: 9, unit: "ug", comparator: "<" } }
    ];
    if (reverse) limits.reverse();
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{ kind: "administration",
      amounts: [{ quantity: { value: 0.003, unit: "mg" } }], limits,
      schedule: { recurrence: { count: 3, clocks: ["08:00:00"], frequency: 1, period: 1, periodUnit: Unit.Day } }
    }] }] };
    for (const dosage of views(course)) {
      const before = JSON.stringify(dosage);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 3, durationUnit: "d" }).totalUnits).toBeCloseTo(0.006, 12);
      expect(importCanonicalCourse(dosage).stages[0].administrations[0].limits).toMatchObject(limits);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });
  it.each(["scalar", "range", "anchored-range"] as const)("repeats a %s in civil days across spring DST", form => {
    const range = { low: { value: 1, unit: "d" }, high: { value: 2, unit: "d" } };
    const member: CanonicalAdministration = { kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
      ...(form === "anchored-range" ? { anchoredLength: { range } } : {}),
      schedule: { recurrence: { clocks: ["08:30:00"], frequency: 1, period: 1, periodUnit: Unit.Day,
        ...(form === "scalar" ? { courseLength: { value: 2, unit: "d" } } : form === "range" ? { courseLengthRange: range } : {}) } } };
    const course: CanonicalCourse = { kind: "course", stages: [{ count: 2, administrations: [member] }] };
    const options = { from: "2026-03-07T14:00:00Z", orderedAt: "2026-03-07T14:00:00Z", timeZone: "America/New_York", limit: 8 };
    for (const dosage of views(course)) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, options)).toEqual([8, 9, 10, 11].map(day => `2026-03-${String(day).padStart(2, "0")}T08:30:00-04:00`));
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 6, durationUnit: "d" }).totalUnits).toBe(4);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });
  it("keeps the course time-zone diagnostic on its scalar fast path", () => {
    const source: FhirR6DosageInstruction = { step: [{ component: [{ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: Unit.Day } } }] }] };
    const options = { dosage: source, from: query.from, durationValue: 1, durationUnit: "d" as const };
    expect(() => calculateTotalUnits(options)).toThrow(expect.objectContaining({ code: "time-zone-required" }));
    expect(calculateTotalUnits({ ...options, timeZone: "UTC" }).totalUnits).toBe(1);
    expect(calculateTotalUnits({ ...options, config: { timeZone: "UTC" } }).totalUnits).toBe(1);
  });
  it.each([false, true])("aggregates registered nano- and microliters without altering their units: %s", reverse => {
    const quantities = [{ value: 1000, system: "http://unitsofmeasure.org", code: "nL", unit: "nL" },
      { value: 1, system: "http://unitsofmeasure.org", code: "uL", unit: "uL" }];
    if (reverse) quantities.reverse();
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: quantities.map((quantity, i) => ({
      kind: "administration", amounts: [{ quantity }], schedule: { recurrence: { count: 1, clocks: [i ? "20:00:00" : "08:00:00"] } }
    })) }] };
    for (const dosage of views(course)) {
      const before = JSON.stringify(dosage);
      const total = calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: "d" });
      expect(total.totalUnits).toBeCloseTo(reverse ? 2 : 2000, 9);
      expect(total.unit).toBe(reverse ? "uL" : "nL");
      expect(importCanonicalCourse(dosage).stages[0].administrations.map(member => member.amounts![0].quantity))
        .toMatchObject(quantities);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });
});

describe("calendar admission and treatment origin ownership", () => {
  const query = { from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 2 };
  it("inherits a bare day's month and year from the same date donor", () => {
    const source = "Take 1 tablet on 30 Dec 2026, 1, 2 Jan 2027 at 08:00", parsed = parsePublicSig(source);
    const options = { ...query, from: "2026-12-30T00:00:00Z", orderedAt: "2026-12-30T00:00:00Z", limit: 4 };
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].schedule?.explicitEvents).toEqual(["2026-12-30", "2027-01-01", "2027-01-02"]);
      expect(nextDueDoses(input, options)).toEqual([
        "2026-12-30T08:00:00+00:00", "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 5, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 3, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(input).toEqual(before);
    }
  });
  it.each([false, true])("spends a weekly position only after rolling-cap admission, prior dose: %s", withPrior => {
    const r5: FhirDosage = {
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: Unit.Week,
        dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday], timeOfDay: ["09:00:00"] } },
      maxDosePerPeriod: [{ numerator: { value: 1, unit: "tab" }, denominator: { value: 24, unit: "h" } }]
    };
    const course = importCanonicalCourse(r5), projected = projectCanonicalCourse(course);
    const options = { ...query, priorDoseTimes: withPrior ? ["2026-01-04T20:00:00Z"] : [] };
    for (const input of [course, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
      const before = structuredClone(input);
      expect(nextDueDoses(input, options)).toEqual([
        withPrior ? "2026-01-08T09:00:00+00:00" : "2026-01-05T09:00:00+00:00",
        "2026-01-12T09:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(input).toEqual(before);
    }
  });
  it.each([2, 36, 60])("checks both supply-window fences for a duration range ending at %s hours", high => {
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [{ kind: "administration", amounts: [{ quantity: { value: 100, unit: "mL" } }],
        schedule: { recurrence: { count: 1, clocks: ["08:00:00"],
          occurrenceDurationRange: { low: { value: 1, unit: "h" }, high: { value: high, unit: "h" } } } } }] },
      { administrations: [{ kind: "administration", amounts: [{ quantity: { value: 50, unit: "mL" } }],
        schedule: { recurrence: { count: 1, clocks: ["22:00:00"] } } }] }
    ] };
    const projected = projectCanonicalCourse(course);
    for (const input of [course, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
      const before = structuredClone(input);
      const calculate = (from: string) => calculateTotalUnits({ dosage: input, ...query,
        orderedAt: "2026-01-05T08:00:00Z", from, durationValue: 1, durationUnit: Unit.Day });
      expect(() => calculate("2026-01-05T00:00:00Z")).toThrow(/duration range.*unresolved/i);
      if (high < 60) expect(calculate("2026-01-07T00:00:00Z")).toMatchObject({ totalUnits: 0, unit: "mL" });
      else expect(() => calculate("2026-01-07T00:00:00Z")).toThrow(/duration range.*unresolved/i);
      expect(input).toEqual(before);
    }
  });
  it("carries a civil-day origin through an implicit phase and a pause", () => {
    const source = "From day 3, take 1 tablet daily at 08:00 for 2 days, then take 2 tablets daily at 08:00 for 2 days, then stop for 1 day, then take 3 tablets daily at 06:00";
    const parsed = parsePublicSig(source);
    const options = { ...query, from: "2026-01-05T08:00:00Z", orderedAt: "2026-01-05T08:00:00Z", limit: 6 };
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages[2].start).toMatchObject({ anchor: "treatment-day-start", displacement: { value: 7, unit: "d" } });
      expect(nextDueDoses(input, options)).toEqual([
        "2026-01-07T08:00:00+00:00", "2026-01-08T08:00:00+00:00",
        "2026-01-09T08:00:00+00:00", "2026-01-10T08:00:00+00:00",
        "2026-01-12T06:00:00+00:00", "2026-01-13T06:00:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 8, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 12, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(input).toEqual(before);
    }
  });
  it.each([false, true])("retains the correct BID identity with authored clocks: %s", explicit => {
    const source = `Take 1 tablet BID${explicit ? " at 08:00 and 20:00" : ""}`, parsed = parsePublicSig(source);
    const options = { ...query, frequencyDefaults: { byCode: { BID: ["07:00", "19:00"] } } };
    for (const input of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages[0].administrations[0].schedule?.code?.coding).toContainEqual({
        system: explicit ? "urn:ezmedicationinput:CodeSystem:timing-shorthand" : "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
        code: "BID"
      });
      expect(nextDueDoses(input, options)).toEqual((explicit ? ["08:00", "20:00"] : ["07:00", "19:00"])
        .map(clock => `2026-01-05T${clock}:00+00:00`));
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(2);
      expect(course.instruction).toBe(source);
      expect(input).toEqual(before);
    }
  });
});

describe("review runtime weekly allowance and counted pause ownership", () => {
  const query = { from: "2026-01-05T00:00:00Z", orderedAt: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 6 };
  const views = (course: CanonicalCourse) => {
    const projected = projectCanonicalCourse(course);
    return [course, structuredClone(projected.fhir), structuredClone(projected.fhirNext)];
  };
  const weekly = (cap: number, weeks = 1): FhirDosage => ({
    doseAndRate: [{ doseRange: { low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } } }],
    timing: { repeat: { frequency: 1, period: weeks, periodUnit: Unit.Week,
      dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday], timeOfDay: ["09:00:00"] } },
    maxDosePerPeriod: [{ numerator: { value: cap, unit: "tab" }, denominator: { value: 48, unit: "h" } }]
  });
  it.each([
    { recorded: false, cap: 2, weeks: 1 }, { recorded: true, cap: 2, weeks: 1 },
    { recorded: true, cap: 3, weeks: 1 }, { recorded: false, cap: 2, weeks: 2 },
    { recorded: true, cap: 2, weeks: 2 }
  ])("selects a complete weekly range only after admission: %j", ({ recorded, cap, weeks }) => {
    const options = { ...query, priorDoseTimes: recorded ? ["2026-01-04T09:00:00Z"] : [] };
    for (const dosage of views(importCanonicalCourse(weekly(cap, weeks)))) {
      const before = structuredClone(dosage);
      // Thursday can supply the upper dose even when Monday fits only the lower dose.
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 7 * weeks, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab", quantityKind: "maximum" });
      expect(nextDueDoses(dosage, { ...options, limit: 1 })).toEqual([
        recorded && cap === 2 ? "2026-01-08T09:00:00+00:00" : "2026-01-05T09:00:00+00:00"
      ]);
      expect(dosage).toEqual(before);
    }
  });
  it.each([false, true])("retains the weekly allowance on a late query, recorded Monday: %s", recorded => {
    for (const dosage of views(importCanonicalCourse(weekly(2)))) {
      const options = { ...query, from: "2026-01-08T00:00:00Z",
        priorDoseTimes: recorded ? ["2026-01-05T09:00:00Z"] : [] };
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe(0);
      expect(nextDueDoses(dosage, { ...options, limit: 1 })).toEqual(["2026-01-12T09:00:00+00:00"]);
    }
  });
  it.each(["for 3 doses", "for 3 days"])("keeps a terminal two-day HOLD after a phase %s", length => {
    const source = `Take 1 tablet daily at 08:00 ${length}, then HOLD for 2 days, then take 2 tablets daily at 08:00`;
    const parsed = parsePublicSig(source);
    for (const dosage of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(dosage), course = importCanonicalCourse(dosage);
      if (length === "for 3 doses")
        expect(course.stages[1].start).toMatchObject({ anchor: "previous-phase-end", displacement: { value: 2, unit: "d" } });
      expect(nextDueDoses(dosage, query)).toEqual([5, 6, 7, 10, 11, 12].map(day =>
        `2026-01-${String(day).padStart(2, "0")}T08:00:00+00:00`));
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 7, unit: "tab" });
      expect(course.instruction).toBe(source);
      expect(dosage).toEqual(before);
    }
  });

  it.each(["course-cycle", "stage-repeat", "shared-count"] as const)(
    "uses the same admitted weekly range in a %s", form => {
      const original = importCanonicalCourse(weekly(2));
      const member = original.stages[0].administrations[0];
      const stage = { ...original.stages[0],
        end: { anchor: "treatment-start" as const, displacement: { value: 7, unit: "d" } },
        ...(form === "stage-repeat" ? { count: 2 } : {}),
        administrations: form === "shared-count" ? [{ ...member, schedule: { ...member.schedule,
          recurrence: { ...member.schedule!.recurrence, sharedCount: { groupId: "weekly", count: 1 } } } }] : [member]
      };
      const course: CanonicalCourse = { ...original, stages: [stage],
        ...(form === "course-cycle" ? { cycleInterval: { value: 7, unit: "d" }, cycleCount: 2 } : {}) };
      const options = { ...query, priorDoseTimes: ["2026-01-04T09:00:00Z"], limit: 2 };
      for (const dosage of views(course)) {
        const before = structuredClone(dosage);
        expect(calculateTotalUnits({ dosage, ...options, durationValue: 14, durationUnit: Unit.Day }))
          .toMatchObject({ totalUnits: form === "shared-count" ? 2 : 4, unit: "tab", quantityKind: "maximum" });
        expect(nextDueDoses(dosage, options)).toEqual(form === "shared-count"
          ? ["2026-01-08T09:00:00+00:00"]
          : ["2026-01-08T09:00:00+00:00", "2026-01-12T09:00:00+00:00"]);
        expect(dosage).toEqual(before);
      }
    }
  );

  it("retains non-weekly opportunities beside a weekly allowance in one shared range plan", () => {
    const sharedCount = { groupId: "mixed-weekly", count: 2 };
    const member: CanonicalAdministration = { kind: "administration",
      amounts: [{ range: { low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } } }],
      limits: [{ scope: "period", amount: { value: 3, unit: "tab" }, period: { value: 7, unit: "d" } }],
      schedule: { recurrence: { sharedCount, frequency: 1, period: 1, periodUnit: Unit.Week,
        dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday], clocks: ["09:00:00"] } } };
    const course: CanonicalCourse = { kind: "course", stages: [{
      end: { anchor: "treatment-start", displacement: { value: 7, unit: "d" } }, administrations: [
        member, { ...member, schedule: { recurrence: { sharedCount, frequency: 1, period: 1,
          periodUnit: Unit.Day, clocks: ["20:00:00"] } } }
      ]
    }] };
    for (const dosage of views(course)) {
      const before = structuredClone(dosage);
      // Two administrations can share three tablets without treating the
      // daily member as another use of the weekly member's own frequency.
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 3, unit: "tab", quantityKind: "maximum" });
      expect(dosage).toEqual(before);
    }
  });
  it("retains counted completion without a terminal pause", () => {
    const parsed = parsePublicSig("Take 1 tablet daily at 08:00 for 3 doses, then take 2 tablets daily at 08:00");
    for (const dosage of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      expect(nextDueDoses(dosage, query)).toEqual([5, 6, 7, 8, 9, 10].map(day =>
        `2026-01-${String(day).padStart(2, "0")}T08:00:00+00:00`));
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: Unit.Day }).totalUnits).toBe(11);
    }
  });
});

describe("review runtime long weekly capacity and PRN history", () => {
  const origin = "2026-01-05T00:00:00Z";
  const forms = ["ordinary", "course-cycle", "stage-repeat", "shared-count"] as const;
  type Form = typeof forms[number];
  const courseFor = (form: Form, weeks: number, cap = 3, asNeeded = false, scalar = false): CanonicalCourse => ({
    kind: "course",
    ...(form === "course-cycle" ? { cycleInterval: { value: 7, unit: "d" }, cycleCount: weeks } : {}),
    stages: [{
      ...(form !== "ordinary" ? { end: { anchor: "treatment-start" as const,
        displacement: { value: form === "shared-count" ? weeks * 7 : 7, unit: "d" } } } : {}),
      ...(form === "stage-repeat" ? { count: weeks } : {}),
      administrations: [{
        kind: "administration", asNeeded,
        amounts: [scalar ? { quantity: { value: 2, unit: "tab" } } :
          { range: { low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } } }],
        limits: [{ scope: "period", amount: { value: cap, unit: "tab" }, period: { value: 48, unit: "h" } }],
        schedule: { recurrence: { frequency: 1, period: 1, periodUnit: Unit.Week,
          dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday], clocks: ["09:00:00"],
          ...(form === "shared-count" ? { sharedCount: { groupId: "weekly", count: weeks } } : {})
        } }
      }]
    }]
  });
  const views = (course: CanonicalCourse) => {
    const projected = projectCanonicalCourse(course);
    return [course, structuredClone(projected.fhir), structuredClone(projected.fhirNext)];
  };
  it.each([12, 16, 17, 26].flatMap(weeks => forms.map(form => ({ weeks, form }))))(
    "proves the $form weekly upper bound at $weeks weeks without subset enumeration", ({ weeks, form }) => {
      const course = courseFor(form, weeks);
      for (const dosage of views(course)) {
        const before = structuredClone(dosage);
        // At most one two-tablet administration per week bounds supply by 2N.
        // Thursday Jan 8 followed by Mondays attains 2N: every gap is at least
        // 96 hours, including separation from the recorded Sunday dose.
        expect(calculateTotalUnits({ dosage, from: origin, orderedAt: origin,
          durationValue: weeks * 7, durationUnit: Unit.Day, timeZone: "UTC",
          priorDoseTimes: ["2026-01-04T09:00:00Z"] }))
          .toMatchObject({ totalUnits: 2 * weeks, unit: "tab", quantityKind: "maximum" });
        expect(dosage).toEqual(before);
      }
    }
  );
  it.each([
    { cap: 2, recorded: true, scalar: false },
    { cap: 3, recorded: false, scalar: false },
    { cap: 3, recorded: true, scalar: true }
  ])("retains the opposing long-window admission control: %j", ({ cap, recorded, scalar }) => {
    for (const dosage of views(courseFor("ordinary", 12, cap, false, scalar))) {
      expect(calculateTotalUnits({ dosage, from: origin, orderedAt: origin,
        durationValue: 84, durationUnit: Unit.Day, timeZone: "UTC",
        priorDoseTimes: recorded ? ["2026-01-04T09:00:00Z"] : [] }).totalUnits).toBe(24);
    }
  });
  it.each(forms.flatMap(form => [false, true].flatMap(asNeeded =>
    ["none", "sunday", "monday"].map(history => ({ form, asNeeded, history })))))(
    "spends only the appropriate prior weekly slot: $form PRN=$asNeeded history=$history",
    ({ form, asNeeded, history }) => {
      const priorDoseTimes = history === "none" ? [] :
        [history === "sunday" ? "2026-01-04T09:00:00Z" : "2026-01-05T09:00:00Z"];
      // A recorded Monday spends the current weekly slot. Scheduled Monday
      // is inferred only without actual history; an unused PRN opportunity is
      // not an administration. Sunday's rolling cap rejects scheduled Monday.
      const available = history !== "monday" && (asNeeded || history === "sunday");
      for (const dosage of views(courseFor(form, 2, 2, asNeeded))) {
        const before = structuredClone(dosage);
        const options = { from: "2026-01-08T00:00:00Z", orderedAt: origin,
          timeZone: "UTC", priorDoseTimes, limit: 1 };
        expect(calculateTotalUnits({ dosage, ...options, durationValue: 3, durationUnit: Unit.Day }).totalUnits)
          .toBe(available ? 2 : 0);
        expect(nextDueDoses(dosage, options)).toEqual([
          available ? "2026-01-08T09:00:00+00:00" : "2026-01-12T09:00:00+00:00"
        ]);
        expect(dosage).toEqual(before);
      }
    }
  );

  it.each([false, true].flatMap(scalar => [false, true].flatMap(explicitClock =>
    [false, true].flatMap(capped => [false, true].map(recorded =>
      ({ scalar, explicitClock, capped, recorded }))))))(
    "shares PRN history across concrete and default clock consumers: %j",
    ({ scalar, explicitClock, capped, recorded }) => {
      const course = courseFor("ordinary", 2, 2, true, scalar);
      const member = course.stages[0].administrations[0];
      if (!capped) member.limits = undefined;
      if (!explicitClock) member.schedule!.recurrence!.clocks = undefined;
      const clock = explicitClock ? "09:00:00" : "00:00:00";
      const options = { from: "2026-01-08T00:00:00Z", orderedAt: origin, timeZone: "UTC",
        priorDoseTimes: recorded ? ["2026-01-05T" + clock + "Z"] : [], limit: 1 };
      for (const dosage of views(course)) {
        const before = structuredClone(dosage);
        expect(calculateTotalUnits({ dosage, ...options, durationValue: 3, durationUnit: Unit.Day }).totalUnits)
          .toBe(recorded ? 0 : 2);
        expect(nextDueDoses(dosage, options)).toEqual([
          (recorded ? "2026-01-12T" : "2026-01-08T") + clock + "+00:00"
        ]);
        expect(dosage).toEqual(before);
      }
    }
  );

  const actualHistoryCases = [
    ...forms.flatMap(form => [false, true].flatMap(scalar =>
      ["none", "on-clock", "late", "prior-week"].map(history =>
        ({ form, scalar, explicitClock: true, asNeeded: true, history })))),
    ...[false, true].flatMap(scalar =>
      ["none", "on-clock", "late", "prior-week"].map(history =>
        ({ form: "ordinary" as Form, scalar, explicitClock: false, asNeeded: true, history }))),
    ...[false, true].flatMap(scalar => [false, true].flatMap(explicitClock =>
      ["none", "on-clock", "late", "prior-week"].map(history =>
        ({ form: "ordinary" as Form, scalar, explicitClock, asNeeded: false, history }))))
  ];
  it.each(actualHistoryCases)("reserves actual weekly use independently of the clock: %j", scenario => {
    const { form, scalar, explicitClock, asNeeded, history } = scenario;
    const course = courseFor(form, 2, 3, asNeeded, scalar);
    const member = course.stages[0].administrations[0];
    member.limits = undefined;
    if (!explicitClock) member.schedule!.recurrence!.clocks = undefined;
    const clock = explicitClock ? "09:00:00" : "00:00:00";
    const priorDoseTimes = history === "none" ? [] : [history === "prior-week"
      ? "2026-01-04T09:00:00Z" : history === "on-clock"
        ? "2026-01-05T" + clock + "Z"
        : "2026-01-05T" + (explicitClock ? "10:00:00" : "01:00:00") + "Z"];
    const available = asNeeded && (history === "none" || history === "prior-week");
    for (const dosage of views(course)) {
      const before = structuredClone(dosage);
      const options = { from: "2026-01-08T00:00:00Z", orderedAt: origin,
        timeZone: "UTC", priorDoseTimes, limit: 1 };
      expect(nextDueDoses(dosage, options)).toEqual([
        (available ? "2026-01-08T" : "2026-01-12T") + clock + "+00:00"
      ]);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 3, durationUnit: Unit.Day }).totalUnits)
        .toBe(available ? 2 : 0);
      expect(dosage).toEqual(before);
    }
  });
  it.each([false, true].flatMap(scalar =>
    ["none", "prior-period", "first-week", "second-week"].map(history => ({ scalar, history }))))(
    "reserves actual use across the complete two-week source period: %j", ({ scalar, history }) => {
      const course = courseFor("ordinary", 4, 3, true, scalar);
      const member = course.stages[0].administrations[0];
      member.limits = undefined;
      member.schedule!.recurrence!.period = 2;
      const priorDoseTimes = history === "none" ? [] : [history === "prior-period"
        ? "2026-01-04T10:00:00Z" : history === "first-week"
          ? "2026-01-05T10:00:00Z" : "2026-01-12T10:00:00Z"];
      const available = history === "none" || history === "prior-period";
      for (const dosage of views(course)) {
        const options = { from: "2026-01-15T00:00:00Z", orderedAt: origin,
          timeZone: "UTC", priorDoseTimes, limit: 1 };
        expect(nextDueDoses(dosage, options)).toEqual([
          available ? "2026-01-15T09:00:00+00:00" : "2026-01-19T09:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage, ...options, durationValue: 3, durationUnit: Unit.Day }).totalUnits)
          .toBe(available ? 2 : 0);
      }
    }
  );
  it.each([false, true].flatMap(scalar => [1, 2].map(recorded => ({ scalar, recorded }))))(
    "reserves each actual use when authored frequency fills every nominal slot: %j", ({ scalar, recorded }) => {
      const course = courseFor("ordinary", 2, 3, true, scalar);
      const member = course.stages[0].administrations[0];
      member.limits = undefined;
      member.schedule!.recurrence!.frequency = 2;
      const options = { from: "2026-01-08T00:00:00Z", orderedAt: origin, timeZone: "UTC", limit: 1,
        priorDoseTimes: ["2026-01-05T10:00:00Z", "2026-01-05T11:00:00Z"].slice(0, recorded) };
      for (const dosage of views(course)) {
        expect(nextDueDoses(dosage, options)).toEqual([
          recorded === 1 ? "2026-01-08T09:00:00+00:00" : "2026-01-12T09:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage, ...options, durationValue: 3, durationUnit: Unit.Day }).totalUnits)
          .toBe(recorded === 1 ? 2 : 0);
      }
    }
  );

  it.each(forms.flatMap(form => [false, true].flatMap(scalar =>
    [false, true].map(recorded => ({ form, scalar, recorded })))))(
    "carries the same actual-history period through administration displacement: %j", ({ form, scalar, recorded }) => {
      const course = courseFor(form, 2, 3, true, scalar);
      const member = course.stages[0].administrations[0];
      member.limits = undefined;
      member.delayMinutes = 30;
      const options = { from: "2026-01-08T00:00:00Z", orderedAt: origin, timeZone: "UTC", limit: 1,
        priorDoseTimes: recorded ? ["2026-01-05T10:30:00Z"] : [] };
      for (const dosage of views(course)) {
        const before = structuredClone(dosage);
        expect(nextDueDoses(dosage, options)).toEqual([
          recorded ? "2026-01-12T09:30:00+00:00" : "2026-01-08T09:30:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage, ...options, durationValue: 3, durationUnit: Unit.Day }).totalUnits)
          .toBe(recorded ? 0 : 2);
        expect(dosage).toEqual(before);
      }
    }
  );
  it.each([false, true])("spends a displaced shared weekly slot once without history, scalar=%s", scalar => {
    const course = courseFor("shared-count", 2, 3, true, scalar);
    const member = course.stages[0].administrations[0];
    member.limits = undefined;
    member.delayMinutes = 30;
    const options = { from: origin, orderedAt: origin, timeZone: "UTC", limit: 2 };
    for (const dosage of views(course)) {
      expect(nextDueDoses(dosage, options)).toEqual([
        "2026-01-05T09:30:00+00:00", "2026-01-12T09:30:00+00:00"
      ]);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 7, durationUnit: Unit.Day }).totalUnits).toBe(2);
    }
  });
});


describe("review 89b execution timing: delayed predecessor terminal pause", () => {
  it.each([
    { length: "1 day", days: 1, doses: 4 },
    { length: "1 week", days: 7, doses: 28 },
    { length: "1.5 days", days: 1.5, doses: 6 }
  ])("starts the terminal pause at actual $length completion", ({ length, days, doses }) => {
    for (const delay of [0, 6]) {
      const parsed = parsePublicSig(`Take 1 tablet ${delay ? "in 6 hours " : ""}every 6 hours for ${length}, then stop for 2 days, then take 2 tablets every 6 hours`);
      const origin = Date.parse("2027-01-01T00:00:00Z");
      const end = origin + delay * 3600000 + days * 86400000;
      const successor = end + 2 * 86400000;
      const iso = (time: number) => new Date(time).toISOString().replace(".000Z", "+00:00");
      const expected = Array.from({ length: doses }, (_, index) => iso(origin + (delay + index * 6) * 3600000))
        .concat([iso(successor), iso(successor + 6 * 3600000)]);
      const windowDays = Math.ceil(days) + 3;
      const finalPhaseDoses = Math.ceil((origin + windowDays * 86400000 - successor) / (6 * 3600000));
      for (const input of [parsed.meta.canonical.course, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const options = { ...BASE_OPTIONS, orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z" };
        expect(nextDueDoses(input, { ...options, limit: expected.length })).toEqual(expected);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: windowDays, durationUnit: Unit.Day }))
          .toMatchObject({ totalUnits: doses + 2 * finalPhaseDoses, unit: "tab" });
        // Query during the pause: it must not move the predecessor's origin.
        const from = iso(successor - 6 * 3600000);
        expect(nextDueDoses(input, { ...options, from, limit: 2 })).toEqual([iso(successor), iso(successor + 6 * 3600000)]);
        expect(calculateTotalUnits({ dosage: input, ...options, from, durationValue: 1, durationUnit: Unit.Day }))
          .toMatchObject({ totalUnits: 6, unit: "tab" });
      }
    }
  });

  it.each(["fronted", "trailing"])("uses actual completion for a delayed %s dated predecessor", position => {
    for (const delay of [0, 6]) {
      const first = `take 1 tablet ${delay ? "in 6 hours " : ""}every 6 hours`;
      const text = position === "fronted"
        ? `Starting 2027-01-01, ${first} for 1 day, then stop for 2 days, then take 2 tablets every 6 hours`
        : `${first} starting 2027-01-01 for 1 day, then stop for 2 days, then take 2 tablets every 6 hours`;
      const parsed = parsePublicSig(text);
      const firstDoses = [0, 6, 12, 18].map(hour => new Date(Date.parse("2027-01-01T00:00:00Z") + (hour + delay) * 3600000)
        .toISOString().replace(".000Z", "+00:00"));
      const resumed = delay ? "2027-01-04T06:00:00+00:00" : "2027-01-04T00:00:00+00:00";
      for (const input of [parsed.meta.canonical.course, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
        const options = { ...BASE_OPTIONS, orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z" };
        expect(nextDueDoses(input, { ...options, limit: 5 })).toEqual([...firstDoses, resumed]);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 4, durationUnit: Unit.Day }))
          .toMatchObject({ totalUnits: delay ? 10 : 12, unit: "tab" });
        expect(nextDueDoses(input, { ...options, from: "2027-01-04T00:00:00Z", limit: 1 })).toEqual([resumed]);
      }
    }
  });

  it("retains the counted predecessor's exclusive completion before its pause", () => {
    const parsed = parsePublicSig("Take 1 tablet in 6 hours every 6 hours for 3 doses, then stop for 2 days, then take 2 tablets every 6 hours");
    for (const input of [parsed.meta.canonical.course, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const options = { ...BASE_OPTIONS, orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z" };
      expect(nextDueDoses(input, { ...options, limit: 5 })).toEqual([
        "2027-01-01T06:00:00+00:00", "2027-01-01T12:00:00+00:00", "2027-01-01T18:00:00+00:00",
        "2027-01-03T18:00:00.001+00:00", "2027-01-04T00:00:00.001+00:00"
      ]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 4, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 13, unit: "tab" });
    }
  });
});


describe("review 89b followup timing: display-only daily execution", () => {
  const cases: { name: string; code?: NonNullable<FhirDosage["timing"]>["code"]; frequency?: number;
    authoredClock?: string; configuredClock?: string; expectedClock: string }[] = [
    { name: "period only", expectedClock: "09:00" },
    { name: "display text", code: { text: "Once daily" }, expectedClock: "09:00" },
    { name: "opaque display text", code: { text: "Clinic daily order" }, expectedClock: "09:00" },
    { name: "display-only coding", code: { coding: [{ display: "Clinic daily order" }] }, expectedClock: "09:00" },
    { name: "explicit frequency", code: { text: "Once daily" }, frequency: 1, expectedClock: "09:00" },
    { name: "authored clock", code: { text: "Once daily" }, authoredClock: "07:00:00", expectedClock: "07:00" },
    { name: "registered daily code", code: { text: "Once daily", coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "QD" }] }, expectedClock: "09:00" },
    { name: "opaque local code", code: { coding: [{ system: "urn:clinic:timing", code: "WARD-DAILY" }] }, expectedClock: "09:00" },
    { name: "configured local code", code: { text: "Once daily", coding: [{ system: "urn:clinic:timing", code: "WARD-DAILY" }] }, configuredClock: "11:00", expectedClock: "11:00" },
    { name: "configured explicit frequency", code: { coding: [{ system: "urn:clinic:timing", code: "WARD-DAILY" }] }, frequency: 1, configuredClock: "11:00", expectedClock: "11:00" },
    { name: "authored clock over configured code", code: { coding: [{ system: "urn:clinic:timing", code: "WARD-DAILY" }] }, authoredClock: "07:00:00", configuredClock: "11:00", expectedClock: "07:00" }
  ];
  it.each(cases)("preserves the daily clock for $name", ({ code, frequency, authoredClock, configuredClock, expectedClock }) => {
    const raw: FhirDosage[] = [{ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: {
      repeat: { period: 1, periodUnit: Unit.Day, ...(frequency === undefined ? {} : { frequency }),
        ...(authoredClock ? { timeOfDay: [authoredClock] } : {}) }, ...(code ? { code } : {})
    } }];
    const native = importCanonicalCourse(raw), projection = projectCanonicalCourse(native);
    const config = configuredClock ? { frequencyDefaults: { byCode: { "WARD-DAILY": [configuredClock] } } } : undefined;
    for (const input of [structuredClone(raw), native, structuredClone(projection.fhirNext)]) {
      const options = { ...BASE_OPTIONS, orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", config };
      expect(nextDueDoses(input, { ...options, limit: 2 })).toEqual([
        `2026-01-05T${expectedClock}:00+00:00`, `2026-01-06T${expectedClock}:00+00:00`
      ]);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 8, durationUnit: Unit.Hour }))
        .toMatchObject({ totalUnits: expectedClock === "07:00" ? 1 : 0, unit: "tab" });
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 1, unit: "tab" });
      const returned = projectCanonicalCourse(importCanonicalCourse(input)).fhir[0];
      expect(returned.timing?.code).toEqual(code);
      expect(returned.timing?.repeat).toMatchObject({ period: 1, periodUnit: Unit.Day });
      if (frequency !== undefined) expect(returned.timing?.repeat?.frequency).toBe(frequency);
    }
  });
  it("keeps a display-only label from changing an elapsed interval", () => {
    const raw: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { period: 6, periodUnit: Unit.Hour }, code: { text: "Clinic interval" } } };
    expect(nextDueDoses(raw, { ...BASE_OPTIONS, orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", limit: 3 }))
      .toEqual(["2026-01-05T00:00:00+00:00", "2026-01-05T06:00:00+00:00", "2026-01-05T12:00:00+00:00"]);
  });
});

describe("review 89b followup timing: dependent duration-range opportunities", () => {
  it.each([false, true])("resumes supply after an authored global fence despite an uncertain infusion (explicit start=%s)", explicitStart => {
    const boundary: CanonicalBoundary = { anchor: "treatment-start", displacement: { value: 24, unit: "h" } };
    const dose = (clock: string): CanonicalAdministration => ({
      kind: "administration", amounts: [{ quantity: { value: 1, unit: "mg" } }],
      schedule: { recurrence: { frequency: 1, period: 1, periodUnit: Unit.Day, clocks: [clock] } }
    });
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [{ kind: "administration", amounts: [{ rate: { value: 5, unit: "mg/h" } }],
        schedule: { recurrence: { count: 1, frequency: 1, period: 1, periodUnit: Unit.Day,
          clocks: ["08:00:00"], occurrenceDuration: 1, occurrenceDurationMax: 2, occurrenceDurationUnit: Unit.Hour } } }] },
      { end: boundary, administrations: [dose("12:00:00")] },
      { ...(explicitStart ? { start: boundary } : {}), administrations: [dose("09:00:00")] }
    ] };
    const projected = projectCanonicalCourse(course);
    for (const input of [course, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
      const before = JSON.stringify(input), query = { dosage: input, ...BASE_OPTIONS,
        orderedAt: "2026-01-01T08:00:00Z", from: "2026-01-02T08:00:00Z",
        durationValue: 4, durationUnit: Unit.Hour };
      // Both possible infusion completions precede the same authored Jan2 fence.
      // The independently dated 09:00 dose contributes 1mg in this window.
      expect(calculateTotalUnits(query)).toMatchObject({ totalUnits: 1, unit: "mg" });
      expect(calculateTotalUnits({ ...query, durationValue: 30, durationUnit: Unit.Minute }))
        .toMatchObject({ totalUnits: 0, unit: "mg" });
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence)
        .toMatchObject({ occurrenceDuration: 1, occurrenceDurationMax: 2 });
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("counts invariant untimed supply before resuming beyond the same known global fence", () => {
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [{ kind: "administration", amounts: [{ rate: { value: 5, unit: "mg/h" } }],
        schedule: { recurrence: { count: 1, clocks: ["08:00:00"],
          occurrenceDuration: 1, occurrenceDurationMax: 2, occurrenceDurationUnit: Unit.Hour } } }] },
      { end: { anchor: "treatment-start", displacement: { value: 24, unit: "h" } },
        administrations: [{ kind: "administration", amounts: [{ quantity: { value: 2, unit: "mg" } }],
          asNeeded: true, schedule: { recurrence: { count: 1 } } }] },
      { administrations: [{ kind: "administration", amounts: [{ quantity: { value: 1, unit: "mg" } }],
        schedule: { recurrence: { frequency: 1, period: 1, periodUnit: Unit.Day, clocks: ["09:00:00"] } } }] }
    ] };
    const projected = projectCanonicalCourse(course);
    for (const input of [course, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
      const before = JSON.stringify(input);
      expect(calculateTotalUnits({ dosage: input, ...BASE_OPTIONS,
        orderedAt: "2026-01-01T08:00:00Z", from: "2026-01-01T12:00:00Z",
        durationValue: 24, durationUnit: Unit.Hour }))
        .toMatchObject({ totalUnits: 3, unit: "mg", quantityKind: "maximum" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });

  it("counts an invariant untimed PRN successor without choosing an infusion completion", () => {
    const raw: FhirR6DosageInstruction = { step: [
      { component: [{ doseAndRate: [{ rateQuantity: { value: 20, unit: "mL/h" } }], timing: { repeat: {
        count: 1, frequency: 1, period: 1, periodUnit: Unit.Day, timeOfDay: ["08:00:00"],
        duration: 1, durationMax: 2, durationUnit: Unit.Hour
      } } }] },
      { component: [{ doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }],
        asNeeded: true, timing: { repeat: { count: 1 } } }] }
    ] };
    const native = importCanonicalCourse(raw), projected = projectCanonicalCourse(native);
    for (const input of [raw, native, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
      const before = JSON.stringify(input), query = { ...BASE_OPTIONS,
        orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T12:00:00Z" };
      expect(nextDueDoses(input, { ...query, limit: 5 })).toEqual([]);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 12, durationUnit: Unit.Hour }))
        .toMatchObject({ totalUnits: 10, unit: "mL", quantityKind: "maximum" });
      // At09:30 the loading may still be running; do not select an endpoint
      // or invent a due timestamp to spend the successor's PRN allowance.
      expect(() => calculateTotalUnits({ dosage: input, ...query, from: "2026-01-01T09:30:00Z",
        durationValue: 15, durationUnit: Unit.Minute }))
        .toThrow(expect.objectContaining({ code: "course-duration-unresolved" }));
      expect(projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step[0].component[0].timing?.repeat)
        .toMatchObject({ duration: 1, durationMax: 2, durationUnit: Unit.Hour });
      expect(JSON.stringify(input)).toBe(before);
    }
    // Every possible 09:00-10:00 opening has expired before noon when the
    // independently supplied PRN successor has a one-hour elapsed course.
    const expiredRaw = structuredClone(raw);
    expiredRaw.step[1].component[0].timing!.repeat!.boundsDuration = { value: 1, unit: Unit.Hour };
    const expiredNative = importCanonicalCourse(expiredRaw), expiredProjected = projectCanonicalCourse(expiredNative);
    for (const input of [expiredRaw, expiredNative,
      structuredClone(expiredProjected.fhir), structuredClone(expiredProjected.fhirNext)]) {
      const before = JSON.stringify(input);
      expect(calculateTotalUnits({ dosage: input, ...BASE_OPTIONS,
        orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T12:00:00Z",
        durationValue: 12, durationUnit: Unit.Hour })).toMatchObject({ totalUnits: 0, unit: "mL" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it.each([
    { name: "first interior", duration: 1, maximum: 3, from: "2026-01-01T09:50:00Z", total: undefined },
    { name: "next-day interior", duration: 1, maximum: 3, from: "2026-01-02T09:50:00Z", total: undefined },
    { name: "next-day endpoint", duration: 1, maximum: 3, from: "2026-01-02T09:00:00Z", total: undefined },
    { name: "outside every possible grid", duration: 1, maximum: 3, from: "2026-01-02T12:00:00Z", total: 0 },
    { name: "exact one hour", duration: 1, maximum: undefined, from: "2026-01-02T09:50:00Z", total: 0 },
    { name: "exact two hours", duration: 2, maximum: undefined, from: "2026-01-02T09:50:00Z", total: 10 },
    { name: "exact three hours", duration: 3, maximum: undefined, from: "2026-01-02T09:50:00Z", total: 0 }
  ])("retains uncertainty only where a dose is possible: $name", ({ duration, maximum, from, total }) => {
    // Independent fixture: loading starts08:00, ends09:00–11:00, then10mL q24h.
    const raw: FhirR6DosageInstruction = { step: [
      { component: [{ doseAndRate: [{ rateQuantity: { value: 20, unit: "mL/h" } }], timing: { repeat: {
        count: 1, frequency: 1, period: 1, periodUnit: Unit.Day, timeOfDay: ["08:00:00"],
        duration, durationUnit: Unit.Hour, ...(maximum === undefined ? {} : { durationMax: maximum })
      } } }] },
      { component: [{ doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }],
        timing: { repeat: { frequency: 1, period: 24, periodUnit: Unit.Hour } } }] }
    ] };
    const native = importCanonicalCourse(raw), projected = projectCanonicalCourse(native);
    for (const input of [structuredClone(raw), native, structuredClone(projected.fhir)]) {
      const options = { ...BASE_OPTIONS, orderedAt: "2026-01-01T00:00:00Z", from };
      const query = { dosage: input, ...options, durationValue: 20, durationUnit: Unit.Minute };
      if (total === undefined) expect(() => calculateTotalUnits(query))
        .toThrow(expect.objectContaining({ code: "course-duration-unresolved" }));
      else expect(calculateTotalUnits(query)).toMatchObject({ totalUnits: total, unit: "mL" });
      const inside = nextDueDoses(input, { ...options, limit: 2 }).filter(stamp =>
        Date.parse(stamp) >= Date.parse(from) && Date.parse(stamp) < Date.parse(from) + 20 * 60000);
      expect(inside).toEqual(total === 10 ? ["2026-01-02T10:00:00+00:00"] : []);
      const returned = projectCanonicalCourse(importCanonicalCourse(input)).fhirNext.step![0].component[0].timing?.repeat;
      expect(returned?.duration).toBe(duration);
      expect(returned?.durationMax).toBe(maximum);
    }
  });
});


describe("review 89b followup timing: later interval duration witnesses", () => {
  it.each([
    { name: "minute interval", period: 1440, unit: Unit.Minute, from: "2026-01-02T09:50:00Z", unresolved: true },
    { name: "second interval", period: 86400, unit: Unit.Second, from: "2026-01-02T09:50:00Z", unresolved: true },
    { name: "same-day later interval", period: 12, unit: Unit.Hour, from: "2026-01-01T21:50:00Z", unresolved: true },
    { name: "two-day elapsed interval", period: 48, unit: Unit.Hour, from: "2026-01-03T09:50:00Z", unresolved: true },
    { name: "two-day civil interval", period: 2, unit: Unit.Day, from: "2026-01-03T09:50:00Z", unresolved: true },
    { name: "remaining second dose", period: 24, unit: Unit.Hour, count: 2, from: "2026-01-02T09:50:00Z", unresolved: true },
    { name: "completed single dose", period: 24, unit: Unit.Hour, count: 1, from: "2026-01-02T09:50:00Z", unresolved: false },
    { name: "completed two-dose course", period: 24, unit: Unit.Hour, count: 2, from: "2026-01-03T09:50:00Z", unresolved: false },
    { name: "independent noon clock", period: 1, unit: Unit.Day, clock: "12:00:00", from: "2026-01-02T09:50:00Z", unresolved: false }
  ])("reuses admission and finite counts for $name", ({ period, unit, count, clock, from, unresolved }) => {
    const raw: FhirR6DosageInstruction = { step: [
      { component: [{ doseAndRate: [{ rateQuantity: { value: 20, unit: "mL/h" } }], timing: { repeat: {
        count: 1, frequency: 1, period: 1, periodUnit: Unit.Day, timeOfDay: ["08:00:00"],
        duration: 1, durationMax: 3, durationUnit: Unit.Hour
      } } }] },
      { component: [{ doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }], timing: { repeat: {
        frequency: 1, period, periodUnit: unit, ...(count === undefined ? {} : { count }),
        ...(clock ? { timeOfDay: [clock] } : {})
      } } }] }
    ] };
    const native = importCanonicalCourse(raw), projected = projectCanonicalCourse(native);
    for (const input of [structuredClone(raw), native, structuredClone(projected.fhir)]) {
      const before = JSON.stringify(input);
      const query = { dosage: input, ...BASE_OPTIONS, orderedAt: "2026-01-01T00:00:00Z", from,
        durationValue: 20, durationUnit: Unit.Minute };
      if (unresolved) expect(() => calculateTotalUnits(query))
        .toThrow(expect.objectContaining({ code: "course-duration-unresolved" }));
      else expect(calculateTotalUnits(query)).toMatchObject({ totalUnits: 0, unit: "mL" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it("retains the typed duration range through a later maintenance opportunity", () => {
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [{ kind: "administration", amounts: [{ rate: { value: 20, unit: "mL/h" } }],
        schedule: { recurrence: { count: 1, clocks: ["08:00:00"], occurrenceDurationRange: {
          low: { value: 1, unit: "h" }, high: { value: 3, unit: "h" }
        } } } }] },
      { administrations: [{ kind: "administration", amounts: [{ quantity: { value: 10, unit: "mL" } }],
        schedule: { recurrence: { frequency: 1, period: 24, periodUnit: Unit.Hour } } }] }
    ] };
    for (const input of [course, structuredClone(courseToR5(course)), structuredClone(courseToR6(course))]) {
      const before = JSON.stringify(input);
      expect(() => calculateTotalUnits({ dosage: input, ...BASE_OPTIONS, orderedAt: "2026-01-01T00:00:00Z",
        from: "2026-01-02T09:50:00Z", durationValue: 20, durationUnit: Unit.Minute }))
        .toThrow(expect.objectContaining({ code: "course-duration-unresolved" }));
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("review 89b followup timing: eligible calendar slices after a duration range", () => {
  const windows = [
    { name: "first Friday crossing", period: 24, weekday: FhirDayOfWeek.Friday, orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-01T23:50:00Z", due: "2026-01-02T00:00:00+00:00" },
    { name: "first Friday opening", period: 24, weekday: FhirDayOfWeek.Friday, orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-02T00:00:00Z", due: "2026-01-02T00:00:00+00:00" },
    { name: "24-hour Friday", period: 24, weekday: FhirDayOfWeek.Friday, orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-08T23:50:00Z", due: "2026-01-09T00:00:00+00:00" },
    { name: "48-hour Friday", period: 48, weekday: FhirDayOfWeek.Friday, orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-15T23:50:00Z", due: "2026-01-16T00:00:00+00:00" },
    { name: "168-hour Friday", period: 168, weekday: FhirDayOfWeek.Friday, orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-08T23:50:00Z", due: "2026-01-09T00:00:00+00:00" },
    { name: "24-hour Saturday", period: 24, weekday: FhirDayOfWeek.Saturday, orderedAt: "2026-01-02T00:00:00Z", from: "2026-01-09T23:50:00Z", due: "2026-01-10T00:00:00+00:00" }
  ];
  const inputFor = (period: number, weekday: FhirDayOfWeek, duration: "range" | number, maximum = 3): FhirR6DosageInstruction => ({ step: [
    { component: [{ doseAndRate: [{ rateQuantity: { value: 20, unit: "mL/h" } }], timing: { repeat: {
      count: 1, frequency: 1, period: 1, periodUnit: Unit.Day, timeOfDay: ["22:00:00"],
      duration: duration === "range" ? 1 : duration, durationUnit: Unit.Hour, ...(duration === "range" ? { durationMax: maximum } : {})
    } } }] },
    { component: [{ doseAndRate: [{ doseQuantity: { value: 10, unit: "mL" } }], timing: {
      repeat: { frequency: 1, period, periodUnit: Unit.Hour, dayOfWeek: [weekday] }
    } }] }
  ] });
  it.each(windows.flatMap(window => (["range", 1, 2, 3] as const).map(duration => ({ ...window, duration }))))(
    "admits the eligible query slice for $name and duration $duration", ({ period, weekday, orderedAt, from, due, duration }) => {
    const raw = inputFor(period, weekday, duration), native = importCanonicalCourse(raw), projected = projectCanonicalCourse(native);
    for (const input of [structuredClone(raw), native, structuredClone(projected.fhir)]) {
      const before = JSON.stringify(input), options = { orderedAt, from, timeZone: "UTC" };
      const query = { dosage: input, ...options, durationValue: 20, durationUnit: Unit.Minute };
      if (duration === "range") expect(() => calculateTotalUnits(query))
        .toThrow(expect.objectContaining({ code: "course-duration-unresolved" }));
      else expect(calculateTotalUnits(query)).toMatchObject({ totalUnits: duration === 2 ? 10 : 0, unit: "mL" });
      const inside = nextDueDoses(input, { ...options, limit: 3 }).filter(at =>
        Date.parse(at) >= Date.parse(from) && Date.parse(at) < Date.parse(from) + 20 * 60000);
      expect(inside).toEqual(duration === 2 ? [due] : []);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it.each(["range", 2] as const)("retains an interior Friday when endpoint grids are excluded (%s)", duration => {
    const raw = inputFor(168, FhirDayOfWeek.Friday, duration, 48), native = importCanonicalCourse(raw), projected = projectCanonicalCourse(native);
    for (const input of [structuredClone(raw), native, structuredClone(projected.fhir)]) {
      const query = { dosage: input, orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-09T00:00:00Z",
        timeZone: "UTC", durationValue: 10, durationUnit: Unit.Minute };
      if (duration === "range") expect(() => calculateTotalUnits(query))
        .toThrow(expect.objectContaining({ code: "course-duration-unresolved" }));
      else expect(calculateTotalUnits(query)).toMatchObject({ totalUnits: 10, unit: "mL" });
    }
  });
  it("retains an empty window ending exactly at the eligible weekday boundary", () => {
    const raw = inputFor(24, FhirDayOfWeek.Friday, "range"), native = importCanonicalCourse(raw), projected = projectCanonicalCourse(native);
    for (const input of [structuredClone(raw), native, structuredClone(projected.fhir)]) {
      expect(calculateTotalUnits({ dosage: input, orderedAt: "2026-01-01T00:00:00Z", from: "2026-01-08T23:50:00Z",
        timeZone: "UTC", durationValue: 10, durationUnit: Unit.Minute })).toMatchObject({ totalUnits: 0, unit: "mL" });
    }
  });
});


describe("review65 runtime: supplied names and calendar phase ownership", () => {
  const views = (course: CanonicalCourse) => {
    const projected = projectCanonicalCourse(course);
    return [course, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))];
  };
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 8 };
  it.each([
    { text: "heart rate", expected: "heart rate" }, { text: "hr", expected: "hr" },
    { text: "Heart rate", expected: "Heart rate" }, { text: undefined, expected: "hr" },
    { text: "sbp", expected: "hr" }
  ])("preserves a compatible supplied measurement key: $text", ({ text, expected }) => {
    const input: FhirR6DosageInstruction = { step: [{ component: [{
      condition: [{ code: { ...(text === undefined ? {} : { text }), coding: [{ system: "http://loinc.org", code: "8867-4" }] },
        operation: "lt", valueQuantity: { value: 60 } }],
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: Unit.Day, timeOfDay: ["08:00:00"] } }
    }] }] };
    const before = structuredClone(input);
    for (const dosage of [input, ...views(importCanonicalCourse(input))]) {
      const condition = importCanonicalCourse(dosage).stages[0].administrations[0].predicate!;
      expect(condition).toMatchObject({ kind: "measurement", name: expected, operation: "lt", value: 60 });
      const evaluateCondition = (value: MedicationCondition) => evaluateMedicationCondition(value, { [expected]: 55 });
      expect(evaluateCondition(condition)).toBe(true);
      expect(calculateTotalUnits({ dosage, ...query, evaluateCondition, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(1);
    }
    expect(input).toEqual(before);
  });
  it.each([false, true])("keeps a clockless optional date from erasing a finite recurrence (PRN=%s)", prn => {
    const source = `Take 1 tablet daily for 7 days, then take 2 tablets on January 3, 2027${prn ? " as needed for pain" : ""}`;
    const parsed = parsePublicSig(source);
    for (const dosage of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(dosage);
      expect(calculateTotalUnits({ dosage, ...query, from: "2027-01-04T00:00:00Z", durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(prn ? 1 : 0);
      expect(nextDueDoses(dosage, { ...query, from: "2027-01-04T00:00:00Z", limit: 1 })).toEqual(prn ? ["2027-01-04T09:00:00+00:00"] : []);
      expect(importCanonicalCourse(dosage).instruction).toBe(source);
      expect(dosage).toEqual(before);
    }
  });
  it("uses a later unconditional opening beside an earlier optional member", () => {
    const parsed = parsePublicSig("Take 1 tablet daily for 7 days, then take 2 tablets on January 3, 2027 as needed for pain and take 3 tablets on January 5, 2027");
    for (const dosage of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      expect(importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.recurrence?.calendarWindow?.end).toBe("2027-01-04");
      for (const [from, total] of [["2027-01-04T00:00:00Z", 1], ["2027-01-05T00:00:00Z", 3], ["2027-01-06T00:00:00Z", 0]] as const)
        expect(calculateTotalUnits({ dosage, ...query, from, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(total);
    }
  });
  it.each([false, true])("opens the next dose at actual delayed completion (dated=%s)", dated => {
    const source = `${dated ? "Starting January 1, 2027, " : ""}instill 1 drop OD in 6 hours every 6 hours for 1 day, then instill 2 drops OD every 6 hours`;
    const parsed = parsePublicSig(source);
    for (const dosage of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(dosage);
      for (const [hour, total] of [["00", 1], ["06", 2]] as const)
        expect(calculateTotalUnits({ dosage, ...query, from: `2027-01-02T${hour}:00:00Z`, durationValue: 1, durationUnit: Unit.Hour }).totalUnits).toBe(total);
      expect(dosage).toEqual(before);
    }
  });
  it.each([false, true].flatMap(dated => [0, 6].flatMap(delay => ["", " through January 1, 2027",
    " until January 1, 2027", " for 1 day", " through January 3, 2027"].map(ending => ({ dated, delay, ending })))))
    ("keeps a parallel replacement cut independent of predecessor displacement: %j", ({ dated, delay, ending }) => {
    const source = `${dated ? "Starting January 1, 2027, " : ""}instill 1 drop OD${delay ? " in 6 hours" : ""} every 6 hours${ending}, then instill 2 drops OD starting January 2, 2027 every 6 hours; instill 1 drop OS daily`;
    const parsed = parsePublicSig(source);
    for (const dosage of [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext)]) {
      const before = structuredClone(dosage);
      expect(calculateTotalUnits({ dosage, ...query, from: "2027-01-01T18:00:00Z", durationValue: 1, durationUnit: Unit.Hour }).totalUnits).toBe(1);
      for (const from of ["2027-01-02T00:00:00Z", "2027-01-02T06:00:00Z"])
        expect(calculateTotalUnits({ dosage, ...query, from, durationValue: 1, durationUnit: Unit.Hour }).totalUnits).toBe(2);
      expect(calculateTotalUnits({ dosage, ...query, from: "2027-01-02T09:00:00Z", durationValue: 1, durationUnit: Unit.Hour }).totalUnits).toBe(1);
      expect(dosage).toEqual(before);
    }
  });
});


describe("review65 runtime: bounded conditional supply", () => {
  const views = (course: CanonicalCourse) => { const p = projectCanonicalCourse(course);
    return [course, JSON.parse(JSON.stringify(p.fhir)), JSON.parse(JSON.stringify(p.fhirNext))]; };
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
  it.each([false, true])("retains an untimed PRN allowance with its condition (guard=%s)", guarded => {
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{ kind: "administration", asNeeded: true,
      ...(guarded ? { predicate: { kind: "state" as const, name: "symptoms persist", expected: true, text: "symptoms persist" } } : {}),
      amounts: [{ quantity: { value: 1, unit: "tab" } }], schedule: { recurrence: { count: 1 } }
    }] }] };
    for (const dosage of views(course)) {
      const before = structuredClone(dosage), options = { ...query, from: "2027-01-01T12:00:00Z", dosage, durationValue: 1, durationUnit: Unit.Day };
      expect(nextDueDoses(dosage, options)).toEqual([]);
      expect(calculateTotalUnits(options)).toMatchObject({ totalUnits: 1, unit: "tab", quantityKind: "maximum" });
      expect(calculateTotalUnits({ ...options, priorCount: 1 }).totalUnits).toBe(0);
      expect(calculateTotalUnits({ ...options, priorDoseTimes: ["2027-01-01T09:00:00Z"] }).totalUnits).toBe(0);
      if (guarded) {
        let calls = 0;
        expect(calculateTotalUnits({ ...options, evaluateCondition: () => { calls++; return false; } }).totalUnits).toBe(1);
        expect(calls).toBe(0);
      }
      expect(dosage).toEqual(before);
    }
  });
  it.each([
    { from: "2027-01-01T12:00:00Z", duration: 1, maximum: 2, expected: 0 },
    { from: "2027-01-01T08:50:00Z", duration: 1, maximum: 2, expected: undefined },
    { from: "2027-01-01T08:50:00Z", duration: 1, maximum: undefined, expected: 10 },
    { from: "2027-01-01T08:50:00Z", duration: 2, maximum: undefined, expected: 0 },
    { from: "2027-01-02T12:00:00Z", duration: 1, maximum: 2, expected: 0 }
  ])("retains uncertainty outside a proven fixed-clock gap: %j", ({ from, duration, maximum, expected }) => {
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{ kind: "administration",
      amounts: [{ rate: { value: 10, unit: "mL/h" } }], schedule: { recurrence: { count: 1, clocks: ["07:30:00"],
        occurrenceDuration: duration, occurrenceDurationMax: maximum, occurrenceDurationUnit: Unit.Hour } } }] },
      { administrations: [{ kind: "administration", amounts: [{ quantity: { value: 10, unit: "mL" } }],
        schedule: { recurrence: { frequency: 1, period: 1, periodUnit: Unit.Day, clocks: ["09:00:00"] } } }] }] };
    for (const dosage of views(course)) {
      const before = structuredClone(dosage), options = { ...query, dosage, from, durationValue: 20, durationUnit: Unit.Minute };
      if (expected === undefined) expect(() => calculateTotalUnits(options)).toThrow(expect.objectContaining({ code: "course-duration-unresolved" }));
      else expect(calculateTotalUnits(options)).toMatchObject({ totalUnits: expected, unit: "mL" });
      expect(dosage).toEqual(before);
    }
  });
});


describe("review65 runtime: displaced event history owns its source period", () => {
  const origin = "2026-01-05T00:00:00Z";
  const forms = ["ordinary", "counted", "course-cycle", "stage-repeat", "shared-count"] as const;
  it.each(forms.flatMap(form => [false, true].map(range => ({ form, range }))))(
    "reserves a matched prior opportunity once for $form range=$range", ({ form, range }) => {
      const course: CanonicalCourse = { kind: "course",
        ...(form === "course-cycle" ? { cycleInterval: { value: 21, unit: "d" }, cycleCount: 2 } : {}),
        stages: [{ ...(form === "course-cycle" || form === "stage-repeat" ? {
          end: { anchor: "treatment-start" as const, displacement: { value: 21, unit: "d" } } } : {}),
          ...(form === "stage-repeat" ? { count: 2 } : {}), administrations: [{ kind: "administration", asNeeded: true,
            amounts: [range ? { range: { low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } } }
              : { quantity: { value: 1, unit: "tab" } }],
            schedule: { recurrence: { frequency: 1, period: 1, periodUnit: Unit.Week,
              dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday], anchors: [EventTiming["Before Sleep"]], offset: 30,
              ...(form === "counted" ? { count: 6 } : {}),
              ...(form === "shared-count" ? { sharedCount: { groupId: "review65-event-weekly", count: 6 } } : {})
            } } }] }] };
      const projected = projectCanonicalCourse(course);
      for (const dosage of [course, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
        const before = structuredClone(dosage);
        const query = { dosage, orderedAt: origin, from: "2026-01-13T00:00:00Z", timeZone: "UTC", limit: 1,
          eventClock: { HS: "00:15" }, priorDoseTimes: ["2026-01-11T23:45:00Z"] };
        expect(nextDueDoses(dosage, query)).toEqual(["2026-01-18T23:45:00+00:00"]);
        expect(calculateTotalUnits({ ...query, durationValue: 4, durationUnit: Unit.Day }).totalUnits).toBe(0);
        expect(dosage).toEqual(before);
      }
    });
  it.each([
    { name: "unused opportunity", clock: "00:15", history: [], next: "2026-01-14T23:45:00+00:00", total: 1 },
    { name: "prior period", clock: "00:15", history: ["2026-01-07T23:45:00Z"], next: "2026-01-14T23:45:00+00:00", total: 1 },
    { name: "unmatched actual Sunday", clock: "00:15", history: ["2026-01-11T22:00:00Z"], next: "2026-01-14T23:45:00+00:00", total: 1 },
    { name: "unmatched actual Monday", clock: "00:15", history: ["2026-01-12T10:00:00Z"], next: "2026-01-18T23:45:00+00:00", total: 0 },
    { name: "same-day matched use", clock: "22:00", history: ["2026-01-12T21:30:00Z"], next: "2026-01-19T21:30:00+00:00", total: 0 }
  ])("retains the existing history policy for $name", ({ clock, history, next, total }) => {
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{ kind: "administration", asNeeded: true,
      amounts: [{ quantity: { value: 1, unit: "tab" } }], schedule: { recurrence: { frequency: 1, period: 1, periodUnit: Unit.Week,
        dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday], anchors: [EventTiming["Before Sleep"]], offset: 30 } } }] }] };
    const projected = projectCanonicalCourse(course);
    for (const dosage of [course, structuredClone(projected.fhir), structuredClone(projected.fhirNext)]) {
      const query = { dosage, orderedAt: origin, from: "2026-01-13T00:00:00Z", timeZone: "UTC", limit: 1,
        eventClock: { HS: clock }, priorDoseTimes: history };
      expect(nextDueDoses(dosage, query)).toEqual([next]);
      expect(calculateTotalUnits({ ...query, durationValue: 4, durationUnit: Unit.Day }).totalUnits).toBe(total);
    }
  });
});


describe("review65 runtime: bounded dated event offset ranges", () => {
  it.each([
    { name: "known breakfast gap", anchor: EventTiming["Before Breakfast"], clock: "08:00", from: "2027-01-01T12:00:00Z", total: 0 },
    { name: "possible breakfast range", anchor: EventTiming["Before Breakfast"], clock: "08:00", from: "2027-01-01T07:10:00Z", total: undefined },
    { name: "inclusive high endpoint", anchor: EventTiming["Before Breakfast"], clock: "08:00", from: "2027-01-01T07:30:00Z", total: undefined },
    { name: "after the high endpoint", anchor: EventTiming["Before Breakfast"], clock: "08:00", from: "2027-01-01T07:31:00Z", total: 0 },
    { name: "custom event excludes default range", anchor: EventTiming["Before Breakfast"], clock: "11:00", from: "2027-01-01T07:10:00Z", total: 0 },
    { name: "custom event retains its range", anchor: EventTiming["Before Breakfast"], clock: "11:00", from: "2027-01-01T10:10:00Z", total: undefined },
    { name: "prior-day range", anchor: EventTiming["Before Breakfast"], clock: "00:15", from: "2026-12-31T23:30:00Z", total: undefined },
    { name: "after prior-day range", anchor: EventTiming["Before Breakfast"], clock: "00:15", from: "2027-01-01T00:00:00Z", total: 0 },
    { name: "after-event direction gap", anchor: EventTiming["After Breakfast"], clock: "08:00", from: "2027-01-01T07:30:00Z", total: 0 },
    { name: "after-event direction range", anchor: EventTiming["After Breakfast"], clock: "08:00", from: "2027-01-01T08:40:00Z", total: undefined },
    { name: "exact before-event offset", anchor: EventTiming["Before Breakfast"], clock: "08:00", from: "2027-01-01T07:20:00Z", total: 1, exact: true }
  ])("retains the supplied event bounds for $name", ({ anchor, clock, from, total, exact }) => {
    const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [{ kind: "administration",
      amounts: [{ quantity: { value: 1, unit: "tab" } }], schedule: { explicitEvents: ["2027-01-01"],
        recurrence: { anchors: [anchor], ...(exact ? { offset: 30 } : { offsetMin: 30, offsetMax: 60 }) } } }] }] };
    const p = projectCanonicalCourse(course);
    for (const dosage of [course, structuredClone(p.fhir), structuredClone(p.fhirNext)]) {
      const before = structuredClone(dosage), options = { dosage, from, orderedAt: "2026-12-31T00:00:00Z", timeZone: "UTC",
        eventClock: { CM: clock }, durationValue: 20, durationUnit: Unit.Minute };
      if (total === undefined) expect(() => calculateTotalUnits(options)).toThrow(expect.objectContaining({ code: "timing-required" }));
      else expect(calculateTotalUnits(options)).toMatchObject({ totalUnits: total, unit: "tab" });
      expect(importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.recurrence)
        .toMatchObject(exact ? { anchors: [anchor], offset: 30 } : { anchors: [anchor], offsetMin: 30, offsetMax: 60 });
      expect(dosage).toEqual(before);
    }
  });
});

describe("untimed finite capacity with quantity ceilings", () => {
  const query = { orderedAt: "2027-01-01T09:00:00Z", from: "2027-01-01T12:00:00Z",
    durationValue: 1, durationUnit: Unit.Day, timeZone: "UTC", limit: 1 };
  const views = (source: string) => {
    const parsed = parsePublicSig(source);
    return [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
  };

  it.each([
    { source: "Take 1 tablet once as needed for pain", expected: 1 },
    { source: "Take 1 tablet once as needed for pain, maximum 1 tablet per day", expected: 1 },
    { source: "Take 1–2 tablets once as needed for pain, maximum 1 tablet per day", expected: 1 },
    { source: "Take 1–2 tablets once as needed for pain, maximum 2 tablets per day", expected: 2 },
    { source: "Take 1–2 tablets once as needed for pain", expected: 2 },
    { source: "Take 1 tablet once as needed only if systolic BP > 120, maximum 1 tablet per day", expected: 1 }
  ])("retains the unused allowance and its applicable amount: $source", ({ source, expected }) => {
    for (const dosage of views(source)) {
      const before = JSON.stringify(dosage);
      expect(calculateTotalUnits({ ...query, dosage })).toMatchObject({ totalUnits: expected, unit: "tab", quantityKind: "maximum" });
      expect(calculateTotalUnits({ ...query, dosage, priorCount: 1 }).totalUnits).toBe(0);
      expect(calculateTotalUnits({ ...query, dosage, priorDoseTimes: ["2027-01-01T10:00:00Z"] }).totalUnits).toBe(0);
      expect(calculateTotalUnits({ ...query, dosage, from: "2027-01-01T00:00:00Z",
        durationValue: 8, durationUnit: Unit.Hour }).totalUnits).toBe(0);
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it.each([false, true])("keeps a generic callback separate from untimed capacity (period cap=%s)", capped => {
    const source = "Take 1 tablet once as needed only if systolic BP > 120" +
      (capped ? ", maximum 1 tablet per day" : "");
    for (const dosage of views(source)) for (const answer of [true, false, undefined]) {
      let calls = 0;
      const evaluateCondition = () => { calls++; return answer; };
      expect(calculateTotalUnits({ ...query, dosage, evaluateCondition })).toMatchObject({
        totalUnits: 1, quantityKind: "maximum" });
      expect(calculateTotalUnits({ ...query, dosage, evaluateCondition, priorCount: 1 }).totalUnits).toBe(0);
      expect(nextDueDoses(dosage, { ...query, evaluateCondition })).toEqual([]);
      expect(calls).toBe(0);
    }
  });

  it("retains a conflicting fixed dose and explains its unevaluated maximum", () => {
    for (const dosage of views("Take 2 tablets once as needed for pain, maximum 1 tablet per day")) {
      const before = JSON.stringify(dosage);
      const supply = calculateTotalUnits({ ...query, dosage });
      expect(supply).toMatchObject({ totalUnits: 2, unit: "tab", quantityKind: "maximum" });
      expect(supply.explanation).toContain("unevaluable maximum-dose constraint");
      expect(nextDueDoses(dosage, query)).toEqual([]);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

  it.each([
    { source: "Take 1 tablet once as needed for pain, maximum 1 tablet per day", expected: 1 },
    { source: "Take 1–2 tablets once as needed for pain, maximum 2 tablets per day", expected: 2 }
  ])("uses earlier history only for the rolling amount ceiling: $source", ({ source, expected }) => {
    for (const dosage of views(source)) {
      const options = { ...query, dosage, priorDoseTimes: ["2027-01-01T08:00:00Z"] };
      expect(calculateTotalUnits({ ...options, durationValue: 8, durationUnit: Unit.Hour }).totalUnits).toBe(0);
      expect(calculateTotalUnits(options).totalUnits).toBe(expected);
      expect(nextDueDoses(dosage, options)).toEqual([]);
    }
  });

  it("still evaluates a real clocked opportunity", () => {
    for (const dosage of views("Take 1 tablet at 14:00 as needed only if systolic BP > 120, maximum 1 tablet per day")) {
      for (const answer of [true, false, undefined]) {
        let calls = 0;
        const result = calculateTotalUnits({ ...query, dosage, evaluateCondition: (_condition, at) => {
          calls++; expect(at).toContain("T14:00:00"); return answer;
        } });
        expect(result.totalUnits).toBe(answer === true ? 1 : 0);
        expect(calls).toBe(1);
      }
    }
  });

  it("evaluates a source-certified calendar predicate for an untimed allowance", () => {
    for (const dosage of views("Take 1 tablet once as needed only on dialysis days, maximum 1 tablet per day")) {
      for (const answer of [true, false, undefined]) {
        let calls = 0;
        const result = calculateTotalUnits({ ...query, dosage, evaluateCondition: () => { calls++; return answer; } });
        expect(result.totalUnits).toBe(answer === true ? 1 : 0);
        expect(calls).toBeGreaterThan(0);
        expect(nextDueDoses(dosage, query)).toEqual([]);
      }
    }
  });
});


describe("finite untimed allowances across repeated capacity windows", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
    durationValue: 2, durationUnit: "d", timeZone: "UTC" } as const;
  const relative = (value: number) => ({ anchor: "treatment-start" as const, displacement: { value, unit: "d" } });
  const member = (): CanonicalAdministration => ({ kind: "administration", asNeeded: true,
    amounts: [{ quantity: { value: 1, unit: "tab" } }], schedule: { recurrence: { count: 1 } },
    limits: [{ scope: "period", amount: { value: 1, unit: "tab" }, period: { value: 1, unit: "d" } }] });
  const course = (cycle: boolean, administration = member()): CanonicalCourse => ({ kind: "course",
    ...(cycle ? { cycleInterval: { value: 1, unit: "d" }, cycleCount: 2 } : {}),
    stages: [{ start: relative(0), end: relative(1), ...(cycle ? {} : { count: 2 }),
      administrations: [administration] }] });
  const views = (source: CanonicalCourse) => {
    const wire = projectCanonicalCourse(source);
    return [source, JSON.parse(JSON.stringify(wire.fhir)), JSON.parse(JSON.stringify(wire.fhirNext))] as const;
  };
  for (const cycle of [false, true]) {
    it.each(["finite", "uncapped", "clocked", "occurrence-cap"] as const)(
      "retains %s allowances with course cycles=" + cycle, kind => {
        const administration = member();
        if (kind === "uncapped") administration.limits = undefined;
        if (kind === "clocked") administration.schedule!.recurrence!.clocks = ["14:00:00"];
        if (kind === "occurrence-cap") administration.schedule!.recurrence = {
          occurrenceCap: { max: 1, period: 1, periodUnit: Unit.Day }
        };
        for (const dosage of views(course(cycle, administration))) {
          const before = JSON.stringify(dosage);
          expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(2);
          expect(nextDueDoses(dosage, { ...query, limit: 4 })).toEqual(kind === "clocked"
            ? ["2027-01-01T14:00:00+00:00", "2027-01-02T14:00:00+00:00"] : []);
          expect(JSON.stringify(dosage)).toBe(before);
        }
      }
    );
    it("renews an explicitly repeated identified source with course cycles=" + cycle, () => {
      const administration = { ...member(), sourceMember: 0, phaseOrigin: { value: 0, unit: "d" } };
      for (const dosage of views(course(cycle, administration))) {
        expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(2);
        expect(nextDueDoses(dosage, { ...query, limit: 4 })).toEqual([]);
      }
    });
    it("respects binding rolling limits and per-window actual use with course cycles=" + cycle, () => {
      const administration = member();
      administration.limits![0].period = { value: 2, unit: "d" };
      for (const dosage of views(course(cycle, administration))) {
        expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(1);
        expect(calculateTotalUnits({ dosage, ...query, from: "2027-01-01T12:00:00Z",
          durationValue: 1.5, priorDoseTimes: ["2027-01-01T09:00:00Z"] }).totalUnits).toBe(0);
      }
      for (const dosage of views(course(cycle))) {
        expect(calculateTotalUnits({ dosage, ...query, from: "2027-01-01T12:00:00Z",
          durationValue: 1.5, priorDoseTimes: ["2027-01-01T09:00:00Z"] }).totalUnits).toBe(1);
        expect(calculateTotalUnits({ dosage, ...query, from: "2027-01-03T00:00:00Z" }).totalUnits).toBe(0);
      }
    });
    it("preserves each finite quota while maximizing a jointly limited range with course cycles=" + cycle, () => {
      const administration = member();
      administration.amounts = [{ range: { low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } } }];
      administration.limits = [{ scope: "period", amount: { value: 3, unit: "tab" }, period: { value: 2, unit: "d" } }];
      for (const dosage of views(course(cycle, administration))) {
        const before = JSON.stringify(dosage);
        expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(3);
        expect(calculateTotalUnits({ dosage, ...query, durationValue: 1 }).totalUnits).toBe(2);
        expect(nextDueDoses(dosage, { ...query, limit: 4 })).toEqual([]);
        expect(JSON.stringify(dosage)).toBe(before);
      }
    });
    it("adds the capacity remainder once beside actual timed members with course cycles=" + cycle, () => {
      const source = course(cycle);
      source.stages[0].administrations.push({ kind: "administration",
        amounts: [{ quantity: { value: 2, unit: "tab" } }],
        schedule: { recurrence: { count: 1, clocks: ["14:00:00"] } } });
      for (const dosage of views(source)) {
        expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(6);
        expect(nextDueDoses(dosage, { ...query, limit: 4 })).toEqual([
          "2027-01-01T14:00:00+00:00", "2027-01-02T14:00:00+00:00"
        ]);
      }
    });
  }
});


describe("finite untimed allowances across unrelated source cuts", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
    durationValue: 2, durationUnit: "d", timeZone: "UTC" } as const;
  const prefix = "Instill 1 drop OD once as needed for pain";
  const suffix = "; instill 1 drop OS daily for 1 day then 2 drops OS daily";
  const views = (source: string) => {
    const parsed = parsePublicSig(source);
    return [parsed.meta!.canonical!.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))] as const;
  };
  it.each([
    { name: "capped", source: prefix + ", maximum 1 drop per day" + suffix, expected: 4 },
    { name: "uncapped", source: prefix + suffix, expected: 4 },
    { name: "range", source: "Instill 1–2 drops OD once as needed for pain, maximum 2 drops per day" + suffix, expected: 5 },
    { name: "timed once", source: "Instill 1 drop OD once" + suffix, expected: 4, timed: true },
    { name: "no unrelated cut", source: prefix + ", maximum 1 drop per day; instill 1 drop OS daily", expected: 3 },
  ])("counts the original $name allowance once", ({ source, expected, timed }) => {
    for (const dosage of views(source)) {
      const before = JSON.stringify(dosage);
      expect(calculateTotalUnits({ dosage, ...query }).totalUnits, Array.isArray(dosage) ? "R5" : "stages" in dosage ? "native" : "R6").toBe(expected);
      expect(nextDueDoses(dosage, { ...query, limit: timed ? 3 : 2 })).toEqual([
        ...(timed ? ["2027-01-01T00:00:00+00:00"] : []),
        "2027-01-01T09:00:00+00:00", "2027-01-02T09:00:00+00:00"
      ]);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });
  it.each([false, true])("keeps unused later-only capacity and respects actual consumption, capped=%s", capped => {
    for (const dosage of views(prefix + (capped ? ", maximum 1 drop per day" : "") + suffix)) {
      const later = { ...query, from: "2027-01-02T00:00:00Z", durationValue: 1 };
      expect(calculateTotalUnits({ dosage, ...query, priorCount: 0 }).totalUnits).toBe(4);
      expect(calculateTotalUnits({ dosage, ...query, priorDoseTimes: ["2026-12-31T12:00:00Z"] }).totalUnits).toBe(4);
      expect(calculateTotalUnits({ dosage, ...later }).totalUnits).toBe(3);
      expect(calculateTotalUnits({ dosage, ...later, priorDoseTimes: ["2027-01-01T12:00:00Z"] }).totalUnits).toBe(2);
      expect(calculateTotalUnits({ dosage, ...later, priorCount: 1 }).totalUnits).toBe(2);
      expect(nextDueDoses(dosage, { ...later, limit: 1 })).toEqual(["2027-01-02T09:00:00+00:00"]);
    }
  });
  it("renews the original allowance in each explicit course cycle", () => {
    const native = parsePublicSig(prefix + ", maximum 1 drop per day" + suffix).meta.canonical.course;
    const source = { ...native, cycleInterval: { value: 2, unit: "d" }, cycleCount: 2 };
    const projected = projectCanonicalCourse(source);
    for (const dosage of [source, JSON.parse(JSON.stringify(projected.fhir)), JSON.parse(JSON.stringify(projected.fhirNext))])
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 4 }).totalUnits).toBe(8);
  });
  it("keeps independent original allowances separate", () => {
    const source = prefix + ", maximum 1 drop per day; instill 2 drops OU once as needed for pain" + suffix;
    for (const dosage of views(source))
      expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(8);
  });
});


describe("review5ca finite untimed counts", () => {
  it.each<{ name: string; count?: number; countMax?: number; guarded?: boolean; scheduled?: boolean; unresolved?: boolean }>([
    { name: "one PRN", count: 1 }, { name: "two PRN", count: 2 }, { name: "three PRN", count: 3 },
    { name: "one to three PRN", count: 1, countMax: 3 }, { name: "conditional two PRN", count: 2, guarded: true },
    { name: "unbounded PRN", unresolved: true }, { name: "untimed scheduled two", count: 2, scheduled: true, unresolved: true }
  ])("keeps finite remaining capacity without an invented instant for $name", c => {
    const r6: FhirR6DosageInstruction = { step: [{ component: [{ asNeeded: !c.scheduled,
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { ...(c.count === undefined ? {} : { count: c.count }), ...(c.countMax === undefined ? {} : { countMax: c.countMax }) } },
      ...(c.guarded ? { condition: [{ code: { text: "heart rate" }, operation: "gt" as const, valueQuantity: { value: 60 } }] } : {})
    }] }] };
    const native = importCanonicalCourse(structuredClone(r6)), r5 = projectCanonicalCourse(native).fhir;
    for (const dosage of [structuredClone(r6), native, structuredClone(r5)]) {
      const saved = structuredClone(dosage), query = { dosage, orderedAt: "2027-01-01T09:00:00Z", from: "2027-01-01T12:00:00Z",
        durationValue: 1, durationUnit: Unit.Day, timeZone: "UTC" };
      const recurrence = importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence?.count).toBe(c.count); expect(recurrence?.countMax).toBe(c.countMax);
      if (c.unresolved) expect(() => calculateTotalUnits(query)).toThrow(expect.objectContaining({ code: "timing-required" }));
      else for (const history of [
        { options: {}, used: 0 }, { options: { priorCount: 1 }, used: 1 },
        { options: { priorDoseTimes: ["2027-01-01T10:00:00Z"] }, used: 1 },
        { options: { priorCount: c.countMax ?? c.count! }, used: c.countMax ?? c.count! }
      ]) {
        let calls = 0;
        const options = { ...query, ...history.options, evaluateCondition: () => { calls++; return false; } };
        expect(calculateTotalUnits(options)).toMatchObject({ totalUnits: Math.max(0, (c.countMax ?? c.count!) - history.used), quantityKind: "maximum" });
        expect(nextDueDoses(dosage, { ...options, limit: 3 })).toEqual([]);
        expect(calls).toBe(0);
      }
      expect(dosage).toEqual(saved);
    }
  });

});


describe("selected alternatives retain common successor dependencies", () => {
  const choice = "Instill 1 drop right eye at 08:00 once or 2 drops right eye at 09:00 once";
  const successor = ", then 3 drops right eye at 10:00 once";
  const independent = "; instill 1 drop left eye at 07:00 daily for 2 days";
  const cases = [
    { name: "parallel choice", source: choice + successor + independent, parallel: true },
    { name: "unequal selected counts", source: "Instill 1 drop right eye at 08:00 daily for 1 dose or 2 drops right eye at 09:00 daily for 2 doses" + successor + "; instill 1 drop left eye at 07:00 daily for 3 days", parallel: true, unequal: true },
    { name: "required concurrent predecessor", source: choice + ", and instill 4 drops right eye at 11:00 once" + successor + independent, parallel: true, concurrent: true },
    { name: "ordinary sequential choice", source: choice + successor },
    { name: "all nonalternative predecessors remain required", source: "Instill 1 drop right eye at 08:00 once and 2 drops right eye at 11:00 once" + successor + independent, parallel: true, noChoice: true },
  ];
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" };
  const at = (day: number, clock: string) => `2027-01-0${day}T${clock}:00+00:00`;
  it.each(cases)("$name in native and fresh R5/R6", (fixture) => {
    const parsed = parsePublicSig(fixture.source);
    const course = parsed.meta.canonical!.course!;
    const choices = course.stages.flatMap(step => step.administrations.flatMap(member => member.choice ? [member.choice] : []));
    const selections = fixture.noChoice ? [undefined] : choices;
    expect(choices).toHaveLength(fixture.noChoice ? 0 : 2);
    for (const [index, selection] of selections.entries()) {
      let expected: string[], total: number;
      if (fixture.noChoice) {
        expected = [at(1, "07:00"), at(1, "08:00"), at(1, "11:00"), at(2, "07:00"), at(2, "10:00")];
        total = 8;
      } else {
        const clock = index ? "09:00" : "08:00";
        expected = [at(1, clock)];
        if (fixture.unequal && index) expected.push(at(2, clock));
        if (fixture.concurrent) expected.push(at(1, "11:00"));
        expected.push(at(fixture.concurrent || fixture.unequal && index ? 2 : 1, "10:00"));
        if (fixture.parallel) for (let day = 1; day <= (fixture.unequal ? 3 : 2); day++) expected.push(at(day, "07:00"));
        expected.sort();
        total = (fixture.unequal && index ? 4 : index + 1) + 3 + (fixture.parallel ? (fixture.unequal ? 3 : 2) : 0) + (fixture.concurrent ? 4 : 0);
      }
      const options = { ...query, ...(selection ? { alternativeChoices: { [selection.groupId]: selection.branchId } } : {}) };
      const inputs = [course, JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))];
      // The public native-array input is the untouched single authored stage.
      if (course.stages.length === 1) inputs.push(course.stages[0].administrations);
      for (const input of inputs) {
        const before = JSON.stringify(input);
        expect(nextDueDoses(input, { ...options, limit: 10 })).toEqual(expected);
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 4, durationUnit: "d" }).totalUnits).toBe(total);
        if (selection) expect(() => nextDueDoses(input, { ...query, limit: 2 })).toThrow(/Choose one branch/);
        expect(JSON.stringify(input)).toBe(before);
      }
    }
  });
  it("requires the measured meal choice in a parallel course", () => {
    const source = "1 tab po tid; take 1 hour before or 2 hours after meals for 1 day, then take 2 tablets orally at 10:00 once" + independent;
    const parsed = parsePublicSig(source), snapshot = JSON.stringify(parsed);
    // Branch expansion shifts later members without joining their independent track.
    expect(parsed.meta.canonical!.course!.stages.map(stage =>
      stage.administrations.map(member => member.sourceMember))).toEqual([[0, 1, 3], [2, 3], [2]]);
    const options = { ...query, eventClock: { CM: "09:00", CD: "13:00", CV: "19:00" }, limit: 10 };
    for (const input of [parsed.meta.canonical!.course!,
      JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course))),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(input), course = importCanonicalCourse(input);
      expect(course.stages.map(stage => [stage.start?.displacement?.value ?? 0, stage.end?.displacement?.value]))
        .toEqual([[0, 1], [1, 2], [2, undefined]]);
      expect(() => nextDueDoses(input, options))
        .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
      expect(() => nextDueDosesDetailed(input, options))
        .toThrowError(expect.objectContaining({ code: "alternative-choice-required" }));
      const members = course.stages.flatMap(stage => stage.administrations);
      const branches = members.filter(member => member.choice);
      expect(branches).toHaveLength(2);
      expect(branches.map(member => member.schedule?.recurrence)).toMatchObject([
        { frequency: 3, period: 1, periodUnit: "d", anchors: ["AC"], offset: 60 },
        { frequency: 3, period: 1, periodUnit: "d", anchors: ["PC"], offset: 120 }
      ]);
      expect(new Set(branches.map(member => member.choice!.groupId)).size).toBe(1);
      expect(new Set(branches.map(member => member.choice!.branchId)).size).toBe(2);
      for (const [index, member] of branches.entries()) {
        expect(member.amounts).toMatchObject([{ quantity: { value: 1, unit: "tab" } }]);
        const choice = member.choice!;
        const selected = { ...options, alternativeChoices: { [choice.groupId]: choice.branchId } };
        const expected = [at(1, "07:00"),
          ...(index ? ["11:00", "15:00", "21:00"] : ["08:00", "12:00", "18:00"]).map(clock => at(1, clock)),
          at(2, "07:00"), at(2, "10:00")];
        expect(nextDueDoses(input, selected)).toEqual(expected);
        const detailed = nextDueDosesDetailed(input, selected);
        expect(detailed.map(dose => dose.time)).toEqual(expected);
        expect(detailed.map(dose => dose.administration.amounts?.[0]?.quantity))
          .toMatchObject([{ value: 1, unit: "drop" }, { value: 1, unit: "tab" },
            { value: 1, unit: "tab" }, { value: 1, unit: "tab" },
            { value: 1, unit: "drop" }, { value: 2, unit: "tab" }]);
      }
      expect(course.instruction).toBe(source);
      expect(JSON.stringify(input)).toBe(saved);
    }
    expect(JSON.stringify(parsed)).toBe(snapshot);
  });
});


describe("shared allowances retain member-local occurrence limits", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" };
  const configurations = [
    { name: "capped first civil", first: true, unit: "d" },
    { name: "capped first elapsed", first: true, unit: "h" },
    { name: "uncapped first civil", first: false, unit: "d" },
    { name: "uncapped first elapsed", first: false, unit: "h" },
    { name: "no local cap", first: false, unit: "d", noCap: true },
    { name: "independent local cap", first: false, unit: "d", noShared: true },
  ];
  for (const ranged of [false, true]) it.each(configurations)(`$name (${ranged ? "range" : "scalar"})`, fixture => {
    const make = (times: string[], capped: boolean): FhirDosage => ({
      sequence: 1, asNeeded: true,
      doseAndRate: [ranged ? { doseRange: { low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } } }
        : { doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: times.length, period: 1, periodUnit: Unit.Day, timeOfDay: times,
        extension: [
          ...(fixture.noShared ? [] : [{ url: "urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count",
            extension: [{ url: "groupId", valueString: "allowance" }, { url: "count", valueInteger: 4 }] }]),
          ...(capped && !fixture.noCap ? [{ url: TIMING_OCCURRENCE_CAP_EXTENSION_URL,
            extension: [{ url: "max", valueInteger: 1 }, { url: "period", valueQuantity: {
              value: fixture.unit === "h" ? 24 : 1, unit: fixture.unit, code: fixture.unit, system: "http://unitsofmeasure.org" } }] }] : []),
        ] } },
    });
    const capped = make(fixture.first ? ["07:00:00", "20:00:00"] : ["09:00:00", "20:00:00"], true);
    const free = make(fixture.first ? ["09:00:00"] : ["07:00:00"], false);
    const r5 = fixture.first ? [capped, free] : [free, capped];
    const course = importCanonicalCourse(JSON.parse(JSON.stringify(r5)));
    const r6 = projectCanonicalCourse(course).fhirNext;
    const expected = (fixture.noCap ? ["01T07", "01T09", "01T20", "02T07"] : ["01T07", "01T09", "02T07", "02T09"])
      .map(time => `2027-01-${time}:00:00+00:00`);
    for (const input of [course, JSON.parse(JSON.stringify(r5)), JSON.parse(JSON.stringify(r6))]) {
      const before = JSON.stringify(input);
      expect(nextDueDoses(input, { ...query, limit: 4 })).toEqual(expected);
      for (const days of [1, 2]) expect(calculateTotalUnits({ dosage: input, ...query,
        durationValue: days, durationUnit: "d" })).toMatchObject({
          totalUnits: (days === 1 ? fixture.noCap ? 3 : 2 : 4) * (ranged ? 2 : 1), quantityKind: "maximum" });
      const members = importCanonicalCourse(input).stages.flatMap(step => step.administrations);
      expect(members.filter(member => member.schedule?.recurrence?.occurrenceCap)).toHaveLength(fixture.noCap ? 0 : 1);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("shared member occurrence limits in range allocation", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC" };
  it.each([
    { unit: "d", first: true, days: 20, unequal: false, total: 80 },
    { unit: "h", first: true, days: 20, unequal: false, total: 80 },
    { unit: "d", first: false, days: 20, unequal: false, total: 80 },
    { unit: "h", first: false, days: 20, unequal: false, total: 80 },
    { unit: "d", first: true, days: 1, unequal: true, total: 6 },
    { unit: "h", first: false, days: 1, unequal: true, total: 6 },
  ])("$unit cap, first=$first, days=$days, unequal=$unequal", config => {
    const make = (capped: boolean): FhirDosage => ({ sequence: 1, asNeeded: true,
      doseAndRate: [{ doseRange: { low: { value: 1, unit: "tab" }, high: { value: config.unequal && !capped ? 4 : 2, unit: "tab" } } }],
      timing: { repeat: { frequency: capped ? 2 : 1, period: 1, periodUnit: Unit.Day,
        timeOfDay: capped ? [config.first ? "07:00:00" : "09:00:00", "20:00:00"] : [config.first ? "09:00:00" : "07:00:00"],
        extension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count", extension: [
          { url: "groupId", valueString: "long-allowance" }, { url: "countMax", valueInteger: 100 }] },
          ...(capped ? [{ url: TIMING_OCCURRENCE_CAP_EXTENSION_URL, extension: [{ url: "max", valueInteger: 1 },
            { url: "period", valueQuantity: { value: config.unit === "h" ? 24 : 1, unit: config.unit, code: config.unit,
              system: "http://unitsofmeasure.org" } }] }] : [])] } } });
    const r5 = config.first ? [make(true), make(false)] : [make(false), make(true)];
    const course = importCanonicalCourse(r5), r6 = projectCanonicalCourse(course).fhirNext;
    for (const dosage of [r5, course, r6]) {
      const before = JSON.stringify(dosage);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: config.days, durationUnit: "d" }))
        .toMatchObject({ totalUnits: config.total, quantityKind: "maximum" });
      expect(nextDueDoses(dosage, { ...query, limit: config.days * 2 })).toHaveLength(config.days * 2);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });
});


describe("infusion duration explanations follow the accepted quantity", () => {
  it.each([
    { cap: 30, ranged: true, total: 30, upper: false },
    { cap: 20, ranged: true, total: 20, upper: false },
    { cap: 40, ranged: true, total: 40, upper: true },
    { cap: undefined, ranged: true, total: 40, upper: true },
    { cap: undefined, ranged: false, total: 20, upper: false },
    { cap: 30, ranged: false, total: 20, upper: false },
    { cap: 30, ranged: true, total: 50, upper: false, round: 50 },
    { cap: undefined, ranged: true, total: 30, upper: false, administration: 15 },
  ])("cap=$cap, ranged=$ranged, round=$round", config => {
    const r5: FhirDosage[] = [{ timing: { repeat: { frequency: 2, period: 1, periodUnit: Unit.Day,
      timeOfDay: ["08:00:00", "20:00:00"], duration: 1, ...(config.ranged ? { durationMax: 2 } : {}), durationUnit: Unit.Hour } },
      doseAndRate: [{ rateQuantity: { value: 10, unit: "mL/h", code: "mL/h", system: "http://unitsofmeasure.org" } }],
      ...(config.cap ? { maxDosePerPeriod: [{ numerator: { value: config.cap, unit: "mL" }, denominator: { value: 24, unit: "h" } }] } : {}),
      ...(config.administration ? { maxDosePerAdministration: { value: config.administration, unit: "mL" } } : {}) }];
    const course = importCanonicalCourse(r5), r6 = projectCanonicalCourse(course).fhirNext;
    for (const dosage of [r5, course, r6]) {
      const before = JSON.stringify(dosage);
      const result = calculateTotalUnits({ dosage, orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
        timeZone: "UTC", durationValue: 1, durationUnit: "d", roundToMultiple: config.round });
      expect(result).toMatchObject({ totalUnits: config.total, unit: "mL" });
      expect(/upper bound of the infusion-duration range was used/i.test(result.explanation ?? "")).toBe(config.upper);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });
});


describe("a8e review execution window and unit ownership", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const forms = (dosage: FhirDosage) => [[fresh(dosage)], importCanonicalCourse([fresh(dosage)]),
    { step: [{ component: [fresh(dosage)] }] } as FhirR6DosageInstruction];
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC" };
  const clockWindow = (start: string, end: string, endInclusive = false) => ({
    url: "urn:ezmedicationinput:StructureDefinition:medication-timing-clock-window",
    extension: [{ url: "start", valueTime: start }, { url: "end", valueTime: end }, { url: "endInclusive", valueBoolean: endInclusive }],
  });
  const cap = { url: "urn:ezmedicationinput:StructureDefinition:medication-timing-occurrence-cap", extension: [
    { url: "max", valueInteger: 2 }, { url: "period", valueQuantity: { value: 1, unit: "d", system: "http://unitsofmeasure.org", code: "d" } },
  ] };
  const windows: Array<{ name: string; start: string; end: string; from: string; total: number;
    days?: FhirDayOfWeek[]; prior?: string[]; countOnly?: boolean; endInclusive?: boolean }> = [
    { name: "after the window", start: "08:00:00", end: "20:00:00", from: "2027-01-04T21:00:00Z", total: 0 },
    { name: "before the window", start: "08:00:00", end: "20:00:00", from: "2027-01-04T05:00:00Z", total: 0 },
    { name: "inside the window", start: "08:00:00", end: "20:00:00", from: "2027-01-04T09:00:00Z", total: 2 },
    { name: "remaining rolling allowance", start: "08:00:00", end: "20:00:00", from: "2027-01-04T09:00:00Z", prior: ["2027-01-04T08:30:00Z"], total: 1 },
    { name: "Monday overnight window on Tuesday", start: "20:00:00", end: "08:00:00", from: "2027-01-05T02:00:00Z", days: [FhirDayOfWeek.Monday], total: 2 },
    { name: "outside selected overnight weekday", start: "20:00:00", end: "08:00:00", from: "2027-01-05T21:00:00Z", days: [FhirDayOfWeek.Monday], total: 0 },
    { name: "exclusive closing instant", start: "08:00:00", end: "20:00:00", from: "2027-01-04T20:00:00Z", total: 0 },
    { name: "inclusive closing instant", start: "08:00:00", end: "20:00:00", from: "2027-01-04T20:00:00Z", endInclusive: true, total: 2 },
    { name: "finite count outside window", start: "08:00:00", end: "20:00:00", from: "2027-01-04T21:00:00Z", countOnly: true, total: 0 },
  ];
  it.each(windows)("clips untimed PRN capacity: $name", fixture => {
    const dosage: FhirDosage = { asNeeded: true, doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }], timing: { repeat: {
      boundsPeriod: { start: "2027-01-04", end: "2027-01-07" }, dayOfWeek: fixture.days,
      ...(fixture.countOnly ? { count: 1 } : {}),
      extension: [clockWindow(fixture.start, fixture.end, fixture.endInclusive), ...(fixture.countOnly ? [] : [cap])],
    } } };
    for (const input of forms(dosage)) {
      const before = JSON.stringify(input), options = { ...query, from: fixture.from, priorDoseTimes: fixture.prior };
      expect(nextDueDoses(input, { ...options, limit: 2 })).toEqual([]);
      expect(calculateTotalUnits({ ...options, dosage: input, durationValue: 2, durationUnit: Unit.Hour }))
        .toMatchObject({ totalUnits: fixture.total, unit: "tab" });
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.clockWindow)
        .toEqual({ start: fixture.start, end: fixture.end, endInclusive: fixture.endInclusive ?? false });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
  it.each([
    { name: "plain weight unit", quantity: { value: 1, unit: "mg/kg" }, total: 70 },
    { name: "padded weight label", quantity: { value: 1, unit: " mg/kg " }, total: 70 },
    { name: "coded mass over display", quantity: { value: 1, unit: "mg/kg ", system: "http://unitsofmeasure.org", code: "mg" }, total: 1 },
  ])("resolves calculation units without rewriting $name", fixture => {
    const dosage: FhirDosage = { doseAndRate: [{ doseQuantity: fixture.quantity }], timing: { event: ["2027-01-04T08:00:00Z"] } };
    for (const input of forms(dosage)) {
      const before = JSON.stringify(input);
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: Unit.Day, patientWeightKg: 70 }))
        .toMatchObject({ totalUnits: fixture.total, unit: "mg" });
      const projected = projectCanonicalCourse(importCanonicalCourse(input));
      expect(projected.fhir[0].doseAndRate![0].doseQuantity).toEqual(fixture.quantity);
      expect(projected.fhirNext.step[0].component[0].doseAndRate![0].doseQuantity).toEqual(fixture.quantity);
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("a8e review independent fixed-stage clock plans", () => {
  const measure = (value: number, code: "d" | "h") => ({ value, unit: code, system: "http://unitsofmeasure.org", code });
  const fixed = (hour: number): FhirR6RelativeTime => ({
    contextCode: { coding: [{ system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" }] },
    offsetDuration: measure(hour, "h"),
  });
  const stage = (start: number, end: number, clock: string) => ({ start: fixed(start), end: fixed(end), component: [{
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 1, frequencyMax: 2, period: 1, periodUnit: Unit.Day, timeOfDay: [clock] } },
    safety: { doseLimit: [{ scope: "period" as const, valueQuantity: { value: 4, unit: "tab" }, period: measure(24, "h") }] },
  }] });
  it.each([
    { name: "independent repeating stages", cycle: true, selected: [0, 1], total: 3 },
    { name: "first isolated stage", cycle: true, selected: [0], total: 1 },
    { name: "second isolated stage", cycle: true, selected: [1], total: 2 },
    { name: "same fixed stages without repetition", cycle: false, selected: [0, 1], total: 3 },
  ])("uses the feasible maximum for $name", fixture => {
    const all = [stage(6, 7, "06:30:00"), stage(7, 21, "12:00:00")];
    const source: FhirR6DosageInstruction = { ...(fixture.cycle ? { repeatCycle: measure(1, "d") } : {}), step: fixture.selected.map(index => all[index]) };
    const native = importCanonicalCourse(source), projection = projectCanonicalCourse(native);
    for (const input of [source, native, JSON.parse(JSON.stringify(projection.fhir)) as FhirDosage[]]) {
      const before = JSON.stringify(input), query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC" };
      expect(nextDueDoses(input, { ...query, limit: fixture.selected.length }).map(at => new Date(at).toISOString()))
        .toEqual(fixture.selected.map(index => "2027-01-04T" + (index === 0 ? "06:30:00" : "12:00:00") + ".000Z"));
      expect(calculateTotalUnits({ ...query, dosage: input, durationValue: 1, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: fixture.total, unit: "tab", quantityKind: "maximum" });
      expect(JSON.stringify(input)).toBe(before);
    }
  });
});


describe("a8e review calendar frequency across clock windows", () => {
  const forms = ["native", "r5", "r6"] as const;
  const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC" };
  const weekly = (): FhirDosage => ({
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: Unit.Week,
      dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday],
      boundsPeriod: { start: "2027-01-04", end: "2027-01-17" },
      extension: [{ url: "urn:ezmedicationinput:StructureDefinition:medication-timing-clock-window",
        extension: [{ url: "start", valueTime: "08:00:00" }, { url: "end", valueTime: "10:00:00" },
          { url: "endInclusive", valueBoolean: false }] }],
    } },
  });
  const inputFor = (form: typeof forms[number], row: FhirDosage) => form === "native"
    ? importCanonicalCourse([fresh(row)]) : form === "r5" ? [fresh(row)]
    : { step: [{ component: [fresh(row)] }] };

  it.each(forms)("spends one weekly administration across Monday and Thursday windows (%s)", form => {
    const input = inputFor(form, weekly()), before = fresh(input);
    expect.soft(nextDueDoses(input, { ...query, limit: 2 })).toEqual([
      "2027-01-04T08:00:00+00:00", "2027-01-11T08:00:00+00:00",
    ]);
    expect.soft(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: Unit.Day }))
      .toMatchObject({ totalUnits: 1, unit: "tab" });
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: Unit.Week,
      dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday],
      clockWindow: { start: "08:00:00", end: "10:00:00", endInclusive: false } });
    expect(input).toEqual(before);
  });

  it.each([1, 2])("uses the same weekday clock-window allowance for a seven-day period (%s per period)", frequency => {
    const row = weekly();
    row.timing!.repeat!.frequency = frequency;
    row.timing!.repeat!.period = 7;
    row.timing!.repeat!.periodUnit = Unit.Day;
    const days = frequency === 1 ? ["2027-01-04", "2027-01-11"] : ["2027-01-04", "2027-01-07", "2027-01-11"];
    for (const form of forms) {
      const input = inputFor(form, row), before = fresh(input);
      expect(nextDueDoses(input, { ...query, limit: 3 }))
        .toEqual(days.map(day => day + "T08:00:00+00:00"));
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: frequency, unit: "tab" });
      expect(calculateTotalUnits({ dosage: input, ...query, from: "2027-01-04T08:00:00Z",
        durationValue: 2, durationUnit: Unit.Hour })).toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence)
        .toMatchObject({ frequency, period: 7, periodUnit: Unit.Day,
          clockWindow: { start: "08:00:00", end: "10:00:00", endInclusive: false } });
      expect(input).toEqual(before);
    }
  });

  it("infers only one prior weekly administration before a late finite-count query", () => {
    const row = weekly(); row.timing!.repeat!.count = 2;
    for (const form of forms) {
      const input = inputFor(form, row), before = fresh(input);
      const later = { ...query, from: "2027-01-08T00:00:00Z" };
      expect.soft(nextDueDoses(input, { ...later, limit: 2 })).toEqual(["2027-01-11T08:00:00+00:00"]);
      expect.soft(calculateTotalUnits({ dosage: input, ...later, durationValue: 7, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(input).toEqual(before);
    }
  });

  it("shares the weekly allowance with ranged quantity admission", () => {
    const row = weekly();
    row.doseAndRate = [{ doseRange: { low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } } }];
    for (const form of forms) {
      const input = inputFor(form, row), before = fresh(input);
      expect.soft(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 2, unit: "tab", quantityKind: "maximum" });
      expect(input).toEqual(before);
    }
  });

  it.each([false, true])("reserves PRN weekly capacity only for recorded use: actual=%s", used => {
    const row = weekly(); row.asNeeded = true;
    row.doseAndRate = [{ doseRange: { low: { value: 1, unit: "tab" }, high: { value: 2, unit: "tab" } } }];
    for (const form of forms) {
      const input = inputFor(form, row), before = fresh(input);
      const later = { ...query, from: "2027-01-07T00:00:00Z",
        ...(used ? { priorDoseTimes: ["2027-01-05T09:00:00Z"] } : {}) };
      expect.soft(calculateTotalUnits({ dosage: input, ...later, durationValue: 4, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: used ? 0 : 2, unit: "tab", quantityKind: "maximum" });
      expect(input).toEqual(before);
    }
  });

  it.each([
    { endpoint: "opening", start: "02:30:00", end: "05:00:00",
      due: ["2027-03-17T02:30:00-04:00", "2027-03-21T02:30:00-04:00"] },
    { endpoint: "closing", start: "00:30:00", end: "02:30:00",
      due: ["2027-03-17T00:30:00-04:00", "2027-03-21T00:30:00-04:00"] },
  ])("retains the exact $endpoint endpoint of each weekly window through a DST gap", fixture => {
    const row = weekly();
    row.timing!.repeat!.dayOfWeek = [FhirDayOfWeek.Sunday, FhirDayOfWeek.Wednesday];
    row.timing!.repeat!.boundsPeriod = { start: "2027-03-07", end: "2027-03-28" };
    row.timing!.repeat!.extension![0].extension = [
      { url: "start", valueTime: fixture.start }, { url: "end", valueTime: fixture.end },
      { url: "endInclusive", valueBoolean: false },
    ];
    const spring = { orderedAt: "2027-03-07T00:00:00-05:00", from: "2027-03-14T00:00:00-05:00",
      timeZone: "America/New_York" };
    for (const form of forms) {
      const input = inputFor(form, row), before = fresh(input);
      expect(nextDueDoses(input, { ...spring, limit: 2 })).toEqual(fixture.due);
      expect(calculateTotalUnits({ dosage: input, ...spring, durationValue: 7, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(input).toEqual(before);
    }
  });

  it("retains the rejection of equal weekly window endpoints", () => {
    const row = weekly();
    row.timing!.repeat!.extension![0].extension![1].valueTime = "08:00:00";
    for (const form of forms) {
      const input = inputFor(form, row), before = fresh(input);
      expect(() => nextDueDoses(input, { ...query, limit: 1 })).toThrow(/WAKE precedes HS/);
      expect(input).toEqual(before);
    }
  });
});


describe("review46a finite conditional completion discovery", () => {
  const source = "Instill 1 drop OD at 08:00 daily for 3 doses; " +
    "Instill 1 drop OS at 20:00 daily for 1 day then 2 drops OS at 20:00 daily for 4 days. " +
    "If itchy, withhold OU drops.";
  const query = { orderedAt: "2026-12-05T00:00:00+07:00", from: "2026-12-05T00:00:00+07:00", timeZone: "Asia/Bangkok" };
  it.each([
    ["2026-12-08T00:00:00+07:00", 7, 7],
    ["2026-12-12T00:00:00+07:00", 0, 3]
  ] as const)("bounds finite supply while retaining later admitted doses after %s", (clearAt, expected, later) => {
    const native = parsePublicSig(source).meta.canonical.course!, projected = projectCanonicalCourse(native);
    const clear = Date.parse(clearAt), end = Date.parse("2026-12-12T00:00:00+07:00");
    for (const dosage of [native, projected.fhir, projected.fhirNext]) {
      const considered: number[] = [];
      const evaluateCondition = (condition: Parameters<typeof evaluateMedicationCondition>[0], at: string) => {
        considered.push(Date.parse(at));
        return evaluateMedicationCondition(condition, { itchy: Date.parse(at) < clear });
      };
      expect(calculateTotalUnits({ ...query, dosage, evaluateCondition, durationValue: 7, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: expected, unit: "drop" });
      expect(considered.length).toBeGreaterThan(0);
      expect(considered.every(at => at < end)).toBe(true);
      // The earlier cutoff is accounting scope, never completion of the finite count.
      expect(calculateTotalUnits({ ...query, dosage, evaluateCondition, durationValue: 14, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: later, unit: "drop" });
    }
  });
});

describe("guarded clock visitor admission", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 3 };
  const guard: MedicationCondition = { kind: "not", condition: { kind: "state", name: "itchy", expected: true } };
  type Repeat = NonNullable<NonNullable<CanonicalAdministration["schedule"]>["recurrence"]>;
  const member = (repeat: Partial<Repeat> = {}, extras: Partial<CanonicalAdministration> = {}): CanonicalAdministration => ({
    kind: "administration", predicate: guard, amounts: [{ quantity: { value: 1, unit: "tab" } }], ...extras,
    schedule: { recurrence: { count: 3, frequency: 1, period: 1, periodUnit: Unit.Day, clocks: ["08:00:00"], ...repeat } }
  });
  const forms = (administration: CanonicalAdministration) => {
    const native: CanonicalCourse = { kind: "course", stages: [{ administrations: [administration] }] };
    return [native, courseToR5(native), courseToR6(native)];
  };
  const stamp = (day: number, hour = "08") => "2027-01-" + String(day).padStart(2, "0") + "T" + hour + ":00:00+00:00";

  it("uses the existing raw-candidate budget once, before exclusions and after clock deduplication", () => {
    const administration = member({ frequency: 2, clocks: ["08:00:00", "08:00:00", "20:00:00"] },
      { excludedDates: ["2027-01-02"] });
    const considered: string[] = [];
    expect(nextDueDoses(administration, { ...query, evaluateCondition: (condition, at) => {
      expect(condition).toEqual(guard);
      considered.push(at);
      return false;
    } })).toEqual([]);
    // Two opportunities per date: 10,000 raw candidates cover 5,000 dates.
    // The two excluded opportunities spend search budget but never ask the evaluator.
    expect(considered).toHaveLength(9998);
    expect(new Set(considered).size).toBe(9998);
    expect(considered[0]).toBe(stamp(1));
    const last = new Date(Date.UTC(2027, 0, 1) + 4999 * 86400000);
    last.setUTCHours(20);
    expect(considered[considered.length - 1]).toBe(last.toISOString().replace(".000Z", "+00:00"));
  });

  it.each([
    { name: "daily explicit clocks", repeat: {}, hour: "08" },
    { name: "full weekly explicit clocks on the frequency-series fallback", repeat: { frequency: 7, periodUnit: Unit.Week }, hour: "08", fallback: true },
    { name: "full weekly default clock", repeat: { frequency: 7, periodUnit: Unit.Week, clocks: undefined,
      dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Tuesday, FhirDayOfWeek.Wednesday,
        FhirDayOfWeek.Thursday, FhirDayOfWeek.Friday, FhirDayOfWeek.Saturday, FhirDayOfWeek.Sunday] }, hour: "00" }
  ])("admits a late change for $name", ({ repeat, hour, fallback }) => {
    for (const dosage of forms(member(repeat))) {
      const considered: string[] = [];
      expect(nextDueDoses(dosage, { ...query, evaluateCondition: (condition, at) => {
        considered.push(at);
        return Date.parse(at) >= Date.parse("2027-01-20T00:00:00Z");
      } })).toEqual([20, 21, 22].map(day => stamp(day, hour)));
      const distinct = Array.from({ length: 22 }, (_, index) => stamp(index + 1, hour));
      // The frequency distributor retains its existing bounded batch path.
      expect(fallback ? Array.from(new Set(considered)) : considered).toEqual(distinct);
    }
  });

  it.each(["inferred history", "prior count", "actual history"])("keeps the source count on a later query with %s", history => {
    const administration = member();
    const considered: string[] = [];
    const options = { ...query, from: "2027-01-21T00:00:00Z",
      ...(history === "prior count" ? { priorCount: 1 } :
        history === "actual history" ? { priorDoseTimes: ["2027-01-20T08:00:00Z"] } : {}),
      evaluateCondition: (_condition: MedicationCondition, at: string) => {
        considered.push(at); return Date.parse(at) >= Date.parse("2027-01-20T00:00:00Z");
      } };
    expect(nextDueDoses(administration, options)).toEqual([stamp(21), stamp(22)]);
    expect(considered).toEqual(history === "inferred history"
      ? Array.from({ length: 22 }, (_, index) => stamp(index + 1)) : [stamp(21), stamp(22)]);
  });

  it("retains the authored weekday ordinal and source prefix", () => {
    const administration = member({ periodUnit: Unit.Month, dayOfWeek: [FhirDayOfWeek.Monday], weekdayOrdinal: 2 });
    const considered: string[] = [];
    expect(nextDueDoses(administration, { ...query, from: "2027-03-01T00:00:00Z",
      evaluateCondition: (_condition, at) => { considered.push(at); return Date.parse(at) >= Date.parse("2027-02-01T00:00:00Z"); }
    })).toEqual(["2027-03-08T08:00:00+00:00", "2027-04-12T08:00:00+00:00"]);
    expect(considered.slice(0, 4)).toEqual(["2027-01-11T08:00:00+00:00", "2027-02-08T08:00:00+00:00",
      "2027-03-08T08:00:00+00:00", "2027-04-12T08:00:00+00:00"]);
  });

  it.each([0, 60])("keeps actual timestamp callbacks for a %s-minute displacement", delayMinutes => {
    const administration = member({}, { delayMinutes }), considered: string[] = [];
    const hour = delayMinutes ? "09" : "08";
    expect(nextDueDoses(administration, { ...query, evaluateCondition: (_condition, at) => {
      considered.push(at); return Date.parse(at) >= Date.parse("2027-01-20T00:00:00Z");
    } })).toEqual([20, 21, 22].map(day => stamp(day, hour)));
    expect(considered.every(at => at.endsWith("T" + hour + ":00:00+00:00"))).toBe(true);
    if (delayMinutes === 0) expect(considered).toHaveLength(22);
  });

  it("retains source-period admission for a calendar-frequency quota", () => {
    const administration = member({ frequency: 2, periodUnit: Unit.Week,
      dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Tuesday, FhirDayOfWeek.Wednesday] });
    expect(nextDueDoses(administration, { ...query, from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z",
      evaluateCondition: (_condition, at) => Date.parse(at) >= Date.parse("2027-01-05T00:00:00Z")
    })).toEqual([stamp(5), stamp(6), stamp(11)]);
  });

  it("retains rolling quantity-cap admission on its existing path", () => {
    const administration = member({ frequency: 2, clocks: ["08:00:00", "20:00:00"] }, {
      limits: [{ scope: "period", amount: { value: 1, unit: "tab" }, period: { value: 24, unit: "h" } }]
    });
    expect(nextDueDoses(administration, { ...query,
      evaluateCondition: (_condition, at) => Date.parse(at) >= Date.parse("2027-01-01T12:00:00Z")
    })).toEqual([1, 2, 3].map(day => stamp(day, "20")));
  });

  it("retains the immediate opportunity's original order-time context", () => {
    const administration = member({ anchors: [EventTiming.Immediate] }), considered: string[] = [];
    expect(nextDueDoses(administration, { ...query, orderedAt: "2027-01-01T06:00:00Z", from: "2027-01-01T06:00:00Z",
      evaluateCondition: (_condition, at) => { considered.push(at); return Date.parse(at) >= Date.parse("2027-01-02T00:00:00Z"); }
    })).toEqual([stamp(2), stamp(3), stamp(4)]);
    expect(considered[0]).toBe("2027-01-01T06:00:00+00:00");
  });
});


describe("bounded ordinary phase enumeration", () => {
  const query = { orderedAt: "2026-12-04T00:00:00Z", from: "2026-12-04T00:00:00Z", timeZone: "UTC", limit: 4 };
  const instant = (day: number, clock = "08:00:00") => `2026-12-${String(day).padStart(2, "0")}T${clock}+00:00`;
  const fixture = (): FhirR6DosageInstruction => ({ step: [{
    end: { contextCode: { coding: [{ system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" }] },
      offsetDuration: { value: 2, unit: "d", code: "d", system: "http://unitsofmeasure.org" } },
    component: [{ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: Unit.Day, timeOfDay: ["08:00:00"] } } }]
  }] });
  const views = (source: FhirR6DosageInstruction) => {
    const native = importCanonicalCourse(source), projected = projectCanonicalCourse(native);
    return [source, native, projected.fhir, projected.fhirNext];
  };
  it.each([
    { clearDay: 4, excluded: false, days: [4, 5] },
    { clearDay: 5, excluded: false, days: [5] },
    { clearDay: 6, excluded: false, days: [] },
    { clearDay: 4, excluded: true, days: [4] }
  ])("stops condition/exclusion work at the resolved end: %j", ({ clearDay, excluded, days }) => {
    const source = fixture(), parsed = parsePublicSig("Take 1 tablet at 08:00 daily" +
      (excluded ? " except Saturdays" : "") + ". If dizzy, hold the morning dose.");
    source.step![0].component = parsed.fhirNext.step![0].component;
    for (const dosage of views(source)) {
      const visited: string[] = [];
      const evaluateCondition = (_condition: MedicationCondition, at: string) => {
        visited.push(at);
        return Date.parse(at) >= Date.parse(instant(clearDay, "00:00:00"));
      };
      expect(nextDueDoses(dosage, { ...query, evaluateCondition })).toEqual(days.map(day => instant(day)));
      expect(visited).toEqual((excluded ? [4] : [4, 5]).map(day => instant(day)));
      visited.length = 0;
      expect(nextDueDoses(dosage, { ...query, from: instant(5, "00:00:00"), evaluateCondition }))
        .toEqual(days.filter(day => day >= 5).map(day => instant(day)));
      expect(visited.every(at => Date.parse(at) < Date.parse(instant(6, "00:00:00")))).toBe(true);
      expect(calculateTotalUnits({ dosage, ...query, evaluateCondition, durationValue: 3, durationUnit: Unit.Day }).totalUnits)
        .toBe(days.length);
      visited.length = 0;
      expect(nextDueDoses(dosage, { ...query, from: instant(6, "00:00:00"), evaluateCondition })).toEqual([]);
      expect(visited).toEqual([]);
    }
  });
  it.each([
    { minutes: 60, clock: "23:30:00", expected: [instant(5, "00:30:00")] },
    { minutes: -60, clock: "00:30:00", expected: [instant(4, "23:30:00"), instant(5, "23:30:00")] }
  ])("clips actual administrations after a $minutes minute displacement", ({ minutes, clock, expected }) => {
    const source = fixture(), row = source.step![0].component![0];
    row.timing!.repeat!.timeOfDay = [clock];
    row.modifierExtension = [{ url: "urn:ezmedicationinput:StructureDefinition:medication-administration-offset",
      valueQuantity: { value: minutes, unit: "min", code: "min", system: "http://unitsofmeasure.org" } }];
    for (const dosage of views(source)) {
      expect(nextDueDoses(dosage, query)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 2, durationUnit: Unit.Day }).totalUnits).toBe(expected.length);
      expect(nextDueDoses(dosage, { ...query, from: instant(5, "00:00:00") }))
        .toEqual(expected.filter(at => Date.parse(at) >= Date.parse(instant(5, "00:00:00"))));
    }
  });
  it.each([undefined, 2, 3])("retains source count and supplied consumption: %s", priorCount => {
    const source = fixture(); source.step![0].component![0].timing!.repeat!.count = 3;
    for (const dosage of views(source)) {
      const options = { ...query, from: instant(5, "00:00:00"), ...(priorCount === undefined ? {} : { priorCount }) };
      const expected = priorCount === 3 ? [] : [instant(5)];
      expect(nextDueDoses(dosage, options)).toEqual(expected);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(expected.length);
    }
  });
  it("retains recorded history and an authored end earlier than the stage end", () => {
    const source = fixture(), repeat = source.step![0].component![0].timing!.repeat!;
    repeat.count = 2;
    for (const dosage of views(source)) {
      const options = { ...query, from: instant(5, "00:00:00"), priorDoseTimes: [instant(4, "10:00:00")] };
      expect(nextDueDoses(dosage, options)).toEqual([instant(5)]);
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 1, durationUnit: Unit.Day }).totalUnits).toBe(1);
    }
    repeat.boundsPeriod = { end: instant(5, "00:00:00") };
    for (const dosage of views(source)) {
      expect(nextDueDoses(dosage, query)).toEqual([instant(4)]);
      expect(nextDueDoses(dosage, { ...query, from: instant(5, "00:00:00") })).toEqual([]);
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 2, durationUnit: Unit.Day }).totalUnits).toBe(1);
    }
  });
  it.each([
    ["QD", ["07:00"]], ["BID", ["07:00", "19:00"]], ["BED", ["21:00"]]
  ] as const)("retains configured code-only %s cadence inside the resolved window", (code, clocks) => {
    const source = fixture();
    source.step![0].component![0].timing = {
      code: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code }] }
    };
    const options = { ...query, limit: 8, frequencyDefaults: { byCode: { [code]: [...clocks] } } };
    const expected = [4, 5].flatMap(day => clocks.map(clock => instant(day, clock + ":00")));
    for (const dosage of views(source)) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, options)).toEqual(expected);
      expect(nextDueDoses(dosage, { ...options, from: instant(5, "00:00:00") }))
        .toEqual(clocks.map(clock => instant(5, clock + ":00")));
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 3, durationUnit: Unit.Day }).totalUnits).toBe(expected.length);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });

});


describe("resolved finite-count candidate handoff", () => {
  type Repeat = NonNullable<NonNullable<CanonicalAdministration["schedule"]>["recurrence"]>;
  const origin = "2027-01-01T00:00:00Z";
  const query = { orderedAt: origin, from: origin, timeZone: "UTC", limit: 10 };
  const stamp = (day: number, clock = "08:00") =>
    "2027-01-" + String(day).padStart(2, "0") + "T" + clock + ":00+00:00";
  const member = (repeat: Partial<Repeat> = {}, extra: Partial<CanonicalAdministration> = {}): CanonicalAdministration => ({
    kind: "administration", sourceMember: 0, phaseOrigin: { value: 0, unit: "d" },
    amounts: [{ quantity: { value: 1, unit: "tab" } }],
    predicate: { kind: "text", text: "when permitted" },
    ...extra,
    schedule: { recurrence: { count: 3, frequency: 1, period: 1, periodUnit: Unit.Day,
      clocks: ["08:00:00"], ...repeat } }
  });
  const course = (administration = member(), dependent = false): CanonicalCourse => ({
    kind: "course", stages: [{ administrations: [administration, ...(dependent ? [{
      kind: "administration" as const, sourceMember: 1, phasePredecessors: [0],
      amounts: [{ quantity: { value: 2, unit: "tab" } }],
      schedule: { recurrence: { count: 1, frequency: 1, period: 1, periodUnit: Unit.Day, clocks: ["20:00:00"] } }
    }] : [])] }]
  });
  const forms = (input: CanonicalCourse) => [input, courseToR5(input), courseToR6(input)];

  it.each([
    { name: "late clearance", from: origin, limit: 10, expected: [2, 3, 4] },
    { name: "later query", from: "2027-01-03T00:00:00Z", limit: 10, expected: [3, 4] },
    { name: "smaller query limit", from: "2027-01-03T00:00:00Z", limit: 1, expected: [3] }
  ])("reuses the admitted source prefix for $name", ({ from, limit, expected }) => {
    for (const input of forms(course())) {
      const considered: string[] = [];
      expect(nextDueDoses(input, { ...query, from, limit, evaluateCondition: (_condition, at) => {
        considered.push(at); return Date.parse(at) >= Date.parse("2027-01-02T00:00:00Z");
      } })).toEqual(expected.map(day => stamp(day)));
      expect(considered).toEqual([1, 2, 3, 4].map(day => stamp(day)));
    }
  });

  it("retains an empty bounded search without evaluating the same window again", () => {
    let evaluated = 0;
    expect(nextDueDoses(course(), { ...query, evaluateCondition: () => { evaluated++; return false; } })).toEqual([]);
    expect(evaluated).toBe(10000);
  });

  it("keeps a short accepted list without completing its dependent phase", () => {
    let evaluated = 0;
    expect(nextDueDoses(course(member(), true), { ...query, evaluateCondition: (_condition, at) => {
      evaluated++; return Date.parse(at) < Date.parse("2027-01-03T00:00:00Z");
    } })).toEqual([stamp(1), stamp(2)]);
    expect(evaluated).toBe(10000);
  });

  it("keeps every accepted dose when a variable duration cannot establish completion", () => {
    const input = course(member({ occurrenceDurationRange: {
      low: { value: 1, unit: "h" }, high: { value: 2, unit: "h" }
    } }), true);
    const considered: string[] = [];
    expect(nextDueDoses(input, { ...query, evaluateCondition: (_condition, at) => {
      considered.push(at); return true;
    } })).toEqual([stamp(1), stamp(2), stamp(3)]);
    expect(considered).toEqual([stamp(1), stamp(2), stamp(3)]);
  });

  it.each([
    { name: "an explicit zero prior count", from: origin, priorCount: 0, expected: [2, 3, 4] },
    { name: "a consumed prior count", from: "2027-01-03T00:00:00Z", priorCount: 1, expected: [3, 4] },
    { name: "recorded history", from: "2027-01-03T00:00:00Z", priorDoseTimes: ["2027-01-02T08:00:00Z"], expected: [3, 4] }
  ])("retains the separate history path with $name", ({ from, priorCount, priorDoseTimes, expected }) => {
    const considered: string[] = [];
    expect(nextDueDoses(course(), { ...query, from, priorCount, priorDoseTimes,
      evaluateCondition: (_condition, at) => {
        considered.push(at); return Date.parse(at) >= Date.parse("2027-01-02T00:00:00Z");
      }
    })).toEqual(expected.map(day => stamp(day)));
    expect(considered.length).toBeGreaterThan(new Set(considered).size);
  });

  it("retains the future opportunity path for PRN", () => {
    const considered: string[] = [];
    expect(nextDueDoses(course(member({}, { asNeeded: true })), {
      ...query, from: "2027-01-03T00:00:00Z", evaluateCondition: (_condition, at) => {
        considered.push(at); return true;
      }
    })).toEqual([stamp(3), stamp(4), stamp(5)]);
    expect(considered.length).toBeGreaterThan(new Set(considered).size);
  });

  it("retains partial-event handling instead of treating an incomplete list as a complete search", () => {
    const administration = member({ clocks: undefined, frequency: undefined, period: undefined, periodUnit: undefined });
    administration.schedule!.explicitEvents = ["2027", "2027-01-02T08:00:00Z"];
    const considered: string[] = [];
    expect(nextDueDoses(course(administration), { ...query, evaluateCondition: (_condition, at) => {
      considered.push(at); return true;
    } })).toEqual([stamp(2)]);
    expect(considered.length).toBeGreaterThan(new Set(considered).size);
  });

  it("uses each operation's configured clock and current evaluator", () => {
    const input = course(member({ clocks: undefined, anchors: [EventTiming.Morning] }));
    for (const { clock, clearDay } of [{ clock: "09:15", clearDay: 2 }, { clock: "10:30", clearDay: 3 }]) {
      const considered: string[] = [];
      expect(nextDueDoses(input, { ...query, eventClock: { MORN: clock }, evaluateCondition: (_condition, at) => {
        considered.push(at); return Date.parse(at) >= Date.parse("2027-01-0" + clearDay + "T00:00:00Z");
      } })).toEqual([clearDay, clearDay + 1, clearDay + 2].map(day => stamp(day, clock)));
      expect(considered).toEqual(Array.from({ length: clearDay + 2 }, (_, index) => stamp(index + 1, clock)));
    }
  });
});


describe("global stage fences bound finite completion discovery", () => {
  const source = "Instill 1 drop OD at 08:00 daily for 3 doses; " +
    "Instill 1 drop OS at 20:00 daily for 1 day then 2 drops OS at 20:00 daily for 4 days. " +
    "If itchy, withhold OU drops.";
  const stamp = (day: number, clock = "08:00:00") =>
    `2027-01-${String(day).padStart(2, "0")}T${clock}+00:00`;
  const query = { orderedAt: stamp(1, "00:00:00"), timeZone: "UTC", limit: 12 };
  it.each([
    { name: "clearance within the second stage", clearDay: 4, fromDay: 1,
      expected: [stamp(4), stamp(4, "20:00:00"), stamp(5), stamp(5, "20:00:00"), stamp(6)], supply: 7 },
    { name: "clearance after both bounded stages", clearDay: 8, fromDay: 1,
      expected: [stamp(8), stamp(9), stamp(10)], supply: 0 },
    { name: "a later query retains the consumed source prefix", clearDay: 4, fromDay: 5,
      expected: [stamp(5), stamp(5, "20:00:00"), stamp(6)], supply: 4 }
  ])("retains count and conditional admission for $name", ({ clearDay, fromDay, expected, supply }) => {
    const parsed = parsePublicSig(source);
    for (const dosage of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
      const considered: string[] = [];
      const evaluateCondition = (condition: MedicationCondition, at: string) => {
        considered.push(at);
        return evaluateMedicationCondition(condition, { itchy: Date.parse(at) < Date.parse(stamp(clearDay, "00:00:00")) });
      };
      const options = { ...query, from: stamp(fromDay, "00:00:00"), evaluateCondition };
      expect(nextDueDoses(dosage, options)).toEqual(expected);
      // Only the open terminal window searches beyond the authored day-five
      // cut. Its original count origin remains day one, including held dates.
      expect(considered.filter(at => Date.parse(at) >= Date.parse(stamp(6, "00:00:00"))))
        .toEqual(Array.from({ length: clearDay + 2 - 5 }, (_, index) => stamp(index + 6)));
      expect(considered).toContain(stamp(1));
      expect(calculateTotalUnits({ dosage, ...options, durationValue: 7, durationUnit: Unit.Day }))
        .toMatchObject({ totalUnits: supply, unit: "drop" });
    }
  });
});


describe("resolved scalar bounds avoid repeated calendar encoding", () => {
  it.each(["r5", "r6"] as const)("keeps the staged two-eye schedule while passing its bound directly: %s", version => {
    const parsed = parsePublicSig("1 drop OD q2h x7d then qid; 1 drop OS qid x1mo then bid");
    const dosage = version === "r5" ? parsed.fhir : parsed.fhirNext;
    const query = { from: "2026-11-18T00:00:00+07:00", orderedAt: "2026-11-18T00:00:00+07:00",
      timeZone: "Asia/Bangkok", limit: 10 };
    const iso = (day: number, hour: number) => `2026-11-${day}T${String(hour).padStart(2, "0")}:00:00+07:00`;
    const serialize = Date.prototype.toISOString;
    let encodedExclusiveBounds = 0;
    const spy = vi.spyOn(Date.prototype, "toISOString").mockImplementation(function(this: Date) {
      if (this.getUTCMilliseconds() === 999) encodedExclusiveBounds++;
      return serialize.call(this);
    });
    try {
      expect(nextDueDoses(dosage, query)).toEqual([0, 2, 4, 6, 8, 8, 10, 12, 12, 14].map(hour => iso(18, hour)));
    } finally { spy.mockRestore(); }
    // This source has civil phase ends, not authored fractional instants.
    // Scheduling need not turn each resolved exclusive end into inclusive text.
    expect(encodedExclusiveBounds).toBe(0);
    expect(calculateTotalUnits({ dosage, ...query, durationValue: 3, durationUnit: Unit.Day }))
      .toMatchObject({ totalUnits: 48, unit: "drop" });
    expect(nextDueDoses(dosage, { ...query, from: iso(25, 0), limit: 4 }))
      .toEqual([iso(25, 8), iso(25, 8), iso(25, 12), iso(25, 12)]);
  });
});


describe("calendar month recurrence preserves its supplied clock policy", () => {
  it.each([
    { name: "day 28 is not an end-of-month rule", period: 1, unit: Unit.Month,
      dates: ["2027-01-28", "2027-02-28", "2027-03-28", "2027-04-28"] },
    { name: "day 29", period: 1, unit: Unit.Month,
      dates: ["2027-01-29", "2027-02-28", "2027-03-28", "2027-04-28"] },
    { name: "day 30", period: 1, unit: Unit.Month,
      dates: ["2027-01-30", "2027-02-28", "2027-03-28", "2027-04-28"] },
    { name: "day 31", period: 1, unit: Unit.Month,
      dates: ["2027-01-31", "2027-02-28", "2027-03-28", "2027-04-28"] },
    { name: "leap February", period: 1, unit: Unit.Month,
      dates: ["2028-01-31", "2028-02-29", "2028-03-29", "2028-04-29"] },
    { name: "six-month period", period: 6, unit: Unit.Month,
      dates: ["2027-08-31", "2028-02-29", "2028-08-29", "2029-02-28", "2029-08-28"] },
    { name: "annual leap-day clamping", period: 1, unit: Unit.Year,
      dates: ["2024-02-29", "2025-02-28", "2026-02-28", "2027-02-28", "2028-02-28"] },
  ])("retains sequential clockless clamping for $name in scheduling, later queries and supply", ({ period, unit, dates }) => {
    const dosage: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tablet" } }],
      timing: { repeat: { frequency: 1, period, periodUnit: unit, count: dates.length } } };
    const expected = dates.map(day => day + "T08:15:00+00:00");
    const query = { from: expected[0], orderedAt: expected[0], timeZone: "UTC" };
    expect(nextDueDoses(dosage, { ...query, limit: 10 })).toEqual(expected);
    expect(nextDueDoses(dosage, { ...query, from: dates[1] + "T08:16:00+00:00", limit: 10 }))
      .toEqual(expected.slice(2));
    expect(calculateTotalUnits({ dosage, ...query, from: expected[expected.length - 1],
      durationValue: 1, durationUnit: Unit.Day })).toMatchObject({ totalUnits: 1, unit: "tab" });
  });

  it.each(["r5", "r6"] as const)("retains parsed clockless monthly clamping and local clock across DST: %s", version => {
    const parsed = parsePublicSig("Take 1 tablet monthly for 4 doses.");
    const dosage = version === "r5" ? parsed.fhir : parsed.fhirNext;
    const query = { from: "2027-01-31T08:15:00-05:00", orderedAt: "2027-01-31T08:15:00-05:00",
      timeZone: "America/New_York" };
    expect(nextDueDoses(dosage, { ...query, limit: 6 })).toEqual([
      "2027-01-31T08:15:00-05:00", "2027-02-28T08:15:00-05:00",
      "2027-03-28T08:15:00-04:00", "2027-04-28T08:15:00-04:00",
    ]);
    expect(calculateTotalUnits({ dosage, ...query, from: "2027-03-01T00:00:00-05:00",
      durationValue: 30, durationUnit: Unit.Day }).totalUnits).toBe(1);
  });

  it("keeps later repeated-course queries on the same sequential month-clamping policy", () => {
    const dosage: FhirR6DosageInstruction = { repeatCycle: { value: 1, unit: "mo" }, step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tablet" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: Unit.Day, timeOfDay: ["09:00:00"],
        boundsDuration: { value: 1, unit: "d" } } },
    }] }] };
    const query = { from: "2027-01-31T00:00:00+00:00", orderedAt: "2027-01-31T00:00:00+00:00", timeZone: "UTC" };
    expect(nextDueDoses(dosage, { ...query, limit: 4 })).toEqual([
      "2027-01-31T09:00:00+00:00", "2027-02-28T09:00:00+00:00",
      "2027-03-28T09:00:00+00:00", "2027-04-28T09:00:00+00:00",
    ]);
    expect(nextDueDoses(dosage, { ...query, from: "2027-02-28T12:00:00+00:00", limit: 2 }))
      .toEqual(["2027-03-28T09:00:00+00:00", "2027-04-28T09:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage, ...query, from: "2027-03-30T00:00:00+00:00",
      durationValue: 2, durationUnit: Unit.Day }).totalUnits).toBe(0);
  });

  it.each([
    { name: "monthly", unit: Unit.Month, dates: ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"] },
    { name: "yearly", unit: Unit.Year, dates: ["2024-02-29", "2025-02-28", "2026-02-28", "2027-02-28", "2028-02-29"] },
  ])("preserves the already anchored explicit-clock $name path", ({ unit, dates }) => {
    const dosage: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tablet" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: unit, timeOfDay: ["08:15:00"] } } };
    const origin = dates[0] + "T00:00:00+00:00";
    const query = { from: origin, orderedAt: origin, timeZone: "UTC" };
    expect(nextDueDoses(dosage, { ...query, limit: dates.length }))
      .toEqual(dates.map(day => day + "T08:15:00+00:00"));
  });
});


describe("typed count and interval ownership across fresh projections", () => {
  const origin = "2027-01-01T08:00:00Z";
  const query = { orderedAt: origin, from: origin, timeZone: "UTC", limit: 20 };
  it.each([
    { source: "1 drop ou q15min x 8 doses", period: 15, periodUnit: "min", count: 8, countMax: undefined,
      minutes: 15, administrations: 8, unitsPerAdministration: 2, unit: "drop", days: 1 },
    { source: "1 tab po q0.5h x3 times", period: 30, periodUnit: "min", count: 3, countMax: undefined,
      minutes: 30, administrations: 3, unitsPerAdministration: 1, unit: "tab", days: 1 },
    { source: "1 tab q5min max 3 doses", period: 5, periodUnit: "min", count: undefined, countMax: 3,
      minutes: 5, administrations: 3, unitsPerAdministration: 1, unit: "tab", days: 1 },
    { source: "1 tab PO q48h at 08:00 x14d", period: 48, periodUnit: "h", count: undefined, countMax: undefined,
      minutes: 48 * 60, administrations: 7, unitsPerAdministration: 1, unit: "tab", days: 14 },
    ...["สูงสุด", "ไม่เกิน", "ห้ามเกิน"].flatMap(lead => [
      { source: "รับประทาน 1 เม็ด ทุก 5 นาที " + lead + " 3 ครั้ง", period: 5, periodUnit: "min",
        count: undefined, countMax: 3, minutes: 5, administrations: 3, unitsPerAdministration: 1, unit: "tab", days: 1 },
      { source: "รับประทาน 1 เม็ด ทุก 15 นาที " + lead + " 8 ครั้ง", period: 15, periodUnit: "min",
        count: undefined, countMax: 8, minutes: 15, administrations: 8, unitsPerAdministration: 1, unit: "tab", days: 1 }
    ])
  ])("retains the authored allowance and cadence: $source", fixture => {
    const parsed = parsePublicSig(fixture.source), original = JSON.stringify(parsed);
    const expected = Array.from({ length: fixture.administrations }, (_, index) =>
      Date.parse(origin) + index * fixture.minutes * 60_000);
    const later = new Date(expected[1]).toISOString();
    for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
      JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const before = JSON.stringify(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const recurrence = members[0].schedule?.recurrence;
      expect(recurrence).toMatchObject({ period: fixture.period, periodUnit: fixture.periodUnit });
      expect(recurrence?.count).toBe(fixture.count);
      expect(recurrence?.countMax).toBe(fixture.countMax);
      expect(nextDueDoses(input, query).map(Date.parse)).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: fixture.days, durationUnit: "d" }))
        .toMatchObject({ totalUnits: fixture.administrations * fixture.unitsPerAdministration, unit: fixture.unit });
      expect(nextDueDoses(input, { ...query, from: later }).map(Date.parse)).toEqual(expected.slice(1));
      expect(calculateTotalUnits({ dosage: input, ...query, from: later,
        durationValue: fixture.days, durationUnit: "d" }))
        .toMatchObject({ totalUnits: (fixture.administrations - 1) * fixture.unitsPerAdministration, unit: fixture.unit });
      expect(course.instruction).toBe(fixture.source);
      expect(JSON.stringify(input)).toBe(before);
    }
    expect(JSON.stringify(parsed)).toBe(original);
  });
});


describe("review934 recurrence selection and finite count", () => {
  const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const query = { orderedAt: "2026-01-05T00:00:00Z", from: "2026-01-05T00:00:00Z", timeZone: "UTC", limit: 3 };
  it.each([[14, FhirPeriodUnit.Day, true], [2, FhirPeriodUnit.Week, true], [14, FhirPeriodUnit.Day, false]] as const)(
    "spends the whole eligible period: %s %s weekday=%s", (period, periodUnit, weekday) => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 2, period, periodUnit, timeOfDay: ["09:00:00"],
        ...(weekday ? { dayOfWeek: [FhirDayOfWeek.Monday] } : {}) } } };
    for (const dosage of [row, { step: [{ component: [fresh(row)] }] }, importCanonicalCourse(row)]) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, query)).toEqual(["2026-01-05", "2026-01-12", "2026-01-19"].map(day => day + "T09:00:00+00:00"));
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 14, durationUnit: "d" })).toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.recurrence).toMatchObject({ period, periodUnit });
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });
  it.each([false, true])("resolves a coded range with frequency explicitly present=%s", explicit => {
    const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { code: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation", code: "Q4H" }] },
        repeat: { ...(explicit ? { frequency: 1 } : {}), period: 2, periodMax: 4, periodUnit: FhirPeriodUnit.Hour } } };
    for (const dosage of [row, { step: [{ component: [fresh(row)] }] }]) {
      const before = JSON.stringify(dosage);
      expect(nextDueDoses(dosage, { ...query, limit: 4 })).toEqual(["00", "04", "08", "12"].map(hour => `2026-01-05T${hour}:00:00+00:00`));
      expect(importCanonicalCourse(dosage).stages[0].administrations[0].schedule?.recurrence?.frequency).toBe(explicit ? 1 : undefined);
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });
  const unknown = { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: "unknown" }] };
  const counted = (counts: Partial<NonNullable<NonNullable<FhirDosage["timing"]>["repeat"]>>): FhirDosage => ({
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, ...counts } }
  });
  it.each(["_count", "_countMax"] as const)("retains unresolved %s without opening the finite recurrence", field => {
    const row = counted({ [field]: unknown });
    for (const dosage of [row, { step: [{ component: [fresh(row)] }] }, importCanonicalCourse(row)]) {
      const before = JSON.stringify(dosage);
      expect(() => nextDueDoses(dosage, query)).toThrow(expect.objectContaining({ code: "occurrence-count-unresolved" }));
      expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: "d" }))
        .toThrow(expect.objectContaining({ code: "occurrence-count-unresolved" }));
      expect(JSON.stringify(dosage)).toBe(before);
    }
  });
  it("retains ordinary open and numerically bounded recurrence controls", () => {
    for (const counts of [{}, { count: 2, _count: unknown }, { countMax: 2, _count: unknown }]) {
      const row = counted(counts), expected = "count" in counts || "countMax" in counts ? 2 : 7;
      for (const dosage of [row, { step: [{ component: [fresh(row)] }] }]) {
        expect(nextDueDoses(dosage, { ...query, limit: 7 })).toHaveLength(expected);
        expect(calculateTotalUnits({ dosage, ...query, durationValue: 7, durationUnit: "d" }).totalUnits).toBe(expected);
      }
    }
  });
});


describe("review934 selective target allocation", () => {
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2,
    frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } } };
  it.each(["2 g", "2-4 g"])("retains the whole %s amount without inventing its withheld share", amount => {
    const source = "Apply " + amount + " to both knees daily; skip the left knee dose if the skin is irritated";
    const parsed = parsePublicSig(source), before = JSON.stringify(parsed);
    const course = parsed.meta.canonical.course!, members = course.stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(1);
    if (amount === "2 g") expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 2, unit: "g" });
    else expect(members[0].amounts?.[0].range).toMatchObject({ low: { value: 2, unit: "g" }, high: { value: 4, unit: "g" } });
    expect(members[0].conditionAllocationUnresolved).toBe(true);
    expect(members[0].predicate).toBeUndefined();
    for (const dosage of [parsed, course, members[0], JSON.parse(JSON.stringify(parsed.fhir)), JSON.parse(JSON.stringify(parsed.fhirNext))]) {
      const saved = JSON.stringify(dosage);
      expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: "d" }))
        .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: "d", evaluateCondition: () => false }))
        .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      const evaluations: { condition: unknown; at: string }[] = [];
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: "d",
        evaluateCondition: (condition, at) => { evaluations.push({ condition, at }); return true; } }))
        .toMatchObject({ totalUnits: amount === "2 g" ? 2 : 4, unit: "g" });
      expect(evaluations).toContainEqual({ condition: members[0].conditionTarget?.condition,
        at: "2027-01-01T08:00:00+00:00" });
      expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 2, durationUnit: "d",
        evaluateCondition: (_condition, at) => at.startsWith("2027-01-01") }))
        .toThrow(expect.objectContaining({ code: "condition-allocation-unresolved" }));
      expect(nextDueDoses(dosage, { ...query, evaluateCondition: () => false }))
        .toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
      expect(JSON.stringify(dosage)).toBe(saved);
    }
    expect(parsed.input).toBe(source);
    expect(parsed.fhirNext.renderedInstruction).toBe(source);
    expect(JSON.stringify(parsed)).toBe(before);
  });
  it("retains explicit per-site amounts and an unconditional shared total", () => {
    const independent = parsePublicSig("Apply 2 g to the left knee daily and 3 g to the right knee daily; skip the left knee dose if the skin is irritated");
    for (const dosage of [independent, JSON.parse(JSON.stringify(independent.fhir)), JSON.parse(JSON.stringify(independent.fhirNext))]) {
      expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: "d" }).totalUnits).toBe(5);
      expect(calculateTotalUnits({ dosage, ...query, evaluateCondition: () => false, durationValue: 1, durationUnit: "d" }).totalUnits).toBe(3);
    }
    const control = parsePublicSig("Apply 2 g to both knees daily");
    expect(calculateTotalUnits({ dosage: control, ...query, durationValue: 1, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 2, unit: "g" });
  });
});


describe("FULL6252731992 source-day execution contracts", () => {
  const fixtures: Array<{
    id: string; canonical: CanonicalCourse; query: NextDueDoseOptions;
    durationValue: number; durationUnit?: FhirPeriodUnit;
    expected: { due?: string[]; dueError?: string; totalUnits?: number; totalError?: string; origins?: string[] };
  }> = [
    {"id": "I02-uncounted-omitted-prior", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["After Breakfast"]], "offset": 60, "courseLength": {"value": 1, "unit": "d"}, "courseLengthReference": "event-source-day"}}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}, {"start": {"anchor": "previous-phase-next-day"}, "administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "clocks": ["10:00:00"], "count": 1}}, "amounts": [{"quantity": {"value": 2, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T00:00:00Z", "from": "2027-01-02T00:00:00Z", "timeZone": "UTC", "limit": 4, "eventClock": {"CM": "08:00"}}, "durationValue": 2, "expected": {"due": ["2027-01-02T09:00:00+00:00", "2027-01-03T10:00:00+00:00"], "totalUnits": 3}},
    {"id": "I02-uncounted-zero-prior", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["After Breakfast"]], "offset": 60, "courseLength": {"value": 1, "unit": "d"}, "courseLengthReference": "event-source-day"}}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}, {"start": {"anchor": "previous-phase-next-day"}, "administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "clocks": ["10:00:00"], "count": 1}}, "amounts": [{"quantity": {"value": 2, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T00:00:00Z", "from": "2027-01-02T00:00:00Z", "timeZone": "UTC", "limit": 4, "eventClock": {"CM": "08:00"}, "priorCount": 0}, "durationValue": 2, "expected": {"due": ["2027-01-02T09:00:00+00:00", "2027-01-03T10:00:00+00:00"], "totalUnits": 3}},
    {"id": "B02-clipped-date-disjoint", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["Before Breakfast"]], "offsetMin": 30, "offsetMax": 60, "clocks": ["07:00:00"], "courseLength": {"value": 1, "unit": "d"}, "courseLengthReference": "event-source-day"}, "explicitEvents": ["2027-01-03"]}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T08:30:00Z", "from": "2027-01-03T08:05:00Z", "timeZone": "UTC", "limit": 2}, "durationValue": 15, "durationUnit": FhirPeriodUnit.Minute, "expected": {"totalUnits": 0}},
    {"id": "B02-clipped-date-overlap", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["Before Breakfast"]], "offsetMin": 30, "offsetMax": 60, "clocks": ["07:00:00"], "courseLength": {"value": 1, "unit": "d"}, "courseLengthReference": "event-source-day"}, "explicitEvents": ["2027-01-03"]}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T08:30:00Z", "from": "2027-01-03T07:50:00Z", "timeZone": "UTC", "limit": 2}, "durationValue": 15, "durationUnit": FhirPeriodUnit.Minute, "expected": {"totalError": "timing-required"}},
    {"id": "B02-resolved-anchor-range-disjoint", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["Before Breakfast"]], "offsetMin": 30, "offsetMax": 60, "clocks": ["07:00:00"], "courseLength": {"value": 1, "unit": "d"}, "courseLengthReference": "event-source-day"}, "explicitEvents": ["2027-01-03"]}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T08:30:00Z", "from": "2027-01-03T08:05:00Z", "timeZone": "UTC", "limit": 2, "eventClock": {"CM": "08:00"}}, "durationValue": 15, "durationUnit": FhirPeriodUnit.Minute, "expected": {"totalUnits": 0}},
    {"id": "B16-expired-recurring-range", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["After Breakfast"]], "offsetMin": 30, "offsetMax": 60, "courseLength": {"value": 1, "unit": "d"}, "courseLengthReference": "event-source-day"}}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T00:00:00Z", "from": "2027-01-04T00:00:00Z", "timeZone": "UTC", "limit": 2}, "durationValue": 1, "expected": {"due": [], "totalUnits": 0}},
    {"id": "B16-overlapping-recurring-range", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["After Breakfast"]], "offsetMin": 30, "offsetMax": 60, "courseLength": {"value": 1, "unit": "d"}, "courseLengthReference": "event-source-day"}}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T00:00:00Z", "from": "2027-01-02T08:00:00Z", "timeZone": "UTC", "limit": 2}, "durationValue": 1, "expected": {"dueError": "timing-required", "totalError": "timing-required"}},
    {"id": "B16-expired-with-independent-clock", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["After Breakfast"]], "offsetMin": 30, "offsetMax": 60, "courseLength": {"value": 1, "unit": "d"}, "courseLengthReference": "event-source-day", "clocks": ["07:00:00"]}}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T00:00:00Z", "from": "2027-01-04T00:00:00Z", "timeZone": "UTC", "limit": 2}, "durationValue": 1, "expected": {"due": [], "totalUnits": 0}},
    {"id": "B21-configured-shift-coincident-clock", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["After Breakfast"]], "clocks": ["08:30:00"]}}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T00:00:00Z", "from": "2027-01-02T00:00:00Z", "timeZone": "UTC", "limit": 1, "eventClock": {"CM": "08:00"}, "mealOffsets": {"PCM": 30}}, "durationValue": 1, "expected": {"due": ["2027-01-02T08:30:00+00:00"], "origins": ["anchor:PCM", "clock:08:30:00"]}},
    {"id": "B21-clock-outside-source-window", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["After Breakfast"]], "clocks": ["08:30:00"], "courseLength": {"value": 8.25, "unit": "h"}, "courseLengthReference": "event-source-day"}}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T00:00:00Z", "from": "2027-01-02T00:00:00Z", "timeZone": "UTC", "limit": 1, "eventClock": {"CM": "08:00"}, "mealOffsets": {"PCM": 30}}, "durationValue": 1, "expected": {"due": ["2027-01-02T08:30:00+00:00"], "origins": ["anchor:PCM"]}},
    {"id": "B21-anchor-outside-source-window", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["Before Breakfast"]], "clocks": ["08:30:00"], "courseLength": {"value": 8.75, "unit": "h"}, "courseLengthReference": "event-source-day"}}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T00:00:00Z", "from": "2027-01-02T00:00:00Z", "timeZone": "UTC", "limit": 1, "eventClock": {"CM": "09:00"}, "mealOffsets": {"ACM": -30}}, "durationValue": 1, "expected": {"due": ["2027-01-02T08:30:00+00:00"], "origins": ["clock:08:30:00"]}}
  ];
  it.each(fixtures)("$id", fixture => {
    const projected = projectCanonicalCourse(fixture.canonical);
    for (const input of [fixture.canonical, projected.fhir, projected.fhirNext]) {
      const before = structuredClone(input), options = structuredClone(fixture.query);
      if (fixture.expected.due) {
        expect(nextDueDoses(input, fixture.query)).toEqual(fixture.expected.due);
        expect(nextDueDosesDetailed(input, fixture.query).map(dose => dose.time)).toEqual(fixture.expected.due);
      }
      if (fixture.expected.dueError) {
        expect(() => nextDueDoses(input, fixture.query)).toThrowError(expect.objectContaining({ code: fixture.expected.dueError }));
        expect(() => nextDueDosesDetailed(input, fixture.query)).toThrowError(expect.objectContaining({ code: fixture.expected.dueError }));
      }
      const supply = () => calculateTotalUnits({
        dosage: input, ...fixture.query, durationValue: fixture.durationValue,
        durationUnit: fixture.durationUnit ?? FhirPeriodUnit.Day
      });
      if (fixture.expected.totalError)
        expect(supply).toThrowError(expect.objectContaining({ code: fixture.expected.totalError }));
      if (fixture.expected.totalUnits !== undefined)
        expect(supply()).toEqual({ totalUnits: fixture.expected.totalUnits, unit: "tab", quantityKind: "scheduled" });
      if (fixture.expected.origins) {
        const details = nextDueDosesDetailed(input, fixture.query);
        expect(details).toHaveLength(1);
        expect(details[0].origins).toEqual(fixture.expected.origins.map(value => value.startsWith("anchor:")
          ? { kind: "anchor", code: value.slice(7), event: "CM" }
          : { kind: "clock", clock: value.slice(6) }));
      }
      expect(input).toEqual(before); expect(fixture.query).toEqual(options);
    }
  });
});


describe("FULL6254296665 recorded completion and recurring range expiry", () => {
  const fixtures: Array<{
    id: string; canonical: CanonicalCourse; query: NextDueDoseOptions;
    durationValue: number; durationUnit: FhirPeriodUnit;
    expected: { due?: string[]; dueError?: string; totalUnits?: number; totalError?: string };
  }> = [
    {"id": "I03-no-recorded-dose-control", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["After Breakfast"]], "offset": 60, "courseLength": {"value": 1, "unit": "d"}, "courseLengthReference": "event-source-day"}}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}, {"start": {"anchor": "previous-phase-next-day"}, "administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "clocks": ["10:00:00"], "count": 1}}, "amounts": [{"quantity": {"value": 2, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T00:00:00Z", "from": "2027-01-03T00:00:00Z", "timeZone": "UTC", "limit": 4, "eventClock": {"CM": "08:00"}}, "durationValue": 1, "durationUnit": FhirPeriodUnit.Day, "expected": {"due": ["2027-01-03T10:00:00+00:00"], "totalUnits": 2}},
    {"id": "I03-recorded-point-before-nominal-end", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["After Breakfast"]], "offset": 60, "courseLength": {"value": 1, "unit": "d"}, "courseLengthReference": "event-source-day"}}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}, {"start": {"anchor": "previous-phase-next-day"}, "administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "clocks": ["10:00:00"], "count": 1}}, "amounts": [{"quantity": {"value": 2, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T00:00:00Z", "from": "2027-01-03T00:00:00Z", "timeZone": "UTC", "limit": 4, "eventClock": {"CM": "08:00"}, "priorDoseTimes": ["2027-01-02T09:00:00Z"]}, "durationValue": 1, "durationUnit": FhirPeriodUnit.Day, "expected": {"due": ["2027-01-03T10:00:00+00:00"], "totalUnits": 2}},
    {"id": "I03-recorded-elapsed-before-nominal-end", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["After Breakfast"]], "offset": 60, "courseLength": {"value": 1, "unit": "d"}, "courseLengthReference": "event-source-day", "occurrenceDuration": 2, "occurrenceDurationUnit": FhirPeriodUnit.Hour}}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}, {"start": {"anchor": "previous-phase-next-day"}, "administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "clocks": ["10:00:00"], "count": 1}}, "amounts": [{"quantity": {"value": 2, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T00:00:00Z", "from": "2027-01-03T00:00:00Z", "timeZone": "UTC", "limit": 4, "eventClock": {"CM": "08:00"}, "priorDoseTimes": ["2027-01-02T09:00:00Z"]}, "durationValue": 1, "durationUnit": FhirPeriodUnit.Day, "expected": {"due": ["2027-01-03T10:00:00+00:00"], "totalUnits": 2}},
    {"id": "I03-recorded-elapsed-overhang-control", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["After Breakfast"]], "offset": 60, "courseLength": {"value": 1, "unit": "d"}, "courseLengthReference": "event-source-day", "occurrenceDuration": 2, "occurrenceDurationUnit": FhirPeriodUnit.Hour}}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}, {"start": {"anchor": "previous-phase-next-day"}, "administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "clocks": ["10:00:00"], "count": 1}}, "amounts": [{"quantity": {"value": 2, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T00:00:00Z", "from": "2027-01-03T00:00:00Z", "timeZone": "UTC", "limit": 4, "eventClock": {"CM": "08:00"}, "priorDoseTimes": ["2027-01-02T23:00:00Z"]}, "durationValue": 1, "durationUnit": FhirPeriodUnit.Day, "expected": {"due": ["2027-01-04T10:00:00+00:00"], "totalUnits": 0}},
    {"id": "B02-before-min-only-expired", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["Before Breakfast"]], "courseLength": {"value": 1, "unit": "d"}, "courseLengthReference": "event-source-day", "offsetMin": 30}}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T00:00:00Z", "from": "2027-01-03T00:00:00Z", "timeZone": "UTC", "limit": 4}, "durationValue": 60, "durationUnit": FhirPeriodUnit.Minute, "expected": {"due": [], "totalUnits": 0}},
    {"id": "B02-before-min-only-overlap-control", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["Before Breakfast"]], "courseLength": {"value": 1, "unit": "d"}, "courseLengthReference": "event-source-day", "offsetMin": 30}}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T00:00:00Z", "from": "2027-01-02T00:00:00Z", "timeZone": "UTC", "limit": 4}, "durationValue": 60, "durationUnit": FhirPeriodUnit.Minute, "expected": {"dueError": "timing-required", "totalError": "timing-required"}},
    {"id": "B02-after-min-only-unbounded-control", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["After Breakfast"]], "courseLength": {"value": 1, "unit": "d"}, "courseLengthReference": "event-source-day", "offsetMin": 30}}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T00:00:00Z", "from": "2027-01-03T00:00:00Z", "timeZone": "UTC", "limit": 4}, "durationValue": 60, "durationUnit": FhirPeriodUnit.Minute, "expected": {"dueError": "timing-required", "totalError": "timing-required"}},
    {"id": "B02-after-max-only-expired", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["After Breakfast"]], "courseLength": {"value": 1, "unit": "d"}, "courseLengthReference": "event-source-day", "offsetMax": 60}}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T00:00:00Z", "from": "2027-01-03T02:00:00Z", "timeZone": "UTC", "limit": 4}, "durationValue": 60, "durationUnit": FhirPeriodUnit.Minute, "expected": {"due": [], "totalUnits": 0}},
    {"id": "B03-configured-dinner-expired", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["After Dinner"]], "courseLength": {"value": 1, "unit": "d"}, "courseLengthReference": "event-source-day", "offsetMin": 30, "offsetMax": 60}}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T00:00:00Z", "from": "2027-01-03T00:45:00Z", "timeZone": "UTC", "limit": 4, "eventClock": {"CV": "23:30"}}, "durationValue": 60, "durationUnit": FhirPeriodUnit.Minute, "expected": {"due": [], "totalUnits": 0}},
    {"id": "B03-configured-dinner-overlap-control", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["After Dinner"]], "courseLength": {"value": 1, "unit": "d"}, "courseLengthReference": "event-source-day", "offsetMin": 30, "offsetMax": 60}}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T00:00:00Z", "from": "2027-01-03T00:15:00Z", "timeZone": "UTC", "limit": 4, "eventClock": {"CV": "23:30"}}, "durationValue": 60, "durationUnit": FhirPeriodUnit.Minute, "expected": {"dueError": "timing-required", "totalError": "timing-required"}},
    {"id": "B03-configured-dinner-inclusive-end-control", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["After Dinner"]], "courseLength": {"value": 1, "unit": "d"}, "courseLengthReference": "event-source-day", "offsetMin": 30, "offsetMax": 60}}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T00:00:00Z", "from": "2027-01-03T00:30:00Z", "timeZone": "UTC", "limit": 4, "eventClock": {"CV": "23:30"}}, "durationValue": 60, "durationUnit": FhirPeriodUnit.Minute, "expected": {"dueError": "timing-required", "totalError": "timing-required"}},
    {"id": "B03-configured-dinner-past-inclusive-end", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["After Dinner"]], "courseLength": {"value": 1, "unit": "d"}, "courseLengthReference": "event-source-day", "offsetMin": 30, "offsetMax": 60}}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T00:00:00Z", "from": "2027-01-03T00:30:00.001Z", "timeZone": "UTC", "limit": 4, "eventClock": {"CV": "23:30"}}, "durationValue": 60, "durationUnit": FhirPeriodUnit.Minute, "expected": {"due": [], "totalUnits": 0}},
    {"id": "B03-unconfigured-dinner-control", "canonical": {"kind": "course", "stages": [{"administrations": [{"kind": "administration", "schedule": {"recurrence": {"frequency": 1, "period": 1, "periodUnit": FhirPeriodUnit.Day, "anchors": [EventTiming["After Dinner"]], "courseLength": {"value": 1, "unit": "d"}, "courseLengthReference": "event-source-day", "offsetMin": 30, "offsetMax": 60}}, "amounts": [{"quantity": {"value": 1, "unit": "tab"}}]}]}]}, "query": {"orderedAt": "2027-01-02T00:00:00Z", "from": "2027-01-03T00:45:00Z", "timeZone": "UTC", "limit": 4}, "durationValue": 60, "durationUnit": FhirPeriodUnit.Minute, "expected": {"dueError": "timing-required", "totalError": "timing-required"}}
  ];
  it.each(fixtures)("$id", fixture => {
    const beforeFixture = structuredClone(fixture);
    const projected = projectCanonicalCourse(fixture.canonical);
    for (const input of [fixture.canonical, projected.fhir, projected.fhirNext]) {
      const before = structuredClone(input), options = structuredClone(fixture.query);
      if (fixture.expected.due) {
        expect(nextDueDoses(input, fixture.query)).toEqual(fixture.expected.due);
        expect(nextDueDosesDetailed(input, fixture.query).map(dose => ({
          time: dose.time, value: dose.administration.amounts?.[0].quantity.value,
          unit: dose.administration.amounts?.[0].quantity.unit
        }))).toEqual(fixture.expected.due.map(time => ({
          time, value: fixture.id.startsWith("I03-") ? 2 : 1, unit: "tab"
        })));
      }
      if (fixture.expected.dueError) {
        expect(() => nextDueDoses(input, fixture.query))
          .toThrowError(expect.objectContaining({ code: fixture.expected.dueError }));
        expect(() => nextDueDosesDetailed(input, fixture.query))
          .toThrowError(expect.objectContaining({ code: fixture.expected.dueError }));
      }
      const supply = () => calculateTotalUnits({
        dosage: input, ...fixture.query, durationValue: fixture.durationValue,
        durationUnit: fixture.durationUnit
      });
      if (fixture.expected.totalError)
        expect(supply).toThrowError(expect.objectContaining({ code: fixture.expected.totalError }));
      if (fixture.expected.totalUnits !== undefined)
        expect(supply()).toEqual({ totalUnits: fixture.expected.totalUnits, unit: "tab", quantityKind: "scheduled" });
      expect(input).toStrictEqual(before); expect(fixture.query).toStrictEqual(options);
    }
    expect(fixture).toStrictEqual(beforeFixture);
  });
});
