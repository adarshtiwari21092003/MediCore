
import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { pool } from './db';
import { auth, allow, audit, Role } from './security';

export const app = express();
const getJwtSecret = (): string => {
  const secret = process.env.JWT_SECRET;

  if (!secret) {
    throw new Error('JWT_SECRET environment variable is required');
  }

  return secret;
};

app.use(helmet());
app.use(cors({ origin: true }));
app.use(express.json({ limit: '1mb' }));

app.use((req, _res, next) => {
  req.requestId = req.header('x-request-id') || crypto.randomUUID();
  next();
});

app.get('/health', (_req, res) => {
  res.json({ success: true, service: 'medicore-api' });
});

const asyncRoute = (
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>
) =>
  (req: Request, res: Response, next: NextFunction) =>
    Promise.resolve(fn(req, res, next)).catch(next);

// LOGIN
app.post('/api/v1/auth/login', asyncRoute(async (req, res) => {
  const input = z.object({
    email: z.string().email(),
    password: z.string().min(8)
  }).parse(req.body);

  const result = await pool.query(
    'SELECT id,email,password_hash,role,patient_id,active FROM users WHERE email=$1',
    [input.email.toLowerCase()]
  );

  const user = result.rows[0];

  if (
    !user ||
    !user.active ||
    !(await bcrypt.compare(input.password, user.password_hash))
  ) {
    return res.status(401).json({
      error: {
        code: 'INVALID_CREDENTIALS',
        message: 'Email or password is incorrect'
      }
    });
  }

  const payload = {
    id: user.id,
    email: user.email,
    role: user.role as Role,
    patientId: user.patient_id || undefined
  };

  const token = jwt.sign(
    payload,
    getJwtSecret(),
    { expiresIn: 3600 }
  );

  await audit(req, 'auth.login', 'user', user.id);

  return res.json({
    token,
    user: {
      id: user.id,
      email: user.email,
      role: user.role
    }
  });
}));

// PUBLIC PATIENT REGISTRATION
app.post('/api/v1/auth/register', asyncRoute(async (req, res) => {
  const input = z.object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().email().transform(value => value.toLowerCase()),
    password: z.string().min(8).max(72),
    phone: z.string().trim().max(30).optional(),
    dateOfBirth: z.string().optional()
  }).parse(req.body);

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const passwordHash = await bcrypt.hash(input.password, 10);

    const mrn = `MC-${crypto.randomUUID()
      .replace(/-/g, '')
      .slice(0, 12)
      .toUpperCase()}`;

    const patientResult = await client.query(
      `INSERT INTO patients
       (medical_record_number, full_name, date_of_birth, phone, email)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [
        mrn,
        input.fullName,
        input.dateOfBirth || null,
        input.phone || null,
        input.email
      ]
    );

    const patientId = patientResult.rows[0].id;

    const userResult = await client.query(
      `INSERT INTO users
       (email, password_hash, full_name, role, patient_id)
       VALUES ($1, $2, $3, 'patient', $4)
       RETURNING id, email, role`,
      [
        input.email,
        passwordHash,
        input.fullName,
        patientId
      ]
    );

    const user = userResult.rows[0];

    await client.query(
      `INSERT INTO audit_logs
       (actor_id, action, resource_type, resource_id, request_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        user.id,
        'auth.register',
        'user',
        user.id,
        req.requestId || null
      ]
    );

    await client.query('COMMIT');

    const token = jwt.sign(
      {
        id: user.id,
        email: user.email,
        role: 'patient' as Role,
        patientId
      },
      getJwtSecret(),
      { expiresIn: 3600 }
    );

    return res.status(201).json({
      token,
      user,
      message: 'Patient account created successfully'
    });

  } catch (error: unknown) {
    await client.query('ROLLBACK');

    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === '23505'
    ) {
      return res.status(409).json({
        error: {
          code: 'EMAIL_ALREADY_EXISTS',
          message: 'An account with this email already exists'
        }
      });
    }

    throw error;

  } finally {
    client.release();
  }
}));

// CURRENT USER
app.get('/api/v1/me', auth, (req, res) => {
  res.json({ user: req.user });
});

