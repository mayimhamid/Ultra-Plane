/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TFinishWorkPayload } from "@plane/types";
import { WorkdayService, buildFinishForm } from "./workday.service";

const BASE = "/api/workspaces/acme/team-ops";

const payload = (overrides: Partial<TFinishWorkPayload> = {}): TFinishWorkPayload => ({
  summary: "Fixed the redirect",
  document_text: "",
  attention_message: "",
  attention_teams: [],
  attention_users: [],
  files: [],
  ...overrides,
});

describe("buildFinishForm", () => {
  it("always sends the summary", () => {
    const form = buildFinishForm(payload());

    expect(form.get("summary")).toBe("Fixed the redirect");
    expect(form.has("document_text")).toBe(false);
    expect(form.has("attention_message")).toBe(false);
  });

  it("sends the attention message with every chosen team, and the files", () => {
    const file = new File(["%PDF-1.4"], "spec.pdf", { type: "application/pdf" });
    const form = buildFinishForm(
      payload({
        attention_message: "Please test",
        attention_teams: ["t1", "t2"],
        attention_users: ["u9"],
        files: [file],
        document_text: "notes",
      })
    );

    expect(form.get("attention_message")).toBe("Please test");
    expect(form.getAll("attention_teams")).toEqual(["t1", "t2"]);
    expect(form.getAll("attention_users")).toEqual(["u9"]);
    expect(form.getAll("files")).toHaveLength(1);
    expect(form.get("document_text")).toBe("notes");
  });

  it("tags teams and people even without a message, and sends nothing when nobody is tagged", () => {
    const tagged = buildFinishForm(payload({ attention_message: "   ", attention_teams: ["t1"] }));
    expect(tagged.get("needs_attention")).toBe("true");
    expect(tagged.getAll("attention_teams")).toEqual(["t1"]);
    expect(tagged.has("attention_message")).toBe(false);

    expect(buildFinishForm(payload()).has("needs_attention")).toBe(false);
  });
});

describe("WorkdayService", () => {
  let service: WorkdayService;

  beforeEach(() => {
    service = new WorkdayService("http://api.test");
  });

  it("finishes work with a multipart POST", async () => {
    const post = vi
      .spyOn(service, "post")
      .mockResolvedValue({ data: { session: { id: "s1" }, capped: false } } as never);

    await expect(service.finishWork("acme", payload())).resolves.toEqual({
      session: { id: "s1" },
      capped: false,
    });

    expect(post).toHaveBeenCalledWith(`${BASE}/work-sessions/finish/`, expect.any(FormData), {
      headers: { "Content-Type": "multipart/form-data" },
    });
  });

  it("throws the error body of a failed request", async () => {
    vi.spyOn(service, "post").mockRejectedValue({ response: { data: { detail: "Write what you did." } } });

    await expect(service.finishWork("acme", payload())).rejects.toEqual({ detail: "Write what you did." });
  });

  it("lists sessions, time per task and hand-offs", async () => {
    const get = vi
      .spyOn(service, "get")
      .mockResolvedValueOnce({ data: { results: [{ id: "s1" }] } } as never)
      .mockResolvedValueOnce({ data: { results: [], total_seconds: 0 } } as never)
      .mockResolvedValueOnce({ data: { results: [], nodes: [], edges: [] } } as never);
    const range = { from: "2027-01-01", to: "2027-01-07" };

    await expect(service.listSessions("acme", range)).resolves.toEqual([{ id: "s1" }]);
    await service.listTasks("acme", { ...range, user: "u2" });
    await service.getTeamflow("acme", { status: "delivered", team: "t1" });

    expect(get).toHaveBeenNthCalledWith(1, `${BASE}/work-sessions/`, { params: range, timeout: 12_000 });
    expect(get).toHaveBeenNthCalledWith(2, `${BASE}/work-tasks/`, { params: { ...range, user: "u2" } });
    expect(get).toHaveBeenNthCalledWith(3, `${BASE}/teamflow/`, { params: { status: "delivered", team: "t1" } });
  });
});

describe("WorkdayService tasks", () => {
  it("asks for the unified task list with its filters", async () => {
    const service = new WorkdayService("http://api.test");
    const get = vi.spyOn(service, "get").mockResolvedValue({ data: { results: [], total: 0 } } as never);

    await expect(service.getTasks("acme", { project: "p1", status: "open", mine: "1" })).resolves.toEqual({
      results: [],
      total: 0,
    });

    expect(get).toHaveBeenCalledWith(`${BASE}/tasks/`, {
      params: { project: "p1", status: "open", mine: "1" },
      timeout: 12_000,
    });
  });

  it("preserves network errors so Home can show a retry state", async () => {
    const service = new WorkdayService("http://api.test");
    const networkError = new Error("Request timed out");
    vi.spyOn(service, "get").mockRejectedValue(networkError);

    await expect(service.getTasks("acme", { mine: "1" })).rejects.toBe(networkError);
    await expect(service.listSessions("acme", { from: "2027-01-01", to: "2027-01-07" })).rejects.toBe(networkError);
  });

  it("passes lite=1 when listing sessions for Home", async () => {
    const service = new WorkdayService("http://api.test");
    const get = vi.spyOn(service, "get").mockResolvedValue({ data: { results: [] } } as never);

    await service.listSessions("acme", { from: "2027-01-01", to: "2027-01-07", lite: "1" });

    expect(get).toHaveBeenCalledWith(`${BASE}/work-sessions/`, {
      params: { from: "2027-01-01", to: "2027-01-07", lite: "1" },
      timeout: 12_000,
    });
  });

  it("asks for the relation graph of a module", async () => {
    const service = new WorkdayService("http://api.test");
    const get = vi.spyOn(service, "get").mockResolvedValue({ data: { issues: [], relations: [] } } as never);

    await expect(service.getModuleRelations("acme", "p1", "m1")).resolves.toEqual({ issues: [], relations: [] });

    expect(get).toHaveBeenCalledWith(`${BASE}/projects/p1/modules/m1/relations/`);
  });
});

describe("WorkdayService discardWork", () => {
  it("cancels the main task without a body, and a parallel one by its timer", async () => {
    const service = new WorkdayService("http://api.test");
    const post = vi.spyOn(service, "post").mockResolvedValue({ data: { timer: null, parallel: [] } } as never);

    await expect(service.discardWork("acme")).resolves.toEqual({ timer: null, parallel: [] });
    expect(post).toHaveBeenLastCalledWith(`${BASE}/workday/discard/`, {});

    await service.discardWork("acme", "t1");
    expect(post).toHaveBeenLastCalledWith(`${BASE}/workday/discard/`, { timer: "t1" });
  });

  it("passes the server's error on", async () => {
    const service = new WorkdayService("http://api.test");
    vi.spyOn(service, "post").mockRejectedValue({ response: { data: { error: "No timer is running." } } });

    await expect(service.discardWork("acme")).rejects.toEqual({ error: "No timer is running." });
  });
});
