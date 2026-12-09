/**
 * What: Lists headlines with their source, time, link, and the evidence behind them.
 * Why: The news reader and the market analyst show them the same way.
 */
import { formatDateTime } from "@/lib/format";
import { coinName, TRUST_TEXT } from "@/lib/team";
import type { Headline } from "@/lib/types";

export function HeadlineList({ headlines }: { headlines: readonly Headline[] }) {
  return (
    <ul className="headlines">
      {headlines.map(({ title, url, source, publishedAt, symbols, copies, trust }) => (
        <li key={url}>
          <a href={url} target="_blank" rel="noopener noreferrer">
            {title}
          </a>
          <p className="muted">
            {source}
            {", "}
            {formatDateTime(publishedAt)}
            {". "}
            {symbols.length > 0 ? symbols.map(coinName).join(", ") : "Whole market"}
            {copies > 1 && `. On ${copies} sites`}
          </p>
          <p className="trust">
            <span className={`trust-label trust-${trust.level}`}>{TRUST_TEXT[trust.level].label}</span>{" "}
            {trust.reason}
          </p>
          {trust.supporters.length > 0 && (
            <details className="supporters">
              <summary>Compare with {trust.supporters.length === 1 ? "the other report" : `${trust.supporters.length} other reports`}</summary>
              <ul>
                {trust.supporters.map((other) => (
                  <li key={other.url}>
                    {other.source}:{" "}
                    <a href={other.url} target="_blank" rel="noopener noreferrer">
                      {other.title}
                    </a>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}
