import { SignInOptionsSchema } from "@iuno/contracts";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { apiRequest, IunoApiError } from "@/lib/api/client";
import { getAccount } from "@/lib/auth/account";
import { toApiError } from "@/lib/auth/errors";
import { usePageQuery } from "./use-page-query";

export const sessionKeys = {
  account: ["session", "account"] as const,
  options: ["session", "options"] as const,
};

/** For product pages: no session counts as an error, which the query client handles once for all queries. */
export const accountQuery = queryOptions({
  queryKey: sessionKeys.account,
  queryFn: async () => {
    const account = await getAccount().catch((error: unknown) => { throw toApiError(error); });
    if (account === null) throw new IunoApiError("AUTHENTICATION_REQUIRED", 401);
    return account;
  },
});
export const useAccount = () => usePageQuery(accountQuery);

export const useSignInOptions = () => useQuery({
  queryKey: sessionKeys.options,
  queryFn: () => apiRequest("/v1/sign-in-options", SignInOptionsSchema),
});
