import { ForbiddenException } from '@nestjs/common'
import type { WorkspaceRole } from '@supportai/shared/constants'

const ROLE_LEVEL: Record<WorkspaceRole, number> = {
  OWNER: 4,
  ADMIN: 3,
  AGENT: 2,
  VIEWER: 1,
}

export function assertWorkspaceRole(actual: WorkspaceRole | undefined, minimum: WorkspaceRole) {
  if (!actual || ROLE_LEVEL[actual] < ROLE_LEVEL[minimum]) {
    throw new ForbiddenException('You do not have permission to perform this operation in this workspace.')
  }
}
