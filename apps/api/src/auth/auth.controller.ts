import { Body, Controller, Get, Post, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator'
import type { Request, Response } from 'express'
import { AuthService } from './auth.service'
import { SessionGuard } from './session.guard'

class RegisterDto {
  @IsString() @MinLength(2) @MaxLength(160) name!: string
  @IsEmail() @MaxLength(320) email!: string
  @IsString() @MinLength(12) @MaxLength(128) password!: string
  @IsString() @MinLength(2) @MaxLength(120) workspaceName!: string
}
class LoginDto {
  @IsEmail() @MaxLength(320) email!: string
  @IsString() @MinLength(1) @MaxLength(128) password!: string
}

type AuthenticatedRequest = Request & { user: { id: string; email: string } }
function cookie(request: Request, name: string) {
  const match = request.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`))
  if (!match) return undefined
  try { return decodeURIComponent(match.slice(name.length + 1)) } catch { return undefined }
}
@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}
  private setSession(res: Response, tokens: { token: string; refreshToken: string }) {
    const options = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, path: '/' }
    res.cookie('supportai_session', tokens.token, { ...options, maxAge: 15 * 60 * 1000 })
    res.cookie('supportai_refresh', tokens.refreshToken, { ...options, maxAge: 30 * 24 * 60 * 60 * 1000 })
  }

  @Post('register')
  @ApiOperation({ summary: 'Register a user and create an owner workspace' })
  async register(@Body() body: RegisterDto, @Res({ passthrough: true }) response: Response) {
    const result = await this.auth.register(body)
    this.setSession(response, result)
    return { user: result.user, workspace: result.workspace }
  }

  @Post('login')
  @ApiOperation({ summary: 'Create an HTTP-only session' })
  async login(@Body() body: LoginDto, @Res({ passthrough: true }) response: Response) {
    const result = await this.auth.login(body.email, body.password)
    this.setSession(response, result)
    return { user: result.user }
  }

  @Post('refresh')
  @ApiOperation({ summary: 'Rotate a refresh session and issue a short-lived access cookie' })
  async refresh(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const refreshToken = cookie(request, 'supportai_refresh')
    if (!refreshToken) throw new UnauthorizedException('Refresh session is required.')
    const tokens = await this.auth.refresh(refreshToken)
    this.setSession(response, tokens)
    return { ok: true }
  }

  @Post('logout')
  async logout(@Req() request: Request, @Res({ passthrough: true }) response: Response) {
    await this.auth.revokeRefresh(cookie(request, 'supportai_refresh'))
    const options = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax' as const, path: '/' }
    response.clearCookie('supportai_session', options)
    response.clearCookie('supportai_refresh', options)
    return { ok: true }
  }

  @Get('me')
  @UseGuards(SessionGuard)
  me(@Req() request: AuthenticatedRequest) {
    return this.auth.currentUser(request.user.id)
  }
}
