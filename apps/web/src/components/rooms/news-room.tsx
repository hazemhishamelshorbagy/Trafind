"use client";

import { useState } from "react";
import { useNews } from "@/hooks/use-office";
import { coinName, OFFICIAL_SOURCES, TRUST_TEXT } from "@/lib/team";
import type { News, TrustLevel } from "@/lib/types";
import { HeadlineList } from "./headline-list";
import { Choice, Loaded, Panel } from "./parts";

const PAGE = 30;
const LEVELS = Object.keys(TRUST_TEXT) as TrustLevel[];

function NewsDesk({ headlines }: News) {
  const [topic, setTopic] = useState("all");
  const [level, setLevel] = useState<TrustLevel | "all">("all");
  const [shown, setShown] = useState(PAGE);
  const coins = [...new Set(headlines.flatMap(({ symbols }) => symbols))].sort();
  // The chosen coin may leave the list when its last headline gets old.
  const current = ["all", "market", "official", ...coins].includes(topic) ? topic : "all";
  const matching = headlines.filter(({ symbols, source, trust }) => {
    if (level !== "all" && trust.level !== level) return false;
    if (current === "all") return true;
    if (current === "market") return symbols.length === 0;
    return current === "official" ? OFFICIAL_SOURCES.includes(source) : symbols.includes(current);
  });

  return (
    <>
      <div className="controls">
        <Choice
          label="About"
          value={current}
          onChange={(value) => {
            setTopic(value);
            setShown(PAGE);
          }}
          options={[
            { value: "all", label: "Everything" },
            { value: "market", label: "Whole market" },
            { value: "official", label: "US authorities" },
            ...coins.map((symbol) => ({ value: symbol, label: coinName(symbol) })),
          ]}
        />
        <Choice
          label="Evidence"
          value={level}
          onChange={(value) => {
            setLevel(value);
            setShown(PAGE);
          }}
          options={[
            { value: "all", label: "Any" },
            ...LEVELS.map((value) => ({ value, label: TRUST_TEXT[value].label })),
          ]}
        />
      </div>
      <Panel
        title="Headlines of the last three days"
        note="I read titles, not articles. The label shows how much evidence I found, not whether a story is true."
      >
        {matching.length === 0 ? (
          <p className="muted">No headlines here yet.</p>
        ) : (
          <HeadlineList headlines={matching.slice(0, shown)} />
        )}
        {matching.length > shown && (
          <button type="button" className="button" onClick={() => setShown(shown + PAGE)}>
            Show more
          </button>
        )}
      </Panel>
      <Panel title="What the labels mean">
        <dl className="terms">
          {LEVELS.map((value) => (
            <div key={value}>
              <dt>{TRUST_TEXT[value].label}</dt>
              <dd>{TRUST_TEXT[value].meaning}</dd>
            </div>
          ))}
        </dl>
      </Panel>
      <Panel title="Where I read">
        <p>
          Official releases from the Federal Reserve, the SEC and the CFTC, and news sites listed by{" "}
          <a href="https://www.gdeltproject.org/" target="_blank" rel="noopener noreferrer">
            the GDELT Project
          </a>
          . I keep only titles and links. Headlines don&apos;t affect any trade.
        </p>
      </Panel>
    </>
  );
}

export function NewsRoom() {
  return <Loaded query={useNews()}>{(news) => <NewsDesk {...news} />}</Loaded>;
}
