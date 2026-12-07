import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { app } from './app';
import { pool } from './db';

async function seed() {
  const dept = await pool.query("INSERT INTO departments(name,description) VALUES('General Medicine','Demo department') ON CONFLICT(name) DO UPDATE SET name=EXCLUDED.name RETURNING id");
  const departmentId = dept.rows[0].id;
  const demo = [
    ['admin@medicore.test','System Admin','admin'],
    ['doctor@medicore.test','Dr. Demo','doctor'],
    ['reception@medicore.test','Demo Receptionist','receptionist'],
    ['patient@medicore.test','Demo Patient','patient']
  ];
  for (const [email,name,role] of demo) {
    const hash = await bcrypt.hash('DemoPass123!',10);
    const u = await pool.query('INSERT INTO users(email,password_hash,full_name,role,department_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(email) DO UPDATE SET full_name=EXCLUDED.full_name RETURNING id,role',[email,hash,name,role,departmentId]);
    if (role === 'doctor') await pool.query("INSERT INTO providers(user_id,department_id,specialty) VALUES($1,$2,'General Medicine') ON CONFLICT DO NOTHING",[u.rows[0].id,departmentId]);
    if (role === 'patient') {
      const p = await pool.query("INSERT INTO patients(medical_record_number,full_name) VALUES('MC-DEMO-001',$1) ON CONFLICT(medical_record_number) DO UPDATE SET full_name=EXCLUDED.full_name RETURNING id",[name]);
      await pool.query('UPDATE users SET patient_id=$1 WHERE id=$2',[p.rows[0].id,u.rows[0].id]);
    }
  }
}
const port = Number(process.env.PORT || 4000);
const start = async () => {
  if (process.env.SEED_DEMO_DATA !== 'false') {
    await seed();
  }

  app.listen(port, () => {
    console.log(`MediCore API listening on ${port}`);
  });
};

start().catch(e => {
  console.error('Startup failed', e);
  process.exit(1);
});