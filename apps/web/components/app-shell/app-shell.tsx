"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/icons";
import { primaryNavigation, secondaryNavigation } from "@/lib/navigation";
import { SignOutButton } from "./sign-out-button";
import styles from "./app-shell.module.css";

function Brand() {
  return (
    <Link className={styles.brand} href="/dashboard" aria-label="Iuno dashboard">
      <span className={styles.brandMoon} aria-hidden="true"><i /></span>
      <span><strong>Iuno</strong><small>Investment Assistant</small></span>
    </Link>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  const nav = (items: typeof primaryNavigation) => items.map((item) => {
    const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
    return (
      <Link key={item.href} href={item.href} onClick={() => setMenuOpen(false)} className={active ? styles.activeLink : undefined} aria-current={active ? "page" : undefined}>
        <Icon name={item.icon} />
        <span>{item.label}</span>
        {active && <i aria-hidden="true" />}
      </Link>
    );
  });

  return (
    <div className={styles.shell}>
      <aside className={`${styles.sidebar} ${menuOpen ? styles.sidebarOpen : ""}`}>
        <Brand />
        <button className={styles.closeMenu} type="button" onClick={() => setMenuOpen(false)} aria-label="Tutup navigasi">
          <Icon name="close" />
        </button>
        <nav className={styles.primaryNav} aria-label="Navigasi produk">{nav(primaryNavigation)}</nav>
        <div className={styles.sidebarFoot}>
          <nav aria-label="Navigasi pengaturan">{nav(secondaryNavigation)}</nav>
          <div className={styles.dataStatus}>
            <span><i /> Data tersinkron</span>
            <small>03 Agu · 18.10 WIB</small>
          </div>
          <button className={styles.profile} type="button">
            <span className={styles.avatar}>RK</span>
            <span><strong>Rafael</strong><small>Profil personal</small></span>
            <Icon name="chevron" />
          </button>
          <SignOutButton />
        </div>
      </aside>

      {menuOpen && <button className={styles.backdrop} onClick={() => setMenuOpen(false)} aria-label="Tutup navigasi" />}

      <div className={styles.workspace}>
        <header className={styles.topbar}>
          <button className={styles.menuButton} type="button" onClick={() => setMenuOpen(true)} aria-label="Buka navigasi" aria-expanded={menuOpen}>
            <Icon name="menu" />
          </button>
          <div className={styles.mobileBrand}><Brand /></div>
          <div className={styles.topbarActions}>
            <button type="button" aria-label="Cari"><Icon name="search" /></button>
            <button type="button" aria-label="Notifikasi" className={styles.notification}><Icon name="bell" /><i /></button>
            <Link className={styles.addButton} href="/portfolio?add=transaction"><Icon name="plus" /><span>Catat transaksi</span></Link>
          </div>
        </header>
        <main className={styles.main}>{children}</main>
      </div>

      <nav className={styles.bottomNav} aria-label="Navigasi mobile">
        {primaryNavigation.slice(0, 5).map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link key={item.href} href={item.href} className={active ? styles.activeBottom : undefined} aria-current={active ? "page" : undefined}>
              <Icon name={item.icon} />
              <span>{item.shortLabel ?? item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
