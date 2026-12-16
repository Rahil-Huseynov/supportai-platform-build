import { Type, plainToInstance } from 'class-transformer'
import { IsInt, IsOptional, IsString, Matches, Max, Min, MinLength, validateSync } from 'class-validator'

class Environment {
  @Type(() => Number) @IsInt() @Min(1) @Max(65535) PORT = 4000
  @IsString() @Matches(/^https?:\/\/[^\s,]+$/) WEB_ORIGIN = 'http://localhost:3000'
  @IsString() @Matches(/^postgres(?:ql)?:\/\/\S+$/) DATABASE_URL!: string
  @IsOptional() @IsString() @Matches(/^rediss?:\/\/\S+$/) REDIS_URL?: string
  @IsOptional() @IsString() OPENAI_API_KEY?: string
  @IsString() @MinLength(32) JWT_SECRET!: string
  @IsString() @MinLength(32) JWT_REFRESH_SECRET!: string
}

export function validateEnvironment(config: Record<string, unknown>) {
  const environment = plainToInstance(Environment, config, { enableImplicitConversion: true })
  const errors = validateSync(environment, { skipMissingProperties: false })
  if (errors.length) throw new Error(`Invalid environment configuration: ${errors.map((error) => error.property).join(', ')}`)
  return environment
}
