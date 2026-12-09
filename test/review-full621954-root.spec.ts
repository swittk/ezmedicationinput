import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceRelation, FhirPeriodUnit, compareDosages, combineMultilingualDosages,
  parseSig, importCanonicalCourse, toFhirR5Dosages, toDosageDetails, formatSig,
  nextDueDoses, calculateTotalUnits, type FhirDosage
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const forms = ["native", "r5", "r6"] as const;
const independentInput = (row: FhirDosage, form: typeof forms[number]) =>
  form === "native" ? importCanonicalCourse(row) : form === "r6" ? fresh(toDosageDetails([row])) : fresh(row);
const parsedViews = (source: string) => {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)];
};
const query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
  frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
};

describe("FULL621954 root independent clinical ownership", () => {
  for (const located of [true, false]) it.each(forms)(
    "retains the registered wound qualifier against code-only PRN in %s: located=" + located,
    form => {
      const code = located ? "418363000:363698007=82169009" : "418363000";
      const suffix = located ? " at left knee" : "";
      const reason = (text?: string): FhirDosage => ({
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
        asNeeded: true, asNeededFor: [{ ...(text ? { text } : {}),
          coding: [{ system: "http://snomed.info/sct", code }] }]
      });
      const qualified = independentInput(reason("wound itching" + suffix), form);
      const plain = independentInput(reason("itching" + suffix), form);
      const alias = independentInput(reason("itch" + suffix), form);
      const codeOnly = independentInput(reason(), form);
      const saved = structuredClone([qualified, plain, alias, codeOnly]);
      expect(compareDosages(qualified, codeOnly).status).toBe("different");
      expect(compareDosages(codeOnly, qualified).status).toBe("different");
      expect(combineMultilingualDosages({ en: qualified, th: codeOnly }).ok).toBe(false);
      expect(compareDosages(plain, codeOnly).status).toBe("equivalent");
      expect(compareDosages(alias, plain).status).toBe("equivalent");
      expect(formatSig(qualified, "long", { locale: "en" }).toLowerCase()).toContain("wound itching" + suffix);
      expect([qualified, plain, alias, codeOnly]).toStrictEqual(saved);
    }
  );

  it.each([", then please call your doctor if bleeding continues.", ", then please call your doctor."])(
    "keeps the measured rinse indication before %s", tail => {
      const source = "Rinse 10 mL twice daily for 30 seconds when pain starts" + tail;
      for (const input of parsedViews(source)) {
        const saved = structuredClone(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        const member = members[0], graph = member.syntax!.instructionGraph!;
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(member.asNeeded).toBe(true);
        expect(member.predicate).toBeUndefined();
        expect(member.syntax?.prn?.reason).toMatchObject({ triggerPhase: "onset", coding: { code: "22253000" } });
        expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" }
        }));
        expect(graph.relations?.some(relation => relation.kind === AdviceRelation.When)).toBe(false);
        const call = graph.actions.findIndex(action => action.predicate.lemma === "call");
        expect(call).toBeGreaterThanOrEqual(0);
        if (tail.includes("if")) expect(graph.relations).toContainEqual(expect.objectContaining({
          kind: AdviceRelation.If, toActionIndex: call, condition: expect.objectContaining({ text: "bleeding continues" })
        }));
        expect(nextDueDoses(input, query)).toEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
          "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 40, unit: "mL", quantityKind: "maximum" });
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("at onset of pain");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toMatch(/เมื่อเริ่ม(?:มี)?(?:อาการ)?ปวด/u);
        expect(course.instruction).toBe(source);
        expect(input).toStrictEqual(saved);
      }
    }
  );

  it.each([
    "Sprinkle the granules in applesauce with 5 mL of water",
    "Sprinkle the granules with 5 mL of water",
    "Sprinkle the granules before breakfast in applesauce with 5 mL of water",
    "Sprinkle the granules with breakfast, in applesauce with 5 mL of water"
  ])("keeps the accompaniment amount with water in %s", source => {
    for (const input of parsedViews(source)) {
      const saved = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], action = member.syntax!.instructionGraph!.actions[0];
      expect(member.amounts).toBeUndefined();
      expect(action.predicate.lemma).toBe("sprinkle");
      expect(action.args.some(argument => argument.role === AdviceArgumentRole.Amount)).toBe(false);
      const water = action.args.find(argument => argument.role === AdviceArgumentRole.Material &&
        argument.relation === AdviceRelation.With);
      expect(water?.text).toBe("5 mL of water");
      if (source.includes("applesauce")) {
        const applesauce = action.args.find(argument => argument.role === AdviceArgumentRole.Material &&
          argument.relation === AdviceRelation.In);
        expect(applesauce?.text).toBe("applesauce");
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toMatch(/\bin applesauce\b/iu);
      }
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/with\s+5\s*mL\s+(?:of\s+)?water/iu);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .not.toMatch(/granules\s+5\s*mL/iu);
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(saved);
    }
  });
});

import { areDosagesEquivalent } from "../src";

describe("FULL622223 root condition and complete symptom ownership", () => {
  it.each([", then call your doctor", ", call your doctor"])(
    "keeps the sore-throat antecedent with Call after %s", tail => {
      const source = "Rinse 10 mL twice daily for 30 seconds if sore throat" + tail;
      for (const input of parsedViews(source)) {
        const saved = structuredClone(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        const member = members[0], graph = member.syntax!.instructionGraph!;
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(member.asNeeded).not.toBe(true);
        expect(member.predicate).toBeUndefined();
        expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" }
        }));
        const call = graph.actions.findIndex(action => action.predicate.lemma === "call");
        expect(call).toBeGreaterThanOrEqual(0);
        expect(graph.relations).toContainEqual(expect.objectContaining({
          kind: AdviceRelation.If, toActionIndex: call,
          condition: expect.objectContaining({ text: "sore throat" })
        }));
        expect(nextDueDoses(input, query)).toEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
          "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 40, unit: "mL" });
        expect(course.instruction).toBe(source);
        expect(input).toStrictEqual(saved);
      }
    }
  );

  it.each(forms)("compares registered wound-itch aliases by their complete meaning in %s", form => {
    const reason = (text?: string): FhirDosage => ({
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      asNeeded: true, asNeededFor: [{ ...(text ? { text } : {}),
        coding: [{ system: "http://snomed.info/sct", code: "418363000" }] }]
    });
    const left = independentInput(reason("wound itch"), form);
    const right = independentInput(reason("itching of wound"), form);
    const plain = independentInput(reason(), form);
    const saved = structuredClone([left, right, plain]);
    expect(compareDosages(left, right).status).toBe("equivalent");
    expect(compareDosages(right, left).status).toBe("equivalent");
    expect(areDosagesEquivalent(left, right)).toBe(true);
    expect(compareDosages(left, plain).status).toBe("different");
    expect(compareDosages(right, plain).status).toBe("different");
    expect([left, right, plain]).toStrictEqual(saved);
  });
});

// Retain the complete later Root review group beside the existing Root ownership controls.
import * as Q901 from "../src/index";
import type { CanonicalCourse, FhirR6DosageInstruction } from "../src/index";

