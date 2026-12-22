import { AppShell } from "@/components/app-shell/app-shell";
import { QueryProvider } from "@/lib/queries/provider";

export default function ProductLayout({ children }: { children: React.ReactNode }) {
  return <QueryProvider><AppShell>{children}</AppShell></QueryProvider>;
}
