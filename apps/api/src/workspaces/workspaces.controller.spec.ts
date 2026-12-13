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

  it('keeps notifications scoped to the selected workspace and current user', async () => {
    const prisma = {
      workspaceMember: { findUnique: jest.fn().mockResolvedValue({ role: 'VIEWER' }) },
      notification: { findMany: jest.fn().mockResolvedValue([]) },
    }
    const controller = new WorkspacesController(prisma as unknown as PrismaService, {} as RealtimeService)
    const userId = 'c5d772e4-9a09-4f54-8f65-9ae4d9e88b77'
    const workspaceId = '33655f33-5a0d-4edb-a34f-0257cf387fa8'

    await controller.listNotifications({ user: { id: userId, email: 'user@example.test' } } as never, workspaceId)

    expect(prisma.notification.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { workspaceId, userId } }))
  })

  it('does not delete a source outside the requested workspace', async () => {
    const prisma = {
      workspaceMember: { findUnique: jest.fn().mockResolvedValue({ role: 'ADMIN' }) },
      knowledgeSource: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    }
    const controller = new WorkspacesController(prisma as unknown as PrismaService, {} as RealtimeService)

    await expect(controller.deleteSource(
      { user: { id: 'c5d772e4-9a09-4f54-8f65-9ae4d9e88b77', email: 'user@example.test' } } as never,
      '33655f33-5a0d-4edb-a34f-0257cf387fa8',
      '98d6c304-5a2f-46ad-81d1-1c758717195c',
    )).rejects.toThrow('Knowledge source not found.')
    expect(prisma.knowledgeSource.deleteMany).toHaveBeenCalledWith({ where: { id: '98d6c304-5a2f-46ad-81d1-1c758717195c', workspaceId: '33655f33-5a0d-4edb-a34f-0257cf387fa8' } })
  })
})
