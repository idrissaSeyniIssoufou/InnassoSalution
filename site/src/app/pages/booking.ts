import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, resource, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Api, ApiError, Booking, Mode } from '../api';
import {
  Action,
  addDays,
  Avatar,
  Choices,
  Dialogs,
  hour,
  Icon,
  list,
  Load,
  moment,
  money,
  MoneyPipe,
  Photo,
  PhotosField,
  Steps,
  text,
  Toast,
  today,
  weekday,
} from '../ui';
import { sendPhotos } from './request';

export function paymentState(b: Booking, pro: boolean): string {
  if (b.paymentStatus === 'CONFIRMED') return 'Payée';
  if (b.paymentStatus === 'PENDING') return b.paymentMethod === 'CASH' && pro ? 'Espèces à confirmer' : 'Paiement en attente';
  return pro ? 'En attente de paiement' : 'À payer';
}
export function bookingState(b: Booking, pro: boolean): string {
  if (b.status === 'CANCELLED') return 'Annulée';
  if (b.disputed) return 'Problème signalé';
  if (b.status === 'SCHEDULED') return b.scheduledStart ? moment(b.scheduledStart) : 'Date à convenir';
  if (b.status === 'IN_PROGRESS') return `Commencée à ${hour(b.startedAt!)}`;
  return paymentState(b, pro);
}
export const placeName = (mode: Mode, pro: boolean) =>
  mode === 'AT_HOME' ? (pro ? 'Chez le client' : 'Chez vous') : mode === 'AT_WORKSHOP' ? (pro ? 'À votre atelier' : 'À l’atelier') : 'À distance';
/** Le client peut encore payer, ou changer d'avis après avoir choisi les espèces. */
export const canPay = (b: Booking) => b.status === 'COMPLETED' && (b.paymentStatus === null || (b.paymentStatus === 'PENDING' && b.paymentMethod === 'CASH'));

const long = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', timeZone: 'UTC' });

