import path from 'node:path';
import type { BlobStore } from './blobstore/types.ts';
import type { DocumentRecord } from '../types/index.ts';

export const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024; // 15 MB

export const FINANCIAL_DOC_TYPES = new Set([
  'contract',
  'receipt',
  'situation',
  'invoice',
  'financial',
]);

export const ALLOWED_DOC_TYPES = new Set([
  'plans',
  'permit_doc',
  'contract',
  'situation',
  'photo',
  'receipt',
  'invoice',
  'financial',
  'other',
]);

export function canUserAccessDocument(
  doc: Pick<DocumentRecord, 'docType' | 'title'>,
  role: string | undefined
): boolean {
  if (!role) return false;
  if (role === 'manager' || role === 'finance') return true;
  if (!FINANCIAL_DOC_TYPES.has(doc.docType)) return true;
  // workshop_lead may access 'situation' documents only (never contract, receipt, invoice, financial)
  if (role === 'workshop_lead' && doc.docType === 'situation') return true;
  return false;
}

interface ExtensionRule {
  mimes: string[];
  magicCheck?: (buf: Buffer) => boolean;
  inlinePreview: boolean;
}

function isLikelyPlainText(buf: Buffer): boolean {
  if (buf.length === 0) return false;
  // Reject NUL bytes (binary disguising as text)
  const checkLen = Math.min(buf.length, 4096);
  for (let i = 0; i < checkLen; i++) {
    if (buf[i] === 0) return false;
  }
  const head = buf.subarray(0, Math.min(buf.length, 512)).toString('utf8').trimStart().toLowerCase();
  // Block HTML/SVG/XML scriptable markup disguised as .txt or .csv
  if (
    head.startsWith('<!doctype html') ||
    head.startsWith('<html') ||
    head.startsWith('<svg') ||
    head.startsWith('<script')
  ) {
    return false;
  }
  return true;
}

const ALLOWED_EXTENSION_RULES: Record<string, ExtensionRule> = {
  '.pdf': {
    mimes: ['application/pdf'],
    magicCheck: (buf) => buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-',
    inlinePreview: true,
  },
  '.png': {
    mimes: ['image/png'],
    magicCheck: (buf) =>
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a,
    inlinePreview: true,
  },
  '.jpg': {
    mimes: ['image/jpeg', 'image/pjpeg'],
    magicCheck: (buf) => buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
    inlinePreview: true,
  },
  '.jpeg': {
    mimes: ['image/jpeg', 'image/pjpeg'],
    magicCheck: (buf) => buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
    inlinePreview: true,
  },
  '.webp': {
    mimes: ['image/webp'],
    magicCheck: (buf) =>
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP',
    inlinePreview: true,
  },
  '.gif': {
    mimes: ['image/gif'],
    magicCheck: (buf) => {
      if (buf.length < 6) return false;
      const head = buf.subarray(0, 6).toString('ascii');
      return head === 'GIF87a' || head === 'GIF89a';
    },
    inlinePreview: true,
  },
  '.txt': {
    mimes: ['text/plain'],
    magicCheck: isLikelyPlainText,
    inlinePreview: false,
  },
  '.csv': {
    mimes: ['text/csv', 'application/csv', 'text/plain'],
    magicCheck: isLikelyPlainText,
    inlinePreview: false,
  },
  '.doc': {
    mimes: ['application/msword'],
    magicCheck: (buf) =>
      buf.length >= 8 &&
      buf[0] === 0xd0 &&
      buf[1] === 0xcf &&
      buf[2] === 0x11 &&
      buf[3] === 0xe0 &&
      buf[4] === 0xa1 &&
      buf[5] === 0xb1 &&
      buf[6] === 0x1a &&
      buf[7] === 0xe1,
    inlinePreview: false,
  },
  '.xls': {
    mimes: ['application/vnd.ms-excel'],
    magicCheck: (buf) =>
      buf.length >= 8 &&
      buf[0] === 0xd0 &&
      buf[1] === 0xcf &&
      buf[2] === 0x11 &&
      buf[3] === 0xe0 &&
      buf[4] === 0xa1 &&
      buf[5] === 0xb1 &&
      buf[6] === 0x1a &&
      buf[7] === 0xe1,
    inlinePreview: false,
  },
  '.docx': {
    mimes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    magicCheck: (buf) =>
      buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04,
    inlinePreview: false,
  },
  '.xlsx': {
    mimes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    magicCheck: (buf) =>
      buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04,
    inlinePreview: false,
  },
  '.dwg': {
    mimes: [
      'application/acad',
      'application/x-acad',
      'application/autocad_dwg',
      'image/vnd.dwg',
      'application/octet-stream',
    ],
    magicCheck: (buf) => buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'AC10',
    inlinePreview: false,
  },
  '.dxf': {
    mimes: ['application/dxf', 'image/vnd.dxf', 'text/plain', 'application/octet-stream'],
    magicCheck: isLikelyPlainText,
    inlinePreview: false,
  },
};

