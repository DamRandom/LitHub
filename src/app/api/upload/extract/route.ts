import { NextResponse } from 'next/server'
import { writeFile, unlink } from 'fs/promises'
import os from 'os'
import path from 'path'
import crypto from 'crypto'
import { getSessionUser } from '@/lib/auth-jwt'
import {
  buildUserStorageKey,
  getContentTypeForExtension,
  getStorageProvider,
  parseAndValidateStorageKey,
  sanitizeFilename,
  StorageNotConfiguredError,
  type StorageProvider,
} from '@/lib/storage'
import {
  detectSafeCoverImage,
  MAX_BOOK_FILE_BYTES,
  MAX_COVER_FILE_BYTES,
  validateBookMagicBytes,
} from '@/lib/validation'

function cleanStr(s: unknown): string {
  if (typeof s !== 'string') return ''
  return s.replace(/\0/g, '').trim()
}

async function extractEpubMeta(
  buffer: Buffer,
  usuario: string,
  provider: StorageProvider
) {
  // epub2 requires a filesystem path; use an isolated temp file in os.tmpdir() and always clean it up
  const tmpFile = path.join(os.tmpdir(), `lithub-epub-${crypto.randomBytes(8).toString('hex')}.epub`)
  try {
    await writeFile(tmpFile, buffer)

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const EPub = require('epub2').EPub
    const epub = new EPub(tmpFile)
    await new Promise<void>((resolve, reject) => {
      epub.on('end', resolve)
      epub.on('error', reject)
      epub.parse()
    })
    const meta = epub.metadata || {}

    let coverUrl: string | null = null
    try {
      let coverId: string | null = meta.cover || (epub as unknown as { cover?: string }).cover || null
      if (!coverId && epub.manifest) {
        const manifestItems = Object.values(epub.manifest) as Array<{
          id?: string
          href?: string
          'media-type'?: string
          properties?: string
        }>
        const coverItem = manifestItems.find((item) => {
          const isImg = item['media-type']?.startsWith('image/')
          const hasCoverInId = item.id?.toLowerCase().includes('cover')
          const hasCoverInHref = item.href?.toLowerCase().includes('cover')
          const isCoverProp = item.properties === 'cover-image'
          return isImg && (hasCoverInId || hasCoverInHref || isCoverProp)
        })
        if (coverItem && coverItem.id) {
          coverId = coverItem.id
        }
      }

      if (coverId) {
        const coverData = await new Promise<{ data: Buffer; mimeType: string }>((resolve, reject) => {
          epub.getImage(coverId as string, (err: Error, data: Buffer, mimeType: string) => {
            if (err || !data) reject(err)
            else resolve({ data, mimeType })
          })
        })

        // XSS & size protection: validate cover via magic bytes (strictly JPEG/PNG/WebP/GIF — blocks SVG/HTML)
        if (coverData?.data && coverData.data.length <= MAX_COVER_FILE_BYTES) {
          const safeImage = detectSafeCoverImage(coverData.data)
          if (safeImage) {
            const coverName = sanitizeFilename('cover', safeImage.ext)
            const coverKey = buildUserStorageKey(usuario, 'covers', coverName)
            const storedCover = await provider.put(coverKey, coverData.data, safeImage.mime)
            coverUrl = storedCover.url
          }
        }
      }
    } catch {
      /* No safe cover found or failed to extract */
    }

    let estimatedPages: number | null = meta.pages ? parseInt(meta.pages, 10) : null
    if (estimatedPages !== null && Number.isNaN(estimatedPages)) {
      estimatedPages = null
    }
    if (!estimatedPages && epub.flow && Array.isArray(epub.flow) && epub.flow.length > 0) {
      estimatedPages = Math.max(1, epub.flow.length * 12)
    }

    return {
      title: cleanStr(meta.title),
      author: cleanStr(meta.creator || meta.author),
      description: cleanStr(meta.description),
      isbn: cleanStr(meta.ISBN || meta.isbn || meta.identifier),
      language: cleanStr(meta.language),
      publisher: cleanStr(meta.publisher),
      pages: estimatedPages,
      coverImage: coverUrl,
    }
  } catch (err) {
    console.warn('epub2 extraction failed:', err)
    return null
  } finally {
    await unlink(tmpFile).catch(() => {})
  }
}

