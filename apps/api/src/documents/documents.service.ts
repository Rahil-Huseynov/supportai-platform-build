import { BadRequestException, Injectable, OnModuleDestroy, OnModuleInit, PayloadTooLargeException, ServiceUnavailableException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { PrismaService } from '../prisma/prisma.service'
import { Queue, Worker } from 'bullmq'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import * as path from 'node:path'
import { PDFParse } from 'pdf-parse'
import mammoth from 'mammoth'

const QUEUE_NAME = 'supportai-document-processing'
type JobData = { documentId: string; sourceId: string; workspaceId: string; filePath: string; extension: string }

function redisConnection(urlText: string) {
  const url = new URL(urlText)
  return { host: url.hostname, port: Number(url.port || 6379), username: url.username ? decodeURIComponent(url.username) : undefined, password: url.password ? decodeURIComponent(url.password) : undefined, db: url.pathname.length > 1 ? Number(url.pathname.slice(1)) : 0, maxRetriesPerRequest: null, ...(url.protocol === 'rediss:' ? { tls: {} } : {}) }
}

@Injectable()
export class DocumentsService implements OnModuleInit, OnModuleDestroy {
  private queue?: Queue<JobData>
  private worker?: Worker<JobData>
  private readonly storagePath: string
  private readonly redisUrl?: string

  constructor(private readonly prisma: PrismaService, config: ConfigService) {
    this.storagePath = config.get<string>('STORAGE_LOCAL_PATH') || path.join(process.cwd(), '.supportai-storage')
    this.redisUrl = config.get<string>('REDIS_URL')
  }

  async onModuleInit() {
    if (!this.redisUrl) return
    const connection = redisConnection(this.redisUrl)
    this.queue = new Queue<JobData>(QUEUE_NAME, { connection })
    this.worker = new Worker<JobData>(QUEUE_NAME, async (job) => this.process(job.data), { connection, concurrency: 2 })
  }

  async onModuleDestroy() {
    await Promise.all([this.worker?.close(), this.queue?.close()])
  }

  private async extract(filePath: string, extension: string) {
    const buffer = await readFile(filePath)
    if (extension === '.txt') return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
    if (extension === '.docx') return (await mammoth.extractRawText({ buffer })).value
    const parser = new PDFParse({ data: buffer })
    try { return (await parser.getText()).text } finally { await parser.destroy() }
  }

  private async embed(texts: string[]) {
    const key = process.env.OPENAI_API_KEY
    if (!key) throw new Error('OPENAI_API_KEY is not configured.')
    const response = await fetch('https://api.openai.com/v1/embeddings', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'text-embedding-3-small', input: texts, dimensions: 1536 }), signal: AbortSignal.timeout(30_000) })
    if (!response.ok) throw new Error(`Embedding provider returned status ${response.status}.`)
    const result = await response.json() as { data?: Array<{ index: number; embedding: number[] }> }
    if (!result.data || result.data.length !== texts.length) throw new Error('Embedding provider returned an incomplete result.')
    return result.data.map((item) => {
      if (item.embedding.length !== 1536 || item.embedding.some((value) => !Number.isFinite(value))) throw new Error('Embedding provider returned an invalid vector.')
      return `[${item.embedding.join(',')}]`
    })
  }

  private chunk(text: string) {
    const normalized = text.replace(/\u0000/g, '').replace(/[ \t]+/g, ' ').trim()
    const output: string[] = []
    const size = 1200
    const overlap = 150
    for (let start = 0; start < normalized.length && output.length < 5000; start += size - overlap) {
      const chunk = normalized.slice(start, start + size).trim()
      if (chunk) output.push(chunk)
    }
    return output
  }

  private async process(data: JobData) {
    try {
      const content = await this.extract(data.filePath, data.extension)
      const parts = this.chunk(content)
      if (!parts.length) throw new Error('No readable text was found in this document.')
      await this.prisma.documentChunk.deleteMany({ where: { documentId: data.documentId } })
      for (let start = 0; start < parts.length; start += 50) {
        const batch = parts.slice(start, start + 50)
        const vectors = await this.embed(batch)
        await this.prisma.$transaction(async (tx) => {
          await tx.documentChunk.createMany({ data: batch.map((chunk, offset) => ({ documentId: data.documentId, chunkIndex: start + offset, content: chunk })) })
          const rows = await tx.documentChunk.findMany({ where: { documentId: data.documentId, chunkIndex: { gte: start, lt: start + batch.length } }, orderBy: { chunkIndex: 'asc' }, select: { id: true } })
          await Promise.all(rows.map((row, index) => tx.$executeRaw`UPDATE document_chunks SET embedding = ${vectors[index]}::vector WHERE id = ${row.id}::uuid`))
        })
      }
      await this.prisma.knowledgeSource.update({ where: { id: data.sourceId }, data: { status: 'READY' } })
    } catch (error) {
      await this.prisma.knowledgeSource.update({ where: { id: data.sourceId }, data: { status: 'FAILED' } }).catch(() => undefined)
      throw error
    }
  }

  async upload(input: { workspaceId: string; name: string; agentId?: string; file: Express.Multer.File }) {
    if (!this.queue) throw new ServiceUnavailableException('Document processing requires REDIS_URL. Configure Redis and restart the API.')
    if (input.agentId && !(await this.prisma.agent.findFirst({ where: { id: input.agentId, workspaceId: input.workspaceId }, select: { id: true } }))) throw new BadRequestException('Agent does not belong to this workspace.')
    const originalName = path.basename(input.name || input.file.originalname).slice(0, 255)
    const extension = path.extname(originalName).toLowerCase()
    const type = extension === '.pdf' ? 'PDF' : extension === '.docx' ? 'DOCX' : extension === '.txt' ? 'TXT' : null
    if (!type) throw new BadRequestException('Only PDF, DOCX, and TXT documents are supported.')
    if (input.file.size > 10 * 1024 * 1024) throw new PayloadTooLargeException('Documents must be 10 MB or smaller.')
    if (type === 'PDF' && input.file.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') throw new BadRequestException('The uploaded file is not a valid PDF.')
    if (type === 'DOCX' && input.file.buffer.subarray(0, 4).toString('hex') !== '504b0304') throw new BadRequestException('The uploaded file is not a valid DOCX archive.')
    if (type === 'TXT') {
      try { new TextDecoder('utf-8', { fatal: true }).decode(input.file.buffer) } catch { throw new BadRequestException('Text documents must use valid UTF-8 encoding.') }
      if (input.file.buffer.includes(0)) throw new BadRequestException('Binary files cannot be uploaded as text.')
    }
    await mkdir(this.storagePath, { recursive: true })
    const key = `${randomUUID()}${extension}`
    const filePath = path.join(this.storagePath, key)
    await writeFile(filePath, input.file.buffer, { flag: 'wx', mode: 0o600 })
    let sourceId: string | undefined
    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const source = await tx.knowledgeSource.create({ data: { workspaceId: input.workspaceId, agentId: input.agentId, name: originalName, type, status: 'PROCESSING' } })
        const document = await tx.document.create({ data: { workspaceId: input.workspaceId, sourceId: source.id, name: originalName, storageKey: key, mimeType: input.file.mimetype, sizeBytes: BigInt(input.file.size) } })
        return { source, document }
      })
      sourceId = result.source.id
      await this.queue.add('process', { documentId: result.document.id, sourceId: result.source.id, workspaceId: input.workspaceId, filePath, extension }, { attempts: 3, backoff: { type: 'exponential', delay: 1000 }, removeOnComplete: 100, removeOnFail: 1000 })
      return { source: result.source, document: { ...result.document, sizeBytes: result.document.sizeBytes.toString() } }
    } catch (error) {
      if (sourceId) await this.prisma.knowledgeSource.deleteMany({ where: { id: sourceId, workspaceId: input.workspaceId } }).catch(() => undefined)
      await unlink(filePath).catch(() => undefined)
      throw error
    }
  }
}