{

type Q901Fixture = {
  id: string; finding: string; family: "weekday" | "clinical" | "clock"; source: string;
  qualified?: boolean; metadataOnly?: boolean; physical?: boolean; warning?: string;
  native?: CanonicalCourse; row?: FhirDosage; expectedClocks?: string[];
  amount?: number; unit?: string; blockedDue?: string[]; blockedTotal?: number;
};
const packet = {
  "baseHead": "1045e0acf6c3414da8acab34f585abc11d190d3d",
  "fixtures": [
    {
      "id": "negated-take-qualified",
      "finding": "I05",
      "family": "weekday",
      "source": "Do not take on Mondays or on the day of your blood test",
      "qualified": true,
      "metadataOnly": false,
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "schedule": {
                  "recurrence": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "clocks": [
                      "08:00:00"
                    ]
                  }
                },
                "syntax": {
                  "kind": "administration",
                  "rawText": "Do not take on Mondays or on the day of your blood test",
                  "raw": {
                    "text": "Do not take on Mondays or on the day of your blood test",
                    "start": 0,
                    "end": 55
                  },
                  "leftovers": [],
                  "evidence": [],
                  "confidence": 1,
                  "instructionGraph": {
                    "sourceText": "Do not take on Mondays or on the day of your blood test",
                    "sourceLocale": "en",
                    "actions": [
                      {
                        "force": "instruction",
                        "predicate": {
                          "lemma": "take",
                          "display": "Take",
                          "semanticClass": "administration"
                        },
                        "sourceText": "Do not take on Mondays or on the day of your blood test",
                        "span": {
                          "start": 0,
                          "end": 55
                        },
                        "args": [
                          {
                            "role": "time",
                            "text": "Mondays",
                            "normalized": "mon",
                            "relation": "on",
                            "span": {
                              "start": 15,
                              "end": 22
                            }
                          }
                        ],
                        "polarity": "negate"
                      }
                    ]
                  }
                },
                "excludedWeekdays": [
                  "mon"
                ]
              }
            ]
          }
        ]
      },
      "row": {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "extension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
            "extension": [
              {
                "url": "sourceText",
                "valueString": "Do not take on Mondays or on the day of your blood test"
              },
              {
                "url": "sourceLocale",
                "valueCode": "en"
              },
              {
                "url": "action",
                "extension": [
                  {
                    "url": "force",
                    "valueCode": "instruction"
                  },
                  {
                    "url": "polarity",
                    "valueCode": "negate"
                  },
                  {
                    "url": "predicateLemma",
                    "valueString": "take"
                  },
                  {
                    "url": "predicateDisplay",
                    "valueString": "Take"
                  },
                  {
                    "url": "semanticClass",
                    "valueString": "administration"
                  },
                  {
                    "url": "spanStart",
                    "valueInteger": 0
                  },
                  {
                    "url": "spanEnd",
                    "valueInteger": 55
                  },
                  {
                    "url": "sourceText",
                    "valueString": "Do not take on Mondays or on the day of your blood test"
                  },
                  {
                    "url": "argument",
                    "extension": [
                      {
                        "url": "role",
                        "valueCode": "time"
                      },
                      {
                        "url": "text",
                        "valueString": "Mondays"
                      },
                      {
                        "url": "normalized",
                        "valueString": "mon"
                      },
                      {
                        "url": "relation",
                        "valueCode": "on"
                      },
                      {
                        "url": "spanStart",
                        "valueInteger": 15
                      },
                      {
                        "url": "spanEnd",
                        "valueInteger": 22
                      }
                    ]
                  }
                ]
              }
            ]
          },
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
            "extension": [
              {
                "url": "day",
                "valueCode": "mon"
              }
            ]
          }
        ]
      }
    },
    {
      "id": "negated-take-plain",
      "finding": "I05",
      "family": "weekday",
      "source": "Do not take on Mondays",
      "qualified": false,
      "metadataOnly": false,
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "schedule": {
                  "recurrence": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "clocks": [
                      "08:00:00"
                    ]
                  }
                },
                "syntax": {
                  "kind": "administration",
                  "rawText": "Do not take on Mondays",
                  "raw": {
                    "text": "Do not take on Mondays",
                    "start": 0,
                    "end": 22
                  },
                  "leftovers": [],
                  "evidence": [],
                  "confidence": 1,
                  "instructionGraph": {
                    "sourceText": "Do not take on Mondays",
                    "sourceLocale": "en",
                    "actions": [
                      {
                        "force": "instruction",
                        "predicate": {
                          "lemma": "take",
                          "display": "Take",
                          "semanticClass": "administration"
                        },
                        "sourceText": "Do not take on Mondays",
                        "span": {
                          "start": 0,
                          "end": 22
                        },
                        "args": [
                          {
                            "role": "time",
                            "text": "Mondays",
                            "normalized": "mon",
                            "relation": "on",
                            "span": {
                              "start": 15,
                              "end": 22
                            }
                          }
                        ],
                        "polarity": "negate"
                      }
                    ]
                  }
                },
                "excludedWeekdays": [
                  "mon"
                ]
              }
            ]
          }
        ]
      },
      "row": {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "extension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
            "extension": [
              {
                "url": "sourceText",
                "valueString": "Do not take on Mondays"
              },
              {
                "url": "sourceLocale",
                "valueCode": "en"
              },
              {
                "url": "action",
                "extension": [
                  {
                    "url": "force",
                    "valueCode": "instruction"
                  },
                  {
                    "url": "polarity",
                    "valueCode": "negate"
                  },
                  {
                    "url": "predicateLemma",
                    "valueString": "take"
                  },
                  {
                    "url": "predicateDisplay",
                    "valueString": "Take"
                  },
                  {
                    "url": "semanticClass",
                    "valueString": "administration"
                  },
                  {
                    "url": "spanStart",
                    "valueInteger": 0
                  },
                  {
                    "url": "spanEnd",
                    "valueInteger": 22
                  },
                  {
                    "url": "sourceText",
                    "valueString": "Do not take on Mondays"
                  },
                  {
                    "url": "argument",
                    "extension": [
                      {
                        "url": "role",
                        "valueCode": "time"
                      },
                      {
                        "url": "text",
                        "valueString": "Mondays"
                      },
                      {
                        "url": "normalized",
                        "valueString": "mon"
                      },
                      {
                        "url": "relation",
                        "valueCode": "on"
                      },
                      {
                        "url": "spanStart",
                        "valueInteger": 15
                      },
                      {
                        "url": "spanEnd",
                        "valueInteger": 22
                      }
                    ]
                  }
                ]
              }
            ]
          },
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
            "extension": [
              {
                "url": "day",
                "valueCode": "mon"
              }
            ]
          }
        ]
      }
    },
    {
      "id": "skip-plain-exclusion",
      "finding": "B16",
      "family": "weekday",
      "source": "Skip on Mondays",
      "qualified": false,
      "metadataOnly": false,
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "schedule": {
                  "recurrence": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "clocks": [
                      "08:00:00"
                    ]
                  }
                },
                "syntax": {
                  "kind": "administration",
                  "rawText": "Skip on Mondays",
                  "raw": {
                    "text": "Skip on Mondays",
                    "start": 0,
                    "end": 15
                  },
                  "leftovers": [],
                  "evidence": [],
                  "confidence": 1,
                  "instructionGraph": {
                    "sourceText": "Skip on Mondays",
                    "sourceLocale": "en",
                    "actions": [
                      {
                        "force": "instruction",
                        "predicate": {
                          "lemma": "skip",
                          "display": "Skip",
                          "semanticClass": "withhold-administration"
                        },
                        "sourceText": "Skip on Mondays",
                        "span": {
                          "start": 0,
                          "end": 15
                        },
                        "args": [
                          {
                            "role": "time",
                            "text": "Mondays",
                            "normalized": "mon",
                            "relation": "on",
                            "span": {
                              "start": 8,
                              "end": 15
                            }
                          }
                        ]
                      }
                    ]
                  }
                },
                "excludedWeekdays": [
                  "mon"
                ]
              }
            ]
          }
        ]
      },
      "row": {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "extension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
            "extension": [
              {
                "url": "sourceText",
                "valueString": "Skip on Mondays"
              },
              {
                "url": "sourceLocale",
                "valueCode": "en"
              },
              {
                "url": "action",
                "extension": [
                  {
                    "url": "force",
                    "valueCode": "instruction"
                  },
                  {
                    "url": "predicateLemma",
                    "valueString": "skip"
                  },
                  {
                    "url": "predicateDisplay",
                    "valueString": "Skip"
                  },
                  {
                    "url": "semanticClass",
                    "valueString": "withhold-administration"
                  },
                  {
                    "url": "spanStart",
                    "valueInteger": 0
                  },
                  {
                    "url": "spanEnd",
                    "valueInteger": 15
                  },
                  {
                    "url": "sourceText",
                    "valueString": "Skip on Mondays"
                  },
                  {
                    "url": "argument",
                    "extension": [
                      {
                        "url": "role",
                        "valueCode": "time"
                      },
                      {
                        "url": "text",
                        "valueString": "Mondays"
                      },
                      {
                        "url": "normalized",
                        "valueString": "mon"
                      },
                      {
                        "url": "relation",
                        "valueCode": "on"
                      },
                      {
                        "url": "spanStart",
                        "valueInteger": 8
                      },
                      {
                        "url": "spanEnd",
                        "valueInteger": 15
                      }
                    ]
                  }
                ]
              }
            ]
          },
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
            "extension": [
              {
                "url": "day",
                "valueCode": "mon"
              }
            ]
          }
        ]
      }
    },
    {
      "id": "skip-metadata-exclusion",
      "finding": "B16",
      "family": "weekday",
      "source": "Skip on Mondays",
      "qualified": false,
      "metadataOnly": true,
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "schedule": {
                  "recurrence": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "clocks": [
                      "08:00:00"
                    ]
                  }
                },
                "syntax": {
                  "kind": "administration",
                  "rawText": "",
                  "raw": {
                    "text": "",
                    "start": 0,
                    "end": 0
                  },
                  "leftovers": [],
                  "evidence": [],
                  "confidence": 1,
                  "instructionGraph": {
                    "sourceText": "",
                    "sourceLocale": "en",
                    "actions": [
                      {
                        "force": "instruction",
                        "predicate": {
                          "lemma": "skip",
                          "display": "Skip",
                          "semanticClass": "withhold-administration"
                        },
                        "sourceText": "",
                        "span": {
                          "start": 0,
                          "end": 15
                        },
                        "args": [
                          {
                            "role": "time",
                            "text": "Mondays",
                            "normalized": "mon",
                            "relation": "on",
                            "span": {
                              "start": 8,
                              "end": 15
                            }
                          }
                        ],
                        "sourceExtensions": [
                          {
                            "url": "sourceText",
                            "_valueString": {
                              "id": "withholding-source-value",
                              "extension": [
                                {
                                  "url": "urn:clinic:source-note",
                                  "valueString": "retain source metadata"
                                }
                              ]
                            }
                          }
                        ]
                      }
                    ]
                  }
                },
                "excludedWeekdays": [
                  "mon"
                ]
              }
            ]
          }
        ]
      },
      "row": {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "extension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
            "extension": [
              {
                "url": "sourceLocale",
                "valueCode": "en"
              },
              {
                "url": "action",
                "extension": [
                  {
                    "url": "force",
                    "valueCode": "instruction"
                  },
                  {
                    "url": "predicateLemma",
                    "valueString": "skip"
                  },
                  {
                    "url": "predicateDisplay",
                    "valueString": "Skip"
                  },
                  {
                    "url": "semanticClass",
                    "valueString": "withhold-administration"
                  },
                  {
                    "url": "spanStart",
                    "valueInteger": 0
                  },
                  {
                    "url": "spanEnd",
                    "valueInteger": 15
                  },
                  {
                    "url": "sourceText",
                    "_valueString": {
                      "id": "withholding-source-value",
                      "extension": [
                        {
                          "url": "urn:clinic:source-note",
                          "valueString": "retain source metadata"
                        }
                      ]
                    }
                  },
                  {
                    "url": "argument",
                    "extension": [
                      {
                        "url": "role",
                        "valueCode": "time"
                      },
                      {
                        "url": "text",
                        "valueString": "Mondays"
                      },
                      {
                        "url": "normalized",
                        "valueString": "mon"
                      },
                      {
                        "url": "relation",
                        "valueCode": "on"
                      },
                      {
                        "url": "spanStart",
                        "valueInteger": 8
                      },
                      {
                        "url": "spanEnd",
                        "valueInteger": 15
                      }
                    ]
                  }
                ]
              }
            ]
          },
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
            "extension": [
              {
                "url": "day",
                "valueCode": "mon"
              }
            ]
          }
        ]
      }
    },
    {
      "id": "gargle-with-swallow",
      "finding": "B20",
      "family": "clinical",
      "source": "Do not swallow if your throat is numb",
      "warning": "swallow",
      "row": {
        "method": {
          "coding": [
            {
              "system": "http://snomed.info/sct",
              "code": "782168006",
              "display": "gargle"
            }
          ],
          "text": "gargle"
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 10,
              "unit": "mL"
            }
          }
        ],
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00"
            ]
          }
        },
        "extension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
            "extension": [
              {
                "url": "sourceText",
                "valueString": "Do not swallow if your throat is numb"
              },
              {
                "url": "sourceLocale",
                "valueCode": "en"
              },
              {
                "url": "action",
                "extension": [
                  {
                    "url": "force",
                    "valueCode": "warning"
                  },
                  {
                    "url": "polarity",
                    "valueCode": "negate"
                  },
                  {
                    "url": "predicateLemma",
                    "valueString": "swallow"
                  },
                  {
                    "url": "predicateDisplay",
                    "valueString": "Swallow"
                  },
                  {
                    "url": "semanticClass",
                    "valueString": "ingest"
                  },
                  {
                    "url": "sourceText",
                    "valueString": "Do not swallow"
                  },
                  {
                    "url": "spanStart",
                    "valueInteger": 0
                  },
                  {
                    "url": "spanEnd",
                    "valueInteger": 14
                  }
                ]
              },
              {
                "url": "graphRelation",
                "extension": [
                  {
                    "url": "kind",
                    "valueCode": "if"
                  },
                  {
                    "url": "toActionIndex",
                    "valueInteger": 0
                  },
                  {
                    "url": "text",
                    "valueString": "if your throat is numb"
                  },
                  {
                    "url": "spanStart",
                    "valueInteger": 15
                  },
                  {
                    "url": "spanEnd",
                    "valueInteger": 37
                  },
                  {
                    "url": "condition",
                    "extension": [
                      {
                        "url": "role",
                        "valueCode": "condition"
                      },
                      {
                        "url": "text",
                        "valueString": "your throat is numb"
                      },
                      {
                        "url": "normalized",
                        "valueString": "your throat is numb"
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-conditional-dose",
            "extension": [
              {
                "url": "predicate",
                "extension": [
                  {
                    "url": "kind",
                    "valueCode": "not"
                  },
                  {
                    "url": "condition",
                    "extension": [
                      {
                        "url": "kind",
                        "valueCode": "state"
                      },
                      {
                        "url": "name",
                        "valueString": "your throat is numb"
                      },
                      {
                        "url": "text",
                        "valueString": "your throat is numb"
                      },
                      {
                        "url": "expected",
                        "valueBoolean": true
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    },
    {
      "id": "gargle-with-hold",
      "finding": "B23",
      "family": "clinical",
      "source": "Hold if your throat is numb",
      "warning": "hold",
      "row": {
        "method": {
          "coding": [
            {
              "system": "http://snomed.info/sct",
              "code": "782168006",
              "display": "gargle"
            }
          ],
          "text": "gargle"
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 10,
              "unit": "mL"
            }
          }
        ],
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00"
            ]
          }
        },
        "extension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
            "extension": [
              {
                "url": "sourceText",
                "valueString": "Hold if your throat is numb"
              },
              {
                "url": "sourceLocale",
                "valueCode": "en"
              },
              {
                "url": "action",
                "extension": [
                  {
                    "url": "force",
                    "valueCode": "warning"
                  },
                  {
                    "url": "predicateLemma",
                    "valueString": "hold"
                  },
                  {
                    "url": "predicateDisplay",
                    "valueString": "Hold"
                  },
                  {
                    "url": "semanticClass",
                    "valueString": "withhold-administration"
                  },
                  {
                    "url": "sourceText",
                    "valueString": "Hold"
                  },
                  {
                    "url": "spanStart",
                    "valueInteger": 0
                  },
                  {
                    "url": "spanEnd",
                    "valueInteger": 4
                  }
                ]
              },
              {
                "url": "graphRelation",
                "extension": [
                  {
                    "url": "kind",
                    "valueCode": "if"
                  },
                  {
                    "url": "toActionIndex",
                    "valueInteger": 0
                  },
                  {
                    "url": "text",
                    "valueString": "if your throat is numb"
                  },
                  {
                    "url": "spanStart",
                    "valueInteger": 5
                  },
                  {
                    "url": "spanEnd",
                    "valueInteger": 27
                  },
                  {
                    "url": "condition",
                    "extension": [
                      {
                        "url": "role",
                        "valueCode": "condition"
                      },
                      {
                        "url": "text",
                        "valueString": "your throat is numb"
                      },
                      {
                        "url": "normalized",
                        "valueString": "your throat is numb"
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-conditional-dose",
            "extension": [
              {
                "url": "predicate",
                "extension": [
                  {
                    "url": "kind",
                    "valueCode": "not"
                  },
                  {
                    "url": "condition",
                    "extension": [
                      {
                        "url": "kind",
                        "valueCode": "state"
                      },
                      {
                        "url": "name",
                        "valueString": "your throat is numb"
                      },
                      {
                        "url": "text",
                        "valueString": "your throat is numb"
                      },
                      {
                        "url": "expected",
                        "valueBoolean": true
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    },
    {
      "id": "clock-thai-suffix",
      "finding": "O01",
      "family": "clock",
      "source": "Take 1 tablet daily at 18:00 and 20:00. If dizzy, hold the 20 นาฬิกา dose.",
      "physical": false,
      "expectedClocks": [
        "20:00:00"
      ],
      "amount": 1,
      "unit": "tab",
      "blockedDue": [
        "2026-11-22T18:00:00+00:00",
        "2026-11-23T18:00:00+00:00"
      ],
      "blockedTotal": 1
    },
    {
      "id": "clock-colon-control",
      "finding": "O01",
      "family": "clock",
      "source": "Take 1 tablet daily at 18:00 and 20:00. If dizzy, hold the 20:00 dose.",
      "physical": false,
      "expectedClocks": [
        "20:00:00"
      ],
      "amount": 1,
      "unit": "tab",
      "blockedDue": [
        "2026-11-22T18:00:00+00:00",
        "2026-11-23T18:00:00+00:00"
      ],
      "blockedTotal": 1
    },
    {
      "id": "clock-meridiem-control",
      "finding": "O01",
      "family": "clock",
      "source": "Take 1 tablet daily at 18:00 and 20:00. If dizzy, hold the 8 PM dose.",
      "physical": false,
      "expectedClocks": [
        "20:00:00"
      ],
      "amount": 1,
      "unit": "tab",
      "blockedDue": [
        "2026-11-22T18:00:00+00:00",
        "2026-11-23T18:00:00+00:00"
      ],
      "blockedTotal": 1
    },
    {
      "id": "physical-quantity-control",
      "finding": "O01",
      "family": "clock",
      "source": "Take 20 mg daily at 18:00 and 20:00. If dizzy, hold the 20 mg dose.",
      "physical": true,
      "expectedClocks": [
        "18:00:00",
        "20:00:00"
      ],
      "amount": 20,
      "unit": "mg",
      "blockedDue": [],
      "blockedTotal": 0
    }
  ],
  "queries": {
    "weekday": {
      "orderedAt": "2027-01-03T00:00:00Z",
      "from": "2027-01-03T00:00:00Z",
      "timeZone": "UTC",
      "limit": 2
    },
    "clinical": {
      "orderedAt": "2027-01-01T00:00:00Z",
      "from": "2027-01-01T00:00:00Z",
      "timeZone": "UTC",
      "limit": 2
    },
    "clock": {
      "orderedAt": "2026-11-22T00:00:00Z",
      "from": "2026-11-22T00:00:00Z",
      "timeZone": "UTC",
      "limit": 2
    }
  }
} as unknown as { fixtures: Q901Fixture[]; queries: Record<Q901Fixture["family"],
  { orderedAt: string; from: string; timeZone: string; limit: number }> };
const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

describe("FULL622901 root complete withholding and suffix-clock siblings", () => {
  it.each(packet.fixtures)("$finding preserves complete $id wording and selectors", fixture => {
    const original = structuredClone(fixture);
    let parsed: ReturnType<typeof Q901.parseSig> | undefined;
    let inputs: (CanonicalCourse | FhirDosage[] | FhirR6DosageInstruction)[];
    if (fixture.family === "weekday") {
      inputs = [structuredClone(fixture.native!), fresh([fixture.row!]),
        fresh({ step: [{ component: [fixture.row!] }] }) as FhirR6DosageInstruction];
    } else if (fixture.family === "clinical") {
      const native = Q901.importCanonicalCourse(fresh([fixture.row!]));
      const projection = Q901.projectCanonicalCourse(native);
      inputs = [native, fresh(Q901.toFhirR5Dosages(projection.fhirNext)), fresh(projection.fhirNext)];
    } else {
      parsed = Q901.parseSig(fixture.source);
      inputs = [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)];
    }
    const parsedBefore = parsed && structuredClone(parsed);
    for (const [index, input] of inputs.entries()) {
      const before = structuredClone(input), course = Q901.importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      const en = Q901.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = Q901.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      const query = packet.queries[fixture.family];
      if (fixture.family === "weekday") {
        expect.soft(members[0].excludedWeekdays, fixture.id + index).toEqual([Q901.FhirDayOfWeek.Monday]);
        if (fixture.qualified) {
          expect.soft(en.toLowerCase(), fixture.id + index).toContain(fixture.source.toLowerCase());
          expect.soft(th.toLowerCase(), fixture.id + index).toContain(fixture.source.toLowerCase());
        } else {
          expect.soft(en, fixture.id + index).toMatch(/\bexcept (?:on )?Mondays?\b/i);
          expect.soft(th, fixture.id + index).toMatch(/ยกเว้น\s*(?:วัน)?จันทร์/);
          expect.soft(en.toLowerCase().match(/monday/g), fixture.id + index).toHaveLength(1);
          expect.soft(th.match(/จันทร์/g), fixture.id + index).toHaveLength(1);
        }
        expect.soft(Q901.nextDueDoses(input, query), fixture.id + index).toEqual([
          "2027-01-03T08:00:00+00:00", "2027-01-05T08:00:00+00:00"
        ]);
        expect.soft(Q901.calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: "d" }), fixture.id + index)
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      } else if (fixture.family === "clinical") {
        expect.soft(members[0].predicate, fixture.id + index).toMatchObject({ kind: "not", condition: { name: "your throat is numb" } });
        expect.soft(en, fixture.id + index).toMatch(/(?:^|[.!?;]\s*|\band\s+)gargle\b/i);
        const gargleGuard = /\bgargle\b[^.!?;]*(?:unless your throat is numb|if your throat is not numb|if not your throat is numb)/i;
        if (fixture.warning === "swallow") {
          expect.soft(en, fixture.id + index).toMatch(gargleGuard);
          expect.soft(en, fixture.id + index).toMatch(/\bdo not swallow if your throat is numb\b/i);
        } else {
          const positiveHold = /(?:^|[.!?;]\s*|\band\s+)hold\b[^.!?;]*\bif your throat is numb\b/i;
          expect.soft(gargleGuard.test(en) || positiveHold.test(en), fixture.id + index).toBe(true);
          expect.soft(en, fixture.id + index).not.toMatch(/\b(?:do not|don't|not)\s+hold\b/i);
        }
        expect.soft(en, fixture.id + index).not.toMatch(/\b(?:do not|don't)\s+gargle\b|\bgargle\b[^.!?;]*only if your throat is numb/i);
        for (const numb of [false, true]) {
          const options = { ...query, evaluateCondition: (condition: Parameters<typeof Q901.evaluateMedicationCondition>[0]) =>
            Q901.evaluateMedicationCondition(condition, { "your throat is numb": numb }) };
          expect.soft(Q901.nextDueDoses(input, options), fixture.id + index + numb).toEqual(numb ? [] : [
            "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
          ]);
          expect.soft(Q901.calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }), fixture.id + index + numb)
            .toMatchObject({ totalUnits: numb ? 0 : 20, unit: "mL" });
        }
      } else {
        const guarded = members.filter(member => member.predicate);
        expect.soft(guarded.flatMap(member => member.schedule?.recurrence?.clocks ?? []), fixture.id + index).toEqual(fixture.expectedClocks);
        for (const member of members) {
          expect.soft(member.amounts?.[0].quantity, fixture.id + index).toMatchObject({ value: fixture.amount, unit: fixture.unit });
          expect.soft(member.schedule?.recurrence, fixture.id + index).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        }
        for (const member of guarded) expect.soft(member.predicate, fixture.id + index).toMatchObject(
          { kind: "not", condition: { kind: "state", name: "dizzy", expected: true } });
        expect.soft(Q901.nextDueDoses(input, { ...query, evaluateCondition: () => false }), fixture.id + index).toEqual(fixture.blockedDue);
        expect.soft(Q901.calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d", evaluateCondition: () => false }), fixture.id + index)
          .toMatchObject({ totalUnits: fixture.blockedTotal, unit: fixture.unit });
        expect.soft(Q901.nextDueDoses(input, { ...query, evaluateCondition: () => true }), fixture.id + index).toEqual([
          "2026-11-22T18:00:00+00:00", "2026-11-22T20:00:00+00:00"
        ]);
      }
      expect.soft(input, fixture.id + index).toStrictEqual(before);
    }
    if (parsed) expect.soft(parsed).toStrictEqual(parsedBefore);
    expect.soft(fixture).toStrictEqual(original);
  });
});
}


describe("FULL623425 root selected administration ownership", () => {
  it.each(forms)("I06 leaves three positions unresolved after an independent Monday exclusion in %s", form => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner at bedtime. " +
      "Skip the bedtime dose on Mondays. Hold both doses on Fridays.";
    const parsed = parseSig(source), original = structuredClone(parsed);
    expect(parsed.warnings).toContain(
      "Unresolved medication-condition target: confirm which administration the instruction refers to.");
    const input = form === "native" ? parsed.meta.canonical.course!
      : form === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
    const saved = structuredClone(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.schedule?.recurrence?.anchors))
      .toEqual([["HS"], ["ACM", "ACV"], ["PCM", "PCV"]]);
    expect(members.map(member => member.schedule?.recurrence?.dayOfWeek))
      .toEqual([["tue", "wed", "thu", "fri", "sat", "sun"], undefined, undefined]);
    expect(members.every(member => member.predicate === undefined)).toBe(true);
    for (const [index, hours] of [["07:30", "17:30"], ["09:00", "19:00"]].entries()) {
      const choice = members[index + 1].choice!;
      const options = {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 3,
        eventClock: { CM: "08:00", CV: "18:00", HS: "22:00" },
        alternativeChoices: { [choice.groupId]: choice.branchId }
      };
      expect(nextDueDoses(input, options))
        .toEqual([...hours, "22:00"].map(clock => "2027-01-01T" + clock + ":00+00:00"));
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 3, unit: "tab" });
      const monday = { ...options, from: "2027-01-04T00:00:00Z" };
      expect(nextDueDoses(input, monday).filter(date => date.startsWith("2027-01-04")))
        .toEqual(hours.map(clock => "2027-01-04T" + clock + ":00+00:00"));
      expect(calculateTotalUnits({ dosage: input, ...monday, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/hold both doses[^.]*on Fridays/iu);
    expect(input).toStrictEqual(saved);
    expect(parsed).toStrictEqual(original);
  });

  it.each(forms)("I06 preserves a real conjunctive site pair with one clock in %s", form => {
    const source = "Instill 1 drop into the right eye and left eye at 08:00. Hold both doses on Fridays.";
    const parsed = parseSig(source), original = structuredClone(parsed);
    expect(parsed.warnings).not.toContain(
      "Unresolved medication-condition target: confirm which administration the instruction refers to.");
    const input = form === "native" ? parsed.meta.canonical.course!
      : form === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
    const saved = structuredClone(input);
    const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
    expect(nextDueDoses(input, options).filter(date => date.startsWith("2027-01-01"))).toEqual([]);
    expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 0, unit: "drop" });
    expect(calculateTotalUnits({ dosage: input, ...options, from: "2027-01-02T00:00:00Z", durationValue: 1, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 2, unit: "drop" });
    expect(input).toStrictEqual(saved);
    expect(parsed).toStrictEqual(original);
  });
});


describe("FULL623425 root complete state wording", () => {
  it.each(forms)("B05 retains unsupported onset without changing its finding or observation key in %s", form => {
    const source = "Take 1 tablet daily only when rash develops or itching persists.";
    const parsed = parseSig(source), original = structuredClone(parsed);
    const input = form === "native" ? parsed.meta.canonical.course!
      : form === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
    const saved = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
    const predicate = member.predicate;
    expect(predicate?.kind).toBe("any");
    if (predicate?.kind !== "any") throw new Error("Expected the selected OR predicate");
    expect(predicate.conditions).toHaveLength(2);
    expect(predicate.conditions[0]).toMatchObject({
      kind: "state", name: "rash develops", text: "rash develops", expected: true,
      finding: { system: "http://snomed.info/sct", code: "271807003" },
      wording: { role: AdviceArgumentRole.Condition, text: "rash develops" }
    });
    expect(predicate.conditions[1]).toMatchObject({
      kind: "state", name: "itching persists", expected: true, wording: { aspect: "persists" }
    });
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("rash develops");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("rash develops หรือ ยังคัน");
    expect(Q901.hasUntranslatedText(input, "th")).toBe(true);
    for (const [onset, persistence] of [[false, false], [true, false], [false, true], [true, true]]) {
      const state = { rash: true, "rash develops": onset, "itching persists": persistence };
      const options = {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 1,
        frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } },
        evaluateCondition: (condition: Parameters<typeof Q901.evaluateMedicationCondition>[0]) =>
          Q901.evaluateMedicationCondition(condition, state)
      };
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: onset || persistence ? 1 : 0, unit: "tab" });
    }
    const plain = parseSig("Take 1 tablet daily only when rash or itching.");
    const plainInput = form === "native" ? plain.meta.canonical.course!
      : form === "r5" ? fresh(toFhirR5Dosages(plain.fhir, plain.course)) : fresh(plain.fhirNext);
    expect(formatSig(plainInput, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("มีผื่น หรือ คัน");
    expect(input).toStrictEqual(saved);
    expect(parsed).toStrictEqual(original);
  });
});


describe("FULL623425 root configured meal source-day ownership", () => {
  const row = (elapsed: boolean): FhirDosage => ({
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: {
      count: 2, when: [Q901.EventTiming["After Breakfast"], Q901.EventTiming["After Dinner"]],
      ...(elapsed ? { offset: 60 } : {}),
      boundsDuration: { value: 1, unit: "d", code: "d", system: "http://unitsofmeasure.org" },
      extension: [{ url: "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
        valueCode: "event-source-day" }]
    } }
  });
  const scenarios = [
    { name: "configured UTC", timeZone: "UTC", from: "2027-01-02T00:00:00Z", breakfast: "08:00", elapsed: false,
      expected: ["2027-01-02T09:00:00+00:00", "2027-01-03T00:30:00+00:00"], withinOneDay: 1 },
    { name: "configured fall-back civil clock", timeZone: "America/New_York", from: "2027-11-07T00:00:00-04:00",
      breakfast: "01:30", elapsed: false,
      expected: ["2027-11-07T02:30:00-05:00", "2027-11-08T00:30:00-05:00"], withinOneDay: 1 },
    { name: "authored fall-back elapsed offset", timeZone: "America/New_York", from: "2027-11-07T00:00:00-04:00",
      breakfast: "01:30", elapsed: true,
      expected: ["2027-11-07T01:30:00-05:00", "2027-11-08T00:30:00-05:00"], withinOneDay: 1 },
    { name: "configured spring-gap civil clock", timeZone: "America/New_York", from: "2027-03-14T00:00:00-05:00",
      breakfast: "01:30", elapsed: false,
      expected: ["2027-03-15T00:30:00-04:00"], withinOneDay: 0 },
    { name: "authored spring-gap elapsed offset", timeZone: "America/New_York", from: "2027-03-14T00:00:00-05:00",
      breakfast: "01:30", elapsed: true,
      expected: ["2027-03-14T03:30:00-04:00", "2027-03-15T00:30:00-04:00"], withinOneDay: 1 }
  ];
  for (const scenario of scenarios) it.each(forms)("I01 retains " + scenario.name + " in %s", form => {
    const wire = row(scenario.elapsed);
    const input = form === "native" ? importCanonicalCourse(wire) : form === "r5" ? fresh(wire)
      : fresh({ step: [{ component: [{ doseAndRate: wire.doseAndRate, timing: wire.timing }] }] });
    const saved = structuredClone(input);
    const options = {
      orderedAt: scenario.from, from: scenario.from, timeZone: scenario.timeZone, limit: 6,
      eventClock: { CM: scenario.breakfast, CV: "23:30" }, mealOffsets: { PCM: 60, PCV: 60 }
    };
    expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.offset)
      .toBe(scenario.elapsed ? 60 : undefined);
    expect(nextDueDoses(input, options)).toEqual(scenario.expected);
    expect(Q901.nextDueDosesDetailed(input, options).map(item => item.time)).toEqual(scenario.expected);
    expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 4, durationUnit: "d" }))
      .toMatchObject({ totalUnits: scenario.expected.length, unit: "tab" });
    expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
      .toMatchObject({ totalUnits: scenario.withinOneDay, unit: "tab" });
    expect(input).toStrictEqual(saved);
  });

  it.each(forms)("I01 retains an independent actual phase end in %s", form => {
    const course = importCanonicalCourse(row(false));
    course.stages[0].end = { anchor: "treatment-start", displacement: { value: 1, unit: "d", code: "d",
      system: "http://unitsofmeasure.org" } };
    const projected = Q901.projectCanonicalCourse(course);
    const input = form === "native" ? course : form === "r5" ? fresh(projected.fhir) : fresh(projected.fhirNext);
    const saved = structuredClone(input);
    const options = { orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-02T00:00:00Z", timeZone: "UTC", limit: 6,
      eventClock: { CM: "08:00", CV: "23:30" }, mealOffsets: { PCM: 60, PCV: 60 } };
    expect(nextDueDoses(input, options)).toEqual(["2027-01-02T09:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 4, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 1, unit: "tab" });
    expect(input).toStrictEqual(saved);
  });
});


describe("FULL623589 root source-date, onset and retained wording", () => {
  const view = (row: FhirDosage, form: typeof forms[number]) =>
    form === "native" ? importCanonicalCourse(row) : form === "r5" ? fresh(row)
      : fresh({ step: [{ component: [{ ...row }] }] });

  for (const from of ["2026-12-09T08:00:00Z", "2026-12-09T08:45:00Z", "2026-12-09T09:01:00Z"])
    it.each(forms)("I03 keeps configured source-date eligibility from " + from + " in %s", form => {
      const row: FhirDosage = {
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: {
          when: [Q901.EventTiming["After Breakfast"]],
          boundsDuration: { value: 1, unit: "d", code: "d", system: "http://unitsofmeasure.org" },
          extension: [{ url: "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
            valueCode: "event-source-day" }]
        } }
      };
      const input = view(row, form), saved = structuredClone(input);
      const options = { orderedAt: "2026-12-08T08:30:00Z", from, timeZone: "UTC", limit: 4,
        eventClock: { CM: "08:00" }, mealOffsets: { PCM: 60 } };
      const expected = from === "2026-12-09T09:01:00Z" ? [] : ["2026-12-09T09:00:00+00:00"];
      const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence?.offset).toBeUndefined();
      expect(recurrence?.count).toBeUndefined();
      expect(nextDueDoses(input, options)).toEqual(expected);
      expect(Q901.nextDueDosesDetailed(input, options).map(item => item.time)).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 4, durationUnit: "d" }))
        .toMatchObject({ totalUnits: expected.length, unit: "tab" });
      expect(input).toStrictEqual(saved);
    });

  for (const condition of ["rash", "rash develops", "rash persists"]) it.each(forms)(
    "I04 retains the full procedural condition " + condition + " in %s", form => {
      const parsed = parseSig("Call your doctor if " + condition);
      const original = structuredClone(parsed);
      const input = form === "native" ? parsed.meta.canonical.course!
        : form === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
      const saved = structuredClone(input), course = importCanonicalCourse(input);
      const graph = course.stages.flatMap(stage => stage.administrations)
        .map(member => member.syntax?.instructionGraph).find(item => item?.relations?.some(edge => edge.kind === AdviceRelation.If));
      const leaf = graph?.relations?.find(edge => edge.kind === AdviceRelation.If)?.condition;
      expect(leaf).toBeDefined();
      if (!leaf || "operator" in leaf) throw new Error("Expected the complete procedural condition leaf");
      expect(leaf.text).toBe(condition);
      expect(leaf.coding).toMatchObject({ system: "http://snomed.info/sct", code: "271807003" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(condition);
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (condition === "rash develops") {
        expect(thai).toBe("โทรติดต่อแพทย์ของคุณถ้ามีผื่น.");
        expect(Q901.hasUntranslatedText(input, "th")).toBe(false);
      } else {
        expect(thai).toContain(condition === "rash persists" ? "ยัง" : "มีผื่น");
        expect(thai).not.toContain("rash");
      }
      expect(input).toStrictEqual(saved);
      expect(parsed).toStrictEqual(original);
    });

  it.each(forms)("I06 preserves concentration while removing the selected final dose occurrence in %s", form => {
    const theme = "cream (1 g per 100 g), 1 g", source = "Apply " + theme;
    const amountStart = source.lastIndexOf("1 g");
    const graph: Q901.CanonicalInstructionGraph = {
      sourceText: source, sourceLocale: "en",
      primaryAdministrationSpan: { start: 0, end: source.length },
      actions: [{
        force: Q901.AdviceForce.Instruction, predicate: { lemma: "apply", display: "Apply" },
        args: [
          { role: AdviceArgumentRole.Theme, text: theme, span: { start: 6, end: source.length } },
          { role: AdviceArgumentRole.Amount, text: "1 g", quantity: { value: 1, unit: "g" },
            span: { start: amountStart, end: amountStart + 3 } }
        ],
        span: { start: 0, end: source.length }, sourceText: source
      }]
    };
    const row: FhirDosage = {
      method: { text: "Apply" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      extension: [Q901.buildInstructionGraphExtension(graph)!]
    };
    const input = view(row, form), saved = structuredClone(input);
    const importedGraphBefore = structuredClone(
      importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph
    );
    expect(importedGraphBefore).toBeDefined();
    const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(english).toContain("cream (1 g per 100 g)");
    expect(english).not.toContain("( per 100 g)");
    expect(english.match(/1 g/g)).toHaveLength(2);
    const imported = importCanonicalCourse(input).stages[0].administrations[0];
    expect(imported.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
    const importedGraph = imported.syntax?.instructionGraph;
    expect(importedGraph?.actions[0].args).toHaveLength(graph.actions[0].args.length);
    expect(importedGraph?.actions[0].args).toMatchObject(graph.actions[0].args);
    expect(importedGraph).toStrictEqual(importedGraphBefore);
    expect(input).toStrictEqual(saved);
  });

  for (const variant of ["qualified", "canonical", "translated"] as const) it.each(forms)(
    "B04 audits retained measurement wording " + variant + " in %s", form => {
      const text = variant === "canonical" ? "SBP < 90 mmHg" : "SBP below 90 mmHg when seated";
      const translation = "ความดันตัวบนต่ำกว่า 90 มม.ปรอท ขณะนั่ง";
      const graph: Q901.CanonicalInstructionGraph = {
        sourceText: "Call the clinic", sourceLocale: "en",
        actions: [{
          force: Q901.AdviceForce.Instruction, predicate: { lemma: "call", display: "Call" },
          args: [{ role: AdviceArgumentRole.Object, text: "the clinic", i18n: { th: "คลินิก" } }],
          span: { start: 0, end: 15 }, sourceText: "Call the clinic"
        }],
        relations: [{ kind: AdviceRelation.If, toActionIndex: 0,
          condition: {
            role: AdviceArgumentRole.Condition, text,
            ...(variant === "translated" ? { i18n: { "th-TH": translation } } : {}),
            measurement: { kind: "measurement", name: "sbp", operation: "lt", value: 90, unit: "mmHg", text }
          }
        }]
      };
      const row: FhirDosage = { extension: [Q901.buildInstructionGraphExtension(graph)!] };
      const input = view(row, form), saved = structuredClone(input);
      const thai = formatSig(input, "long", { locale: "th-TH", realizationMode: "normalized" });
      if (variant === "qualified") expect(thai).toContain(text);
      else if (variant === "translated") {
        expect(thai).toContain(translation);
        expect(thai).not.toContain("when seated");
      } else {
        expect(thai).toContain("90 mmHg");
        expect(thai).not.toContain("when seated");
      }
      expect(Q901.hasUntranslatedText(input, "th-TH")).toBe(variant === "qualified");
      expect(importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph?.relations?.[0].condition)
        .toMatchObject({ measurement: { name: "sbp", operation: "lt", value: 90, unit: "mmHg", text } });
      expect(input).toStrictEqual(saved);
    });
});


describe("FULL623865 selected coded-warning carrier retention", () => {
  it.each(forms)("retains the complete selected stock-warning occurrence through %s", form => {
    const source = "May cause drowsiness";
    const input = parsedViews(source)[forms.indexOf(form)];
    const saved = structuredClone(input);
    const course = importCanonicalCourse(input);
    const instruction = course.stages[0].administrations[0].syntax?.additionalInstructions?.[0];
    expect(instruction?.coding?.code).toBe("418639000");
    expect(instruction?.frames).toHaveLength(1);
    const frame = instruction!.frames![0];
    expect(frame.sourceText).toBe(source);
    expect(frame.span).toStrictEqual({ start: 0, end: 20 });
    expect(frame.modality).toBe("may");
    expect(frame.force).toBe("warning");
    expect(frame.predicate).toMatchObject({ lemma: "cause", semanticClass: "effect" });
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("May cause drowsiness.");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })
      .match(/อาจทำให้ง่วงซึม/gu)).toHaveLength(1);
    expect(input).toStrictEqual(saved);
  });
});

type Root623865Fixture = {
  id: string; kind: "source" | "independent-r5"; source?: string;
  input?: FhirDosage | FhirDosage[]; literalR6?: ReturnType<typeof toDosageDetails>;
  querySets: { kind: string; options: Parameters<typeof nextDueDoses>[1];
    supply: { durationValue: number; durationUnit: "d" }; expandChoices?: boolean }[];
  expectedDue?: string[]; expectedTotal?: number | "timing-required"; expectedAmounts?: number[];
  expectedClocks?: string[]; expectedDays?: number[]; expectedTargets?: string[];
  expectedThaiContains?: string;
};
const root623865Fixtures = [
  {
    "id": "I04 dated dinner retains its January 2 source",
    "kind": "independent-r5",
    "input": {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "repeat": {
          "when": [
            "PCV"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "code": "d",
            "system": "http://unitsofmeasure.org"
          },
          "extension": [
            {
              "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
              "valueCode": "event-source-day"
            }
          ]
        },
        "event": [
          "2027-01-02"
        ]
      }
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "repeat": {
                  "when": [
                    "PCV"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "code": "d",
                    "system": "http://unitsofmeasure.org"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ]
                },
                "event": [
                  "2027-01-02"
                ]
              }
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "complete due/detail/supply",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-02T00:00:00Z",
          "timeZone": "UTC",
          "limit": 6,
          "eventClock": {
            "CV": "23:30"
          },
          "mealOffsets": {
            "PCV": 60
          }
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        }
      }
    ],
    "expectedDue": [
      "2027-01-03T00:30:00+00:00"
    ],
    "expectedTotal": 1
  },
  {
    "id": "I04 later source is excluded after backward displacement",
    "kind": "independent-r5",
    "input": {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "repeat": {
          "when": [
            "ACM"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "code": "d",
            "system": "http://unitsofmeasure.org"
          },
          "extension": [
            {
              "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
              "valueCode": "event-source-day"
            }
          ]
        },
        "event": [
          "2027-01-03"
        ]
      }
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "repeat": {
                  "when": [
                    "ACM"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "code": "d",
                    "system": "http://unitsofmeasure.org"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ]
                },
                "event": [
                  "2027-01-03"
                ]
              }
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "complete due/detail/supply",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-02T00:00:00Z",
          "timeZone": "UTC",
          "limit": 6,
          "eventClock": {
            "CM": "00:30"
          },
          "mealOffsets": {
            "ACM": -60
          }
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        }
      }
    ],
    "expectedDue": [],
    "expectedTotal": 0
  },
  {
    "id": "I04 mixed absolute timestamp keeps its actual fence",
    "kind": "independent-r5",
    "input": {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "repeat": {
          "when": [
            "PCV"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "code": "d",
            "system": "http://unitsofmeasure.org"
          },
          "extension": [
            {
              "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
              "valueCode": "event-source-day"
            }
          ]
        },
        "event": [
          "2027-01-02",
          "2027-01-03T00:15:00Z"
        ]
      }
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "repeat": {
                  "when": [
                    "PCV"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "code": "d",
                    "system": "http://unitsofmeasure.org"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ]
                },
                "event": [
                  "2027-01-02",
                  "2027-01-03T00:15:00Z"
                ]
              }
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "complete due/detail/supply",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-02T00:00:00Z",
          "timeZone": "UTC",
          "limit": 6,
          "eventClock": {
            "CV": "23:30"
          },
          "mealOffsets": {
            "PCV": 60
          }
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        }
      }
    ],
    "expectedDue": [
      "2027-01-03T00:30:00+00:00"
    ],
    "expectedTotal": 1
  },
  {
    "id": "I05 independent exact clock survives unresolved meal offset",
    "kind": "independent-r5",
    "input": {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "repeat": {
          "when": [
            "PCM"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "code": "d",
            "system": "http://unitsofmeasure.org"
          },
          "extension": [
            {
              "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
              "valueCode": "event-source-day"
            },
            {
              "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-min",
              "valueInteger": 30
            },
            {
              "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-max",
              "valueInteger": 60
            }
          ],
          "timeOfDay": [
            "08:00:00"
          ]
        }
      }
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "repeat": {
                  "when": [
                    "PCM"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "code": "d",
                    "system": "http://unitsofmeasure.org"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    },
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-min",
                      "valueInteger": 30
                    },
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-max",
                      "valueInteger": 60
                    }
                  ],
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              }
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "complete due/detail/supply",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-02T00:00:00Z",
          "timeZone": "UTC",
          "limit": 6,
          "eventClock": {
            "CM": "07:00"
          }
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        }
      }
    ],
    "expectedDue": [
      "2027-01-02T08:00:00+00:00"
    ],
    "expectedTotal": "timing-required"
  },
  {
    "id": "I07 civil meal shift before 0 minute administration delay",
    "kind": "independent-r5",
    "input": {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "repeat": {
          "when": [
            "PCM"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "code": "d",
            "system": "http://unitsofmeasure.org"
          },
          "extension": [
            {
              "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
              "valueCode": "event-source-day"
            }
          ]
        }
      }
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "repeat": {
                  "when": [
                    "PCM"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "code": "d",
                    "system": "http://unitsofmeasure.org"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ]
                }
              }
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "complete due/detail/supply",
        "options": {
          "orderedAt": "2027-11-06T00:45:00-04:00",
          "from": "2027-11-07T00:00:00-04:00",
          "timeZone": "America/New_York",
          "limit": 6,
          "eventClock": {
            "CM": "00:30"
          },
          "mealOffsets": {
            "PCM": 120
          }
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        }
      }
    ],
    "expectedDue": [
      "2027-11-07T02:30:00-05:00"
    ],
    "expectedTotal": 1
  },
  {
    "id": "I07 civil meal shift before 120 minute administration delay",
    "kind": "independent-r5",
    "input": {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "repeat": {
          "when": [
            "PCM"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "code": "d",
            "system": "http://unitsofmeasure.org"
          },
          "extension": [
            {
              "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
              "valueCode": "event-source-day"
            }
          ]
        }
      },
      "modifierExtension": [
        {
          "url": "urn:ezmedicationinput:StructureDefinition:medication-administration-offset",
          "valueQuantity": {
            "value": 120,
            "unit": "min",
            "code": "min",
            "system": "http://unitsofmeasure.org"
          }
        }
      ]
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "repeat": {
                  "when": [
                    "PCM"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "code": "d",
                    "system": "http://unitsofmeasure.org"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ]
                }
              },
              "modifierExtension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-administration-offset",
                  "valueQuantity": {
                    "value": 120,
                    "unit": "min",
                    "code": "min",
                    "system": "http://unitsofmeasure.org"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "complete due/detail/supply",
        "options": {
          "orderedAt": "2027-11-06T00:45:00-04:00",
          "from": "2027-11-07T00:00:00-04:00",
          "timeZone": "America/New_York",
          "limit": 6,
          "eventClock": {
            "CM": "00:30"
          },
          "mealOffsets": {
            "PCM": 120
          }
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        }
      }
    ],
    "expectedDue": [
      "2027-11-07T04:30:00-05:00"
    ],
    "expectedTotal": 1
  },
  {
    "id": "B13 each finite successor occurrence owns its dose",
    "kind": "source",
    "source": "Take 1 tablet the next day 30 minutes before or 1 hour after breakfast, then take 2 tablets at the same times for 3 doses",
    "freshProjection": "parsed-wire",
    "querySets": [
      {
        "kind": "finite alternatives",
        "options": {
          "orderedAt": "2027-01-01T00:00:00Z",
          "from": "2027-01-01T00:00:00Z",
          "timeZone": "UTC",
          "eventClock": {
            "CM": "08:00"
          },
          "limit": 6
        },
        "supply": {
          "durationValue": 5,
          "durationUnit": "d"
        },
        "expandChoices": true
      }
    ],
    "expectedClocks": [
      "07:30",
      "09:00"
    ],
    "expectedAmounts": [
      1,
      2,
      2,
      2
    ],
    "expectedDays": [
      2,
      3,
      4,
      5
    ],
    "expectedTotal": 7
  },
  {
    "id": "B15 Saturday doses retain both eye targets",
    "kind": "source",
    "source": "Instill 1 drop into the right eye and left eye at 08:00. Hold both doses on Fridays.",
    "freshProjection": "parsed-wire",
    "querySets": [
      {
        "kind": "Friday exclusion",
        "options": {
          "orderedAt": "2027-01-01T00:00:00Z",
          "from": "2027-01-01T00:00:00Z",
          "timeZone": "UTC",
          "limit": 2
        },
        "supply": {
          "durationValue": 1,
          "durationUnit": "d"
        }
      },
      {
        "kind": "Saturday exact targets",
        "options": {
          "orderedAt": "2027-01-01T00:00:00Z",
          "from": "2027-01-02T00:00:00Z",
          "timeZone": "UTC",
          "limit": 2
        },
        "supply": {
          "durationValue": 1,
          "durationUnit": "d"
        }
      }
    ],
    "expectedTargets": [
      "1290032005",
      "1290031003"
    ]
  },
  {
    "id": "B16 Thai SBP retains the less-than threshold",
    "kind": "independent-r5",
    "input": {
      "extension": [
        {
          "url": "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
          "extension": [
            {
              "url": "sourceText",
              "valueString": "Call the clinic"
            },
            {
              "url": "sourceLocale",
              "valueCode": "en"
            },
            {
              "url": "action",
              "extension": [
                {
                  "url": "force",
                  "valueCode": "instruction"
                },
                {
                  "url": "predicateLemma",
                  "valueString": "call"
                },
                {
                  "url": "predicateDisplay",
                  "valueString": "Call"
                },
                {
                  "url": "spanStart",
                  "valueInteger": 0
                },
                {
                  "url": "spanEnd",
                  "valueInteger": 15
                },
                {
                  "url": "sourceText",
                  "valueString": "Call the clinic"
                },
                {
                  "url": "argument",
                  "extension": [
                    {
                      "url": "role",
                      "valueCode": "object"
                    },
                    {
                      "url": "text",
                      "valueString": "the clinic"
                    },
                    {
                      "url": "translation",
                      "extension": [
                        {
                          "url": "locale",
                          "valueCode": "th"
                        },
                        {
                          "url": "text",
                          "valueString": "คลินิก"
                        }
                      ]
                    }
                  ]
                }
              ]
            },
            {
              "url": "graphRelation",
              "extension": [
                {
                  "url": "kind",
                  "valueCode": "if"
                },
                {
                  "url": "toActionIndex",
                  "valueInteger": 0
                },
                {
                  "url": "condition",
                  "extension": [
                    {
                      "url": "role",
                      "valueCode": "condition"
                    },
                    {
                      "url": "text",
                      "valueString": "SBP < 90 mmHg"
                    },
                    {
                      "url": "measurement",
                      "extension": [
                        {
                          "url": "name",
                          "valueString": "sbp"
                        },
                        {
                          "url": "operation",
                          "valueCode": "lt"
                        },
                        {
                          "url": "value",
                          "valueDecimal": 90
                        },
                        {
                          "url": "text",
                          "valueString": "SBP < 90 mmHg"
                        },
                        {
                          "url": "unit",
                          "valueString": "mmHg"
                        }
                      ]
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "extension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
                  "extension": [
                    {
                      "url": "sourceText",
                      "valueString": "Call the clinic"
                    },
                    {
                      "url": "sourceLocale",
                      "valueCode": "en"
                    },
                    {
                      "url": "action",
                      "extension": [
                        {
                          "url": "force",
                          "valueCode": "instruction"
                        },
                        {
                          "url": "predicateLemma",
                          "valueString": "call"
                        },
                        {
                          "url": "predicateDisplay",
                          "valueString": "Call"
                        },
                        {
                          "url": "spanStart",
                          "valueInteger": 0
                        },
                        {
                          "url": "spanEnd",
                          "valueInteger": 15
                        },
                        {
                          "url": "sourceText",
                          "valueString": "Call the clinic"
                        },
                        {
                          "url": "argument",
                          "extension": [
                            {
                              "url": "role",
                              "valueCode": "object"
                            },
                            {
                              "url": "text",
                              "valueString": "the clinic"
                            },
                            {
                              "url": "translation",
                              "extension": [
                                {
                                  "url": "locale",
                                  "valueCode": "th"
                                },
                                {
                                  "url": "text",
                                  "valueString": "คลินิก"
                                }
                              ]
                            }
                          ]
                        }
                      ]
                    },
                    {
                      "url": "graphRelation",
                      "extension": [
                        {
                          "url": "kind",
                          "valueCode": "if"
                        },
                        {
                          "url": "toActionIndex",
                          "valueInteger": 0
                        },
                        {
                          "url": "condition",
                          "extension": [
                            {
                              "url": "role",
                              "valueCode": "condition"
                            },
                            {
                              "url": "text",
                              "valueString": "SBP < 90 mmHg"
                            },
                            {
                              "url": "measurement",
                              "extension": [
                                {
                                  "url": "name",
                                  "valueString": "sbp"
                                },
                                {
                                  "url": "operation",
                                  "valueCode": "lt"
                                },
                                {
                                  "url": "value",
                                  "valueDecimal": 90
                                },
                                {
                                  "url": "text",
                                  "valueString": "SBP < 90 mmHg"
                                },
                                {
                                  "url": "unit",
                                  "valueString": "mmHg"
                                }
                              ]
                            }
                          ]
                        }
                      ]
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "querySets": [],
    "expectedThaiContains": "SBP < 90 mmHg"
  },
  {
    "id": "B18 or clock rinse retains ordered disposal",
    "kind": "source",
    "source": "Swish 5 mL daily for 30 seconds after taking 1 tablet at 8 am or 8 pm, then spit out",
    "freshProjection": "parsed-wire",
    "querySets": []
  },
  {
    "id": "B18 and clock rinse retains ordered disposal",
    "kind": "source",
    "source": "Swish 5 mL daily for 30 seconds after taking 1 tablet at 8 am and 8 pm, then spit out",
    "freshProjection": "parsed-wire",
    "querySets": []
  },
  {
    "id": "I06 breakfast search extension does not occupy the next day",
    "kind": "independent-r5",
    "input": [
      {
        "sequence": 1,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "when": [
              "PCM"
            ],
            "boundsDuration": {
              "value": 1,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            },
            "extension": [
              {
                "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                "valueCode": "event-source-day"
              }
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 0
              },
              {
                "url": "sequence",
                "valueInteger": 1
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              }
            ]
          }
        ]
      },
      {
        "sequence": 2,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 2,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 1
              },
              {
                "url": "sequence",
                "valueInteger": 2
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "step",
                "extension": [
                  {
                    "url": "start",
                    "extension": [
                      {
                        "url": "contextCode",
                        "valueCodeableConcept": {
                          "coding": [
                            {
                              "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                              "code": "previous-phase-next-day"
                            }
                          ]
                        }
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    ],
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "when": [
                    "PCM"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "system": "http://unitsofmeasure.org",
                    "code": "d"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        },
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                  "code": "previous-phase-next-day"
                }
              ]
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 2,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "source-day predecessor completion",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-02T00:00:00Z",
          "timeZone": "UTC",
          "limit": 4,
          "eventClock": {
            "CM": "08:00"
          },
          "mealOffsets": {
            "PCM": 60
          }
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        }
      }
    ],
    "expectedDue": [
      "2027-01-02T09:00:00+00:00",
      "2027-01-03T08:00:00+00:00",
      "2027-01-04T08:00:00+00:00",
      "2027-01-05T08:00:00+00:00"
    ],
    "expectedAmounts": [
      1,
      2,
      2,
      2
    ],
    "expectedTotal": 5
  },
  {
    "id": "I06 a displaced dinner really occupies the following day",
    "kind": "independent-r5",
    "input": [
      {
        "sequence": 1,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "when": [
              "PCV"
            ],
            "boundsDuration": {
              "value": 1,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            },
            "extension": [
              {
                "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                "valueCode": "event-source-day"
              }
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 0
              },
              {
                "url": "sequence",
                "valueInteger": 1
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              }
            ]
          }
        ]
      },
      {
        "sequence": 2,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 2,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 1
              },
              {
                "url": "sequence",
                "valueInteger": 2
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "step",
                "extension": [
                  {
                    "url": "start",
                    "extension": [
                      {
                        "url": "contextCode",
                        "valueCodeableConcept": {
                          "coding": [
                            {
                              "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                              "code": "previous-phase-next-day"
                            }
                          ]
                        }
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    ],
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "when": [
                    "PCV"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "system": "http://unitsofmeasure.org",
                    "code": "d"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        },
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                  "code": "previous-phase-next-day"
                }
              ]
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 2,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "source-day predecessor completion",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-02T00:00:00Z",
          "timeZone": "UTC",
          "limit": 4,
          "eventClock": {
            "CV": "23:30"
          },
          "mealOffsets": {
            "PCV": 60
          }
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        }
      }
    ],
    "expectedDue": [
      "2027-01-03T00:30:00+00:00",
      "2027-01-04T08:00:00+00:00",
      "2027-01-05T08:00:00+00:00",
      "2027-01-06T08:00:00+00:00"
    ],
    "expectedAmounts": [
      1,
      2,
      2,
      2
    ],
    "expectedTotal": 3
  },
  {
    "id": "I06 administration duration keeps the following day occupied",
    "kind": "independent-r5",
    "input": [
      {
        "sequence": 1,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "when": [
              "PCM"
            ],
            "boundsDuration": {
              "value": 1,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            },
            "extension": [
              {
                "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                "valueCode": "event-source-day"
              }
            ],
            "duration": 18,
            "durationUnit": "h"
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 0
              },
              {
                "url": "sequence",
                "valueInteger": 1
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              }
            ]
          }
        ]
      },
      {
        "sequence": 2,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 2,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 1
              },
              {
                "url": "sequence",
                "valueInteger": 2
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "step",
                "extension": [
                  {
                    "url": "start",
                    "extension": [
                      {
                        "url": "contextCode",
                        "valueCodeableConcept": {
                          "coding": [
                            {
                              "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                              "code": "previous-phase-next-day"
                            }
                          ]
                        }
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    ],
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "when": [
                    "PCM"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "system": "http://unitsofmeasure.org",
                    "code": "d"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ],
                  "duration": 18,
                  "durationUnit": "h"
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        },
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                  "code": "previous-phase-next-day"
                }
              ]
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 2,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "source-day predecessor completion",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-02T00:00:00Z",
          "timeZone": "UTC",
          "limit": 4,
          "eventClock": {
            "CM": "08:00"
          },
          "mealOffsets": {
            "PCM": 60
          }
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        }
      }
    ],
    "expectedDue": [
      "2027-01-02T09:00:00+00:00",
      "2027-01-04T08:00:00+00:00",
      "2027-01-05T08:00:00+00:00",
      "2027-01-06T08:00:00+00:00"
    ],
    "expectedAmounts": [
      1,
      2,
      2,
      2
    ],
    "expectedTotal": 3
  }
] as unknown as Root623865Fixture[];

