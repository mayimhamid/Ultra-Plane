/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { sortBy } from "lodash-es";
import useSWR from "swr";
// plane imports
import { FlowService, HubExtraService, HubService } from "@plane/services";
import type { THubMessage, THubMessagePayload } from "@plane/types";
import { useUser } from "@/hooks/store/user";

const hubService = new HubService();

// New messages from others appear within this time without a reload.
const POLL_MS = 8000;

/** The channels the caller belongs to, with unread counts. */
export const useHubChannels = (workspaceSlug: string | undefined, refreshInterval = POLL_MS) => {
  const { data, error, isLoading, mutate } = useSWR(
    workspaceSlug ? `TEAM_OPS_HUB_CHANNELS_${workspaceSlug}` : null,
    () => hubService.listChannels(workspaceSlug!),
    { refreshInterval }
  );
  return { channels: data?.results, unreadMentions: data?.unread_mentions ?? 0, error, isLoading, refresh: mutate };
};

// Messages of a page, and how often the open channel asks for what changed.
const MESSAGE_POLL_MS = 2000;
const PIN_POLL_MS = 20000;

/** Keeps a channel's messages in order: new ones are added, changed ones (edited, deleted) replaced. */
const merge = (current: THubMessage[], incoming: THubMessage[]) => {
  const byId = new Map(current.map((message) => [message.id, message]));
  incoming.forEach((message) => byId.set(message.id, message));
  return sortBy([...byId.values()], ["created_at", "id"]);
};

/**
 * One open channel: its members (for tagging), its messages and the actions on them. Like a messenger, it loads
 * only the newest page, older pages when asked (scrolling up), and then polls for what changed since the last look.
 */