async function extractPdfMeta(buffer: Buffer) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pdfParseMod = require('pdf-parse')

    // Support pdf-parse v2 (PDFParse class) and v1 (default callable function)
    if (typeof pdfParseMod?.PDFParse === 'function') {
      const parser = new pdfParseMod.PDFParse({ data: buffer })
      const infoResult = await parser.getInfo().catch(() => null)
      const info = infoResult?.info || {}
      const totalPages = typeof infoResult?.total === 'number' ? infoResult.total : null
      await parser.destroy?.().catch(() => {})
      return {
        title: cleanStr(info.Title),
        author: cleanStr(info.Author),
        description: cleanStr(info.Subject),
        isbn: '',
        language: '',
        publisher: cleanStr(info.Creator || info.Producer),
        pages: totalPages,
        coverImage: null as string | null,
      }
    }

    if (typeof pdfParseMod === 'function') {
      const data = await pdfParseMod(buffer)
      const info = data.info || {}
      return {
        title: cleanStr(info.Title),
        author: cleanStr(info.Author),
        description: cleanStr(info.Subject),
        isbn: '',
        language: '',
        publisher: cleanStr(info.Creator || info.Producer),
        pages: data.numpages || null,
        coverImage: null as string | null,
      }
    }

    return null
  } catch (err) {
    console.warn('pdf-parse extraction failed:', err)
    return null
  }
}

function fallbackFromFilename(filename: string) {
  let clean = filename.replace(/\.(pdf|epub)$/i, '')
  clean = clean.replace(/^\d+[-_]/, '')
  clean = clean.replace(/(_z_library|_1lib|_z_lib|zlibrary).*$/i, '')
  clean = clean.replace(/_/g, ' ').trim()

  let title = clean
  let author = ''
  if (clean.includes(' - ')) {
    const parts = clean.split(' - ')
    author = parts[0].trim()
    title = parts.slice(1).join(' - ').trim()
  } else if (/ by /i.test(clean)) {
    const parts = clean.split(/ by /i)
    title = parts[0].trim()
    author = parts[1].trim()
  }
  return { title, author }
}

