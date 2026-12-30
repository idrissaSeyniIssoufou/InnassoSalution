import { Booking, Slot } from './api';
import { bookingState, canPay } from './pages/booking';
import { budget, commissionOn } from './pages/pro';
import { openings } from './pages/profile';
import { openingHours, startsFor } from './pages/search';
import { amount, atNiamey, hour, today, weekday } from './ui';

const slot = (d: number, startTime = '08:00:00', endTime = '18:00:00'): Slot => ({ weekday: d, startTime, endTime });

describe('Réservation', () => {
  // 2026-11-02 est un lundi ; 8 h à Niamey = 7 h UTC.
  const lundi = '2026-11-02';

  it('propose des débuts dans les horaires, durée comprise', () => {
    const starts = startsFor(lundi, [slot(1, '08:00:00', '12:00:00')], 120, new Date('2026-11-01T00:00:00Z'));
    expect(starts.map((d) => d.toISOString())).toEqual(['2026-11-02T07:00:00.000Z', '2026-11-02T08:00:00.000Z', '2026-11-02T09:00:00.000Z']);
  });
  it('ne propose ni une heure passée ni un jour fermé', () => {
    expect(startsFor(lundi, [slot(1)], 60, new Date('2026-11-02T15:30:00Z')).map(hour)).toEqual(['17\u00a0h']);
    expect(startsFor(lundi, [slot(2)], 60, new Date('2026-11-01T00:00:00Z'))).toEqual([]);
  });
  it('suit le jour de Niamey et non celui du poste', () => {
    expect(today(new Date('2026-11-01T23:30:00Z'))).toBe(lundi);
    expect(weekday(lundi)).toBe(1);
    expect(atNiamey(lundi, 0).toISOString()).toBe('2026-11-01T23:00:00.000Z');
  });
});

describe('Horaires', () => {
  it('se lisent en une phrase', () => {
    expect(openingHours([1, 2, 3].map((d) => slot(d)))).toBe('Disponible du lundi au mercredi, de 8 h à 18 h.');
    expect(openingHours([slot(1), slot(3, '08:30:00', '12:00:00')])).toBe('Disponible le lundi de 8 h à 18 h, le mercredi de 8 h 30 à 12 h.');
    expect(openingHours([])).toBeNull();
  });
  it('sont proposés du lundi au samedi au départ', () => {
    expect(openings([]).map((d) => d.open)).toEqual([true, true, true, true, true, true, false]);
    expect(openings([slot(7)]).map((d) => d.open)).toEqual([false, false, false, false, false, false, true]);
  });
});

describe('Argent', () => {
  it('lit les montants tapés à la main', () => {
    expect(['20 000', '20.000', '15000', '', 'abc', '-5'].map(amount)).toEqual([20000, 20000, 15000, null, null, null]);
  });
  it('arrondit la commission comme l’API', () => {
    expect(commissionOn(28000, 15)).toBe(4200);
    expect(commissionOn(12345, 12.5)).toBe(1543);
  });
  it('décrit le budget', () => {
    expect(budget({ budgetMin: null, budgetMax: null })).toBe('Budget à discuter');
    expect(budget({ budgetMin: 10000, budgetMax: null })).toContain('À partir de');
  });
});

describe('Mission', () => {
  const b = { status: 'COMPLETED', paymentStatus: null, paymentMethod: null, disputed: false } as Booking;
  it('se paie une fois finie, tant que rien n’est confirmé', () => {
    expect(canPay(b)).toBe(true);
    expect(canPay({ ...b, status: 'IN_PROGRESS' })).toBe(false);
    expect(canPay({ ...b, paymentStatus: 'PENDING', paymentMethod: 'CASH' })).toBe(true);
    expect(canPay({ ...b, paymentStatus: 'PENDING', paymentMethod: 'MOBILE_MONEY' })).toBe(false);
  });
  it('affiche un état propre à chaque rôle', () => {
    expect(bookingState(b, false)).toBe('À payer');
    expect(bookingState(b, true)).toBe('En attente de paiement');
    expect(bookingState({ ...b, disputed: true }, true)).toBe('Problème signalé');
  });
});
