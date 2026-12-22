"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/icons";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { primaryNavigation } from "@/lib/navigation";
import { CommandPalette } from "./command-palette";
import { Notifications } from "./notifications";
import { ProfileMenu } from "./profile-menu";
import { ServiceStatus } from "./service-status";
import styles from "./app-shell.module.css";

const isActive = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

function Brand({ onNavigate }: { onNavigate?: (() => void) | undefined }) {
  return (
    <Link className={styles.brand} href="/dashboard" aria-label="Iuno dashboard" onClick={onNavigate}>
      <span className={styles.brandMoon} aria-hidden="true"><i /></span>
      <span><strong>Iuno</strong><small>Investment Assistant</small></span>
    </Link>
  );
}

/** Fixed beside the page on wide screens, inside a drawer on narrow ones. */
function Sidebar({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  return (
    <>
      <Brand onNavigate={onNavigate} />
      <nav className={styles.primaryNav} aria-label="Navigasi produk">
        {primaryNavigation.map(({ href, icon, label }) => {
          const active = isActive(pathname, href);
          return (
            <Link key={href} href={href} onClick={onNavigate} className={active ? styles.activeLink : undefined} aria-current={active ? "page" : undefined}>
              <Icon name={icon} />
              <span>{label}</span>
              {active && <i aria-hidden="true" />}
            </Link>
          );
        })}
      </nav>
      <div>
        <ServiceStatus />
        <ProfileMenu pathname={pathname} onNavigate={onNavigate} />
      </div>
    </>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar}><Sidebar pathname={pathname} /></aside>

      <div className={styles.workspace}>
        <header className={styles.topbar}>
          <Drawer open={menuOpen} onOpenChange={setMenuOpen}>
            <DrawerTrigger className={styles.menuButton} aria-label="Buka navigasi"><Icon name="menu" /></DrawerTrigger>
            <DrawerContent side="left" className={styles.drawer}>
              <DrawerTitle className="sr-only">Navigasi</DrawerTitle>
              <DrawerDescription className="sr-only">Halaman Iuno, status layanan, dan akunmu.</DrawerDescription>
              <Sidebar pathname={pathname} onNavigate={() => setMenuOpen(false)} />
            </DrawerContent>
          </Drawer>
          <div className={styles.mobileBrand}><Brand /></div>
          <div className={styles.topbarActions}>
            <CommandPalette><button type="button" aria-label="Cari" aria-keyshortcuts="Control+K Meta+K"><Icon name="search" /></button></CommandPalette>
            <Notifications />
            <Link className={styles.addButton} href="/portfolio?add=transaction"><Icon name="plus" /><span>Catat transaksi</span></Link>
          </div>
        </header>
        <main className={styles.main}>{children}</main>
      </div>

      <nav className={styles.bottomNav} aria-label="Navigasi mobile">
        {primaryNavigation.slice(0, 5).map(({ href, icon, label, shortLabel }) => {
          const active = isActive(pathname, href);
          return (
            <Link key={href} href={href} className={active ? styles.activeBottom : undefined} aria-current={active ? "page" : undefined}>
              <Icon name={icon} />
              <span>{shortLabel ?? label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
