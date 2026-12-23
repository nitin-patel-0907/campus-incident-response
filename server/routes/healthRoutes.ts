import { Router, type Request, type Response } from 'express';

export function createHealthRouter() {
  const router = Router();

  router.get(['/health', '/api/health'], (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}
