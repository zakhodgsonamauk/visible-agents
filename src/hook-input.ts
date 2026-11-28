import { isRecord, str } from './util.ts';

export interface AgentCall {
  sessionId: string;
  transcriptPath: string;
  cwd: string;
  permissionMode: string | undefined;
  prompt: string;
  description: string;
  subagentType: string | undefined;
  model: string | undefined;
  /** Agent-team teammate: left to the built-in teams feature. */
  teamSpawn: boolean;
  background: boolean;
}

/** Proving test T1.4 confirmed `tool_input.run_in_background` marks a background request; change this and its test together. */
export function isBackground(toolInput: Record<string, unknown>): boolean {
  return toolInput.run_in_background === true;
}

export function parseAgentCall(raw: string): AgentCall | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(data)) return null;
  const toolName = data.tool_name;
  const input = data.tool_input;
  const sessionId = str(data.session_id);
  const cwd = str(data.cwd);
  if ((toolName !== 'Agent' && toolName !== 'Task') || !isRecord(input) || sessionId === undefined || cwd === undefined) return null;
  const prompt = input.prompt;
  if (typeof prompt !== 'string' || prompt === '') return null;
  return {
    sessionId,
    transcriptPath: str(data.transcript_path) ?? '',
    cwd,
    permissionMode: str(data.permission_mode),
    prompt,
    description: str(input.description) ?? 'helper',
    subagentType: str(input.subagent_type),
    model: str(input.model),
    teamSpawn: str(input.team_name) !== undefined,
    background: isBackground(input),
  };
}
