export const WORKSPACE_ROLES = ['OWNER', 'ADMIN', 'AGENT', 'VIEWER'] as const
export type WorkspaceRole = (typeof WORKSPACE_ROLES)[number]
