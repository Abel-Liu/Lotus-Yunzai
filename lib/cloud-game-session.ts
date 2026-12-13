import { createProfileStore, ProfileError } from "@lotus-yunzai/account";
import { CloudGenshinWalletError, CloudZzzWalletError, createProfileHoyoClient, type DomesticCloudGame } from "@lotus-yunzai/hoyo-client";

type Store = Pick<ReturnType<typeof createProfileStore>, "cloudGameSession" | "saveCloudGameSession" | "credentialRefreshScope">;
type Client = Pick<ReturnType<typeof createProfileHoyoClient>, "fetchCloudGameToken" | "readCloudGenshinWallet" | "readCloudZzzWallet" | "readCloudStarrailWallet">;
const active = new Set<string>();

export async function readAuthorizedCloudWallet(profiles: Store, client: Client,
  qq: string, id: number, game: DomesticCloudGame, options: {
    signal: AbortSignal; revision: string; verifyProfile: () => Promise<void>; browserDeviceId?: string;
  }) {
  const key = `${await profiles.credentialRefreshScope()}/${qq}/${id}/${game}`;
  if (active.has(key)) throw new ProfileError("changed", "cloud-session-busy");
  active.add(key);
  try {
    const current = await profiles.cloudGameSession(qq, id, game);
    const verify = async () => {
      options.signal.throwIfAborted();
      await options.verifyProfile();
      const latest = await profiles.cloudGameSession(qq, id, game);
      if (latest.context.revision !== options.revision || !latest.enabled) throw new ProfileError("changed", "cloud-session-changed");
    };
    await verify();
    let token = current.token;
    const read = (token: string) => game === "genshin" ? client.readCloudGenshinWallet(token, { ...options, verifyProfile: verify })
      : game === "starrail" ? client.readCloudStarrailWallet(token, { signal: options.signal, verifyProfile: verify })
      : client.readCloudZzzWallet(token, { signal: options.signal, verifyProfile: verify });
    if (token) {
      try {
        const wallet = await read(token);
        await verify();
        return { wallet, revision: current.context.revision };
      } catch (error) {
        if (!(error instanceof CloudGenshinWalletError || error instanceof CloudZzzWalletError) || error.reason !== "expired" || !current.autoAuth) throw error;
      }
    }
    if (!current.autoAuth) throw new ProfileError("invalid", "cloud-session-not-authorized");
    await verify();
    token = await client.fetchCloudGameToken(current.context, game, { signal: options.signal, verifyProfile: verify });
    const wallet = await read(token);
    await verify();
    const saved = await profiles.saveCloudGameSession(qq, id, options.revision, game, token, options.signal, options.verifyProfile);
    return { wallet, revision: saved.revision };
  } finally { active.delete(key); }
}

export async function activateCloudGame(profiles: Store, client: Client, qq: string, id: number, game: DomesticCloudGame,
  signal: AbortSignal, verifyOwner: () => Promise<void> = async () => {}) {
  const current = await profiles.cloudGameSession(qq, id, game);
  return readAuthorizedCloudWallet(profiles, client, qq, id, game, {
    signal, revision: current.context.revision, verifyProfile: async () => {
      await verifyOwner();
      const latest = await profiles.cloudGameSession(qq, id, game);
      if (latest.context.revision !== current.context.revision) throw new ProfileError("changed", "cloud-session-changed");
    },
  });
}
