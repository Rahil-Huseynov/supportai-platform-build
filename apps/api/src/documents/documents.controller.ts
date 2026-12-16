import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Post, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { ApiConsumes, ApiTags } from '@nestjs/swagger'
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator'
import type { Request } from 'express'
import { SessionGuard } from '../auth/session.guard'
import { assertWorkspaceRole } from '../common/workspace-access'
import { PrismaService } from '../prisma/prisma.service'
import { RealtimeService } from '../realtime/realtime.service'
import { DocumentsService } from './documents.service'

class UploadDto {
  @IsOptional() @IsString() @MaxLength(255) name?: string
  @IsOptional() @IsUUID() agentId?: string
}
type UserRequest = Request & { user: { id: string } }

@ApiTags('Documents')
@Controller('workspaces/:workspaceId/documents')
@UseGuards(SessionGuard)
export class DocumentsController {
  constructor(private readonly prisma: PrismaService, private readonly documents: DocumentsService, private readonly realtime: RealtimeService) {}

  @Get()
  async list(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string) {
    const member = await this.prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId: req.user.id } }, select: { role: true } })
    assertWorkspaceRole(member?.role, 'VIEWER')
    return this.prisma.document.findMany({ where: { workspaceId }, select: { id: true, sourceId: true, name: true, mimeType: true, sizeBytes: true, createdAt: true, source: { select: { status: true, type: true, agentId: true } } }, orderBy: { createdAt: 'desc' } }).then((items) => items.map((item) => ({ ...item, sizeBytes: item.sizeBytes.toString() })))
  }

  @Post('upload')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', {
    storage: undefined,
    limits: { fileSize: 10 * 1024 * 1024, files: 1 },
    fileFilter: (_request, file, callback) => {
      const extension = file.originalname.toLowerCase().split('.').pop()
      if (!['pdf', 'docx', 'txt'].includes(extension ?? '')) return callback(new BadRequestException('Only PDF, DOCX, and TXT files are accepted.'), false)
      callback(null, true)
    },
  }))
  async upload(@Req() req: UserRequest, @Param('workspaceId', ParseUUIDPipe) workspaceId: string, @UploadedFile() file: Express.Multer.File | undefined, @Body() body: UploadDto) {
    const member = await this.prisma.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId: req.user.id } }, select: { role: true } })
    assertWorkspaceRole(member?.role, 'ADMIN')
    if (!file) throw new BadRequestException('Choose one PDF, DOCX, or TXT file to upload.')
    const result = await this.documents.upload({ workspaceId, name: body.name ?? file.originalname, agentId: body.agentId, file })
    this.realtime.emitWorkspaceChange(workspaceId, 'workspace:changed', { type: 'document.uploaded', id: result.document.id })
    return result
  }
}
