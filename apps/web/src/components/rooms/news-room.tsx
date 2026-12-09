"use client";

import { useState } from "react";
import { useNews } from "@/hooks/use-office";
import { coinName, OFFICIAL_SOURCES } from "@/lib/team";
import type { News } from "@/lib/types";
import { HeadlineList } from "./headline-list";
import { Choice, Loaded, Panel } from "./parts";

const PAGE = 30;

function NewsDesk({ headlines }: News) {
  const [topic, setTopic] = useState("all");
  const [shown, setShown] = useState(PAGE);
  const coins = [...new Set(headlines.flatMap(({ symbols }) => symbols))].sort();
  // The chosen coin may leave the list when its last headline gets old.
  const current = ["all", "market", "official", ...coins].includes(topic) ? topic : "all";
  const matching = headlines.filter(({ symbols, source }) => {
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
      </div>
      <Panel
        title="Headlines of the last three days"
        note="I sort them by the words in the title. I don't judge whether news is good, bad or true."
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
