import { Injectable, signal } from '@angular/core';

export interface Me {
  id: number;
  firstName: string;
  lastName: string;
  role: string;
}
export interface Page<T> {
  items: T[];
  more: boolean;
}

export interface PendingProvider {
  id: number;
  firstName: string;
  lastName: string;
  phone: string;
  headline: string;
  bio: string | null;
  experienceYears: number | null;
  district: string | null;
  city: string | null;
  verificationLevel: Level;
  categories: string | null;
  createdAt: string;
  missing: string[];
}
export interface ProviderDocument {
  id: number;
  fileId: string;
  documentType: string;
  contentType: string;
  status: string;
  rejectionReason: string | null;
  submittedAt: string;
}
export interface UserRow {
  id: number;
  firstName: string;
  lastName: string;
  phone: string;
  role: 'CLIENT' | 'PROVIDER' | 'ADMIN';
  status: string;
  createdAt: string;
  missionsCount: number;
}

export type Level = 'STANDARD' | 'ENHANCED' | 'PROFESSIONAL';
export type FieldType = 'TEXT' | 'NUMBER' | 'DATE' | 'SELECT' | 'BOOLEAN';
export interface Question {
  id?: number;
  label: string;
  type: FieldType;
  required: boolean;
  options: string[] | null;
}
export interface Trade {
  id: number;
  code: string;
  name: string;
  description: string | null;
  familyId: number;
  verificationLevel: Level;
  active: boolean;
  providersCount: number;
  fields: Question[];
}
export interface Catalog {
  families: { id: number; name: string }[];
  trades: Trade[];
}

export type Stage = 'NO_QUOTE' | 'QUOTED' | 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export interface Activity {
  requestId: number | null;
  bookingId: number | null;
  title: string;
  category: string;
  clientName: string;
  providerName: string | null;
  createdAt: string;
  quotesCount: number;
  stage: Stage;
}
export interface ActivityDetail {
  info: {
    requestId: number | null;
    bookingId: number | null;
    title: string;
    category: string;
    description: string | null;
    clientName: string;
    clientPhone: string;
    providerName: string | null;
    providerPhone: string | null;
    district: string | null;
    city: string | null;
    budgetMin: number | null;
    budgetMax: number | null;
    desiredDate: string | null;
    scheduledStart: string | null;
    startedAt: string | null;
    completedAt: string | null;
    amount: number | null;
    cancelReason: string | null;
    paymentMethod: string | null;
    paymentStatus: string | null;
  };
  fields: Record<string, string>;
  quotes: { providerName: string; amount: number; availableAt: string | null; status: string }[];
}

export interface Dispute {
  id: number;
  bookingId: number;
  title: string;
  reason: string;
  description: string | null;
  openedBy: string;
  openedAt: string;
  status: 'OPEN' | 'UNDER_REVIEW';
  clientName: string;
  clientPhone: string;
  providerName: string;
  providerPhone: string;
  amount: number;
  bookingStatus: string;
  paymentMethod: string | null;
  paymentStatus: string | null;
  photosCount: number;
}
export interface Message {
  id: number;
  senderName: string;
  content: string | null;
  imageFileId: string | null;
  createdAt: string;
}

export interface Finance {
  rate: number;
  commissions: number;
  volume: number;
}
export interface PendingPayment {
  id: number;
  reference: string;
  amount: number;
  title: string;
  clientName: string;
  clientPhone: string;
  createdAt: string;
}
export interface PendingWithdrawal {
  id: number;
  amount: number;
  mobileMoneyPhone: string;
  providerName: string;
  balance: number;
  requestedAt: string;
}
export interface Transaction {
  id: number;
  title: string;
  providerName: string;
  paymentMethod: string;
  amount: number;
  commissionAmount: number;
  providerAmount: number;
  status: string;
  createdAt: string;
}
export interface Indicators {
  figures: { activeProviders: number; requests: number; requestsQuoted: number; requestsBooked: number; rating: number | null; reviews: number };
  points: { start: string; missions: number }[];
  trades: { name: string; missions: number; rating: number | null; disputes: number }[];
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

const TOKEN = 'innasso-admin';

/** L'API est servie sous la même adresse que le back-office : /api est relayé par le serveur web. */
@Injectable({ providedIn: 'root' })
export class Api {
  readonly me = signal<Me | null>(null);
  readonly ready = signal(false);
  /** Panne au démarrage : le jeton est gardé et on propose de réessayer. */
  readonly startError = signal<string | null>(null);
  // Le temps de l'onglet seulement : ce poste peut être partagé.
  private token = sessionStorage.getItem(TOKEN);

  async start() {
    this.startError.set(null);
    this.ready.set(false);
    if (this.token) {
      try {
        this.me.set(await this.get<Me>('/me'));
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 401)) this.startError.set(message(e));
      }
    }
    this.ready.set(true);
  }

  async login(phone: string, code: string) {
    let reply: { token: string; user: Me };
    try {
      reply = await this.post('/auth/verify', { phone, code });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) throw new ApiError('Ce numéro n’a pas accès à l’administration.', 403);
      throw e;
    }
    if (reply.user.role !== 'ADMIN') throw new ApiError('Ce numéro n’a pas accès à l’administration.', 403);
    this.token = reply.token;
    sessionStorage.setItem(TOKEN, reply.token);
    this.me.set(reply.user);
  }

  logout() {
    this.token = null;
    sessionStorage.removeItem(TOKEN);
    this.me.set(null);
  }

  get<T>(path: string, query: Record<string, string | number | null> = {}): Promise<T> {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v !== null && v !== '') q.set(k, String(v));
    return this.json('GET', q.size ? `${path}?${q}` : path);
  }
  post<T = void>(path: string, body?: unknown): Promise<T> {
    return this.json('POST', path, body);
  }
  put<T = void>(path: string, body: unknown): Promise<T> {
    return this.json('PUT', path, body);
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
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let r: Response;
    try {
      r = await fetch(`/api/v1${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
    } catch {
      throw new ApiError('Le serveur ne répond pas. Vérifiez votre connexion.');
    }
    if (r.ok) return r;
    if (r.status === 401 && sent) {
      if (sent === this.token) this.logout();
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
