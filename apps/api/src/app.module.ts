import { Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { validateEnvironment } from './config/env.validation'
import { HealthController } from './health.controller'
import { PrismaModule } from './prisma/prisma.module'
import { AuthModule } from './auth/auth.module'
import { WorkspacesModule } from './workspaces/workspaces.module'
import { RealtimeModule } from './realtime/realtime.module'
import { AIEngineModule } from './ai-engine/ai-engine.module'
import { DocumentsModule } from './documents/documents.module'

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }), PrismaModule, AuthModule, RealtimeModule, WorkspacesModule, AIEngineModule, DocumentsModule],
  controllers: [HealthController],
})
export class AppModule {}
