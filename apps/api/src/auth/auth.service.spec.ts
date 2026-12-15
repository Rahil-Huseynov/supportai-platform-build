import { UnauthorizedException } from '@nestjs/common'
import type { ConfigService } from '@nestjs/config'
import type { PrismaService } from '../prisma/prisma.service'
import { AuthService } from './auth.service'

describe('AuthService session tokens', () => {
  const secret = 'test-secret-with-at-least-thirty-two-characters-long'
  const service = new AuthService({} as PrismaService, { get: (key: string) => key === 'JWT_SECRET' ? secret : undefined } as unknown as ConfigService)

  it('verifies a signed, unexpired session', () => {
    const token = (service as unknown as { sign: (user: { id: string; email: string }) => string }).sign({ id: 'b3f3abef-0c26-4aa4-b1c7-b30e930ec0c6', email: 'person@example.test' })
    expect(service.verify(token)).toMatchObject({ sub: 'b3f3abef-0c26-4aa4-b1c7-b30e930ec0c6', email: 'person@example.test' })
  })

  it('rejects tampered and malformed tokens', () => {
    expect(() => service.verify('header.payload.invalid')).toThrow(UnauthorizedException)
    expect(() => service.verify('')).toThrow(UnauthorizedException)
  })

  it('fails closed with a server configuration error when the signing secret is missing', () => {
    const unconfigured = new AuthService({} as PrismaService, { get: () => undefined } as unknown as ConfigService)
    expect(() => unconfigured.verify('a.b.c')).toThrow('Authentication server configuration is invalid')
  })
})
