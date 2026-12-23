"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";
import type TimeChart from "./time-chart";

/** The chart library is large, and most pages do without it. */
export const LazyTimeChart = dynamic(() => import("./time-chart"), { ssr: false, loading: () => <Skeleton className="h-72 rounded-xl" /> }) as typeof TimeChart;
