import { describe, expect, it } from "vitest";
import { FhirPeriodUnit, calculateTotalUnits, type FhirDosage } from "../src";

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

import { importCanonicalCourse, nextDueDoses } from "../src";
import * as Q901 from "../src/index";
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const forms = ["native", "r5", "r6"] as const;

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