describe("FULL623865 root scheduling boundaries and full output", () => {
  for (const fixture of root623865Fixtures) it.each(forms)(fixture.id + " in %s", form => {
    const parsed = fixture.kind === "source" ? parseSig(fixture.source!) : undefined;
    const parsedBefore = structuredClone(parsed);
    const input = parsed
      ? form === "native" ? parsed.meta.canonical.course!
        : form === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext)
      : form === "native" ? importCanonicalCourse(fresh(fixture.input!))
        : form === "r5" ? fresh(fixture.input!) : fresh(fixture.literalR6!);
    const saved = structuredClone(input);
    const course = importCanonicalCourse(input), courseBefore = structuredClone(course);
    if (/^I0[4567] /.test(fixture.id)) {
      const recurrence = course.stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence?.courseLengthReference).toBe("event-source-day");
      expect(recurrence?.count).toBeUndefined();
      for (const query of fixture.querySets) {
        const options = structuredClone(query.options), optionsBefore = structuredClone(options);
        expect(nextDueDoses(input, options)).toEqual(fixture.expectedDue);
        expect(Q901.nextDueDosesDetailed(input, options).map(dose => ({
          time: dose.time, value: dose.administration.amounts?.[0].quantity.value,
          unit: dose.administration.amounts?.[0].quantity.unit
        }))).toEqual(fixture.expectedDue!.map((time, index) => ({
          time, value: fixture.expectedAmounts?.[index] ?? 1, unit: "tab"
        })));
        const supply = () => calculateTotalUnits({ dosage: input, ...options, ...query.supply });
        if (fixture.expectedTotal === "timing-required")
          expect(supply).toThrow("event offset range does not specify an exact administration time");
        else expect(supply()).toMatchObject({ totalUnits: fixture.expectedTotal, unit: "tab" });
        expect(options).toStrictEqual(optionsBefore);
      }
    } else if (fixture.id.startsWith("B13 ")) {
      const query = fixture.querySets[0];
      expect(() => Q901.nextDueDosesDetailed(input, query.options)).toThrow(/Choose one branch/);
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(2);
      expect(course.stages[1].administrations.map(member => member.schedule?.recurrence?.count)).toEqual([3, 3]);
      for (const [index, clock] of fixture.expectedClocks!.entries()) {
        const choice = members[index].choice!;
        const options = { ...structuredClone(query.options),
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        const before = structuredClone(options);
        const expected = fixture.expectedDays!.map((day, position) => ({
          time: "2027-01-" + String(day).padStart(2, "0") + "T" + clock + ":00+00:00",
          value: fixture.expectedAmounts![position], unit: "tab"
        }));
        expect(Q901.nextDueDosesDetailed(input, options).map(dose => ({
          time: dose.time, value: dose.administration.amounts?.[0].quantity.value,
          unit: dose.administration.amounts?.[0].quantity.unit
        }))).toEqual(expected);
        expect(nextDueDoses(input, options)).toEqual(expected.map(item => item.time));
        expect(calculateTotalUnits({ dosage: input, ...options, ...query.supply }))
          .toMatchObject({ totalUnits: 7, unit: "tab" });
        expect(options).toStrictEqual(before);
      }
    } else if (fixture.id.startsWith("B15 ")) {
      const friday = fixture.querySets[0], saturday = fixture.querySets[1];
      expect(nextDueDoses(input, friday.options).filter(time => time.startsWith("2027-01-01"))).toEqual([]);
      expect(calculateTotalUnits({ dosage: input, ...friday.options, ...friday.supply }))
        .toMatchObject({ totalUnits: 0, unit: "drop" });
      const actual = Q901.nextDueDosesDetailed(input, saturday.options).map(dose => ({
        time: dose.time,
        target: dose.administration.target?.coding?.find(coding => coding.system === "http://snomed.info/sct")?.code,
        value: dose.administration.amounts?.[0].quantity.value,
        unit: dose.administration.amounts?.[0].quantity.unit
      }));
      expect(actual).toEqual(fixture.expectedTargets!.map(target => ({
        time: "2027-01-02T08:00:00+00:00", target, value: 1, unit: "drop"
      })));
      expect(calculateTotalUnits({ dosage: input, ...saturday.options, ...saturday.supply }))
        .toMatchObject({ totalUnits: 2, unit: "drop" });
    } else if (fixture.id.startsWith("B16 ")) {
      const thai = formatSig(input, "long", { locale: "th-TH", realizationMode: "normalized" });
      expect(thai).toContain("SBP < 90 mmHg");
      expect(thai).not.toMatch(/SBP\s*(?:>|≥|>=|เท่ากับ|มากกว่า)/u);
      expect(course.stages[0].administrations[0].syntax?.instructionGraph?.relations?.[0].condition)
        .toMatchObject({ measurement: { name: "sbp", operation: "lt", value: 90, unit: "mmHg" } });
      expect(Q901.hasUntranslatedText(input, "th-TH")).toBe(false);
    } else {
      expect(fixture.id.startsWith("B18 ")).toBe(true);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toMatch(locale === "en"
          ? /\bswish\s+(?<![\d.])5\s*mL\b(?:(?![.;]|\btak(?:e|ing)\b|\bspit\b).)*?\bfor\s+(?<![\d.])30\s+seconds\b/iu
          : /กลั้วปาก\s*(?:ครั้งละ\s*)?(?<![\d.])5\s*มิลลิลิตร(?:(?![.;]|รับประทาน|บ้วนทิ้ง).)*?นาน\s*(?<![\d.])30\s*วินาที/u);
        expect(text).toMatch(locale === "en"
          ? /\bswish\b[\s\S]*\bthen\s+spit\s+out\b/iu
          : /กลั้วปาก[\s\S]*(?:จากนั้น|แล้ว)\s*บ้วนทิ้ง/u);
      }
    }
    expect(course).toStrictEqual(courseBefore);
    expect(input).toStrictEqual(saved);
    expect(parsed).toStrictEqual(parsedBefore);
  });
});

