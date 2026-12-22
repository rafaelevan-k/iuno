"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { isNewUser, useOnboarding } from "@/lib/queries/onboarding";

/**
 * Takes a new user to the onboarding. Whoever started it keeps access to every
 * page and sees `OnboardingReminder` instead. Shows nothing: a page does not
 * wait for this, and still opens when the answer does not come.
 */
export function OnboardingGate() {
  const router = useRouter();
  const { data } = useOnboarding();
  const isNew = data !== undefined && isNewUser(data);

  useEffect(() => { if (isNew) router.replace("/onboarding"); }, [isNew, router]);

  return null;
}
