import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import {
  AttachedProof,
  ComplaintItem,
  FileComplaintPayload,
  HealthResponse,
  TransactionItem,
} from '../types';

const STORAGE_URL_KEY = 'sentinelgraph_mobile_api_url';

/**
 * Extract the dev machine's LAN host IP directly from Expo Go / Metro (`hostUri`),
 * e.g. "10.141.144.46:8081" -> "10.141.144.46".
 * This lets physical iOS and Android phones auto-connect without typing an IP.
 */
export function getExpoHostIp(): string | null {
  const candidates = [
    Constants.expoConfig?.hostUri,
    (Constants as any).manifest2?.extra?.expoGo?.debuggerHost,
    (Constants as any).manifest?.debuggerHost,
  ];
  for (const raw of candidates) {
    if (typeof raw === 'string' && raw.trim()) {
      const host = raw.split(':')[0]?.trim();
      if (host && host !== 'localhost' && host !== '127.0.0.1') {
        return host;
      }
    }
  }
  return null;
}

export function getDefaultApiBaseUrl(): string {
  if (Platform.OS !== 'web') {
    const expoHost = getExpoHostIp();
    if (expoHost) {
      return `http://${expoHost}:8000/api`;
    }
  }
  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:8000/api';
  }
  return 'http://localhost:8000/api';
}

let cachedBaseUrl: string | null = null;

export async function loadApiBaseUrl(): Promise<string> {
  if (cachedBaseUrl) return cachedBaseUrl;
  try {
    const saved = await AsyncStorage.getItem(STORAGE_URL_KEY);
    if (saved && saved.trim()) {
      const trimmed = saved.trim().replace(/\/+$/, '');
      // If a real LAN host is now available via Expo Go, upgrade stale localhost/10.0.2.2 defaults automatically
      const expoHost = Platform.OS !== 'web' ? getExpoHostIp() : null;
      const isLoopbackSaved =
        trimmed.includes('://localhost:') ||
        trimmed.includes('://127.0.0.1:') ||
        trimmed.includes('://10.0.2.2:');
      if (!(expoHost && isLoopbackSaved)) {
        cachedBaseUrl = trimmed;
        return cachedBaseUrl;
      }
    }
  } catch {
    // ignore storage read errors
  }
  cachedBaseUrl = getDefaultApiBaseUrl();
  return cachedBaseUrl;
}

export async function resetApiBaseUrl(): Promise<string> {
  cachedBaseUrl = getDefaultApiBaseUrl();
  try {
    await AsyncStorage.removeItem(STORAGE_URL_KEY);
  } catch {
    // ignore
  }
  return cachedBaseUrl;
}

export async function saveApiBaseUrl(url: string): Promise<string> {
  const cleaned = url.trim().replace(/\/+$/, '') || getDefaultApiBaseUrl();
  cachedBaseUrl = cleaned;
  try {
    await AsyncStorage.setItem(STORAGE_URL_KEY, cleaned);
  } catch {
    // ignore storage write errors
  }
  return cleaned;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const baseUrl = await loadApiBaseUrl();
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-User-Id': 'mobile_customer',
      'X-User-Role': 'INVESTIGATOR',
      ...(init?.headers || {}),
    },
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errBody = await res.json();
      if (errBody?.detail) {
        detail = typeof errBody.detail === 'string' ? errBody.detail : JSON.stringify(errBody.detail);
      }
    } catch {
      // keep status text
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

export const mobileApi = {
  async getHealth(): Promise<HealthResponse> {
    return request<HealthResponse>('/health');
  },

  async getTransactions(params?: { search?: string; account_id?: string; limit?: number }): Promise<{
    total: number;
    transactions: TransactionItem[];
  }> {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.account_id) qs.set('account_id', params.account_id);
    qs.set('limit', String(params?.limit ?? 25));
    return request(`/transactions?${qs.toString()}`);
  },

  async listComplaints(params?: { search?: string; complainant_account_id?: string; limit?: number }): Promise<{
    total: number;
    items: ComplaintItem[];
  }> {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.complainant_account_id) qs.set('complainant_account_id', params.complainant_account_id);
    qs.set('limit', String(params?.limit ?? 50));
    return request(`/complaints?${qs.toString()}`);
  },

  async getComplaint(complaintId: string): Promise<ComplaintItem> {
    return request(`/complaints/${encodeURIComponent(complaintId)}`);
  },

  async fileComplaint(payload: FileComplaintPayload): Promise<ComplaintItem> {
    return request<ComplaintItem>('/complaints', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async uploadEvidence(
    proof: AttachedProof,
    meta: { accountId?: string; txnId?: string; description?: string; tags?: string },
  ): Promise<{ evidence_id: string; sha256_hash: string; filename: string }> {
    const baseUrl = await loadApiBaseUrl();
    const formData = new FormData();

    if (Platform.OS === 'web') {
      const blobResp = await fetch(proof.uri);
      const blob = await blobResp.blob();
      formData.append('file', blob, proof.name);
    } else {
      formData.append('file', {
        uri: proof.uri,
        name: proof.name,
        type: proof.mimeType || 'application/octet-stream',
      } as any);
    }

    if (meta.accountId) formData.append('account_id', meta.accountId);
    if (meta.txnId) formData.append('txn_id', meta.txnId);
    if (meta.description) formData.append('description', meta.description);
    if (meta.tags) formData.append('tags', meta.tags);

    const res = await fetch(`${baseUrl}/evidence/upload`, {
      method: 'POST',
      headers: {
        'X-User-Id': 'mobile_customer',
        'X-User-Role': 'INVESTIGATOR',
      },
      body: formData,
    });

    if (!res.ok) {
      let detail = `Evidence upload failed (HTTP ${res.status})`;
      try {
        const body = await res.json();
        if (body?.detail) detail = String(body.detail);
      } catch {
        // ignore
      }
      throw new Error(detail);
    }
    return await res.json();
  },
};

export function formatInr(val?: string | number | null): string {
  if (val === undefined || val === null || val === '') return '—';
  const num = Number(val);
  if (Number.isNaN(num)) return String(val);
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
