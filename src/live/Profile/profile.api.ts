import {request, writeJson} from '../core/http';

export type ProfileRecord = {
  id?: string;
  userId?: string;
  email?: string;
  displayName?: string;
  fullName?: string;
  role?: string;
  organizationName?: string;
  title?: string;
  version?: string;
};

export type PhoneRecord = {
  phoneNumber?: string | null;
  version?: string;
};

export async function loadProfile(signal: AbortSignal) {
  const [profile, phone] = await Promise.all([
    request<ProfileRecord>('/profile', {signal}),
    request<PhoneRecord>('/me/phone-number', {signal}).catch(() => ({phoneNumber: null} as PhoneRecord)),
  ]);
  return {profile, phone};
}

export async function saveProfile(payload: {displayName: string; title?: string}, version?: string, key = crypto.randomUUID()) {
  return writeJson<ProfileRecord>('/profile', 'PUT', JSON.stringify(payload), key, version);
}

export async function savePhoneNumber(phoneNumber: string, version?: string, key = crypto.randomUUID()) {
  return writeJson<PhoneRecord>('/me/phone-number', 'PATCH', JSON.stringify({phoneNumber: phoneNumber || null}), key, version);
}
