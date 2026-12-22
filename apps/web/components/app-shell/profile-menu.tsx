"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/icons";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { signOut } from "@/lib/auth/client";
import { describeAuthError } from "@/lib/auth/errors";
import { leaveFor } from "@/lib/auth/leave";
import { secondaryNavigation } from "@/lib/navigation";
import { useAccount } from "@/lib/queries/session";
import styles from "./app-shell.module.css";

/** Up to two letters: "Siti Nur Aini" becomes "SN". */
export function initialsOf(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0] ?? "").join("").toUpperCase();
}

export function ProfileMenu({ pathname, onNavigate }: { pathname: string; onNavigate?: (() => void) | undefined }) {
  const { data: account, isPending } = useAccount();
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = account?.name.trim() || account?.email;

  async function leave() {
    setLeaving(true);
    setError(null);
    try {
      await signOut();
      leaveFor("/login");
    } catch (failure) {
      setError(`Belum berhasil keluar. ${describeAuthError(failure)}`);
      setLeaving(false);
    }
  }

  return (
    <>
      <Menu>
        <MenuTrigger className={styles.profile} disabled={leaving}>
          <span className={styles.avatar} aria-hidden="true">{name ? initialsOf(name) : <Icon name="shield" />}</span>
          <span>
            <strong>{leaving ? "Keluar…" : name ?? "Akun"}</strong>
            <small>{account ? account.email : isPending ? "Memuat akun…" : "Akun belum dapat dimuat"}</small>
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
    </>
  );
}
