import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** A password that can be read back before it is sent. */
export function PasswordInput({ id, ...props }: Omit<React.ComponentProps<typeof Input>, "type"> & { id: string }) {
  const [isVisible, setIsVisible] = useState(false);
  return (
    <div className="flex gap-2">
      <Input id={id} {...props} type={isVisible ? "text" : "password"} autoCapitalize="none" spellCheck={false} />
      <Button variant="ghost" className="shrink-0" aria-controls={id} aria-label={isVisible ? "Sembunyikan password" : "Lihat password"} onClick={() => setIsVisible(!isVisible)}>{isVisible ? "Sembunyikan" : "Lihat"}</Button>
    </div>
  );
}
