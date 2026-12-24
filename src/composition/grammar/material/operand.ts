import {boundedPort,oneOf} from "../../bounded";
import type {LocalNominal} from "../action/terms";
export const substanceOperand=boundedPort<{warning:"implicit"|"explicit"},LocalNominal>("material.warning-substance",{warning:oneOf("implicit","explicit")});

/** Form noun stated independently (cream, ointment...) or selected by a
 * physical measure. The formulation itself supplies neither dose nor route. */
export const pharmaceuticalForm=boundedPort<{},LocalNominal>("material.pharmaceutical-form",{});

/** An explicitly selected holding surface or vessel is not patient anatomy. */
export const holdingNoun=boundedPort<{},LocalNominal>("product.original-receptacle-noun",{});
