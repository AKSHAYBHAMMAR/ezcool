'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Database,
  Edit3,
  Mail,
  Phone,
  Plus,
  Power,
  Wrench,
  X,
} from 'lucide-react';
import type { Technician } from '@/types/database';

export interface AssignedBookingPreview {
  booking_ref: string;
  customer_name: string;
  service_type: string;
  preferred_date: string;
  scheduled_service_date?: string | null;
  status: string;
}

export interface TechnicianWithAssignments extends Technician {
  assignedBookings: AssignedBookingPreview[];
}

export default function TechniciansManager({
  initialTechnicians,
  migrationRequired,
  loadError,
}: {
  initialTechnicians: TechnicianWithAssignments[];
  migrationRequired?: boolean;
  loadError?: string | null;
}) {
  const router = useRouter();
  const [technicians, setTechnicians] = useState<TechnicianWithAssignments[]>(initialTechnicians);
  const [modalMode, setModalMode] = useState<'add' | 'edit' | null>(null);
  const [editingTech, setEditingTech] = useState<TechnicianWithAssignments | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [specialization, setSpecialization] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    loadError ? { type: 'error', message: loadError } : null
  );
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmToggle, setConfirmToggle] = useState<TechnicianWithAssignments | null>(null);

  function openAdd() {
    setModalMode('add');
    setEditingTech(null);
    setName('');
    setPhone('');
    setEmail('');
    setSpecialization('');
    setNotes('');
    setFeedback(null);
  }

  function openEdit(t: TechnicianWithAssignments) {
    setModalMode('edit');
    setEditingTech(t);
    setName(t.name);
    setPhone(t.phone);
    setEmail(t.email || '');
    setSpecialization(t.specialization || '');
    setNotes(t.notes || '');
    setFeedback(null);
  }

  async function reloadTechnicians() {
    const res = await fetch('/api/admin/technicians', { cache: 'no-store' });
    const data = await res.json();
    if (res.ok && Array.isArray(data.technicians)) {
      const existingAssignments = new Map(technicians.map((t) => [t.id, t.assignedBookings]));
      setTechnicians(
        data.technicians.map((t: Technician) => ({
          ...t,
          assignedBookings: existingAssignments.get(t.id) || [],
        }))
      );
    }
    router.refresh();
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const cleanPhone = phone.replace(/\D/g, '');
    if (name.trim().length < 2) {
      setFeedback({ type: 'error', message: 'Technician name must be at least 2 characters.' });
      return;
    }
    if (cleanPhone.length !== 10) {
      setFeedback({ type: 'error', message: 'Phone number must be exactly 10 digits.' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const url =
        modalMode === 'edit' && editingTech
          ? `/api/admin/technicians/${encodeURIComponent(editingTech.id)}`
          : '/api/admin/technicians';
      const method = modalMode === 'edit' ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          phone: cleanPhone,
          email: email.trim() || null,
          specialization: specialization.trim() || null,
          notes: notes.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save technician.');
      }

      setModalMode(null);
      setFeedback({
        type: 'success',
        message: modalMode === 'edit' ? 'Technician updated successfully.' : 'Technician added successfully.',
      });
      await reloadTechnicians();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to save technician.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function executeToggleActive(tech: TechnicianWithAssignments) {
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/technicians/${encodeURIComponent(tech.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: !tech.is_active }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update technician status.');
      }
      setFeedback({
        type: 'success',
        message: `${tech.name} is now ${!tech.is_active ? 'active' : 'inactive'}.`,
      });
      await reloadTechnicians();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to update status.',
      });
    } finally {
      setSubmitting(false);
      setConfirmToggle(null);
    }
  }

  if (migrationRequired) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-white p-6 shadow-sm">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-amber-50 p-3 text-amber-700">
            <Database size={22} />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#0f2744]">Technicians Migration Required</h2>
            <p className="mt-1.5 text-sm text-slate-600">
              The <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">public.technicians</code> table
              does not exist yet in your Supabase project. Apply the migration file:
            </p>
            <p className="mt-2 font-mono text-xs font-semibold text-sky-700">
              supabase/migrations/20261202_admin_technicians_and_rls_hardening.sql
            </p>
            <p className="mt-2 text-xs text-slate-500">
              Once applied in Supabase SQL Editor, reload this page to add and manage technicians.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          role="alert"
          className={`flex items-start justify-between gap-3 rounded-xl border p-4 text-sm ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span>{feedback.message}</span>
          <button type="button" onClick={() => setFeedback(null)} aria-label="Dismiss message">
            <X size={16} />
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#dcecf7] bg-white p-4 shadow-sm sm:p-5">
        <div>
          <h2 className="text-base font-bold text-[#0f2744]">Service Technicians</h2>
          <p className="text-xs text-slate-500">
            Manage verified EZCOOL field technicians and view their assigned bookings
          </p>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0284c7] px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#0369a1]"
        >
          <Plus size={16} /> Add Technician
        </button>
      </div>

      {technicians.length === 0 ? (
        <div className="rounded-2xl border border-[#dcecf7] bg-white px-6 py-14 text-center shadow-sm">
          <Wrench className="mx-auto text-slate-300" size={30} />
          <p className="mt-3 text-sm font-semibold text-slate-700">No technicians registered yet</p>
          <p className="mt-1 text-xs text-slate-400">
            Click &ldquo;Add Technician&rdquo; to register your first specialist.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {technicians.map((tech) => {
            const expanded = expandedId === tech.id;
            return (
              <div
                key={tech.id}
                className="rounded-2xl border border-[#dcecf7] bg-white p-5 shadow-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-[#0f2744]">{tech.name}</h3>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          tech.is_active
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {tech.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                    {tech.specialization && (
                      <p className="mt-0.5 text-xs font-medium text-sky-700">{tech.specialization}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEdit(tech)}
                      className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                      title="Edit technician"
                      aria-label={`Edit ${tech.name}`}
                    >
                      <Edit3 size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmToggle(tech)}
                      className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                      title={tech.is_active ? 'Deactivate technician' : 'Activate technician'}
                      aria-label={tech.is_active ? `Deactivate ${tech.name}` : `Activate ${tech.name}`}
                    >
                      <Power size={14} />
                    </button>
                  </div>
                </div>

                <div className="mt-4 space-y-1.5 text-xs text-slate-600">
                  <p className="inline-flex items-center gap-1.5">
                    <Phone size={13} className="text-sky-600" /> {tech.phone}
                  </p>
                  {tech.email && (
                    <p className="ml-4 inline-flex items-center gap-1.5">
                      <Mail size={13} className="text-sky-600" /> {tech.email}
                    </p>
                  )}
                  {tech.notes && <p className="text-slate-500">Notes: {tech.notes}</p>}
                </div>

                <div className="mt-4 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : tech.id)}
                    className="text-xs font-semibold text-sky-700 hover:underline"
                  >
                    Assigned bookings ({tech.assignedBookings.length}) {expanded ? '▲' : '▼'}
                  </button>

                  {expanded && (
                    <div className="mt-3 space-y-2">
                      {tech.assignedBookings.length === 0 ? (
                        <p className="text-xs text-slate-400">No bookings assigned yet.</p>
                      ) : (
                        tech.assignedBookings.map((b) => (
                          <div
                            key={b.booking_ref}
                            className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs"
                          >
                            <div>
                              <Link
                                href={`/admin/bookings?ref=${encodeURIComponent(b.booking_ref)}`}
                                className="font-mono font-semibold text-sky-700 hover:underline"
                              >
                                {b.booking_ref}
                              </Link>
                              <span className="ml-2 text-slate-600">
                                {b.customer_name} · {b.service_type}
                              </span>
                            </div>
                            <span className="font-semibold text-slate-600">
                              {String(b.status).replaceAll('_', ' ')}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Technician Modal */}
      {modalMode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4"
          role="dialog"
          aria-modal="true"
          aria-label={modalMode === 'edit' ? 'Edit Technician' : 'Add Technician'}
        >
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#0f2744]">
                {modalMode === 'edit' ? 'Edit Technician' : 'Add Technician'}
              </h3>
              <button type="button" onClick={() => setModalMode(null)} aria-label="Close modal">
                <X size={18} className="text-slate-400" />
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Full Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                10-Digit Mobile Number *
              </label>
              <input
                type="tel"
                required
                maxLength={10}
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder="10-digit mobile number"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Email (optional)
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Specialization (optional)
              </label>
              <input
                type="text"
                value={specialization}
                onChange={(e) => setSpecialization(e.target.value)}
                placeholder="e.g. Split AC, VRF / Gas Refill"
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Notes (optional)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-xl bg-[#0284c7] px-4 py-2 text-xs font-bold text-white hover:bg-[#0369a1] disabled:opacity-50"
              >
                {submitting ? 'Saving…' : 'Save Technician'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Activate / Deactivate Confirmation Dialog */}
      {confirmToggle && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4"
          role="alertdialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-amber-50 p-2.5 text-amber-600">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h4 className="text-base font-bold text-[#0f2744]">
                  {confirmToggle.is_active ? 'Deactivate technician?' : 'Activate technician?'}
                </h4>
                <p className="mt-1.5 text-sm text-slate-600">
                  {confirmToggle.is_active
                    ? `${confirmToggle.name} will no longer appear in active dispatch selections. Existing booking records remain intact.`
                    : `${confirmToggle.name} will become available for new booking assignments.`}
                </p>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmToggle(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => executeToggleActive(confirmToggle)}
                className="rounded-lg bg-[#0284c7] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0369a1]"
              >
                {submitting ? 'Updating…' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
