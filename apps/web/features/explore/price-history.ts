import type { PriceSnapshot } from "@iuno/contracts";
import { addMonths } from "@iuno/domain/goals";

/** How far back the chart goes, in months; null is everything. */
export const PRICE_RANGES = { "3": "3 bulan", "12": "1 tahun", "36": "3 tahun", all: "Semua" } as const;
export type PriceRange = keyof typeof PRICE_RANGES;

export const rangeStart = (range: PriceRange, today: string) => range === "all" ? undefined : addMonths(today, -Number(range));

export type PricePoint = { time: number; price: number; snapshot: PriceSnapshot };

/** From old to new in the units of today, so a split is no drop, with numbers that only place the marks: what is read comes from the snapshot itself. */
export const toPoints = (prices: readonly PriceSnapshot[]): PricePoint[] =>
  prices.map((snapshot) => ({ time: Date.parse(`${snapshot.date}T00:00:00Z`), price: Number(snapshot.adjustedUnitPrice), snapshot })).reverse();
