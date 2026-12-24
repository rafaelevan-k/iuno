"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { changeAddress } from "@/lib/change-address";

const PORTFOLIO = "/portfolio";

/**
 * Opens the dialog of the portfolio page. On that page itself the open tab and
 * its filters stay, so that the new entry shows up in the list, and is for the
 * goal whose history is open.
 */
export function AddTransaction(props: Omit<React.ComponentProps<typeof Link>, "href" | "onClick">) {
  const isThere = usePathname() === PORTFOLIO;
  return (
    <Link
      {...props}
      href={`${PORTFOLIO}?add=transaction`}
      onClick={(event) => {
        if (!isThere || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        changeAddress((url) => url.searchParams.set("add", "transaction"));
      }}
    />
  );
}
