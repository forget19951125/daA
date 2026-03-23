export const ENV = {
  appId: process.env.VITE_APP_ID ?? "",
  cookieSecret: process.env.JWT_SECRET ?? "",
  databaseUrl: process.env.DATABASE_URL ?? "",
  oAuthServerUrl: process.env.OAUTH_SERVER_URL ?? "",
  ownerOpenId: process.env.OWNER_OPEN_ID ?? "",
  isProduction: process.env.NODE_ENV === "production",
  forgeApiUrl: process.env.BUILT_IN_FORGE_API_URL ?? "",
  forgeApiKey: process.env.BUILT_IN_FORGE_API_KEY ?? "",
};

/** Windows 默认用 python，Unix 用 python3；PYTHON_PATH 可覆盖 */
export function getPythonBin(): string {
  const configured = process.env.PYTHON_PATH?.trim();
  if (configured) return configured;
  return process.platform === "win32" ? "python" : "python3";
}
