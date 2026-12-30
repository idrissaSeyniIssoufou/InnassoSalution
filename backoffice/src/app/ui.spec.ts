import { scale } from './pages/indicators';
import { Action, day, moment } from './ui';

describe('Affichage', () => {
  const now = new Date('2026-11-16T10:00:00Z');

  it('nomme les jours à l’heure de Niamey (UTC+1)', () => {
    expect(day('2026-11-15T23:30:00Z', now)).toBe('Aujourd’hui');
    expect(day('2026-11-15T22:30:00Z', now)).toBe('Hier');
    expect(day('2026-11-12T10:00:00Z', now)).toBe('12 novembre');
    expect(day('2025-11-12T10:00:00Z', now)).toBe('12 novembre 2025');
    expect(moment('2026-11-16T08:05:00Z', now)).toBe('Aujourd’hui à 9\u00a0h\u00a005');
  });

  it('gradue le graphique avec des nombres entiers', () => {
    for (const max of [1, 4, 5, 37, 41, 999]) {
      expect(scale(max)).toBeGreaterThanOrEqual(max);
      expect(scale(max) % 4).toBe(0);
    }
    expect(scale(37)).toBe(40);
  });

  it('ignore le deuxième clic tant que le premier n’est pas fini', async () => {
    const action = new Action();
    const work = vi.fn(() => Promise.resolve());
    expect(await Promise.all([action.run(work), action.run(work)])).toEqual([true, false]);
    expect(work).toHaveBeenCalledTimes(1);
    expect(await action.run(() => Promise.reject(new Error('Refusé')))).toBe(false);
    expect(action.error()).toBe('Refusé');
  });
});
