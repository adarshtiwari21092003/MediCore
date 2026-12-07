import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { pool } from './db';

export type Role = 'patient'|'receptionist'|'doctor'|'nurse'|'lab_technician'|'billing_officer'|'admin';
export type AuthUser = { id: string; email: string; role: Role; patientId?: string };
declare global { namespace Express { interface Request { user?: AuthUser; requestId?: string } } }

export function auth(req: Request, res: Response, next: NextFunction) {
  const token = req.header('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Login required', requestId: req.requestId } });
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET || 'unsafe-local-secret') as AuthUser;
    next();
  } catch {
    return res.status(401).json({ error: { code: 'INVALID_TOKEN', message: 'Session is invalid or expired', requestId: req.requestId } });
  }
}
export const allow = (...roles: Role[]) => (req: Request, res: Response, next: NextFunction) => {
  if (!req.user || !roles.includes(req.user.role)) return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'You do not have permission', requestId: req.requestId } });
  next();
};
export async function audit(req: Request, action: string, type: string, id?: string, metadata: object = {}) {
  await pool.query(
    'INSERT INTO audit_logs(actor_id,action,resource_type,resource_id,request_id,metadata) VALUES($1,$2,$3,$4,$5,$6)',
    [req.user?.id || null, action, type, id || null, req.requestId || null, JSON.stringify(metadata)]
  );
}
