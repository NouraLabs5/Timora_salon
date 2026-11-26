import { Appointment, AppointmentStatus, Employee, EmployeeStatus } from '../types/salon';

export function timeToMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

export function minutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, totalMinutes));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatTimeDisplay(hhmm: string): string {
  const mins = timeToMinutes(hhmm);
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hrs = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem === 0 ? `${hrs}h` : `${hrs}h ${rem}m`;
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function getTodayISO(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysISO(baseISO: string, offsetDays: number): string {
  const [y, m, d] = baseISO.split('-').map(Number);
  const dt = new Date(y, m - 1, d + offsetDays);
  const year = dt.getFullYear();
  const month = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatDateHeading(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function doRangesOverlap(
  startA: number,
  durationA: number,
  startB: number,
  durationB: number
): boolean {
  const endA = startA + durationA;
  const endB = startB + durationB;
  return startA < endB && startB < endA;
}

export function findScheduleConflict(
  appointments: Appointment[],
  employeeId: string,
  date: string,
  startTime: string,
  durationMinutes: number,
  ignoreAppointmentId?: string
): Appointment | undefined {
  const candidateStart = timeToMinutes(startTime);
  return appointments.find((appt) => {
    if (appt.id === ignoreAppointmentId) return false;
    if (appt.employeeId !== employeeId) return false;
    if (appt.date !== date) return false;
    if (appt.status === AppointmentStatus.CANCELLED) return false;
    const apptStart = timeToMinutes(appt.startTime);
    return doRangesOverlap(candidateStart, durationMinutes, apptStart, appt.durationMinutes);
  });
}

export interface SlotStatusItem {
  time: string;
  available: boolean;
  conflictAppointment?: Appointment;
}

export function getAllShiftSlotsWithAvailability(
  employee: Employee,
  appointments: Appointment[],
  date: string,
  durationMinutes: number,
  ignoreAppointmentId?: string
): SlotStatusItem[] {
  if (employee.status === EmployeeStatus.DAY_OFF) {
    return [];
  }

  const shiftStart = timeToMinutes(employee.shiftStart);
  const shiftEnd = timeToMinutes(employee.shiftEnd);
  const items: SlotStatusItem[] = [];

  for (let t = shiftStart; t + durationMinutes <= shiftEnd; t += 30) {
    const timeStr = minutesToTime(t);
    const conflict = findScheduleConflict(
      appointments,
      employee.id,
      date,
      timeStr,
      durationMinutes,
      ignoreAppointmentId
    );
    items.push({
      time: timeStr,
      available: !conflict,
      conflictAppointment: conflict,
    });
  }

  return items;
}

export function getAvailableSlotsForEmployee(
  employee: Employee,
  appointments: Appointment[],
  date: string,
  durationMinutes: number,
  ignoreAppointmentId?: string
): string[] {
  return getAllShiftSlotsWithAvailability(
    employee,
    appointments,
    date,
    durationMinutes,
    ignoreAppointmentId
  )
    .filter((s) => s.available)
    .map((s) => s.time);
}

export function getEmployeeDayMetrics(
  employee: Employee,
  appointments: Appointment[],
  date: string
): { bookedCount: number; bookedMinutes: number; shiftMinutes: number; utilizationPct: number; revenue: number } {
  const dayAppts = appointments.filter(
    (a) =>
      a.employeeId === employee.id &&
      a.date === date &&
      a.status !== AppointmentStatus.CANCELLED
  );
  const bookedMinutes = dayAppts.reduce((sum, a) => sum + a.durationMinutes, 0);
  const shiftMinutes = Math.max(1, timeToMinutes(employee.shiftEnd) - timeToMinutes(employee.shiftStart));
  const utilizationPct =
    employee.status === EmployeeStatus.DAY_OFF
      ? 0
      : Math.min(100, Math.round((bookedMinutes / shiftMinutes) * 100));
  const revenue = dayAppts.reduce((sum, a) => sum + a.price, 0);

  return {
    bookedCount: dayAppts.length,
    bookedMinutes,
    shiftMinutes,
    utilizationPct,
    revenue,
  };
}
