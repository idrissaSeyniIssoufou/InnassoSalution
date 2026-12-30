import { computed, Injectable, signal } from '@angular/core';

export type Role = 'CLIENT' | 'PROVIDER' | 'ADMIN';
export type Mode = 'AT_HOME' | 'AT_WORKSHOP' | 'REMOTE';
export interface User {
  id: number;
  phone: string;
  email: string | null;
  firstName: string;
  lastName: string;
  role: Role;
  address: string | null;
  district: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  avatarFileId: string | null;
}
export interface Field {
  id: number;
  label: string;
  type: 'TEXT' | 'NUMBER' | 'DATE' | 'SELECT' | 'BOOLEAN';
  required: boolean;
  options: string[] | null;
}
export interface Category {
  code: string;
  name: string;
  description: string | null;
  verificationLevel: string;
  fields: Field[];
}
export interface ProviderCard {
  id: number;
  firstName: string;
  lastName: string;
  headline: string;
  district: string | null;
  city: string | null;
  averageRating: number;
  reviewsCount: number;
  hourlyRate: number | null;
  distanceKm: number | null;
  availableToday: boolean;
  avatarFileId: string | null;
}
export interface Package {
  id: number;
  category: string;
  name: string;
  price: number;
  durationMinutes: number;
}
export interface Slot {
  weekday: number;
  startTime: string;
  endTime: string;
}
export interface Work {
  id: number;
  fileId: string;
  caption: string | null;
}
export interface Provider extends Omit<ProviderCard, 'distanceKm' | 'availableToday'> {
  bio: string | null;
  experienceYears: number | null;
  categories: string[];
  packages: Package[];
  availability: Slot[];
  portfolio: Work[];
  reviews: { firstName: string; rating: number; comment: string | null; createdAt: string }[];
}
export interface Profile {
  headline: string;
  bio: string | null;
  experienceYears: number | null;
  hourlyRate: number | null;
  interventionZone: string | null;
  interventionRadiusKm: number;
  verificationLevel: 'STANDARD' | 'ENHANCED' | 'PROFESSIONAL';
  verificationStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  rejectionReason: string | null;
  acceptsNewRequests: boolean;
  categories: string[];
  packages: Package[];
  availability: Slot[];
  portfolio: Work[];
  commissionRate: number;
}
interface RequestBase {
  id: number;
  category: string;
  title: string;
  description: string;
  serviceMode: Mode;
  district: string | null;
  city: string;
  budgetMin: number | null;
  budgetMax: number | null;
  desiredDate: string | null;
  createdAt: string;
}
export interface MyRequest extends RequestBase {
  status: 'PUBLISHED' | 'QUOTED' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED';
  quotesCount: number;
}
export interface OpenRequest extends RequestBase {
  distanceKm: number | null;
  myQuoteStatus: string | null;
  fields: Record<string, string>;
}
export interface Quote {
  id: number;
  providerId: number;
  firstName: string;
  lastName: string;
  averageRating: number;
  reviewsCount: number;
  experienceYears: number | null;
  amount: number;
  availableAt: string | null;
  message: string | null;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
}
export interface Booking {
  id: number;
  requestId: number | null;
  title: string;
  clientId: number;
  clientName: string;
  providerId: number;
  providerName: string;
  serviceMode: Mode;
  address: string | null;
  district: string | null;
  scheduledStart: string | null;
  finalAmount: number;
  status: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  startedAt: string | null;
  completedAt: string | null;
  paymentStatus: 'PENDING' | 'CONFIRMED' | null;
  paymentMethod: 'CASH' | 'MOBILE_MONEY' | null;
  disputed: boolean;
  reviewed: boolean;
}
export interface Message {
  id: number;
  senderId: number;
  content: string | null;
  imageFileId: string | null;
  createdAt: string;
}
export interface Wallet {
  balance: number;
  commissionDue: number;
  operations: { kind: string; label: string; date: string; method: string; status: string; amount: number; commission: number; net: number }[];
}
export interface ProviderDocument {
  id: number;
  documentType: string;
  status: string;
  rejectionReason: string | null;
}
export interface Notice {
  id: number;
  title: string;
  body: string | null;
  isRead: boolean;
  createdAt: string;
}