export function sanitizeFileName(rawName: string): string {
  const base = path.posix.basename(String(rawName || '').replace(/\\/g, '/'));
  // Remove control chars, quotes, path characters, leading dots
  const cleaned = base
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^\.+/, '')
    .trim();

  if (!cleaned) return 'document';
  if (cleaned.length <= 180) return cleaned;

  const ext = path.posix.extname(cleaned);
  const stem = cleaned.slice(0, Math.max(1, 180 - ext.length));
  return `${stem}${ext}`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function isInlinePreviewMime(mimeType?: string): boolean {
  if (!mimeType) return false;
  const normalized = mimeType.toLowerCase().split(';')[0].trim();
  return (
    normalized === 'application/pdf' ||
    normalized === 'image/png' ||
    normalized === 'image/jpeg' ||
    normalized === 'image/pjpeg' ||
    normalized === 'image/webp' ||
    normalized === 'image/gif'
  );
}

export function buildContentDisposition(mode: 'inline' | 'attachment', fileName: string, mimeType?: string): string {
  const effectiveMode = mode === 'inline' && isInlinePreviewMime(mimeType) ? 'inline' : 'attachment';
  const safeName = sanitizeFileName(fileName);
  const asciiFallback = safeName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || 'document';
  const encoded = encodeURIComponent(safeName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${effectiveMode}; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

export interface ParsedUploadedDocument {
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  fileSize: string;
  fileDataUrl: string;
  /** The decoded bytes: this is what gets stored in the blob store. */
  buffer: Buffer;
}

export function parseAndValidateUploadedDocument(input: {
  fileName?: string;
  mimeType?: string;
  fileDataUrl?: string;
  contentBase64?: string;
}): { ok: true; value: ParsedUploadedDocument } | { ok: false; error: string } {
  const rawName = String(input.fileName || '').trim();
  if (!rawName) {
    return { ok: false, error: 'اسم الملف المرفق مطلوب' };
  }

  const safeName = sanitizeFileName(rawName);
  const ext = path.posix.extname(safeName).toLowerCase();
  const rule = ALLOWED_EXTENSION_RULES[ext];
  if (!rule) {
    return {
      ok: false,
      error: 'صيغة الملف غير مدعومة. الصيغ المسموحة: PDF، الصور (PNG/JPG/WEBP)، المستندات (DOCX/XLSX/TXT/CSV)، ومخططات DWG/DXF',
    };
  }

  let declaredMime = String(input.mimeType || '').toLowerCase().split(';')[0].trim();
  let base64Body = '';

  if (typeof input.fileDataUrl === 'string' && input.fileDataUrl.trim().length > 0) {
    const match = input.fileDataUrl.trim().match(/^data:([^;,]+)?(?:;[^,]+)*;base64,([A-Za-z0-9+/=\r\n]+)$/);
    if (!match) {
      return { ok: false, error: 'بيانات الملف المرفق غير صالحة (صيغة Base64 مطلوبة)' };
    }
    if (!declaredMime && match[1]) {
      declaredMime = match[1].toLowerCase().trim();
    }
    base64Body = match[2].replace(/\s+/g, '');
  } else if (typeof input.contentBase64 === 'string' && input.contentBase64.trim().length > 0) {
    const cleaned = input.contentBase64.trim().replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/=]+$/.test(cleaned)) {
      return { ok: false, error: 'بيانات الملف المرفق غير صالحة' };
    }
    base64Body = cleaned;
  } else {
    return { ok: false, error: 'يرجى إرفاق ملف حقيقي للوثيقة قبل الحفظ' };
  }

  // Quick size estimation before Buffer allocation to avoid oversized decodes
  const estimatedBytes = Math.floor((base64Body.length * 3) / 4);
  if (estimatedBytes > MAX_DOCUMENT_BYTES + 4) {
    return { ok: false, error: 'حجم الملف يتجاوز الحد الأقصى المسموح به (5 ميغابايت)' };
  }

  const buffer = Buffer.from(base64Body, 'base64');
  if (buffer.length === 0) {
    return { ok: false, error: 'لا يمكن رفع ملف فارغ (0 بايت)' };
  }
  if (buffer.length > MAX_DOCUMENT_BYTES) {
    return { ok: false, error: 'حجم الملف يتجاوز الحد الأقصى المسموح به (5 ميغابايت)' };
  }

  // Re-verify strict base64 validity against decoded bytes (ignore padding normalization if small)
  const resolvedMime = declaredMime || rule.mimes[0];
  if (!rule.mimes.includes(resolvedMime)) {
    return {
      ok: false,
      error: `نوع الملف (${resolvedMime}) لا يطابق امتداد الملف (${ext})`,
    };
  }

  if (rule.magicCheck && !rule.magicCheck(buffer)) {
    return {
      ok: false,
      error: 'محتوى الملف الفعلي لا يطابق الصيغة المعلنة',
    };
  }

  const canonicalBase64 = buffer.toString('base64');
  return {
    ok: true,
    value: {
      fileName: safeName,
      mimeType: resolvedMime,
      fileSizeBytes: buffer.length,
      fileSize: formatFileSize(buffer.length),
      fileDataUrl: `data:${resolvedMime};base64,${canonicalBase64}`,
      buffer,
    },
  };
}

