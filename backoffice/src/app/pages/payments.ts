import { ChangeDetectionStrategy, Component, inject, linkedSignal, resource, signal } from '@angular/core';
import { Api, ApiError, Finance, Page, PendingPayment, PendingWithdrawal, Transaction } from '../api';
import { Action, DayPipe, Dialogs, Load, METHODS, money, MoneyPipe, PAYMENTS, Toast } from '../ui';

@Component({
  imports: [Load, DayPipe, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <h1>Paiements et commissions</h1>
      <app-load [of]="finance" />
      @if (finance.hasValue()) {
        <div class="split">
          <section class="panel">
            <h2>Commissions de {{ month }}</h2>
            <p class="big">{{ finance.value().commissions | money }}</p>
            <p class="muted">Sur {{ finance.value().volume | money }} de missions payées</p>
          </section>
          <form class="panel" (submit)="$event.preventDefault(); changeRate()">
            <label class="field"
              >Taux de commission (%)<input inputmode="decimal" required maxlength="6" [value]="rate()" (input)="rate.set($any($event.target).value)" />
            </label>
            <p class="muted">Le nouveau taux vaut pour les prochains paiements.</p>
            @if (rateAction.error(); as e) {
              <p class="error" role="alert">{{ e }}</p>
            }
            <button type="submit" class="soft" [disabled]="rateAction.busy()">Changer le taux</button>
          </form>
        </div>
      }

      <h2>Paiements mobile money à confirmer</h2>
      <app-load [of]="payments" />
      @if (payments.hasValue()) {
        @if (!payments.value().length) {
          <p class="muted">Aucun paiement en attente.</p>
        } @else {
          <div class="table">
            <table>
              <thead>
                <tr>
                  <th scope="col">Mission</th>
                  <th scope="col">Client</th>
                  <th scope="col">Téléphone</th>
                  <th scope="col">Demandé</th>
                  <th scope="col" class="num">Montant</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                @for (p of payments.value(); track p.id) {
                  <tr>
                    <th scope="row">{{ p.title }}</th>
                    <td>{{ p.clientName }}</td>
                    <td class="nowrap">{{ p.clientPhone }}</td>
                    <td class="nowrap">{{ p.createdAt | day }}</td>
                    <td class="num">{{ p.amount | money }}</td>
                    <td>
                      <div class="row nowrap">
                        <button type="button" (click)="decidePayment(p, true)">Argent reçu</button>
                        <button type="button" class="outline" (click)="decidePayment(p, false)">Échec</button>
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      }

      <h2>Retraits à traiter</h2>
      <app-load [of]="withdrawals" />
      @if (withdrawals.hasValue()) {
        @if (!withdrawals.value().length) {
          <p class="muted">Aucun retrait en attente.</p>
        } @else {
          <div class="table">
            <table>
              <thead>
                <tr>
                  <th scope="col">Prestataire</th>
                  <th scope="col">Numéro mobile money</th>
                  <th scope="col">Demandé</th>
                  <th scope="col" class="num">Solde restant</th>
                  <th scope="col" class="num">Retrait</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                @for (w of withdrawals.value(); track w.id) {
                  <tr>
                    <th scope="row">{{ w.providerName }}</th>
                    <td class="nowrap">{{ w.mobileMoneyPhone }}</td>
                    <td class="nowrap">{{ w.requestedAt | day }}</td>
                    <td class="num">{{ w.balance | money }}</td>
                    <td class="num">{{ w.amount | money }}</td>
                    <td>
                      <div class="row nowrap">
                        <button type="button" (click)="decideWithdrawal(w, true)">Argent envoyé</button>
                        <button type="button" class="outline" (click)="decideWithdrawal(w, false)">Rejeter</button>
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      }

      <h2>Dernières transactions</h2>
      <app-load [of]="transactions" />
      @if (transactions.hasValue()) {
        @if (!transactions.value().items.length) {
          <p class="muted">Les paiements des missions apparaîtront ici.</p>
        } @else {
          <div class="table">
            <table>
              <thead>
                <tr>
                  <th scope="col">Mission</th>
                  <th scope="col">Prestataire</th>
                  <th scope="col">Date</th>
                  <th scope="col">Moyen</th>
                  <th scope="col">État</th>
                  <th scope="col" class="num">Montant</th>
                  <th scope="col" class="num">Commission</th>
                  <th scope="col" class="num">Au prestataire</th>
                </tr>
              </thead>
              <tbody>
                @for (t of transactions.value().items; track t.id) {
                  <tr>
                    <th scope="row">{{ t.title }}</th>
                    <td>{{ t.providerName }}</td>
                    <td class="nowrap">{{ t.createdAt | day }}</td>
                    <td class="nowrap">{{ methods[t.paymentMethod] }}</td>
                    <td>
                      <span class="tag" [class.good]="t.status === 'CONFIRMED'" [class.wait]="t.status === 'PENDING'" [class.bad]="t.status === 'FAILED'">{{
                        states[t.status]
                      }}</span>
                    </td>
                    <td class="num">{{ t.amount | money }}</td>
                    <td class="num">{{ t.commissionAmount | money }}</td>
                    <td class="num">{{ t.providerAmount | money }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <div class="row">
            @if (page() > 0) {
              <button type="button" class="soft" (click)="page.set(page() - 1)">Plus récentes</button>
            }
            @if (transactions.value().more) {
              <button type="button" class="soft" (click)="page.set(page() + 1)">Plus anciennes</button>
            }
          </div>
        }
      }
    </div>
  `,
  styles: `
    .big {
      font-size: 34px;
      font-weight: 700;
      line-height: 1.1;
    }
  `,
})
export class PaymentsPage {
  private readonly api = inject(Api);
  private readonly dialogs = inject(Dialogs);
  private readonly toast = inject(Toast);
  protected readonly rateAction = new Action();
  protected readonly methods = METHODS;
  protected readonly states = PAYMENTS;
  protected readonly month = new Intl.DateTimeFormat('fr-FR', { month: 'long', timeZone: 'Africa/Niamey' }).format(new Date());

  protected readonly finance = resource({ loader: () => this.api.get<Finance>('/admin/finance') });
  protected readonly payments = resource({ loader: () => this.api.get<PendingPayment[]>('/admin/payments/pending') });
  protected readonly withdrawals = resource({ loader: () => this.api.get<PendingWithdrawal[]>('/admin/withdrawals/pending') });
  protected readonly page = signal(0);
  protected readonly transactions = resource({
    params: () => ({ page: this.page() }),
    loader: ({ params }) => this.api.get<Page<Transaction>>('/admin/transactions', params),
  });
  protected readonly rate = linkedSignal(() => (this.finance.hasValue() ? String(this.finance.value().rate).replace('.', ',') : ''));

  protected changeRate() {
    const value = Number(this.rate().trim().replace(',', '.'));
    return this.rateAction.run(async () => {
      if (!this.rate().trim() || Number.isNaN(value) || value < 0 || value > 100) throw new ApiError('Donnez un taux entre 0 et 100.');
      this.dialogs.ask({
        title: `Passer la commission à ${this.rate().trim()}\u00a0%\u00a0?`,
        body: 'Le nouveau taux s’applique à tous les prochains paiements, y compris pour les missions déjà commencées.',
        action: 'Changer le taux',
        run: async () => {
          await this.api.put('/admin/settings/commission-rate', { rate: value });
          this.toast.show('Taux de commission changé.');
          this.finance.reload();
        },
      });
    });
  }

  protected decidePayment(p: PendingPayment, approved: boolean) {
    this.dialogs.ask({
      title: approved ? `Avez-vous reçu ${money(p.amount)} de ${p.clientName}\u00a0?` : `Déclarer ce paiement échoué\u00a0?`,
      body: approved ? 'Le solde du prestataire augmente tout de suite. Cette action ne s’annule pas.' : `${p.clientName} pourra payer de nouveau.`,
      reason: approved ? undefined : 'Motif, envoyé au client',
      action: approved ? 'Oui, argent reçu' : 'Paiement échoué',
      danger: !approved,
      run: (reason) => this.decide(`/admin/payments/${p.id}/confirmation`, approved, reason, approved ? 'Paiement confirmé.' : 'Paiement déclaré échoué.'),
    });
  }

  protected decideWithdrawal(w: PendingWithdrawal, approved: boolean) {
    this.dialogs.ask({
      title: approved ? `Avez-vous envoyé ${money(w.amount)} à ${w.providerName}\u00a0?` : `Rejeter le retrait de ${w.providerName}\u00a0?`,
      body: approved ? `Au numéro ${w.mobileMoneyPhone}. Cette action ne s’annule pas.` : `${money(w.amount)} reviennent sur son solde.`,
      reason: approved ? undefined : 'Motif, envoyé au prestataire',
      action: approved ? 'Oui, argent envoyé' : 'Rejeter',
      danger: !approved,
      run: (reason) => this.decide(`/admin/withdrawals/${w.id}/processing`, approved, reason, approved ? 'Retrait terminé.' : 'Retrait rejeté.'),
    });
  }

  private async decide(path: string, approved: boolean, reason: string, done: string) {
    await this.api.post(path, { approved, reason: reason || null });
    this.toast.show(done);
    for (const r of [this.finance, this.payments, this.withdrawals, this.transactions]) r.reload();
  }
}
