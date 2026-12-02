export type InsuranceRecord = {
  selected: boolean;
  status: string;
  cost: number;
  declaredValue: number;
  trackingNumber?: string;
  reference?: string;
  confirmedAt?: string;
  terms?: string;
};

export function readOrderInsurance(snapshot: unknown): InsuranceRecord | null {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot))
    return null;
  const raw = (snapshot as Record<string, unknown>).insurance;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const data = raw as Record<string, unknown>;
  if (
    typeof data.selected !== "boolean" ||
    typeof data.cost !== "number" ||
    !Number.isFinite(data.cost) ||
    typeof data.declaredValue !== "number" ||
    !Number.isFinite(data.declaredValue)
  )
    return null;
  return data as unknown as InsuranceRecord;
}
