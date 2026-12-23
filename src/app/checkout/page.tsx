import Checkout from "@/features/checkout/Checkout";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth/config";
import { getShippingSettings } from "@/lib/shipping/settings";
import { getEnabledModoConfig } from "@/lib/payments/modo-client";
import { getPaywayPublicCheckoutConfig } from "@/lib/payments/payway-client";

export const metadata = {
  title: "Checkout | MOKSHA - Joyería Premium",
  description: "Completa tu pedido de manera segura en MOKSHA.",
  robots: {
    index: false,
    follow: false,
  },
};

export default async function CheckoutPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/auth/signin?callbackUrl=%2Fcheckout");
  const shipping = await getShippingSettings();
  return (
    <Checkout
      customerId={session.user.id}
      shippingWorkflow={shipping.workflow}
      modoEnabled={Boolean(getEnabledModoConfig())}
      paywayConfig={getPaywayPublicCheckoutConfig()}
    />
  );
}
