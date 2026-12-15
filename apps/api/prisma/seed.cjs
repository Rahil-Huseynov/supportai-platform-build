const { PrismaClient } = require('@prisma/client')
const { randomBytes, scryptSync } = require('node:crypto')

const prisma = new PrismaClient()

async function main() {
  const email = process.env.SEED_USER_EMAIL?.trim().toLowerCase()
  const password = process.env.SEED_USER_PASSWORD
  const name = process.env.SEED_USER_NAME?.trim() || 'Workspace Owner'
  const workspaceName = process.env.SEED_WORKSPACE_NAME?.trim() || 'SupportAI Workspace'
  if (!email && !password) {
    console.info('Seed skipped: set SEED_USER_EMAIL and SEED_USER_PASSWORD to create an initial owner account.')
    return
  }
  if (!email || !/^\S+@\S+\.\S+$/.test(email) || !password || password.length < 12 || password.length > 128) {
    throw new Error('Seed requires a valid SEED_USER_EMAIL and a SEED_USER_PASSWORD between 12 and 128 characters.')
  }
  const salt = randomBytes(16)
  const hash = scryptSync(password, salt, 64).toString('hex')
  const passwordHash = `scrypt:${salt.toString('hex')}:${hash}`
  const user = await prisma.user.upsert({ where: { email }, update: { name, passwordHash }, create: { email, name, passwordHash } })
  const slug = `seed-${email.split('@')[0].toLowerCase().replace(/[^a-z0-9]+/g, '-')}`.slice(0, 55)
  const workspace = await prisma.workspace.upsert({ where: { slug }, update: { name: workspaceName }, create: { name: workspaceName, slug } })
  await prisma.workspaceMember.upsert({ where: { workspaceId_userId: { workspaceId: workspace.id, userId: user.id } }, update: { role: 'OWNER' }, create: { workspaceId: workspace.id, userId: user.id, role: 'OWNER' } })
  await prisma.subscription.upsert({ where: { workspaceId: workspace.id }, update: {}, create: { workspaceId: workspace.id, plan: 'free' } })
  console.info(`Seeded owner ${email} in workspace ${workspace.slug}.`)
}

main().catch((error) => { console.error(error); process.exitCode = 1 }).finally(() => prisma.$disconnect())