const root623865WholeCourseFixtures = [
  {
    "id": "I07 whole-course civil meal shift before 0 minute administration delay",
    "kind": "independent-r5",
    "input": {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "repeat": {
          "when": [
            "PCM"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "code": "d",
            "system": "http://unitsofmeasure.org"
          },
          "extension": [
            {
              "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
              "valueCode": "event-source-day"
            }
          ]
        }
      },
      "sequence": 1,
      "modifierExtension": [
        {
          "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
          "extension": [
            {
              "url": "rowIndex",
              "valueInteger": 0
            },
            {
              "url": "sequence",
              "valueInteger": 1
            },
            {
              "url": "stepCount",
              "valueInteger": 1
            },
            {
              "url": "countScope",
              "valueCode": "step"
            },
            {
              "url": "step",
              "extension": [
                {
                  "url": "end",
                  "extension": [
                    {
                      "url": "contextCode",
                      "valueCodeableConcept": {
                        "coding": [
                          {
                            "system": "http://hl7.org/fhir/evidence-variable-event",
                            "code": "treatment-start"
                          }
                        ]
                      }
                    },
                    {
                      "url": "offsetDuration",
                      "valueQuantity": {
                        "value": 3,
                        "unit": "d",
                        "code": "d",
                        "system": "http://unitsofmeasure.org"
                      }
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "repeat": {
                  "when": [
                    "PCM"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "code": "d",
                    "system": "http://unitsofmeasure.org"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ]
                }
              }
            }
          ],
          "end": {
            "contextCode": {
              "coding": [
                {
                  "system": "http://hl7.org/fhir/evidence-variable-event",
                  "code": "treatment-start"
                }
              ]
            },
            "offsetDuration": {
              "value": 3,
              "unit": "d",
              "code": "d",
              "system": "http://unitsofmeasure.org"
            }
          }
        }
      ]
    },
    "querySets": [
      {
        "kind": "complete due/detail/supply",
        "options": {
          "orderedAt": "2027-11-06T00:45:00-04:00",
          "from": "2027-11-07T00:00:00-04:00",
          "timeZone": "America/New_York",
          "limit": 6,
          "eventClock": {
            "CM": "00:30"
          },
          "mealOffsets": {
            "PCM": 120
          }
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        }
      }
    ],
    "expectedDue": [
      "2027-11-07T02:30:00-05:00"
    ],
    "expectedTotal": 1
  },
  {
    "id": "I07 whole-course civil meal shift before 120 minute administration delay",
    "kind": "independent-r5",
    "input": {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "repeat": {
          "when": [
            "PCM"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "code": "d",
            "system": "http://unitsofmeasure.org"
          },
          "extension": [
            {
              "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
              "valueCode": "event-source-day"
            }
          ]
        }
      },
      "modifierExtension": [
        {
          "url": "urn:ezmedicationinput:StructureDefinition:medication-administration-offset",
          "valueQuantity": {
            "value": 120,
            "unit": "min",
            "code": "min",
            "system": "http://unitsofmeasure.org"
          }
        },
        {
          "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
          "extension": [
            {
              "url": "rowIndex",
              "valueInteger": 0
            },
            {
              "url": "sequence",
              "valueInteger": 1
            },
            {
              "url": "stepCount",
              "valueInteger": 1
            },
            {
              "url": "countScope",
              "valueCode": "step"
            },
            {
              "url": "step",
              "extension": [
                {
                  "url": "end",
                  "extension": [
                    {
                      "url": "contextCode",
                      "valueCodeableConcept": {
                        "coding": [
                          {
                            "system": "http://hl7.org/fhir/evidence-variable-event",
                            "code": "treatment-start"
                          }
                        ]
                      }
                    },
                    {
                      "url": "offsetDuration",
                      "valueQuantity": {
                        "value": 3,
                        "unit": "d",
                        "code": "d",
                        "system": "http://unitsofmeasure.org"
                      }
                    }
                  ]
                }
              ]
            }
          ]
        }
      ],
      "sequence": 1
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "repeat": {
                  "when": [
                    "PCM"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "code": "d",
                    "system": "http://unitsofmeasure.org"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ]
                }
              },
              "modifierExtension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-administration-offset",
                  "valueQuantity": {
                    "value": 120,
                    "unit": "min",
                    "code": "min",
                    "system": "http://unitsofmeasure.org"
                  }
                }
              ]
            }
          ],
          "end": {
            "contextCode": {
              "coding": [
                {
                  "system": "http://hl7.org/fhir/evidence-variable-event",
                  "code": "treatment-start"
                }
              ]
            },
            "offsetDuration": {
              "value": 3,
              "unit": "d",
              "code": "d",
              "system": "http://unitsofmeasure.org"
            }
          }
        }
      ]
    },
    "querySets": [
      {
        "kind": "complete due/detail/supply",
        "options": {
          "orderedAt": "2027-11-06T00:45:00-04:00",
          "from": "2027-11-07T00:00:00-04:00",
          "timeZone": "America/New_York",
          "limit": 6,
          "eventClock": {
            "CM": "00:30"
          },
          "mealOffsets": {
            "PCM": 120
          }
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        }
      }
    ],
    "expectedDue": [
      "2027-11-07T04:30:00-05:00"
    ],
    "expectedTotal": 1
  }
] as unknown as Root623865Fixture[];

