export interface BrevoContactSyncResult {
  synced: boolean;
  skipped?: boolean;
  error?: string;
}

function getBrevoMarketingConfig() {
  const apiKey = process.env.BREVO_API_KEY?.trim();
  if (!apiKey) return null;
  const rawListId = process.env.BREVO_MARKETING_LIST_ID?.trim();
  const parsedListId = rawListId ? Number(rawListId) : null;
  const listId =
    parsedListId !== null && Number.isSafeInteger(parsedListId) && parsedListId > 0
      ? parsedListId
      : null;
  return { apiKey, listId };
}

/**
 * Syncs a marketing opt-in / opt-out contact into Brevo Contacts API v3.
 * Once synced to your Brevo List, you can create and send Mailchimp-style
 * promotional campaigns directly from Brevo's visual campaign editor.
 */
export async function syncContactToBrevo(input: {
  email: string;
  name?: string | null;
  source?: string;
  subscribed: boolean;
}): Promise<BrevoContactSyncResult> {
  const config = getBrevoMarketingConfig();
  if (!config) {
    return { synced: false, skipped: true };
  }

  try {
    if (input.subscribed) {
      const attributes: Record<string, string> = {};
      if (input.name?.trim()) attributes.NOMBRE = input.name.trim().slice(0, 100);
      if (input.source?.trim()) attributes.ORIGEN = input.source.trim().slice(0, 32);

      const response = await fetch("https://api.brevo.com/v3/contacts", {
        method: "POST",
        headers: {
          "api-key": config.apiKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          email: input.email,
          ...(Object.keys(attributes).length > 0 ? { attributes } : {}),
          ...(config.listId ? { listIds: [config.listId] } : {}),
          emailBlacklisted: false,
          updateEnabled: true,
        }),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(8_000),
      });

      if (response.ok || response.status === 201 || response.status === 204) {
        return { synced: true };
      }

      return {
        synced: false,
        error: `Brevo devolvió HTTP ${response.status} al sincronizar el contacto.`,
      };
    }

    const response = await fetch(
      `https://api.brevo.com/v3/contacts/${encodeURIComponent(input.email)}`,
      {
        method: "PUT",
        headers: {
          "api-key": config.apiKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          emailBlacklisted: true,
          ...(config.listId ? { unlinkListIds: [config.listId] } : {}),
        }),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(8_000),
      },
    );

    if (response.ok || response.status === 204 || response.status === 404) {
      return { synced: true };
    }

    return {
      synced: false,
      error: `Brevo devolvió HTTP ${response.status} al procesar la baja.`,
    };
  } catch {
    return {
      synced: false,
      error: "No se pudo conectar con Brevo para sincronizar el contacto.",
    };
  }
}
