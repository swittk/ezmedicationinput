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

  it("retains RangeError for an invalid zone in elapsed hourly supply", () => {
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
        "repeat": {
          "frequency": 1,
          "period": 1,
          "periodUnit": FhirPeriodUnit.Hour
        }
      }
    };
    const options = {
      ...{
        "from": "2027-01-01T00:00:00Z",
        "orderedAt": "2027-01-01T00:00:00Z",
        "timeZone": "Invalid/Zone",
        "limit": 2
      },
      dosage,
      durationValue: 2,
      durationUnit: "h" as const,
    };
    const before = structuredClone({ dosage, options });
    expect(() => calculateTotalUnits(options)).toThrow(RangeError);
    expect({ dosage, options }).toStrictEqual(before);
  });
});