describe("FULL623865 whole-course source-day horizons", () => {
  for (const fixture of root623865WholeCourseFixtures) it.each(forms)(fixture.id + " in %s", form => {
    const input = form === "native" ? importCanonicalCourse(fresh(fixture.input!))
      : form === "r5" ? fresh(fixture.input!) : fresh(fixture.literalR6!);
    const saved = structuredClone(input);
    const course = importCanonicalCourse(input), courseBefore = structuredClone(course);
    expect(course.stages).toHaveLength(1);
    expect(course.stages[0].end).toMatchObject({
      anchor: "treatment-start", displacement: { value: 3, unit: "d", code: "d" }
    });
    const member = course.stages[0].administrations[0];
    expect(member.schedule?.recurrence?.courseLengthReference).toBe("event-source-day");
    expect(member.schedule?.recurrence?.count).toBeUndefined();
    for (const query of fixture.querySets) {
      const options = structuredClone(query.options), optionsBefore = structuredClone(options);
      expect(nextDueDoses(input, options)).toEqual(fixture.expectedDue);
      expect(Q901.nextDueDosesDetailed(input, options).map(dose => ({
        time: dose.time, value: dose.administration.amounts?.[0].quantity.value,
        unit: dose.administration.amounts?.[0].quantity.unit
      }))).toEqual(fixture.expectedDue!.map(time => ({ time, value: 1, unit: "tab" })));
      expect(calculateTotalUnits({ dosage: input, ...options, ...query.supply }))
        .toMatchObject({ totalUnits: fixture.expectedTotal, unit: "tab" });
      expect(options).toStrictEqual(optionsBefore);
    }
    for (const locale of ["en", "th"] as const) for (const mode of ["normalized", "roundtrip"] as const)
      for (const style of ["short", "long"] as const)
        expect(formatSig(input, style, { locale, realizationMode: mode }).length).toBeGreaterThan(0);
    expect(input).toStrictEqual(saved);
    expect(course).toStrictEqual(courseBefore);
  });
});

const root623865PartialCalendarFixtures = [
  {
    "id": "I04 mixed month retains a possible late clock",
    "kind": "independent-r5",
    "input": {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "event": [
          "2027-01",
          "2027-01-02"
        ],
        "repeat": {
          "when": [
            "PCM"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "code": "d",
            "system": "http://unitsofmeasure.org"
          },
          "extension": [
            {
              "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
              "valueCode": "event-source-day"
            }
          ]
        }
      }
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "event": [
                  "2027-01",
                  "2027-01-02"
                ],
                "repeat": {
                  "when": [
                    "PCM"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "code": "d",
                    "system": "http://unitsofmeasure.org"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ]
                }
              }
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "complete due/detail/supply",
        "options": {
          "orderedAt": "2027-01-02T12:00:00Z",
          "from": "2027-01-03T12:30:00Z",
          "timeZone": "UTC",
          "limit": 6,
          "eventClock": {
            "CM": "11:00"
          },
          "mealOffsets": {
            "PCM": 120
          }
        },
        "supply": {
          "durationValue": 1,
          "durationUnit": "d"
        }
      }
    ],
    "expectedDue": [],
    "expectedTotal": "timing-required"
  },
  {
    "id": "I04 month-only retains a possible late clock",
    "kind": "independent-r5",
    "input": {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "event": [
          "2027-01"
        ],
        "repeat": {
          "when": [
            "PCM"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "code": "d",
            "system": "http://unitsofmeasure.org"
          },
          "extension": [
            {
              "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
              "valueCode": "event-source-day"
            }
          ]
        }
      }
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "event": [
                  "2027-01"
                ],
                "repeat": {
                  "when": [
                    "PCM"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "code": "d",
                    "system": "http://unitsofmeasure.org"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ]
                }
              }
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "complete due/detail/supply",
        "options": {
          "orderedAt": "2027-01-02T12:00:00Z",
          "from": "2027-01-03T12:30:00Z",
          "timeZone": "UTC",
          "limit": 6,
          "eventClock": {
            "CM": "11:00"
          },
          "mealOffsets": {
            "PCM": 120
          }
        },
        "supply": {
          "durationValue": 1,
          "durationUnit": "d"
        }
      }
    ],
    "expectedDue": [],
    "expectedTotal": "timing-required"
  },
  {
    "id": "I04 year-only retains a possible late clock",
    "kind": "independent-r5",
    "input": {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "event": [
          "2027"
        ],
        "repeat": {
          "when": [
            "PCM"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "code": "d",
            "system": "http://unitsofmeasure.org"
          },
          "extension": [
            {
              "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
              "valueCode": "event-source-day"
            }
          ]
        }
      }
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "event": [
                  "2027"
                ],
                "repeat": {
                  "when": [
                    "PCM"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "code": "d",
                    "system": "http://unitsofmeasure.org"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ]
                }
              }
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "complete due/detail/supply",
        "options": {
          "orderedAt": "2027-01-02T12:00:00Z",
          "from": "2027-01-03T12:30:00Z",
          "timeZone": "UTC",
          "limit": 6,
          "eventClock": {
            "CM": "11:00"
          },
          "mealOffsets": {
            "PCM": 120
          }
        },
        "supply": {
          "durationValue": 1,
          "durationUnit": "d"
        }
      }
    ],
    "expectedDue": [],
    "expectedTotal": "timing-required"
  },
  {
    "id": "I04 later month is wholly outside the source window",
    "kind": "independent-r5",
    "input": {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "event": [
          "2027-02"
        ],
        "repeat": {
          "when": [
            "PCM"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "code": "d",
            "system": "http://unitsofmeasure.org"
          },
          "extension": [
            {
              "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
              "valueCode": "event-source-day"
            }
          ]
        }
      }
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "event": [
                  "2027-02"
                ],
                "repeat": {
                  "when": [
                    "PCM"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "code": "d",
                    "system": "http://unitsofmeasure.org"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ]
                }
              }
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "complete due/detail/supply",
        "options": {
          "orderedAt": "2027-01-02T12:00:00Z",
          "from": "2027-01-03T12:30:00Z",
          "timeZone": "UTC",
          "limit": 6,
          "eventClock": {
            "CM": "11:00"
          },
          "mealOffsets": {
            "PCM": 120
          }
        },
        "supply": {
          "durationValue": 1,
          "durationUnit": "d"
        }
      }
    ],
    "expectedDue": [],
    "expectedTotal": 0
  }
] as unknown as Root623865Fixture[];

describe("FULL623865 partial calendar source-day possibilities", () => {
  for (const fixture of root623865PartialCalendarFixtures) it.each(forms)(fixture.id + " in %s", form => {
    const input = form === "native" ? importCanonicalCourse(fresh(fixture.input!))
      : form === "r5" ? fresh(fixture.input!) : fresh(fixture.literalR6!);
    const saved = structuredClone(input);
    const course = importCanonicalCourse(input), courseBefore = structuredClone(course);
    const timing = course.stages[0].administrations[0].schedule;
    expect(timing?.recurrence?.courseLengthReference).toBe("event-source-day");
    expect(timing?.explicitEvents).toEqual((fixture.input as FhirDosage).timing!.event);
    for (const query of fixture.querySets) {
      const options = structuredClone(query.options), optionsBefore = structuredClone(options);
      expect(nextDueDoses(input, options)).toEqual([]);
      expect(Q901.nextDueDosesDetailed(input, options)).toEqual([]);
      if (fixture.expectedTotal === "timing-required") {
        let error: unknown;
        try { calculateTotalUnits({ dosage: input, ...options, ...query.supply }); }
        catch (caught) { error = caught; }
        expect(error).toMatchObject({ code: "timing-required" });
      } else {
        expect(calculateTotalUnits({ dosage: input, ...options, ...query.supply }))
          .toMatchObject({ totalUnits: 0, unit: "tab" });
      }
      expect(options).toStrictEqual(optionsBefore);
    }
    expect(input).toStrictEqual(saved);
    expect(course).toStrictEqual(courseBefore);
  });
});

const root623865RangeCalendarFixtures = [
  {
    "id": "I04 bounded range retains next-day uncertainty",
    "kind": "independent-r5",
    "input": {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "event": [
          "2027-01-02"
        ],
        "repeat": {
          "when": [
            "PCV"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "code": "d",
            "system": "http://unitsofmeasure.org"
          },
          "extension": [
            {
              "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
              "valueCode": "event-source-day"
            },
            {
              "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-min",
              "valueInteger": 30
            },
            {
              "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-max",
              "valueInteger": 60
            }
          ]
        }
      }
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "event": [
                  "2027-01-02"
                ],
                "repeat": {
                  "when": [
                    "PCV"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "code": "d",
                    "system": "http://unitsofmeasure.org"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    },
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-min",
                      "valueInteger": 30
                    },
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-max",
                      "valueInteger": 60
                    }
                  ]
                }
              }
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "complete due/detail/supply",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-03T00:15:00Z",
          "timeZone": "UTC",
          "limit": 6,
          "eventClock": {
            "CV": "23:30"
          }
        },
        "supply": {
          "durationValue": 1,
          "durationUnit": "d"
        }
      }
    ],
    "expectedTotal": "timing-required",
    "expectedOffsetMin": 30,
    "expectedOffsetMax": 60
  },
  {
    "id": "I04 bounded range is past its latest opportunity",
    "kind": "independent-r5",
    "input": {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "event": [
          "2027-01-02"
        ],
        "repeat": {
          "when": [
            "PCV"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "code": "d",
            "system": "http://unitsofmeasure.org"
          },
          "extension": [
            {
              "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
              "valueCode": "event-source-day"
            },
            {
              "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-min",
              "valueInteger": 30
            },
            {
              "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-max",
              "valueInteger": 60
            }
          ]
        }
      }
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "event": [
                  "2027-01-02"
                ],
                "repeat": {
                  "when": [
                    "PCV"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "code": "d",
                    "system": "http://unitsofmeasure.org"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    },
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-min",
                      "valueInteger": 30
                    },
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-max",
                      "valueInteger": 60
                    }
                  ]
                }
              }
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "complete due/detail/supply",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-03T00:31:00Z",
          "timeZone": "UTC",
          "limit": 6,
          "eventClock": {
            "CV": "23:30"
          }
        },
        "supply": {
          "durationValue": 1,
          "durationUnit": "d"
        }
      }
    ],
    "expectedDue": [],
    "expectedTotal": 0,
    "expectedOffsetMin": 30,
    "expectedOffsetMax": 60
  },
  {
    "id": "I04 lower-only range retains next-day uncertainty",
    "kind": "independent-r5",
    "input": {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "event": [
          "2027-01-02"
        ],
        "repeat": {
          "when": [
            "PCV"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "code": "d",
            "system": "http://unitsofmeasure.org"
          },
          "extension": [
            {
              "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
              "valueCode": "event-source-day"
            },
            {
              "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-min",
              "valueInteger": 30
            }
          ]
        }
      }
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "event": [
                  "2027-01-02"
                ],
                "repeat": {
                  "when": [
                    "PCV"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "code": "d",
                    "system": "http://unitsofmeasure.org"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    },
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-min",
                      "valueInteger": 30
                    }
                  ]
                }
              }
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "complete due/detail/supply",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-03T00:15:00Z",
          "timeZone": "UTC",
          "limit": 6,
          "eventClock": {
            "CV": "23:30"
          }
        },
        "supply": {
          "durationValue": 1,
          "durationUnit": "d"
        }
      }
    ],
    "expectedTotal": "timing-required",
    "expectedOffsetMin": 30
  },
  {
    "id": "I04 upper-only range retains next-day uncertainty",
    "kind": "independent-r5",
    "input": {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "event": [
          "2027-01-02"
        ],
        "repeat": {
          "when": [
            "PCV"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "code": "d",
            "system": "http://unitsofmeasure.org"
          },
          "extension": [
            {
              "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
              "valueCode": "event-source-day"
            },
            {
              "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-max",
              "valueInteger": 60
            }
          ]
        }
      }
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "event": [
                  "2027-01-02"
                ],
                "repeat": {
                  "when": [
                    "PCV"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "code": "d",
                    "system": "http://unitsofmeasure.org"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    },
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-max",
                      "valueInteger": 60
                    }
                  ]
                }
              }
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "complete due/detail/supply",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-03T00:15:00Z",
          "timeZone": "UTC",
          "limit": 6,
          "eventClock": {
            "CV": "23:30"
          }
        },
        "supply": {
          "durationValue": 1,
          "durationUnit": "d"
        }
      }
    ],
    "expectedTotal": "timing-required",
    "expectedOffsetMax": 60
  }
] as unknown as (Root623865Fixture & { expectedOffsetMin?: number; expectedOffsetMax?: number })[];

describe("FULL623865 unresolved offset source-day possibilities", () => {
  for (const fixture of root623865RangeCalendarFixtures) it.each(forms)(fixture.id + " in %s", form => {
    const input = form === "native" ? importCanonicalCourse(fresh(fixture.input!))
      : form === "r5" ? fresh(fixture.input!) : fresh(fixture.literalR6!);
    const saved = structuredClone(input);
    const course = importCanonicalCourse(input), courseBefore = structuredClone(course);
    const timing = course.stages[0].administrations[0].schedule;
    expect(timing?.recurrence?.courseLengthReference).toBe("event-source-day");
    expect(timing?.explicitEvents).toEqual((fixture.input as FhirDosage).timing!.event);
    expect(timing?.recurrence?.offsetMin).toBe(fixture.expectedOffsetMin);
    expect(timing?.recurrence?.offsetMax).toBe(fixture.expectedOffsetMax);
    for (const query of fixture.querySets) {
      const options = structuredClone(query.options), optionsBefore = structuredClone(options);
      if (fixture.expectedTotal === "timing-required") {
        for (const invoke of [
          () => nextDueDoses(input, options),
          () => Q901.nextDueDosesDetailed(input, options),
          () => calculateTotalUnits({ dosage: input, ...options, ...query.supply })
        ]) {
          let error: unknown;
          try { invoke(); }
          catch (caught) { error = caught; }
          expect(error).toMatchObject({ code: "timing-required" });
        }
      } else {
        expect(nextDueDoses(input, options)).toEqual([]);
        expect(Q901.nextDueDosesDetailed(input, options)).toEqual([]);
        expect(calculateTotalUnits({ dosage: input, ...options, ...query.supply }))
          .toMatchObject({ totalUnits: 0, unit: "tab" });
      }
      expect(options).toStrictEqual(optionsBefore);
    }
    expect(input).toStrictEqual(saved);
    expect(course).toStrictEqual(courseBefore);
  });
});

// Keep the complete preview-oracle suite in the selected Root review file.
import { parseInstructionActions, realizeInstructionGraph, nextDueDosesDetailed, evaluateMedicationCondition } from "../src";

{
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const forms = ["native", "r5", "r6"] as const;
function formOf(parsed: ReturnType<typeof parseSig>, form: typeof forms[number]) {
  return form === "native" ? parsed.meta.canonical.course!
    : form === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
}
const query = {
  orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 3
};

describe("FULL621954 complete clinical preview oracles", () => {
  it.each([
    "Swish 5 mL daily for 30 seconds after taking 1 tablet at 8 am, then spit out",
    "Swish 5 mL daily for 30 seconds after taking 1 tablet at 8 am, then immediately spit out",
    "Swish 5 mL daily for 30 seconds after taking 1 tablet at 8 am or 8 pm, then spit out",
    "Swish 5 mL daily for 30 seconds after taking 1 tablet at 8 am and 8 pm, then spit out"
  ])("binds the complete amount and seconds duration to swish in %s", source => {
    const parsed = parseSig(source), original = structuredClone(parsed);
    for (const form of forms) {
      const input = formOf(parsed, form), saved = structuredClone(input);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(text).toMatch(locale === "en"
          ? /\bswish\s+(?<![\d.])5\s*mL\b(?:(?![.;]|\btak(?:e|ing)\b|\bspit\b).)*?\bfor\s+(?<![\d.])30\s+seconds\b/iu
          : /กลั้วปาก\s*(?:ครั้งละ\s*)?(?<![\d.])5\s*มิลลิลิตร(?:(?![.;]|รับประทาน|บ้วนทิ้ง).)*?นาน\s*(?<![\d.])30\s*วินาที/u);
      }
      expect(input).toStrictEqual(saved);
    }
    expect(parsed).toStrictEqual(original);
  });

  it("renders exactly one complete one-patch quantity in direct and public previews", () => {
    const source = "แปะ 1 แผ่น", actions = parseInstructionActions(source), actionBefore = structuredClone(actions);
    const parsed = parseSig(source), parsedBefore = structuredClone(parsed);
    expect(actions[0].args.filter(argument => argument.role === AdviceArgumentRole.Amount))
      .toMatchObject([{ quantity: { value: 1, unit: "patch" } }]);
    for (const locale of ["en", "th"]) {
      const quantity = locale === "en" ? /(?<![\d.])(\d+(?:\.\d+)?)\s*patch(?:es)?\b/giu
        : /(?<![\d.])(\d+(?:\.\d+)?)\s*แผ่น(?:แปะ)?/gu;
      const direct = realizeInstructionGraph({ sourceText: source, actions }, locale) ?? "";
      expect(Array.from(direct.matchAll(quantity), match => Number(match[1]))).toEqual([1]);
      for (const form of forms) {
        const input = formOf(parsed, form), saved = structuredClone(input);
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(Array.from(text.matchAll(quantity), match => Number(match[1]))).toEqual([1]);
        expect(input).toStrictEqual(saved);
      }
    }
    expect(actions).toStrictEqual(actionBefore);
    expect(parsed).toStrictEqual(parsedBefore);
  });

  it.each(forms)("keeps the complete 100 threshold with each call instruction in %s", form => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast. If systolic BP is over 100, hold the before-breakfast dose and call the clinic. Swallow whole.";
    const input = formOf(parseSig(source), form), saved = structuredClone(input);
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(2);
    for (const member of members) {
      const graph = member.syntax!.instructionGraph!, call = graph.actions.findIndex(action => action.predicate.lemma === "call");
      expect(call).toBeGreaterThanOrEqual(0);
      expect(graph.relations).toContainEqual(expect.objectContaining({
        kind: "if", toActionIndex: call,
        text: expect.stringMatching(/systolic BP is over (?<![\d.])100(?!\d|\.\d)/u)
      }));
      const single = { kind: "course" as const, stages: [{ administrations: [member] }] };
      const text = formatSig(single, "long", { locale: "en", realizationMode: "normalized" });
      const guard = "(?:if|when)[^.;]*(?:systolic\\s+(?:BP|blood pressure)|SBP)[^.;]*(?:over|above|>)[^.;]*(?<![\\d.])100(?!\\d|\\.\\d)";
      expect(text).toMatch(new RegExp("(?:" + guard + "[^.;]*call the clinic|call the clinic[^.;]*" + guard + ")", "iu"));
    }
    expect(input).toStrictEqual(saved);
  });

  it.each(forms)("binds each timing option to both complete eye doses in the %s preview", form => {
    const source = "Instill 1 drop in the left eye and 2 drops in the right eye 30 minutes before or 60 minutes after breakfast";
    const input = formOf(parseSig(source), form), saved = structuredClone(input);
    for (const locale of ["en", "th"]) {
      const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      const options = Array.from(text.matchAll(/\(([^()]*)\)/gu), match => match[1]);
      expect(options).toHaveLength(2);
      const selectedPlans = Array.from(text.matchAll(/\(([^()]*)\)/gu));
      expect(text).toContain(locale === "en" ? "Choose one: " : "เลือกอย่างใดอย่างหนึ่ง: ");
      expect(text.slice(selectedPlans[0].index! + selectedPlans[0][0].length, selectedPlans[1].index).trim())
        .toBe(locale === "en" ? "or" : "หรือ");
      for (const [index, option] of options.entries()) {
        if (locale === "en") {
          const timing = index === 0 ? "30 minutes before breakfast" : "(?:1 hour|60 minutes) after breakfast";
          expect(option).toMatch(new RegExp("\\bInstill\\s+(?<![\\d.])1\\s+drop\\s+" + timing + "\\s+in the left eye\\b", "iu"));
          expect(option).toMatch(new RegExp("\\bInstill\\s+(?<![\\d.])2\\s+drops\\s+" + timing + "\\s+in the right eye\\b", "iu"));
          expect(Array.from(option.matchAll(new RegExp("\\bInstill\\s+(?<![\\d.])1\\s+drop\\s+" + timing + "\\s+in the left eye\\b", "giu")))).toHaveLength(1);
          expect(Array.from(option.matchAll(new RegExp("\\bInstill\\s+(?<![\\d.])2\\s+drops\\s+" + timing + "\\s+in the right eye\\b", "giu")))).toHaveLength(1);
          expect(option.match(/\bInstill\b/giu)).toHaveLength(2);
        } else {
          const timing = index === 0 ? "ก่อนอาหารเช้า\\s*30\\s*นาที" : "หลังอาหารเช้า\\s*(?:1\\s*ชั่วโมง|60\\s*นาที)";
          expect(option).toMatch(new RegExp("หยอดตาซ้าย\\s*ครั้งละ\\s*(?<![\\d.])1\\s*หยด\\s*" + timing, "u"));
          expect(option).toMatch(new RegExp("หยอดตาขวา\\s*ครั้งละ\\s*(?<![\\d.])2\\s*หยด\\s*" + timing, "u"));
          expect(Array.from(option.matchAll(new RegExp("หยอดตาซ้าย\\s*ครั้งละ\\s*(?<![\\d.])1\\s*หยด\\s*" + timing, "gu")))).toHaveLength(1);
          expect(Array.from(option.matchAll(new RegExp("หยอดตาขวา\\s*ครั้งละ\\s*(?<![\\d.])2\\s*หยด\\s*" + timing, "gu")))).toHaveLength(1);
          expect(option.match(/หยอดตา/gu)).toHaveLength(2);
        }
      }
    }
    expect(input).toStrictEqual(saved);
  });

  it.each(forms)("keeps eye-pain observations distinct from generic pain for both choices in %s", form => {
    const source = "Instill 1 drop in both eyes 30 minutes before or 60 minutes after breakfast; if eye pain, omit the right eye.";
    const input = formOf(parseSig(source), form), saved = structuredClone(input);
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(4);
    for (const [index, clock] of ["07:30", "09:00"].entries()) {
      const choice = members[index].choice!;
      for (const eyePain of [false, true]) {
        const observations = { "eye pain": eyePain, pain: !eyePain };
        const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, observations) };
        const due = nextDueDosesDetailed(input, selected), firstDay = due.filter(dose => dose.time.startsWith("2027-01-01T"));
        expect(firstDay.map(dose => dose.time)).toEqual(Array(eyePain ? 1 : 2).fill("2027-01-01T" + clock + ":00+00:00"));
        expect(firstDay.map(dose => dose.administration.target?.coding?.[0].code))
          .toEqual(eyePain ? ["1290031003"] : ["1290031003", "1290032005"]);
        expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 1, durationUnit: "d" }))
          .toMatchObject({ totalUnits: eyePain ? 1 : 2, unit: "drop" });
      }
    }
    expect(input).toStrictEqual(saved);
  });
});


