"use client";

import { NotificationTypeSchema, type NotificationSettings, type NotificationType, type PushSubscription, type ReplaceNotificationSettings } from "@iuno/contracts";
import { DEFAULT_QUIET_HOURS, PUSH_TEXTS } from "@iuno/domain/notifications";
import { useId, useRef, useState } from "react";
import { IconDisc } from "@/components/data/icon-disc";
import { DateTime } from "@/components/data/values";
import type { IconName } from "@/components/icons";
import { OnlineButton } from "@/components/online-button";
import { PageHeader } from "@/components/page-header";
import { ErrorState } from "@/components/states/page-states";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { InstallButton } from "@/features/install/install-button";
import { describeApiError } from "@/lib/api/errors";
import { IunoApiError } from "@/lib/api/client";
import { askPermission, findPushSupport, usePushPermission } from "@/lib/push";
import { useDevices, useNotificationSettings, useSaveNotificationSettings, useTurnOffDevice, useTurnOnDevice, type Devices } from "@/lib/queries/push";
import { useHydrated } from "@/lib/use-hydrated";
import { useIdempotencyKey } from "@/lib/use-idempotency-key";

const TYPES: Record<NotificationType, { name: string; about: string }> = {
  price_target: { name: "Target harga tercapai", about: "Harga yang kamu pantau mencapai targetmu." },
  stale_price: { name: "Harga perlu diperbarui", about: "Harga terakhir sudah terlalu lama, jadi nilainya bisa keliru." },
  review_due: { name: "Jadwal meninjau pantauan", about: "Tanggal tinjau yang kamu tulis di pantauan sudah tiba." },
  decision_review_due: { name: "Jadwal meninjau keputusan", about: "Keputusan yang kamu catat sudah waktunya dilihat lagi." },
};

const countOn = ({ push }: NotificationSettings) => Object.values(push).filter(Boolean).length;
const readable = (time: string) => time.replace(":", ".");

/** In one line, for the overview of the settings. */
export function describeNotifications(settings: NotificationSettings): string {
  const count = countOn(settings);
  if (count === 0) return "Semua jenis masih mati. Pengingat hanya muncul di dalam Iuno.";
  const { quietHours } = settings;
  return `${count} dari ${NotificationTypeSchema.options.length} jenis menyala, ${quietHours === null ? "tanpa jam tenang" : `jam tenang ${readable(quietHours.start)}-${readable(quietHours.end)} WIB`}.`;
}

/** Which reminders also reach the devices of the user, and when not. */
export function NotificationSettingsPage() {
  const settings = useNotificationSettings();
  const devices = useDevices();
  const heading = useRef<HTMLHeadingElement>(null);
  const failed = [settings, devices].filter(({ isError, data }) => isError && data === undefined);
  return (
    <div className="grid gap-10">
      <PageHeader back={{ href: "/settings", label: "Pengaturan" }} title="Notifikasi" about="Setiap pengingat selalu tercatat di Iuno. Di sini kamu memilih mana yang juga sampai ke perangkatmu." headingRef={heading} />
      <div className="grid max-w-[760px] gap-12">
        {failed[0]
          ? <ErrorState title="Pengaturan notifikasi belum dapat dimuat" description={describeApiError(failed[0].error)} retrying={failed.some(({ isFetching }) => isFetching)} onRetry={() => failed.forEach(({ refetch }) => void refetch())} />
          : <>
            <ThisDevice devices={devices.data} settings={settings.data} />
            {settings.data === undefined ? <Skeleton className="h-72 rounded-xl" /> : <Choices settings={settings.data} />}
            {devices.data && devices.data.others.length > 0 && <OtherDevices others={devices.data.others} onRemoved={() => heading.current?.focus()} />}
          </>}
      </div>
    </div>
  );
}

function Section({ title, about, children }: { title: string; about?: React.ReactNode; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid gap-5">
      <div className="grid gap-1.5">
        <h2 id={id} className="m-0 text-section font-strong tracking-title">{title}</h2>
        {about && <p className="m-0 max-w-[62ch] text-sm leading-relaxed text-muted-foreground">{about}</p>}
      </div>
      {children}
    </section>
  );
}

const isApple = () => "standalone" in navigator;

