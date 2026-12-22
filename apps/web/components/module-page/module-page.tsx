import Link from "next/link";
import { Icon, type IconName } from "@/components/icons";
import styles from "./module-page.module.css";

type Stat = { label: string; value: string; note?: string };
type Item = { title: string; description: string; meta: string; status?: string };

export type ModulePageProps = {
  eyebrow: string;
  title: string;
  description: string;
  icon: IconName;
  primaryAction: string;
  stats: Stat[];
  sectionTitle: string;
  items: Item[];
  asideTitle: string;
  asideCopy: string;
};

/** A placeholder: everything it shows is made up, so it says so. Its feature replaces it. */
export function ModulePage(props: ModulePageProps) {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <span className={styles.eyebrow}><Icon name={props.icon} />{props.eyebrow}</span>
          <h1>{props.title}</h1>
          <p>{props.description}</p>
        </div>
        <button type="button"><Icon name="plus" />{props.primaryAction}</button>
      </header>

      <p role="note" className="m-0 mb-6 rounded-md border border-warning/30 bg-warning/5 px-4 py-3 text-sm leading-relaxed"><strong>Contoh tampilan.</strong> Angka dan daftar di halaman ini bukan datamu, dan tombolnya belum berfungsi.</p>

      <section className={styles.stats}>
        {props.stats.map((stat) => <article key={stat.label}><span>{stat.label}</span><strong>{stat.value}</strong>{stat.note && <small>{stat.note}</small>}</article>)}
      </section>

      <div className={styles.contentGrid}>
        <section>
          <div className={styles.sectionHead}><h2>{props.sectionTitle}</h2><button type="button">Filter <Icon name="chevron" /></button></div>
          <div className={styles.itemList}>
            {props.items.map((item) => (
              <article key={item.title}>
                <span className={styles.itemMoon} aria-hidden="true" />
                <div><h3>{item.title}</h3><p>{item.description}</p><small>{item.meta}</small></div>
                {item.status && <span className={styles.status}>{item.status}</span>}
                <Icon name="chevron" />
              </article>
            ))}
          </div>
        </section>

        <aside>
          <Icon name="moon" />
          <span>Panduan Iuno</span>
          <h2>{props.asideTitle}</h2>
          <p>{props.asideCopy}</p>
          <Link href="/assistant">Tanyakan ke Assistant <Icon name="arrow" /></Link>
        </aside>
      </div>
    </div>
  );
}
