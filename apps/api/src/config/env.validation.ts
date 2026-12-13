import { plainToInstance } from 'class-transformer'
import { IsInt, IsOptional, IsString, Max, Min, validateSync } from 'class-validator'

class Environment {
  @IsInt() @Min(1) @Max(65535) @IsOptional() PORT = 4000
  @IsString() @IsOptional() WEB_ORIGIN = 'http://localhost:3000'
  @IsString() @IsOptional() DATABASE_URL?: string
  @IsString() @IsOptional() REDIS_URL?: string
  @IsString() @IsOptional() OPENAI_API_KEY?: string
  @IsString() @IsOptional() JWT_SECRET?: string
  @IsString() @IsOptional() JWT_REFRESH_SECRET?: string
}

export function validateEnvironment(config: Record<string, unknown>) {
  const environment = plainToInstance(Environment, config, { enableImplicitConversion: true })
  const errors = validateSync(environment, { skipMissingProperties: false })
  if (errors.length) throw new Error(`Invalid environment configuration: ${errors.map((error) => error.property).join(', ')}`)
  return environment
}
