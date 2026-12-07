
'use client';

import { useEffect, useState, type FormEvent } from 'react';

const API =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

type User = {
  id: string;
  email: string;
  role: string;
};

type Patient = {
  id: string;
  medical_record_number: string;
  full_name: string;
  email?: string;
};

type Appointment = {
  id: string;
  starts_at: string;
  ends_at: string;
  status: string;
  patient_name: string;
  provider_name: string;
};

type Provider = {
  id: string;
  specialty: string | null;
  full_name: string;
  department: string | null;
};

const modules = [
  'Patients',
  'Departments',
  'Appointments',
  'Encounters',
  'Prescriptions',
  'Lab orders',
  'Lab results',
  'Billing',
  'Consent',
  'Audit logs',
  'FHIR exchange',
  'Analytics'
];

function getLocalDate() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export default function Home() {
  const [token, setToken] = useState('');
  const [user, setUser] = useState<User | null>(null);

  const [mode, setMode] = useState<'login' | 'register'>('login');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [patients, setPatients] = useState<Patient[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);

  const [showBooking, setShowBooking] = useState(false);
  const [providerId, setProviderId] = useState('');
  const [appointmentDate, setAppointmentDate] = useState('');
  const [appointmentTime, setAppointmentTime] = useState('');
  const [appointmentDuration, setAppointmentDuration] = useState('30');
  const [appointmentReason, setAppointmentReason] = useState('');
  const [bookingBusy, setBookingBusy] = useState(false);

  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [activeModule, setActiveModule] = useState('');

  async function api(
    path: string,
    options: RequestInit = {},
    authToken = token
  ) {
    const response = await fetch(`${API}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        ...(options.headers || {})
      }
    });

    const body = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(body?.error?.message || 'Request failed');
    }

    return body;
  }

  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setMessage('');

    try {
      const result = await api('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password })
      });

      setToken(result.token);
      setUser(result.user);
      setActiveModule('');
      setPassword('');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setBusy(false);
    }
  }

  async function register(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMessage('');

    if (password !== confirmPassword) {
      setMessage('Passwords do not match.');
      return;
    }

    if (password.length < 8) {
      setMessage('Password must contain at least 8 characters.');
      return;
    }

    setBusy(true);

    try {
      const result = await api('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          email,
          password,
          phone,
          ...(dateOfBirth ? { dateOfBirth } : {})
        })
      });

      if (result.token && result.user) {
        setToken(result.token);
        setUser(result.user);
        setActiveModule('');
        setPassword('');
        setConfirmPassword('');
      } else {
        setMode('login');
        setMessage('Account created. Please sign in.');
        setPassword('');
        setConfirmPassword('');
      }
    } catch (err) {
      setMessage(
        err instanceof Error ? err.message : 'Registration failed'
      );
    } finally {
      setBusy(false);
    }
  }

  async function refreshAppointments(authToken = token) {
    const result = await api('/appointments', {}, authToken);
    setAppointments(result.data || []);
  }

  useEffect(() => {
    if (!token || !user) return;

    let cancelled = false;

    async function loadDashboard() {
      setMessage('');

      const isPatientUser = user?.role === 'patient';

      const patientRequest = isPatientUser
        ? Promise.resolve({ data: [] })
        : api('/patients', {}, token);

      const appointmentRequest = api('/appointments', {}, token);

      const providerRequest = isPatientUser
        ? api('/providers', {}, token)
        : Promise.resolve({ data: [] });

      const [
        patientResult,
        appointmentResult,
        providerResult
      ] = await Promise.allSettled([
        patientRequest,
        appointmentRequest,
        providerRequest
      ]);

      if (cancelled) return;

      if (patientResult.status === 'fulfilled') {
        setPatients(patientResult.value.data || []);
      } else {
        setPatients([]);
      }

      if (appointmentResult.status === 'fulfilled') {
        setAppointments(appointmentResult.value.data || []);
      } else {
        setAppointments([]);
        setMessage(
          appointmentResult.reason instanceof Error
            ? appointmentResult.reason.message
            : 'Unable to load appointments.'
        );
      }

      if (providerResult.status === 'fulfilled') {
        const loadedProviders = providerResult.value.data || [];
        setProviders(loadedProviders);

        if (loadedProviders.length > 0) {
          setProviderId(loadedProviders[0].id);
        }
      } else {
        setProviders([]);
      }
    }

    loadDashboard();

    return () => {
      cancelled = true;
    };
  }, [token, user]);

  function logout() {
    setToken('');
    setUser(null);
    setPatients([]);
    setAppointments([]);
    setProviders([]);
    setActiveModule('');
    setShowBooking(false);
    setMessage('');
    setMode('login');
    setEmail('');
    setPassword('');
  }

  async function bookAppointment(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMessage('');

    if (!providerId || !appointmentDate || !appointmentTime) {
      setMessage('Please select a doctor, date and time.');
      return;
    }

    const startsAt = new Date(
      `${appointmentDate}T${appointmentTime}`
    );

    if (Number.isNaN(startsAt.getTime())) {
      setMessage('Please select a valid appointment date and time.');
      return;
    }

    if (startsAt.getTime() <= Date.now()) {
      setMessage('Please select a future appointment time.');
      return;
    }

    const endsAt = new Date(
      startsAt.getTime() + Number(appointmentDuration) * 60 * 1000
    );

    setBookingBusy(true);

    try {
      await api('/appointments', {
        method: 'POST',
        body: JSON.stringify({
          providerId,
          startsAt: startsAt.toISOString(),
          endsAt: endsAt.toISOString(),
          reason: appointmentReason.trim() || undefined
        })
      });

      await refreshAppointments();

      setShowBooking(false);
      setAppointmentDate('');
      setAppointmentTime('');
      setAppointmentReason('');
      setAppointmentDuration('30');

      setMessage('Appointment booked successfully.');
    } catch (err) {
      setMessage(
        err instanceof Error
          ? err.message
          : 'Unable to book appointment.'
      );
    } finally {
      setBookingBusy(false);
    }
  }

  const isPatient = user?.role === 'patient';

  const visibleModules = isPatient
    ? ['Appointments']
    : modules;

  const cards = isPatient
    ? [
        { label: 'My appointments', value: appointments.length, icon: '◷' },
        { label: 'Account status', value: 'Active', icon: '✓' }
      ]
    : [
        { label: 'Total patients', value: patients.length, icon: '♙' },
        { label: 'Appointments', value: appointments.length, icon: '◷' },
        { label: 'System roles', value: '7', icon: '◈' },
        { label: 'Services', value: '3', icon: '✚' }
      ];

  function renderModuleContent() {
    if (activeModule === 'Patients') {
      return patients.length ? (
        <div className="record-list">
          {patients.map(patient => (
            <article className="record" key={patient.id}>
              <div className="record-avatar">
                {patient.full_name?.charAt(0)?.toUpperCase() || 'P'}
              </div>
              <div className="record-info">
                <strong>{patient.full_name}</strong>
                <span>MRN: {patient.medical_record_number}</span>
                <span>{patient.email || 'No email available'}</span>
              </div>
              <span className="status status-active">Registered</span>
            </article>
          ))}
        </div>
      ) : (
        <p className="empty-state">No patient records available.</p>
      );
    }

    if (activeModule === 'Appointments') {
      return (
        <>
          {isPatient && (
            <div className="booking-actions">
              <button
                className="button button-primary"
                type="button"
                onClick={() => {
                  setShowBooking(value => !value);
                  setMessage('');
                }}
              >
                {showBooking ? 'Close booking form' : '+ Book appointment'}
              </button>
            </div>
          )}

          {isPatient && showBooking && (
            <form className="booking-form" onSubmit={bookAppointment}>
              <h3>Book a new appointment</h3>
              <p className="form-note">
                Select an active doctor and your preferred appointment time.
              </p>

              {providers.length > 0 ? (
                <label>
                  Select doctor
                  <select
                    value={providerId}
                    onChange={e => setProviderId(e.target.value)}
                    required
                  >
                    {providers.map(provider => (
                      <option key={provider.id} value={provider.id}>
                        {provider.full_name}
                        {provider.specialty
                          ? ` — ${provider.specialty}`
                          : ''}
                        {provider.department
                          ? ` (${provider.department})`
                          : ''}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p className="empty-state">
                  No active doctors are currently available.
                  Please try again later.
                </p>
              )}

              <div className="booking-fields">
                <label>
                  Appointment date
                  <input
                    type="date"
                    value={appointmentDate}
                    min={getLocalDate()}
                    onChange={e => setAppointmentDate(e.target.value)}
                    required
                  />
                </label>

                <label>
                  Appointment time
                  <input
                    type="time"
                    value={appointmentTime}
                    onChange={e => setAppointmentTime(e.target.value)}
                    required
                  />
                </label>
              </div>

              <label>
                Appointment duration
                <select
                  value={appointmentDuration}
                  onChange={e => setAppointmentDuration(e.target.value)}
                >
                  <option value="30">30 minutes</option>
                  <option value="45">45 minutes</option>
                  <option value="60">60 minutes</option>
                </select>
              </label>

              <label>
                Reason for appointment (optional)
                <textarea
                  value={appointmentReason}
                  onChange={e => setAppointmentReason(e.target.value)}
                  placeholder="Enter a short reason for your visit"
                  maxLength={300}
                  rows={3}
                />
              </label>

              <p className="form-note">
                Your requested time is subject to the server's
                appointment conflict check.
              </p>

              <button
                className="button button-primary"
                type="submit"
                disabled={bookingBusy || providers.length === 0}
              >
                {bookingBusy ? 'Booking...' : 'Confirm appointment'}
              </button>
            </form>
          )}

          {appointments.length ? (
            <div className="record-list">
              {appointments.map(appointment => (
                <article className="record" key={appointment.id}>
                  <div className="record-avatar appointment-avatar">◷</div>
                  <div className="record-info">
                    <strong>
                      {appointment.patient_name || 'Patient'}
                    </strong>
                    <span>
                      Provider: {appointment.provider_name || 'Provider'}
                    </span>
                    <span>
                      {new Date(appointment.starts_at).toLocaleString()}
                    </span>
                    <span>
                      Ends: {new Date(appointment.ends_at).toLocaleString()}
                    </span>
                  </div>
                  <span className="status">
                    {appointment.status}
                  </span>
                </article>
              ))}
            </div>
          ) : (
            <p className="empty-state">No appointments found.</p>
          )}
        </>
      );
    }

    return (
      <div className="placeholder">
        <div className="placeholder-icon">◈</div>
        <h3>{activeModule}</h3>
        <p>
          This module is available in the workspace navigation.
          Its dedicated functionality still needs to be connected
          to the backend.
        </p>
      </div>
    );
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="MediCore home">
          <span className="brand-icon">✚</span>
          <span>
            <strong>MediCore</strong>
            <small>HEALTH SYSTEM</small>
          </span>
        </a>

        {user ? (
          <div className="topbar-right">
            <div className="topbar-user">
              <span className="online-dot" />
              <span>{user.email}</span>
            </div>
            <button className="button button-outline" onClick={logout}>
              Sign out
            </button>
          </div>
        ) : (
          <span className="secure-label">● Secure healthcare workspace</span>
        )}
      </header>

      {!user ? (
        <section className="auth-layout">
          <div className="auth-visual">
            <div className="visual-content">
              <span className="eyebrow">SMARTER HEALTHCARE OPERATIONS</span>
              <h1>
                Better care starts with
                <span> better coordination.</span>
              </h1>
              <p>
                A unified workspace for patient records, appointments,
                and hospital operations.
              </p>

              <div className="visual-features">
                <div><span>✓</span> Centralized patient records</div>
                <div><span>✓</span> Organized appointment workflows</div>
                <div><span>✓</span> Role-based access</div>
              </div>
            </div>

            <div className="visual-footer">
              MEDICORE · HEALTHCARE MANAGEMENT PLATFORM
            </div>
          </div>

          <div className="auth-side">
            <div className="auth-card">
              <div className="mobile-brand">
                <span className="brand-icon">✚</span>
                <strong>MediCore</strong>
              </div>

              <div className="auth-heading">
                <span className="eyebrow">
                  {mode === 'login' ? 'WELCOME BACK' : 'GET STARTED'}
                </span>
                <h2>
                  {mode === 'login'
                    ? 'Sign in to MediCore'
                    : 'Create your patient account'}
                </h2>
                <p>
                  {mode === 'login'
                    ? 'Enter your credentials to access your workspace.'
                    : 'Register as a patient to get started.'}
                </p>
              </div>

              <div className="auth-tabs">
                <button
                  className={mode === 'login' ? 'auth-tab active' : 'auth-tab'}
                  onClick={() => {
                    setMode('login');
                    setMessage('');
                  }}
                  type="button"
                >
                  Sign in
                </button>
                <button
                  className={mode === 'register' ? 'auth-tab active' : 'auth-tab'}
                  onClick={() => {
                    setMode('register');
                    setMessage('');
                  }}
                  type="button"
                >
                  Create account
                </button>
              </div>

              {mode === 'login' ? (
                <form className="auth-form" onSubmit={login}>
                  <label>
                    Email address
                    <input
                      type="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                      autoComplete="email"
                      required
                    />
                  </label>

                  <label>
                    Password
                    <input
                      type="password"
                      placeholder="Enter your password"
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      autoComplete="current-password"
                      required
                    />
                  </label>

                  <button
                    className="button button-primary button-full"
                    type="submit"
                    disabled={busy}
                  >
                    {busy ? 'Signing in...' : 'Sign in to workspace →'}
                  </button>
                </form>
              ) : (
                <form className="auth-form" onSubmit={register}>
                  <label>
                    Full name
                    <input
                      type="text"
                      placeholder="Enter full name"
                      value={fullName}
                      onChange={e => setFullName(e.target.value)}
                      autoComplete="name"
                      maxLength={120}
                      required
                    />
                  </label>

                  <label>
                    Email address
                    <input
                      type="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                      autoComplete="email"
                      required
                    />
                  </label>

                  <label>
                    Phone number
                    <input
                      type="tel"
                      placeholder="Enter phone number"
                      value={phone}
                      onChange={e => setPhone(e.target.value)}
                      autoComplete="tel"
                      maxLength={20}
                      required
                    />
                  </label>

                  <label>
                    Date of birth <span className="optional">(optional)</span>
                    <input
                      type="date"
                      value={dateOfBirth}
                      onChange={e => setDateOfBirth(e.target.value)}
                    />
                  </label>

                  <label>
                    Password
                    <input
                      type="password"
                      placeholder="At least 8 characters"
                      value={password}
                      onChange={e => setPassword(e.target.value)}
                      autoComplete="new-password"
                      minLength={8}
                      required
                    />
                  </label>

                  <label>
                    Confirm password
                    <input
                      type="password"
                      placeholder="Enter password again"
                      value={confirmPassword}
                      onChange={e => setConfirmPassword(e.target.value)}
                      autoComplete="new-password"
                      required
                    />
                  </label>

                  <button
                    className="button button-primary button-full"
                    type="submit"
                    disabled={busy}
                  >
                    {busy ? 'Creating account...' : 'Create patient account →'}
                  </button>

                  <p className="form-note">
                    Public registration creates a patient account only.
                    Staff accounts are managed separately.
                  </p>
                </form>
              )}

              {message && (
                <div className="alert" role="alert">
                  {message}
                </div>
              )}

              <div className="auth-bottom">
                <span className="lock-icon">▣</span>
                Your information is handled by this demo application.
              </div>
            </div>
          </div>
        </section>
      ) : (
        <div className="dashboard">
          <aside className="sidebar">
            <div className="sidebar-label">WORKSPACE</div>

            <button
              className={!activeModule ? 'nav-item selected' : 'nav-item'}
              onClick={() => setActiveModule('')}
            >
              <span>⌂</span> Overview
            </button>

            <div className="sidebar-label nav-section-label">
              {isPatient ? 'MY SERVICES' : 'MANAGEMENT'}
            </div>

            {visibleModules.map(module => (
              <button
                key={module}
                className={
                  activeModule === module ? 'nav-item selected' : 'nav-item'
                }
                onClick={() => {
                  setActiveModule(module);
                  setMessage('');
                  setShowBooking(false);
                }}
              >
                <span>
                  {module === 'Patients'
                    ? '♙'
                    : module === 'Appointments'
                      ? '◷'
                      : '◈'}
                </span>
                {module}
              </button>
            ))}

            <div className="sidebar-bottom">
              <div className="sidebar-profile">
                <div className="profile-avatar">
                  {user.email.charAt(0).toUpperCase()}
                </div>
                <div>
                  <strong>{user.email}</strong>
                  <small>{user.role.replaceAll('_', ' ')}</small>
                </div>
              </div>
            </div>
          </aside>

          <section className="dashboard-main">
            <div className="dashboard-heading">
              <div>
                <span className="eyebrow">MEDICORE WORKSPACE</span>
                <h1>{activeModule || 'Dashboard overview'}</h1>
                <p>
                  {activeModule
                    ? `View ${activeModule.toLowerCase()} information.`
                    : 'Here is what is happening in your workspace.'}
                </p>
              </div>

              <div className="date-chip">
                <span>◷</span>
                {new Date().toLocaleDateString(undefined, {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric'
                })}
              </div>
            </div>

            {!activeModule ? (
              <>
                <div className="welcome-banner">
                  <div>
                    <span className="welcome-tag">YOUR WORKSPACE</span>
                    <h2>Welcome to MediCore</h2>
                    <p>
                      Signed in as {user.role.replaceAll('_', ' ')}.
                      Your workspace is ready.
                    </p>
                  </div>
                  <div className="banner-symbol">✚</div>
                </div>

                <div className="stats-grid">
                  {cards.map(card => (
                    <article className="stat-card" key={card.label}>
                      <div className="stat-top">
                        <span>{card.label}</span>
                        <span className="stat-icon">{card.icon}</span>
                      </div>
                      <strong>{card.value}</strong>
                      <small>Current workspace data</small>
                    </article>
                  ))}
                </div>

                <div className="dashboard-grid">
                  {!isPatient && (
                    <section className="content-card">
                      <div className="section-heading">
                        <div>
                          <h2>Recent patients</h2>
                          <p>Latest patient records</p>
                        </div>
                        <button
                          className="text-button"
                          onClick={() => setActiveModule('Patients')}
                        >
                          View all →
                        </button>
                      </div>

                      {patients.slice(0, 5).length ? (
                        patients.slice(0, 5).map(patient => (
                          <div className="mini-record" key={patient.id}>
                            <div className="record-avatar">
                              {patient.full_name?.charAt(0)?.toUpperCase() || 'P'}
                            </div>
                            <div className="record-info">
                              <strong>{patient.full_name}</strong>
                              <span>{patient.medical_record_number}</span>
                            </div>
                          </div>
                        ))
                      ) : (
                        <p className="empty-state">
                          No patient records available.
                        </p>
                      )}
                    </section>
                  )}

                  <section className="content-card">
                    <div className="section-heading">
                      <div>
                        <h2>{isPatient ? 'My appointments' : 'Appointments'}</h2>
                        <p>Appointment schedule</p>
                      </div>
                      <button
                        className="text-button"
                        onClick={() => setActiveModule('Appointments')}
                      >
                        View all →
                      </button>
                    </div>

                    {appointments.slice(0, 5).length ? (
                      appointments.slice(0, 5).map(appointment => (
                        <div className="mini-record" key={appointment.id}>
                          <div className="record-avatar appointment-avatar">
                            ◷
                          </div>
                          <div className="record-info">
                            <strong>
                              {appointment.patient_name || 'Patient'}
                            </strong>
                            <span>
                              {new Date(appointment.starts_at).toLocaleString()}
                            </span>
                          </div>
                          <span className="status">
                            {appointment.status}
                          </span>
                        </div>
                      ))
                    ) : (
                      <p className="empty-state">No appointments found.</p>
                    )}
                  </section>
                </div>

                {!isPatient && (
                  <section className="content-card modules-card">
                    <div className="section-heading">
                      <div>
                        <h2>Workspace modules</h2>
                        <p>Navigate to a hospital management module</p>
                      </div>
                    </div>

                    <div className="module-grid">
                      {visibleModules.map(module => (
                        <button
                          className="module-tile"
                          key={module}
                          onClick={() => setActiveModule(module)}
                        >
                          <span className="module-icon">◈</span>
                          <strong>{module}</strong>
                          <span className="module-arrow">→</span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </>
            ) : (
              <section className="content-card module-content">
                <div className="section-heading">
                  <div>
                    <h2>{activeModule}</h2>
                    <p>Workspace records and information</p>
                  </div>
                  <button
                    className="button button-outline"
                    onClick={() => {
                      setActiveModule('');
                      setShowBooking(false);
                    }}
                  >
                    Back to overview
                  </button>
                </div>
                {renderModuleContent()}
              </section>
            )}

            {message && (
              <div className="alert dashboard-alert" role="alert">
                {message}
              </div>
            )}

            <footer className="dashboard-footer">
              MediCore educational demo · Synthetic records only ·
              Not for clinical decision-making
            </footer>
          </section>
        </div>
      )}
    </main>
  );
}
