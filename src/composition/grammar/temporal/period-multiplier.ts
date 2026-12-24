import {boundedPort,oneOf} from "../../bounded";
import type {Source} from "../action/terms";
/** A selected source operator supplies the distance but owns no date or dose. */
const layout={unitStep:oneOf(false,true)};
type Multiplier={n:number;source:Source};
export const periodMultiplier=boundedPort<{unitStep:boolean},Multiplier>("time.period-multiplier",layout);
/** An optional original calendar locator, licensed only by a following
 * civil unit, weekday or position (including an entire series). */
export const civilPeriodMultiplier=boundedPort<{unitStep:boolean},Multiplier>("time.civil-period-multiplier",layout);
