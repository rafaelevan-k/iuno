"use client";

import Link from "next/link";
import { Icon } from "@/components/icons";
import { UnsentDialog } from "@/components/unsent-dialog";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { useSignOut } from "@/lib/auth/use-sign-out";
import { secondaryNavigation } from "@/lib/navigation";
import { useAccount } from "@/lib/queries/session";
import styles from "./app-shell.module.css";

/** Up to two letters: "Siti Nur Aini" becomes "SN". */
export function initialsOf(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0] ?? "").join("").toUpperCase();
}

/** Breaks before the @, if it has to. */
function Email({ address }: { address: string }) {
  const at = address.lastIndexOf("@");
  return <>{address.slice(0, at)}<wbr />{address.slice(at)}</>;
}

export function ProfileMenu({ pathname, onNavigate }: { pathname: string; onNavigate?: (() => void) | undefined }) {
  const { data: account, isPending } = useAccount();
  const signingOut = useSignOut();
  const { leave, leaving, error } = signingOut;
  const name = account?.name.trim() || account?.email;

  return (
    <>
      <Menu>
        <MenuTrigger className={styles.profile} disabled={leaving}>
          <span className={styles.avatar} aria-hidden="true">{name ? initialsOf(name) : <Icon name="shield" />}</span>
          <span>
            <strong>{leaving ? "Keluar…" : name ?? "Akun"}</strong>
            <small>{account ? <Email address={account.email} /> : isPending ? "Memuat akun…" : "Akun belum dapat dimuat"}</small>
          </span>
          <Icon name="chevron" />
        </MenuTrigger>
        <MenuContent side="top" align="start">
          {secondaryNavigation.map(({ href, icon, label }) => (
            <MenuItem key={href} asChild>
              <Link href={href} onClick={onNavigate} aria-current={pathname === href ? "page" : undefined}><Icon name={icon} />{label}</Link>
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem onSelect={() => void leave()}><Icon name="arrow" />Keluar</MenuItem>
        </MenuContent>
      </Menu>
      {error !== null && <p role="alert" className="mx-2 mt-1 mb-0 text-xs leading-relaxed text-negative">{error}</p>}
      <UnsentDialog signingOut={signingOut} />
    </>
  );
}
