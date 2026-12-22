import { SessionGuard } from "@/components/session-guard";
import { QueryProvider } from "@/lib/queries/provider";

export default function OnboardingLayout({ children }: { children: React.ReactNode }) {
  return <QueryProvider><SessionGuard />{children}</QueryProvider>;
}
