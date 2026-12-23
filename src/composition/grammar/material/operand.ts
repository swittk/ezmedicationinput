import {boundedPort,oneOf} from "../../bounded";
import type {LocalNominal} from "../action/terms";
export const substanceOperand=boundedPort<{warning:"implicit"|"explicit"},LocalNominal>("material.warning-substance",{warning:oneOf("implicit","explicit")});
