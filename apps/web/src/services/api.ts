import { Session, type AuthResponse } from './session'

export { ApiError } from './session'

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api/v1'

/** Sesión única de la SPA: el access token vive solo en memoria (Auth v2). */
export const session = new Session({ apiUrl: API_URL })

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

async function authenticate(path: '/auth/login' | '/auth/register', email: string, password: string) {
  const result = await session.request<AuthResponse>(path, {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })
  session.accept(result)
  return result
}

export const api = {
  register: (email: string, password: string) => authenticate('/auth/register', email, password),
  login: (email: string, password: string) => authenticate('/auth/login', email, password),
  logout: () => session.logout(),
  me: () => session.request<{ id: string; email: string; status: string }>('/users/me'),
  listPets: () => session.request<Pet[]>('/pets'),
  createPet: (pet: Partial<Pet>) =>
    session.request<Pet>('/pets', {
      method: 'POST',
      body: JSON.stringify(pet),
    }),
}
