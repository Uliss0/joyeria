import Link from "next/link";
import { Button } from "@/components/ui/button";

export interface ShippingQuoteStatusProps {
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

export function ShippingQuoteNotice({
  loading,
  error,
  onRetry,
}: ShippingQuoteStatusProps) {
  if (loading)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Calculando envío...
      </p>
    );
  if (!error) return null;
  return (
    <div
      role="alert"
      className="space-y-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-400"
    >
      <p>{error}</p>
      {error.includes("sesión") ? (
        <Link
          href="/auth/signin?callbackUrl=%2Fcheckout"
          className="block underline"
        >
          Iniciar sesión y continuar
        </Link>
      ) : (
        onRetry && (
          <Button type="button" variant="outline" onClick={onRetry}>
            Volver a calcular envío
          </Button>
        )
      )}
    </div>
  );
}
