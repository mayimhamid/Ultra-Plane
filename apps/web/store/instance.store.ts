/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observable, action, makeObservable, runInAction } from "mobx";
// types
import type { IInstance, IInstanceConfig } from "@plane/types";
// services
import { InstanceService } from "@/services/instance.service";

type TError = {
  status: string;
  message: string;
  data?: {
    is_activated: boolean;
    is_setup_done: boolean;
  };
};

export interface IInstanceStore {
  // issues
  isLoading: boolean;
  instance: IInstance | undefined;
  config: IInstanceConfig | undefined;
  error: TError | undefined;
  // action
  fetchInstanceInfo: () => Promise<void>;
}

const INSTANCE_CACHE_KEY = "__plane_instance_cache";

const readCachedInstance = (): { instance: IInstance; config: IInstanceConfig } | null => {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(INSTANCE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { instance?: IInstance; config?: IInstanceConfig };
    if (parsed?.instance?.is_setup_done === true && parsed.config) {
      return { instance: parsed.instance, config: parsed.config };
    }
  } catch {
    // ignore storage errors
  }
  return null;
};

export class InstanceStore implements IInstanceStore {
  isLoading: boolean = true;
  instance: IInstance | undefined = undefined;
  config: IInstanceConfig | undefined = undefined;
  error: TError | undefined = undefined;
  // services
  instanceService;

  constructor() {
    const cached = readCachedInstance();
    if (cached) {
      this.isLoading = false;
      this.instance = cached.instance;
      this.config = cached.config;
    }
    makeObservable(this, {
      // observable
      isLoading: observable.ref,
      instance: observable,
      config: observable,
      error: observable,
      // actions
      fetchInstanceInfo: action,
    });
    // services
    this.instanceService = new InstanceService();
  }

  /**
   * @description fetching instance information
   */
  fetchInstanceInfo = async () => {
    try {
      if (!this.instance) this.isLoading = true;
      this.error = undefined;
      const instanceInfo = await this.instanceService.getInstanceInfo();
      runInAction(() => {
        this.isLoading = false;
        this.instance = instanceInfo.instance;
        this.config = instanceInfo.config;
      });
      if (typeof window !== "undefined") {
        try {
          if (instanceInfo.instance?.is_setup_done === true) {
            window.localStorage.setItem(
              INSTANCE_CACHE_KEY,
              JSON.stringify({ instance: instanceInfo.instance, config: instanceInfo.config })
            );
          } else {
            window.localStorage.removeItem(INSTANCE_CACHE_KEY);
          }
        } catch {
          // ignore storage errors
        }
      }
    } catch (error) {
      runInAction(() => {
        this.isLoading = false;
        this.error = {
          status: "error",
          message: "Failed to fetch instance info",
        };
      });
      throw error;
    }
  };
}
