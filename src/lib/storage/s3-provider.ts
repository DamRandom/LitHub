import crypto from 'crypto'
import path from 'path'
import { SAFE_CONTENT_TYPES, StorageNotConfiguredError } from './types'
import type {
  FileHeadResult,
  PresignedGetResult,
  PresignedPutResult,
  RetrievedFile,
  StorageProvider,
  StoredFileResult,
} from './types'

export interface S3Config {
  endpoint: string
  bucket: string
  region: string
  accessKeyId: string
  secretAccessKey: string
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex')
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest()
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  )
}

function encodeS3Path(key: string): string {
  return key
    .split('/')
    .map((segment) => encodeRfc3986(segment))
    .join('/')
}

/**
 * Private S3-compatible storage provider (Cloudflare R2, AWS S3, MinIO, Backblaze B2).
 *
 * Security properties:
 * - Bucket stays 100% private (no public URLs ever exposed).
 * - Every PUT / GET / HEAD / DELETE targets the exact object key with AWS Signature Version 4.
 * - Supports short-lived SigV4 query-string presigned URLs (GET <= 300s, PUT <= 300s)
 *   so large EPUB/PDF binaries can transfer directly between browser and Cloudflare R2
 *   without crossing Vercel's serverless bandwidth or ~4.5 MB body limit.
 * - No ambiguous prefix listing; files are addressed strictly by exact validated key.
 */
export class S3PrivateStorageProvider implements StorageProvider {
  readonly name = 's3-private'
  private readonly config: S3Config

  constructor(config?: Partial<S3Config>) {
    const endpoint = (config?.endpoint || process.env.S3_ENDPOINT || '').trim().replace(/\/+$/, '')
    const bucket = (config?.bucket || process.env.S3_BUCKET || '').trim()
    const region = (config?.region || process.env.S3_REGION || 'auto').trim()
    const accessKeyId = (config?.accessKeyId || process.env.S3_ACCESS_KEY_ID || '').trim()
    const secretAccessKey = (config?.secretAccessKey || process.env.S3_SECRET_ACCESS_KEY || '').trim()

    if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
      throw new StorageNotConfiguredError(
        'Private S3/R2 storage is not fully configured. Set STORAGE_PROVIDER=s3 (or r2) along with S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.'
      )
    }

