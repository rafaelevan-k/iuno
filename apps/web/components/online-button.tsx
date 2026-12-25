"use client";

import { Button, type ButtonProps } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { useIsConnected } from "@/lib/offline/connection";

export const NEEDS_CONNECTION = "Butuh koneksi";

/**
 * A button for what only the server can do. Without a connection it stays
 * where it is and can still be pressed, and then says why nothing happens.
 */
export function OnlineButton(props: ButtonProps) {
  if (useIsConnected()) return <Button {...props} />;
  return (
    <Button
      {...props}
      aria-disabled="true"
      title={NEEDS_CONNECTION}
      onClick={(event) => {
        // Also keeps a form from being sent, and a dialog from being opened.
        event.preventDefault();
        toast.info(NEEDS_CONNECTION, "Iuno belum bisa dihubungi, jadi ini belum bisa dilakukan. Coba lagi setelah tersambung.");
      }}
    />
  );
}
