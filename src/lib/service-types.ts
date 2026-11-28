/**
 * Service Type Utilities for EZCOOL
 * Maps between the 14 customer-facing service options and the PostgreSQL enum
 * to ensure 100% backwards-compatibility and zero database insertion failures.
 */

export const SERVICE_OPTIONS = [
  'General AC Servicing',
  'Deep AC Cleaning',
  'AC Not Cooling / Poor Cooling',
  'AC Gas Refilling',
  'Gas Leakage Inspection',
  'Water Leakage Problem',
  'AC Installation',
  'AC Uninstallation',
  'AC Repair',
  'Unusual Noise or Vibration',
  'Electrical / Wiring Issue',
  'PCB / Compressor Problem',
  'Other Service',
  "Not Sure – I Don't Know What's Wrong With My AC",
] as const;

export type ServiceOption = typeof SERVICE_OPTIONS[number];

export const LEGACY_SERVICE_ENUMS = [
  'AC Servicing',
  'AC Repair',
  'AC Installation',
  'Gas Refill & Clean',
] as const;

export type LegacyServiceEnum = typeof LEGACY_SERVICE_ENUMS[number];

/**
 * Maps any extended service option to a compatible PostgreSQL legacy enum value.
 */
export function mapToLegacyServiceEnum(service: string): LegacyServiceEnum {
  const s = (service || '').toLowerCase().trim();

  // 1. Installation / Uninstallation
  if (s.includes('installation') || s.includes('uninstallation')) {
    return 'AC Installation';
  }

  // 2. Gas Refill / Gas Leakage
  if (s.includes('gas') || s.includes('refill') || s.includes('leakage inspection')) {
    return 'Gas Refill & Clean';
  }

  // 3. Repair / Cooling / Water / Noise / Electrical / Compressor
  if (
    s.includes('repair') ||
    s.includes('cooling') ||
    s.includes('water') ||
    s.includes('noise') ||
    s.includes('vibration') ||
    s.includes('wiring') ||
    s.includes('electrical') ||
    s.includes('compressor') ||
    s.includes('pcb')
  ) {
    return 'AC Repair';
  }

  // 4. Default to General Servicing for servicing, cleaning, inspection, diagnosis, other
  return 'AC Servicing';
}

/**
 * Resolves customer service selection into the standardized service type string.
 */
export function resolveServiceType(
  serviceType?: string | null,
  otherDescription?: string | null
): string {
  if (!serviceType || typeof serviceType !== 'string' || !serviceType.trim()) {
    return 'General AC Servicing';
  }

  const trimmed = serviceType.trim();

  if (trimmed === "Not Sure – I Don't Know What's Wrong With My AC") {
    return 'General Inspection / Problem Diagnosis';
  }

  if (trimmed === 'Other Service') {
    const desc = otherDescription ? String(otherDescription).trim() : '';
    return desc ? `Other Service: ${desc}` : 'Other Service';
  }

  return trimmed;
}
