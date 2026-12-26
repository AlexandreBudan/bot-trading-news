import { DiscordAPIError, RESTJSONErrorCodes, type Client, type MessageCreateOptions } from "discord.js";

export type DmResult = { readonly ok: true } | { readonly ok: false; readonly reason: string };

/**
 * Envoie un MP à un utilisateur.
 * Discord peut refuser (code 50007) : MP fermés, ou aucun serveur en commun avec le bot
 * selon les règles de Discord. On renvoie une raison lisible au lieu de lever.
 */
export async function sendDm(client: Client, userId: string, message: MessageCreateOptions): Promise<DmResult> {
  try {
    const channel = await client.users.createDM(userId);
    await channel.send(message);
    return { ok: true };
  } catch (error) {
    if (error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.CannotSendMessagesToThisUser) {
      return { ok: false, reason: "Discord refuse que le bot t'écrive en MP (erreur 50007)." };
    }
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
}
