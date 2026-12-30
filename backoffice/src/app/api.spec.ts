import { TestBed } from '@angular/core/testing';
import { Api } from './api';

const reply = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status });
const user = (role: string) => ({ id: 1, firstName: 'Awa', lastName: 'M', role });

describe('Api', () => {
  const calls = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
  let api: Api;

  beforeEach(() => {
    sessionStorage.clear();
    calls.mockReset();
    vi.stubGlobal('fetch', calls);
    api = TestBed.inject(Api);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('ouvre la session d’un administrateur et envoie son jeton', async () => {
    calls.mockResolvedValueOnce(reply(200, { token: 'abc', user: user('ADMIN') })).mockResolvedValueOnce(reply(200, []));
    await api.login('+22790000000', '123456');
    await api.get('/admin/users', { q: 'a&b', role: '', page: 0 });
    expect(api.me()?.firstName).toBe('Awa');
    expect(calls.mock.calls[1][0]).toBe('/api/v1/admin/users?q=a%26b&page=0');
    expect((calls.mock.calls[1][1].headers as Record<string, string>)['Authorization']).toBe('Bearer abc');
  });

  it('refuse un compte client et n’en garde rien', async () => {
    calls.mockResolvedValueOnce(reply(200, { token: 'abc', user: user('CLIENT') }));
    await expect(api.login('+22790000001', '123456')).rejects.toThrow('n’a pas accès');
    expect(api.me()).toBeNull();
    expect(sessionStorage.length).toBe(0);
  });

  it('revient à la connexion quand la session a expiré', async () => {
    calls.mockResolvedValueOnce(reply(200, { token: 'abc', user: user('ADMIN') })).mockResolvedValueOnce(reply(401, { detail: 'x' }));
    await api.login('+22790000000', '123456');
    await expect(api.get('/admin/users')).rejects.toThrow('Reconnectez-vous');
    expect(api.me()).toBeNull();
    expect(sessionStorage.length).toBe(0);
  });

  it('montre le message de l’API, mais pas le détail d’une panne', async () => {
    calls.mockResolvedValueOnce(reply(409, { detail: 'Dossier incomplet.' })).mockResolvedValueOnce(reply(500, { detail: 'NullPointer' }));
    await expect(api.get('/x')).rejects.toThrow('Dossier incomplet.');
    await expect(api.get('/x')).rejects.toThrow('Une erreur est survenue');
    calls.mockRejectedValueOnce(new TypeError('fetch'));
    await expect(api.get('/x')).rejects.toThrow('Le serveur ne répond pas');
  });
});
