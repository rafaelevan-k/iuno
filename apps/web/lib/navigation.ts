import type { IconName } from "@/components/icons";

export type NavigationItem = {
  label: string;
  href: string;
  icon: IconName;
  shortLabel?: string;
};

export const primaryNavigation: NavigationItem[] = [
  { label: "Ringkasan", shortLabel: "Beranda", href: "/dashboard", icon: "home" },
  { label: "Portofolio", href: "/portfolio", icon: "portfolio" },
  { label: "Jelajahi", href: "/explore", icon: "compass" },
  { label: "Iuno Assistant", shortLabel: "Assistant", href: "/assistant", icon: "spark" },
  { label: "Tujuan", href: "/goals", icon: "target" },
  { label: "Rekomendasi", href: "/recommendations", icon: "trend" },
  { label: "Jurnal & perilaku", shortLabel: "Jurnal", href: "/behavior", icon: "journal" },
];

export const secondaryNavigation: NavigationItem[] = [
  { label: "Pengaturan", href: "/settings", icon: "settings" },
  { label: "Kesehatan sistem", href: "/system-health", icon: "activity" },
];
