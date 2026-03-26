import { z } from "zod";

import { CDN_BASE_URL, DEFAULT_BASE_URL } from "../auth/accounts.js";

// ---------------------------------------------------------------------------
// Zod config schema
// ---------------------------------------------------------------------------

const weixinAccountSchema = z.object({
  name: z.string().optional(),
  enabled: z.boolean().optional(),
  baseUrl: z.string().default(DEFAULT_BASE_URL),
  cdnBaseUrl: z.string().default(CDN_BASE_URL),
  routeTag: z.number().optional(),
});

const roleModeSchema = z.enum([
  "auto",
  "lead",
  "planner",
  "coder",
  "reviewer",
  "designer",
  "researcher",
  "operator",
  "patrol",
]);

const roleRoutingSchema = z.object({
  enabled: z.boolean().optional(),
  defaultRole: roleModeSchema.optional(),
  agents: z.object({
    lead: z.string().optional(),
    planner: z.string().optional(),
    coder: z.string().optional(),
    reviewer: z.string().optional(),
    designer: z.string().optional(),
    researcher: z.string().optional(),
    operator: z.string().optional(),
    patrol: z.string().optional(),
  }).optional(),
});

/** Top-level weixin config schema (token is stored in credentials file, not config). */
export const WeixinConfigSchema = weixinAccountSchema.extend({
  accounts: z.record(z.string(), weixinAccountSchema).optional(),
  roleRouting: roleRoutingSchema.optional(),
  /** Default URL for `openclaw openclaw-weixin logs-upload`. Set via `openclaw config set channels.openclaw-weixin.logUploadUrl <url>`. */
  logUploadUrl: z.string().optional(),
});
