import { ForbiddenException } from '@nestjs/common'
import type { PrismaService } from '../prisma/prisma.service'
import type { RealtimeService } from '../realtime/realtime.service'
import { WorkspacesController } from './workspaces.controller'

describe('WorkspacesController tenant authorization', () => {
  it('does not return dashboard data for a non-member workspace', async () => {
    const prisma = { workspaceMember: { findUnique: jest.fn().mockResolvedValue(null) } }
    const controller = new WorkspacesController(prisma as unknown as PrismaService, {} as RealtimeService)
    await expect(controller.dashboard({ user: { id: 'c5d772e4-9a09-4f54-8f65-9ae4d9e88b77', email: 'user@example.test' } } as never, '33655f33-5a0d-4edb-a34f-0257cf387fa8')).rejects.toBeInstanceOf(ForbiddenException)
    expect(prisma.workspaceMember.findUnique).toHaveBeenCalledWith({ where: { workspaceId_userId: { workspaceId: '33655f33-5a0d-4edb-a34f-0257cf387fa8', userId: 'c5d772e4-9a09-4f54-8f65-9ae4d9e88b77' } }, select: { role: true } })
  })
})
