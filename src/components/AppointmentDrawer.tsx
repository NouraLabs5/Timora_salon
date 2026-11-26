import { FormEvent, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Calendar, Check, Trash2, X } from 'lucide-react';
import {
  Appointment,
  AppointmentStatus,
  Department,
  Employee,
  EmployeeStatus,
  SalonService,
} from '../types/salon';
import {
  formatCurrency,
  formatDuration,
  formatTimeDisplay,
  getAllShiftSlotsWithAvailability,
  getTodayISO,
} from '../utils/scheduling';
import { SalonImage } from './SalonImage';

interface AppointmentDrawerProps {
  isOpen: boolean;
  mode: 'create' | 'edit';
  employees: Employee[];
  services: SalonService[];
  appointments: Appointment[];
  initialAppointment?: Appointment | null;
  prefill?: {
    department?: Department;
    employeeId?: string;
    date?: string;
    startTime?: string;
    serviceId?: string;
  } | null;
  onClose: () => void;
  onCreate: (payload: {
    customerName: string;
    customerPhone: string;
    customerEmail: string;
    serviceId: string;
    employeeId: string;
    date: string;
    startTime: string;
    notes: string;
  }) => Promise<void>;
  onUpdate: (id: string, payload: Partial<Appointment>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function AppointmentDrawer({
  isOpen,
  mode,
  employees,
  services,
  appointments,
  initialAppointment,
  prefill,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
}: AppointmentDrawerProps) {
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [date, setDate] = useState(getTodayISO());
  const [startTime, setStartTime] = useState('10:00');
  const [status, setStatus] = useState<AppointmentStatus>(AppointmentStatus.CONFIRMED);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);

    if (mode === 'edit' && initialAppointment) {
      setCustomerName(initialAppointment.customerName);
      setCustomerPhone(initialAppointment.customerPhone);
      setCustomerEmail(initialAppointment.customerEmail);
      setServiceId(initialAppointment.serviceId);
      setEmployeeId(initialAppointment.employeeId);
      setDate(initialAppointment.date);
      setStartTime(initialAppointment.startTime);
      setStatus(initialAppointment.status);
      setNotes(initialAppointment.notes);
      return;
    }

    const defaultService =
      (prefill?.serviceId && services.find((s) => s.id === prefill.serviceId)) ||
      (prefill?.department && services.find((s) => s.department === prefill.department)) ||
      (prefill?.employeeId &&
        (() => {
          const emp = employees.find((e) => e.id === prefill.employeeId);
          return emp ? services.find((s) => s.department === emp.department) : undefined;
        })()) ||
      services[0];

    const targetDept = prefill?.department ?? defaultService?.department ?? Department.HAIR;
    const eligible = employees.filter((e) => e.department === targetDept);
    const defaultEmployee =
      (prefill?.employeeId && employees.find((e) => e.id === prefill.employeeId)) ||
      eligible.find((e) => e.status === EmployeeStatus.ON_DUTY) ||
      eligible[0] ||
      employees[0];

    setCustomerName('');
    setCustomerPhone('');
    setCustomerEmail('');
    setServiceId(defaultService?.id ?? '');
    setEmployeeId(defaultEmployee?.id ?? '');
    setDate(prefill?.date ?? getTodayISO());
    setStartTime(prefill?.startTime ?? '10:00');
    setStatus(AppointmentStatus.CONFIRMED);
    setNotes('');
  }, [isOpen, mode, initialAppointment, prefill, services, employees]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const selectedService = useMemo(
    () => services.find((s) => s.id === serviceId) ?? services[0],
    [services, serviceId]
  );

  const eligibleEmployees = useMemo(() => {
    if (!selectedService) return employees;
    const matched = employees.filter((e) => e.department === selectedService.department);
    return matched.length > 0 ? matched : employees;
  }, [employees, selectedService]);

  const selectedEmployee = useMemo(
    () => employees.find((e) => e.id === employeeId) ?? eligibleEmployees[0],
    [employees, employeeId, eligibleEmployees]
  );

  const slotStatuses = useMemo(() => {
    if (!selectedEmployee || !selectedService) return [];
    return getAllShiftSlotsWithAvailability(
      selectedEmployee,
      appointments,
      date,
      selectedService.durationMinutes,
      mode === 'edit' ? initialAppointment?.id : undefined
    );
  }, [selectedEmployee, selectedService, appointments, date, mode, initialAppointment]);

  useEffect(() => {
    if (!isOpen || slotStatuses.length === 0) return;
    const isCurrentOpen = slotStatuses.some((s) => s.time === startTime && s.available);
    if (!isCurrentOpen) {
      const firstOpen = slotStatuses.find((s) => s.available);
      if (firstOpen) {
        setStartTime(firstOpen.time);
      }
    }
  }, [isOpen, slotStatuses, startTime]);

