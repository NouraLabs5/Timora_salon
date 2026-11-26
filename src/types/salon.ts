export enum Department {
  HAIR = 'Hair Artistry',
  SKIN = 'Skin & Facial',
  NAILS = 'Nail Studio',
  BROWS = 'Brows & Lashes',
}

export enum EmployeeStatus {
  ON_DUTY = 'On Duty',
  ON_BREAK = 'On Break',
  DAY_OFF = 'Day Off',
}

export enum AppointmentStatus {
  CONFIRMED = 'Confirmed',
  CHECKED_IN = 'Checked In',
  IN_CHAIR = 'In Chair',
  COMPLETED = 'Completed',
  CANCELLED = 'Cancelled',
}

export enum NotificationType {
  CONFIRMATION = 'Booking Confirmation',
  UPDATE = 'Schedule Update',
  CANCELLATION = 'Cancellation',
}

export interface Employee {
  id: string;
  name: string;
  initials: string;
  avatarUrl: string;
  role: string;
  department: Department;
  station: string;
  status: EmployeeStatus;
  workingDays: string;
  shiftStart: string; // HH:MM
  shiftEnd: string;   // HH:MM
  specialties: string[];
  experienceYears: number;
  phone: string;
  email: string;
  bio: string;
}

export interface SalonService {
  id: string;
  name: string;
  department: Department;
  durationMinutes: number;
  price: number;
  description: string;
}

export interface Appointment {
  id: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  serviceId: string;
  employeeId: string;
  date: string;      // YYYY-MM-DD
  startTime: string; // HH:MM
  durationMinutes: number;
  price: number;
  status: AppointmentStatus;
  notes: string;
  createdAt: string;
}

export interface SalonNotification {
  id: string;
  appointmentId: string;
  type: NotificationType;
  title: string;
  message: string;
  customerName: string;
  customerContact: string;
  timestamp: string;
  read: boolean;
}

export interface SalonStore {
  version: number;
  employees: Employee[];
  services: SalonService[];
  appointments: Appointment[];
  notifications: SalonNotification[];
}

export interface SmartBookingRecommendation {
  serviceId: string;
  employeeId: string;
  date: string;
  startTime: string;
  reason: string;
}

export interface AdminAiMetrics {
  focusDate: string;
  dailyBookingsCount: number;
  dailyRevenue: number;
  weeklyBookingsCount: number;
  weeklyRevenue: number;
  peakHours: { hourLabel: string; count: number }[];
  topServices: { serviceId: string; name: string; bookings: number; revenue: number }[];
  employeeLoads: {
    employeeId: string;
    name: string;
    station: string;
    status: EmployeeStatus;
    dailyBookings: number;
    utilizationPct: number;
  }[];
}

export interface AdminAiInsights {
  summary: string;
  peakHoursAnalysis: string;
  topServicesInsight: string;
  scheduleRecommendations: {
    employeeName: string;
    currentLoad: string;
    recommendation: string;
  }[];
  answerToQuestion: string;
}

export interface AdminAiResponse {
  metrics: AdminAiMetrics;
  insights: AdminAiInsights;
}
