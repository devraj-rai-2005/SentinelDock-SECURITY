import { AlertOctagon, AlertTriangle, CheckCircle2, Info, ShieldAlert } from 'lucide-react';
import type { Severity } from '../engine/types';

export function SeverityBadge({ severity, labelOverride }: { severity: Severity | 'OK'; labelOverride?: string }) {
  const Icon =
    severity === 'CRITICAL'
      ? AlertOctagon
      : severity === 'HIGH'
      ? ShieldAlert
      : severity === 'MEDIUM'
      ? AlertTriangle
      : severity === 'LOW'
      ? Info
      : CheckCircle2;

  return (
    <span className={`sev-badge sev-${severity}`}>
      <Icon size={12} aria-hidden="true" />
      <span>{labelOverride ?? severity}</span>
    </span>
  );
}
