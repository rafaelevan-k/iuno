import { useQuery } from "@tanstack/react-query";
import { getInstruments } from "@/lib/api/instruments";

export const instrumentKeys = {
  all: ["instruments"] as const,
};

export const useInstruments = () => useQuery({ queryKey: instrumentKeys.all, queryFn: getInstruments });
