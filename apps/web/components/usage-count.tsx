"use client";

import { useEffect } from "react";
import { countStart } from "@/lib/product-events";

/** Counts this visit. Shows nothing. */
export function UsageCount() {
  useEffect(countStart, []);
  return null;
}
