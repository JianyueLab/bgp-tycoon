import type { ReactNode } from "react";
import { useT } from "../../i18n.tsx";

/** A portal page: the site's own header band and its section links (`label` names a section in the current locale). */
export function Site<S extends string>({
  name,
  tagline,
  theme,
  sections,
  label,
  section,
  onSection,
  children,
}: {
  name: string;
  tagline: string;
  theme: string;
  sections: readonly S[];
  label: (s: S) => string;
  section: S;
  onSection: (s: S) => void;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <article className={`site site-${theme}`} aria-label={name}>
      <header className="site-header">
        <strong>{name}</strong>
        <span>{tagline}</span>
      </header>
      <nav className="site-nav" aria-label={t("site.sections", { name })}>
        {sections.map((s) => (
          <button key={s} type="button" className="link" aria-current={s === section ? "page" : undefined} onClick={() => onSection(s)}>
            {label(s)}
          </button>
        ))}
      </nav>
      <div className="site-body">{children}</div>
    </article>
  );
}
