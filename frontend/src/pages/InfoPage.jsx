import { usePageTitle } from "@/lib/usePageTitle";
import { PAGES } from "@/lib/policies";

export default function InfoPage({ page }) {
  const { title, pageTitle, sections } = PAGES[page];
  usePageTitle(pageTitle || title.charAt(0) + title.slice(1).toLowerCase());
  return (
    <div className="px-[20px] md:px-[40px] pt-[40px] pb-[80px]" data-testid={`info-page-${page}`}>
      <div className="pb-[15px] mb-[40px]" style={{ borderBottom: "1px solid var(--ink)" }}>
        <h1 className="font-display" style={{ fontSize: "min(32px, 8.4vw)", lineHeight: 1.1 }}>{title}</h1>
      </div>
      <div className="max-w-[640px]">
        {sections.map(([heading, text]) => (
          <section key={heading} className="mb-[32px]">
            <h2 className="t-mono-sm mb-[10px]">{heading}</h2>
            <p className="t-body-copy">{text}</p>
          </section>
        ))}
      </div>
    </div>
  );
}
