import {boundedPort,oneOf} from "../../bounded";
import type {Source} from "../action/terms";
/** A selected source operator supplies the distance but owns no date or dose. */
export const periodMultiplier=boundedPort<{unitStep:boolean}, {n:number;source:Source}>("time.period-multiplier",{unitStep:oneOf(false,true)});
