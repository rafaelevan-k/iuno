import type { Metadata } from "next";
import { Login } from "@/features/login/login";
import { safeNext } from "@/lib/auth/redirect";
import { QueryProvider } from "@/lib/queries/provider";

export const metadata: Metadata = { title: "Masuk", robots: { index: false } };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next, expired, again, error } = await searchParams;
  return (
    <QueryProvider>
      <Login next={safeNext(next)} expired={expired === "1"} again={again === "1"} returnedError={typeof error === "string" ? error : undefined} />
    </QueryProvider>
  );
}