describe("FULL622901 complete affirmative SBP call guards", () => {
  it.each(forms)("binds the positive over-100 guard to every Call in %s", form => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast. If systolic BP is over 100, hold the before-breakfast dose and call the clinic. Swallow whole.";
    const input = formOf(parseSig(source), form), saved = structuredClone(input);
    const guard = /(?:if|when)\s+(?:your\s+)?(?:systolic\s+(?:BP|blood pressure)|SBP)\s+(?:is\s+)?(?:over|above|greater\s+than|>)\s*(?<![\d.])100(?!\d|\.\d)/iu.source;
    const positive = new RegExp(guard, "iu");
    expect("If SBP is over 100, call the clinic.").toMatch(positive);
    expect("If SBP is not over 100, call the clinic.").not.toMatch(positive);
    expect("If SBP is over 1000, call the clinic.").not.toMatch(positive);
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(2);
    for (const member of members) {
      const text = formatSig({ kind: "course", stages: [{ administrations: [member] }] }, "long",
        { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(new RegExp("(?:" + guard + "[^.;]*\\bcall the clinic\\b|\\bcall the clinic\\b[^.;]*" + guard + ")", "iu"));
    }
    expect(input).toStrictEqual(saved);
  });
});
}


type Root624627Fixture = {
  id: string; kind: "independent-r5";
  input: Parameters<typeof importCanonicalCourse>[0];
  literalR6: Parameters<typeof importCanonicalCourse>[0];
  expectedTrack?: { members: number[]; interval: { value: number; unit: string }; count: number };
  expectedWeekdays?: string[] | null;
  querySets: Array<{ kind: string; options: Parameters<typeof nextDueDoses>[1];
    supply: { durationValue: number; durationUnit: FhirPeriodUnit };
    expectedDue?: string[]; expectedAmounts?: number[]; expectedDueError?: "timing-required"; expectedTotal: number | "timing-required" }>;
};
const root624627Fixtures = [
  {
    "id": "I01 explicit event keeps two hour occupancy beyond the start fence",
    "kind": "independent-r5",
    "input": [
      {
        "sequence": 1,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "when": [
              "PCV"
            ],
            "boundsDuration": {
              "value": 1,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            },
            "extension": [
              {
                "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                "valueCode": "event-source-day"
              }
            ],
            "duration": 2,
            "durationUnit": "h"
          },
          "event": [
            "2027-01-02"
          ]
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 0
              },
              {
                "url": "sequence",
                "valueInteger": 1
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              }
            ]
          }
        ]
      },
      {
        "sequence": 2,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "01:30:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 2,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 1
              },
              {
                "url": "sequence",
                "valueInteger": 2
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "step",
                "extension": [
                  {
                    "url": "start",
                    "extension": [
                      {
                        "url": "contextCode",
                        "valueCodeableConcept": {
                          "coding": [
                            {
                              "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                              "code": "previous-phase-end"
                            }
                          ]
                        }
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    ],
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "when": [
                    "PCV"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "system": "http://unitsofmeasure.org",
                    "code": "d"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ],
                  "duration": 2,
                  "durationUnit": "h"
                },
                "event": [
                  "2027-01-02"
                ]
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        },
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                  "code": "previous-phase-end"
                }
              ]
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "01:30:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 2,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "source-day predecessor completion",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-02T00:00:00Z",
          "timeZone": "UTC",
          "limit": 4,
          "eventClock": {
            "CV": "23:30"
          },
          "mealOffsets": {
            "PCV": 60
          }
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        },
        "expectedDue": [
          "2027-01-03T00:30:00+00:00",
          "2027-01-04T01:30:00+00:00",
          "2027-01-05T01:30:00+00:00",
          "2027-01-06T01:30:00+00:00"
        ],
        "expectedAmounts": [
          1,
          2,
          2,
          2
        ],
        "expectedTotal": 3
      }
    ]
  },
  {
    "id": "I01 explicit event retains accepted point completion",
    "kind": "independent-r5",
    "input": [
      {
        "sequence": 1,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "when": [
              "PCV"
            ],
            "boundsDuration": {
              "value": 1,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            },
            "extension": [
              {
                "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                "valueCode": "event-source-day"
              }
            ]
          },
          "event": [
            "2027-01-02"
          ]
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 0
              },
              {
                "url": "sequence",
                "valueInteger": 1
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              }
            ]
          }
        ]
      },
      {
        "sequence": 2,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "01:30:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 2,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 1
              },
              {
                "url": "sequence",
                "valueInteger": 2
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "step",
                "extension": [
                  {
                    "url": "start",
                    "extension": [
                      {
                        "url": "contextCode",
                        "valueCodeableConcept": {
                          "coding": [
                            {
                              "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                              "code": "previous-phase-end"
                            }
                          ]
                        }
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    ],
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "when": [
                    "PCV"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "system": "http://unitsofmeasure.org",
                    "code": "d"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ]
                },
                "event": [
                  "2027-01-02"
                ]
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        },
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                  "code": "previous-phase-end"
                }
              ]
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "01:30:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 2,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "source-day predecessor completion",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-02T00:00:00Z",
          "timeZone": "UTC",
          "limit": 4,
          "eventClock": {
            "CV": "23:30"
          },
          "mealOffsets": {
            "PCV": 60
          }
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        },
        "expectedDue": [
          "2027-01-03T00:30:00+00:00",
          "2027-01-03T01:30:00+00:00",
          "2027-01-04T01:30:00+00:00",
          "2027-01-05T01:30:00+00:00"
        ],
        "expectedAmounts": [
          1,
          2,
          2,
          2
        ],
        "expectedTotal": 5
      }
    ]
  },
  {
    "id": "I01 finite count keeps two hour occupancy beyond the start fence",
    "kind": "independent-r5",
    "input": [
      {
        "sequence": 1,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "when": [
              "PCV"
            ],
            "boundsDuration": {
              "value": 1,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            },
            "extension": [
              {
                "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                "valueCode": "event-source-day"
              }
            ],
            "count": 1,
            "duration": 2,
            "durationUnit": "h"
          },
          "event": [
            "2027-01-02"
          ]
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 0
              },
              {
                "url": "sequence",
                "valueInteger": 1
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              }
            ]
          }
        ]
      },
      {
        "sequence": 2,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "01:30:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 2,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 1
              },
              {
                "url": "sequence",
                "valueInteger": 2
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "step",
                "extension": [
                  {
                    "url": "start",
                    "extension": [
                      {
                        "url": "contextCode",
                        "valueCodeableConcept": {
                          "coding": [
                            {
                              "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                              "code": "previous-phase-end"
                            }
                          ]
                        }
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    ],
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "when": [
                    "PCV"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "system": "http://unitsofmeasure.org",
                    "code": "d"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ],
                  "count": 1,
                  "duration": 2,
                  "durationUnit": "h"
                },
                "event": [
                  "2027-01-02"
                ]
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        },
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                  "code": "previous-phase-end"
                }
              ]
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "01:30:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 2,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "source-day predecessor completion",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-02T00:00:00Z",
          "timeZone": "UTC",
          "limit": 4,
          "eventClock": {
            "CV": "23:30"
          },
          "mealOffsets": {
            "PCV": 60
          }
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        },
        "expectedDue": [
          "2027-01-03T00:30:00+00:00",
          "2027-01-04T01:30:00+00:00",
          "2027-01-05T01:30:00+00:00",
          "2027-01-06T01:30:00+00:00"
        ],
        "expectedAmounts": [
          1,
          2,
          2,
          2
        ],
        "expectedTotal": 3
      }
    ]
  },
  {
    "id": "I01 finite count retains accepted point completion",
    "kind": "independent-r5",
    "input": [
      {
        "sequence": 1,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "when": [
              "PCV"
            ],
            "boundsDuration": {
              "value": 1,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            },
            "extension": [
              {
                "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                "valueCode": "event-source-day"
              }
            ],
            "count": 1
          },
          "event": [
            "2027-01-02"
          ]
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 0
              },
              {
                "url": "sequence",
                "valueInteger": 1
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              }
            ]
          }
        ]
      },
      {
        "sequence": 2,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "01:30:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 2,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 1
              },
              {
                "url": "sequence",
                "valueInteger": 2
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "step",
                "extension": [
                  {
                    "url": "start",
                    "extension": [
                      {
                        "url": "contextCode",
                        "valueCodeableConcept": {
                          "coding": [
                            {
                              "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                              "code": "previous-phase-end"
                            }
                          ]
                        }
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    ],
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "when": [
                    "PCV"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "system": "http://unitsofmeasure.org",
                    "code": "d"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ],
                  "count": 1
                },
                "event": [
                  "2027-01-02"
                ]
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        },
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                  "code": "previous-phase-end"
                }
              ]
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "01:30:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 2,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "source-day predecessor completion",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-02T00:00:00Z",
          "timeZone": "UTC",
          "limit": 4,
          "eventClock": {
            "CV": "23:30"
          },
          "mealOffsets": {
            "PCV": 60
          }
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        },
        "expectedDue": [
          "2027-01-03T00:30:00+00:00",
          "2027-01-03T01:30:00+00:00",
          "2027-01-04T01:30:00+00:00",
          "2027-01-05T01:30:00+00:00"
        ],
        "expectedAmounts": [
          1,
          2,
          2,
          2
        ],
        "expectedTotal": 5
      }
    ]
  },
  {
    "id": "I02 partial January configured dinner range is already past",
    "kind": "independent-r5",
    "input": {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "event": [
          "2027-01"
        ],
        "repeat": {
          "when": [
            "PCV"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "code": "d",
            "system": "http://unitsofmeasure.org"
          },
          "extension": [
            {
              "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
              "valueCode": "event-source-day"
            },
            {
              "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-min",
              "valueInteger": 30
            },
            {
              "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-max",
              "valueInteger": 60
            }
          ]
        }
      }
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "event": [
                  "2027-01"
                ],
                "repeat": {
                  "when": [
                    "PCV"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "code": "d",
                    "system": "http://unitsofmeasure.org"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    },
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-min",
                      "valueInteger": 30
                    },
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-max",
                      "valueInteger": 60
                    }
                  ]
                }
              }
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "complete due/detail/supply",
        "options": {
          "orderedAt": "2027-01-30T08:00:00Z",
          "from": "2027-01-31T08:45:00Z",
          "timeZone": "UTC",
          "limit": 6,
          "eventClock": {
            "CV": "23:30"
          }
        },
        "supply": {
          "durationValue": 0.25,
          "durationUnit": "h"
        },
        "expectedDue": [],
        "expectedAmounts": [],
        "expectedTotal": 0
      }
    ]
  },
  {
    "id": "I02 partial January preserves a real dinner range overlap",
    "kind": "independent-r5",
    "input": {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "event": [
          "2027-01"
        ],
        "repeat": {
          "when": [
            "PCV"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "code": "d",
            "system": "http://unitsofmeasure.org"
          },
          "extension": [
            {
              "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
              "valueCode": "event-source-day"
            },
            {
              "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-min",
              "valueInteger": 30
            },
            {
              "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-max",
              "valueInteger": 60
            }
          ]
        }
      }
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "event": [
                  "2027-01"
                ],
                "repeat": {
                  "when": [
                    "PCV"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "code": "d",
                    "system": "http://unitsofmeasure.org"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    },
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-min",
                      "valueInteger": 30
                    },
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-max",
                      "valueInteger": 60
                    }
                  ]
                }
              }
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "complete due/detail/supply",
        "options": {
          "orderedAt": "2027-01-30T08:00:00Z",
          "from": "2027-01-31T00:15:00Z",
          "timeZone": "UTC",
          "limit": 6,
          "eventClock": {
            "CV": "23:30"
          }
        },
        "supply": {
          "durationValue": 0.25,
          "durationUnit": "h"
        },
        "expectedTotal": "timing-required",
        "expectedDueError": "timing-required"
      }
    ]
  },
  {
    "id": "I02 partial January without an event clock stays unresolved",
    "kind": "independent-r5",
    "input": {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "event": [
          "2027-01"
        ],
        "repeat": {
          "when": [
            "PCV"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "code": "d",
            "system": "http://unitsofmeasure.org"
          },
          "extension": [
            {
              "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
              "valueCode": "event-source-day"
            },
            {
              "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-min",
              "valueInteger": 30
            },
            {
              "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-max",
              "valueInteger": 60
            }
          ]
        }
      }
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "event": [
                  "2027-01"
                ],
                "repeat": {
                  "when": [
                    "PCV"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "code": "d",
                    "system": "http://unitsofmeasure.org"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    },
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-min",
                      "valueInteger": 30
                    },
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-max",
                      "valueInteger": 60
                    }
                  ]
                }
              }
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "complete due/detail/supply",
        "options": {
          "orderedAt": "2027-01-30T08:00:00Z",
          "from": "2027-01-31T08:45:00Z",
          "timeZone": "UTC",
          "limit": 6
        },
        "supply": {
          "durationValue": 0.25,
          "durationUnit": "h"
        },
        "expectedTotal": "timing-required",
        "expectedDueError": "timing-required"
      }
    ]
  },
  {
    "id": "I03 omitted history retains the source day completion",
    "kind": "independent-r5",
    "input": [
      {
        "sequence": 1,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "when": [
              "PCM"
            ],
            "boundsDuration": {
              "value": 1,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            },
            "extension": [
              {
                "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                "valueCode": "event-source-day"
              }
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 0
              },
              {
                "url": "sequence",
                "valueInteger": 1
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              }
            ]
          }
        ]
      },
      {
        "sequence": 2,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 2,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 1
              },
              {
                "url": "sequence",
                "valueInteger": 2
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "step",
                "extension": [
                  {
                    "url": "start",
                    "extension": [
                      {
                        "url": "contextCode",
                        "valueCodeableConcept": {
                          "coding": [
                            {
                              "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                              "code": "previous-phase-next-day"
                            }
                          ]
                        }
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    ],
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "when": [
                    "PCM"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "system": "http://unitsofmeasure.org",
                    "code": "d"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        },
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                  "code": "previous-phase-next-day"
                }
              ]
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 2,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "source-day predecessor completion",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-02T00:00:00Z",
          "timeZone": "UTC",
          "limit": 4,
          "eventClock": {
            "CM": "08:00"
          },
          "mealOffsets": {
            "PCM": 60
          }
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        },
        "expectedDue": [
          "2027-01-02T09:00:00+00:00",
          "2027-01-03T08:00:00+00:00",
          "2027-01-04T08:00:00+00:00",
          "2027-01-05T08:00:00+00:00"
        ],
        "expectedAmounts": [
          1,
          2,
          2,
          2
        ],
        "expectedTotal": 5
      }
    ]
  },
  {
    "id": "I03 empty history retains the same source day completion",
    "kind": "independent-r5",
    "input": [
      {
        "sequence": 1,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "when": [
              "PCM"
            ],
            "boundsDuration": {
              "value": 1,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            },
            "extension": [
              {
                "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                "valueCode": "event-source-day"
              }
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 0
              },
              {
                "url": "sequence",
                "valueInteger": 1
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              }
            ]
          }
        ]
      },
      {
        "sequence": 2,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 2,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 1
              },
              {
                "url": "sequence",
                "valueInteger": 2
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "step",
                "extension": [
                  {
                    "url": "start",
                    "extension": [
                      {
                        "url": "contextCode",
                        "valueCodeableConcept": {
                          "coding": [
                            {
                              "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                              "code": "previous-phase-next-day"
                            }
                          ]
                        }
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    ],
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "when": [
                    "PCM"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "system": "http://unitsofmeasure.org",
                    "code": "d"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        },
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                  "code": "previous-phase-next-day"
                }
              ]
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 2,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "source-day predecessor completion",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-02T00:00:00Z",
          "timeZone": "UTC",
          "limit": 4,
          "eventClock": {
            "CM": "08:00"
          },
          "mealOffsets": {
            "PCM": 60
          },
          "priorDoseTimes": []
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        },
        "expectedDue": [
          "2027-01-02T09:00:00+00:00",
          "2027-01-03T08:00:00+00:00",
          "2027-01-04T08:00:00+00:00",
          "2027-01-05T08:00:00+00:00"
        ],
        "expectedAmounts": [
          1,
          2,
          2,
          2
        ],
        "expectedTotal": 5
      }
    ]
  },
  {
    "id": "I04 moved prelude monday to thursday",
    "kind": "independent-r5",
    "input": [
      {
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ],
            "count": 2,
            "dayOfWeek": [
              "mon"
            ]
          }
        },
        "sequence": 1,
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 0
              },
              {
                "url": "sequence",
                "valueInteger": 1
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "course",
                "extension": [
                  {
                    "url": "modifierExtension",
                    "extension": [
                      {
                        "url": "urn:ezmedicationinput:StructureDefinition:medication-track-cycle",
                        "extension": [
                          {
                            "url": "interval",
                            "valueQuantity": {
                              "value": 31,
                              "unit": "d",
                              "code": "d",
                              "system": "http://unitsofmeasure.org"
                            }
                          },
                          {
                            "url": "sourceMember",
                            "valueInteger": 1
                          },
                          {
                            "url": "count",
                            "valueInteger": 2
                          }
                        ]
                      }
                    ]
                  }
                ]
              },
              {
                "url": "context",
                "valueString": "root624627-I04-moved-prelude-monday-to-thursday"
              }
            ]
          }
        ]
      },
      {
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 10,
              "unit": "tab"
            }
          }
        ],
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "12:00:00"
            ],
            "boundsDuration": {
              "value": 1,
              "unit": "d"
            }
          }
        },
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-parallel-component-phase-origin",
            "extension": [
              {
                "url": "sourceMember",
                "valueInteger": 1
              }
            ]
          },
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 1
              },
              {
                "url": "sequence",
                "valueInteger": 2
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "context",
                "valueString": "root624627-I04-moved-prelude-monday-to-thursday"
              }
            ]
          }
        ],
        "sequence": 2
      }
    ],
    "literalR6": {
      "modifierExtension": [
        {
          "url": "urn:ezmedicationinput:StructureDefinition:medication-track-cycle",
          "extension": [
            {
              "url": "interval",
              "valueQuantity": {
                "value": 31,
                "unit": "d",
                "code": "d",
                "system": "http://unitsofmeasure.org"
              }
            },
            {
              "url": "sourceMember",
              "valueInteger": 1
            },
            {
              "url": "count",
              "valueInteger": 2
            }
          ]
        }
      ],
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ],
                  "count": 2,
                  "dayOfWeek": [
                    "mon"
                  ]
                }
              }
            }
          ]
        },
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 10,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "12:00:00"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d"
                  }
                }
              },
              "modifierExtension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-parallel-component-phase-origin",
                  "extension": [
                    {
                      "url": "sourceMember",
                      "valueInteger": 1
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expectedTrack": {
      "members": [
        1
      ],
      "interval": {
        "value": 31,
        "unit": "d"
      },
      "count": 2
    },
    "expectedWeekdays": [
      "mon"
    ],
    "querySets": [
      {
        "kind": "moved independent prelude scheduling and supply",
        "options": {
          "orderedAt": "2027-01-04T00:00:00Z",
          "from": "2027-01-04T00:00:00Z",
          "timeZone": "UTC",
          "limit": 8
        },
        "supply": {
          "durationValue": 60,
          "durationUnit": "d"
        },
        "expectedDue": [
          "2027-01-04T08:00:00+00:00",
          "2027-01-11T08:00:00+00:00",
          "2027-01-11T12:00:00+00:00",
          "2027-02-15T12:00:00+00:00"
        ],
        "expectedAmounts": [
          1,
          1,
          10,
          10
        ],
        "expectedTotal": 22
      }
    ]
  },
  {
    "id": "I04 moved prelude sunday to monday",
    "kind": "independent-r5",
    "input": [
      {
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ],
            "count": 2,
            "dayOfWeek": [
              "mon"
            ]
          }
        },
        "sequence": 1,
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 0
              },
              {
                "url": "sequence",
                "valueInteger": 1
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "course",
                "extension": [
                  {
                    "url": "modifierExtension",
                    "extension": [
                      {
                        "url": "urn:ezmedicationinput:StructureDefinition:medication-track-cycle",
                        "extension": [
                          {
                            "url": "interval",
                            "valueQuantity": {
                              "value": 29,
                              "unit": "d",
                              "code": "d",
                              "system": "http://unitsofmeasure.org"
                            }
                          },
                          {
                            "url": "sourceMember",
                            "valueInteger": 1
                          },
                          {
                            "url": "count",
                            "valueInteger": 2
                          }
                        ]
                      }
                    ]
                  }
                ]
              },
              {
                "url": "context",
                "valueString": "root624627-I04-moved-prelude-sunday-to-monday"
              }
            ]
          }
        ]
      },
      {
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 10,
              "unit": "tab"
            }
          }
        ],
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "12:00:00"
            ],
            "boundsDuration": {
              "value": 1,
              "unit": "d"
            }
          }
        },
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-parallel-component-phase-origin",
            "extension": [
              {
                "url": "sourceMember",
                "valueInteger": 1
              }
            ]
          },
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 1
              },
              {
                "url": "sequence",
                "valueInteger": 2
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "context",
                "valueString": "root624627-I04-moved-prelude-sunday-to-monday"
              }
            ]
          }
        ],
        "sequence": 2
      }
    ],
    "literalR6": {
      "modifierExtension": [
        {
          "url": "urn:ezmedicationinput:StructureDefinition:medication-track-cycle",
          "extension": [
            {
              "url": "interval",
              "valueQuantity": {
                "value": 29,
                "unit": "d",
                "code": "d",
                "system": "http://unitsofmeasure.org"
              }
            },
            {
              "url": "sourceMember",
              "valueInteger": 1
            },
            {
              "url": "count",
              "valueInteger": 2
            }
          ]
        }
      ],
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ],
                  "count": 2,
                  "dayOfWeek": [
                    "mon"
                  ]
                }
              }
            }
          ]
        },
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 10,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "12:00:00"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d"
                  }
                }
              },
              "modifierExtension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-parallel-component-phase-origin",
                  "extension": [
                    {
                      "url": "sourceMember",
                      "valueInteger": 1
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expectedTrack": {
      "members": [
        1
      ],
      "interval": {
        "value": 29,
        "unit": "d"
      },
      "count": 2
    },
    "expectedWeekdays": [
      "mon"
    ],
    "querySets": [
      {
        "kind": "moved independent prelude scheduling and supply",
        "options": {
          "orderedAt": "2027-01-03T00:00:00Z",
          "from": "2027-01-03T00:00:00Z",
          "timeZone": "UTC",
          "limit": 8
        },
        "supply": {
          "durationValue": 60,
          "durationUnit": "d"
        },
        "expectedDue": [
          "2027-01-04T08:00:00+00:00",
          "2027-01-11T08:00:00+00:00",
          "2027-01-11T12:00:00+00:00",
          "2027-02-08T12:00:00+00:00"
        ],
        "expectedAmounts": [
          1,
          1,
          10,
          10
        ],
        "expectedTotal": 22
      }
    ]
  },
  {
    "id": "I04 moved prelude unfiltered count control",
    "kind": "independent-r5",
    "input": [
      {
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ],
            "count": 2
          }
        },
        "sequence": 1,
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 0
              },
              {
                "url": "sequence",
                "valueInteger": 1
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "course",
                "extension": [
                  {
                    "url": "modifierExtension",
                    "extension": [
                      {
                        "url": "urn:ezmedicationinput:StructureDefinition:medication-track-cycle",
                        "extension": [
                          {
                            "url": "interval",
                            "valueQuantity": {
                              "value": 31,
                              "unit": "d",
                              "code": "d",
                              "system": "http://unitsofmeasure.org"
                            }
                          },
                          {
                            "url": "sourceMember",
                            "valueInteger": 1
                          },
                          {
                            "url": "count",
                            "valueInteger": 2
                          }
                        ]
                      }
                    ]
                  }
                ]
              },
              {
                "url": "context",
                "valueString": "root624627-I04-moved-prelude-unfiltered-count-control"
              }
            ]
          }
        ]
      },
      {
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 10,
              "unit": "tab"
            }
          }
        ],
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "12:00:00"
            ],
            "boundsDuration": {
              "value": 1,
              "unit": "d"
            }
          }
        },
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-parallel-component-phase-origin",
            "extension": [
              {
                "url": "sourceMember",
                "valueInteger": 1
              }
            ]
          },
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 1
              },
              {
                "url": "sequence",
                "valueInteger": 2
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "context",
                "valueString": "root624627-I04-moved-prelude-unfiltered-count-control"
              }
            ]
          }
        ],
        "sequence": 2
      }
    ],
    "literalR6": {
      "modifierExtension": [
        {
          "url": "urn:ezmedicationinput:StructureDefinition:medication-track-cycle",
          "extension": [
            {
              "url": "interval",
              "valueQuantity": {
                "value": 31,
                "unit": "d",
                "code": "d",
                "system": "http://unitsofmeasure.org"
              }
            },
            {
              "url": "sourceMember",
              "valueInteger": 1
            },
            {
              "url": "count",
              "valueInteger": 2
            }
          ]
        }
      ],
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ],
                  "count": 2
                }
              }
            }
          ]
        },
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 10,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "12:00:00"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d"
                  }
                }
              },
              "modifierExtension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-parallel-component-phase-origin",
                  "extension": [
                    {
                      "url": "sourceMember",
                      "valueInteger": 1
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expectedTrack": {
      "members": [
        1
      ],
      "interval": {
        "value": 31,
        "unit": "d"
      },
      "count": 2
    },
    "expectedWeekdays": null,
    "querySets": [
      {
        "kind": "moved independent prelude scheduling and supply",
        "options": {
          "orderedAt": "2027-01-04T00:00:00Z",
          "from": "2027-01-04T00:00:00Z",
          "timeZone": "UTC",
          "limit": 8
        },
        "supply": {
          "durationValue": 60,
          "durationUnit": "d"
        },
        "expectedDue": [
          "2027-01-04T08:00:00+00:00",
          "2027-01-05T08:00:00+00:00",
          "2027-01-05T12:00:00+00:00",
          "2027-02-05T12:00:00+00:00"
        ],
        "expectedAmounts": [
          1,
          1,
          10,
          10
        ],
        "expectedTotal": 22
      }
    ]
  },
  {
    "id": "B01 daily year course retains its first requested dose",
    "kind": "independent-r5",
    "input": [
      {
        "sequence": 1,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "boundsDuration": {
              "value": 365,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            },
            "extension": [
              {
                "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                "valueCode": "event-source-day"
              }
            ],
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 0
              },
              {
                "url": "sequence",
                "valueInteger": 1
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              }
            ]
          }
        ]
      },
      {
        "sequence": 2,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 2,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 1
              },
              {
                "url": "sequence",
                "valueInteger": 2
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "step",
                "extension": [
                  {
                    "url": "start",
                    "extension": [
                      {
                        "url": "contextCode",
                        "valueCodeableConcept": {
                          "coding": [
                            {
                              "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                              "code": "previous-phase-next-day"
                            }
                          ]
                        }
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    ],
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "boundsDuration": {
                    "value": 365,
                    "unit": "d",
                    "system": "http://unitsofmeasure.org",
                    "code": "d"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ],
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        },
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                  "code": "previous-phase-next-day"
                }
              ]
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 2,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "source-day predecessor completion",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-02T00:00:00Z",
          "timeZone": "UTC",
          "limit": 1
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        },
        "expectedDue": [
          "2027-01-02T08:00:00+00:00"
        ],
        "expectedAmounts": [
          1
        ],
        "expectedTotal": 3
      }
    ]
  },
  {
    "id": "B01 weekly source allowance precedes the possible overhang",
    "kind": "independent-r5",
    "input": [
      {
        "sequence": 1,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "wk",
            "when": [
              "PCV"
            ],
            "boundsDuration": {
              "value": 2,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            },
            "extension": [
              {
                "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                "valueCode": "event-source-day"
              }
            ],
            "dayOfWeek": [
              "mon",
              "tue"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 0
              },
              {
                "url": "sequence",
                "valueInteger": 1
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              }
            ]
          }
        ]
      },
      {
        "sequence": 2,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 2,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 1
              },
              {
                "url": "sequence",
                "valueInteger": 2
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "step",
                "extension": [
                  {
                    "url": "start",
                    "extension": [
                      {
                        "url": "contextCode",
                        "valueCodeableConcept": {
                          "coding": [
                            {
                              "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                              "code": "previous-phase-next-day"
                            }
                          ]
                        }
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    ],
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "wk",
                  "when": [
                    "PCV"
                  ],
                  "boundsDuration": {
                    "value": 2,
                    "unit": "d",
                    "system": "http://unitsofmeasure.org",
                    "code": "d"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                      "valueCode": "event-source-day"
                    }
                  ],
                  "dayOfWeek": [
                    "mon",
                    "tue"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        },
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                  "code": "previous-phase-next-day"
                }
              ]
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 2,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "source-day predecessor completion",
        "options": {
          "orderedAt": "2027-01-04T00:00:00Z",
          "from": "2027-01-04T00:00:00Z",
          "timeZone": "UTC",
          "limit": 4,
          "eventClock": {
            "CV": "23:30"
          },
          "mealOffsets": {
            "PCV": 90
          }
        },
        "supply": {
          "durationValue": 4,
          "durationUnit": "d"
        },
        "expectedDue": [
          "2027-01-05T01:00:00+00:00",
          "2027-01-06T08:00:00+00:00",
          "2027-01-07T08:00:00+00:00",
          "2027-01-08T08:00:00+00:00"
        ],
        "expectedAmounts": [
          1,
          2,
          2,
          2
        ],
        "expectedTotal": 5
      }
    ]
  }
] as unknown as Root624627Fixture[];
describe("FULL624627 root completion and calendar ownership", () => {
  for (const fixture of root624627Fixtures) it.each(forms)(fixture.id + " in %s", form => {
    const input = form === "native" ? importCanonicalCourse(fresh(fixture.input))
      : form === "r5" ? fresh(fixture.input) : fresh(fixture.literalR6);
    const before = structuredClone(input), course = importCanonicalCourse(input), courseBefore = structuredClone(course);
    if (fixture.expectedTrack) {
      expect(course.trackCycles).toStrictEqual([{
        ...fixture.expectedTrack,
        interval: { ...fixture.expectedTrack.interval, code: "d", system: "http://unitsofmeasure.org" }
      }]);
      expect(course.stages[0].administrations[0].schedule?.recurrence?.dayOfWeek)
        .toEqual(fixture.expectedWeekdays ?? undefined);
      expect(course.stages[0].administrations[0].schedule?.recurrence?.count).toBe(2);
    }
    for (const query of fixture.querySets) {
      const options = structuredClone(query.options), optionsBefore = structuredClone(options);
      const supply = structuredClone(query.supply), supplyBefore = structuredClone(supply);
      if (query.expectedDueError) {
        expect(() => nextDueDoses(input, options))
          .toThrow(expect.objectContaining({ code: query.expectedDueError }));
        expect(() => Q901.nextDueDosesDetailed(input, options))
          .toThrow(expect.objectContaining({ code: query.expectedDueError }));
      } else {
        expect(nextDueDoses(input, options)).toEqual(query.expectedDue);
        expect(Q901.nextDueDosesDetailed(input, options).map(dose => ({
          time: dose.time, value: dose.administration.amounts?.[0].quantity.value,
          unit: dose.administration.amounts?.[0].quantity.unit
        }))).toEqual(query.expectedDue!.map((time, index) => ({
          time, value: query.expectedAmounts![index], unit: "tab"
        })));
      }
      const total = () => calculateTotalUnits({ dosage: input, ...options, ...supply });
      if (query.expectedTotal === "timing-required")
        expect(total).toThrow(expect.objectContaining({ code: "timing-required" }));
      else expect(total()).toMatchObject({ totalUnits: query.expectedTotal, unit: "tab" });
      expect(options).toStrictEqual(optionsBefore);
      expect(supply).toStrictEqual(supplyBefore);
    }
    expect(input).toStrictEqual(before);
    expect(course).toStrictEqual(courseBefore);
  });
});

