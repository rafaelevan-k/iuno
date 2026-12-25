import type { MetadataRoute } from "next";

const icon = (name: string, size: number, purpose: "any" | "maskable") => ({ src: `/icons/${name}.png`, sizes: `${size}x${size}`, type: "image/png", purpose });
const shortcutIcons = [icon("icon-192", 192, "any")];

export default function manifest(): MetadataRoute.Manifest {
  return {
    // Browsers recognize an installed Iuno by this, so it never changes.
    id: "/dashboard",
    name: "Iuno Investment Assistant",
    short_name: "Iuno",
    description: "Ruang untuk berpikir jernih sebelum berinvestasi.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#0f1328",
    theme_color: "#0f1328",
    lang: "id",
    categories: ["finance"],
    // Phones cut their own shape out of the maskable one, which has nothing in its corners to lose.
    icons: [icon("icon-192", 192, "any"), icon("icon-512", 512, "any"), icon("icon-maskable-512", 512, "maskable")],
    shortcuts: [
      { name: "Catat transaksi", url: "/portfolio?add=transaction", icons: shortcutIcons },
      { name: "Tanya Iuno Assistant", short_name: "Tanya Iuno", url: "/assistant", icons: shortcutIcons },
      { name: "Jurnal", url: "/behavior", icons: shortcutIcons },
    ],
    screenshots: [
      { src: "/screenshots/ringkasan.png", sizes: "780x1688", type: "image/png", form_factor: "narrow", label: "Ringkasan: nilai portofolio dan kemajuan tujuan" },
      { src: "/screenshots/portofolio.png", sizes: "780x1688", type: "image/png", form_factor: "narrow", label: "Portofolio: kepemilikan dan alokasi" },
      { src: "/screenshots/ringkasan-lebar.png", sizes: "1440x900", type: "image/png", form_factor: "wide", label: "Ringkasan di layar lebar" },
    ],
  };
}
