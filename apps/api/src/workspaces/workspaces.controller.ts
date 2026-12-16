import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Req, UseGuards } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { ApiTags } from '@nestjs/swagger'
import { IsBoolean, IsEmail, IsEnum, IsOptional, IsString, MaxLength, MinLength } from 'class-validator'
import type { Request } from 'express'
import { PrismaService } from '../prisma/prisma.service'
import { SessionGuard } from '../auth/session.guard'
import { assertWorkspaceRole } from '../common/workspace-access'
import { RealtimeService } from '../realtime/realtime.service'

class WorkspaceDto { @IsString() @MinLength(2) @MaxLength(120) name!: string }
class AgentDto {
  @IsString() @MinLength(2) @MaxLength(120) name!: string
  @IsOptional() @IsString() @MaxLength(500) description?: string
  @IsOptional() @IsEnum(['DRAFT', 'ACTIVE', 'PAUSED']) status?: 'DRAFT' | 'ACTIVE' | 'PAUSED'
  @IsOptional() @IsString() @MaxLength(12000) instructions?: string
}
class ConversationDto {
  @IsOptional() @IsString() @MaxLength(255) subject?: string
  @IsOptional() @IsEnum(['WEB', 'EMAIL', 'WHATSAPP', 'API']) channel?: 'WEB' | 'EMAIL' | 'WHATSAPP' | 'API'
  @IsOptional() @IsString() agentId?: string
  @IsOptional() @IsString() contactId?: string
}
class MessageDto { @IsString() @MinLength(1) @MaxLength(12000) content!: string }
class SourceDto {
  @IsString() @MinLength(1) @MaxLength(255) name!: string
  @IsEnum(['PDF', 'DOCX', 'TXT', 'URL']) type!: 'PDF' | 'DOCX' | 'TXT' | 'URL'
  @IsOptional() @IsString() @MaxLength(2048) sourceUrl?: string
}
class ContactDto {
  @IsOptional() @IsString() @MaxLength(160) name?: string
  @IsOptional() @IsEmail() @MaxLength(320) email?: string
}
class HandoffDto { @IsOptional() @IsString() @MaxLength(1000) reason?: string }
class HandoffUpdateDto { @IsOptional() @IsString() @MaxLength(1000) reason?: string | null }
class AgentUpdateDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string
  @IsOptional() @IsString() @MaxLength(500) description?: string
  @IsOptional() @IsEnum(['DRAFT', 'ACTIVE', 'PAUSED']) status?: 'DRAFT' | 'ACTIVE' | 'PAUSED'
  @IsOptional() @IsString() @MaxLength(12000) instructions?: string
}
class AgentInstructionsDto { @IsString() @MinLength(1) @MaxLength(12000) instructions!: string }
class SourceUpdateDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(255) name?: string
  @IsOptional() @IsEnum(['PDF', 'DOCX', 'TXT', 'URL']) type?: 'PDF' | 'DOCX' | 'TXT' | 'URL'
  @IsOptional() @IsString() @MaxLength(2048) sourceUrl?: string | null
}
class ContactUpdateDto {
  @IsOptional() @IsString() @MaxLength(160) name?: string | null
  @IsOptional() @IsEmail() @MaxLength(320) email?: string | null
}
class IntegrationDto {
  @IsEnum(['SLACK', 'SHOPIFY', 'HUBSPOT', 'ZENDESK', 'CUSTOM']) provider!: 'SLACK' | 'SHOPIFY' | 'HUBSPOT' | 'ZENDESK' | 'CUSTOM'
  @IsString() @MinLength(1) @MaxLength(120) name!: string
  @IsOptional() @IsBoolean() enabled?: boolean
}
class IntegrationUpdateDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120) name?: string
  @IsOptional() @IsBoolean() enabled?: boolean
}
class NotificationDto {
  @IsEnum(['HANDOFF', 'MESSAGE', 'USAGE', 'SYSTEM']) type!: 'HANDOFF' | 'MESSAGE' | 'USAGE' | 'SYSTEM'
  @IsString() @MinLength(1) @MaxLength(160) title!: string
  @IsString() @MinLength(1) @MaxLength(1000) body!: string
}
class ConversationUpdateDto {
  @IsOptional() @IsEnum(['OPEN', 'PENDING', 'RESOLVED']) status?: 'OPEN' | 'PENDING' | 'RESOLVED'
  @IsOptional() @IsString() @MaxLength(255) subject?: string | null
}
class MessageUpdateDto { @IsString() @MinLength(1) @MaxLength(12000) content!: string }
type UserRequest = Request & { user: { id: string; email: string } }