/** Why nothing can be turned on here, and what would help. */
function describeObstacle(publicKey: string | null, permission: NotificationPermission): { title: string; text: React.ReactNode; action?: React.ReactNode } | null {
  const support = findPushSupport();
  if (support === "install-first") {
    return { title: "Pasang Iuno dulu", text: "Di iPhone dan iPad, notifikasi hanya bisa dipakai setelah Iuno ada di Layar Utama. Pasang, buka dari sana, lalu kembali ke halaman ini.", action: <InstallButton way="ios" /> };
  }
  if (support === "unsupported") {
    return { title: "Browser ini belum mendukung notifikasi", text: isApple() ? "Perbarui iPhone atau iPad-mu ke iOS 16.4 atau yang lebih baru." : "Buka Iuno di Chrome, Edge, Firefox, atau Safari versi terbaru. Jendela privat juga sering tidak mendukungnya." };
  }
  if (publicKey === null) {
    return { title: "Server belum siap mengirim", text: <>Kunci pengirimnya belum dibuat. Jalankan <code className="rounded-sm bg-crater px-1.5 py-0.5">pnpm push:create-key</code> di komputer yang menyimpan Iuno, lalu nyalakan ulang servernya.</> };
  }
  if (permission === "denied") {
    return {
      title: "Izinnya diblokir di browser ini",
      text: isApple()
        ? "Buka Pengaturan di perangkatmu, pilih Notifikasi, lalu Iuno, dan nyalakan Izinkan Notifikasi. Setelah itu kembali ke halaman ini."
        : "Hanya kamu yang bisa membukanya lagi. Klik ikon di sebelah kiri alamat halaman ini, cari Notifikasi, lalu pilih Izinkan. Setelah itu kembali ke halaman ini.",
    };
  }
  return null;
}

function describeFailure(error: unknown): string {
  if (!(error instanceof IunoApiError)) return "Browser ini belum bisa memakai layanan notifikasinya. Muat ulang halaman ini, lalu coba lagi. Kalau tetap gagal, coba browser lain.";
  return error.code === "VALIDATION_ERROR" ? "Browser ini memakai layanan notifikasi yang belum didukung Iuno. Coba Chrome, Edge, Firefox, atau Safari." : describeApiError(error);
}

function DeviceCard({ icon, tone, title, children, action }: { icon: IconName; tone: "default" | "positive" | "warning"; title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-5 rounded-xl bg-card p-5 shadow-lit sm:px-7">
      <IconDisc icon={icon} tone={tone} />
      <div className="grid min-w-0 flex-[1_1_240px] gap-1">
        <h3 className="m-0 font-strong">{title}</h3>
        <div className="grid gap-2 text-sm leading-relaxed text-muted-foreground">{children}</div>
      </div>
      {action}
    </div>
  );
}

function ThisDevice({ devices, settings }: { devices: Devices | undefined; settings: NotificationSettings | undefined }) {
  const isHydrated = useHydrated();
  return (
    <Section title="Perangkat ini" about={`Di layar kunci hanya tampil kalimat umum, misalnya "${PUSH_TEXTS.price_target.title}". Nominal, harga, dan nama produk tidak pernah ikut.`}>
      {!isHydrated || devices === undefined ? <Skeleton className="h-24 rounded-xl" /> : <DeviceState devices={devices} settings={settings} />}
    </Section>
  );
}

