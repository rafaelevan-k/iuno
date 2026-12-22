import { AppShell } from "@/components/app-shell/app-shell";
import { OnboardingGate } from "@/components/onboarding-gate";
import { SessionGuard } from "@/components/session-guard";
import { Toaster } from "@/components/ui/toast";
import { QueryProvider } from "@/lib/queries/provider";

export default function ProductLayout({ children }: { children: React.ReactNode }) {
  return <QueryProvider><SessionGuard /><OnboardingGate /><AppShell>{children}</AppShell><Toaster /></QueryProvider>;
}