@ApiTags('Workspaces')
@Controller('workspaces')
@UseGuards(SessionGuard)
export class WorkspacesController {
  constructor(private readonly prisma: PrismaService, private readonly realtime: RealtimeService) {}

  @Get()
  list(@Req() req: UserRequest) {
    return this.prisma.workspace.findMany({ where: { members: { some: { userId: req.user.id } } }, select: { id: true, name: true, slug: true, createdAt: true, members: { where: { userId: req.user.id }, select: { role: true } } }, orderBy: { createdAt: 'asc' } })
  }

  @Post()
  async create(@Req() req: UserRequest, @Body() body: WorkspaceDto) {
    const base = body.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'workspace'
    const slug = `${base}-${randomUUID().slice(0, 8)}`
    return this.prisma.workspace.create({ data: { name: body.name.trim(), slug, members: { create: { userId: req.user.id, role: 'OWNER' } }, subscription: { create: { plan: 'free' } } }, select: { id: true, name: true, slug: true } })
  }

  private async membership(userId: string, workspaceId: string, minimum: 'OWNER' | 'ADMIN' | 'AGENT' | 'VIEWER' = 'VIEWER') {
    const member = await this.prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId } }, select: { role: true } })
    if (!member) assertWorkspaceRole(undefined, minimum)
    assertWorkspaceRole(member?.role, minimum)
    return member!
  }

  @Get(':workspaceId/dashboard')
  async dashboard(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string) {
    await this.membership(req.user.id, workspaceId)
    const [agents, conversations, open, pending, resolved, contacts, handoffs, sources, recent] = await Promise.all([
      this.prisma.agent.count({ where: { workspaceId } }), this.prisma.conversation.count({ where: { workspaceId } }),
      this.prisma.conversation.count({ where: { workspaceId, status: 'OPEN' } }), this.prisma.conversation.count({ where: { workspaceId, status: 'PENDING' } }),
      this.prisma.conversation.count({ where: { workspaceId, status: 'RESOLVED' } }), this.prisma.contact.count({ where: { workspaceId } }),
      this.prisma.handoff.count({ where: { conversation: { workspaceId }, status: { not: 'RESOLVED' } } }), this.prisma.knowledgeSource.count({ where: { workspaceId } }),
      this.prisma.conversation.findMany({ where: { workspaceId }, take: 8, orderBy: { updatedAt: 'desc' }, include: { contact: { select: { name: true, email: true } }, messages: { take: 1, orderBy: { createdAt: 'desc' }, select: { content: true, createdAt: true, senderType: true } } } }),
    ])
    return { metrics: { agents, conversations, open, pending, resolved, contacts, handoffs, sources }, recent }
  }

  @Get(':workspaceId/agents')
  async listAgents(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string) {
    await this.membership(req.user.id, workspaceId)
    return this.prisma.agent.findMany({ where: { workspaceId }, include: { configuration: { select: { instructions: true, confidenceThreshold: true, model: true } }, _count: { select: { conversations: true, sources: true } } }, orderBy: { updatedAt: 'desc' } })
  }

  @Post(':workspaceId/agents')
  async createAgent(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Body() body: AgentDto) {
    await this.membership(req.user.id, workspaceId, 'ADMIN')
    return this.prisma.agent.create({ data: { workspaceId, name: body.name.trim(), description: body.description?.trim() ?? '', status: body.status ?? 'DRAFT', ...(body.instructions ? { configuration: { create: { instructions: body.instructions.trim() } } } : {}) }, include: { configuration: true } })
  }

  @Get(':workspaceId/agents/:agentId/instructions')
  async getAgentInstructions(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('agentId', ParseUUIDPipe) agentId: string) {
    await this.membership(req.user.id, workspaceId)
    const agent = await this.prisma.agent.findFirst({ where: { id: agentId, workspaceId }, select: { id: true, configuration: { select: { instructions: true, confidenceThreshold: true, model: true } } } })
    if (!agent) throw new NotFoundException('Agent not found.')
    return agent.configuration
  }

  @Put(':workspaceId/agents/:agentId/instructions')
  async saveAgentInstructions(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('agentId', ParseUUIDPipe) agentId: string, @Body() body: AgentInstructionsDto) {
    await this.membership(req.user.id, workspaceId, 'ADMIN')
    const agent = await this.prisma.agent.findFirst({ where: { id: agentId, workspaceId }, select: { id: true } })
    if (!agent) throw new NotFoundException('Agent not found.')
    return this.prisma.agentConfiguration.upsert({ where: { agentId }, create: { agentId, instructions: body.instructions.trim() }, update: { instructions: body.instructions.trim() }, select: { instructions: true, confidenceThreshold: true, model: true } })
  }

  @Delete(':workspaceId/agents/:agentId/instructions')
  async deleteAgentInstructions(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('agentId', ParseUUIDPipe) agentId: string) {
    await this.membership(req.user.id, workspaceId, 'ADMIN')
    const agent = await this.prisma.agent.findFirst({ where: { id: agentId, workspaceId }, select: { id: true } })
    if (!agent) throw new NotFoundException('Agent not found.')
    await this.prisma.agentConfiguration.deleteMany({ where: { agentId } })
    return { ok: true }
  }

  @Patch(':workspaceId/agents/:agentId')
  async updateAgent(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('agentId', ParseUUIDPipe) agentId: string, @Body() body: AgentUpdateDto) {
    await this.membership(req.user.id, workspaceId, 'ADMIN')
    const existing = await this.prisma.agent.findFirst({ where: { id: agentId, workspaceId }, select: { id: true } })
    if (!existing) throw new NotFoundException('Agent not found.')
    const { instructions, ...fields } = body
    const agent = await this.prisma.agent.update({ where: { id: agentId }, data: { ...fields, ...(fields.name ? { name: fields.name.trim() } : {}), ...(fields.description !== undefined ? { description: fields.description.trim() } : {}), ...(instructions !== undefined ? { configuration: { upsert: { create: { instructions: instructions.trim() }, update: { instructions: instructions.trim() } } } } : {}) }, include: { configuration: true } })
    this.realtime.emitWorkspaceChange(workspaceId, 'workspace:changed', { type: 'agent.updated', id: agent.id })
    return agent
  }

  @Delete(':workspaceId/agents/:agentId')
  async deleteAgent(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('agentId', ParseUUIDPipe) agentId: string) {
    await this.membership(req.user.id, workspaceId, 'ADMIN')
    const result = await this.prisma.agent.deleteMany({ where: { id: agentId, workspaceId } })
    if (!result.count) throw new NotFoundException('Agent not found.')
    this.realtime.emitWorkspaceChange(workspaceId, 'workspace:changed', { type: 'agent.deleted', id: agentId })
    return { ok: true }
  }

  @Get(':workspaceId/sources')
  async listSources(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string) {
    await this.membership(req.user.id, workspaceId)
    return this.prisma.knowledgeSource.findMany({ where: { workspaceId }, include: { _count: { select: { documents: true } } }, orderBy: { createdAt: 'desc' } })
  }

  @Post(':workspaceId/sources')
  async createSource(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Body() body: SourceDto) {
    await this.membership(req.user.id, workspaceId, 'ADMIN')
    if (body.type === 'URL' && (!body.sourceUrl || !/^https:\/\//i.test(body.sourceUrl))) throw new BadRequestException('URL sources must use HTTPS.')
    return this.prisma.knowledgeSource.create({ data: { workspaceId, name: body.name.trim(), type: body.type, sourceUrl: body.sourceUrl, status: 'PENDING' } })
  }

  @Patch(':workspaceId/sources/:sourceId')
  async updateSource(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('sourceId', ParseUUIDPipe) sourceId: string, @Body() body: SourceUpdateDto) {
    await this.membership(req.user.id, workspaceId, 'ADMIN')
    const existing = await this.prisma.knowledgeSource.findFirst({ where: { id: sourceId, workspaceId }, select: { id: true, type: true, sourceUrl: true } })
    if (!existing) throw new NotFoundException('Knowledge source not found.')
    const type = body.type ?? existing.type
    const sourceUrl = body.sourceUrl === undefined ? existing.sourceUrl : body.sourceUrl
    if (type === 'URL' && (!sourceUrl || !/^https:\/\//i.test(sourceUrl))) throw new BadRequestException('URL sources must use HTTPS.')
    const source = await this.prisma.knowledgeSource.update({ where: { id: sourceId }, data: { ...(body.name !== undefined ? { name: body.name.trim() } : {}), ...(body.type !== undefined ? { type } : {}), ...(body.sourceUrl !== undefined ? { sourceUrl } : {}) } })
    this.realtime.emitWorkspaceChange(workspaceId, 'workspace:changed', { type: 'source.updated', id: source.id })
    return source
  }

  @Delete(':workspaceId/sources/:sourceId')
  async deleteSource(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('sourceId', ParseUUIDPipe) sourceId: string) {
    await this.membership(req.user.id, workspaceId, 'ADMIN')
    const result = await this.prisma.knowledgeSource.deleteMany({ where: { id: sourceId, workspaceId } })
    if (!result.count) throw new NotFoundException('Knowledge source not found.')
    this.realtime.emitWorkspaceChange(workspaceId, 'workspace:changed', { type: 'source.deleted', id: sourceId })
    return { ok: true }
  }

  @Get(':workspaceId/conversations')
  async listConversations(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string) {
    await this.membership(req.user.id, workspaceId)
    return this.prisma.conversation.findMany({ where: { workspaceId }, include: { contact: { select: { id: true, name: true, email: true } }, agent: { select: { id: true, name: true } }, messages: { take: 1, orderBy: { createdAt: 'desc' }, select: { id: true, content: true, senderType: true, createdAt: true } } }, orderBy: { updatedAt: 'desc' }, take: 100 })
  }

  @Post(':workspaceId/conversations')
  async createConversation(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Body() body: ConversationDto) {
    await this.membership(req.user.id, workspaceId, 'AGENT')
    if (body.agentId && !(await this.prisma.agent.findFirst({ where: { id: body.agentId, workspaceId }, select: { id: true } }))) throw new BadRequestException('Agent does not belong to this workspace.')
    if (body.contactId && !(await this.prisma.contact.findFirst({ where: { id: body.contactId, workspaceId }, select: { id: true } }))) throw new BadRequestException('Contact does not belong to this workspace.')
    const defaultAgent = body.agentId ? null : await this.prisma.agent.findFirst({ where: { workspaceId, status: 'ACTIVE' }, orderBy: { createdAt: 'asc' }, select: { id: true } })
    const conversation = await this.prisma.conversation.create({ data: { workspaceId, subject: body.subject?.trim(), channel: body.channel ?? 'WEB', agentId: body.agentId ?? defaultAgent?.id, contactId: body.contactId } })
    this.realtime.emitWorkspaceChange(workspaceId, 'workspace:changed', { type: 'conversation.created', id: conversation.id })
    return conversation
  }

  @Get(':workspaceId/conversations/:conversationId')
  async getConversation(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('conversationId', ParseUUIDPipe) conversationId: string) {
    await this.membership(req.user.id, workspaceId)
    return this.prisma.conversation.findFirstOrThrow({ where: { id: conversationId, workspaceId }, include: { contact: true, agent: true, messages: { orderBy: { createdAt: 'asc' } }, handoffs: { orderBy: { createdAt: 'desc' } } } })
  }

  @Post(':workspaceId/conversations/:conversationId/messages')
  async sendMessage(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('conversationId', ParseUUIDPipe) conversationId: string, @Body() body: MessageDto) {
    await this.membership(req.user.id, workspaceId, 'AGENT')
    const conversation = await this.prisma.conversation.findFirst({ where: { id: conversationId, workspaceId }, select: { id: true } })
    if (!conversation) return this.prisma.conversation.findFirstOrThrow({ where: { id: conversationId, workspaceId } })
    const message = await this.prisma.message.create({ data: { conversationId, senderType: 'AGENT', content: body.content.trim() } })
    await this.prisma.conversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } })
    this.realtime.emitWorkspaceChange(workspaceId, 'conversation:message', { conversationId, message })
    return message
  }

  @Patch(':workspaceId/conversations/:conversationId/messages/:messageId')
  async updateMessage(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('conversationId', ParseUUIDPipe) conversationId: string, @Param('messageId', ParseUUIDPipe) messageId: string, @Body() body: MessageUpdateDto) {
    await this.membership(req.user.id, workspaceId, 'AGENT')
    const message = await this.prisma.message.findFirst({ where: { id: messageId, conversationId, senderType: 'AGENT', conversation: { workspaceId } }, select: { id: true } })
    if (!message) throw new NotFoundException('Message not found.')
    const updated = await this.prisma.message.update({ where: { id: messageId }, data: { content: body.content.trim() } })
    this.realtime.emitWorkspaceChange(workspaceId, 'conversation:message', { conversationId, message: updated })
    return updated
  }

  @Delete(':workspaceId/conversations/:conversationId/messages/:messageId')
  async deleteMessage(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('conversationId', ParseUUIDPipe) conversationId: string, @Param('messageId', ParseUUIDPipe) messageId: string) {
    await this.membership(req.user.id, workspaceId, 'AGENT')
    const result = await this.prisma.message.deleteMany({ where: { id: messageId, conversationId, senderType: 'AGENT', conversation: { workspaceId } } })
    if (!result.count) throw new NotFoundException('Message not found.')
    this.realtime.emitWorkspaceChange(workspaceId, 'workspace:changed', { type: 'message.deleted', id: messageId })
    return { ok: true }
  }

  @Patch(':workspaceId/conversations/:conversationId')
  async updateConversation(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('conversationId', ParseUUIDPipe) conversationId: string, @Body() body: ConversationUpdateDto) {
    await this.membership(req.user.id, workspaceId, 'AGENT')
    if (body.status === undefined && body.subject === undefined) throw new BadRequestException('Provide a conversation field to update.')
    const existing = await this.prisma.conversation.findFirst({ where: { id: conversationId, workspaceId }, select: { id: true } })
    if (!existing) throw new NotFoundException('Conversation not found.')
    const conversation = await this.prisma.conversation.update({ where: { id: conversationId }, data: { ...(body.status !== undefined ? { status: body.status } : {}), ...(body.subject !== undefined ? { subject: body.subject?.trim() || null } : {}) } })
    this.realtime.emitWorkspaceChange(workspaceId, 'workspace:changed', { type: 'conversation.updated', id: conversation.id })
    return conversation
  }

  @Delete(':workspaceId/conversations/:conversationId')
  async deleteConversation(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('conversationId', ParseUUIDPipe) conversationId: string) {
    await this.membership(req.user.id, workspaceId, 'ADMIN')
    const result = await this.prisma.conversation.deleteMany({ where: { id: conversationId, workspaceId } })
    if (!result.count) throw new NotFoundException('Conversation not found.')
    this.realtime.emitWorkspaceChange(workspaceId, 'workspace:changed', { type: 'conversation.deleted', id: conversationId })
    return { ok: true }
  }

  @Post(':workspaceId/conversations/:conversationId/handoff')
  async createHandoff(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('conversationId', ParseUUIDPipe) conversationId: string, @Body() body: HandoffDto) {
    await this.membership(req.user.id, workspaceId, 'AGENT')
    const existing = await this.prisma.conversation.findFirst({ where: { id: conversationId, workspaceId }, select: { id: true } })
    if (!existing) throw new NotFoundException('Conversation not found.')
    return this.prisma.$transaction(async (tx) => {
      const handoff = await tx.handoff.create({ data: { conversationId, reason: body.reason?.trim() } })
      await tx.conversation.update({ where: { id: conversationId }, data: { status: 'PENDING' } })
      this.realtime.emitWorkspaceChange(workspaceId, 'workspace:changed', { type: 'handoff.created', id: handoff.id })
      return handoff
    })
  }

  @Patch(':workspaceId/handoffs/:handoffId')
  async updateHandoff(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('handoffId', ParseUUIDPipe) handoffId: string, @Body() body: HandoffUpdateDto) {
    await this.membership(req.user.id, workspaceId, 'AGENT')
    if (body.reason === undefined) throw new BadRequestException('Provide a handoff field to update.')
    const result = await this.prisma.handoff.updateMany({ where: { id: handoffId, conversation: { workspaceId } }, data: { reason: body.reason?.trim() || null } })
    if (!result.count) throw new NotFoundException('Handoff not found.')
    return this.prisma.handoff.findFirstOrThrow({ where: { id: handoffId, conversation: { workspaceId } } })
  }

  @Delete(':workspaceId/handoffs/:handoffId')
  async deleteHandoff(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('handoffId', ParseUUIDPipe) handoffId: string) {
    await this.membership(req.user.id, workspaceId, 'ADMIN')
    const result = await this.prisma.handoff.deleteMany({ where: { id: handoffId, conversation: { workspaceId } } })
    if (!result.count) throw new NotFoundException('Handoff not found.')
    return { ok: true }
  }

  @Post(':workspaceId/handoffs/:handoffId/resolve')
  async resolveHandoff(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('handoffId', ParseUUIDPipe) handoffId: string) {
    await this.membership(req.user.id, workspaceId, 'AGENT')
    const existing = await this.prisma.handoff.findFirst({ where: { id: handoffId, conversation: { workspaceId } }, select: { id: true, conversationId: true } })
    if (!existing) throw new NotFoundException('Handoff not found.')
    return this.prisma.$transaction(async (tx) => {
      const handoff = await tx.handoff.update({ where: { id: handoffId }, data: { status: 'RESOLVED', resolvedAt: new Date(), assignedTo: req.user.id } })
      await tx.conversation.update({ where: { id: existing.conversationId }, data: { status: 'RESOLVED' } })
      this.realtime.emitWorkspaceChange(workspaceId, 'workspace:changed', { type: 'handoff.resolved', id: handoff.id })
      return handoff
    })
  }

  @Post(':workspaceId/contacts')
  async createContact(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Body() body: ContactDto) {
    await this.membership(req.user.id, workspaceId, 'AGENT')
    if (!body.name?.trim() && !body.email?.trim()) throw new BadRequestException('Provide a name or email address.')
    return this.prisma.contact.create({ data: { workspaceId, name: body.name?.trim(), email: body.email?.trim().toLowerCase() } })
  }

  @Patch(':workspaceId/contacts/:contactId')
  async updateContact(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('contactId', ParseUUIDPipe) contactId: string, @Body() body: ContactUpdateDto) {
    await this.membership(req.user.id, workspaceId, 'AGENT')
    if (body.name === undefined && body.email === undefined) throw new BadRequestException('Provide a contact field to update.')
    const existing = await this.prisma.contact.findFirst({ where: { id: contactId, workspaceId }, select: { id: true } })
    if (!existing) throw new NotFoundException('Contact not found.')
    return this.prisma.contact.update({ where: { id: contactId }, data: { ...(body.name !== undefined ? { name: body.name?.trim() || null } : {}), ...(body.email !== undefined ? { email: body.email?.trim().toLowerCase() || null } : {}) } })
  }

  @Delete(':workspaceId/contacts/:contactId')
  async deleteContact(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('contactId', ParseUUIDPipe) contactId: string) {
    await this.membership(req.user.id, workspaceId, 'ADMIN')
    const result = await this.prisma.contact.deleteMany({ where: { id: contactId, workspaceId } })
    if (!result.count) throw new NotFoundException('Contact not found.')
    this.realtime.emitWorkspaceChange(workspaceId, 'workspace:changed', { type: 'contact.deleted', id: contactId })
    return { ok: true }
  }

  @Get(':workspaceId/integrations')
  async listIntegrations(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string) {
    await this.membership(req.user.id, workspaceId)
    return this.prisma.integration.findMany({ where: { workspaceId }, select: { id: true, provider: true, name: true, enabled: true, createdAt: true, updatedAt: true }, orderBy: { provider: 'asc' } })
  }

  @Post(':workspaceId/integrations')
  async createIntegration(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Body() body: IntegrationDto) {
    await this.membership(req.user.id, workspaceId, 'ADMIN')
    return this.prisma.integration.create({ data: { workspaceId, provider: body.provider, name: body.name.trim(), enabled: body.enabled ?? false }, select: { id: true, provider: true, name: true, enabled: true, createdAt: true, updatedAt: true } })
  }

  @Patch(':workspaceId/integrations/:integrationId')
  async updateIntegration(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('integrationId', ParseUUIDPipe) integrationId: string, @Body() body: IntegrationUpdateDto) {
    await this.membership(req.user.id, workspaceId, 'ADMIN')
    if (body.name === undefined && body.enabled === undefined) throw new BadRequestException('Provide an integration field to update.')
    const result = await this.prisma.integration.updateMany({ where: { id: integrationId, workspaceId }, data: { ...(body.name !== undefined ? { name: body.name.trim() } : {}), ...(body.enabled !== undefined ? { enabled: body.enabled } : {}) } })
    if (!result.count) throw new NotFoundException('Integration not found.')
    return this.prisma.integration.findFirstOrThrow({ where: { id: integrationId, workspaceId }, select: { id: true, provider: true, name: true, enabled: true, createdAt: true, updatedAt: true } })
  }

  @Delete(':workspaceId/integrations/:integrationId')
  async deleteIntegration(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('integrationId', ParseUUIDPipe) integrationId: string) {
    await this.membership(req.user.id, workspaceId, 'ADMIN')
    const result = await this.prisma.integration.deleteMany({ where: { id: integrationId, workspaceId } })
    if (!result.count) throw new NotFoundException('Integration not found.')
    return { ok: true }
  }

  @Get(':workspaceId/notifications')
  async listNotifications(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string) {
    await this.membership(req.user.id, workspaceId)
    return this.prisma.notification.findMany({ where: { workspaceId, userId: req.user.id }, select: { id: true, type: true, title: true, body: true, readAt: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 50 })
  }

  @Post(':workspaceId/notifications')
  async createNotification(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Body() body: NotificationDto) {
    await this.membership(req.user.id, workspaceId)
    return this.prisma.notification.create({ data: { workspaceId, userId: req.user.id, type: body.type, title: body.title.trim(), body: body.body.trim() }, select: { id: true, type: true, title: true, body: true, readAt: true, createdAt: true } })
  }

  @Post(':workspaceId/notifications/:notificationId/read')
  async markNotificationRead(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('notificationId', ParseUUIDPipe) notificationId: string) {
    await this.membership(req.user.id, workspaceId)
    const updated = await this.prisma.notification.updateMany({ where: { id: notificationId, workspaceId, userId: req.user.id }, data: { readAt: new Date() } })
    if (!updated.count) throw new NotFoundException('Notification not found.')
    return { ok: true }
  }

  @Delete(':workspaceId/notifications/:notificationId')
  async deleteNotification(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @Param('notificationId', ParseUUIDPipe) notificationId: string) {
    await this.membership(req.user.id, workspaceId)
    const result = await this.prisma.notification.deleteMany({ where: { id: notificationId, workspaceId, userId: req.user.id } })
    if (!result.count) throw new NotFoundException('Notification not found.')
    return { ok: true }
  }

  @Get(':workspaceId/settings')
  async workspaceSettings(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string) {
    await this.membership(req.user.id, workspaceId)
    const workspace = await this.prisma.workspace.findUnique({ where: { id: workspaceId }, select: { id: true, name: true, slug: true, createdAt: true, updatedAt: true, subscription: { select: { plan: true, status: true, currentPeriodEnd: true } }, members: { select: { role: true, user: { select: { id: true, name: true, email: true } } } } } })
    if (!workspace) throw new NotFoundException('Workspace not found.')
    return workspace
  }

  @Get(':workspaceId/contacts')
  async listContacts(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string) {
    await this.membership(req.user.id, workspaceId)
    return this.prisma.contact.findMany({ where: { workspaceId }, include: { _count: { select: { conversations: true } } }, orderBy: { updatedAt: 'desc' }, take: 200 })
  }

  @Get(':workspaceId/handoffs')
  async listHandoffs(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string) {
    await this.membership(req.user.id, workspaceId)
    return this.prisma.handoff.findMany({ where: { conversation: { workspaceId } }, include: { conversation: { include: { contact: { select: { name: true, email: true } }, messages: { take: 1, orderBy: { createdAt: 'desc' } } } } }, orderBy: { createdAt: 'desc' } })
  }
}
