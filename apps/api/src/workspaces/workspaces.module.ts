import { Module } from '@nestjs/common'
import { AuthModule } from '../auth/auth.module'
import { RealtimeModule } from '../realtime/realtime.module'
import { WorkspacesController } from './workspaces.controller'

@Module({ imports: [AuthModule, RealtimeModule], controllers: [WorkspacesController] })
export class WorkspacesModule {}
