import { describe, expect, it } from "vitest";
import { parseSig, importCanonicalCourse, projectCanonicalCourse, formatSig,
  nextDueDoses, calculateTotalUnits } from "../src/index";
import { lexInput } from "../src/lexer/lex";
const capCases = [
  {
    "id": "I06-distributive-daily-cap",
    "source": "ไม่เกิน 4 เม็ด วัน ละ",
    "parseOptions": {
      "locale": "th"
    },
    "expected": {
      "kind": "cap",
      "canonical": "daily"
    }
  },
  {
    "id": "I06-per-day-cap-control",
    "source": "ไม่เกิน 4 เม็ด ต่อ วัน",
    "parseOptions": {
      "locale": "th"
    },
    "expected": {
      "kind": "cap",
      "canonical": "daily"
    }
  },
  {
    "id": "I06-every-day-cadence-control",
    "source": "รับประทาน 1 เม็ด ทุก วัน เวลา 08:00",
    "parseOptions": {
      "locale": "th"
    },
    "expected": {
      "kind": "cadence",
      "canonical": "daily"
    }
  },
  {
    "id": "I06-once-daily-longer-phrase-control",
    "source": "รับประทาน 1 เม็ด วัน ละ ครั้ง เวลา 08:00",
    "parseOptions": {
      "locale": "th"
    },
    "expected": {
      "kind": "cadence",
      "canonical": "daily"
    }
  }
] as const;
const roleCases: any[] = [
  {
    "id": "ordered-rate-qualified-display",
    "finding": "I10",
    "r5": [
      {
        "id": "ordered-rate-qualified-display",
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "extension": [
          {
            "url": "urn:clinic:retained-note",
            "valueString": "preserve ordered-rate-qualified-display"
          }
        ],
        "doseAndRate": [
          {
            "type": {
              "coding": [
                {
                  "system": "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                  "code": "ordered",
                  "display": "Ordered for the loading dose only",
                  "_display": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "th"
                          },
                          {
                            "url": "content",
                            "valueString": "อัตราที่สั่งสำหรับขนาดยาเริ่มต้นเท่านั้น"
                          }
                        ]
                      }
                    ]
                  }
                }
              ]
            },
            "rateQuantity": {
              "value": 2,
              "unit": "mg/h",
              "system": "http://unitsofmeasure.org",
              "code": "mg/h"
            }
          }
        ]
      }
    ],
    "r6": {
      "id": "ordered-rate-qualified-display-course",
      "step": [
        {
          "component": [
            {
              "id": "ordered-rate-qualified-display",
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "extension": [
                {
                  "url": "urn:clinic:retained-note",
                  "valueString": "preserve ordered-rate-qualified-display"
                }
              ],
              "doseAndRate": [
                {
                  "type": {
                    "coding": [
                      {
                        "system": "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                        "code": "ordered",
                        "display": "Ordered for the loading dose only",
                        "_display": {
                          "extension": [
                            {
                              "url": "http://hl7.org/fhir/StructureDefinition/translation",
                              "extension": [
                                {
                                  "url": "lang",
                                  "valueCode": "th"
                                },
                                {
                                  "url": "content",
                                  "valueString": "อัตราที่สั่งสำหรับขนาดยาเริ่มต้นเท่านั้น"
                                }
                              ]
                            }
                          ]
                        }
                      }
                    ]
                  },
                  "rateQuantity": {
                    "value": 2,
                    "unit": "mg/h",
                    "system": "http://unitsofmeasure.org",
                    "code": "mg/h"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "role",
      "code": "ordered",
      "amountKind": "rate",
      "display": "Ordered for the loading dose only",
      "thai": "อัตราที่สั่งสำหรับขนาดยาเริ่มต้นเท่านั้น",
      "qualified": true
    }
  },
  {
    "id": "ordered-dose-qualified-display",
    "finding": "I10",
    "r5": [
      {
        "id": "ordered-dose-qualified-display",
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "extension": [
          {
            "url": "urn:clinic:retained-note",
            "valueString": "preserve ordered-dose-qualified-display"
          }
        ],
        "doseAndRate": [
          {
            "type": {
              "coding": [
                {
                  "system": "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                  "code": "ordered",
                  "display": "Ordered with renal qualifier",
                  "_display": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "th"
                          },
                          {
                            "url": "content",
                            "valueString": "ขนาดยาที่สั่งพร้อมข้อกำหนดไต"
                          }
                        ]
                      }
                    ]
                  }
                }
              ]
            },
            "doseQuantity": {
              "value": 2,
              "unit": "mg",
              "system": "http://unitsofmeasure.org",
              "code": "mg"
            }
          }
        ]
      }
    ],
    "r6": {
      "id": "ordered-dose-qualified-display-course",
      "step": [
        {
          "component": [
            {
              "id": "ordered-dose-qualified-display",
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "extension": [
                {
                  "url": "urn:clinic:retained-note",
                  "valueString": "preserve ordered-dose-qualified-display"
                }
              ],
              "doseAndRate": [
                {
                  "type": {
                    "coding": [
                      {
                        "system": "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                        "code": "ordered",
                        "display": "Ordered with renal qualifier",
                        "_display": {
                          "extension": [
                            {
                              "url": "http://hl7.org/fhir/StructureDefinition/translation",
                              "extension": [
                                {
                                  "url": "lang",
                                  "valueCode": "th"
                                },
                                {
                                  "url": "content",
                                  "valueString": "ขนาดยาที่สั่งพร้อมข้อกำหนดไต"
                                }
                              ]
                            }
                          ]
                        }
                      }
                    ]
                  },
                  "doseQuantity": {
                    "value": 2,
                    "unit": "mg",
                    "system": "http://unitsofmeasure.org",
                    "code": "mg"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "role",
      "code": "ordered",
      "amountKind": "dose",
      "display": "Ordered with renal qualifier",
      "thai": "ขนาดยาที่สั่งพร้อมข้อกำหนดไต",
      "qualified": true
    }
  },
  {
    "id": "calculated-rate-qualified-display",
    "finding": "I10",
    "r5": [
      {
        "id": "calculated-rate-qualified-display",
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "extension": [
          {
            "url": "urn:clinic:retained-note",
            "valueString": "preserve calculated-rate-qualified-display"
          }
        ],
        "doseAndRate": [
          {
            "type": {
              "coding": [
                {
                  "system": "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                  "code": "calculated",
                  "display": "Calculated for the loading dose only",
                  "_display": {
                    "extension": [
                      {
                        "url": "http://hl7.org/fhir/StructureDefinition/translation",
                        "extension": [
                          {
                            "url": "lang",
                            "valueCode": "th"
                          },
                          {
                            "url": "content",
                            "valueString": "อัตราที่คำนวณสำหรับขนาดยาเริ่มต้นเท่านั้น"
                          }
                        ]
                      }
                    ]
                  }
                }
              ]
            },
            "rateQuantity": {
              "value": 2,
              "unit": "mg/h",
              "system": "http://unitsofmeasure.org",
              "code": "mg/h"
            }
          }
        ]
      }
    ],
    "r6": {
      "id": "calculated-rate-qualified-display-course",
      "step": [
        {
          "component": [
            {
              "id": "calculated-rate-qualified-display",
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "extension": [
                {
                  "url": "urn:clinic:retained-note",
                  "valueString": "preserve calculated-rate-qualified-display"
                }
              ],
              "doseAndRate": [
                {
                  "type": {
                    "coding": [
                      {
                        "system": "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                        "code": "calculated",
                        "display": "Calculated for the loading dose only",
                        "_display": {
                          "extension": [
                            {
                              "url": "http://hl7.org/fhir/StructureDefinition/translation",
                              "extension": [
                                {
                                  "url": "lang",
                                  "valueCode": "th"
                                },
                                {
                                  "url": "content",
                                  "valueString": "อัตราที่คำนวณสำหรับขนาดยาเริ่มต้นเท่านั้น"
                                }
                              ]
                            }
                          ]
                        }
                      }
                    ]
                  },
                  "rateQuantity": {
                    "value": 2,
                    "unit": "mg/h",
                    "system": "http://unitsofmeasure.org",
                    "code": "mg/h"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "role",
      "code": "calculated",
      "amountKind": "rate",
      "display": "Calculated for the loading dose only",
      "thai": "อัตราที่คำนวณสำหรับขนาดยาเริ่มต้นเท่านั้น",
      "qualified": true
    }
  },
  {
    "id": "ordered-rate-stock-display",
    "finding": "I10",
    "r5": [
      {
        "id": "ordered-rate-stock-display",
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d"
          }
        },
        "extension": [
          {
            "url": "urn:clinic:retained-note",
            "valueString": "preserve ordered-rate-stock-display"
          }
        ],
        "doseAndRate": [
          {
            "type": {
              "coding": [
                {
                  "system": "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                  "code": "ordered",
                  "display": "Ordered"
                }
              ]
            },
            "rateQuantity": {
              "value": 2,
              "unit": "mg/h",
              "system": "http://unitsofmeasure.org",
              "code": "mg/h"
            }
          }
        ]
      }
    ],
    "r6": {
      "id": "ordered-rate-stock-display-course",
      "step": [
        {
          "component": [
            {
              "id": "ordered-rate-stock-display",
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d"
                }
              },
              "extension": [
                {
                  "url": "urn:clinic:retained-note",
                  "valueString": "preserve ordered-rate-stock-display"
                }
              ],
              "doseAndRate": [
                {
                  "type": {
                    "coding": [
                      {
                        "system": "http://terminology.hl7.org/CodeSystem/dose-rate-type",
                        "code": "ordered",
                        "display": "Ordered"
                      }
                    ]
                  },
                  "rateQuantity": {
                    "value": 2,
                    "unit": "mg/h",
                    "system": "http://unitsofmeasure.org",
                    "code": "mg/h"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "expected": {
      "kind": "role",
      "code": "ordered",
      "amountKind": "rate",
      "display": "Ordered",
      "thai": null,
      "qualified": false
    }
  }
];
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2,
  eventClock: { CM: "08:00", CV: "18:00", HS: "22:00" } };
describe("FULL624627 current native denominator and supplied amount role", () => {
  for (const row of capCases) it(row.id, () => {
    const parsed = parseSig(row.source, row.parseOptions), parsedBefore = structuredClone(parsed);
    const token = lexInput(row.source, row.parseOptions).find(value => value.canonical === row.expected.canonical)!;
    expect(token).toBeDefined();
    expect(token.unitDenominator === true).toBe(row.expected.kind === "cap");
    expect(row.source.slice(token.sourceStart, token.sourceEnd)).toBe(token.original);
    for (const input of [parsed.meta.canonical.course, fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input), courseBefore = structuredClone(course);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      if (row.expected.kind === "cap") {
        expect(members[0].amounts).toBeUndefined();
        expect(members[0].schedule?.recurrence?.frequency).toBeUndefined();
        expect(members[0].limits).toMatchObject([{ scope: "period", amount: { value: 4, unit: "tab" }, period: { value: 1, unit: "d" } }]);
        expect(nextDueDoses(input, query)).toEqual([]);
        expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
          .toThrow("prescribed quantity per administration is missing");
      } else {
        expect(members[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d", clocks: ["08:00:00"] });
        expect(members[0].limits?.length ?? 0).toBe(0);
        expect(nextDueDoses(input, query)).toEqual(["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      }
      for (const locale of ["en", "th"] as const) for (const style of ["short", "long"] as const)
        expect(typeof formatSig(input, style, { locale })).toBe("string");
      expect(input).toStrictEqual(before); expect(course).toStrictEqual(courseBefore);
    }
    expect(parsed).toStrictEqual(parsedBefore);
  });
  for (const fixture of roleCases) it(fixture.finding + " " + fixture.id, () => {
    const savedFixture = structuredClone(fixture);
    for (const input of [fresh(fixture.r5), fresh(fixture.r6)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input), courseBefore = structuredClone(course);
      const amount = course.stages[0].administrations[0].amounts![0], expected = fixture.expected;
      expect(amount.role).toMatchObject(fixture.r5[0].doseAndRate[0].type);
      expect(expected.amountKind === "dose" ? amount.quantity : amount.rate)
        .toMatchObject({ value: 2, unit: expected.amountKind === "dose" ? "mg" : "mg/h" });
      for (const style of ["short", "long"] as const) {
        const en = formatSig(input, style, { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, style, { locale: "th", realizationMode: "normalized" });
        if (expected.qualified) {
          expect(en).toContain(expected.display); expect(th).toContain(expected.thai); expect(th).not.toContain(expected.display);
        } else {
          expect(en).toContain("Ordered rate:"); expect(en).not.toContain("Rate (Ordered)");
        }
      }
      expect(projectCanonicalCourse(course).fhirNext.step?.[0].component[0].doseAndRate?.[0].type)
        .toMatchObject(fixture.r5[0].doseAndRate[0].type);
      expect(input).toStrictEqual(before); expect(course).toStrictEqual(courseBefore);
    }
    expect(fixture).toStrictEqual(savedFixture);
  });
});
