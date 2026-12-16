import { z } from 'zod'

export const idSchema = z.string().uuid()
export const workspaceRoleSchema = z.enum(['OWNER', 'ADMIN', 'AGENT', 'VIEWER'])
export const createWorkspaceSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().toLowerCase().min(2).max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
})
export const createAgentSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).default(''),
  instructions: z.string().trim().min(10).max(12000),
  isEnabled: z.boolean().default(false),
})
export const createConversationMessageSchema = z.object({
  conversationId: idSchema,
  content: z.string().trim().min(1).max(12000),
})
export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>
export type CreateAgentInput = z.infer<typeof createAgentSchema>
export type CreateConversationMessageInput = z.infer<typeof createConversationMessageSchema>
