"use client";

import { DateTime } from "@/components/data/values";
import { SkeletonText } from "@/components/ui/skeleton";
import { IunoApiError } from "@/lib/api/client";
import { useServiceStatus } from "@/lib/queries/service";
import styles from "./app-shell.module.css";

/** Says only what was checked: whether the services answer, not how old the market data is. */
export function describeService({ isPending, error }: ReturnType<typeof useServiceStatus>): { state: "checking" | "up" | "down"; text: string } {
  if (isPending) return { state: "checking", text: "Memeriksa layanan…" };
  if (error === null) return { state: "up", text: "Layanan terhubung" };
  // Too many requests, for example: the API answered, but not to the question.
  if (error instanceof IunoApiError && error.status >= 400 && error.status < 500) return { state: "checking", text: "Status belum diketahui" };
  // Only the API itself sends a problem, so then it is the database that is missing.
  return { state: "down", text: error instanceof IunoApiError && error.problem ? "Database tidak tersambung" : "Layanan tidak tersambung" };
}

export function ServiceStatus() {
  const status = useServiceStatus();
  const { state, text } = describeService(status);
  const checkedAt = Math.max(status.dataUpdatedAt, status.errorUpdatedAt);
  return (
    <div className={styles.status} data-state={state}>
      <span><i aria-hidden="true" /> {text}</span>
      <small>{checkedAt > 0 ? <>Dicek <DateTime value={new Date(checkedAt).toISOString()} /></> : <SkeletonText like="Dicek 31 Des 2030, 00.00 WIB" />}</small>
    </div>
  );
}
