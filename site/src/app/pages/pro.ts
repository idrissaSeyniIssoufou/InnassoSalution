import { ChangeDetectionStrategy, Component, computed, effect, inject, input, resource, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Api, ApiError, OpenRequest, Profile, Provider, Wallet } from '../api';
import { Action, amount, atNiamey, DayField, DayPipe, Dialogs, Icon, list, Load, METHODS, money, MoneyPipe, NumPipe, Photo, rating, text, Toast } from '../ui';
import { placeName } from './booking';

/** Même arrondi que l'API : au franc le plus proche. */
export const commissionOn = (price: number, rate: number) => Math.round((price * Math.round(rate * 100)) / 10000);

export function budget(r: { budgetMin: number | null; budgetMax: number | null }): string {
  if (r.budgetMin !== null && r.budgetMax !== null) return `${money(r.budgetMin).replace(/\u00a0FCFA/, '')} à ${money(r.budgetMax)}`;
  if (r.budgetMin !== null) return `À partir de ${money(r.budgetMin)}`;
  return r.budgetMax !== null ? `Jusqu’à ${money(r.budgetMax)}` : 'Budget à discuter';
}

/** Profil à compléter ou à corriger. */
@Component({
  selector: 'app-verification',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let p = profile();
    @if (p.verificationStatus !== 'APPROVED') {
      <div class="panel">
        <h2>{{ p.verificationStatus === 'REJECTED' ? 'Dossier à corriger' : 'Votre profil n’est pas encore vérifié' }}</h2>
        <p>
          {{
            (p.verificationStatus === 'REJECTED' && p.rejectionReason) ||
              'Ajoutez vos justificatifs. Notre équipe les vérifie, puis vous recevrez les demandes de votre zone.'
          }}
        </p>
        <div><a class="button" routerLink="/pro/justificatifs">Mes justificatifs</a></div>
      </div>
    }
  `,
})
export class Verification {
  readonly profile = input.required<Profile>();
}

/** Devis pour une demande. Recréé à chaque changement de demande. */
@Component({
  selector: 'app-quote-form',
  imports: [Icon, DayField, MoneyPipe, NumPipe, DayPipe, Load, Photo],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let r = request();
    <h2>{{ r.title }}</h2>
    <p class="pre">« {{ r.description }} »</p>
    <dl class="facts">
      @for (f of fields(); track f[0]) {
        <dt>{{ f[0] }}</dt>
        <dd>{{ f[1] === 'true' ? 'Oui' : f[1] === 'false' ? 'Non' : f[1] }}</dd>
      }
      <dt>Lieu</dt>
      <dd>{{ list(place(r.serviceMode, true), r.district, r.city) }}</dd>
      <dt>Budget</dt>
      <dd>{{ budget(r) }}</dd>
      @if (r.desiredDate) {
        <dt>Pour quand</dt>
        <dd>{{ r.desiredDate | day }}</dd>
      }
    </dl>
    <app-load [of]="photos" />
    @if (photos.hasValue() && photos.value().length) {
      <div class="photos">
        @for (f of photos.value(); track f) {
          <app-photo class="photo" [file]="f" label="Photo du client" />
        }
      </div>
    }
    @if (r.myQuoteStatus) {
      <p class="ok"><app-icon name="check" /> Devis envoyé</p>
      <p>Le client compare les réponses. Vous serez prévenu ici de son choix.</p>
    } @else {
      <form class="stack" (submit)="$event.preventDefault(); send($event)">
        <div class="two">
          <label class="field"
            >Votre prix en FCFA<input class="big" inputmode="numeric" required maxlength="12" [value]="price()" (input)="price.set($any($event.target).value)"
          /></label>
          <div class="net">
            <div class="price">
              <span>Commission ({{ rate() | num }} %)</span><span>{{ commission() | money }}</span>
            </div>
            <div class="price">
              <strong>Vous gagnez</strong><strong>{{ value() - commission() | money }}</strong>
            </div>
          </div>
        </div>
        <div class="two">
          <app-day label="Quand pouvez-vous venir ?" [(value)]="date" />
          <label class="field"
            >À quelle heure ?
            <select name="hour">
              @for (h of hours; track h) {
                <option [value]="h" [selected]="h === 9">{{ h }} h</option>
              }
            </select>
          </label>
        </div>
        <label class="field"
          >Message au client (facultatif)<textarea name="message" rows="3" maxlength="2000" placeholder="Ce qui est compris dans votre prix"></textarea>
        </label>
        @if (action.error(); as e) {
          <p class="error" role="alert">{{ e }}</p>
        }
        <button type="submit" [disabled]="action.busy()">Envoyer le devis</button>
      </form>
    }
  `,
  styles: `
    .big {
      font-size: 24px;
      font-weight: 700;
    }
    .net {
      padding: 14px;
      border-radius: 10px;
      background: var(--soft);
      align-self: end;
    }
  `,
})
export class QuoteForm {
  readonly request = input.required<OpenRequest>();
  readonly rate = input.required<number>();
  readonly sent = input.required<() => void>();
  private readonly api = inject(Api);
  private readonly toast = inject(Toast);
  protected readonly action = new Action();
  protected readonly list = list;
  protected readonly place = placeName;
  protected readonly budget = budget;
  protected readonly hours = Array.from({ length: 16 }, (_, i) => i + 6);
  protected readonly fields = computed(() => Object.entries(this.request().fields ?? {}));
  protected readonly price = signal('');
  protected readonly date = signal<string | null>(null);
  protected readonly value = computed(() => amount(this.price()) ?? 0);
  protected readonly commission = computed(() => commissionOn(this.value(), this.rate()));
  protected readonly photos = resource({ params: () => this.request().id, loader: ({ params }) => this.api.get<string[]>(`/requests/${params}/photos`) });

