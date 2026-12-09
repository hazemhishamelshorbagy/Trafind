/**
 * What: The home page: the office floor, and the same team as a list.
 * Why: The list keeps every report readable on phones and for screen readers.
 */
"use client";

import Link from "next/link";
import { useTeamBriefings } from "@/hooks/use-office";
import { useWalkingChoice } from "@/hooks/use-walkers";
import { TEAM } from "@/lib/team";
import { MoodLabel } from "./mood-label";
import { OfficeScene } from "./office-scene";
import { RobotPortrait } from "./robot";

export function OfficeHome() {
  const briefings = useTeamBriefings();
  const [walking, setWalking] = useWalkingChoice();
  const needYou = TEAM.filter(({ id }) =>
    ["warning", "alert"].includes(briefings[id].mood),
  );

  return (
    <main>
      <h1 className="office-greeting">
        {needYou.length === 0
          ? "Your team is at work"
          : `${needYou.map(({ name }) => name).join(", ")} ${needYou.length === 1 ? "wants" : "want"} a word`}
      </h1>
      <div className="office-floor">
        <OfficeScene briefings={briefings} walking={walking} />
        <button type="button" className="button walking-choice" onClick={() => setWalking(!walking)}>
          {walking ? "Keep everyone seated" : "Let them walk around"}
        </button>
      </div>
      <ul className="team-list">
        {TEAM.map((member) => {
          const briefing = briefings[member.id];
          return (
            <li key={member.id}>
              <Link href={`/team/${member.id}`} className="team-card">
                <RobotPortrait id={member.id} color={member.color} mood={briefing.mood} size={52} />
                <span>
                  <strong>{member.name}</strong> <span className="muted">{member.role}</span>
                  <MoodLabel mood={briefing.mood} />
                  <span className="team-card-detail">{briefing.detail}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </main>
  );
}
