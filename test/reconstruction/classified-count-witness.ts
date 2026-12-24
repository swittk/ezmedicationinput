import {boundedPort,deriveUnary,oneOf,literal,slot} from "../../src/composition/bounded";
import {is} from "../../src/composition/kernel";
import {occurrenceCount} from "../../src/composition/grammar/quantity/occurrence-count";
// This witness is only an integrally classified count. No administration,
// anatomical site, or default drug unit can be created by this fixture.
export const classified=boundedPort<{noun:true},number>("fixture.classified-count",{noun:oneOf(true)});
const witness=deriveUnary({id:"fixture.classified-occurrences",input:occurrenceCount,out:classified,
 requires:[is(slot(occurrenceCount,"precision"),"point"),is(slot(occurrenceCount,"countNoun"),true)],
 assign:{noun:literal(true)},selectedInputs:"left",realize:(_f,n)=>n.value.n});
export const countWitness={lexicalPorts:[],phraseRules:[witness]};
export const counted=[["2 times","en",2],["3 times","en",3],["2 ครั้ง","th",2]] as const;
export const notCounted=[["twice","en"],["2 x","en"],["2.5 times","en"],["0 times","en"],["2-3 times","en"],["2 tablets","en"]] as const;