import * as Review624627B02 from "../src/index";

describe("FULL624627 exact configured persistence finding identity", () => {
  for (const configured of [true, false]) it(
    "keeps complete persistence wording with " + (configured ? "the exact configured finding" : "the stock finding"),
    () => {
      const source = "Take 1 tablet daily only when rash persists or itching persists";
      const coding = { system: "urn:clinic:findings", code: "persistent-rash", display: "Clinic persistent rash" };
      const options = configured ? { prnReasonMap: { "rash persists": { text: "rash persists", coding } } } : undefined;
      const parsed = Review624627B02.parseSig(source, options);
      const inputs = [
        parsed.meta.canonical.course!,
        JSON.parse(JSON.stringify(Review624627B02.toFhirR5Dosages(parsed.fhir, parsed.course))),
        JSON.parse(JSON.stringify(parsed.fhirNext))
      ];
      const original = structuredClone({ parsed, inputs, options });
      const expected = configured ? coding : {
        system: "http://snomed.info/sct", code: "271807003", display: "Eruption of skin"
      };
      for (const input of inputs) {
        const course = Review624627B02.importCanonicalCourse(input);
        const before = structuredClone(course);
        const predicate = course.stages[0].administrations[0].predicate;
        if (!predicate || predicate.kind !== "any") throw new Error("Expected the complete selected Boolean persistence guard");
        const first = predicate.conditions[0];
        if (first.kind !== "state") throw new Error("Expected the selected rash state");
        expect(first).toMatchObject({ name: "rash persists", text: "rash persists", expected: true });
        expect(first.wording).toMatchObject({ text: "rash persists", aspect: "persists", coding: expected });
        expect(first.wording?.codings?.map(value => ({ system: value.system, code: value.code })))
          .toStrictEqual([{ system: expected.system, code: expected.code }]);
        expect(first.wording?.components?.filter(value => value.role === "qualifier").map(value => value.coding?.code))
          .toContain("130965009");
        if (configured) expect(first.finding).toStrictEqual(coding);
        else expect(first.finding).toBeUndefined();
        for (const rash of [false, true]) for (const itching of [false, true])
          expect(Review624627B02.evaluateMedicationCondition(predicate, {
            "rash persists": rash, "itching persists": itching
          })).toBe(rash || itching);
        for (const locale of ["en", "th"]) for (const style of ["long", "short"] as const)
          Review624627B02.formatSig(input, style, { locale });
        expect(course).toStrictEqual(before);
      }
      expect({ parsed, inputs, options }).toStrictEqual(original);
    }
  );
});


describe("Scalar supply native-date key equivalence", () => {
  it("deduplicates configured BID submillisecond clock aliases in one day", () => {
    const dosage: FhirDosage = {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "code": {
          "coding": [
            {
              "system": "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
              "code": "BID"
            }
          ]
        },
        "repeat": {
          "frequency": 2,
          "period": 1,
          "periodUnit": FhirPeriodUnit.Day
        }
      }
    };
    const options = {
      ...{
        "from": "2027-01-01T00:00:00Z",
        "orderedAt": "2027-01-01T00:00:00Z",
        "timeZone": "UTC",
        "limit": 2,
        "frequencyDefaults": {
          "byCode": {
            "BID": [
              "08:00:00.0001",
              "08:00:00.0002"
            ]
          }
        }
      },
      dosage,
      durationValue: 1,
      durationUnit: "d" as const,
    };
    const before = structuredClone({ dosage, options });
    expect(calculateTotalUnits(options)).toStrictEqual({ totalUnits: 1, unit: "tab" });
    expect({ dosage, options }).toStrictEqual(before);
  });
});

