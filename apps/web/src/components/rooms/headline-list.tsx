/**
 * What: Lists headlines with their source, time, and a link to the article.
 * Why: The news reader and the market analyst show them the same way.
 */
import { formatDateTime } from "@/lib/format";
import { coinName, OFFICIAL_SOURCES } from "@/lib/team";
import type { Headline } from "@/lib/types";

export function HeadlineList({ headlines }: { headlines: readonly Headline[] }) {
  return (
    <ul className="headlines">
      {headlines.map(({ title, url, source, publishedAt, symbols, copies }) => (
        <li key={url}>
          <a href={url} target="_blank" rel="noopener noreferrer">
            {title}
          </a>
          <p className="muted">
            {OFFICIAL_SOURCES.includes(source) ? <strong>{source}, official</strong> : source}
            {", "}
            {formatDateTime(publishedAt)}
            {". "}
            {symbols.length > 0 ? symbols.map(coinName).join(", ") : "Whole market"}
            {copies > 1 && `. On ${copies} sites`}
          </p>
        </li>
      ))}
    </ul>
  );
}
