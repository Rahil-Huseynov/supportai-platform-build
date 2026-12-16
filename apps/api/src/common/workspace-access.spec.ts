import { ForbiddenException } from '@nestjs/common'
import { assertWorkspaceRole } from './workspace-access'

describe('assertWorkspaceRole', () => {
  it('allows a higher-privilege workspace member', () => {
    expect(() => assertWorkspaceRole('OWNER', 'ADMIN')).not.toThrow()
  })

  it('rejects members below the operation role', () => {
    expect(() => assertWorkspaceRole('VIEWER', 'AGENT')).toThrow(ForbiddenException)
  })

  it('fails closed when membership is missing', () => {
    expect(() => assertWorkspaceRole(undefined, 'VIEWER')).toThrow(ForbiddenException)
  })
})