export function decodeStoredDocument(doc: DocumentRecord): {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
} | null {
  if (!doc.fileDataUrl || typeof doc.fileDataUrl !== 'string') {
    return null;
  }
  const match = doc.fileDataUrl.trim().match(/^data:([^;,]+)?(?:;[^,]+)*;base64,([A-Za-z0-9+/=\r\n]+)$/);
  if (!match) return null;
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (buffer.length === 0) return null;

  const safeName = sanitizeFileName(doc.fileName || doc.title || 'document');
  const ext = path.posix.extname(safeName).toLowerCase();
  const fallbackMime = ALLOWED_EXTENSION_RULES[ext]?.mimes[0] || 'application/octet-stream';
  const rawMime = (doc.mimeType || match[1] || fallbackMime).toLowerCase().split(';')[0].trim();
  // Never serve stored bytes as executable/HTML/SVG MIME
  const safeMime =
    rawMime.includes('html') || rawMime.includes('svg') || rawMime.includes('javascript')
      ? 'application/octet-stream'
      : rawMime;

  return {
    buffer,
    mimeType: safeMime,
    fileName: safeName,
  };
}

/**
 * Loads a document's bytes from the blob store (new documents) or from the legacy inline data URL
 * (documents not migrated yet). Applies the same filename / MIME safety rules as decodeStoredDocument.
 */
export async function loadStoredDocument(
  doc: DocumentRecord,
  store: BlobStore
): Promise<{ buffer: Buffer; mimeType: string; fileName: string } | null> {
  if (!doc.storageKey) return decodeStoredDocument(doc);

  const buffer = await store.get(doc.storageKey);
  if (!buffer || buffer.length === 0) return null;

  const safeName = sanitizeFileName(doc.fileName || doc.title || 'document');
  const ext = path.posix.extname(safeName).toLowerCase();
  const fallbackMime = ALLOWED_EXTENSION_RULES[ext]?.mimes[0] || 'application/octet-stream';
  const rawMime = (doc.mimeType || fallbackMime).toLowerCase().split(';')[0].trim();
  const safeMime =
    rawMime.includes('html') || rawMime.includes('svg') || rawMime.includes('javascript')
      ? 'application/octet-stream'
      : rawMime;
  return { buffer, mimeType: safeMime, fileName: safeName };
}

export function sanitizeDocumentForApi(doc: DocumentRecord): Omit<DocumentRecord, 'fileDataUrl' | 'storageKey'> & {
  hasFileContent: boolean;
} {
  const { fileDataUrl, storageKey, ...rest } = doc;
  const hasInline = Boolean(fileDataUrl && fileDataUrl.startsWith('data:') && fileDataUrl.includes(';base64,'));
  return {
    ...rest,
    hasFileContent: Boolean(storageKey) || hasInline,
  };
}