  const handleServiceChange = (nextServiceId: string) => {
    setServiceId(nextServiceId);
    const nextSrv = services.find((s) => s.id === nextServiceId);
    if (!nextSrv) return;
    const currentEmp = employees.find((e) => e.id === employeeId);
    if (!currentEmp || currentEmp.department !== nextSrv.department) {
      const nextEmp =
        employees.find((e) => e.department === nextSrv.department && e.status === EmployeeStatus.ON_DUTY) ||
        employees.find((e) => e.department === nextSrv.department);
      if (nextEmp) {
        setEmployeeId(nextEmp.id);
      }
    }
  };

  if (!isOpen) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!customerName.trim() || !customerPhone.trim()) {
      setError('Customer full name and phone number are required.');
      return;
    }

    if (!selectedEmployee) {
      setError('Please select a salon specialist.');
      return;
    }

    if (status !== AppointmentStatus.CANCELLED && selectedEmployee.status === EmployeeStatus.DAY_OFF) {
      setError(`${selectedEmployee.name} is marked as Day Off.`);
      return;
    }

    const pickedSlot = slotStatuses.find((s) => s.time === startTime);
    if (status !== AppointmentStatus.CANCELLED && pickedSlot && !pickedSlot.available) {
      setError('Selected time slot is booked (Red). Choose a green available slot.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'create') {
        await onCreate({
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          customerEmail: customerEmail.trim(),
          serviceId,
          employeeId: selectedEmployee.id,
          date,
          startTime,
          notes: notes.trim(),
        });
      } else if (initialAppointment) {
        await onUpdate(initialAppointment.id, {
          customerName: customerName.trim(),
          customerPhone: customerPhone.trim(),
          customerEmail: customerEmail.trim(),
          serviceId,
          employeeId: selectedEmployee.id,
          date,
          startTime,
          status,
          notes: notes.trim(),
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save appointment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!initialAppointment) return;
    setSubmitting(true);
    setError(null);
    try {
      await onDelete(initialAppointment.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete appointment.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[1px]" onClick={onClose}>
      <aside
        className="w-full max-w-lg bg-[#FAF7F2] h-full border-l border-[#E6DDD0] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        aria-label={mode === 'create' ? 'New Customer Appointment' : 'Edit Customer Appointment'}
      >
        <div className="px-6 py-5 bg-white border-b border-[#E6DDD0] flex items-center justify-between gap-4">
          <div>
            <h2 className="font-editorial text-2xl font-semibold text-[#241B29]">
              {mode === 'create' ? 'New Appointment' : 'Manage Appointment'}
            </h2>
            <p className="text-xs text-[#5C535A]">
              {mode === 'create'
                ? 'Green slots are available; red slots are booked.'
                : `Booking ID ${initialAppointment?.id}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="p-2 rounded-lg text-[#5C535A] hover:text-[#241B29] hover:bg-[#F3EDE4] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="p-3.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Service */}
          <div className="space-y-1.5">
            <label htmlFor="drawer-service" className="block text-xs font-medium text-[#241B29]">
              Beauty Service
            </label>
            <select
              id="drawer-service"
              value={serviceId}
              onChange={(e) => handleServiceChange(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765]"
            >
              {Object.values(Department).map((dept) => {
                const deptServices = services.filter((s) => s.department === dept);
                if (deptServices.length === 0) return null;
                return (
                  <optgroup key={dept} label={dept}>
                    {deptServices.map((srv) => (
                      <option key={srv.id} value={srv.id}>
                        {srv.name} — {formatDuration(srv.durationMinutes)} ({formatCurrency(srv.price)})
                      </option>
                    ))}
                  </optgroup>
                );
              })}
            </select>
          </div>

          {/* Specialist */}
          <div className="space-y-2">
            <label className="block text-xs font-medium text-[#241B29]">
              Specialist ({selectedService?.department})
            </label>
            <div className="grid grid-cols-1 gap-2">
              {eligibleEmployees.map((emp) => {
                const isSelected = emp.id === selectedEmployee?.id;
                const empSlots = getAllShiftSlotsWithAvailability(
                  emp,
                  appointments,
                  date,
                  selectedService?.durationMinutes ?? 60,
                  mode === 'edit' ? initialAppointment?.id : undefined
                );
                const openCount = empSlots.filter((s) => s.available).length;
                return (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => {
                      setEmployeeId(emp.id);
                      const firstOpen = empSlots.find((s) => s.available);
                      if (firstOpen && !empSlots.some((s) => s.time === startTime && s.available)) {
                        setStartTime(firstOpen.time);
                      }
                    }}
                    className={`w-full p-2.5 rounded-lg border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#F8F4F9] border-[#5B3765]'
                        : 'bg-white border-[#E6DDD0] hover:border-[#5B3765]/50'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-md overflow-hidden border border-[#E6DDD0] shrink-0">
                        <SalonImage
                          src={emp.avatarUrl}
                          alt={emp.name}
                          fallbackTitle={emp.initials}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#241B29] truncate">{emp.name}</p>
                        <p className="text-[11px] text-[#5C535A] truncate">
                          {emp.station} · {emp.shiftStart}–{emp.shiftEnd}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-medium whitespace-nowrap ${
                        emp.status === EmployeeStatus.DAY_OFF
                          ? 'text-[#B91C1C]'
                          : openCount > 0
                            ? 'text-[#047857]'
                            : 'text-[#B91C1C]'
                      }`}
                    >
                      {emp.status === EmployeeStatus.DAY_OFF ? 'Day Off' : `${openCount} available`}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Date & Green/Red Slot Picker */}
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="drawer-date" className="block text-xs font-medium text-[#241B29]">
                Appointment Date
              </label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-[#5C535A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="drawer-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                  className="w-full pl-9 pr-3 py-2 text-sm font-mono tabular-nums bg-white border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765]"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#241B29]">Select Time Slot</span>
                <span className="text-[11px] text-[#5C535A]">Green = Open · Red = Booked</span>
              </div>

              {slotStatuses.length === 0 ? (
                <p className="text-xs text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] p-3 rounded-lg">
                  No shift availability on this day.
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2 max-h-44 overflow-y-auto pr-1">
                  {slotStatuses.map((slot) => {
                    const isPicked = slot.available && startTime === slot.time;
                    if (!slot.available) {
                      return (
                        <button
                          key={slot.time}
                          type="button"
                          disabled
                          className="px-2 py-1.5 rounded-md border bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C] text-left cursor-not-allowed"
                        >
                          <span className="block font-mono text-[11px] line-through tabular-nums">
                            {formatTimeDisplay(slot.time)}
                          </span>
                          <span className="block text-[10px] font-semibold">Booked</span>
                        </button>
                      );
                    }
                    return (
                      <button
                        key={slot.time}
                        type="button"
                        onClick={() => setStartTime(slot.time)}
                        className={`px-2 py-1.5 rounded-md border text-left transition-colors cursor-pointer ${
                          isPicked
                            ? 'bg-[#5B3765] border-[#5B3765] text-white'
                            : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857] hover:border-[#047857]'
                        }`}
                      >
                        <span className="block font-mono text-[11px] font-semibold tabular-nums">
                          {formatTimeDisplay(slot.time)}
                        </span>
                        <span className="block text-[10px]">
                          {isPicked ? 'Selected' : 'Available'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {mode === 'edit' && (
            <div className="space-y-2">
              <label className="block text-xs font-medium text-[#241B29]">Visit Status</label>
              <div className="grid grid-cols-3 gap-2">
                {Object.values(AppointmentStatus).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatus(st)}
                    className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                      status === st
                        ? 'bg-[#5B3765] text-white border-[#5B3765]'
                        : 'bg-white text-[#5C535A] border-[#E6DDD0] hover:text-[#241B29]'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Customer Info */}
          <div className="pt-4 border-t border-[#E6DDD0] space-y-3.5">
            <h3 className="text-sm font-semibold text-[#241B29]">Guest Information</h3>
            <div className="space-y-1">
              <label htmlFor="drawer-guest-name" className="block text-xs font-medium text-[#5C535A]">
                Full Name
              </label>
              <input
                id="drawer-guest-name"
                type="text"
                required
                placeholder="e.g. Eleanor Sterling"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-white border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="drawer-guest-phone" className="block text-xs font-medium text-[#5C535A]">
                  Phone Number
                </label>
                <input
                  id="drawer-guest-phone"
                  type="tel"
                  required
                  placeholder="(415) 555-0199"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-white border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765]"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="drawer-guest-email" className="block text-xs font-medium text-[#5C535A]">
                  Email
                </label>
                <input
                  id="drawer-guest-email"
                  type="email"
                  placeholder="guest@example.com"
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-white border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765]"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="drawer-guest-notes" className="block text-xs font-medium text-[#5C535A]">
                Notes
              </label>
              <textarea
                id="drawer-guest-notes"
                rows={2}
                placeholder="Color formula, sensitivity, or hospitality notes."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-white border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765] resize-none"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-[#E6DDD0] flex items-center justify-between gap-3">
            {mode === 'edit' && initialAppointment ? (
              <button
                type="button"
                onClick={handleDelete}
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium text-[#B91C1C] bg-white border border-[#FECACA] rounded-lg hover:bg-[#FEF2F2] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove</span>
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 text-xs font-medium text-[#5C535A] bg-white border border-[#E6DDD0] rounded-lg hover:text-[#241B29] transition-colors whitespace-nowrap cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-medium text-white bg-[#5B3765] rounded-lg hover:bg-[#46284F] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{submitting ? 'Saving...' : mode === 'create' ? 'Confirm Booking' : 'Save Changes'}</span>
              </button>
            </div>
          </div>
        </form>
      </aside>
    </div>
  );
}
