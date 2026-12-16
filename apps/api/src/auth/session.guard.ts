import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common'
import type { Request } from 'express'
import { AuthService } from './auth.service'

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<Request & { user?: { id: string; email: string } }>()
    const cookie = request.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith('supportai_session='))
    const token = cookie?.slice('supportai_session='.length)
    if (!token) throw new UnauthorizedException('Sign in is required.')
    try {
      const claims = this.auth.verify(decodeURIComponent(token))
      request.user = { id: claims.sub, email: claims.email }
      return true
    } catch (error) {
      if (error instanceof UnauthorizedException) throw new UnauthorizedException('Session is invalid or expired.')
      throw error
    }
  }
}
