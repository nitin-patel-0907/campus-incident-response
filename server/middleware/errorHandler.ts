import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';

export function apiErrorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'Image file exceeds the 10 MB size limit.' });
    }
    return res.status(400).json({ error: `Upload error: ${err.message}` });
  }

  const status =
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    typeof (err as { status?: unknown }).status === 'number'
      ? (err as { status: number }).status
      : 500;

  const message =
    status >= 400 && status < 500 && err instanceof Error
      ? err.message
      : 'An unexpected server error occurred.';

  if (status >= 500) {
    const errName = err instanceof Error ? err.name : 'UnknownError';
    console.error('[api error]', errName);
  }

  return res.status(status).json({ error: message });
}
