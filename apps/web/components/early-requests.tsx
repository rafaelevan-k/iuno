"use client";

import { DASHBOARD_FIRST, earlyRequests } from "@/lib/api/early";
import { useHydrated } from "@/lib/use-hydrated";

/** Only in the HTML from the server. A page that is opened from another one asks by itself, right away. */
export const EarlyRequests = () => !useHydrated() && (
  // eslint-disable-next-line react/no-danger -- Fixed text: nothing in it comes from a user or from the API.
  <script dangerouslySetInnerHTML={{ __html: earlyRequests(DASHBOARD_FIRST) }} />
);
