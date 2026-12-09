import { MOOD_LABELS, type Mood } from "@/lib/team";

export function MoodLabel({ mood }: { mood: Mood }) {
  return <span className={`mood mood-${mood}`}>{MOOD_LABELS[mood]}</span>;
}
