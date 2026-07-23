// Shared client-credentials auth + Web API fetch helper for the one-off scripts in scripts/.
// Not part of the PCF control itself - these scripts only seed/inspect sample data.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Pass import.meta.url from the calling script so config.json resolves relative to scripts/
// regardless of the caller's own location or the shell's current working directory.
export function loadSecrets(callerUrl) {
  const scriptsDir = path.dirname(fileURLToPath(callerUrl));
  const config = JSON.parse(fs.readFileSync(path.join(scriptsDir, "config.json"), "utf8"));
  return JSON.parse(fs.readFileSync(path.join(scriptsDir, config.secretsFile), "utf8"));
}

// Exchanges the app registration's client secret for an access token, then returns a small
// `api(method, relativePath, body?)` wrapper around the Dataverse Web API using that token.
export async function createClient(secrets) {
  const orgUrl = secrets.orgUrl;
  const apiBase = `${orgUrl}/api/data/v9.2`;

  const tokenResponse = await fetch(`https://login.microsoftonline.com/${secrets.tenantId}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: secrets.applicationId,
      client_secret: secrets.clientSecret,
      scope: `${orgUrl}/.default`,
    }),
  });
  const { access_token: token } = await tokenResponse.json();

  return async function api(method, relativePath, body) {
    const response = await fetch(`${apiBase}${relativePath}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "OData-MaxVersion": "4.0",
        "OData-Version": "4.0",
        Prefer: "return=representation",
        ...(body ? { "Content-Type": "application/json; charset=utf-8" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!response.ok) throw new Error(`${method} ${relativePath} -> ${response.status}\n${await response.text()}`);
    if (response.status === 204) return null;
    return response.json();
  };
}
