interface SectionHeadingProps {
  eyebrow: string;
  title: string;
  meta?: string;
  id?: string;
}

export function SectionHeading({ eyebrow, title, meta, id }: SectionHeadingProps) {
  return (
    <div className="section-heading">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h2 id={id}>{title}</h2>
      </div>
      {meta ? <span className="section-heading__meta">{meta}</span> : null}
    </div>
  );
}
