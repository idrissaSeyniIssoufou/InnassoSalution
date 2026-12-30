import { KeyValuePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, resource, signal } from '@angular/core';
import { Activity, ActivityDetail, Api, Catalog, Page, Stage } from '../api';
import { Action, DayPipe, Load, METHODS, MomentPipe, money, MoneyPipe, PAYMENTS, Toast } from '../ui';

const STAGES: Record<Stage, string> = {
  NO_QUOTE: 'Sans devis',
  QUOTED: 'Devis reçus',
  SCHEDULED: 'Planifiée',
  IN_PROGRESS: 'En cours',
  COMPLETED: 'Terminée',
  CANCELLED: 'Annulée',
};

@Component({
  imports: [Load, DayPipe, MomentPipe, MoneyPipe, KeyValuePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <h1>Demandes et missions</h1>
      @if (list.hasValue() && list.value().waiting; as n) {
        <p class="notice">
          {{ n === 1 ? '1 demande attend un devis' : n + ' demandes attendent un devis' }} depuis plus de 2 jours. Relancez les prestataires de la zone.
        </p>
      }
      <div class="filters">
        <fieldset>
          <legend>Étape</legend>
          <div class="choices">
            <button type="button" [attr.aria-pressed]="!filter().stage" (click)="set({ stage: '' })">Toutes</button>
            @for (s of stageKeys; track s) {
              <button type="button" [attr.aria-pressed]="filter().stage === s" (click)="set({ stage: s })">{{ stages[s] }}</button>
            }
          </div>
        </fieldset>
        <label class="field"
          >Métier
          <select (change)="set({ category: $any($event.target).value })">
            <option value="">Tous</option>
            @if (catalog.hasValue()) {
              @for (t of catalog.value().trades; track t.id) {
                <option [value]="t.code">{{ t.name }}</option>
              }
            }
          </select>
        </label>
      </div>
      @if (action.error(); as e) {
        <p class="error" role="alert">{{ e }}</p>
      }
      <app-load [of]="list" />
      @if (list.hasValue()) {
        <div class="split">
          <div class="stack">
            @if (!list.value().items.length) {
              <p class="panel">Rien à cette étape pour le moment.</p>
            } @else {
              <div class="table">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Demande</th>
                      <th scope="col">Client</th>
                      <th scope="col">Prestataire</th>
                      <th scope="col">Publiée</th>
                      <th scope="col" class="num">Devis</th>
                      <th scope="col">Étape</th>
                      <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (a of list.value().items; track key(a)) {
                      <tr [class.on]="opened() && key(opened()!) === key(a)">
                        <th scope="row">
                          <button type="button" class="link" (click)="opened.set(a)">{{ a.title }}</button>
                        </th>
                        <td>{{ a.clientName }}</td>
                        <td>{{ a.providerName }}</td>
                        <td class="nowrap">{{ a.createdAt | day }}</td>
                        <td class="num">{{ a.requestId ? a.quotesCount : 'Forfait' }}</td>
                        <td>
                          <span
                            class="tag"
                            [class.wait]="a.stage === 'NO_QUOTE'"
                            [class.good]="a.stage === 'COMPLETED'"
                            [class.bad]="a.stage === 'CANCELLED'"
                            >{{ stages[a.stage] }}</span
                          >
                        </td>
                        <td>
                          @if (a.stage === 'NO_QUOTE' || a.stage === 'QUOTED') {
                            <button type="button" class="soft" [attr.aria-label]="'Relancer pour ' + a.title" [disabled]="action.busy()" (click)="remind(a)">
                              Relancer
                            </button>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
            <div class="row">
              @if (filter().page > 0) {
                <button type="button" class="soft" (click)="set({ page: filter().page - 1 })">Plus récentes</button>
              }
              @if (list.value().more) {
                <button type="button" class="soft" (click)="set({ page: filter().page + 1 })">Plus anciennes</button>
              }
            </div>
          </div>
          @if (opened(); as a) {
            <section class="panel" aria-label="Détail">
              <div class="row between">
                <h2>{{ a.title }}</h2>
                <button type="button" class="plain" (click)="opened.set(null)">Fermer</button>
              </div>
              <app-load [of]="detail" />
              @if (detail.hasValue()) {
                @let d = detail.value().info;
                @if (d.description) {
                  <p class="pre">{{ d.description }}</p>
                }
                <dl class="facts">
                  <dt>Métier</dt>
                  <dd>{{ d.category }}</dd>
                  @for (f of detail.value().fields | keyvalue; track f.key) {
                    <dt>{{ f.key }}</dt>
                    <dd>{{ f.value === 'true' ? 'Oui' : f.value === 'false' ? 'Non' : f.value }}</dd>
                  }
                  <dt>Client</dt>
                  <dd>{{ d.clientName }}, {{ d.clientPhone }}</dd>
                  @if (d.providerName) {
                    <dt>Prestataire</dt>
                    <dd>{{ d.providerName }}, {{ d.providerPhone }}</dd>
                  }
                  <dt>Lieu</dt>
                  <dd>{{ place(d.district, d.city) }}</dd>
                  @if (d.requestId) {
                    <dt>Budget</dt>
                    <dd>{{ budget(d.budgetMin, d.budgetMax) }}</dd>
                  }
                  @if (d.desiredDate) {
                    <dt>Souhaitée le</dt>
                    <dd>{{ d.desiredDate | day }}</dd>
                  }
                  @if (d.scheduledStart) {
                    <dt>Rendez-vous</dt>
                    <dd>{{ d.scheduledStart | moment }}</dd>
                  }
                  @if (d.startedAt) {
                    <dt>Commencée</dt>
                    <dd>{{ d.startedAt | moment }}</dd>
                  }
                  @if (d.completedAt) {
                    <dt>Terminée</dt>
                    <dd>{{ d.completedAt | moment }}</dd>
                  }
                  @if (d.amount !== null) {
                    <dt>Montant</dt>
                    <dd>
                      {{ d.amount | money
                      }}{{ d.paymentStatus ? ', ' + methods[d.paymentMethod!].toLowerCase() + ', ' + payments[d.paymentStatus].toLowerCase() : '' }}
                    </dd>
                  }
                  @if (d.cancelReason) {
                    <dt>Annulation</dt>
                    <dd>{{ d.cancelReason }}</dd>
                  }
                </dl>
                @if (a.stage === 'NO_QUOTE' || a.stage === 'QUOTED') {
                  <button type="button" class="soft" [disabled]="action.busy()" (click)="remind(a)">Relancer les prestataires</button>
                }
                @if (detail.value().quotes.length) {
                  <h3>Devis</h3>
                  <dl class="facts">
                    @for (q of detail.value().quotes; track $index) {
                      <dt>{{ q.amount | money }}</dt>
                      <dd>{{ q.providerName }}{{ q.status === 'ACCEPTED' ? ', accepté' : '' }}</dd>
                    }
                  </dl>
                }
              }
            </section>
          }
        </div>
      }
    </div>
  `,
})
export class ActivityPage {
  private readonly api = inject(Api);
  private readonly toast = inject(Toast);
  protected readonly action = new Action();
  protected readonly stages = STAGES;
  protected readonly stageKeys = Object.keys(STAGES) as Stage[];
  protected readonly methods = METHODS;
  protected readonly payments = PAYMENTS;

  protected readonly filter = signal({ stage: '', category: '', page: 0 });
  protected readonly catalog = resource({ loader: () => this.api.get<Catalog>('/admin/categories') });
  protected readonly list = resource({
    params: () => this.filter(),
    loader: ({ params }) => this.api.get<Page<Activity> & { waiting: number }>('/admin/activity', params),
  });
  protected readonly opened = signal<Activity | null>(null);
  protected readonly detail = resource({
    params: () => this.opened() ?? undefined,
    loader: ({ params: a }) => this.api.get<ActivityDetail>('/admin/activity/detail', a.requestId ? { request: a.requestId } : { booking: a.bookingId }),
  });

  protected set(change: Partial<{ stage: string; category: string; page: number }>) {
    this.opened.set(null);
    this.filter.update((f) => ({ ...f, page: 0, ...change }));
  }
  protected key = (a: Activity) => (a.requestId ? `d${a.requestId}` : `m${a.bookingId}`);
  protected place = (...parts: (string | null)[]) => parts.filter(Boolean).join(', ') || 'Non précisé';
  protected budget(min: number | null, max: number | null) {
    if (min !== null && max !== null) return `${money(min)} à ${money(max)}`;
    return max !== null ? `${money(max)} au plus` : min !== null ? `À partir de ${money(min)}` : 'Non précisé';
  }

  protected remind(a: Activity) {
    return this.action.run(async () => {
      const { notified } = await this.api.post<{ notified: number }>(`/admin/requests/${a.requestId}/reminder`);
      this.toast.show(notified === 1 ? '1 prestataire prévenu.' : `${notified} prestataires prévenus.`);
    });
  }
}
