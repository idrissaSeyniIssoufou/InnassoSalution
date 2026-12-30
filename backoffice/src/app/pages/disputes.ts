import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, resource, signal } from '@angular/core';
import { Api, Dispute, Message } from '../api';
import { Action, DayPipe, FileView, Load, METHODS, MomentPipe, MoneyPipe, PAYMENTS, Toast } from '../ui';

@Component({
  imports: [Load, DayPipe, MomentPipe, MoneyPipe, FileView],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <h1>{{ list.hasValue() ? title() : 'Litiges' }}</h1>
      <app-load [of]="list" />
      @if (list.hasValue()) {
        @if (!rows().length) {
          <p class="panel">Aucun problème en attente. Les nouveaux signalements apparaîtront ici.</p>
        } @else {
          <div class="split">
            <div class="table">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Mission</th>
                    <th scope="col">Motif</th>
                    <th scope="col">Ouvert</th>
                    <th scope="col">État</th>
                  </tr>
                </thead>
                <tbody>
                  @for (d of rows(); track d.id) {
                    <tr [class.on]="d.id === current()?.id">
                      <th scope="row">
                        <button type="button" class="link" [attr.aria-pressed]="d.id === current()?.id" (click)="selected.set(d.id)">{{ d.title }}</button>
                      </th>
                      <td>{{ d.reason }}</td>
                      <td class="nowrap">{{ d.openedAt | day }}</td>
                      <td>
                        <span class="tag" [class.wait]="d.status === 'OPEN'">{{ d.status === 'OPEN' ? 'À traiter' : 'En examen' }}</span>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (current(); as d) {
              <section class="panel" [attr.aria-label]="'Litige, ' + d.title">
                <div>
                  <h2>{{ d.title }}</h2>
                  <p class="muted">{{ d.amount | money }}, {{ payment(d) }}</p>
                </div>
                <dl class="facts">
                  <dt>Client</dt>
                  <dd>{{ d.clientName }}, {{ d.clientPhone }}</dd>
                  <dt>Prestataire</dt>
                  <dd>{{ d.providerName }}, {{ d.providerPhone }}</dd>
                  <dt>Signalé</dt>
                  <dd>{{ d.openedAt | moment }} par {{ d.openedBy }}</dd>
                </dl>
                <p>
                  <strong>{{ d.reason }}.</strong>
                </p>
                @if (d.description) {
                  <p class="pre">« {{ d.description }} »</p>
                }
                <div class="row">
                  <button type="button" class="soft" [attr.aria-expanded]="reading()" (click)="reading.set(!reading())">
                    {{ reading() ? 'Masquer les messages' : 'Lire les messages' }}
                  </button>
                  @if (d.photosCount) {
                    <button type="button" class="soft" [attr.aria-expanded]="looking()" (click)="looking.set(!looking())">
                      {{ looking() ? 'Masquer les photos' : d.photosCount === 1 ? 'Voir la photo' : 'Voir les ' + d.photosCount + ' photos' }}
                    </button>
                  }
                </div>
                @if (looking()) {
                  <app-load [of]="photos" />
                  @if (photos.hasValue()) {
                    @for (f of photos.value(); track f) {
                      <app-file [file]="f" label="Photo du problème" />
                    }
                  }
                }
                @if (reading()) {
                  <app-load [of]="messages" />
                  @if (messages.hasValue()) {
                    <ol class="messages" tabindex="0" aria-label="Messages de la mission">
                      @for (m of messages.value(); track m.id) {
                        <li>
                          <strong>{{ m.senderName }}</strong>&ngsp;<span class="muted">{{ m.createdAt | moment }}</span>
                          @if (m.content) {
                            <p class="pre">{{ m.content }}</p>
                          }
                          @if (m.imageFileId) {
                            <app-file [file]="m.imageFileId" label="Photo envoyée" />
                          }
                        </li>
                      } @empty {
                        <li>Aucun message sur cette mission.</li>
                      }
                    </ol>
                  }
                }
                <form class="stack" (submit)="$event.preventDefault(); close(d)">
                  <h3>Votre décision</h3>
                  <p class="muted">Clore le litige rend de nouveau possible le paiement par mobile money. Un remboursement se fait à la main.</p>
                  <label class="field"
                    >Explication envoyée aux deux personnes<textarea
                      rows="4"
                      required
                      maxlength="4000"
                      [value]="answer()"
                      (input)="answer.set($any($event.target).value)"
                    ></textarea>
                  </label>
                  @if (action.error(); as e) {
                    <p class="error" role="alert">{{ e }}</p>
                  }
                  <div class="row">
                    <button type="submit" [disabled]="action.busy() || !answer().trim()">Clore le litige</button>
                    @if (d.status === 'OPEN') {
                      <button type="button" class="soft" [disabled]="action.busy()" (click)="take(d)">Prendre en charge</button>
                    }
                  </div>
                </form>
              </section>
            }
          </div>
        }
      }
    </div>
  `,
})
export class DisputesPage {
  private readonly api = inject(Api);
  private readonly toast = inject(Toast);
  protected readonly action = new Action();
  protected readonly list = resource({ loader: () => this.api.get<Dispute[]>('/admin/disputes/open') });
  protected readonly rows = computed(() => (this.list.hasValue() ? this.list.value() : []));
  protected readonly title = computed(() => {
    const n = this.rows().length;
    return n === 0 ? 'Aucun litige ouvert' : n === 1 ? '1 litige ouvert' : `${n} litiges ouverts`;
  });
  protected readonly selected = signal<number | null>(null);
  protected readonly current = computed(() => this.rows().find((d) => d.id === this.selected()) ?? this.rows()[0]);
  private readonly currentId = computed(() => this.current()?.id);
  protected readonly answer = linkedSignal({ source: this.currentId, computation: () => '' });
  // Rien n'est chargé avant un clic : chaque lecture des messages est journalisée.
  protected readonly reading = linkedSignal({ source: this.currentId, computation: () => false });
  protected readonly looking = linkedSignal({ source: this.currentId, computation: () => false });
  protected readonly messages = resource({
    params: () => (this.reading() ? this.current()?.bookingId : undefined),
    loader: ({ params }) => this.api.get<Message[]>(`/admin/bookings/${params}/messages`),
  });
  protected readonly photos = resource({
    params: () => (this.looking() ? this.currentId() : undefined),
    loader: ({ params }) => this.api.get<string[]>(`/admin/disputes/${params}/photos`),
  });

  protected payment(d: Dispute) {
    if (!d.paymentStatus) return 'pas encore payé';
    const state = `${METHODS[d.paymentMethod!].toLowerCase()}, ${PAYMENTS[d.paymentStatus].toLowerCase()}`;
    return d.paymentStatus === 'PENDING' && d.paymentMethod === 'MOBILE_MONEY' ? `${state} et suspendu` : state;
  }

  protected take(d: Dispute) {
    return this.action.run(async () => {
      await this.api.post(`/admin/disputes/${d.id}/review`);
      this.list.reload();
    });
  }

  protected close(d: Dispute) {
    return this.action.run(async () => {
      await this.api.post(`/admin/disputes/${d.id}/resolution`, { resolution: this.answer().trim() });
      this.toast.show('Litige clos. Les deux personnes sont prévenues.');
      this.list.reload();
    });
  }
}