// PATIENTS
app.get(
  '/api/v1/patients',
  auth,
  allow('admin', 'doctor', 'nurse', 'receptionist', 'billing_officer', 'lab_technician'),
  asyncRoute(async (req, res) => {
    const limit = Math.min(Number(req.query.limit) || 20, 100);
    const offset = Math.max(Number(req.query.offset) || 0, 0);

    const r = await pool.query(
      `SELECT id,medical_record_number,full_name,date_of_birth,phone,email,created_at
       FROM patients
       ORDER BY created_at DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    );

    res.json({
      data: r.rows,
      pagination: { limit, offset }
    });
  })
);

app.post(
  '/api/v1/patients',
  auth,
  allow('admin', 'receptionist'),
  asyncRoute(async (req, res) => {
    const body = z.object({
      medicalRecordNumber: z.string().min(3).max(30),
      fullName: z.string().min(2).max(120),
      dateOfBirth: z.string().optional(),
      phone: z.string().max(30).optional(),
      email: z.string().email().optional()
    }).parse(req.body);

    const r = await pool.query(
      `INSERT INTO patients
       (medical_record_number,full_name,date_of_birth,phone,email)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING id,medical_record_number,full_name,date_of_birth,phone,email`,
      [
        body.medicalRecordNumber,
        body.fullName,
        body.dateOfBirth || null,
        body.phone || null,
        body.email || null
      ]
    );

    await audit(req, 'patient.create', 'patient', r.rows[0].id);

    res.status(201).json({ data: r.rows[0] });
  })
);

// PROVIDERS
app.get('/api/v1/providers', auth, asyncRoute(async (_req, res) => {
  const r = await pool.query(
    `SELECT p.id,p.specialty,u.full_name,d.name AS department
     FROM providers p
     JOIN users u ON u.id=p.user_id
     LEFT JOIN departments d ON d.id=p.department_id
     WHERE p.active=true
     ORDER BY u.full_name`
  );

  res.json({ data: r.rows });
}));

// APPOINTMENTS
app.get('/api/v1/appointments', auth, asyncRoute(async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 20, 100);
  const offset = Math.max(Number(req.query.offset) || 0, 0);

  const patientFilter =
    req.user!.role === 'patient' ? 'AND a.patient_id=$3' : '';

  const params: unknown[] = [limit, offset];

  if (req.user!.role === 'patient') {
    params.push(
      req.user!.patientId || '00000000-0000-0000-0000-000000000000'
    );
  }

  const r = await pool.query(
    `SELECT a.*,pt.full_name AS patient_name,u.full_name AS provider_name
     FROM appointments a
     JOIN patients pt ON pt.id=a.patient_id
     JOIN providers p ON p.id=a.provider_id
     JOIN users u ON u.id=p.user_id
     WHERE 1=1 ${patientFilter}
     ORDER BY a.starts_at DESC
     LIMIT $1 OFFSET $2`,
    params
  );

  res.json({
    data: r.rows,
    pagination: { limit, offset }
  });
}));

app.post(
  '/api/v1/appointments',
  auth,
  allow('admin', 'receptionist', 'patient'),
  asyncRoute(async (req, res) => {
    const body = z.object({
      patientId: z.string().uuid().optional(),
      providerId: z.string().uuid(),
      startsAt: z.string().datetime(),
      endsAt: z.string().datetime(),
      reason: z.string().max(300).optional()
    }).parse(req.body);

    const patientId =
      req.user!.role === 'patient'
        ? req.user!.patientId
        : body.patientId;

    if (!patientId) {
      return res.status(400).json({
        error: {
          code: 'PATIENT_REQUIRED',
          message: 'Patient is required'
        }
      });
    }

    const start = new Date(body.startsAt);
    const end = new Date(body.endsAt);

    if (end <= start) {
      return res.status(400).json({
        error: {
          code: 'INVALID_TIME_RANGE',
          message: 'End time must be after start time'
        }
      });
    }

    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      await client.query(
        'SELECT pg_advisory_xact_lock(hashtext($1))',
        [body.providerId]
      );

      const clash = await client.query(
        `SELECT id FROM appointments
         WHERE provider_id=$1
         AND status NOT IN ('cancelled')
         AND starts_at < $3
         AND ends_at > $2
         LIMIT 1`,
        [body.providerId, start, end]
      );

      if (clash.rowCount) {
        await client.query('ROLLBACK');

        return res.status(409).json({
          error: {
            code: 'APPOINTMENT_CONFLICT',
            message: 'Provider already has an appointment in this time range'
          }
        });
      }

      const r = await client.query(
        `INSERT INTO appointments
         (patient_id,provider_id,starts_at,ends_at,reason,created_by)
         VALUES ($1,$2,$3,$4,$5,$6)
         RETURNING *`,
        [
          patientId,
          body.providerId,
          start,
          end,
          body.reason || null,
          req.user!.id
        ]
      );

      await client.query('COMMIT');

      await audit(
        req,
        'appointment.create',
        'appointment',
        r.rows[0].id
      );

      res.status(201).json({ data: r.rows[0] });

    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  })
);

app.patch(
  '/api/v1/appointments/:id/cancel',
  auth,
  allow('admin', 'receptionist', 'patient'),
  asyncRoute(async (req, res) => {
    const r = await pool.query(
      `UPDATE appointments
       SET status='cancelled'
       WHERE id=$1
       AND ($2='admin' OR $2='receptionist' OR patient_id=$3)
       RETURNING *`,
      [
        req.params.id,
        req.user!.role,
        req.user!.patientId || null
      ]
    );

    if (!r.rowCount) {
      return res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: 'Appointment not found or not accessible'
        }
      });
    }

    await audit(
      req,
      'appointment.cancel',
      'appointment',
      String(req.params.id)
    );

    res.json({ data: r.rows[0] });
  })
);

// ENCOUNTERS
app.post(
  '/api/v1/encounters',
  auth,
  allow('admin', 'doctor', 'nurse'),
  asyncRoute(async (req, res) => {
    const b = z.object({
      patientId: z.string().uuid(),
      providerId: z.string().uuid(),
      appointmentId: z.string().uuid().optional(),
      notes: z.string().max(5000).optional()
    }).parse(req.body);

    const r = await pool.query(
      `INSERT INTO encounters
       (patient_id,provider_id,appointment_id,notes)
       VALUES ($1,$2,$3,$4)
       RETURNING *`,
      [
        b.patientId,
        b.providerId,
        b.appointmentId || null,
        b.notes || null
      ]
    );

    await audit(req, 'encounter.create', 'encounter', r.rows[0].id);

    res.status(201).json({ data: r.rows[0] });
  })
);

// PRESCRIPTIONS
app.post(
  '/api/v1/prescriptions',
  auth,
  allow('admin', 'doctor'),
  asyncRoute(async (req, res) => {
    const b = z.object({
      encounterId: z.string().uuid(),
      medicationName: z.string().min(2),
      instructions: z.string().min(2).max(1000)
    }).parse(req.body);

    const r = await pool.query(
      `INSERT INTO prescriptions
       (encounter_id,medication_name,instructions)
       VALUES ($1,$2,$3)
       RETURNING *`,
      [b.encounterId, b.medicationName, b.instructions]
    );

    await audit(req, 'prescription.create', 'prescription', r.rows[0].id);

    res.status(201).json({ data: r.rows[0] });
  })
);

// LAB ORDERS
app.post(
  '/api/v1/lab-orders',
  auth,
  allow('admin', 'doctor', 'nurse'),
  asyncRoute(async (req, res) => {
    const b = z.object({
      encounterId: z.string().uuid(),
      testName: z.string().min(2).max(120)
    }).parse(req.body);

    const r = await pool.query(
      `INSERT INTO lab_orders (encounter_id,test_name)
       VALUES ($1,$2)
       RETURNING *`,
      [b.encounterId, b.testName]
    );

    await audit(req, 'lab_order.create', 'lab_order', r.rows[0].id);

    res.status(201).json({ data: r.rows[0] });
  })
);

// LAB RESULTS
app.post(
  '/api/v1/lab-results',
  auth,
  allow('admin', 'lab_technician'),
  asyncRoute(async (req, res) => {
    const b = z.object({
      labOrderId: z.string().uuid(),
      value: z.string().min(1).max(200),
      unit: z.string().max(30).optional(),
      referenceMetadata: z.record(z.unknown()).optional()
    }).parse(req.body);

    const r = await pool.query(
      `INSERT INTO lab_results
       (lab_order_id,value,unit,reference_metadata)
       VALUES ($1,$2,$3,$4)
       RETURNING *`,
      [
        b.labOrderId,
        b.value,
        b.unit || null,
        JSON.stringify(b.referenceMetadata || {})
      ]
    );

    await pool.query(
      "UPDATE lab_orders SET status='completed' WHERE id=$1",
      [b.labOrderId]
    );

    await audit(req, 'lab_result.create', 'lab_result', r.rows[0].id);

    res.status(201).json({ data: r.rows[0] });
  })
);

// INVOICES
app.post(
  '/api/v1/invoices',
  auth,
  allow('admin', 'billing_officer'),
  asyncRoute(async (req, res) => {
    const b = z.object({
      patientId: z.string().uuid(),
      amountCents: z.number().int().nonnegative(),
      description: z.string().min(2).max(300)
    }).parse(req.body);

    const r = await pool.query(
      `INSERT INTO invoices
       (patient_id,amount_cents,description)
       VALUES ($1,$2,$3)
       RETURNING *`,
      [b.patientId, b.amountCents, b.description]
    );

    await audit(req, 'invoice.create', 'invoice', r.rows[0].id);

    res.status(201).json({ data: r.rows[0] });
  })
);

// CONSENTS
app.post(
  '/api/v1/consents',
  auth,
  allow('admin', 'receptionist', 'patient'),
  asyncRoute(async (req, res) => {
    const b = z.object({
      patientId: z.string().uuid().optional(),
      purpose: z.string().min(3).max(200),
      granted: z.boolean()
    }).parse(req.body);

    const pid =
      req.user!.role === 'patient'
        ? req.user!.patientId
        : b.patientId;

    if (!pid) {
      return res.status(400).json({
        error: {
          code: 'PATIENT_REQUIRED',
          message: 'Patient is required'
        }
      });
    }

    const r = await pool.query(
      `INSERT INTO consents
       (patient_id,purpose,granted,recorded_by)
       VALUES ($1,$2,$3,$4)
       RETURNING *`,
      [pid, b.purpose, b.granted, req.user!.id]
    );

    await audit(req, 'consent.record', 'consent', r.rows[0].id);

    res.status(201).json({ data: r.rows[0] });
  })
);

// AUDIT LOGS
app.get(
  '/api/v1/audit-logs',
  auth,
  allow('admin'),
  asyncRoute(async (_req, res) => {
    const r = await pool.query(
      `SELECT id,actor_id,action,resource_type,resource_id,request_id,created_at
       FROM audit_logs
       ORDER BY created_at DESC
       LIMIT 100`
    );

    res.json({ data: r.rows });
  })
);

// FHIR PATIENT
app.get(
  '/api/v1/fhir/Patient/:id',
  auth,
  allow('admin', 'doctor', 'nurse', 'receptionist'),
  asyncRoute(async (req, res) => {
    const r = await pool.query(
      `SELECT id,medical_record_number,full_name,date_of_birth
       FROM patients
       WHERE id=$1`,
      [req.params.id]
    );

    if (!r.rowCount) {
      return res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: 'Patient not found'
        }
      });
    }

    const p = r.rows[0];

    res.json({
      resourceType: 'Patient',
      id: p.id,
      identifier: [{ value: p.medical_record_number }],
      name: [{ text: p.full_name }],
      birthDate: p.date_of_birth
    });
  })
);

// CENTRAL ERROR HANDLER
app.use((
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
) => {
  if (err instanceof z.ZodError) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: err.issues.map(i => ({
          path: i.path,
          message: i.message
        })),
        requestId: req.requestId
      }
    });
  }

  console.error(JSON.stringify({
    level: 'error',
    requestId: req.requestId,
    message: err instanceof Error ? err.message : 'Unknown error'
  }));

  return res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred',
      requestId: req.requestId
    }
  });
});
