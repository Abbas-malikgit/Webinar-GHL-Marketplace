import { config } from '../config.js';
import * as store from '../db/store.js';

const TOKEN_URL    = `${config.ghl.apiBase}/oauth/token`;
const LOCATION_URL = `${config.ghl.apiBase}/oauth/locationToken`;

// Refresh when the access token is within this many ms of expiring.
const EXPIRY_SKEW_MS = 5 * 60 * 1000; // 5 min

function expiryFrom(expiresInSeconds) {
  // Default to 24h if GHL omits it for some reason.
  const secs = Number(expiresInSeconds) || 86400;
  return new Date(Date.now() + secs * 1000);
}

function form(params) {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) body.append(k, String(v));
  }
  return body;
}

async function postToken(params) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      'Accept': 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form(params),
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) {
    const msg = data?.error_description || data?.error || data?.message || `status ${res.status}`;
    throw new Error(`GHL token request failed: ${msg}`);
  }
  return data;
}

// ─── Step 1: exchange the authorization code (install) ───────
export async function exchangeCode(code, userType = 'Location') {
  const data = await postToken({
    client_id:     config.ghl.clientId,
    client_secret: config.ghl.clientSecret,
    grant_type:    'authorization_code',
    code,
    user_type:     userType,
    redirect_uri:  config.redirectUri,
  });
  return normalizeTokenResponse(data);
}

// ─── Step 2: refresh an access token (rotates refresh token) ─
export async function refresh(refreshToken, userType = 'Location') {
  const data = await postToken({
    client_id:     config.ghl.clientId,
    client_secret: config.ghl.clientSecret,
    grant_type:    'refresh_token',
    refresh_token: refreshToken,
    user_type:     userType,
  });
  return normalizeTokenResponse(data);
}

// ─── Mint a Location token from an Agency (Company) token ────
export async function mintLocationToken(agencyAccessToken, companyId, locationId) {
  const res = await fetch(LOCATION_URL, {
    method: 'POST',
    headers: {
      'Accept': 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
      'Version': config.ghl.apiVersion,
      'Authorization': `Bearer ${agencyAccessToken}`,
    },
    body: form({ companyId, locationId }),
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) {
    const msg = data?.message || data?.error || `status ${res.status}`;
    throw new Error(`GHL locationToken failed: ${msg}`);
  }
  return normalizeTokenResponse(data);
}

function normalizeTokenResponse(data) {
  return {
    accessToken:  data.access_token,
    refreshToken: data.refresh_token || null,
    expiresAt:    expiryFrom(data.expires_in),
    scopes:       data.scope || null,
    userType:     data.userType || data.user_type || null,
    companyId:    data.companyId || null,
    locationId:   data.locationId || null,
    userId:       data.userId || null,
  };
}

// ─── getValidLocationToken: the function the API client calls ─
// Guarantees a non-expired access token for a location, refreshing
// or minting as needed. Serialized per-location to avoid burning a
// single-use refresh token with concurrent refreshes.

const inflight = new Map(); // locationId -> Promise<string>

export async function getValidLocationToken(locationId) {
  if (inflight.has(locationId)) return inflight.get(locationId);
  const p = _resolveToken(locationId).finally(() => inflight.delete(locationId));
  inflight.set(locationId, p);
  return p;
}

async function _resolveToken(locationId) {
  const loc = await store.getLocation(locationId);
  if (!loc || !loc.installed) {
    throw new Error(`No active install for location ${locationId} — user must reinstall the app.`);
  }

  const notExpiring = loc.expiresAt && (new Date(loc.expiresAt).getTime() - Date.now() > EXPIRY_SKEW_MS);
  if (loc.accessToken && notExpiring) return loc.accessToken;

  // Try a refresh first (Location-targeted installs have a refresh token).
  if (loc.refreshToken) {
    try {
      const t = await refresh(loc.refreshToken, loc.userType || 'Location');
      const saved = await store.saveLocationTokens(locationId, {
        accessToken: t.accessToken,
        refreshToken: t.refreshToken,
        expiresAt: t.expiresAt,
        scopes: t.scopes,
        userType: t.userType,
        companyId: t.companyId,
      });
      return saved.accessToken;
    } catch (e) {
      console.warn(`⚠️  Refresh failed for ${locationId}: ${e.message} — trying agency mint.`);
    }
  }

  // Fall back to minting from the agency token (agency-targeted installs).
  if (loc.companyId) {
    const inst = await store.getInstallation(loc.companyId);
    if (inst?.accessToken) {
      const agencyToken = await ensureAgencyToken(inst);
      const t = await mintLocationToken(agencyToken, loc.companyId, locationId);
      const saved = await store.saveLocationTokens(locationId, {
        accessToken: t.accessToken,
        refreshToken: t.refreshToken,
        expiresAt: t.expiresAt,
        scopes: t.scopes,
        userType: t.userType || 'Location',
        companyId: loc.companyId,
      });
      return saved.accessToken;
    }
  }

  throw new Error(`Cannot obtain a valid token for ${locationId} — refresh failed and no agency token available. Reinstall required.`);
}

// Ensure the agency (company) token is fresh; refresh + persist if not.
async function ensureAgencyToken(inst) {
  const notExpiring = inst.expiresAt && (new Date(inst.expiresAt).getTime() - Date.now() > EXPIRY_SKEW_MS);
  if (inst.accessToken && notExpiring) return inst.accessToken;
  if (!inst.refreshToken) throw new Error('Agency token expired and no refresh token on file.');
  const t = await refresh(inst.refreshToken, 'Company');
  const saved = await store.upsertInstallation({
    companyId: inst.companyId,
    accessToken: t.accessToken,
    refreshToken: t.refreshToken || inst.refreshToken,
    expiresAt: t.expiresAt,
    scopes: t.scopes,
    userType: 'Company',
  });
  return saved.accessToken;
}

// Build the consent/install URL (handy for a "Add to GHL" button or docs).
export function buildInstallUrl() {
  const u = new URL(`${config.ghl.apiBase.replace('services.', 'marketplace.')}/oauth/chooselocation`);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('client_id', config.ghl.clientId || '');
  u.searchParams.set('redirect_uri', config.redirectUri);
  u.searchParams.set('scope', config.ghl.scopes.join(' '));
  return u.toString();
}
