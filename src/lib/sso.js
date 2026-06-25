import CryptoJS from 'crypto-js';
import { config } from '../config.js';

// GHL encrypts the user-context blob with your app's Shared Secret
// (AES, CryptoJS default). We decrypt it server-side only.
export function decryptUserData(encryptedData) {
  if (!config.ghl.ssoKey) {
    throw new Error('GHL_SSO_KEY is not configured');
  }
  let json;
  try {
    json = CryptoJS.AES.decrypt(encryptedData, config.ghl.ssoKey).toString(CryptoJS.enc.Utf8);
  } catch {
    throw new Error('Failed to decrypt SSO data');
  }
  if (!json) throw new Error('Failed to decrypt SSO data (empty result)');

  let ctx;
  try {
    ctx = JSON.parse(json);
  } catch {
    throw new Error('Decrypted SSO data was not valid JSON');
  }

  // Location context puts the sub-account id in `activeLocation`.
  // Agency context has no activeLocation.
  const locationId = ctx.activeLocation || null;

  return {
    userId:        ctx.userId || null,
    companyId:     ctx.companyId || null,
    locationId,
    type:          ctx.type || null,          // 'agency' | 'location'
    role:          ctx.role || null,
    userName:      ctx.userName || null,
    email:         ctx.email || null,
    isAgencyOwner: !!ctx.isAgencyOwner,
  };
}
