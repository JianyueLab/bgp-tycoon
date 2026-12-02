import type { ReactNode } from "react";

/** A portal page: the site's own header band and its section links. */
export function Site<S extends string>({ name, tagline, theme, sections, section, onSection, children }: { name: string; tagline: string; theme: string; sections: readonly S[]; section: S; onSection: (s: S) => void; children: ReactNode }) {
  return (
    <article className={`site site-${theme}`} aria-label={name}>
      <header className="site-header">
        <strong>{name}</strong>
        <span>{tagline}</span>
      </header>
      <nav className="site-nav" aria-label={`${name} sections`}>
        {sections.map((s) => (
          <button key={s} type="button" className="link" aria-current={s === section ? "page" : undefined} onClick={() => onSection(s)}>
            {s}
          </button>
        ))}
      </nav>
      <div className="site-body">{children}</div>
    </article>
  );
}