/** Refus de l'API ou panne de réseau. Le message est prêt à être affiché. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
}

const TOKEN = 'innasso';
const NOT_HERE = 'Ce compte sert à l’administration. Connectez-vous au back-office.';

/** L'API est servie sous la même adresse que le site : /api est relayé par le serveur web. */
@Injectable({ providedIn: 'root' })
export class Api {
  readonly me = signal<User | null>(null);
  readonly ready = signal(false);
  /** Panne au démarrage : le jeton est gardé et on propose de réessayer. */
  readonly startError = signal<string | null>(null);
  /** La session s'est terminée pendant l'utilisation : il faut se reconnecter. */
  readonly expired = signal(false);
  readonly isPro = computed(() => this.me()?.role === 'PROVIDER');
  private token = localStorage.getItem(TOKEN);
  /** Terminé quand on sait si quelqu'un est connecté. */
  started = this.start();

  restart() {
    return (this.started = this.start());
  }

  private async start() {
    this.startError.set(null);
    this.ready.set(false);
    if (this.token) {
      try {
        this.me.set(await this.get<User>('/me'));
      } catch (e) {
        this.expired.set(false); // une session finie depuis longtemps n'interrompt pas la visite
        if (!(e instanceof ApiError && e.status === 401)) this.startError.set(message(e));
      }
    }
    this.ready.set(true);
  }

  /** Un numéro inconnu est refusé (409) tant que le nom et le rôle manquent. */
  async login(phone: string, code: string, signup?: { firstName: string; lastName: string; role: Role }) {
    const reply = await this.post<{ token: string; user: User }>('/auth/verify', { phone, code, ...signup });
    if (reply.user.role === 'ADMIN') throw new ApiError(NOT_HERE, 403);
    this.token = reply.token;
    localStorage.setItem(TOKEN, reply.token);
    this.expired.set(false);
    this.me.set(reply.user);
  }

  logout() {
    this.token = null;
    localStorage.removeItem(TOKEN);
    this.me.set(null);
  }

  get<T>(path: string, query: Record<string, string | number | boolean | null> = {}): Promise<T> {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v !== null && v !== '' && v !== false) q.set(k, String(v));
    return this.json('GET', q.size ? `${path}?${q}` : path);
  }
  post<T = void>(path: string, body?: unknown): Promise<T> {
    return this.json('POST', path, body);
  }
  put<T = void>(path: string, body: unknown): Promise<T> {
    return this.json('PUT', path, body);
  }

  delete(path: string): Promise<void> {
    return this.json('DELETE', path);
  }

  async upload<T>(path: string, file: Blob, fields: Record<string, string> = {}, method = 'POST'): Promise<T> {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    form.append('file', file, 'fichier');
    return this.json(method, path, form);
  }

  /** Les fichiers privés exigent le jeton : une simple adresse d'image ne suffit pas. */
  async file(id: string): Promise<Blob> {
    return (await this.send('GET', `/files/${id}`)).blob();
  }

  private async json<T>(method: string, path: string, body?: unknown): Promise<T> {
    const text = await (await this.send(method, path, body)).text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  private async send(method: string, path: string, body?: unknown): Promise<Response> {
    const sent = this.token;
    const headers: Record<string, string> = {};
    if (sent) headers['Authorization'] = `Bearer ${sent}`;
    const form = body instanceof FormData;
    if (body !== undefined && !form) headers['Content-Type'] = 'application/json';
    let r: Response;
    try {
      r = await fetch(`/api/v1${path}`, {
        method,
        headers,
        body: form ? body : body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(form ? 90_000 : 30_000),
      });
    } catch {
      throw new ApiError('Le serveur ne répond pas. Vérifiez votre connexion.');
    }
    if (r.ok) return r;
    if (r.status === 401 && sent) {
      if (sent === this.token) {
        this.logout();
        this.expired.set(true);
      }
      throw new ApiError('Reconnectez-vous pour continuer.', 401);
    }
    const problem = await r.json().catch(() => null);
    const field = problem?.fields && Object.values(problem.fields)[0];
    throw new ApiError(r.status >= 500 || !problem ? 'Une erreur est survenue. Réessayez.' : String(field ?? problem.detail), r.status);
  }
}

export function message(e: unknown): string {
  return e instanceof Error && e.message ? e.message : 'Une erreur est survenue. Réessayez.';
}