export async function POST(req: Request) {
  try {
    const user = await getSessionUser()
    if (!user) {
      return NextResponse.json({ success: false, message: 'Unauthorized.' }, { status: 401 })
    }

    const provider = getStorageProvider()
    const contentTypeHeader = (req.headers.get('content-type') || '').toLowerCase()

    let buffer: Buffer
    let ext: 'epub' | 'pdf'
    let originalName: string
    let storedUrl: string

    if (contentTypeHeader.includes('application/json')) {
      // R2 / direct-upload extraction mode: accepts `{ key, originalFilename? }` JSON (~80 bytes)
      // so EPUB/PDF files > 4.5 MB NEVER hit Vercel's serverless request-body limit.
      const body = await req.json().catch(() => null)
      if (!body || typeof body !== 'object' || typeof (body as { key?: unknown }).key !== 'string') {
        return NextResponse.json({ success: false, message: 'Storage key is required.' }, { status: 400 })
      }
      const rawKey = (body as { key: string }).key.trim()
      const parsed = parseAndValidateStorageKey(rawKey.split('/'))
      if (!parsed || parsed.category !== 'books') {
        return NextResponse.json({ success: false, message: 'Invalid book storage key.' }, { status: 400 })
      }
      // Strict ownership check: never allow extracting metadata from another user's files
      if (parsed.usuario !== user.usuario) {
        return NextResponse.json({ success: false, message: 'Forbidden.' }, { status: 403 })
      }

      const keyExt = parsed.filename.split('.').pop()?.toLowerCase()
      if (keyExt !== 'epub' && keyExt !== 'pdf') {
        return NextResponse.json(
          { success: false, message: 'Only PDF and EPUB files are supported.' },
          { status: 400 }
        )
      }

      const retrieved = await provider.get(parsed.key)
      if (!retrieved) {
        return NextResponse.json({ success: false, message: 'Uploaded file not found.' }, { status: 404 })
      }
      if (retrieved.buffer.length <= 0 || retrieved.buffer.length > MAX_BOOK_FILE_BYTES) {
        await provider.delete(parsed.key).catch(() => {})
        return NextResponse.json(
          {
            success: false,
            message: `File size must be between 1 byte and ${MAX_BOOK_FILE_BYTES / (1024 * 1024)} MB.`,
          },
          { status: 413 }
        )
      }
      if (!validateBookMagicBytes(retrieved.buffer, keyExt)) {
        await provider.delete(parsed.key).catch(() => {})
        return NextResponse.json(
          {
            success: false,
            message: `Uploaded file content does not match a valid ${keyExt.toUpperCase()} file.`,
          },
          { status: 400 }
        )
      }

      buffer = retrieved.buffer
      ext = keyExt
      originalName =
        typeof (body as { originalFilename?: unknown }).originalFilename === 'string' &&
        (body as { originalFilename: string }).originalFilename.trim()
          ? (body as { originalFilename: string }).originalFilename.trim()
          : parsed.filename
      storedUrl = `/api/files/${parsed.key}`
    } else {
      const formData = await req.formData()
      const file = formData.get('file') as File | null
      if (!file) {
        return NextResponse.json({ success: false, message: 'No file provided.' }, { status: 400 })
      }

      if (file.size <= 0 || file.size > MAX_BOOK_FILE_BYTES) {
        return NextResponse.json(
          {
            success: false,
            message: `File size must be between 1 byte and ${MAX_BOOK_FILE_BYTES / (1024 * 1024)} MB.`,
          },
          { status: 413 }
        )
      }

      const fileExt = file.name.split('.').pop()?.toLowerCase()
      if (fileExt !== 'epub' && fileExt !== 'pdf') {
        return NextResponse.json(
          { success: false, message: 'Only PDF and EPUB files are supported.' },
          { status: 400 }
        )
      }

      const bytes = await file.arrayBuffer()
      buffer = Buffer.from(bytes)

      if (!validateBookMagicBytes(buffer, fileExt)) {
        return NextResponse.json(
          {
            success: false,
            message: `Uploaded file content does not match a valid ${fileExt.toUpperCase()} file.`,
          },
          { status: 400 }
        )
      }

      const safeFileName = sanitizeFilename(file.name, fileExt)
      const key = buildUserStorageKey(user.usuario, 'books', safeFileName)
      const contentType = getContentTypeForExtension(fileExt)
      const stored = await provider.put(key, buffer, contentType)

      ext = fileExt
      originalName = file.name
      storedUrl = stored.url
    }

    let meta =
      ext === 'epub'
        ? await extractEpubMeta(buffer, user.usuario, provider)
        : await extractPdfMeta(buffer)

    const fallback = fallbackFromFilename(originalName)
    if (!meta) {
      meta = {
        title: fallback.title,
        author: fallback.author,
        description: '',
        isbn: '',
        language: '',
        publisher: '',
        pages: null,
        coverImage: null,
      }
    } else {
      if (!meta.title) meta.title = fallback.title
      if (!meta.author) meta.author = fallback.author
    }

    return NextResponse.json({
      success: true,
      fileUrl: storedUrl,
      format: ext,
      meta: {
        title: meta.title,
        author: meta.author,
        description: meta.description || '',
        isbn: meta.isbn || '',
        language: meta.language || '',
        publisher: meta.publisher || '',
        pages: meta.pages,
        coverImage: meta.coverImage || null,
      },
    })
  } catch (error) {
    if (error instanceof StorageNotConfiguredError) {
      return NextResponse.json({ success: false, message: error.message }, { status: 501 })
    }
    console.error('Error in extract route:', error)
    return NextResponse.json({ success: false, message: 'Error processing file.' }, { status: 500 })
  }
}
