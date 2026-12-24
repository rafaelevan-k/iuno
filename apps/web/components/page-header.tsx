import Link from "next/link";
import { Icon } from "@/components/icons";

export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <Link href={href} className="inline-flex min-h-touch items-center gap-1.5 justify-self-start text-sm text-iuno-blue-soft underline-offset-4 hover:underline"><Icon name="chevron" className="size-4 rotate-180" />{children}</Link>;
}

type PageHeaderProps = {
  title: React.ReactNode;
  /** What the page is for, in a sentence or two. */
  about?: React.ReactNode;
  /** The page this one belongs to. */
  back?: { href: string; label: string };
  actions?: React.ReactNode;
  /** For moving the focus here once something on the page is gone. */
  headingRef?: React.Ref<HTMLHeadingElement>;
  /** More about what the page shows, below its name. */
  children?: React.ReactNode;
};

/** The top of every page: small, so that the content is what stands out. */
export function PageHeader({ title, about, back, actions, headingRef, children }: PageHeaderProps) {
  return (
    <header className="grid gap-2">
      {back && <BackLink href={back.href}>{back.label}</BackLink>}
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-5">
        <div className="grid min-w-0 flex-[1_1_320px] gap-2">
          <h1 ref={headingRef} tabIndex={headingRef ? -1 : undefined} className="m-0 text-page font-strong tracking-title text-balance wrap-anywhere outline-none">{title}</h1>
          {about && <p className="m-0 max-w-[68ch] text-sm text-muted-foreground wrap-anywhere">{about}</p>}
          {children}
        </div>
        {actions && <div className="flex flex-wrap gap-2 max-xs:w-full max-xs:*:flex-auto max-xs:*:px-3">{actions}</div>}
      </div>
    </header>
  );
}
