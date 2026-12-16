import { Injectable } from '@nestjs/common'
import type { Server as HttpServer } from 'node:http'
import { Server } from 'socket.io'
import { AuthService } from '../auth/auth.service'
import { PrismaService } from '../prisma/prisma.service'

@Injectable()
export class RealtimeService {
  private io?: Server
  constructor(private readonly auth: AuthService, private readonly prisma: PrismaService) {}

  attach(server: HttpServer, origin: string) {
    this.io = new Server(server, { cors: { origin, credentials: true }, serveClient: false })
    this.io.use((socket, next) => {
      try {
        const cookie = socket.handshake.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith('supportai_session='))
        if (!cookie) return next(new Error('Authentication required'))
        const claims = this.auth.verify(decodeURIComponent(cookie.slice('supportai_session='.length)))
        socket.data.userId = claims.sub
        next()
      } catch {
        next(new Error('Invalid session'))
      }
    })
    this.io.on('connection', (socket) => {
      socket.on('workspace:join', async (payload: { workspaceId?: unknown }) => {
        const workspaceId = payload?.workspaceId
        if (typeof workspaceId !== 'string' || !/^[0-9a-f-]{36}$/i.test(workspaceId)) return socket.emit('workspace:error', { message: 'Invalid workspace.' })
        const member = await this.prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId: socket.data.userId } }, select: { id: true } }).catch(() => null)
        if (!member) return socket.emit('workspace:error', { message: 'Workspace access denied.' })
        await socket.join(`workspace:${workspaceId}`)
        socket.emit('workspace:joined', { workspaceId })
      })
    })
  }

  emitWorkspaceChange(workspaceId: string, event: string, payload: Record<string, unknown>) {
    this.io?.to(`workspace:${workspaceId}`).emit(event, payload)
  }
}
