import { AppShell } from "@/components/app-shell/app-shell";
import { OnboardingGate } from "@/components/onboarding-gate";
import { ServiceWorkerConnection } from "@/components/service-worker";
import { SessionGuard } from "@/components/session-guard";
import { Toaster } from "@/components/ui/toast";
import { WatchedRequests } from "@/features/recommendations/watched-requests";
import { QueryProvider } from "@/lib/queries/provider";

export default function ProductLayout({ children }: { children: React.ReactNode }) {
  return <QueryProvider><SessionGuard /><OnboardingGate /><AppShell>{children}</AppShell><WatchedRequests /><ServiceWorkerConnection /><Toaster /></QueryProvider>;
}
