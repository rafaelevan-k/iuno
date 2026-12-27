import type { IconName } from "@/components/icons";

export type NavigationItem = {
  label: string;
  href: string;
  icon: IconName;
  shortLabel?: string;
};

export const primaryNavigation: NavigationItem[] = [
  { label: "Ringkasan", href: "/dashboard", icon: "home" },
  { label: "Portofolio", href: "/portfolio", icon: "portfolio" },
  { label: "Jelajahi", href: "/explore", icon: "compass" },
  { label: "Iuno Assistant", shortLabel: "Assistant", href: "/assistant", icon: "spark" },
  { label: "Tujuan", href: "/goals", icon: "target" },
  { label: "Rekomendasi", href: "/recommendations", icon: "trend" },
  { label: "Jurnal & perilaku", shortLabel: "Jurnal", href: "/behavior", icon: "journal" },
];

/** Beside "Catat transaksi" and the menu at the bottom of small screens. */
export const bottomNavigation = ["/dashboard", "/portfolio", "/explore"].flatMap((page) => primaryNavigation.filter(({ href }) => href === page));

export const secondaryNavigation: NavigationItem[] = [
  { label: "Pengaturan", href: "/settings", icon: "settings" },
  { label: "Belajar istilah", href: "/learn", icon: "book" },
  { label: "Kesehatan sistem", href: "/system-health", icon: "activity" },
];
