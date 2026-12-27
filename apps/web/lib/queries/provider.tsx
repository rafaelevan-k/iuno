"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { createQueryClient } from "./client";
import { takeEarlyAnswers } from "./early";

export function QueryProvider({ children }: { children: React.ReactNode }) {
  // One per visit, so data never leaks between requests on the server.
  const [client] = useState(() => {
    const created = createQueryClient();
    takeEarlyAnswers(created);
    return created;
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
