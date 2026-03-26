/**
 * Weixin 斜杠指令处理模块
 *
 * 支持的指令：
 * - /echo <message>         直接回复消息（不经过 AI），并附带通道耗时统计
 * - /toggle-debug           开关 debug 模式，启用后每条 AI 回复追加全链路耗时
 * - /roles                  查看可用角色及其映射的 agent
 * - /whoami                 查看当前联系人正在使用的角色
 * - /role <name>            把当前联系人切到指定角色
 */
import type { OpenClawConfig } from "openclaw/plugin-sdk/core";

import type { WeixinApiOptions } from "../api/api.js";
import { logger } from "../util/logger.js";

import { toggleDebugMode } from "./debug-mode.js";
import {
  agentExists,
  describeRoleTarget,
  getPeerRole,
  listRoleModes,
  normalizeRoleMode,
  resolveRoleAgentId,
  resolveRoleRoutingConfig,
  setPeerRole,
} from "./role-routing.js";
import { sendMessageWeixin } from "./send.js";

export interface SlashCommandResult {
  handled: boolean;
}

export interface SlashCommandContext {
  to: string;
  peerId: string;
  contextToken?: string;
  baseUrl: string;
  token?: string;
  accountId: string;
  config: OpenClawConfig;
  commandAuthorized: boolean;
  log: (msg: string) => void;
  errLog: (msg: string) => void;
}

async function sendReply(ctx: SlashCommandContext, text: string): Promise<void> {
  const opts: WeixinApiOptions & { contextToken?: string } = {
    baseUrl: ctx.baseUrl,
    token: ctx.token,
    contextToken: ctx.contextToken,
  };
  await sendMessageWeixin({ to: ctx.to, text, opts });
}

async function handleEcho(
  ctx: SlashCommandContext,
  args: string,
  receivedAt: number,
  eventTimestamp?: number,
): Promise<void> {
  const message = args.trim();
  if (message) {
    await sendReply(ctx, message);
  }
  const eventTs = eventTimestamp ?? 0;
  const platformDelay = eventTs > 0 ? `${receivedAt - eventTs}ms` : "N/A";
  const timing = [
    "⏱ 通道耗时",
    `├ 事件时间: ${eventTs > 0 ? new Date(eventTs).toISOString() : "N/A"}`,
    `├ 平台→插件: ${platformDelay}`,
    `└ 插件处理: ${Date.now() - receivedAt}ms`,
  ].join("\n");
  await sendReply(ctx, timing);
}

async function handleRoles(ctx: SlashCommandContext): Promise<void> {
  const settings = resolveRoleRoutingConfig(ctx.config);
  const currentRole = getPeerRole(ctx.accountId, ctx.peerId, settings.defaultRole);
  const lines = [
    `当前角色：${currentRole}`,
    "可用角色：",
    ...listRoleModes().map((role) => `- ${describeRoleTarget(ctx.config, role)}`),
  ];
  await sendReply(ctx, lines.join("\n"));
}

async function handleWhoAmI(ctx: SlashCommandContext): Promise<void> {
  const settings = resolveRoleRoutingConfig(ctx.config);
  const currentRole = getPeerRole(ctx.accountId, ctx.peerId, settings.defaultRole);
  const targetAgent = resolveRoleAgentId(ctx.config, currentRole);
  const lines = [
    `当前联系人角色：${currentRole}`,
    currentRole === "auto"
      ? "当前由主角色负责协调团队。"
      : `当前固定路由到 agent: ${targetAgent}`,
  ];
  await sendReply(ctx, lines.join("\n"));
}

async function handleRole(ctx: SlashCommandContext, args: string): Promise<void> {
  const settings = resolveRoleRoutingConfig(ctx.config);
  if (!settings.enabled) {
    await sendReply(ctx, "⛔ 当前未启用单账号多角色路由。");
    return;
  }

  const role = normalizeRoleMode(args.trim());
  if (!role) {
    await sendReply(
      ctx,
      [
        "用法：/role <auto|lead|planner|coder|reviewer|designer|researcher|operator|patrol>",
        `当前角色：${getPeerRole(ctx.accountId, ctx.peerId, settings.defaultRole)}`,
      ].join("\n"),
    );
    return;
  }

  const targetAgent = resolveRoleAgentId(ctx.config, role);
  if (role !== "auto" && (!targetAgent || !agentExists(ctx.config, targetAgent))) {
    await sendReply(
      ctx,
      `⛔ 角色 ${role} 对应的 agent 不存在：${targetAgent ?? "(unset)"}`,
    );
    return;
  }

  setPeerRole(ctx.accountId, ctx.peerId, role);
  await sendReply(
    ctx,
    role === "auto"
      ? "✅ 已切回 auto，后续由主角色协调团队处理。"
      : `✅ 已切到 ${role}，后续消息将路由到 agent: ${targetAgent}`,
  );
}

export async function handleSlashCommand(
  content: string,
  ctx: SlashCommandContext,
  receivedAt: number,
  eventTimestamp?: number,
): Promise<SlashCommandResult> {
  const trimmed = content.trim();
  if (!trimmed.startsWith("/")) {
    return { handled: false };
  }

  const spaceIdx = trimmed.indexOf(" ");
  const command = spaceIdx === -1 ? trimmed.toLowerCase() : trimmed.slice(0, spaceIdx).toLowerCase();
  const args = spaceIdx === -1 ? "" : trimmed.slice(spaceIdx + 1);

  logger.info(`[weixin] Slash command: ${command}, args: ${args.slice(0, 50)}`);

  const debugCommand = command === "/echo" || command === "/toggle-debug";
  if (debugCommand && !ctx.commandAuthorized) {
    await sendReply(ctx, "⛔ 未授权，不能执行该调试指令。");
    return { handled: true };
  }

  try {
    switch (command) {
      case "/echo":
        await handleEcho(ctx, args, receivedAt, eventTimestamp);
        return { handled: true };
      case "/toggle-debug": {
        const enabled = toggleDebugMode(ctx.accountId);
        await sendReply(ctx, enabled ? "Debug 模式已开启" : "Debug 模式已关闭");
        return { handled: true };
      }
      case "/roles":
        await handleRoles(ctx);
        return { handled: true };
      case "/whoami":
        await handleWhoAmI(ctx);
        return { handled: true };
      case "/role":
        await handleRole(ctx, args);
        return { handled: true };
      default:
        return { handled: false };
    }
  } catch (err) {
    logger.error(`[weixin] Slash command error: ${String(err)}`);
    try {
      await sendReply(ctx, `❌ 指令执行失败: ${String(err).slice(0, 200)}`);
    } catch {
      // ignore secondary failure
    }
    return { handled: true };
  }
}
