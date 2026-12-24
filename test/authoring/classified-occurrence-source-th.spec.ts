import {it} from "vitest";
import {verifyClassifiedOccurrenceSource} from "./classified-occurrence-source";
it("certifies the complete TH extended grammar on its authentic classified-count source tapes",()=>verifyClassifiedOccurrenceSource("th"));
