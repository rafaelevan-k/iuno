import { useQuery } from "@tanstack/react-query";
import { getSettings } from "@/lib/api/settings";

export const useSettings = () => useQuery({ queryKey: ["settings"], queryFn: getSettings });
