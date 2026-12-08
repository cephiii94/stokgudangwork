import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { isS3StorageConfigured } from '@/lib/db/config';

export const ALLOWED_RESI_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export const MAX_RESI_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

const LOCAL_UPLOAD_ROOT = path.join(process.cwd(), 'data', 'uploads');

let cachedS3Client: S3Client | null = null;

export function getS3Client(): S3Client | null {
  if (!isS3StorageConfigured()) return null;
  if (cachedS3Client) return cachedS3Client;

  cachedS3Client = new S3Client({
    region: process.env.S3_REGION?.trim() || 'us-east-1',
    endpoint: process.env.S3_ENDPOINT!.trim(),
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== 'false',
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID!.trim(),
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY!.trim(),
    },
  });

  return cachedS3Client;
}

export function getS3BucketName(): string {
  return process.env.S3_BUCKET?.trim() || '';
}

function sanitizeFilename(filename: string): string {
  const base = path.basename(filename || 'resi');
  return base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
}

function formatNameSegment(
  raw: string | undefined,
  fallback: string,
  maxLength = 32
): string {
  const cleaned = (raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return fallback;
  return cleaned
    .split(' ')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join('_')
    .slice(0, maxLength);
}

function formatDateDots(isoDate: string | undefined): string {
  const m = (isoDate ?? '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) {
    const now = new Date();
    return `${String(now.getDate()).padStart(2, '0')}.${String(
      now.getMonth() + 1
    ).padStart(2, '0')}.${now.getFullYear()}`;
  }
  return `${m[3]}.${m[2]}.${m[1]}`;
}

function inferExtension(filename: string, mimeType: string): string {
  const extFromName = path.extname(filename).toLowerCase();
  if (extFromName && extFromName.length <= 6) return extFromName;
  switch (mimeType) {
    case 'image/jpeg':
      return '.jpg';
    case 'image/png':
      return '.png';
    case 'image/webp':
      return '.webp';
    case 'application/pdf':
      return '.pdf';
    default:
      return '.bin';
  }
}

export interface UploadedReceiptResult {
  key: string;
  filename: string;
  mimeType: string;
  size: number;
  storage: 's3' | 'local';
}

export async function uploadReceiptToStorage(params: {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  paymentCode?: string;
  spv?: string;
  canvasserName?: string;
  paymentDate?: string;
  senderName?: string;
  transferDate?: string;
  productId?: string;
}): Promise<UploadedReceiptResult> {
  const {
    buffer,
    filename,
    mimeType,
    paymentCode,
    spv,
    canvasserName,
    paymentDate,
    senderName,
    transferDate,
    productId,
  } = params;

  if (
    !ALLOWED_RESI_MIME_TYPES.includes(
      mimeType as (typeof ALLOWED_RESI_MIME_TYPES)[number]
    )
  ) {
    throw new Error(
      'Format file tidak didukung. Gunakan JPG, PNG, WebP, atau PDF.'
    );
  }

  if (buffer.byteLength === 0) {
    throw new Error('File resi kosong.');
  }

  if (buffer.byteLength > MAX_RESI_SIZE_BYTES) {
    throw new Error('Ukuran file resi maksimal 10 MB.');
  }

  // Folder S3 per /spv/tgl/file-bukti-payment.ext
  const spvFolder = formatNameSegment(spv, 'Tanpa_SPV', 48);
  const isoDateMatch = (paymentDate ?? '')
    .trim()
    .match(/^(\d{4}-\d{2}-\d{2})/);
  const dateFolder = isoDateMatch
    ? isoDateMatch[1]
    : new Date().toISOString().slice(0, 10);

  const safeOriginal = sanitizeFilename(filename);
  const ext = inferExtension(safeOriginal, mimeType);
  const uniqueSuffix = crypto.randomBytes(2).toString('hex'); // 4 karakter anti-bentrok

  let structuredFileName: string;
  let displayFileName: string;

  if (canvasserName && senderName) {
    const cvsPart = formatNameSegment(canvasserName, 'Canvasser', 32);
    const payDatePart = formatDateDots(paymentDate);
    const senderPart = formatNameSegment(senderName, 'Pengirim', 32);
    const tfDatePart = formatDateDots(transferDate);
    const prodPart = (productId ?? '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 16);

    const baseName = `${cvsPart}-${payDatePart}-${senderPart}-${tfDatePart}`;
    displayFileName = prodPart ? `${baseName}-${prodPart}${ext}` : `${baseName}${ext}`;
    structuredFileName = prodPart
      ? `${baseName}-${prodPart}-${uniqueSuffix}${ext}`
      : `${baseName}-${uniqueSuffix}${ext}`;
  } else {
    const codePrefix = (paymentCode || 'PAY').replace(/[^a-zA-Z0-9_-]/g, '');
    displayFileName = safeOriginal;
    structuredFileName = `${codePrefix}-${crypto
      .randomBytes(6)
      .toString('hex')}${ext}`;
  }

  const key = `payments/${spvFolder}/${dateFolder}/${structuredFileName}`;

  const s3 = getS3Client();
  const bucket = getS3BucketName();

  if (s3 && bucket) {
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: buffer,
        ContentType: mimeType,
        Metadata: {
          originalFilename: encodeURIComponent(safeOriginal),
          spv: encodeURIComponent(spv || ''),
          canvasser: encodeURIComponent(canvasserName || ''),
          sender: encodeURIComponent(senderName || ''),
          paymentDate: paymentDate || '',
          transferDate: transferDate || '',
        },
      })
    );

    return {
      key,
      filename: displayFileName,
      mimeType,
      size: buffer.byteLength,
      storage: 's3',
    };
  }

  // Fallback lokal (dev mode sebelum S3 cloudra.id diisi di .env.local)
  const localFilePath = resolveSafeLocalPath(key);
  await fs.mkdir(path.dirname(localFilePath), { recursive: true });
  await fs.writeFile(localFilePath, buffer);

  return {
    key,
    filename: displayFileName,
    mimeType,
    size: buffer.byteLength,
    storage: 'local',
  };
}

