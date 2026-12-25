"use client";

import { useState } from "react";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { install, type InstallWay } from "@/lib/install";

const IOS_STEPS = [
  { title: <>Ketuk Bagikan <Icon name="share" className="inline size-5 align-text-bottom text-iuno-blue-soft" /></>, text: "Kalau tidak terlihat, buka dulu menu titik tiga di Safari." },
  { title: "Pilih Tambahkan ke Layar Utama", text: "Gulir daftarnya ke bawah. Di iPhone berbahasa Inggris namanya Add to Home Screen." },
  { title: "Ketuk Tambah", text: "Kalau ada pilihan untuk membukanya sebagai app web, biarkan menyala." },
];

export function InstallButton({ way }: { way: InstallWay }) {
  const [isAsking, setIsAsking] = useState(false);

  async function ask() {
    setIsAsking(true);
    try {
      if (await install()) toast.success("Iuno sedang dipasang", "Buka dari layar utama atau daftar aplikasi di perangkat ini.");
    } catch {
      toast.error("Iuno belum terpasang", "Coba pasang dari menu browsermu.");
    } finally {
      setIsAsking(false);
    }
  }

  if (way === "browser") return <Button variant="secondary" disabled={isAsking} onClick={() => void ask()}>Pasang</Button>;
  return (
    <Dialog>
      <DialogTrigger asChild><Button variant="secondary">Lihat caranya</Button></DialogTrigger>
      <DialogContent className="w-[min(460px,calc(100vw-28px))]">
        <DialogHeader>
          <DialogTitle>Pasang Iuno di iPhone atau iPad</DialogTitle>
          <DialogDescription>Ini hanya bisa dilakukan dari menu browsermu.</DialogDescription>
        </DialogHeader>
        <ol className="m-0 grid list-none gap-5 p-0">
          {IOS_STEPS.map(({ title, text }, index) => (
            <li key={index} className="grid grid-cols-[auto_1fr] gap-x-4">
              <span aria-hidden="true" className="grid size-8 place-items-center rounded-full bg-crater text-sm font-strong tabular-nums">{index + 1}</span>
              <div className="grid gap-0.5 pt-1"><p className="m-0 font-strong">{title}</p><p className="m-0 text-sm leading-relaxed text-muted-foreground">{text}</p></div>
            </li>
          ))}
        </ol>
        <p className="m-0 text-sm leading-relaxed text-muted-foreground">Saat pertama dibuka dari Layar Utama, kamu mungkin perlu masuk sekali lagi.</p>
      </DialogContent>
    </Dialog>
  );
}
