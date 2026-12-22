import { PortfolioInstrumentListSchema } from "@iuno/contracts";
import { apiRequest } from "./client";

export const getInstruments = async () => (await apiRequest("/v1/instruments", PortfolioInstrumentListSchema)).items;
