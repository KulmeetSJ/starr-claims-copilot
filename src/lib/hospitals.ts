import { getStore } from "./store";
/** Hospital master: network flag by normalised name. Officers can set it; it is remembered. */
export const hospitalKey = (name: string) => "hospital:" + name.toLowerCase().replace(/[^a-z0-9]/g, "");
export async function lookupNetwork(name: string | null): Promise<boolean | null> {
  if (!name) return null;
  const v = await getStore().get<{ network: boolean }>(hospitalKey(name));
  return v ? v.network : null;
}
export async function rememberNetwork(name: string, network: boolean) {
  await getStore().set(hospitalKey(name), { network, name });
}
