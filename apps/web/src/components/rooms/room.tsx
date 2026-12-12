/**
 * What: One employee's room: their report, their tools, and their colleagues.
 * Why: All rooms share the same frame, so only the tools differ.
 */
"use client";

import Link from "next/link";
import { useTeamBriefings } from "@/hooks/use-office";
import { getTeamMember, TEAM, type TeamMemberId } from "@/lib/team";
import { MoodLabel } from "../office/mood-label";
import { RobotPortrait } from "../office/robot";
import { ArbitrageRoom } from "./arbitrage-room";
import { DataRoom } from "./data-room";
import { FinanceRoom } from "./finance-room";
import { LinaRoom } from "./lina-room";
import { MarketRoom } from "./market-room";
import { NewsRoom } from "./news-room";
import { ResearchRoom } from "./research-room";
import { RiskRoom } from "./risk-room";
import { SystemsRoom } from "./systems-room";
import { FuturesRoom, SpotRoom } from "./trading-room";

const ROOMS: Record<TeamMemberId, React.ComponentType> = {
  data: DataRoom,
  news: NewsRoom,
  markets: MarketRoom,
  research: ResearchRoom,
  trading: SpotRoom,
  futures: FuturesRoom,
  arbitrage: ArbitrageRoom,
  behaviour: LinaRoom,
  risk: RiskRoom,
  finance: FinanceRoom,
  systems: SystemsRoom,
};

export function Room({ id }: { id: TeamMemberId }) {
  const briefings = useTeamBriefings();
  const member = getTeamMember(id)!;
  const briefing = briefings[id];
  const Tools = ROOMS[id];

  return (
    <main className="room" style={{ "--member": member.color } as React.CSSProperties}>
      <nav className="colleagues" aria-label="Team">
        <Link href="/" className="colleague">
          ← Office
        </Link>
        {TEAM.map((other) => (
          <Link
            key={other.id}
            href={`/team/${other.id}`}
            className="colleague"
            aria-current={other.id === id ? "page" : undefined}
          >
            <RobotPortrait id={other.id} color={other.color} mood={briefings[other.id].mood} size={24} />
            {other.name}
            {other.market && <span className="muted"> {other.market}</span>}
          </Link>
        ))}
      </nav>
      <header className="room-header">
        <RobotPortrait id={id} color={member.color} mood={briefing.mood} size={112} />
        <div>
          <h1>
            {member.name} <span className="muted">{member.role}</span>
          </h1>
          <p className="muted">{member.duty}</p>
          <div className="speech" role="status">
            <MoodLabel mood={briefing.mood} />
            <p>{briefing.detail}</p>
          </div>
        </div>
      </header>
      <Tools />
    </main>
  );
}
