'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { CalendarDays, ChevronDown, ChevronUp, Mail, MapPin, Phone, Search, Users } from 'lucide-react';

export interface CustomerBookingSummary {
  id: string;
  booking_ref: string;
  service_type: string;
  system_type: string;
  preferred_date: string;
  scheduled_service_date?: string | null;
  status: string;
  service_address: string;
  created_at: string;
}

export interface CustomerRecord {
  key: string;
  name: string;
  phone: string;
  email: string;
  latestAddress: string;
  totalBookings: number;
  latestBookingDate: string;
  servicesUsed: string[];
  bookings: CustomerBookingSummary[];
}

function formatDate(value?: string | null) {
  if (!value) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(value));
  } catch {
    return value;
  }
}

export default function CustomersManager({
  customers,
  loadError,
}: {
  customers: CustomerRecord[];
  loadError?: string | null;
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((c) => {
      const hay = `${c.name} ${c.email} ${c.phone} ${c.latestAddress}`.toLowerCase();
      return hay.includes(q);
    });
  }, [customers, searchQuery]);

  return (
    <div className="space-y-6">
      {loadError && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
          {loadError}
        </div>
      )}

      <div className="rounded-2xl border border-[#dcecf7] bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full max-w-md">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search customers by name, email, or phone..."
              aria-label="Search customers"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm text-slate-800 outline-none focus:border-sky-400 focus:bg-white"
            />
          </div>
          <p className="text-xs font-medium text-slate-500">
            {filtered.length} unique {filtered.length === 1 ? 'customer' : 'customers'}
          </p>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-[#dcecf7] bg-white px-6 py-14 text-center shadow-sm">
          <Users className="mx-auto text-slate-300" size={30} />
          <p className="mt-3 text-sm font-semibold text-slate-700">No customers found</p>
          <p className="mt-1 text-xs text-slate-400">
            Customer profiles are automatically derived from actual booking records.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((customer) => {
            const expanded = expandedKey === customer.key;
            return (
              <div
                key={customer.key}
                className="overflow-hidden rounded-2xl border border-[#dcecf7] bg-white shadow-sm"
              >
                <button
                  type="button"
                  onClick={() => setExpandedKey(expanded ? null : customer.key)}
                  aria-expanded={expanded}
                  className="flex w-full flex-wrap items-center justify-between gap-4 px-5 py-4 text-left transition hover:bg-sky-50/40"
                >
                  <div className="min-w-[220px] flex-1">
                    <p className="text-base font-bold text-[#0f2744]">{customer.name}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Phone size={13} className="text-sky-600" /> {customer.phone || '—'}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Mail size={13} className="text-sky-600" /> {customer.email || '—'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-5 text-xs">
                    <div>
                      <span className="block text-slate-400">Total bookings</span>
                      <span className="font-bold text-[#0f2744]">{customer.totalBookings}</span>
                    </div>
                    <div>
                      <span className="block text-slate-400">Latest booking</span>
                      <span className="font-semibold text-slate-700">
                        {formatDate(customer.latestBookingDate)}
                      </span>
                    </div>
                    <span className="rounded-lg bg-slate-100 p-1.5 text-slate-600">
                      {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </span>
                  </div>
                </button>

                {expanded && (
                  <div className="border-t border-slate-100 bg-[#f8fbfe] px-5 py-4 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-4 text-xs text-slate-600">
                      <p className="inline-flex items-start gap-1.5">
                        <MapPin size={14} className="mt-0.5 shrink-0 text-sky-600" />
                        <span>
                          <strong>Latest Address:</strong> {customer.latestAddress}
                        </span>
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {customer.servicesUsed.map((srv) => (
                          <span
                            key={srv}
                            className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-medium text-sky-800"
                          >
                            {srv}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                      <table className="w-full min-w-[600px] text-left text-xs">
                        <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                          <tr>
                            <th className="px-4 py-2.5 font-semibold">Reference</th>
                            <th className="px-4 py-2.5 font-semibold">Service</th>
                            <th className="px-4 py-2.5 font-semibold">Service Date</th>
                            <th className="px-4 py-2.5 font-semibold">Status</th>
                            <th className="px-4 py-2.5 font-semibold text-right">Details</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {customer.bookings.map((b) => (
                            <tr key={b.id}>
                              <td className="px-4 py-2.5 font-mono font-semibold text-sky-700">
                                {b.booking_ref}
                              </td>
                              <td className="px-4 py-2.5 text-slate-700">{b.service_type}</td>
                              <td className="px-4 py-2.5 text-slate-600">
                                <span className="inline-flex items-center gap-1">
                                  <CalendarDays size={12} className="text-slate-400" />
                                  {formatDate(b.scheduled_service_date || b.preferred_date)}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 font-semibold text-slate-700">
                                {String(b.status).replaceAll('_', ' ')}
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                <Link
                                  href={`/admin/bookings?ref=${encodeURIComponent(b.booking_ref)}`}
                                  className="font-semibold text-sky-700 hover:underline"
                                >
                                  View Booking
                                </Link>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
