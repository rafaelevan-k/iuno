import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Iuno Investment Assistant",
    short_name: "Iuno",
    description: "Co-pilot keputusan investasi personal yang nominal-aware dan dapat ditelusuri.",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#050814",
    theme_color: "#050814",
    lang: "id",
    orientation: "portrait-primary",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
    ],
  };
}
