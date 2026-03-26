import fs from "node:fs";
import path from "node:path";

import type { OpenClawConfig } from "openclaw/plugin-sdk/core";

import { resolveStateDir } from "../storage/state-dir.js";
import { logger } from "../util/logger.js";

export const BUILTIN_ROLE_MODES = [
  "auto",
  "lead",
  "planner",
  "coder",
  "reviewer",
  "designer",
  "researcher",
  "operator",
  "patrol",
] as const;
export type WeixinRoleMode = (typeof BUILTIN_ROLE_MODES)[number];
export type RoutedRoleMode = Exclude<WeixinRoleMode, "auto">;

interface RoleRoutingState {
  accounts: Record<string, Record<string, WeixinRoleMode>>;
}

export interface ResolvedRoleRoutingConfig {
  enabled: boolean;
  defaultRole: WeixinRoleMode;
  agents: Record<RoutedRoleMode, string>;
}

function resolveRoleRoutingPath(): string {
  return path.join(resolveStateDir(), "openclaw-weixin", "role-routing.json");
}

function loadState(): RoleRoutingState {
  try {
    const raw = fs.readFileSync(resolveRoleRoutingPath(), "utf-8");
    const parsed = JSON.parse(raw) as RoleRoutingState;
    if (parsed && parsed.accounts && typeof parsed.accounts === "object") {
      return parsed;
    }
  } catch {
    // ignore
  }
  return { accounts: {} };
}

function saveState(state: RoleRoutingState): void {
  const filePath = resolveRoleRoutingPath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(state, null, 2), "utf-8");
}

export function normalizeRoleMode(raw: string | undefined | null): WeixinRoleMode | null {
  const value = String(raw ?? "").trim().toLowerCase();
  return (BUILTIN_ROLE_MODES as readonly string[]).includes(value)
    ? (value as WeixinRoleMode)
    : null;
}

export function resolveRoleRoutingConfig(cfg: OpenClawConfig): ResolvedRoleRoutingConfig {
  const channelCfg = ((cfg.channels as Record<string, unknown> | undefined)?.["openclaw-weixin"] ?? {}) as {
    roleRouting?: {
      enabled?: boolean;
      defaultRole?: string;
      agents?: Partial<Record<RoutedRoleMode, string>>;
    };
  };

  const roleRouting = channelCfg.roleRouting ?? {};
  return {
    enabled: roleRouting.enabled !== false,
    defaultRole: normalizeRoleMode(roleRouting.defaultRole) ?? "auto",
    agents: {
      lead: roleRouting.agents?.lead?.trim() || "main",
      planner: roleRouting.agents?.planner?.trim() || "planner",
      coder: roleRouting.agents?.coder?.trim() || "coder",
      reviewer: roleRouting.agents?.reviewer?.trim() || "reviewer",
      designer: roleRouting.agents?.designer?.trim() || "designer",
      researcher: roleRouting.agents?.researcher?.trim() || "researcher",
      operator: roleRouting.agents?.operator?.trim() || "operator",
      patrol: roleRouting.agents?.patrol?.trim() || "patrol",
    },
  };
}

export function listRoleModes(): WeixinRoleMode[] {
  return [...BUILTIN_ROLE_MODES];
}

export function getPeerRole(
  accountId: string,
  peerId: string,
  fallback: WeixinRoleMode = "auto",
): WeixinRoleMode {
  const state = loadState();
  const role = state.accounts[accountId]?.[peerId];
  return normalizeRoleMode(role) ?? fallback;
}

export function setPeerRole(accountId: string, peerId: string, role: WeixinRoleMode): void {
  const state = loadState();
  const accountState = state.accounts[accountId] ?? {};
  if (role === "auto") {
    delete accountState[peerId];
  } else {
    accountState[peerId] = role;
  }
  if (Object.keys(accountState).length === 0) {
    delete state.accounts[accountId];
  } else {
    state.accounts[accountId] = accountState;
  }
  saveState(state);
}

export function agentExists(cfg: OpenClawConfig, agentId: string): boolean {
  if (agentId === "main") return true;
  const list = cfg.agents?.list;
  return Array.isArray(list) && list.some((agent) => agent?.id === agentId);
}

export function resolveRoleAgentId(cfg: OpenClawConfig, role: WeixinRoleMode): string | null {
  if (role === "auto") return null;
  const settings = resolveRoleRoutingConfig(cfg);
  return settings.agents[role];
}

export function describeRoleTarget(cfg: OpenClawConfig, role: WeixinRoleMode): string {
  if (role === "auto") return "auto → 主角色协调团队（默认主会话）";
  const agentId = resolveRoleAgentId(cfg, role);
  const exists = agentId ? agentExists(cfg, agentId) : false;
  return `${role} → ${agentId ?? "(unset)"}${exists ? "" : " (agent 未配置)"}`;
}

export function logRoleRouteDecision(params: {
  accountId: string;
  peerId: string;
  role: WeixinRoleMode;
  agentId: string | null;
  mode?: "manual" | "auto" | "default";
}): void {
  logger.info(
    `[weixin] role-route: account=${params.accountId} peer=${params.peerId} mode=${params.mode ?? "default"} role=${params.role} agent=${params.agentId ?? "(default)"}`,
  );
}