describe("FULL625031 coordinated persistence finding identity", () => {
  for (const configured of [true, false]) it(
    "keeps shared persistence wording with " + (configured ? "the exact configured finding" : "the stock finding"),
    () => {
      const source = "Take 1 tablet daily only when rash or itching persists";
      const coding = { system: "urn:clinic:findings", code: "clinic-rash", display: "Clinic rash" };
      const options = configured ? { prnReasonMap: { rash: { text: "rash", coding } } } : undefined;
      const parsed = Review624627B02.parseSig(source, options);
      const inputs = [
        parsed.meta.canonical.course!,
        JSON.parse(JSON.stringify(Review624627B02.toFhirR5Dosages(parsed.fhir, parsed.course))),
        JSON.parse(JSON.stringify(parsed.fhirNext))
      ];
      const original = structuredClone({ parsed, inputs, options });
      const expected = configured ? coding : {
        system: "http://snomed.info/sct", code: "271807003", display: "Eruption of skin"
      };
      for (const input of inputs) {
        const course = Review624627B02.importCanonicalCourse(input);
        const before = structuredClone(course);
        const predicate = course.stages[0].administrations[0].predicate;
        if (!predicate || predicate.kind !== "any") throw new Error("Expected the complete selected Boolean persistence guard");
        const first = predicate.conditions[0];
        if (first.kind !== "state") throw new Error("Expected the selected rash state");
        expect(first).toMatchObject({ name: "rash persists", text: "rash", expected: true });
        expect(first.wording).toMatchObject({ text: "rash", aspect: "persists", coding: expected });
        expect(first.wording?.codings?.map(value => ({ system: value.system, code: value.code })))
          .toStrictEqual([{ system: expected.system, code: expected.code }]);
        expect(first.wording?.components?.filter(value => value.role === "qualifier").map(value => value.coding?.code))
          .toContain("130965009");
        expect(first.finding).toStrictEqual(expected);
        for (const rash of [false, true]) for (const itching of [false, true])
          expect(Review624627B02.evaluateMedicationCondition(predicate, {
            "rash persists": rash, "itching persists": itching
          })).toBe(rash || itching);
        for (const locale of ["en", "th"]) for (const style of ["long", "short"] as const)
          Review624627B02.formatSig(input, style, { locale });
        expect(course).toStrictEqual(before);
      }
      expect({ parsed, inputs, options }).toStrictEqual(original);
    }
  );
});

const root625031Occupancy = {
  "id": "O01 deferred finite count retains accepted two hour occupancy",
  "kind": "independent-r5",
  "input": [
    {
      "sequence": 1,
      "timing": {
        "repeat": {
          "frequency": 1,
          "period": 1,
          "periodUnit": "d",
          "when": [
            "PCV"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "system": "http://unitsofmeasure.org",
            "code": "d"
          },
          "extension": [
            {
              "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
              "valueCode": "event-source-day"
            }
          ],
          "count": 1,
          "duration": 2,
          "durationUnit": "h"
        },
        "event": [
          "2027-01-02"
        ]
      },
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "mg"
          }
        }
      ],
      "modifierExtension": [
        {
          "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
          "extension": [
            {
              "url": "rowIndex",
              "valueInteger": 0
            },
            {
              "url": "sequence",
              "valueInteger": 1
            },
            {
              "url": "stepCount",
              "valueInteger": 2
            },
            {
              "url": "countScope",
              "valueCode": "step"
            }
          ]
        }
      ],
      "maxDosePerPeriod": [
        {
          "numerator": {
            "value": 1,
            "unit": "mg"
          },
          "denominator": {
            "value": 1,
            "unit": "d"
          }
        }
      ]
    },
    {
      "sequence": 2,
      "timing": {
        "repeat": {
          "frequency": 1,
          "period": 1,
          "periodUnit": "d",
          "timeOfDay": [
            "01:30:00"
          ]
        }
      },
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 2,
            "unit": "mg"
          }
        }
      ],
      "modifierExtension": [
        {
          "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
          "extension": [
            {
              "url": "rowIndex",
              "valueInteger": 1
            },
            {
              "url": "sequence",
              "valueInteger": 2
            },
            {
              "url": "stepCount",
              "valueInteger": 2
            },
            {
              "url": "countScope",
              "valueCode": "step"
            },
            {
              "url": "step",
              "extension": [
                {
                  "url": "start",
                  "extension": [
                    {
                      "url": "contextCode",
                      "valueCodeableConcept": {
                        "coding": [
                          {
                            "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                            "code": "previous-phase-end"
                          }
                        ]
                      }
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    }
  ],
  "literalR6": {
    "step": [
      {
        "component": [
          {
            "timing": {
              "repeat": {
                "frequency": 1,
                "period": 1,
                "periodUnit": "d",
                "when": [
                  "PCV"
                ],
                "boundsDuration": {
                  "value": 1,
                  "unit": "d",
                  "system": "http://unitsofmeasure.org",
                  "code": "d"
                },
                "extension": [
                  {
                    "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                    "valueCode": "event-source-day"
                  }
                ],
                "count": 1,
                "duration": 2,
                "durationUnit": "h"
              },
              "event": [
                "2027-01-02"
              ]
            },
            "doseAndRate": [
              {
                "doseQuantity": {
                  "value": 1,
                  "unit": "mg"
                }
              }
            ],
            "safety": {
              "doseLimit": [
                {
                  "scope": "period",
                  "valueQuantity": {
                    "value": 1,
                    "unit": "mg"
                  },
                  "period": {
                    "value": 1,
                    "unit": "d"
                  }
                }
              ]
            }
          }
        ]
      },
      {
        "start": {
          "contextCode": {
            "coding": [
              {
                "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                "code": "previous-phase-end"
              }
            ]
          }
        },
        "component": [
          {
            "timing": {
              "repeat": {
                "frequency": 1,
                "period": 1,
                "periodUnit": "d",
                "timeOfDay": [
                  "01:30:00"
                ]
              }
            },
            "doseAndRate": [
              {
                "doseQuantity": {
                  "value": 2,
                  "unit": "mg"
                }
              }
            ]
          }
        ]
      }
    ]
  },
  "querySets": [
    {
      "kind": "source-day predecessor completion",
      "options": {
        "orderedAt": "2027-01-02T00:00:00Z",
        "from": "2027-01-02T00:00:00Z",
        "timeZone": "UTC",
        "limit": 4,
        "eventClock": {
          "CV": "23:30"
        },
        "mealOffsets": {
          "PCV": 60
        }
      },
      "supply": {
        "durationValue": 3,
        "durationUnit": "d"
      },
      "expectedDue": [
        "2027-01-03T00:30:00+00:00",
        "2027-01-04T01:30:00+00:00",
        "2027-01-05T01:30:00+00:00",
        "2027-01-06T01:30:00+00:00"
      ],
      "expectedAmounts": [
        1,
        2,
        2,
        2
      ],
      "expectedTotal": 3
    }
  ]
} as unknown as Root624627Fixture;

describe("FULL625031 deferred source-day occupancy", () => {
  it.each(forms)("keeps accepted occupancy beyond the start-search horizon in %s", form => {
    const fixture = root625031Occupancy;
    const input = form === "native" ? importCanonicalCourse(fresh(fixture.input))
      : form === "r5" ? fresh(fixture.input) : fresh(fixture.literalR6);
    const options = fresh(fixture.querySets[0].options), before = structuredClone({ input, options });
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.schedule?.recurrence).toMatchObject({ count: 1, occurrenceDuration: 2, occurrenceDurationUnit: "h" });
    expect(member.limits).toEqual(expect.arrayContaining([expect.objectContaining({
      scope: "period", amount: expect.objectContaining({ value: 1, unit: "mg" }),
      period: expect.objectContaining({ value: 1, unit: "d" })
    })]));
    expect(nextDueDoses(input, options)).toEqual(fixture.querySets[0].expectedDue);
    expect(Q901.nextDueDosesDetailed(input, options).map(dose => ({
      time: dose.time, value: dose.administration.amounts?.[0].quantity.value,
      unit: dose.administration.amounts?.[0].quantity.unit
    }))).toEqual(fixture.querySets[0].expectedDue!.map((time, index) => ({
      time, value: fixture.querySets[0].expectedAmounts![index], unit: "mg"
    })));
    expect(calculateTotalUnits({ dosage: input, ...options, ...fixture.querySets[0].supply }))
      .toMatchObject({ totalUnits: 3, unit: "mg" });
    expect({ input, options }).toStrictEqual(before);
  });

  it.each(["member", "stage"] as const)("retains the independently authored %s completion fence", owner => {
    const input = fresh(root625031Occupancy.literalR6) as Q901.FhirR6DosageInstruction;
    input.step![1].component[0].timing!.repeat!.frequency = 2;
    input.step![1].component[0].timing!.repeat!.timeOfDay = ["01:05:00", "01:30:00"];
    const fence = {
      contextCode: { coding: [{ system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" }] },
      offsetDuration: { value: 25.25, unit: "h", system: "http://unitsofmeasure.org", code: "h" }
    };
    if (owner === "stage") input.step![0].end = fence;
    else input.step![0].component[0].modifierExtension = [{
      url: "urn:ezmedicationinput:StructureDefinition:medication-parallel-component-phase-origin",
      extension: [{ url: "end", extension: [
        { url: "contextCode", valueCodeableConcept: fence.contextCode },
        { url: "offsetDuration", valueQuantity: fence.offsetDuration }
      ] }]
    }];
    const options = { ...fresh(root625031Occupancy.querySets[0].options), limit: 3 };
    const before = structuredClone({ input, options });
    const stage = importCanonicalCourse(input).stages[0];
    expect(owner === "stage" ? stage.end : stage.administrations[0].phaseEnd).toMatchObject({
      anchor: "treatment-start", displacement: { value: 25.25, unit: "h" }
    });
    expect(nextDueDoses(input, options)).toEqual([
      "2027-01-03T00:30:00+00:00", "2027-01-03T01:30:00+00:00", "2027-01-04T01:05:00+00:00"
    ]);
    expect({ input, options }).toStrictEqual(before);
  });
});

const root625031SharedOccupancy = {
  "id": "O01 deferred finite count retains accepted two hour occupancy",
  "kind": "independent-r5",
  "input": [
    {
      "sequence": 1,
      "timing": {
        "repeat": {
          "frequency": 1,
          "period": 1,
          "periodUnit": "d",
          "when": [
            "PCV"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "system": "http://unitsofmeasure.org",
            "code": "d"
          },
          "extension": [
            {
              "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
              "valueCode": "event-source-day"
            },
            {
              "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count",
              "extension": [
                {
                  "url": "groupId",
                  "valueString": "o01-source-day"
                },
                {
                  "url": "count",
                  "valueInteger": 1
                }
              ]
            }
          ],
          "count": 1,
          "duration": 2,
          "durationUnit": "h"
        },
        "event": [
          "2027-01-02"
        ]
      },
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "mg"
          }
        }
      ],
      "modifierExtension": [
        {
          "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
          "extension": [
            {
              "url": "rowIndex",
              "valueInteger": 0
            },
            {
              "url": "sequence",
              "valueInteger": 1
            },
            {
              "url": "stepCount",
              "valueInteger": 2
            },
            {
              "url": "countScope",
              "valueCode": "step"
            }
          ]
        }
      ],
      "maxDosePerPeriod": [
        {
          "numerator": {
            "value": 1,
            "unit": "mg"
          },
          "denominator": {
            "value": 1,
            "unit": "d"
          }
        }
      ]
    },
    {
      "sequence": 2,
      "timing": {
        "repeat": {
          "frequency": 1,
          "period": 1,
          "periodUnit": "d",
          "timeOfDay": [
            "01:30:00"
          ]
        }
      },
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 2,
            "unit": "mg"
          }
        }
      ],
      "modifierExtension": [
        {
          "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
          "extension": [
            {
              "url": "rowIndex",
              "valueInteger": 1
            },
            {
              "url": "sequence",
              "valueInteger": 2
            },
            {
              "url": "stepCount",
              "valueInteger": 2
            },
            {
              "url": "countScope",
              "valueCode": "step"
            },
            {
              "url": "step",
              "extension": [
                {
                  "url": "start",
                  "extension": [
                    {
                      "url": "contextCode",
                      "valueCodeableConcept": {
                        "coding": [
                          {
                            "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                            "code": "previous-phase-end"
                          }
                        ]
                      }
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    }
  ],
  "literalR6": {
    "step": [
      {
        "component": [
          {
            "timing": {
              "repeat": {
                "frequency": 1,
                "period": 1,
                "periodUnit": "d",
                "when": [
                  "PCV"
                ],
                "boundsDuration": {
                  "value": 1,
                  "unit": "d",
                  "system": "http://unitsofmeasure.org",
                  "code": "d"
                },
                "extension": [
                  {
                    "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                    "valueCode": "event-source-day"
                  },
                  {
                    "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-shared-count",
                    "extension": [
                      {
                        "url": "groupId",
                        "valueString": "o01-source-day"
                      },
                      {
                        "url": "count",
                        "valueInteger": 1
                      }
                    ]
                  }
                ],
                "count": 1,
                "duration": 2,
                "durationUnit": "h"
              },
              "event": [
                "2027-01-02"
              ]
            },
            "doseAndRate": [
              {
                "doseQuantity": {
                  "value": 1,
                  "unit": "mg"
                }
              }
            ],
            "safety": {
              "doseLimit": [
                {
                  "scope": "period",
                  "valueQuantity": {
                    "value": 1,
                    "unit": "mg"
                  },
                  "period": {
                    "value": 1,
                    "unit": "d"
                  }
                }
              ]
            }
          }
        ]
      },
      {
        "start": {
          "contextCode": {
            "coding": [
              {
                "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                "code": "previous-phase-end"
              }
            ]
          }
        },
        "component": [
          {
            "timing": {
              "repeat": {
                "frequency": 1,
                "period": 1,
                "periodUnit": "d",
                "timeOfDay": [
                  "01:30:00"
                ]
              }
            },
            "doseAndRate": [
              {
                "doseQuantity": {
                  "value": 2,
                  "unit": "mg"
                }
              }
            ]
          }
        ]
      }
    ]
  },
  "querySets": [
    {
      "kind": "source-day predecessor completion",
      "options": {
        "orderedAt": "2027-01-02T00:00:00Z",
        "from": "2027-01-02T00:00:00Z",
        "timeZone": "UTC",
        "limit": 4,
        "eventClock": {
          "CV": "23:30"
        },
        "mealOffsets": {
          "PCV": 60
        }
      },
      "supply": {
        "durationValue": 3,
        "durationUnit": "d"
      },
      "expectedDue": [
        "2027-01-03T00:30:00+00:00",
        "2027-01-04T01:30:00+00:00",
        "2027-01-05T01:30:00+00:00",
        "2027-01-06T01:30:00+00:00"
      ],
      "expectedAmounts": [
        1,
        2,
        2,
        2
      ],
      "expectedTotal": 3
    }
  ]
} as unknown as Root624627Fixture;

describe("FULL625031 singleton shared-count deferred source-day occupancy", () => {
  it.each(forms)("keeps a 01:30 successor outside accepted two-hour occupancy in %s", form => {
    const fixture = root625031SharedOccupancy;
    const input = form === "native" ? importCanonicalCourse(fresh(fixture.input))
      : form === "r5" ? fresh(fixture.input) : fresh(fixture.literalR6);
    const options = fresh(fixture.querySets[0].options), before = structuredClone({ input, options });
    const member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.schedule?.explicitEvents).toStrictEqual(["2027-01-02"]);
    expect(member.schedule?.recurrence).toMatchObject({
      count: 1, occurrenceDuration: 2, occurrenceDurationUnit: "h",
      courseLengthReference: "event-source-day", sharedCount: { groupId: "o01-source-day", count: 1 }
    });
    expect(member.limits).toEqual(expect.arrayContaining([expect.objectContaining({
      scope: "period", amount: expect.objectContaining({ value: 1, unit: "mg" }),
      period: expect.objectContaining({ value: 1, unit: "d" })
    })]));
    expect(nextDueDoses(input, options)).toEqual(fixture.querySets[0].expectedDue);
    expect(Q901.nextDueDosesDetailed(input, options).map(dose => ({
      time: dose.time, value: dose.administration.amounts?.[0].quantity.value,
      unit: dose.administration.amounts?.[0].quantity.unit
    }))).toEqual(fixture.querySets[0].expectedDue!.map((time, index) => ({
      time, value: fixture.querySets[0].expectedAmounts![index], unit: "mg"
    })));
    expect(calculateTotalUnits({ dosage: input, ...options, ...fixture.querySets[0].supply }))
      .toStrictEqual(form === "r6" ? {
        totalUnits: 3, unit: "mg", quantityKind: "maximum",
        explanation: "Maximum possible supply: the course retains declared maximum-dose limits."
      } : { totalUnits: 3, unit: "mg", quantityKind: "scheduled" });
    expect({ input, options }).toStrictEqual(before);
  });
});


const root625429IndependentClock = {
  "id": "B12 distinct breakfast range preserves the independent 08:00 clock",
  "kind": "independent-r5",
  "input": {
    "doseAndRate": [
      {
        "doseQuantity": {
          "value": 1,
          "unit": "tab"
        }
      }
    ],
    "timing": {
      "repeat": {
        "when": [
          "PCM"
        ],
        "boundsDuration": {
          "value": 1,
          "unit": "d",
          "code": "d",
          "system": "http://unitsofmeasure.org"
        },
        "extension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
            "valueCode": "event-source-day"
          },
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-min",
            "valueInteger": 30
          },
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-max",
            "valueInteger": 60
          }
        ],
        "timeOfDay": [
          "08:00:00"
        ]
      }
    }
  },
  "literalR6": {
    "step": [
      {
        "component": [
          {
            "doseAndRate": [
              {
                "doseQuantity": {
                  "value": 1,
                  "unit": "tab"
                }
              }
            ],
            "timing": {
              "repeat": {
                "when": [
                  "PCM"
                ],
                "boundsDuration": {
                  "value": 1,
                  "unit": "d",
                  "code": "d",
                  "system": "http://unitsofmeasure.org"
                },
                "extension": [
                  {
                    "url": "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
                    "valueCode": "event-source-day"
                  },
                  {
                    "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-min",
                    "valueInteger": 30
                  },
                  {
                    "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-max",
                    "valueInteger": 60
                  }
                ],
                "timeOfDay": [
                  "08:00:00"
                ]
              }
            }
          }
        ]
      }
    ]
  },
  "querySets": [
    {
      "kind": "complete due/detail/supply",
      "options": {
        "orderedAt": "2027-01-02T00:00:00Z",
        "from": "2027-01-02T00:00:00Z",
        "timeZone": "UTC",
        "limit": 6,
        "eventClock": {
          "CM": "06:00"
        }
      },
      "supply": {
        "durationValue": 3,
        "durationUnit": "d"
      }
    }
  ],
  "expectedDue": [
    "2027-01-02T08:00:00+00:00"
  ],
  "expectedTotal": "timing-required"
} as unknown as Root623865Fixture;
describe("FULL6254296665 distinct independent clock ownership", () => {
  it.each(forms)("B12 keeps 08:00 separate from the breakfast range in %s", form => {
    const fixture = root625429IndependentClock;
    const input = form === "native" ? importCanonicalCourse(fresh(fixture.input!))
      : form === "r5" ? fresh(fixture.input!) : fresh(fixture.literalR6!);
    const query = fixture.querySets[0], options = fresh(query.options);
    const before = structuredClone({ input, options });
    const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
    expect(recurrence).toMatchObject({
      anchors: ["PCM"], clocks: ["08:00:00"], offsetMin: 30, offsetMax: 60,
      courseLengthReference: "event-source-day"
    });
    expect(options.eventClock).toEqual({ CM: "06:00" });
    expect(nextDueDoses(input, options)).toEqual(["2027-01-02T08:00:00+00:00"]);
    expect(Q901.nextDueDosesDetailed(input, options).map(dose => ({
      time: dose.time, value: dose.administration.amounts?.[0].quantity.value,
      unit: dose.administration.amounts?.[0].quantity.unit
    }))).toEqual([{ time: "2027-01-02T08:00:00+00:00", value: 1, unit: "tab" }]);
    expect(() => calculateTotalUnits({ dosage: input, ...options, ...query.supply }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect({ input, options }).toStrictEqual(before);
  });
});
