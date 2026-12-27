"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Moon } from "@/components/data/moon";
import { Icon } from "@/components/icons";
import { Stars, useDayPart } from "@/components/sky";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
// The browser offers to install Iuno once, on whatever page is open by then.
import "@/lib/install";
import { bottomNavigation, primaryNavigation, type NavigationItem } from "@/lib/navigation";
import { AddTransaction } from "./add-transaction";
import { CommandPalette } from "./command-palette";
import { ConnectionNote } from "./connection-note";
import { DeletionNote } from "./deletion-note";
import { Notifications } from "./notifications";
import { ProfileMenu } from "./profile-menu";
import { ServiceStatus } from "./service-status";
import styles from "./app-shell.module.css";

const isActive = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

/** Every page, then the state of the services and the account: beside the page on wide screens, in a drawer on narrow ones. */
function Navigation({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  return (
    <>
      <nav className={`${styles.pages} slide-mark`} aria-label="Navigasi produk">
        {primaryNavigation.map(({ href, icon, label }) => (
          <Link key={href} href={href} onClick={onNavigate} aria-current={isActive(pathname, href) ? "page" : undefined}><Icon name={icon} />{label}</Link>
        ))}
      </nav>
      <div className={styles.account}>
        <ServiceStatus />
        <ProfileMenu pathname={pathname} onNavigate={onNavigate} />
      </div>
    </>
  );
}

function BottomLink({ item: { href, icon, label, shortLabel }, pathname }: { item: NavigationItem; pathname: string }) {
  return <Link href={href} aria-current={isActive(pathname, href) ? "page" : undefined}><Icon name={icon} />{shortLabel ?? label}</Link>;
}

/** The link that opened this page may have gone with the page before it. The focus then starts at the new page, not at the menu. */
function KeepFocus({ main, pathname }: { main: React.RefObject<HTMLElement | null>; pathname: string }) {
  const opened = useRef(pathname);
  useEffect(() => {
    if (opened.current === pathname) return;
    opened.current = pathname;
    if (document.activeElement === document.body) main.current?.focus({ preventScroll: true });
  }, [main, pathname]);
  return null;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const dayPart = useDayPart();
  const main = useRef<HTMLElement>(null);
  const [firstHalf, secondHalf] = [bottomNavigation.slice(0, 2), bottomNavigation.slice(2)];

  return (
    <div className={styles.shell} data-part={dayPart}>
      <a href="#main" className={styles.skip} onClick={(event) => { event.preventDefault(); main.current?.focus(); }}>Lewati ke isi halaman</a>
      <KeepFocus main={main} pathname={pathname} />
      <div className={styles.side}>
        <header className={styles.bar}>
          <Link className={styles.brand} href="/dashboard" aria-label="Iuno, ke Ringkasan"><Moon share={0.3} />Iuno</Link>
          <AddTransaction className={styles.add}><Icon name="plus" />Catat transaksi</AddTransaction>
          <CommandPalette>
            <button type="button" className={styles.find} aria-label="Cari" aria-keyshortcuts="Control+K Meta+K"><Icon name="search" /><span aria-hidden="true">Cari</span></button>
          </CommandPalette>
          <Notifications />
        </header>
        <aside className={styles.sidebar}><Navigation pathname={pathname} /></aside>
      </div>

      <main ref={main} id="main" tabIndex={-1} className={styles.main}>
        {/* The same sky as over the Dashboard, only fainter. */}
        <div aria-hidden="true" className={styles.sky}><Stars className="opacity-40!" /></div>
        <ConnectionNote className={styles.connection} />
        <DeletionNote pathname={pathname} className="relative z-30 mb-6 flex items-center gap-3 rounded-lg border border-warning/35 bg-popover px-4 py-3 text-sm" />
        {children}
      </main>

      <nav className={styles.bottom} aria-label="Navigasi mobile">
        {firstHalf.map((item) => <BottomLink key={item.href} item={item} pathname={pathname} />)}
        <AddTransaction className={styles.bottomAdd} aria-label="Catat transaksi"><Icon name="plus" /></AddTransaction>
        {secondHalf.map((item) => <BottomLink key={item.href} item={item} pathname={pathname} />)}
        <Drawer open={menuOpen} onOpenChange={setMenuOpen}>
          <DrawerTrigger data-elsewhere={!bottomNavigation.some(({ href }) => isActive(pathname, href)) || undefined}><Icon name="menu" />Menu</DrawerTrigger>
          <DrawerContent side="bottom" className={styles.drawer}>
            <DrawerTitle>Menu</DrawerTitle>
            <DrawerDescription className="sr-only">Halaman Iuno, status layanan, dan akunmu.</DrawerDescription>
            <Navigation pathname={pathname} onNavigate={() => setMenuOpen(false)} />
          </DrawerContent>
        </Drawer>
      </nav>
    </div>
  );
}