function DeviceState({ devices: { publicKey, own }, settings }: { devices: Devices; settings: NotificationSettings | undefined }) {
  const permission = usePushPermission();
  const turnOn = useTurnOnDevice();
  const turnOff = useTurnOffDevice();
  const [isAsking, setIsAsking] = useState(false);
  const [wasIgnored, setWasIgnored] = useState(false);
  const obstacle = describeObstacle(publicKey, permission);

  async function activate() {
    if (isAsking || publicKey === null) return;
    setIsAsking(true);
    setWasIgnored(false);
    try {
      // First of all: Safari only asks right after the button was pressed.
      const answer = await askPermission();
      if (answer === "granted") {
        await turnOn.mutateAsync(publicKey);
        toast.success("Notifikasi aktif di perangkat ini");
      } else setWasIgnored(answer === "default");
    } catch (error) {
      toast.error("Notifikasi belum aktif", describeFailure(error));
    } finally {
      setIsAsking(false);
    }
  }
  function deactivate(id: string) {
    if (turnOff.isPending) return;
    turnOff.mutate({ id, isOwn: true }, {
      onSuccess: () => toast.success("Notifikasi dimatikan di perangkat ini"),
      onError: (error) => toast.error("Notifikasi masih aktif", describeApiError(error)),
    });
  }

  // Announced, because it can change while the user is in the settings of the
  // browser. The buttons are never disabled: that would take the focus away.
  return (
    <div role="status">
      {obstacle
        ? <DeviceCard icon="alert" tone="warning" title={obstacle.title} action={obstacle.action}><p className="m-0">{obstacle.text}</p></DeviceCard>
        : own !== null && permission === "granted"
          ? <DeviceCard icon="bell" tone="positive" title="Notifikasi aktif" action={<OnlineButton variant="secondary" aria-disabled={turnOff.isPending} onClick={() => deactivate(own.id)}>{turnOff.isPending ? "Mematikan…" : "Matikan di sini"}</OnlineButton>}>
            <p className="m-0">{settings && countOn(settings) === 0 ? "Belum ada jenis yang dipilih, jadi belum ada yang dikirim. Pilih di bawah." : own.lastSentAt === null ? "Belum ada yang dikirim ke sini." : <>Terakhir dikirimi <DateTime value={own.lastSentAt} />.</>}</p>
          </DeviceCard>
          : <DeviceCard icon="bell" tone="default" title="Notifikasi belum aktif di sini" action={<OnlineButton aria-disabled={isAsking} onClick={() => void activate()}>{isAsking ? "Mengaktifkan…" : "Aktifkan di sini"}</OnlineButton>}>
            <p className="m-0">{wasIgnored ? "Browsermu belum mendapat jawaban soal izinnya. Tekan lagi, lalu pilih Izinkan." : "Browsermu akan meminta izin setelah kamu menekan tombolnya."}</p>
          </DeviceCard>}
    </div>
  );
}

function Choices({ settings }: { settings: NotificationSettings }) {
  const groupId = useId();
  const save = useSaveNotificationSettings();
  const keyFor = useIdempotencyKey();
  const { push, quietHours } = settings;
  // What is being saved is shown right away.
  const shown = save.isPending ? save.variables.input : { push, quietHours };

  function change(changes: Partial<ReplaceNotificationSettings>, onSaved?: () => void) {
    if (save.isPending) return;
    const input = { push, quietHours, ...changes };
    save.mutate({ settings, input, idempotencyKey: keyFor([settings.version, input]) }, {
      onSuccess: onSaved,
      onError: (error) => toast.error("Belum tersimpan", describeApiError(error)),
    });
  }

  return (
    <>
      <Section title="Yang dikirim" about="Berlaku untuk semua perangkatmu yang aktif. Semuanya mati sampai kamu menyalakannya.">
        <ul className="m-0 grid list-none gap-0 rounded-xl bg-card px-5 py-1 shadow-lit sm:px-7">
          {NotificationTypeSchema.options.map((type) => (
            <Choice key={type} id={`${groupId}-${type}`} name={TYPES[type].name} about={TYPES[type].about} isOn={shown.push[type]} onChange={(on) => change({ push: { ...push, [type]: on } })} />
          ))}
        </ul>
      </Section>
      <Section title="Jam tenang" about="Yang muncul di jam ini baru dikirim setelah jamnya selesai.">
        <div className="grid rounded-xl bg-card px-5 py-1 shadow-lit sm:px-7">
          <Choice as="div" id={`${groupId}-quiet`} name="Pakai jam tenang" about="Boleh melewati tengah malam." isOn={shown.quietHours !== null} onChange={(on) => change({ quietHours: on ? DEFAULT_QUIET_HOURS : null })} />
          {shown.quietHours && <QuietHoursForm saved={shown.quietHours} isSaving={save.isPending} onSave={(hours) => change({ quietHours: hours }, () => toast.success("Jam tenang tersimpan"))} />}
        </div>
      </Section>
    </>
  );
}