export async function getReceiptPresignedUrl(
  key: string,
  storage: 's3' | 'local' | null | undefined,
  expiresInSeconds = 600
): Promise<string | null> {
  if (!key) return null;

  if (storage === 'local') {
    return `/api/payments/resi?key=${encodeURIComponent(key)}&raw=1`;
  }

  const publicBase = process.env.S3_PUBLIC_URL?.trim();
  if (publicBase) {
    return `${publicBase.replace(/\/$/, '')}/${key}`;
  }

  const s3 = getS3Client();
  const bucket = getS3BucketName();
  if (!s3 || !bucket) {
    return `/api/payments/resi?key=${encodeURIComponent(key)}&raw=1`;
  }

  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: key,
  });

  return getSignedUrl(s3, command, { expiresIn: expiresInSeconds });
}

export async function deleteReceiptFromStorage(
  key: string | null | undefined,
  storage: 's3' | 'local' | null | undefined
): Promise<void> {
  if (!key) return;

  if (storage === 'local') {
    try {
      const localFilePath = resolveSafeLocalPath(key);
      await fs.unlink(localFilePath);
    } catch {
      // ignore if already removed
    }
    return;
  }

  const s3 = getS3Client();
  const bucket = getS3BucketName();
  if (!s3 || !bucket) return;

  try {
    await s3.send(
      new DeleteObjectCommand({
        Bucket: bucket,
        Key: key,
      })
    );
  } catch (err) {
    console.error('[S3 delete error]', err);
  }
}

export function resolveSafeLocalPath(key: string): string {
  const normalized = path.normalize(key).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = path.resolve(LOCAL_UPLOAD_ROOT, normalized);
  if (!fullPath.startsWith(path.resolve(LOCAL_UPLOAD_ROOT))) {
    throw new Error('Invalid storage key path');
  }
  return fullPath;
}

export async function readLocalReceiptFile(
  key: string
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  try {
    const filePath = resolveSafeLocalPath(key);
    const buffer = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const mimeMap: Record<string, string> = {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.webp': 'image/webp',
      '.pdf': 'application/pdf',
    };
    return {
      buffer,
      mimeType: mimeMap[ext] || 'application/octet-stream',
    };
  } catch {
    return null;
  }
}