  protected send(e: Event) {
    const f = new FormData(e.target as HTMLFormElement);
    return this.action.run(async () => {
      if (!this.value()) throw new ApiError('Indiquez votre prix en chiffres.');
      if (!this.date()) throw new ApiError('Indiquez quand vous pouvez venir.');
      const at = atNiamey(this.date()!, Number(f.get('hour')) * 60);
      if (at <= new Date()) throw new ApiError('Cette heure est déjà passée.');
      await this.api.post(`/requests/${this.request().id}/quotes`, { amount: this.value(), availableAt: at.toISOString(), message: text(f.get('message')) });
      this.toast.show('Devis envoyé.');
      this.sent()();
    });
  }
}

@Component({
  imports: [RouterLink, Load, Verification, QuoteForm, MoneyPipe, DayPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="hello">
      <div>
        <h1>Bonjour {{ api.me()?.firstName }}</h1>
        @if (wallet.hasValue()) {
          <p>
            <strong>{{ wallet.value().balance | money }}</strong>disponibles au retrait
          </p>
        }
        @if (mine.hasValue() && mine.value().reviewsCount) {
          <p>
            <strong>{{ rating(mine.value().averageRating) }} sur 5</strong>{{ mine.value().reviewsCount }} avis
          </p>
        }
        <a class="button white" routerLink="/pro/gains">Voir mes gains</a>
      </div>
    </div>
    <div class="page">
      <app-load [of]="profile" />
      @if (profile.hasValue()) {
        @let p = profile.value();
        <app-verification [profile]="p" />
        @if (p.verificationStatus === 'APPROVED') {
          <div class="row">
            <label class="check"
              ><input type="checkbox" role="switch" [checked]="p.acceptsNewRequests" [disabled]="action.busy()" (change)="available(p, $any($event.target))" />
              Je suis disponible</label
            >
            <span class="muted">{{
              p.acceptsNewRequests ? 'Vous recevez les demandes de votre zone.' : 'Vous ne recevez pas de demandes et n’apparaissez pas dans les recherches.'
            }}</span>
          </div>
          @if (action.error(); as e) {
            <p class="error" role="alert">{{ e }}</p>
          }
        }
        @if (visible()) {
          <app-load [of]="requests" />
          @if (requests.hasValue()) {
            <div class="row between">
              <h2>{{ rows().length ? rows().length + (rows().length > 1 ? ' demandes' : ' demande') : 'Demandes' }} près de vous</h2>
              <button type="button" class="soft" (click)="requests.reload()">Actualiser</button>
            </div>
            @if (!rows().length) {
              <p class="panel">Aucune demande pour le moment. Les nouvelles apparaîtront ici.</p>
            } @else {
              <div class="asks">
                <div class="stack">
                  @for (r of rows(); track r.id) {
                    <button type="button" class="card" [attr.aria-pressed]="r.id === current()?.id" (click)="pick(r.id)">
                      <span
                        ><strong>{{ r.title }}</strong
                        ><span class="muted">{{ where(r) }}{{ r.desiredDate ? ', ' + (r.desiredDate | day).toLowerCase() : '' }}</span
                        ><br />{{ r.myQuoteStatus ? 'Devis envoyé' : budget(r) }}</span
                      >
                    </button>
                  }
                </div>
                @for (r of current() ? [current()!] : []; track r.id) {
                  <app-quote-form id="devis" class="panel" [request]="r" [rate]="p.commissionRate" [sent]="reload" />
                }
              </div>
            }
          }
        }
      }
    </div>
  `,
  styles: `
    .hello {
      background: var(--teal);
      color: #fff;
    }
    .hello > div {
      max-width: 1280px;
      margin: 0 auto;
      padding: 24px 56px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 14px 40px;
    }
    h1 {
      flex: 1;
      min-width: 260px;
    }
    .hello strong {
      display: block;
      font-size: 22px;
    }
    .asks {
      display: grid;
      grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
      gap: 24px;
      align-items: start;
    }
    @media (max-width: 900px) {
      .hello > div {
        padding: 20px;
      }
      .asks {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class ProHomePage {
  protected readonly api = inject(Api);
  private readonly router = inject(Router);
  protected readonly action = new Action();
  protected readonly budget = budget;
  protected readonly rating = rating;
  protected readonly profile = resource({ loader: () => this.api.get<Profile>('/me/provider') });
  protected readonly wallet = resource({ params: () => this.profile.hasValue() || undefined, loader: () => this.api.get<Wallet>('/me/provider/wallet') });
  protected readonly visible = computed(
    () => this.profile.hasValue() && this.profile.value().verificationStatus === 'APPROVED' && this.profile.value().acceptsNewRequests,
  );
  protected readonly mine = resource({ params: () => this.visible() || undefined, loader: () => this.api.get<Provider>(`/providers/${this.api.me()!.id}`) });
  protected readonly requests = resource({ params: () => this.visible() || undefined, loader: () => this.api.get<OpenRequest[]>('/me/provider/requests') });
  protected readonly rows = computed(() => (this.requests.hasValue() ? this.requests.value() : []));
  private readonly picked = signal<number | null>(null);
  protected readonly current = computed(() => this.rows().find((r) => r.id === this.picked()) ?? this.rows()[0]);
  protected readonly reload = () => void this.requests.reload();

  constructor() {
    // Sans profil, on commence par le créer.
    effect(() => {
      const e = this.profile.error();
      if (e instanceof ApiError && e.status === 404) this.router.navigateByUrl('/pro/activite', { replaceUrl: true });
    });
  }

  protected pick(id: number) {
    this.picked.set(id);
    // Sur téléphone, le devis est sous la liste.
    if (matchMedia('(max-width: 900px)').matches) setTimeout(() => document.getElementById('devis')?.scrollIntoView({ block: 'start' }), 50);
  }
  protected where(r: OpenRequest) {
    return list(r.district ?? r.city, r.distanceKm !== null && `à ${r.distanceKm.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} km`);
  }
  protected async available(p: Profile, box: HTMLInputElement) {
    const done = await this.action.run(async () => this.profile.set(await this.api.put<Profile>('/me/provider', { ...p, acceptsNewRequests: box.checked })));
    if (!done) box.checked = p.acceptsNewRequests;
  }
}

@Component({
  imports: [Load, MoneyPipe, DayPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <h1>Vos gains</h1>
      <app-load [of]="wallet" />
      @if (wallet.hasValue()) {
        @let w = wallet.value();
        <div class="split">
          <div class="panel inkbox">
            <p>Disponible au retrait</p>
            <p class="sum">{{ w.balance | money }}</p>
            @if (w.balance) {
              <form class="row" (submit)="$event.preventDefault(); withdraw(field.value, w)">
                <label class="field"
                  >Montant à retirer, en FCFA<input #field inputmode="numeric" required maxlength="12" style="color: var(--ink)" [value]="w.balance"
                /></label>
                <button type="submit" style="align-self: flex-end">Retirer sur mobile money</button>
              </form>
            } @else {
              <p class="muted">Vos paiements par mobile money arriveront ici.</p>
            }
            @if (error(); as e) {
              <p class="error" role="alert">{{ e }}</p>
            }
          </div>
          <div class="panel">
            <div class="price">
              <span>Commission due sur les espèces</span><strong>{{ w.commissionDue | money }}</strong>
            </div>
            <p class="muted">Elle sera retenue sur votre prochain paiement mobile money.</p>
          </div>
        </div>
        <h2>Dernières opérations</h2>
        @if (!w.operations.length) {
          <p class="panel">Vos paiements et retraits apparaîtront ici.</p>
        } @else {
          <div class="table">
            <table>
              <thead>
                <tr>
                  <th scope="col">Opération</th>
                  <th scope="col">Date</th>
                  <th scope="col">Moyen</th>
                  <th scope="col">État</th>
                  <th scope="col" class="num">Montant</th>
                  <th scope="col" class="num">Commission</th>
                  <th scope="col" class="num">Pour vous</th>
                </tr>
              </thead>
              <tbody>
                @for (o of w.operations; track $index) {
                  @let out = o.kind === 'WITHDRAWAL';
                  <tr>
                    <th scope="row">{{ o.label }}</th>
                    <td class="nowrap">{{ o.date | day }}</td>
                    <td class="nowrap">{{ out ? 'Mobile money' : methods[o.method] }}</td>
                    <td>{{ state(o.status) }}</td>
                    <td class="num">{{ out ? '' : (o.amount | money) }}</td>
                    <td class="num">{{ out ? '' : (o.commission | money) }}</td>
                    <td class="num">
                      <strong>{{ out ? '− ' + (o.amount | money) : (o.net | money) }}</strong>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      }
    </div>
  `,
})
export class EarningsPage {
  private readonly api = inject(Api);
  private readonly dialogs = inject(Dialogs);
  private readonly toast = inject(Toast);
  protected readonly methods = METHODS;
  protected readonly error = signal<string | null>(null);
  protected readonly wallet = resource({ loader: () => this.api.get<Wallet>('/me/provider/wallet') });

  protected state(s: string) {
    return s === 'PENDING' || s === 'REQUESTED' ? 'En attente' : s === 'REJECTED' ? 'Refusé, montant rendu' : 'Terminé';
  }
  protected withdraw(value: string, w: Wallet) {
    const n = amount(value);
    this.error.set(n === null || n < 1 || n > w.balance ? `Vous pouvez retirer jusqu’à ${money(w.balance)}.` : null);
    if (this.error()) return;
    this.dialogs.ask({
      title: `Retirer ${money(n!)}\u00a0?`,
      body: `L’argent sera envoyé au ${this.api.me()!.phone}, après vérification par notre équipe.`,
      action: 'Retirer',
      run: async () => {
        await this.api.post('/me/provider/withdrawals', { amount: n });
        this.toast.show('Retrait demandé.');
        this.wallet.reload();
      },
    });
  }
}
