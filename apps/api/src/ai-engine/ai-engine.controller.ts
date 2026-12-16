import { Body, Controller, NotFoundException, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common'
import { ApiTags } from '@nestjs/swagger'
import { IsString, MaxLength, MinLength } from 'class-validator'
import type { Request } from 'express'
import { SessionGuard } from '../auth/session.guard'
import { assertWorkspaceRole } from '../common/workspace-access'
import { PrismaService } from '../prisma/prisma.service'
import { RealtimeService } from '../realtime/realtime.service'
import { AIEngineService } from './ai-engine.service'

class AIReplyDto { @IsString() @MinLength(1) @MaxLength(8000) content!: string }
type UserRequest = Request & { user: { id: string } }

@ApiTags('AI')
@Controller('workspaces/:workspaceId/conversations/:conversationId/ai-reply')
@UseGuards(SessionGuard)
export class AIEngineController {
  constructor(private readonly prisma: PrismaService, private readonly ai: AIEngineService, private readonly realtime: RealtimeService) {}

  @Post()
  async reply(@Req() request: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('conversationId', ParseUUIDPipe) conversationId: string, @Body() body: AIReplyDto) {
    const member = await this.prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId: request.user.id } }, select: { role: true } })
    assertWorkspaceRole(member?.role, 'AGENT')
    const conversation = await this.prisma.conversation.findFirst({ where: { id: conversationId, workspaceId }, select: { id: true } })
    if (!conversation) throw new NotFoundException('Conversation not found.')
    const result = await this.ai.reply({ workspaceId, conversationId, content: body.content.trim() })
    if (!result) throw new NotFoundException('Conversation not found.')
    this.realtime.emitWorkspaceChange(workspaceId, 'conversation:message', { conversationId, message: result.message })
    if (result.handedOff) this.realtime.emitWorkspaceChange(workspaceId, 'workspace:changed', { type: 'handoff.created', conversationId })
    return result
  }
}
