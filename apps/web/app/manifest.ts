import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Iuno Investment Assistant",
    short_name: "Iuno",
    description: "Ruang untuk berpikir jernih sebelum berinvestasi.",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#0f1328",
    theme_color: "#0f1328",
    lang: "id",
    orientation: "portrait-primary",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
    ],
  };
}