export const useHubChannel = (workspaceSlug: string, channelId: string | null, onRead: () => void) => {
  const { data: user } = useUser();
  const scope = user?.id && channelId ? `${workspaceSlug}_${user.id}_${channelId}` : null;
  const { data: channel } = useSWR(scope && `TEAM_OPS_HUB_CHANNEL_${scope}`, () =>
    hubService.getChannel(workspaceSlug, channelId!)
  );
  const {
    data: latestPage,
    error,
    isValidating,
    mutate: reloadMessages,
  } = useSWR(scope && `TEAM_OPS_HUB_MESSAGES_${scope}`, () => hubService.listMessages(workspaceSlug, channelId!), {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
  });
  const [messages, setMessages] = useState<THubMessage[] | undefined>(undefined);
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const since = useRef<{ time: string; afterId?: string } | null>(null);
  const current = useRef<string | null>(channelId);
  const polling = useRef(false);
  const onReadRef = useRef(onRead);
  onReadRef.current = onRead;

  // Reopen a channel from the in-memory page and fetch the latest messages in parallel.
  useEffect(() => {
    current.current = channelId;
    setMessages(undefined);
    setHasMore(false);
    since.current = null;
    return () => {
      current.current = null;
    };
  }, [scope, channelId]);

  useEffect(() => {
    // Show the cached page while the fetch runs, then start polling from the fresh cursor.
    if (!latestPage || isValidating || error) return;
    if (!since.current) {
      setMessages((list) => (list ? merge(latestPage.results, list) : latestPage.results));
      setHasMore(latestPage.has_more);
      since.current = { time: latestPage.server_time };
    }
    onReadRef.current();
  }, [latestPage, isValidating, error]);

  /** What changed since the last look; cheap, so it runs often while the page is visible. */
  const poll = useCallback(async () => {
    if (!channelId || !since.current || polling.current) return;
    polling.current = true;
    try {
      let changed = false;
      // Bound catch-up work per tick and resume from the last delivered message on the next one.
      for (let batch = 0; batch < 3; batch += 1) {
        const { time, afterId } = since.current;
        // oxlint-disable-next-line no-await-in-loop -- Each page supplies the cursor for the next page.
        const page = await hubService.listMessages(workspaceSlug, channelId, undefined, time, afterId);
        if (current.current !== channelId) return;
        since.current = { time: page.server_time, afterId: page.after_id ?? undefined };
        if (page.results.length > 0) {
          setMessages((list) => merge(list ?? [], page.results));
          changed = true;
        }
        if (!page.after_id) break;
      }
      if (changed) onReadRef.current();
    } finally {
      polling.current = false;
    }
  }, [workspaceSlug, channelId]);

  useEffect(() => {
    if (!channelId) return;
    const tick = () => {
      if (document.visibilityState === "visible") void poll().catch(() => undefined);
    };
    const interval = window.setInterval(tick, MESSAGE_POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [channelId, poll]);

  /** The page before the oldest loaded message; `false` when there is nothing more. */
  const loadOlder = useCallback(async () => {
    if (!channelId || !hasMore || isLoadingOlder || !messages?.length) return false;
    setIsLoadingOlder(true);
    try {
      const page = await hubService.listMessages(workspaceSlug, channelId, messages[0].id);
      if (current.current !== channelId) return false;
      setMessages((list) => merge(list ?? [], page.results));
      setHasMore(page.has_more);
      return page.results.length > 0;
    } finally {
      setIsLoadingOlder(false);
    }
  }, [workspaceSlug, channelId, hasMore, isLoadingOlder, messages]);

  const send = useCallback(
    async (payload: THubMessagePayload) => {
      const message = await hubService.postMessage(workspaceSlug, channelId!, payload);
      setMessages((list) => merge(list ?? [], [message]));
      return message;
    },
    [workspaceSlug, channelId]
  );

  const edit = useCallback(
    async (messageId: string, body: string) => {
      const message = await hubService.editMessage(workspaceSlug, messageId, body);
      setMessages((list) => merge(list ?? [], [message]));
    },
    [workspaceSlug]
  );

  const react = useCallback(
    async (messageId: string, emoji: string) => {
      const message = await hubService.reactToMessage(workspaceSlug, messageId, emoji);
      setMessages((list) => merge(list ?? [], [message]));
    },
    [workspaceSlug]
  );

  // The pinned messages, first pinned first. They are asked for apart from the messages, so a pin that is older
  // than the loaded page is still there; a pin or an unpin by anyone shows up within a few seconds.
  const { data: pins, mutate: refreshPins } = useSWR(
    scope && `TEAM_OPS_HUB_PINS_${scope}`,
    () => hubService.listPins(workspaceSlug, channelId!),
    { refreshInterval: PIN_POLL_MS }
  );

  const pin = useCallback(
    async (messageId: string, pinned: boolean) => {
      const message = await hubService.pinMessage(workspaceSlug, messageId, pinned);
      setMessages((list) => merge(list ?? [], [message]));
      await refreshPins();
    },
    [workspaceSlug, refreshPins]
  );

  /** Puts messages that are older than the loaded page in the list, so they can be scrolled to. */
  const addMessages = useCallback((extra: THubMessage[]) => setMessages((list) => merge(list ?? [], extra)), []);

  const remove = useCallback(
    async (messageId: string) => {
      await hubService.deleteMessage(workspaceSlug, messageId);
      await poll();
    },
    [workspaceSlug, poll]
  );

  /** Asks for a fresh signed link and opens it; links expire after a few minutes, so none is kept. */
  const openFile = useCallback(
    async (fileId: string) => {
      const { url } = await hubService.getFileLink(workspaceSlug, fileId);
      window.open(url, "_blank", "noopener,noreferrer");
    },
    [workspaceSlug]
  );

  return {
    channel,
    messages: error ? undefined : (messages ?? latestPage?.results),
    hasMore,
    isLoadingOlder,
    loadOlder,
    react,
    pins: pins ?? [],
    pin,
    addMessages,
    error,
    reloadMessages,
    isLoading: messages === undefined && !error,
    send,
    edit,
    remove,
    openFile,
  };
};

/** Where the caller was tagged. */
export const useHubMentions = (workspaceSlug: string, enabled: boolean, refreshInterval = POLL_MS) => {
  const { data, mutate } = useSWR(
    enabled ? `TEAM_OPS_HUB_MENTIONS_${workspaceSlug}` : null,
    () => hubService.listMentions(workspaceSlug),
    { refreshInterval }
  );
  const markAllRead = useCallback(async () => {
    await hubService.markMentionsRead(workspaceSlug);
    await mutate();
  }, [workspaceSlug, mutate]);
  return { mentions: data, markAllRead };
};

export { hubService };

const hubExtraService = new HubExtraService();
const flowService = new FlowService();

/** Colleagues the caller can write to privately. */
export const useHubPeople = (workspaceSlug: string) => {
  const { data } = useSWR(`TEAM_OPS_HUB_PEOPLE_${workspaceSlug}`, () => hubExtraService.listPeople(workspaceSlug));
  return { people: data };
};

export const useHubDocs = (workspaceSlug: string, params: { q?: string; tag?: string; project?: string }) => {
  const key = `TEAM_OPS_HUB_DOCS_${workspaceSlug}_${JSON.stringify(params)}`;
  const { data, mutate } = useSWR(key, () => hubExtraService.listDocs(workspaceSlug, params));
  return { docs: data?.results, tags: data?.tags ?? [], refresh: mutate };
};

export const useHubFiles = (workspaceSlug: string) => {
  const { data, mutate } = useSWR(`TEAM_OPS_HUB_LIBRARY_${workspaceSlug}`, () =>
    hubExtraService.listFiles(workspaceSlug)
  );
  return { files: data, refresh: mutate };
};

export const useHubLinks = (workspaceSlug: string) => {
  const { data, mutate } = useSWR(`TEAM_OPS_HUB_LINKS_${workspaceSlug}`, () =>
    hubExtraService.listLinks(workspaceSlug)
  );
  return { links: data, refresh: mutate };
};

export const useHubSecrets = (workspaceSlug: string) => {
  const { data, mutate } = useSWR(`TEAM_OPS_HUB_SECRETS_${workspaceSlug}`, () =>
    hubExtraService.listSecrets(workspaceSlug)
  );
  return { secrets: data, refresh: mutate };
};

/** The flows the caller may see, with everyone's progress, refreshed every 30 seconds. */
export const useFlows = (workspaceSlug: string) => {
  const { data, error, mutate } = useSWR(`TEAM_OPS_FLOWS_${workspaceSlug}`, () => flowService.list(workspaceSlug), {
    refreshInterval: 30_000,
  });
  return { flows: data?.results, canManage: data?.can_manage ?? false, error, refresh: mutate };
};

export { hubExtraService, flowService };
