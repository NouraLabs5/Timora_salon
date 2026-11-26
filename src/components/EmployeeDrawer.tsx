import { FormEvent, useEffect, useState } from 'react';
import { AlertCircle, Check, X } from 'lucide-react';
import { Department, Employee, EmployeeStatus } from '../types/salon';
import { SalonImage } from './SalonImage';

interface EmployeeDrawerProps {
  employee: Employee | null;
  onClose: () => void;
  onSave: (id: string, updates: Partial<Employee>) => Promise<void>;
}

export function EmployeeDrawer({ employee, onClose, onSave }: EmployeeDrawerProps) {
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [department, setDepartment] = useState<Department>(Department.HAIR);
  const [station, setStation] = useState('');
  const [status, setStatus] = useState<EmployeeStatus>(EmployeeStatus.ON_DUTY);
  const [workingDays, setWorkingDays] = useState('Mon – Fri');
  const [shiftStart, setShiftStart] = useState('09:00');
  const [shiftEnd, setShiftEnd] = useState('17:30');
  const [specialtiesInput, setSpecialtiesInput] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [bio, setBio] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!employee) return;
    setError(null);
    setName(employee.name);
    setRole(employee.role);
    setDepartment(employee.department);
    setStation(employee.station);
    setStatus(employee.status);
    setWorkingDays(employee.workingDays);
    setShiftStart(employee.shiftStart);
    setShiftEnd(employee.shiftEnd);
    setSpecialtiesInput(employee.specialties.join(', '));
    setPhone(employee.phone);
    setEmail(employee.email);
    setBio(employee.bio);
  }, [employee]);

  useEffect(() => {
    if (!employee) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [employee, onClose]);

  if (!employee) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!name.trim() || !role.trim() || !station.trim()) {
      setError('Specialist name, role title, and station are required.');
      return;
    }

    if (shiftStart >= shiftEnd) {
      setError('Shift end time must be later than shift start time.');
      return;
    }

    const parsedSpecialties = specialtiesInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    setSaving(true);
    try {
      await onSave(employee.id, {
        name: name.trim(),
        role: role.trim(),
        department,
        station: station.trim(),
        status,
        workingDays: workingDays.trim(),
        shiftStart,
        shiftEnd,
        specialties: parsedSpecialties.length > 0 ? parsedSpecialties : employee.specialties,
        phone: phone.trim(),
        email: email.trim(),
        bio: bio.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save specialist details.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[1px]" onClick={onClose}>
      <aside
        className="w-full max-w-lg bg-[#FAF7F2] h-full border-l border-[#E6DDD0] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        aria-label={`Edit ${employee.name}`}
      >
        <div className="px-6 py-5 bg-white border-b border-[#E6DDD0] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-lg overflow-hidden border border-[#E6DDD0] shrink-0">
              <SalonImage
                src={employee.avatarUrl}
                alt={employee.name}
                fallbackTitle={employee.initials}
                className="w-full h-full object-cover"
              />
            </div>
            <div>
              <h2 className="font-editorial text-2xl font-semibold text-[#241B29]">
                Edit Specialist
              </h2>
              <p className="text-xs text-[#5C535A]">
                Update profile, working schedule, and services.
              </p>
            </div>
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="emp-name" className="block text-xs font-medium text-[#241B29]">
                Full Name
              </label>
              <input
                id="emp-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-white border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="emp-role" className="block text-xs font-medium text-[#241B29]">
                Title / Role
              </label>
              <input
                id="emp-role"
                type="text"
                required
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-white border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="emp-dept" className="block text-xs font-medium text-[#241B29]">
                Department
              </label>
              <select
                id="emp-dept"
                value={department}
                onChange={(e) => setDepartment(e.target.value as Department)}
                className="w-full px-3.5 py-2 text-sm bg-white border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765]"
              >
                {Object.values(Department).map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="emp-station" className="block text-xs font-medium text-[#241B29]">
                Assigned Station
              </label>
              <input
                id="emp-station"
                type="text"
                required
                value={station}
                onChange={(e) => setStation(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-white border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765]"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-[#241B29]">Duty Status</label>
            <div className="grid grid-cols-3 gap-2">
              {Object.values(EmployeeStatus).map((st) => (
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

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="emp-days" className="block text-xs font-medium text-[#241B29]">
                Working Days
              </label>
              <input
                id="emp-days"
                type="text"
                value={workingDays}
                onChange={(e) => setWorkingDays(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765]"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="emp-start" className="block text-xs font-medium text-[#241B29]">
                Shift Start
              </label>
              <input
                id="emp-start"
                type="time"
                value={shiftStart}
                onChange={(e) => setShiftStart(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765]"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="emp-end" className="block text-xs font-medium text-[#241B29]">
                Shift End
              </label>
              <input
                id="emp-end"
                type="time"
                value={shiftEnd}
                onChange={(e) => setShiftEnd(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="emp-spec" className="block text-xs font-medium text-[#241B29]">
              Beauty Services (comma-separated)
            </label>
            <input
              id="emp-spec"
              type="text"
              value={specialtiesInput}
              onChange={(e) => setSpecialtiesInput(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-white border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="emp-phone" className="block text-xs font-medium text-[#5C535A]">
                Direct Phone
              </label>
              <input
                id="emp-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-white border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765]"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="emp-email" className="block text-xs font-medium text-[#5C535A]">
                Email
              </label>
              <input
                id="emp-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-white border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="emp-bio" className="block text-xs font-medium text-[#5C535A]">
              Bio
            </label>
            <textarea
              id="emp-bio"
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-white border border-[#E6DDD0] rounded-lg text-[#241B29] focus:outline-none focus:border-[#5B3765] resize-none"
            />
          </div>

          <div className="pt-4 border-t border-[#E6DDD0] flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-xs font-medium text-[#5C535A] bg-white border border-[#E6DDD0] rounded-lg hover:text-[#241B29] transition-colors whitespace-nowrap cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-medium text-white bg-[#5B3765] rounded-lg hover:bg-[#46284F] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save Specialist'}</span>
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}
