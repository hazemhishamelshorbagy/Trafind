import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Room } from "@/components/rooms/room";
import { getTeamMember, TEAM } from "@/lib/team";

// The layout already waits for the session, so this route cannot be instant.
export const instant = false;

export function generateStaticParams() {
  return TEAM.map(({ id }) => ({ member: id }));
}

export async function generateMetadata({
  params,
}: PageProps<"/team/[member]">): Promise<Metadata> {
  const member = getTeamMember((await params).member);
  return { title: member ? `${member.name}, ${member.role} | Trafind` : "Trafind" };
}

export default async function TeamMemberPage({ params }: PageProps<"/team/[member]">) {
  const member = getTeamMember((await params).member);
  if (!member) {
    notFound();
  }
  return <Room id={member.id} />;
}
