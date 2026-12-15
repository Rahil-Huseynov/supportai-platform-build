import 'reflect-metadata'
import { ValidationPipe } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { NestFactory } from '@nestjs/core'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import { AppModule } from './app.module'
import { RealtimeService } from './realtime/realtime.service'

async function bootstrap() {
  const app = await NestFactory.create(AppModule)
  const config = app.get(ConfigService)
  const origin = config.get<string>('WEB_ORIGIN')?.trim() || 'http://localhost:3000'

  app.enableCors({ origin, credentials: true, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'] })
  app.setGlobalPrefix('api/v1')
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }))

  const swagger = new DocumentBuilder().setTitle('SupportAI API').setDescription('SupportAI workspace and customer support API').setVersion('1.0').addCookieAuth('supportai_session').build()
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, swagger))

  await app.listen(config.get<number>('PORT', 4000), '0.0.0.0')
  app.get(RealtimeService).attach(app.getHttpServer(), origin)
}

void bootstrap()
