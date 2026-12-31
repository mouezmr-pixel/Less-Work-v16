// Who may do what through MCP. The office policy and per-account access live in the database
// and are managed by the manager only. REST routes still enforce roles on every call.
import crypto from 'crypto';
import { db } from './db.ts';
import { tools, type Group, type Tool } from './mcpTools.ts';
import type { User } from '../types/index.ts';

export const GROUPS: Group[] = ['read', 'write', 'payments', 'delete', 'users', 'settings'];

export interface McpUserAccess {
  enabled: boolean;
  groups: Group[];
  tokenHash?: string;
  /** Fingerprint of the password at link creation: changing or resetting the password kills the link. */
  passwordMark?: string;
  linkCreatedAt?: string;
}
export interface McpConfig {
  off?: boolean;
  /** Tool names the office allows. Undefined until the manager saves: MCP_ALLOW is then the default. */
  allowed?: string[];
  users: Record<string, McpUserAccess>;
  /** principal ("service" or user id) -> AI client name -> last activity */
  connections: Record<string, Record<string, string>>;
}

export const sha = (v: string) => crypto.createHash('sha256').update(v).digest('hex');

export function mcpConfig(): McpConfig {
  const data = db.get();
  return (data.mcp ??= { users: {}, connections: {} });
}

/** Highest groups a role can ever be given. */
export function roleGroups(role: User['role']): Group[] {
  if (role === 'manager') return GROUPS;
  if (role === 'viewer') return ['read'];
  if (role === 'client') return [];
  return ['read', 'write', 'payments', 'delete'];
}

export function officeTools(): Tool[] {
  if (process.env.MCP_READ_ONLY === 'true') return tools.filter((t) => t.group === 'read' && (mcpConfig().allowed?.includes(t.name) ?? true));
  const { allowed } = mcpConfig();
  if (allowed) return tools.filter((t) => allowed.includes(t.name));
  const env = new Set(['read', 'write', ...(process.env.MCP_ALLOW || '').split(',').map((x) => x.trim())]);
  return tools.filter((t) => env.has(t.group));
}

export function userTools(user: User): Tool[] {
  const access = mcpConfig().users[user.id];
  if (!access?.enabled || user.isDisabled) return [];
  const ceiling = roleGroups(user.role);
  return officeTools().filter((t) => access.groups.includes(t.group) && ceiling.includes(t.group));
}

export function userByToken(token: string): User | undefined {
  const hash = sha(token);
  const { users } = mcpConfig();
  return db.get().users.find((u) => {
    const a = users[u.id];
    return Boolean(a?.enabled && a.tokenHash === hash && a.passwordMark === sha(u.passwordHash || '') && !u.isDisabled && u.role !== 'client');
  });
}

/** Records that an AI client used a link. Saved at most every 5 minutes per client. */
export function touch(principal: string, clientName?: string) {
  const list = (mcpConfig().connections[principal] ??= {});
  const latest = Object.keys(list).sort((a, b) => list[b].localeCompare(list[a]))[0];
  const name = String(clientName || latest || 'MCP client').slice(0, 60);
  if (list[name] && Date.now() - Date.parse(list[name]) < 5 * 60_000) return;
  list[name] = new Date().toISOString();
  for (const old of Object.keys(list).sort((a, b) => list[b].localeCompare(list[a])).slice(5)) delete list[old];
  db.save();
}
