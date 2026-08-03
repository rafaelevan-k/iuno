import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Iuno · Investment decisions, made clearer",
    template: "%s · Iuno",
  },
  description:
    "Asisten keputusan investasi personal yang menghubungkan budget, tujuan, portofolio, dan risiko—dengan bukti yang dapat ditelusuri.",
  applicationName: "Iuno Investment Assistant",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Iuno",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
