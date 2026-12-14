// This module also runs in the packaging script. The installed version, never a
// shell variable or saved update preference, selects the identity at startup.
export const STABLE_APP_ID = "com.intheta.t3code.stable";

export function privateDesktopChannel(version: string) {
  const match = /^\d+\.\d+\.\d+-private-(stable|beta)\.[1-9]\d*$/.exec(version);
  if (match?.[1] === "stable") return "stable";
  if (match?.[1] === "beta") return "beta";
  return undefined;
}
