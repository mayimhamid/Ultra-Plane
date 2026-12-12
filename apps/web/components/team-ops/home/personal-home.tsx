/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useMemo, useState } from "react";
import { orderBy } from "lodash-es";
import { observer } from "mobx-react";
import useSWR from "swr";
import { addDays, formatHm, formatMinutes, toDateKey } from "@plane/services";
import type { TWorkSession } from "@plane/types";
// hooks
import { useUser } from "@/hooks/store/user";
import { useWorkSessions } from "@/hooks/team-ops/use-workday";
import { dayReportService } from "@/hooks/team-ops/use-day-report";
// components
import { ContributionGraph } from "../workday/contribution-graph";
import { HomeMentions } from "./home-mentions";
import { MyTasks } from "./my-tasks";
import { ProfileCard } from "./profile-card";

type Props = { workspaceSlug: string };

const monthFormat = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" });
const dayFormat = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short" });

type Month = { key: string; label: string; sessions: TWorkSession[] };

const groupByMonth = (sessions: TWorkSession[]): Month[] => {
  const months = new Map<string, Month>();
  for (const session of sessions) {
    const date = new Date(session.finished_at);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    if (!months.has(key)) months.set(key, { key, label: monthFormat.format(date), sessions: [] });
    months.get(key)!.sessions.push(session);
  }
  return orderBy([...months.values()], (month) => month.key, "desc");
};

function MonthBlock({ month }: { month: Month }) {
  const [open, setOpen] = useState(false);
  const tasks = new Set(month.sessions.map((session) => session.issue)).size;
  const projects = new Set(month.sessions.map((session) => (session.work_item ?? "").split("-")[0])).size;
  const seconds = month.sessions.filter((s) => !s.is_parallel).reduce((sum, s) => sum + s.duration_seconds, 0);
  return (
    <li className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <h3 className="text-body-sm-medium text-primary">{month.label}</h3>
        <div className="h-px flex-1 bg-layer-1" />
      </div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-1 py-1 text-left hover:bg-layer-1"
      >
        <span className="text-body-md-medium text-primary">
          Finished {month.sessions.length} piece{month.sessions.length === 1 ? "" : "s"} of work on {tasks} task
          {tasks === 1 ? "" : "s"} in {projects} project{projects === 1 ? "" : "s"}
        </span>
        <span className="text-body-xs-regular text-tertiary">
          {formatHm(seconds)} {open ? "▲" : "▼"}
        </span>
      </button>
      {open ? (
        <ul className="flex flex-col gap-2 border-l border-subtle pl-4">
          {month.sessions.map((session) => (
            <li
              key={session.id}
              className="flex flex-col gap-0.5 rounded-lg border border-subtle bg-surface-1 px-4 py-3"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-body-sm-medium text-primary">
                  <span className="text-tertiary">{session.work_item}</span> {session.work_item_name}
                </p>
                <span className="text-caption-sm-regular text-tertiary">
                  {dayFormat.format(new Date(session.finished_at))} · {formatHm(session.duration_seconds)}
                  {session.is_parallel ? " · parallel" : ""}
                </span>
              </div>
              <p className="line-clamp-2 text-body-xs-regular text-secondary">{session.summary}</p>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** Home: one person's whole picture, in the shape of a contribution page. */
export const PersonalHome = observer(function PersonalHome({ workspaceSlug }: Props) {
  const { data: currentUser } = useUser();
  const today = toDateKey(new Date());
  const range = useMemo(() => ({ from: addDays(today, -89), to: today }), [today]);
  const {
    data: sessions,
    error: sessionsError,
    mutate: retrySessions,
  } = useWorkSessions(workspaceSlug, currentUser?.id, range.from, range.to, true);
  const { data: summary } = useSWR(
    currentUser?.id ? `TEAM_OPS_HOME_REPORT_${workspaceSlug}_${currentUser.id}_${range.from}_${range.to}_lite` : null,
    () => dayReportService.getSummary(workspaceSlug, { ...range, user: currentUser!.id, lite: "1" })
  );
  const person = summary?.people.find((item) => item.user.id === currentUser?.id);
  const months = useMemo(() => groupByMonth(sessions ?? []), [sessions]);
  const attention = (sessions ?? []).filter((session) => session.needs_attention).length;

  const stats: [string, string][] = [
    ["Pieces of work", person ? String(person.entry_count) : "—"],
    ["Tasks worked on", person ? String(person.task_count) : "—"],
    ["Hours", person ? formatMinutes(person.total_minutes) : "—"],
    ["Needed attention", sessions ? String(attention) : "—"],
  ];

  // As on a GitHub profile: who you are on the left, your work in the middle, what needs you on the right.
  return (
    <div className="mx-auto grid w-full max-w-[1400px] gap-6 p-6 lg:grid-cols-[17rem_minmax(0,1fr)] xl:grid-cols-[17rem_minmax(0,1fr)_20rem]">
      <aside className="lg:row-span-2 xl:row-span-1">
        {currentUser ? <ProfileCard workspaceSlug={workspaceSlug} user={currentUser} stats={stats} /> : null}
      </aside>

      <main className="flex min-w-0 flex-col gap-6">
        <ContributionGraph workspaceSlug={workspaceSlug} />

        <MyTasks workspaceSlug={workspaceSlug} />

        <section
          aria-label="Contribution activity"
          aria-busy={!sessions && !sessionsError}
          className="flex flex-col gap-4"
        >
          <h2 className="text-body-md-medium text-primary">Contribution activity</h2>
          {!sessions ? (
            sessionsError ? (
              <button
                type="button"
                className="self-start text-body-sm-medium text-accent-primary"
                onClick={() => void retrySessions()}
              >
                Could not load activity. Retry
              </button>
            ) : (
              <p className="text-body-sm-regular text-tertiary" role="status">
                Loading activity…
              </p>
            )
          ) : months.length === 0 ? (
            <p className="text-body-sm-regular text-tertiary">Nothing finished yet. Start a task in Workday.</p>
          ) : (
            <ol className="flex flex-col gap-5">
              {months.map((month) => (
                <MonthBlock key={month.key} month={month} />
              ))}
            </ol>
          )}
        </section>
      </main>

      <aside className="min-w-0 lg:col-start-2 xl:col-start-3 xl:row-start-1">
        <HomeMentions workspaceSlug={workspaceSlug} />
      </aside>
    </div>
  );
});
