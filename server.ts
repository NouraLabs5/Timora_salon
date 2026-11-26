import { GoogleGenAI, Type } from '@google/genai';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { createSeedSalonStore } from './src/data/seedSalonData.ts';
import {
  AdminAiInsights,
  AdminAiMetrics,
  Appointment,
  AppointmentStatus,
  Department,
  Employee,
  EmployeeStatus,
  NotificationType,
  SalonNotification,
  SalonService,
  SalonStore,
  SmartBookingRecommendation,
} from './src/types/salon.ts';
import {
  addDaysISO,
  findScheduleConflict,
  formatTimeDisplay,
  getAvailableSlotsForEmployee,
  getEmployeeDayMetrics,
  getTodayISO,
  timeToMinutes,
} from './src/utils/scheduling.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'salon-store.json');
const PORT = 3000;
const GEMINI_MODEL = 'gemini-4-hydrogen';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    throw new Error('GEMINI_API_KEY_MISSING');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function mapGeminiError(err: unknown): { status: number; message: string } {
  if (err instanceof Error && err.message === 'GEMINI_API_KEY_MISSING') {
    return {
      status: 503,
      message:
        'Gemini AI is not configured yet. Please add GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  console.error('[TIMORA Gemini Error]', err);
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'Gemini API key is invalid or unauthorized. Please check Settings > Secrets.',
    };
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'Gemini API rate limit or quota reached. Please try again shortly.',
    };
  }
  if (msg.includes('503') || msg.includes('UNAVAILABLE')) {
    return {
      status: 503,
      message: 'Gemini AI is experiencing temporary high demand. Please try again in a moment.',
    };
  }
  return {
    status: 502,
    message: 'Unable to reach Gemini AI service right now. Please try again.',
  };
}

function isTransientGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('500') ||
    msg.includes('INTERNAL') ||
    msg.includes('DEADLINE_EXCEEDED') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT')
  );
}

async function generateWithRetry(
  ai: GoogleGenAI,
  params: Parameters<GoogleGenAI['models']['generateContent']>[0],
  maxAttempts = 3
) {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await ai.models.generateContent(params);
    } catch (err) {
      lastError = err;
      if (!isTransientGeminiError(err) || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 700));
    }
  }
  throw lastError;
}

function parseGeminiJson<T>(raw: string | undefined): T {
  const cleaned = (raw ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned) as T;
}

function readStore(): SalonStore {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(DATA_FILE)) {
      const seed = createSeedSalonStore();
      fs.writeFileSync(DATA_FILE, JSON.stringify(seed, null, 2), 'utf-8');
      return seed;
    }
    const raw = fs.readFileSync(DATA_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as SalonStore;
    const today = getTodayISO();
    const isStaleSeedOnly =
      parsed.appointments.length > 0 &&
      parsed.appointments.every((a) => /^apt-1\d{2}$/.test(a.id) && a.date < today);

    if (
      parsed.version !== 2 ||
      !Array.isArray(parsed.employees) ||
      !Array.isArray(parsed.services) ||
      !Array.isArray(parsed.appointments) ||
      !Array.isArray(parsed.notifications) ||
      isStaleSeedOnly
    ) {
      const seed = createSeedSalonStore();
      fs.writeFileSync(DATA_FILE, JSON.stringify(seed, null, 2), 'utf-8');
      return seed;
    }
    return parsed;
  } catch {
    const seed = createSeedSalonStore();
    fs.writeFileSync(DATA_FILE, JSON.stringify(seed, null, 2), 'utf-8');
    return seed;
  }
}

function writeStore(store: SalonStore): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(DATA_FILE, JSON.stringify(store, null, 2), 'utf-8');
}

function makeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'TM';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function createNotificationRecord(
  appointment: Appointment,
  type: NotificationType,
  title: string,
  message: string
): SalonNotification {
  return {
    id: `notif-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    appointmentId: appointment.id,
    type,
    title,
    message,
    customerName: appointment.customerName,
    customerContact: appointment.customerPhone || appointment.customerEmail || 'Guest',
    timestamp: new Date().toISOString(),
    read: false,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/salon', (_req, res) => {
    const store = readStore();
    res.json(store);
  });

  app.patch('/api/employees/:id', (req, res) => {
    const { id } = req.params;
    const store = readStore();
    const index = store.employees.findIndex((e) => e.id === id);
    if (index === -1) {
      res.status(404).json({ error: 'Employee not found.' });
      return;
    }

    const current = store.employees[index];
    const body = req.body as Partial<Employee>;

    const nextName =
      typeof body.name === 'string' && body.name.trim()
        ? body.name.trim().slice(0, 80)
        : current.name;
    const nextRole =
      typeof body.role === 'string' && body.role.trim()
        ? body.role.trim().slice(0, 80)
        : current.role;
    const nextStation =
      typeof body.station === 'string' && body.station.trim()
        ? body.station.trim().slice(0, 40)
        : current.station;
    const nextWorkingDays =
      typeof body.workingDays === 'string' && body.workingDays.trim()
        ? body.workingDays.trim().slice(0, 40)
        : current.workingDays;
    const nextShiftStart =
      typeof body.shiftStart === 'string' && /^\d{2}:\d{2}$/.test(body.shiftStart)
        ? body.shiftStart
        : current.shiftStart;
    const nextShiftEnd =
      typeof body.shiftEnd === 'string' && /^\d{2}:\d{2}$/.test(body.shiftEnd)
        ? body.shiftEnd
        : current.shiftEnd;
    const nextStatus =
      body.status && Object.values(EmployeeStatus).includes(body.status)
        ? body.status
        : current.status;
    const nextDepartment =
      body.department && Object.values(Department).includes(body.department)
        ? body.department
        : current.department;
    const nextSpecialties = Array.isArray(body.specialties)
      ? body.specialties
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s) => s.trim().slice(0, 40))
          .slice(0, 6)
      : current.specialties;
    const nextBio =
      typeof body.bio === 'string' ? body.bio.trim().slice(0, 240) : current.bio;
    const nextPhone =
      typeof body.phone === 'string' ? body.phone.trim().slice(0, 30) : current.phone;
    const nextEmail =
      typeof body.email === 'string' ? body.email.trim().slice(0, 80) : current.email;

    const updated: Employee = {
      ...current,
      name: nextName,
      initials: makeInitials(nextName),
      role: nextRole,
      department: nextDepartment,
      station: nextStation,
      workingDays: nextWorkingDays,
      status: nextStatus,
      shiftStart: nextShiftStart,
      shiftEnd: nextShiftEnd,
      specialties: nextSpecialties.length > 0 ? nextSpecialties : current.specialties,
      bio: nextBio,
      phone: nextPhone,
      email: nextEmail,
    };

    store.employees[index] = updated;
    writeStore(store);
    res.json({ employee: updated });
  });

  app.post('/api/appointments', (req, res) => {
    const store = readStore();
    const body = req.body as Partial<Appointment>;

    const customerName =
      typeof body.customerName === 'string' ? body.customerName.trim().slice(0, 80) : '';
    const customerPhone =
      typeof body.customerPhone === 'string' ? body.customerPhone.trim().slice(0, 30) : '';
    const customerEmail =
      typeof body.customerEmail === 'string' ? body.customerEmail.trim().slice(0, 80) : '';
    const serviceId = typeof body.serviceId === 'string' ? body.serviceId : '';
    const employeeId = typeof body.employeeId === 'string' ? body.employeeId : '';
    const date =
      typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : '';
    const startTime =
      typeof body.startTime === 'string' && /^\d{2}:\d{2}$/.test(body.startTime)
        ? body.startTime
        : '';
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 300) : '';

    if (!customerName || !customerPhone || !serviceId || !employeeId || !date || !startTime) {
      res.status(400).json({
        error: 'Please provide customer name, phone, service, specialist, date, and time.',
      });
      return;
    }

    const service = store.services.find((s) => s.id === serviceId);
    const employee = store.employees.find((e) => e.id === employeeId);
    if (!service || !employee) {
      res.status(404).json({ error: 'Selected service or specialist was not found.' });
      return;
    }

    if (employee.status === EmployeeStatus.DAY_OFF) {
      res.status(409).json({
        error: `${employee.name} is currently scheduled as Day Off.`,
      });
      return;
    }

    const conflict = findScheduleConflict(
      store.appointments,
      employee.id,
      date,
      startTime,
      service.durationMinutes
    );
    if (conflict) {
      res.status(409).json({
        error: `${employee.name} is already booked at ${formatTimeDisplay(
          conflict.startTime
        )}. Double bookings are blocked.`,
      });
      return;
    }

    const newAppointment: Appointment = {
      id: `apt-${Date.now()}`,
      customerName,
      customerPhone,
      customerEmail,
      serviceId: service.id,
      employeeId: employee.id,
      date,
      startTime,
      durationMinutes: service.durationMinutes,
      price: service.price,
      status: AppointmentStatus.CONFIRMED,
      notes,
      createdAt: new Date().toISOString(),
    };

    const notification = createNotificationRecord(
      newAppointment,
      NotificationType.CONFIRMATION,
      `Booking Confirmed · ${customerName}`,
      `${service.name} with ${employee.name} on ${date} at ${formatTimeDisplay(startTime)} (${employee.station}).`
    );

    store.appointments.push(newAppointment);
    store.notifications.unshift(notification);
    writeStore(store);

    res.status(201).json({ appointment: newAppointment, notification });
  });

  app.patch('/api/appointments/:id', (req, res) => {
    const { id } = req.params;
    const store = readStore();
    const index = store.appointments.findIndex((a) => a.id === id);
    if (index === -1) {
      res.status(404).json({ error: 'Appointment not found.' });
      return;
    }

    const current = store.appointments[index];
    const body = req.body as Partial<Appointment>;

    const nextServiceId = typeof body.serviceId === 'string' ? body.serviceId : current.serviceId;
    const service = store.services.find((s) => s.id === nextServiceId);
    if (!service) {
      res.status(404).json({ error: 'Service not found.' });
      return;
    }

    const nextEmployeeId = typeof body.employeeId === 'string' ? body.employeeId : current.employeeId;
    const employee = store.employees.find((e) => e.id === nextEmployeeId);
    if (!employee) {
      res.status(404).json({ error: 'Specialist not found.' });
      return;
    }

    const nextDate =
      typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
        ? body.date
        : current.date;
    const nextStartTime =
      typeof body.startTime === 'string' && /^\d{2}:\d{2}$/.test(body.startTime)
        ? body.startTime
        : current.startTime;
    const nextStatus =
      body.status && Object.values(AppointmentStatus).includes(body.status)
        ? body.status
        : current.status;

    if (nextStatus !== AppointmentStatus.CANCELLED) {
      const conflict = findScheduleConflict(
        store.appointments,
        nextEmployeeId,
        nextDate,
        nextStartTime,
        service.durationMinutes,
        current.id
      );
      if (conflict) {
        res.status(409).json({
          error: `${employee.name} is already booked at ${formatTimeDisplay(
            conflict.startTime
          )} with ${conflict.customerName}.`,
        });
        return;
      }
    }

    const updated: Appointment = {
      ...current,
      customerName:
        typeof body.customerName === 'string' && body.customerName.trim()
          ? body.customerName.trim().slice(0, 80)
          : current.customerName,
      customerPhone:
        typeof body.customerPhone === 'string' && body.customerPhone.trim()
          ? body.customerPhone.trim().slice(0, 30)
          : current.customerPhone,
      customerEmail:
        typeof body.customerEmail === 'string'
          ? body.customerEmail.trim().slice(0, 80)
          : current.customerEmail,
      serviceId: service.id,
      employeeId: employee.id,
      date: nextDate,
      startTime: nextStartTime,
      durationMinutes: service.durationMinutes,
      price: service.price,
      status: nextStatus,
      notes: typeof body.notes === 'string' ? body.notes.trim().slice(0, 300) : current.notes,
    };

    const isCancelled =
      updated.status === AppointmentStatus.CANCELLED &&
      current.status !== AppointmentStatus.CANCELLED;
    const timeOrStaffChanged =
      updated.date !== current.date ||
      updated.startTime !== current.startTime ||
      updated.employeeId !== current.employeeId;

    const notification = createNotificationRecord(
      updated,
      isCancelled ? NotificationType.CANCELLATION : NotificationType.UPDATE,
      isCancelled
        ? `Appointment Cancelled · ${updated.customerName}`
        : timeOrStaffChanged
          ? `Appointment Rescheduled · ${updated.customerName}`
          : `Status Updated (${updated.status}) · ${updated.customerName}`,
      isCancelled
        ? `${service.name} on ${updated.date} at ${formatTimeDisplay(updated.startTime)} was cancelled and the slot is now green/available.`
        : `${service.name} with ${employee.name} on ${updated.date} at ${formatTimeDisplay(updated.startTime)} — status: ${updated.status}.`
    );

    store.appointments[index] = updated;
    store.notifications.unshift(notification);
    writeStore(store);
    res.json({ appointment: updated, notification });
  });

  app.delete('/api/appointments/:id', (req, res) => {
    const { id } = req.params;
    const store = readStore();
    const target = store.appointments.find((a) => a.id === id);
    if (!target) {
      res.status(404).json({ error: 'Appointment not found.' });
      return;
    }

    const service = store.services.find((s) => s.id === target.serviceId);
    const notification = createNotificationRecord(
      target,
      NotificationType.CANCELLATION,
      `Booking Removed · ${target.customerName}`,
      `${service?.name ?? 'Treatment'} on ${target.date} at ${formatTimeDisplay(
        target.startTime
      )} was removed. Slot is now available.`
    );

    store.appointments = store.appointments.filter((a) => a.id !== id);
    store.notifications.unshift(notification);
    writeStore(store);
    res.json({ deletedId: id, notification });
  });

  app.patch('/api/notifications/read', (req, res) => {
    const store = readStore();
    const body = req.body as { id?: string; all?: boolean };
    if (body.all) {
      store.notifications = store.notifications.map((n) => ({ ...n, read: true }));
    } else if (body.id) {
      store.notifications = store.notifications.map((n) =>
        n.id === body.id ? { ...n, read: true } : n
      );
    }
    writeStore(store);
    res.json({ notifications: store.notifications });
  });

  app.post('/api/services', (req, res) => {
    const store = readStore();
    const body = req.body as Partial<SalonService>;
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
    const department =
      body.department && Object.values(Department).includes(body.department)
        ? body.department
        : Department.HAIR;
    const durationMinutes =
      typeof body.durationMinutes === 'number' &&
      body.durationMinutes >= 30 &&
      body.durationMinutes <= 300
        ? Math.round(body.durationMinutes / 30) * 30
        : 60;
    const price = typeof body.price === 'number' && body.price > 0 ? Math.round(body.price) : 120;
    const description =
      typeof body.description === 'string' ? body.description.trim().slice(0, 200) : '';

    if (!name) {
      res.status(400).json({ error: 'Service name is required.' });
      return;
    }

    const newService: SalonService = {
      id: `srv-${Date.now()}`,
      name,
      department,
      durationMinutes,
      price,
      description,
    };

    store.services.push(newService);
    writeStore(store);
    res.status(201).json({ service: newService });
  });

  // AI Feature 1: Smart Booking Matcher
  app.post('/api/ai/recommend-booking', async (req, res) => {
    const body = req.body as { query?: string; preferredDate?: string };
    const query = typeof body.query === 'string' ? body.query.trim().slice(0, 300) : '';
    const targetDate =
      typeof body.preferredDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.preferredDate)
        ? body.preferredDate
        : getTodayISO();

    if (!query) {
      res.status(400).json({ error: 'Please describe the treatment or style you are looking for.' });
      return;
    }

    const store = readStore();

    // Build live verified green slot options per specialist & service (only options with open slots)
    const availabilityContext = store.employees
      .filter((e) => e.status !== EmployeeStatus.DAY_OFF)
      .map((emp) => {
        const deptServices = store.services.filter((s) => s.department === emp.department);
        const serviceOptions = deptServices
          .map((srv) => ({
            serviceId: srv.id,
            serviceName: srv.name,
            durationMinutes: srv.durationMinutes,
            price: srv.price,
            description: srv.description,
            openSlots: getAvailableSlotsForEmployee(
              emp,
              store.appointments,
              targetDate,
              srv.durationMinutes
            ),
          }))
          .filter((opt) => opt.openSlots.length > 0);
        return {
          employeeId: emp.id,
          name: emp.name,
          role: emp.role,
          department: emp.department,
          specialties: emp.specialties,
          workingDays: emp.workingDays,
          shift: `${emp.shiftStart}-${emp.shiftEnd}`,
          serviceOptions,
        };
      })
      .filter((emp) => emp.serviceOptions.length > 0);

    if (availabilityContext.length === 0) {
      res.status(409).json({
        error: `No available slots remain on ${targetDate}. Please select another date.`,
      });
      return;
    }

    try {
      const ai = getGeminiClient();
      const response = await generateWithRetry(ai, {
        model: GEMINI_MODEL,
        contents: `Customer request: "${query}"\nTarget date: ${targetDate}\n\nAvailable specialists, services, and verified open time slots:\n${JSON.stringify(
          availabilityContext
        )}`,
        config: {
          systemInstruction:
            'You are TIMORA Smart Booking Matcher for a luxury beauty salon. Pick the single best matching serviceId, employeeId, and an available startTime from openSlots for the customer request. Respond in the same language as the customer request for the reason field (concise, 1-2 sentences). Only choose IDs and startTime values that exist in the provided openSlots list.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              serviceId: { type: Type.STRING },
              employeeId: { type: Type.STRING },
              startTime: { type: Type.STRING },
              reason: { type: Type.STRING },
            },
            required: ['serviceId', 'employeeId', 'startTime', 'reason'],
          },
        },
      });

      const parsed = parseGeminiJson<{
        serviceId?: string;
        employeeId?: string;
        startTime?: string;
        reason?: string;
      }>(response.text);

      const matchedService =
        store.services.find((s) => s.id === parsed.serviceId) ?? store.services[0];
      let matchedEmployee = store.employees.find(
        (e) =>
          e.id === parsed.employeeId &&
          e.department === matchedService.department &&
          e.status !== EmployeeStatus.DAY_OFF &&
          getAvailableSlotsForEmployee(
            e,
            store.appointments,
            targetDate,
            matchedService.durationMinutes
          ).length > 0
      );
      if (!matchedEmployee) {
        matchedEmployee = store.employees.find(
          (e) =>
            e.department === matchedService.department &&
            e.status !== EmployeeStatus.DAY_OFF &&
            getAvailableSlotsForEmployee(
              e,
              store.appointments,
              targetDate,
              matchedService.durationMinutes
            ).length > 0
        );
      }

      if (!matchedEmployee) {
        res.status(409).json({
          error: `All specialists for ${matchedService.name} are unavailable on ${targetDate}.`,
        });
        return;
      }

      const openSlots = getAvailableSlotsForEmployee(
        matchedEmployee,
        store.appointments,
        targetDate,
        matchedService.durationMinutes
      );

      if (openSlots.length === 0) {
        res.status(409).json({
          error: `${matchedEmployee.name} has no open slots for ${matchedService.name} on ${targetDate}.`,
        });
        return;
      }

      const chosenTime =
        parsed.startTime && openSlots.includes(parsed.startTime) ? parsed.startTime : openSlots[0];

      const result: SmartBookingRecommendation = {
        serviceId: matchedService.id,
        employeeId: matchedEmployee.id,
        date: targetDate,
        startTime: chosenTime,
        reason:
          parsed.reason?.trim() ||
          `Matched with ${matchedEmployee.name} for ${matchedService.name}.`,
      };

      res.json(result);
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // AI Feature 2: AI Admin Assistant
  app.post('/api/ai/admin-insights', async (req, res) => {
    const body = req.body as { focusDate?: string; question?: string };
    const focusDate =
      typeof body.focusDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.focusDate)
        ? body.focusDate
        : getTodayISO();
    const question = typeof body.question === 'string' ? body.question.trim().slice(0, 300) : '';

    const store = readStore();
    const activeAppointments = store.appointments.filter(
      (a) => a.status !== AppointmentStatus.CANCELLED
    );

    const dailyAppointments = activeAppointments.filter((a) => a.date === focusDate);
    const weekStart = focusDate;
    const weekEnd = addDaysISO(focusDate, 6);
    const weeklyAppointments = activeAppointments.filter(
      (a) => a.date >= weekStart && a.date <= weekEnd
    );

    // Peak hour counts (across active appointments)
    const hourCounts = new Map<number, number>();
    for (let h = 9; h <= 18; h++) hourCounts.set(h, 0);
    for (const appt of activeAppointments) {
      const startHour = Math.floor(timeToMinutes(appt.startTime) / 60);
      if (hourCounts.has(startHour)) {
        hourCounts.set(startHour, (hourCounts.get(startHour) ?? 0) + 1);
      }
    }
    const peakHours = Array.from(hourCounts.entries()).map(([h, count]) => ({
      hourLabel: formatTimeDisplay(`${String(h).padStart(2, '0')}:00`),
      count,
    }));

    // Service popularity
    const serviceStats = new Map<string, { bookings: number; revenue: number }>();
    for (const appt of activeAppointments) {
      const prev = serviceStats.get(appt.serviceId) ?? { bookings: 0, revenue: 0 };
      serviceStats.set(appt.serviceId, {
        bookings: prev.bookings + 1,
        revenue: prev.revenue + appt.price,
      });
    }
    const topServices = store.services
      .map((srv) => {
        const st = serviceStats.get(srv.id) ?? { bookings: 0, revenue: 0 };
        return {
          serviceId: srv.id,
          name: srv.name,
          bookings: st.bookings,
          revenue: st.revenue,
        };
      })
      .sort((a, b) => b.bookings - a.bookings || b.revenue - a.revenue)
      .slice(0, 5);

    // Employee load on focusDate
    const employeeLoads = store.employees.map((emp) => {
      const m = getEmployeeDayMetrics(emp, store.appointments, focusDate);
      return {
        employeeId: emp.id,
        name: emp.name,
        station: emp.station,
        status: emp.status,
        dailyBookings: m.bookedCount,
        utilizationPct: m.utilizationPct,
      };
    });

    const metrics: AdminAiMetrics = {
      focusDate,
      dailyBookingsCount: dailyAppointments.length,
      dailyRevenue: dailyAppointments.reduce((s, a) => s + a.price, 0),
      weeklyBookingsCount: weeklyAppointments.length,
      weeklyRevenue: weeklyAppointments.reduce((s, a) => s + a.price, 0),
      peakHours,
      topServices,
      employeeLoads,
    };

    try {
      const ai = getGeminiClient();
      const response = await generateWithRetry(ai, {
        model: GEMINI_MODEL,
        contents: `Operational snapshot for TIMORA Salon (${focusDate} to ${weekEnd}):\n${JSON.stringify(
          {
            metrics,
            employees: store.employees.map((e) => ({
              name: e.name,
              department: e.department,
              station: e.station,
              workingDays: e.workingDays,
              shift: `${e.shiftStart}-${e.shiftEnd}`,
              status: e.status,
            })),
          }
        )}\n${question ? `Admin question: "${question}"` : 'Provide a full operational review and schedule distribution suggestions.'}`,
        config: {
          systemInstruction:
            'You are TIMORA AI Admin Assistant for salon management. Analyze the exact operational metrics provided (daily and weekly bookings, peak hours, top requested services, and workload across the 10 specialists). Provide clear, actionable schedule redistribution suggestions without inventing numbers. If an admin question is written in Arabic, respond in Arabic; otherwise respond in English. Keep recommendations practical and concise.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              peakHoursAnalysis: { type: Type.STRING },
              topServicesInsight: { type: Type.STRING },
              scheduleRecommendations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    employeeName: { type: Type.STRING },
                    currentLoad: { type: Type.STRING },
                    recommendation: { type: Type.STRING },
                  },
                  required: ['employeeName', 'currentLoad', 'recommendation'],
                },
              },
              answerToQuestion: { type: Type.STRING },
            },
            required: [
              'summary',
              'peakHoursAnalysis',
              'topServicesInsight',
              'scheduleRecommendations',
              'answerToQuestion',
            ],
          },
        },
      });

      const insights = parseGeminiJson<AdminAiInsights>(response.text);

      res.json({ metrics, insights });
    } catch (err) {
      const mapped = mapGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: { server: httpServer },
        watch: hmrDisabled ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`TIMORA server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
