const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api/v1';

export function getAccessToken() {
  return localStorage.getItem('pettag_access_token');
}

export function setAccessToken(token: string) {
  localStorage.setItem('pettag_access_token', token);
}

export function clearAccessToken() {
  localStorage.removeItem('pettag_access_token');
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getAccessToken();
  const headers = new Headers(options.headers);
  if (options.body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(`${API_URL}${path}`, { ...options, headers });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(body?.message ?? 'Request failed');
  }
  return body as T;
}

export interface LoginResponse {
  user: { id: string; email: string; status: string };
  accessToken: string;
}

export interface Pet {
  id: string;
  name: string;
  species: string;
  breed?: string | null;
  sex: 'UNKNOWN' | 'MALE' | 'FEMALE';
  birthDate?: string | null;
  approximateAge?: string | null;
  weightKg?: number | null;
  color?: string | null;
  physicalCharacteristics?: string | null;
  description?: string | null;
}

export const api = {
  register: (email: string, password: string) =>
    request<LoginResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  login: (email: string, password: string) =>
    request<LoginResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  me: () => request<{ id: string; email: string; status: string }>('/users/me'),
  listPets: () => request<Pet[]>('/pets'),
  createPet: (pet: Partial<Pet>) =>
    request<Pet>('/pets', {
      method: 'POST',
      body: JSON.stringify(pet),
    }),
};
