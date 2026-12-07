import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';

const { mockPoolQuery, mockClientQuery, mockRelease, mockConnect } =
  vi.hoisted(() => ({
    mockPoolQuery: vi.fn(),
    mockClientQuery: vi.fn(),
    mockRelease: vi.fn(),
    mockConnect: vi.fn()
  }));

vi.mock('./db', () => ({
  pool: {
    query: mockPoolQuery,
    connect: mockConnect
  }
}));

import { app } from './app';

describe('MediCore API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('exposes a health endpoint', async () => {
    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
  });

  it('rejects protected requests without a token', async () => {
    const response = await request(app).get('/api/v1/patients');

    expect(response.status).toBe(401);
  });

  it('rejects overlapping appointments with 409 conflict', async () => {
    const token = jwt.sign(
      {
        id: '11111111-1111-4111-8111-111111111111',
        email: 'admin@medicore.test',
        role: 'admin'
      },
      process.env.JWT_SECRET || 'unsafe-local-secret'
    );

    mockConnect.mockResolvedValue({
      query: mockClientQuery,
      release: mockRelease
    });

    mockClientQuery.mockResolvedValue({
      rows: [{ id: '22222222-2222-4222-8222-222222222222' }],
      rowCount: 1
    });

    const response = await request(app)
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${token}`)
      .send({
        patientId: 'dcdbdf4a-6752-4969-beae-a2fb070247b8',
        providerId: 'f6fefd64-1497-4087-9d91-6925711b4346',
        startsAt: '2026-12-08T04:30:00.000Z',
        endsAt: '2026-12-08T05:00:00.000Z',
        reason: 'Automated conflict test'
      });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('APPOINTMENT_CONFLICT');
    expect(mockClientQuery).toHaveBeenCalledWith('ROLLBACK');
    expect(mockRelease).toHaveBeenCalled();
  });
});
