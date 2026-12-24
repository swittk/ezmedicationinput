import {it} from "vitest";
import {verifyClassifiedOccurrenceSource} from "./classified-occurrence-source";
it("certifies the complete EN extended grammar on its authentic classified-count source tapes",()=>verifyClassifiedOccurrenceSource("en"));