function Choice({ as: Row = "li", id, name, about, isOn, onChange }: { as?: "li" | "div"; id: string; name: string; about: string; isOn: boolean; onChange: (on: boolean) => void }) {
  return (
    <Row className="flex items-start justify-between gap-4 border-t border-border py-4 first:border-t-0">
      <div className="grid min-w-0 gap-1">
        <label htmlFor={id} className="cursor-pointer text-sm font-strong">{name}</label>
        <p id={`${id}-about`} className="m-0 text-sm leading-relaxed text-muted-foreground">{about}</p>
      </div>
      {/* Disabling it while it is saved would take the focus away. */}
      <Switch id={id} aria-describedby={`${id}-about`} checked={isOn} onCheckedChange={onChange} className="mt-0.5" />
    </Row>
  );
}

type Hours = NonNullable<NotificationSettings["quietHours"]>;

function QuietHoursForm({ saved, isSaving, onSave }: { saved: Hours; isSaving: boolean; onSave: (hours: Hours) => void }) {
  const [{ start, end }, setHours] = useState(saved);
  const [wasSent, setWasSent] = useState(false);
  const errors = { start: start === "" ? "Isi jam mulai." : undefined, end: end === "" ? "Isi jam selesai." : start === end ? "Jam selesai harus berbeda dari jam mulai." : undefined };
  const wrong = errors.start ? "start" : errors.end ? "end" : null;

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setWasSent(wrong !== null);
    if (wrong !== null) (event.currentTarget.elements.namedItem(wrong) as HTMLInputElement).focus();
    else if (start === saved.start && end === saved.end) toast.info("Jam tenang tidak berubah");
    else if (!isSaving) onSave({ start, end });
  }

  return (
    <form noValidate className="flex flex-wrap items-start gap-4 border-t border-border py-5" onSubmit={submit}>
      <Field label="Mulai (WIB)" error={wasSent ? errors.start : undefined} className="flex-[1_1_140px]">{(props) => <Input {...props} name="start" type="time" value={start} onChange={(event) => setHours({ start: event.target.value, end })} />}</Field>
      <Field label="Selesai (WIB)" error={wasSent ? errors.end : undefined} className="flex-[1_1_140px]">{(props) => <Input {...props} name="end" type="time" value={end} onChange={(event) => setHours({ start, end: event.target.value })} />}</Field>
      <OnlineButton type="submit" variant="secondary" className="mt-8 max-xs:mt-0 max-xs:w-full" aria-disabled={isSaving}>{isSaving ? "Menyimpan…" : "Simpan jam"}</OnlineButton>
    </form>
  );
}

/** The browser does not say which device it is on, but its push service tells its kind. */
function describeBrowser({ endpoint }: PushSubscription) {
  const { hostname } = new URL(endpoint);
  if (hostname.endsWith("mozilla.com")) return "Firefox";
  if (hostname.endsWith("apple.com")) return "Safari, iPhone, atau iPad";
  if (hostname.endsWith("windows.com")) return "Edge di Windows";
  return "Chrome atau browser Android";
}

function OtherDevices({ others, onRemoved }: { others: PushSubscription[]; onRemoved: () => void }) {
  const turnOff = useTurnOffDevice();
  /** This list can be gone by the time it is done, so nothing here depends on it. */
  async function remove({ id }: PushSubscription) {
    if (turnOff.isPending) return;
    try {
      await turnOff.mutateAsync({ id, isOwn: false });
      toast.success("Perangkat itu tidak dikirimi lagi");
      onRemoved();
    } catch (error) {
      toast.error("Perangkat itu masih dikirimi", describeApiError(error));
    }
  }
  return (
    <Section title="Perangkat lain" about="Matikan yang sudah tidak kamu pakai. Mengaktifkannya lagi hanya bisa dari perangkat itu sendiri.">
      <ul className="m-0 grid list-none gap-0 rounded-xl bg-card px-5 py-1 shadow-lit sm:px-7">
        {others.map((device) => (
          <li key={device.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-border py-4 first:border-t-0">
            <div className="grid min-w-0 gap-1 text-sm">
              <h3 className="m-0 text-sm font-strong">{describeBrowser(device)}</h3>
              <p className="m-0 leading-relaxed text-muted-foreground">Aktif sejak <DateTime value={device.createdAt} />{device.lastSentAt && <>, terakhir dikirimi <DateTime value={device.lastSentAt} /></>}.</p>
            </div>
            <OnlineButton variant="secondary" aria-label={`Matikan ${describeBrowser(device)}`} aria-disabled={turnOff.isPending} onClick={() => void remove(device)}>Matikan</OnlineButton>
          </li>
        ))}
      </ul>
    </Section>
  );
}
