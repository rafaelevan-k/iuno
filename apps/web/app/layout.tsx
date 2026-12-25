import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

/** Served by Iuno itself, so no visit is reported to a font service. Its license is next to it. */
const jakarta = localFont({ src: "./fonts/plus-jakarta-sans.woff2", weight: "200 800", variable: "--font-jakarta", display: "swap" });

export const metadata: Metadata = {
  title: {
    default: "Iuno, ruang untuk berpikir jernih",
    template: "%s | Iuno",
  },
  description:
    "Iuno memeriksa uang, tujuan, dan risikomu sebelum menyarankan apa pun, dan menunjukkan alasannya.",
  applicationName: "Iuno Investment Assistant",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Iuno",
  },
};

/** The bar of the browser takes the color of the page, which also lies under the notch and the home indicator. */
export const viewport: Viewport = { themeColor: "#0f1328", viewportFit: "cover" };

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" className={jakarta.variable}>
      <body>{children}</body>
    </html>
  );
}
