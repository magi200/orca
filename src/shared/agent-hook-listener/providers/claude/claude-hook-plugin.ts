/** OrcaVIP's Claude status hooks as a plugin folder, for a Claude whose config folder OrcaVIP never hooked. */
export const CLAUDE_HOOK_PLUGIN_DIR_ENV = 'ORCA_CLAUDE_HOOK_PLUGIN_DIR'

export const CLAUDE_HOOK_PLUGIN_NAME = 'orca-status-hooks'

// Base64 of the fixed `$ProgressPreference='SilentlyContinue'; ` lead every OrcaVIP -EncodedCommand hook starts with.
const ORCA_ENCODED_HOOK_LEAD =
  'JABQAHIAbwBnAHIAZQBzAHMAUAByAGUAZgBlAHIAZQBuAGMAZQA9ACcAUwBpAGwAZQBuAHQAbAB5AEMAbwBuAHQAaQBuAHUAZQAnADsA'

/** Matches any OrcaVIP-managed hook command in a settings file: script paths with either separator (JSON-escaped), the native .exe, encoded PowerShell. */
export const CLAUDE_MANAGED_HOOK_COMMAND_PATTERN = String.raw`\.orcavip.{1,2}orcavip-hooks|orca-agent-hook\.exe|-EncodedCommand ${ORCA_ENCODED_HOOK_LEAD}`
