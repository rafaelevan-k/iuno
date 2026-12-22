import { QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { createQueryClient } from "@/lib/queries/client";

/** Renders a page as the product layout does: with a data cache of its own, inside the main landmark unless the page has its own. */
export function renderPage(page: React.ReactElement, { landmark = true } = {}) {
  const queryClient = createQueryClient({ retryDelay: 0 });
  return { queryClient, ...render(<QueryClientProvider client={queryClient}>{landmark ? <main>{page}</main> : page}</QueryClientProvider>) };
}
