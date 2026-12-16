import { createHash, createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { PrismaService } from '../prisma/prisma.service'

const scrypt = promisify(scryptCallback)
type TokenPurpose = 'access' | 'refresh'
type Claims = { sub: string; email: string; exp: number; purpose: TokenPurpose }

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  private secret(purpose: TokenPurpose = 'access') {
    const key = purpose === 'refresh' ? 'JWT_REFRESH_SECRET' : 'JWT_SECRET'
    const secret = this.config.get<string>(key)
    if (!secret || secret.length < 32) throw new Error(`Authentication server configuration is invalid: ${key} must contain at least 32 characters.`)
    return secret
  }

  private async hashPassword(password: string) {
    const salt = randomBytes(16)
    const derived = (await scrypt(password, salt, 64)) as Buffer
    return `scrypt:${salt.toString('hex')}:${derived.toString('hex')}`
  }

  private async verifyPassword(password: string, stored: string) {
    const [algorithm, saltHex, hashHex] = stored.split(':')
    if (algorithm !== 'scrypt' || !saltHex || !hashHex) return false
    const expected = Buffer.from(hashHex, 'hex')
    const actual = (await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length)) as Buffer
    return expected.length === actual.length && timingSafeEqual(expected, actual)
  }

  private makeToken(user: { id: string; email: string }, purpose: TokenPurpose) {
    const lifetime = purpose === 'access' ? 15 * 60 : 30 * 24 * 60 * 60
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')
    const payload = Buffer.from(JSON.stringify({ sub: user.id, email: user.email, purpose, exp: Math.floor(Date.now() / 1000) + lifetime })).toString('base64url')
    const body = `${header}.${payload}`
    return `${body}.${createHmac('sha256', this.secret(purpose)).update(body).digest('base64url')}`
  }

  private sign(user: { id: string; email: string }) {
    return this.makeToken(user, 'access')
  }

  private signRefresh(user: { id: string; email: string }) {
    return this.makeToken(user, 'refresh')
  }

  private verifyToken(token: string, purpose: TokenPurpose): Claims {
    const [headerPart, payload, signature] = token.split('.')
    if (!headerPart || !payload || !signature) throw new UnauthorizedException('Invalid session.')
    const body = `${headerPart}.${payload}`
    const expected = createHmac('sha256', this.secret(purpose)).update(body).digest()
    let supplied: Buffer
    let header: { alg?: string; typ?: string }
    let claims: Claims
    try {
      supplied = Buffer.from(signature, 'base64url')
      header = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8')) as { alg?: string; typ?: string }
      claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Claims
    } catch {
      throw new UnauthorizedException('Invalid session.')
    }
    if (header.alg !== 'HS256' || header.typ !== 'JWT' || expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) throw new UnauthorizedException('Invalid session.')
    if (typeof claims.sub !== 'string' || typeof claims.email !== 'string' || typeof claims.exp !== 'number' || !Number.isFinite(claims.exp) || claims.purpose !== purpose || claims.exp <= Math.floor(Date.now() / 1000)) throw new UnauthorizedException('Session expired or has the wrong purpose.')
    return claims
  }

  verify(token: string): Claims {
    return this.verifyToken(token, 'access')
  }

  private verifyRefresh(token: string): Claims {
    return this.verifyToken(token, 'refresh')
  }

  private tokenHash(token: string) {
    return createHash('sha256').update(token).digest('hex')
  }

  private async issueSession(user: { id: string; email: string }) {
    const refreshToken = this.signRefresh(user)
    await this.prisma.session.create({ data: { userId: user.id, tokenHash: this.tokenHash(refreshToken), expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) } })
    return { token: this.sign(user), refreshToken }
  }

  async refresh(token: string) {
    const claims = this.verifyRefresh(token)
    const tokenHash = this.tokenHash(token)
    const now = new Date()
    const session = await this.prisma.session.findFirst({ where: { userId: claims.sub, tokenHash, revokedAt: null, expiresAt: { gt: now } }, select: { id: true } })
    if (!session) throw new UnauthorizedException('Refresh session is expired, revoked, or already rotated.')
    const user = await this.prisma.user.findUnique({ where: { id: claims.sub }, select: { id: true, email: true } })
    if (!user) throw new UnauthorizedException('Account no longer exists.')
    const refreshToken = this.signRefresh(user)
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
    const rotated = await this.prisma.session.updateMany({ where: { id: session.id, tokenHash, revokedAt: null, expiresAt: { gt: now } }, data: { tokenHash: this.tokenHash(refreshToken), expiresAt } })
    if (rotated.count !== 1) throw new UnauthorizedException('Refresh session has already been rotated.')
    return { token: this.sign(user), refreshToken }
  }

  async revokeRefresh(token?: string) {
    if (!token) return
    try {
      this.verifyRefresh(token)
      await this.prisma.session.updateMany({ where: { tokenHash: this.tokenHash(token), revokedAt: null }, data: { revokedAt: new Date() } })
    } catch {
      return
    }
  }

  async register(input: { name: string; email: string; password: string; workspaceName: string }) {
    const email = input.email.trim().toLowerCase()
    this.secret('access')
    this.secret('refresh')
    if (!/^\S+@\S+\.\S+$/.test(email) || input.password.length < 12 || input.password.length > 128 || input.name.trim().length < 2 || input.name.length > 160 || input.workspaceName.trim().length < 2 || input.workspaceName.length > 120) {
      throw new ConflictException('Enter a valid name, workspace, email, and password (12–128 characters).')
    }
    if (await this.prisma.user.findUnique({ where: { email } })) throw new ConflictException('An account with this email already exists.')
    const passwordHash = await this.hashPassword(input.password)
    const slugBase = input.workspaceName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'workspace'
    const workspace = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({ data: { email, name: input.name.trim(), passwordHash } })
      let slug = slugBase
      while (await tx.workspace.findUnique({ where: { slug } })) slug = `${slugBase}-${randomBytes(3).toString('hex')}`
      const created = await tx.workspace.create({ data: { name: input.workspaceName.trim(), slug, members: { create: { userId: user.id, role: 'OWNER' } }, subscription: { create: { plan: 'free' } } } })
      return { user: { id: user.id, email: user.email, name: user.name }, workspace: { id: created.id, name: created.name, slug: created.slug } }
    })
    const session = await this.issueSession(workspace.user)
    return { ...workspace, ...session }
  }

  async login(emailInput: string, password: string) {
    this.secret('access')
    this.secret('refresh')
    const user = await this.prisma.user.findUnique({ where: { email: emailInput.trim().toLowerCase() } })
    if (!user || !(await this.verifyPassword(password, user.passwordHash))) throw new UnauthorizedException('Email or password is incorrect.')
    const session = await this.issueSession(user)
    return { user: { id: user.id, email: user.email, name: user.name }, ...session }
  }

  async currentUser(id: string) {
    const user = await this.prisma.user.findUnique({ where: { id }, select: { id: true, email: true, name: true, memberships: { select: { role: true, workspace: { select: { id: true, name: true, slug: true } } } } } })
    if (!user) throw new UnauthorizedException('Account no longer exists.')
    return user
  }
}
