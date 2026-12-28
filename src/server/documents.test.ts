import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_DOCUMENT_BYTES,
  sanitizeFileName,
  formatFileSize,
  buildContentDisposition,
  parseAndValidateUploadedDocument,
  decodeStoredDocument,
  sanitizeDocumentForApi,
} from './documents.ts';
import type { DocumentRecord } from '../types/index.ts';

const SAMPLE_PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'utf8');
const SAMPLE_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
]);

test('sanitizeFileName strips traversal and preserves Arabic/safe filenames', () => {
  assert.equal(sanitizeFileName('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeFileName('C:\\fakepath\\Plan Facade.pdf'), 'Plan_Facade.pdf');
  assert.equal(sanitizeFileName('مخطط الكتلة 2026.pdf'), 'مخطط_الكتلة_2026.pdf');
  assert.equal(sanitizeFileName('..hidden'), 'hidden');
});

test('parseAndValidateUploadedDocument accepts valid PDF and PNG uploads', () => {
  const pdfResult = parseAndValidateUploadedDocument({
    fileName: '../plans/Plan_de_masse.pdf',
    mimeType: 'application/pdf',
    contentBase64: SAMPLE_PDF_BYTES.toString('base64'),
  });
  assert.equal(pdfResult.ok, true);
  if (pdfResult.ok) {
    assert.equal(pdfResult.value.fileName, 'Plan_de_masse.pdf');
    assert.equal(pdfResult.value.mimeType, 'application/pdf');
    assert.equal(pdfResult.value.fileSizeBytes, SAMPLE_PDF_BYTES.length);
    assert.ok(pdfResult.value.fileDataUrl.startsWith('data:application/pdf;base64,'));
  }

  const pngResult = parseAndValidateUploadedDocument({
    fileName: 'facade.png',
    fileDataUrl: `data:image/png;base64,${SAMPLE_PNG_BYTES.toString('base64')}`,
  });
  assert.equal(pngResult.ok, true);
  if (pngResult.ok) {
    assert.equal(pngResult.value.mimeType, 'image/png');
    assert.equal(pngResult.value.fileSizeBytes, SAMPLE_PNG_BYTES.length);
  }
});

test('parseAndValidateUploadedDocument rejects missing, empty, oversized, spoofed, and dangerous files', () => {
  // Missing bytes
  const missing = parseAndValidateUploadedDocument({ fileName: 'empty.pdf' });
  assert.equal(missing.ok, false);

  // Empty buffer
  const empty = parseAndValidateUploadedDocument({
    fileName: 'empty.pdf',
    mimeType: 'application/pdf',
    contentBase64: '',
  });
  assert.equal(empty.ok, false);

  // Dangerous extension (HTML / SVG / EXE)
  const html = parseAndValidateUploadedDocument({
    fileName: 'xss.html',
    mimeType: 'text/html',
    contentBase64: Buffer.from('<script>alert(1)</script>').toString('base64'),
  });
  assert.equal(html.ok, false);

  const svg = parseAndValidateUploadedDocument({
    fileName: 'icon.svg',
    mimeType: 'image/svg+xml',
    contentBase64: Buffer.from('<svg onload="alert(1)"/>').toString('base64'),
  });
  assert.equal(svg.ok, false);

  // Spoofed magic bytes (text payload claiming to be PDF)
  const spoofedPdf = parseAndValidateUploadedDocument({
    fileName: 'fake.pdf',
    mimeType: 'application/pdf',
    contentBase64: Buffer.from('NOT A REAL PDF').toString('base64'),
  });
  assert.equal(spoofedPdf.ok, false);

  // HTML disguised as .txt
  const htmlTxt = parseAndValidateUploadedDocument({
    fileName: 'notes.txt',
    mimeType: 'text/plain',
    contentBase64: Buffer.from('<html><body>hello</body></html>').toString('base64'),
  });
  assert.equal(htmlTxt.ok, false);

  // Oversized > 5MB
  const oversized = parseAndValidateUploadedDocument({
    fileName: 'huge.pdf',
    mimeType: 'application/pdf',
    contentBase64: Buffer.alloc(MAX_DOCUMENT_BYTES + 10, 0x25).toString('base64'),
  });
  assert.equal(oversized.ok, false);
});

test('decodeStoredDocument & sanitizeDocumentForApi preserve bytes and strip heavy payload from lists', () => {
  const doc: DocumentRecord = {
    id: 'doc-test-1',
    fileId: 'fil-1',
    title: 'مخطط',
    docType: 'plans',
    fileName: 'plan.pdf',
    fileSize: formatFileSize(SAMPLE_PDF_BYTES.length),
    fileSizeBytes: SAMPLE_PDF_BYTES.length,
    mimeType: 'application/pdf',
    fileDataUrl: `data:application/pdf;base64,${SAMPLE_PDF_BYTES.toString('base64')}`,
    isPublishedToClient: true,
    isDeliveredFile: false,
    uploadedBy: 'المسير',
    createdAt: '2026-04-01T10:00:00Z',
  };

  const apiMeta = sanitizeDocumentForApi(doc);
  assert.equal('fileDataUrl' in apiMeta, false);
  assert.equal(apiMeta.hasFileContent, true);
  assert.equal(apiMeta.mimeType, 'application/pdf');

  const decoded = decodeStoredDocument(doc);
  assert.ok(decoded);
  assert.equal(Buffer.compare(decoded.buffer, SAMPLE_PDF_BYTES), 0);
  assert.equal(decoded.mimeType, 'application/pdf');

  // Legacy doc without fileDataUrl
  const legacy: DocumentRecord = {
    ...doc,
    id: 'doc-legacy',
    fileDataUrl: undefined,
  };
  assert.equal(sanitizeDocumentForApi(legacy).hasFileContent, false);
  assert.equal(decodeStoredDocument(legacy), null);
});

test('buildContentDisposition uses inline only for PDF/images and forces attachment for other types', () => {
  const pdfInline = buildContentDisposition('inline', 'plan 2026.pdf', 'application/pdf');
  assert.ok(pdfInline.startsWith('inline; filename="plan_2026.pdf"; filename*=UTF-8\'\''));

  const txtInlineAttempt = buildContentDisposition('inline', 'notes.txt', 'text/plain');
  assert.ok(txtInlineAttempt.startsWith('attachment;'));
});
