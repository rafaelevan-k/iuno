import { SessionGuard } from "@/components/session-guard";
import { Synchronizer } from "@/features/sync/synchronizer";
import { QueryProvider } from "@/lib/queries/provider";

export default function OnboardingLayout({ children }: { children: React.ReactNode }) {
  return <QueryProvider><SessionGuard /><Synchronizer />{children}</QueryProvider>;
}
