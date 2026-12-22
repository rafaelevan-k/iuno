import { AppShell } from "@/components/app-shell/app-shell";
import { SessionGuard } from "@/components/session-guard";
import { QueryProvider } from "@/lib/queries/provider";

export default function ProductLayout({ children }: { children: React.ReactNode }) {
  return <QueryProvider><SessionGuard /><AppShell>{children}</AppShell></QueryProvider>;
}