@Component({
  imports: [RouterLink, Load, Choices, MoneyPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="row between">
        <h1>Vos missions</h1>
        <app-choices label="Afficher" hideLabel [options]="groups" [(value)]="group" />
      </div>
      <app-load [of]="bookings" />
      @if (bookings.hasValue()) {
        <div class="stack">
          @for (b of shown(); track b.id) {
            <a class="panel booking" [routerLink]="['/missions', b.id]">
              <div>
                <h2>{{ b.title }}</h2>
                <p>{{ pro() ? b.clientName : b.providerName }}</p>
              </div>
              <div>
                <p class="line"><app-icon name="clock" /> {{ state(b) }}</p>
                <p class="line"><app-icon name="place" /> {{ list(place(b.serviceMode, pro()), b.district) }}</p>
              </div>
              <strong>{{ b.finalAmount | money }}</strong>
            </a>
          } @empty {
            <div class="panel">
              <h2>Aucune mission ici</h2>
              <p>{{ pro() ? 'Répondez aux demandes proches de vous pour en obtenir.' : 'Acceptez un devis ou réservez un forfait pour en obtenir.' }}</p>
            </div>
          }
        </div>
        @if (pro()) {
          <h2>Votre semaine</h2>
          <div class="week">
            @for (d of week(); track d.key) {
              <div [class.now]="d.now">
                <strong>{{ d.name }}{{ d.now ? ', aujourd’hui' : '' }}</strong>
                @for (b of d.bookings; track b.id) {
                  <a [routerLink]="['/missions', b.id]"
                    ><strong>{{ hour(b.scheduledStart!) }}</strong> {{ b.title }}</a
                  >
                } @empty {
                  <span class="muted">Libre</span>
                }
              </div>
            }
          </div>
        }
      }
    </div>
  `,
  styles: `
    .booking {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
      align-items: center;
    }
    .booking > strong {
      font-size: 20px;
      justify-self: end;
    }
    .week {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      border: 1px solid var(--line);
      border-radius: 12px;
      background: #fff;
      overflow: hidden;
    }
    .week > div {
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-height: 150px;
      padding: 14px;
      border-right: 1px solid var(--line);
    }
    .week .now {
      background: #e3f1f0;
    }
    .week a {
      padding: 8px 10px;
      border-radius: 8px;
      background: var(--ink);
      color: #fff;
      text-decoration: none;
      overflow-wrap: anywhere;
    }
    .week a strong {
      display: block;
    }
  `,
})
export class BookingsPage {
  private readonly api = inject(Api);
  protected readonly pro = this.api.isPro;
  protected readonly list = list;
  protected readonly place = placeName;
  protected readonly hour = hour;
  protected readonly groups = [
    { value: 'IN_PROGRESS', label: 'En cours' },
    { value: 'SCHEDULED', label: 'À venir' },
    { value: 'COMPLETED', label: 'Terminées' },
  ];
  protected readonly bookings = resource({ loader: () => this.api.get<Booking[]>('/bookings') });
  private readonly all = computed(() => (this.bookings.hasValue() ? this.bookings.value() : []));
  /** Ouvre le premier groupe qui contient quelque chose. */
  protected readonly group = linkedSignal<string | null>(() => this.groups.find((g) => this.all().some((b) => b.status === g.value))?.value ?? 'IN_PROGRESS');
  protected readonly shown = computed(() => this.all().filter((b) => b.status === this.group() || (this.group() === 'COMPLETED' && b.status === 'CANCELLED')));
  protected readonly week = computed(() => {
    const now = today();
    const monday = addDays(now, 1 - weekday(now));
    return Array.from({ length: 7 }, (_, i) => {
      const key = addDays(monday, i);
      return {
        key,
        now: key === now,
        name: long.format(new Date(key)).replace(/^./, (c) => c.toUpperCase()),
        bookings: this.all()
          .filter((b) => b.status !== 'CANCELLED' && b.scheduledStart && today(new Date(b.scheduledStart)) === key)
          .sort((a, b) => a.scheduledStart!.localeCompare(b.scheduledStart!)),
      };
    });
  });
  protected state = (b: Booking) => bookingState(b, this.pro());
}

@Component({
  imports: [RouterLink, Load, Avatar, Icon, MoneyPipe, Photo, Steps],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (booking.hasValue() && booking.value().requestId && !pro() && booking.value().status !== 'CANCELLED') {
      <app-steps [at]="booking.value().status !== 'COMPLETED' ? 3 : booking.value().paymentStatus === 'CONFIRMED' ? 5 : 4" />
    }
    <div class="page">
      <app-load [of]="booking" />
      @if (booking.hasValue()) {
        @let b = booking.value();
        @let other = pro() ? b.clientName : b.providerName;
        <div>
          <h1>{{ b.title }}</h1>
          <p class="muted">Mission avec {{ other }}</p>
        </div>
        @if (b.disputed) {
          <p class="error">Problème signalé. Notre équipe vous contacte. Le paiement par mobile money est suspendu.</p>
        }
        <div class="split">
          <div class="stack" style="gap: 20px">
            @if (b.status === 'CANCELLED') {
              <p class="panel">Cette mission est annulée.</p>
            } @else {
              <section class="panel">
                <h2>Où en est-on ?</h2>
                <ol class="track">
                  @for (s of stages(b); track s.name) {
                    <li [class.done]="s.done">
                      <span class="dot">
                        @if (s.done) {
                          <app-icon name="check" size="16" />
                        }
                      </span>
                      <strong>{{ s.name }}</strong><br />{{ s.detail ?? (s.done ? '' : 'À venir') }}
                    </li>
                  }
                </ol>
              </section>
            }
            @if (b.requestId) {
              <app-load [of]="photos" />
              @if (photos.hasValue() && photos.value().length) {
                <section class="panel">
                  <h2>Photos</h2>
                  <div class="photos">
                    @for (f of photos.value(); track f) {
                      <app-photo class="photo" [file]="f" label="Photo de la demande" />
                    }
                  </div>
                </section>
              }
            }
            @if (!pro() && b.status === 'COMPLETED' && b.paymentStatus && !b.reviewed) {
              <form class="panel" (submit)="$event.preventDefault(); review($event, b)">
                <h2>Comment s’est passé le travail de {{ first(other) }} ?</h2>
                <fieldset>
                  <legend class="hidden">Votre note</legend>
                  <div class="stars">
                    @for (n of [1, 2, 3, 4, 5]; track n) {
                      <button
                        type="button"
                        class="plain"
                        [class.on]="n <= stars()"
                        [attr.aria-label]="n + ' sur 5'"
                        [attr.aria-pressed]="n === stars()"
                        (click)="stars.set(n)"
                      >
                        ★
                      </button>
                    }
                    <strong>{{ stars() ? words[stars() - 1] : 'Choisissez une note' }}</strong>
                  </div>
                </fieldset>
                <label class="field">Votre commentaire (facultatif)<textarea name="comment" rows="3" maxlength="2000"></textarea></label>
                <div><button type="submit" [disabled]="action.busy() || !stars()">Publier l’avis</button></div>
              </form>
            }
          </div>
          <aside class="panel sticky">
            <div class="person">
              <app-avatar [name]="other" [size]="56" />
              <h2>{{ other }}</h2>
            </div>
            <p class="line"><app-icon name="place" /> {{ list(place(b.serviceMode, pro()), b.address, b.district) }}</p>
            <p class="line"><app-icon name="wallet" /> {{ b.finalAmount | money }}{{ b.paymentStatus === 'CONFIRMED' ? ', payés' : ', à payer à la fin' }}</p>
            @if (action.error(); as e) {
              <p class="error" role="alert">{{ e }}</p>
            }
            @if (pro() && b.status === 'SCHEDULED') {
              <button type="button" [disabled]="action.busy()" (click)="start()">Commencer le travail</button>
            }
            @if (b.status === 'IN_PROGRESS') {
              <button type="button" (click)="finish()">Le travail est fini</button>
            }
            @if (!pro() && pays(b)) {
              <a class="button" [class.soft]="b.paymentStatus" [routerLink]="['/missions', b.id, 'payer']">{{
                b.paymentStatus ? 'Changer de moyen de paiement' : 'Payer ' + (b.finalAmount | money)
              }}</a>
            }
            @if (pro() && b.paymentStatus === 'PENDING' && b.paymentMethod === 'CASH') {
              <button type="button" (click)="receipt(b, true)">J’ai reçu {{ b.finalAmount | money }}</button>
              <button type="button" class="soft" (click)="receipt(b, false)">Je n’ai rien reçu</button>
            }
            @if (b.status !== 'CANCELLED') {
              <a class="button soft" [routerLink]="['/messages', b.id]">Écrire à {{ first(other) }}</a>
            }
            @if (b.status === 'SCHEDULED') {
              <button type="button" class="plain" (click)="cancel(first(other))">Annuler la mission</button>
            }
            @if (b.status !== 'CANCELLED' && !b.disputed) {
              <a class="line reddish" [routerLink]="['/missions', b.id, 'probleme']"><app-icon name="flag" /> Signaler un problème</a>
            }
          </aside>
        </div>
      }
    </div>
  `,
  styles: `
    .stars {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px;
    }
    .stars button {
      width: 48px;
      padding: 0;
      font-size: 36px;
      line-height: 1;
      color: #b3c1cb;
    }
    .stars .on {
      color: var(--teal);
    }
    .stars strong {
      margin-left: 10px;
    }
    .reddish app-icon {
      color: inherit;
    }
  `,
})
export class BookingPage {
  readonly id = input.required<string>();
  private readonly api = inject(Api);
  private readonly dialogs = inject(Dialogs);
  private readonly toast = inject(Toast);
  protected readonly pro = this.api.isPro;
  protected readonly action = new Action();
  protected readonly list = list;
  protected readonly place = placeName;
  protected readonly pays = canPay;
  protected readonly words = ['Très mauvais', 'Mauvais', 'Correct', 'Bien', 'Très bien'];
  protected readonly stars = signal(0);
  protected readonly booking = resource({ params: () => this.id(), loader: ({ params }) => this.api.get<Booking>(`/bookings/${params}`) });
  private readonly requestId = computed(() => (this.booking.hasValue() ? (this.booking.value().requestId ?? undefined) : undefined));
  protected readonly photos = resource({ params: () => this.requestId(), loader: ({ params }) => this.api.get<string[]>(`/requests/${params}/photos`) });

  protected first = (name: string) => name.split(' ')[0];
  protected stages(b: Booking) {
    return [
      { name: 'Mission planifiée', done: true, detail: b.scheduledStart ? moment(b.scheduledStart) : 'Date à convenir par message' },
      { name: 'Travail en cours', done: !!b.startedAt, detail: b.startedAt && `Commencé à ${hour(b.startedAt)}` },
      { name: 'Travail terminé', done: !!b.completedAt, detail: b.completedAt && moment(b.completedAt) },
      { name: 'Paiement', done: b.paymentStatus === 'CONFIRMED', detail: b.completedAt && paymentState(b, this.pro()) },
    ];
  }

  protected start() {
    return this.action.run(async () => {
      await this.api.post(`/bookings/${this.id()}/start`);
      this.booking.reload();
    });
  }
  protected finish() {
    this.dialogs.ask({
      title: 'Le travail est bien terminé\u00a0?',
      action: 'Oui, terminé',
      run: async () => {
        await this.api.post(`/bookings/${this.id()}/complete`);
        this.booking.reload();
      },
    });
  }
  protected receipt(b: Booking, received: boolean) {
    this.dialogs.ask({
      title: received ? `Avez-vous bien reçu ${money(b.finalAmount)}\u00a0?` : 'Vous n’avez rien reçu\u00a0?',
      body: received ? 'La commission sera retenue sur votre prochain paiement mobile money.' : `${this.first(b.clientName)} devra payer de nouveau.`,
      action: 'Oui',
      run: async () => {
        await this.api.post(`/bookings/${b.id}/payment/cash-receipt`, { received });
        this.booking.reload();
      },
    });
  }
  protected cancel(other: string) {
    this.dialogs.ask({
      title: 'Annuler la mission\u00a0?',
      reason: `Pourquoi\u00a0? ${other} verra votre réponse`,
      action: 'Annuler la mission',
      danger: true,
      run: async (reason) => {
        await this.api.post(`/bookings/${this.id()}/cancel`, { reason });
        this.booking.reload();
      },
    });
  }
  protected review(e: Event, b: Booking) {
    const comment = text(new FormData(e.target as HTMLFormElement).get('comment'));
    return this.action.run(async () => {
      await this.api.post(`/bookings/${b.id}/review`, { rating: this.stars(), comment });
      this.toast.show('Merci pour votre avis.');
      this.booking.reload();
    });
  }
}

@Component({
  imports: [RouterLink, Load, MoneyPipe, Steps],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (booking.hasValue() && booking.value().requestId) {
      <app-steps [at]="4" />
    }
    <div class="page">
      <app-load [of]="booking" />
      @if (booking.hasValue()) {
        @let b = booking.value();
        @let first = b.providerName.split(' ')[0];
        <h1>Payer {{ b.providerName }}</h1>
        @if (!pays(b)) {
          <div class="panel">
            <p>{{ b.status === 'COMPLETED' ? 'Ce paiement est déjà enregistré.' : 'Vous paierez une fois le travail terminé.' }}</p>
            <div><a class="button soft" [routerLink]="['/missions', b.id]">Voir la mission</a></div>
          </div>
        } @else {
          <div class="split">
            <div class="stack">
              <fieldset>
                <legend>Comment payez-vous ?</legend>
                <div class="stack">
                  <button type="button" class="card" [attr.aria-pressed]="!cash()" (click)="cash.set(false)">
                    <span><strong>Mobile money</strong>Depuis votre téléphone</span>
                  </button>
                  <button type="button" class="card" [attr.aria-pressed]="cash()" (click)="cash.set(true)">
                    <span><strong>Espèces</strong>Vous payez {{ first }} en main propre</span>
                  </button>
                </div>
              </fieldset>
              <p>
                {{
                  cash()
                    ? 'Donnez l’argent à ' + first + ', puis confirmez ici. ' + first + ' confirmera aussi de son côté.'
                    : 'Notre équipe vous contacte pour finaliser le paiement. Il restera « en attente » jusqu’à sa confirmation.'
                }}
              </p>
              <p>Un souci avec le travail ? <a [routerLink]="['/missions', b.id, 'probleme']">Signalez-le avant de payer</a></p>
            </div>
            <aside class="panel inkbox sticky">
              <p>Montant convenu</p>
              <p class="sum">{{ b.finalAmount | money }}</p>
              <p>{{ b.title }}</p>
              @if (action.error(); as e) {
                <p class="error" role="alert">{{ e }}</p>
              }
              <button type="button" [disabled]="action.busy()" (click)="pay(b)">{{ cash() ? 'J’ai donné' : 'Payer' }} {{ b.finalAmount | money }}</button>
            </aside>
          </div>
        }
      }
    </div>
  `,
})
export class PayPage {
  readonly id = input.required<string>();
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  protected readonly action = new Action();
  protected readonly pays = canPay;
  protected readonly cash = signal(false);
  protected readonly booking = resource({ params: () => this.id(), loader: ({ params }) => this.api.get<Booking>(`/bookings/${params}`) });

  protected pay(b: Booking) {
    return this.action.run(async () => {
      await this.api.post(`/bookings/${b.id}/payment`, { method: this.cash() ? 'CASH' : 'MOBILE_MONEY' });
      this.router.navigate(['/missions', b.id]);
    });
  }
}

@Component({
  imports: [PhotosField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <h1>Signaler un problème</h1>
      <form class="split" (submit)="$event.preventDefault(); send($event)">
        <div class="stack" style="gap: 20px">
          <fieldset>
            <legend>Que s’est-il passé ?</legend>
            <div class="stack">
              @for (r of reasons; track r) {
                <button type="button" class="card" [attr.aria-pressed]="reason() === r" (click)="reason.set(r)">
                  <span>{{ r }}</span>
                </button>
              }
            </div>
          </fieldset>
          <label class="field"
            >Expliquez en quelques mots<textarea name="description" rows="4" maxlength="4000" placeholder="Ce qui était prévu et ce qui s’est passé"></textarea>
          </label>
          <fieldset>
            <legend>Photos (facultatif)</legend>
            <app-photos [(photos)]="photos" />
          </fieldset>
          @if (action.error(); as e) {
            <p class="error" role="alert">{{ e }}</p>
          }
          <div class="row end"><button type="submit" [disabled]="action.busy()">Envoyer le signalement</button></div>
        </div>
        <aside class="panel sticky">
          <h2>Ce que fait notre équipe</h2>
          <p>Elle lit votre message et vos échanges, puis vous contacte tous les deux.</p>
          <p>Le paiement par mobile money est suspendu tant que le problème n’est pas réglé.</p>
        </aside>
      </form>
    </div>
  `,
})
export class DisputePage {
  readonly id = input.required<string>();
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly toast = inject(Toast);
  protected readonly action = new Action();
  protected readonly reasons = this.api.isPro()
    ? ['Le client ne paie pas', 'Le client était absent', 'La demande a changé', 'Autre problème']
    : ['Le travail est mal fait', 'Le prix demandé a changé', 'Le prestataire n’est pas venu', 'Autre problème'];
  protected readonly reason = signal<string | null>(null);
  protected readonly photos = signal<Blob[]>([]);

  protected send(e: Event) {
    const description = text(new FormData(e.target as HTMLFormElement).get('description'));
    return this.action.run(async () => {
      if (!this.reason()) throw new ApiError('Choisissez ce qui s’est passé.');
      const { id } = await this.api.post<{ id: number }>(`/bookings/${this.id()}/disputes`, { reason: this.reason(), description });
      const sent = await sendPhotos(this.api, `/disputes/${id}/photos`, this.photos());
      this.toast.show(sent ? 'Signalement envoyé.' : 'Signalement envoyé, mais des photos n’ont pas pu partir.');
      this.router.navigate(['/missions', this.id()]);
    });
  }
}
