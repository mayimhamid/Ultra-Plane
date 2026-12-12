/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useCallback, useEffect, useRef } from "react";
import useSWR from "swr";
// plane imports
import { WorkdayService } from "@plane/services";
import type { TDayMode, TFinishWorkPayload, TTeamflowParams, TWorkPlace, TWorkdayState } from "@plane/types";

const workdayService = new WorkdayService();
// After the last notification came into view, how long to wait before they are marked read.
const SEEN_DELAY_MS = 400;

export const useWorkSessions = (
  workspaceSlug: string,
  userId: string | undefined,
  from: string,
  to: string,
  lite = false
) => {
  const rangeKey = userId ? `${workspaceSlug}_${userId}_${from}_${to}${lite ? "_lite" : ""}` : null;
  return useSWR(rangeKey && `TEAM_OPS_SESSIONS_${rangeKey}`, () =>
    workdayService.listSessions(workspaceSlug, { user: userId, from, to, ...(lite ? { lite: "1" as const } : {}) })
  );
};

/** Finished work and time per work item for a range of days, and the action that finishes work. */
export const useWorkday = (workspaceSlug: string, userId: string | undefined, from: string, to: string) => {
  const rangeKey = userId ? `${workspaceSlug}_${userId}_${from}_${to}` : null;
  const {
    data: sessions,
    isLoading: isSessionsLoading,
    mutate: mutateSessions,
  } = useWorkSessions(workspaceSlug, userId, from, to);
  const { data: tasks, mutate: mutateTasks } = useSWR(rangeKey && `TEAM_OPS_TASKS_${rangeKey}`, () =>
    workdayService.listTasks(workspaceSlug, { user: userId, from, to })
  );

  const finishWork = useCallback(
    async (payload: TFinishWorkPayload) => {
      const result = await workdayService.finishWork(workspaceSlug, payload);
      await Promise.all([mutateSessions(), mutateTasks()]);
      return result;
    },
    [workspaceSlug, mutateSessions, mutateTasks]
  );

  return { sessions, tasks, isLoading: isSessionsLoading, finishWork };
};

/** Hand-offs between teams, filtered on the server. */
export const useTeamflow = (workspaceSlug: string, params: TTeamflowParams) => {
  const key = `TEAM_OPS_TEAMFLOW_${workspaceSlug}_${JSON.stringify(params)}`;
  const { data, error, isLoading } = useSWR(key, () => workdayService.getTeamflow(workspaceSlug, params), {
    refreshInterval: 30_000,
  });
  return { flow: data, error, isLoading };
};

const REFRESH_MS = 15_000;

/** The caller's day: how they work today, the running task and its state, refreshed often so a freeze shows up. */
export const useWorkdayState = (workspaceSlug: string) => {
  const key = `TEAM_OPS_WORKDAY_STATE_${workspaceSlug}`;
  const { data, error, isLoading, mutate } = useSWR(key, () => workdayService.getState(workspaceSlug), {
    refreshInterval: REFRESH_MS,
  });
  // Every answer carries the new state, so the page updates at once without waiting for the next refresh.
  const apply = useCallback(
    async (request: Promise<TWorkdayState>) => {
      const next = await request;
      await mutate(next, { revalidate: false });
      return next;
    },
    [mutate]
  );
  return {
    state: data,
    error,
    isLoading,
    refresh: mutate,
    setDayMode: (mode: TDayMode) => apply(workdayService.setDayMode(workspaceSlug, mode)),
    startWork: (issue: string, location?: TWorkPlace) =>
      apply(workdayService.startWork(workspaceSlug, issue, location)),
    confirmWeek: () => apply(workdayService.confirmWeek(workspaceSlug)),
    unlockWeek: () => apply(workdayService.unlockWeek(workspaceSlug)),
    startParallel: (issue: string, location?: TWorkPlace) =>
      apply(workdayService.startParallel(workspaceSlug, issue, location)),
    overrideDay: (mode: TDayMode, sessions: Record<string, TWorkPlace>) =>
      apply(workdayService.overrideDay(workspaceSlug, mode, sessions)),
    setBreak: (action: "start" | "end") => apply(workdayService.setBreak(workspaceSlug, action)),
    checkIn: () => apply(workdayService.checkIn(workspaceSlug)),
    discardWork: (timer?: string) => apply(workdayService.discardWork(workspaceSlug, timer)),
    meeting: (action: "start" | "end") => apply(workdayService.meeting(workspaceSlug, action)),
  };
};

/** Who is doing what right now. Only asked for by people allowed to see the team. */
export const useTeamStatus = (workspaceSlug: string, enabled: boolean) => {
  const { data } = useSWR(
    enabled ? `TEAM_OPS_TEAM_STATUS_${workspaceSlug}` : null,
    () => workdayService.getTeamStatus(workspaceSlug),
    {
      refreshInterval: REFRESH_MS,
    }
  );
  return { rows: data };
};

export const useOpsNotifications = (workspaceSlug: string) => {
  const key = `TEAM_OPS_NOTIFICATIONS_${workspaceSlug}`;
  const { data, mutate } = useSWR(key, () => workdayService.listNotifications(workspaceSlug), {
    refreshInterval: REFRESH_MS,
  });
  const markRead = useCallback(
    async (id?: string, read = true) => {
      await workdayService.markNotificationsRead(workspaceSlug, id, read);
      await mutate();
    },
    [workspaceSlug, mutate]
  );
  // Notifications that were seen are marked read together a moment later, one request each but one refresh.
  const seen = useRef(new Set<string>());
  const timer = useRef<number | undefined>(undefined);
  const markSeen = useCallback(
    (id: string) => {
      seen.current.add(id);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        const ids = [...seen.current];
        seen.current.clear();
        void Promise.all(ids.map((item) => workdayService.markNotificationsRead(workspaceSlug, item)))
          .then(() => mutate())
          .catch(() => undefined);
      }, SEEN_DELAY_MS);
    },
    [workspaceSlug, mutate]
  );
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return { notifications: data?.results, unread: data?.unread ?? 0, markRead, markSeen };
};
