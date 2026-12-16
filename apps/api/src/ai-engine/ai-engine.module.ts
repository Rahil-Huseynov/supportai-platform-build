import { Module } from '@nestjs/common'
import { AuthModule } from '../auth/auth.module'
import { RealtimeModule } from '../realtime/realtime.module'
import { AIEngineController } from './ai-engine.controller'
import { AIEngineService } from './ai-engine.service'

@Module({ imports: [AuthModule, RealtimeModule], controllers: [AIEngineController], providers: [AIEngineService] })
export class AIEngineModule {}