    this.config = { endpoint, bucket, region, accessKeyId, secretAccessKey }
  }

  private signRequest(
    method: 'GET' | 'HEAD' | 'PUT' | 'DELETE',
    key: string,
    payloadHash: string,
    extraHeaders: Record<string, string> = {}
  ): { url: string; headers: Record<string, string> } {
    const encodedPath = `/${encodeRfc3986(this.config.bucket)}/${encodeS3Path(key)}`
    const urlObj = new URL(`${this.config.endpoint}${encodedPath}`)
    const host = urlObj.host

    const now = new Date()
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '')
    const dateStamp = amzDate.slice(0, 8)

    const headers: Record<string, string> = {
      host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      ...Object.fromEntries(
        Object.entries(extraHeaders).map(([k, v]) => [k.toLowerCase(), v.trim()])
      ),
    }

    const sortedKeys = Object.keys(headers).sort()
    const canonicalHeaders = sortedKeys.map((k) => `${k}:${headers[k]}\n`).join('')
    const signedHeaders = sortedKeys.join(';')

    const canonicalRequest = [
      method,
      encodedPath,
      '', // query string
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n')

    const credentialScope = `${dateStamp}/${this.config.region}/s3/aws4_request`
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join('\n')

    const kDate = hmacSha256(`AWS4${this.config.secretAccessKey}`, dateStamp)
    const kRegion = hmacSha256(kDate, this.config.region)
    const kService = hmacSha256(kRegion, 's3')
    const kSigning = hmacSha256(kService, 'aws4_request')
    const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex')

    const authorization = `AWS4-HMAC-SHA256 Credential=${this.config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`

    const outHeaders: Record<string, string> = { ...headers, authorization }
    delete outHeaders.host // fetch sets Host automatically from URL

    return { url: urlObj.toString(), headers: outHeaders }
  }

  private createPresignedUrl(
    method: 'GET' | 'PUT',
    key: string,
    ttlSeconds: number,
    headersToSign: Record<string, string> = {},
    nowDate: Date = new Date()
  ): { url: string; expiresAt: string; expiresInSeconds: number } {
    const safeTtl = Math.min(300, Math.max(15, Math.floor(ttlSeconds)))
    const encodedPath = `/${encodeRfc3986(this.config.bucket)}/${encodeS3Path(key)}`
    const urlObj = new URL(`${this.config.endpoint}${encodedPath}`)
    const host = urlObj.host

    const amzDate = nowDate.toISOString().replace(/[:-]|\.\d{3}/g, '')
    const dateStamp = amzDate.slice(0, 8)
    const credentialScope = `${dateStamp}/${this.config.region}/s3/aws4_request`

    const normalizedHeaders: Record<string, string> = {
      host,
      ...Object.fromEntries(
        Object.entries(headersToSign).map(([k, v]) => [k.toLowerCase(), v.trim()])
      ),
    }
    const sortedHeaderKeys = Object.keys(normalizedHeaders).sort()
    const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${normalizedHeaders[k]}\n`).join('')
    const signedHeaders = sortedHeaderKeys.join(';')

    const queryParams: Array<[string, string]> = [
      ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
      ['X-Amz-Credential', `${this.config.accessKeyId}/${credentialScope}`],
      ['X-Amz-Date', amzDate],
      ['X-Amz-Expires', String(safeTtl)],
      ['X-Amz-SignedHeaders', signedHeaders],
    ]
    queryParams.sort((a, b) => a[0].localeCompare(b[0]))
    const canonicalQueryString = queryParams
      .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
      .join('&')

    const canonicalRequest = [
      method,
      encodedPath,
      canonicalQueryString,
      canonicalHeaders,
      signedHeaders,
      'UNSIGNED-PAYLOAD',
    ].join('\n')

    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join('\n')

    const kDate = hmacSha256(`AWS4${this.config.secretAccessKey}`, dateStamp)
    const kRegion = hmacSha256(kDate, this.config.region)
    const kService = hmacSha256(kRegion, 's3')
    const kSigning = hmacSha256(kService, 'aws4_request')
    const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex')

    const finalUrl = `${this.config.endpoint}${encodedPath}?${canonicalQueryString}&X-Amz-Signature=${signature}`
    const expiresAt = new Date(nowDate.getTime() + safeTtl * 1000).toISOString()

    return { url: finalUrl, expiresAt, expiresInSeconds: safeTtl }
  }

  async getPresignedGetUrl(key: string, ttlSeconds: number = 60): Promise<PresignedGetResult> {
    return this.createPresignedUrl('GET', key, ttlSeconds)
  }

  async getPresignedPutUrl(
    key: string,
    contentType: string,
    _contentLength: number,
    ttlSeconds: number = 120
  ): Promise<PresignedPutResult> {
    // Browser Fetch API forbids setting `Content-Length` manually; sign ONLY `host` + `content-type`
    // for browser -> Cloudflare R2 compatibility. Exact size enforcement is verified pre-flight in
    // `/api/upload/presign` and post-upload via `provider.head(key)` in `/api/upload/confirm`.
    const requiredHeaders: Record<string, string> = {
      'content-type': contentType,
    }
    const signed = this.createPresignedUrl('PUT', key, ttlSeconds, requiredHeaders)
    return { ...signed, requiredHeaders }
  }

  async put(key: string, buffer: Buffer, contentType: string): Promise<StoredFileResult> {
    const payloadHash = sha256Hex(buffer)
    const { url, headers } = this.signRequest('PUT', key, payloadHash, {
      'content-type': contentType,
    })

    const res = await fetch(url, {
      method: 'PUT',
      headers,
      body: new Uint8Array(buffer),
    })

    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      throw new Error(`S3/R2 PUT failed (${res.status}): ${errText.slice(0, 300)}`)
    }

    return {
      key,
      url: `/api/files/${key}`,
      contentType,
      size: buffer.length,
    }
  }

  async get(key: string): Promise<RetrievedFile | null> {
    const emptyHash = sha256Hex('')
    const { url, headers } = this.signRequest('GET', key, emptyHash)

    const res = await fetch(url, { method: 'GET', headers })
    if (res.status === 404) return null
    if (!res.ok) {
      throw new Error(`S3/R2 GET failed (${res.status})`)
    }

    const arrayBuffer = await res.arrayBuffer()
    const ext = path.extname(key).slice(1).toLowerCase()
    const contentType = SAFE_CONTENT_TYPES[ext] || 'application/octet-stream'

    return {
      buffer: Buffer.from(arrayBuffer),
      contentType,
    }
  }

  async head(key: string): Promise<FileHeadResult | null> {
    const emptyHash = sha256Hex('')
    const { url, headers } = this.signRequest('HEAD', key, emptyHash)

    // Request identity encoding so Cloudflare/Node fetch never strips Content-Length via gzip negotiation
    const res = await fetch(url, {
      method: 'HEAD',
      headers: { ...headers, 'accept-encoding': 'identity' },
    })
    if (res.status === 404) return null
    if (!res.ok) {
      throw new Error(`S3/R2 HEAD failed (${res.status})`)
    }

    const ext = path.extname(key).slice(1).toLowerCase()
    const contentType =
      res.headers.get('content-type') || SAFE_CONTENT_TYPES[ext] || 'application/octet-stream'
    const size = Number(res.headers.get('content-length') || '0')
    const etag = res.headers.get('etag')

    return { contentType, size, etag }
  }

  async delete(key: string): Promise<void> {
    const emptyHash = sha256Hex('')
    const { url, headers } = this.signRequest('DELETE', key, emptyHash)

    const res = await fetch(url, { method: 'DELETE', headers })
    if (!res.ok && res.status !== 404) {
      throw new Error(`S3/R2 DELETE failed (${res.status})`)
    }
  }
}
