import { formatCurrency } from "@/lib/orders";
import { readOrderInsurance } from "@/lib/shipping/insurance-view";

export function OrderInsurance({ snapshot }: { snapshot: unknown }) {
  const insurance = readOrderInsurance(snapshot);
  if (!insurance?.selected) return null;
  return (
    <div className="space-y-1 text-sm">
      <p className="font-medium">
        Valor Declarado · {formatCurrency(insurance.cost)}
      </p>
      <p>Valor del contenido: {formatCurrency(insurance.declaredValue)}</p>
      <p className="opacity-75">
        {insurance.status === "CONFIRMED"
          ? "Contratación registrada por la tienda."
          : "La tienda registrará la contratación de la cobertura antes del despacho."}
      </p>
      {insurance.terms && (
        <p className="text-xs opacity-75">{insurance.terms}</p>
      )}
    </div>
  );
}
