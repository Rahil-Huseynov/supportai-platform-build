import { Module } from '@nestjs/common'
import { AuthModule } from '../auth/auth.module'
import { RealtimeModule } from '../realtime/realtime.module'
import { DocumentsController } from './documents.controller'
import { DocumentsService } from './documents.service'

@Module({ imports: [AuthModule, RealtimeModule], controllers: [DocumentsController], providers: [DocumentsService] })
export class DocumentsModule {}
