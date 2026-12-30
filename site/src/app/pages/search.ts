import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, resource, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Api, ApiError, Category, Mode, Package, Provider, ProviderCard, Slot } from '../api';
import {
  Action,
  addDays,
  atNiamey,
  Avatar,
  Choice,
  Choices,
  day,
  DayPipe,
  hour,
  Icon,
  list,
  Load,
  MoneyPipe,
  Rating,
  text,
  today,
  Toast,
  weekday,
} from '../ui';

const DAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

@Component({
  imports: [RouterLink, Load, Avatar, Rating, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div>
        <h1>{{ trade()?.name ?? (q() ? 'Résultats pour « ' + q() + ' »' : 'Trouver un artisan') }}</h1>
        <p class="muted">{{ trade()?.description ?? 'Prestataires vérifiés, à Niamey et autour.' }}</p>
      </div>
      <form class="row" role="search" (submit)="$event.preventDefault(); go(null, field.value)">
        <input
          #field
          type="search"
          maxlength="100"
          aria-label="Nom du prestataire ou activité"
          placeholder="Un nom ou une activité"
          style="max-width: 360px"
          [value]="q() ?? ''"
        />
        <button type="submit" class="soft">Chercher</button>
      </form>
      <div class="filters">
        <fieldset>
          <legend>Métier</legend>
          <div class="choices">
            <button type="button" [attr.aria-pressed]="!metier()" (click)="go(null, null)">Tous</button>
            @if (categories.hasValue()) {
              @for (c of categories.value(); track c.code) {
                <button type="button" [attr.aria-pressed]="metier() === c.code" (click)="go(c.code, null)">{{ c.name }}</button>
              }
            }
          </div>
        </fieldset>
        <fieldset>
          <legend>Filtres</legend>
          <div class="choices">
            <button type="button" [attr.aria-pressed]="free()" (click)="free.set(!free())">Libre aujourd’hui</button>
            <button type="button" [attr.aria-pressed]="rated()" (click)="rated.set(!rated())">Note de 4,5 et plus</button>
            @if (located()) {
              <button type="button" [attr.aria-pressed]="near()" (click)="near.set(!near())">Moins de 2 km</button>
            }
          </div>
        </fieldset>
      </div>
      <div class="split">
        <div class="stack">
          <app-load [of]="results" />
          @if (results.hasValue()) {
            @for (p of results.value(); track p.id) {
              <a class="panel person-row" [routerLink]="['/prestataires', p.id]">
                <div class="person">
                  <app-avatar [name]="p.firstName + ' ' + p.lastName" [file]="p.avatarFileId" [size]="60" />
                  <div>
                    <h2>{{ p.firstName }} {{ p.lastName }}</h2>
                    <p>{{ p.headline }}</p>
                    <p class="row">
                      <app-rating [value]="p.averageRating" [count]="p.reviewsCount" />
                      <span class="ok"><app-icon name="check" size="16" /> Vérifié</span>
                      <span class="muted">{{ where(p) }}</span>
                    </p>
                  </div>
                </div>
              </a>
            } @empty {
              <div class="panel">
                <h2>Personne ne correspond</h2>
                <p>{{ free() || rated() || near() ? 'Retirez un filtre pour élargir la recherche.' : 'Essayez un autre métier ou un autre nom.' }}</p>
              </div>
            }
          }
        </div>
        <aside class="panel sticky" [style.display]="api.isPro() ? 'none' : null">
          <h2>Comparez plusieurs devis</h2>
          @if (trade(); as c) {
            <p>Décrivez votre besoin une seule fois. Les prestataires de votre zone vous répondent avec leur prix.</p>
            <a class="button" [routerLink]="['/demander', c.code]">Demander des devis</a>
            <p class="muted">C’est gratuit et sans engagement.</p>
          } @else {
            <p>Choisissez d’abord un métier, puis décrivez votre besoin.</p>
          }
        </aside>
      </div>
    </div>
  `,
})
export class SearchPage {
  readonly metier = input<string>();
  readonly q = input<string>();
  protected readonly api = inject(Api);
  private readonly router = inject(Router);
  protected readonly free = signal(false);
  protected readonly rated = signal(false);
  protected readonly near = signal(false);
  protected readonly located = computed(() => this.api.me()?.latitude != null);
  protected readonly categories = resource({ loader: () => this.api.get<Category[]>('/categories') });
  protected readonly trade = computed(() => (this.categories.hasValue() ? this.categories.value().find((c) => c.code === this.metier()) : undefined));
  protected readonly results = resource({
    params: () => {
      const me = this.api.ready() ? this.api.me() : null;
      return {
        category: this.metier() ?? null,
        q: this.q() ?? null,
        lat: me?.latitude ?? null,
        lng: me?.longitude ?? null,
        maxKm: this.near() ? 2 : null,
        minRating: this.rated() ? 4.5 : null,
        availableToday: this.free(),
      };
    },
    loader: ({ params }) => this.api.get<ProviderCard[]>('/providers', params),
  });

  protected go(metier: string | null, q: string | null) {
    this.router.navigate(['/recherche'], { queryParams: { metier, q: q?.trim() || null } });
  }
  protected where(p: ProviderCard) {
    const km = p.distanceKm === null ? p.district : `à ${p.distanceKm.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} km`;
    return list(km, p.availableToday && 'libre aujourd’hui');
  }
}

@Component({
  imports: [RouterLink, Load, Avatar, Rating, Icon, MoneyPipe, DayPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <app-load [of]="provider" />
      @if (provider.hasValue()) {
        @let p = provider.value();
        <div class="split">
          <div class="stack" style="gap: 28px">
            <div class="person">
              <app-avatar [name]="p.firstName + ' ' + p.lastName" [file]="p.avatarFileId" [size]="104" />
              <div>
                <h1>{{ p.firstName }} {{ p.lastName }}</h1>
                <p class="muted">{{ list(p.headline, p.district, p.city) }}</p>
                <p class="row">
                  <app-rating [value]="p.averageRating" [count]="p.reviewsCount" />
                  <span class="ok"><app-icon name="check" size="16" /> Identité vérifiée</span>
                  @if (p.experienceYears; as y) {
                    <span>{{ y }} {{ y > 1 ? 'ans' : 'an' }} d’expérience</span>
                  }
                </p>
              </div>
            </div>
            @if (p.bio) {
              <p class="pre">{{ p.bio }}</p>
            }
            @if (p.portfolio.length) {
              <section class="stack">
                <h2>Ses réalisations</h2>
                <div class="works">
                  @for (w of p.portfolio; track w.id) {
                    <figure>
                      <img [src]="'/api/v1/files/' + w.fileId" [alt]="w.caption || 'Réalisation'" loading="lazy" />
                      <figcaption class="muted">{{ w.caption }}</figcaption>
                    </figure>
                  }
                </div>
              </section>
            }
            <section class="stack">
              <h2>Avis récents</h2>
              <div class="grid">
                @for (r of p.reviews; track $index) {
                  <div>
                    <app-rating [value]="r.rating" [count]="0" [single]="true" />
                    @if (r.comment) {
                      <p>« {{ r.comment }} »</p>
                    }
                    <p class="muted">{{ r.firstName }}, {{ r.createdAt | day }}</p>
                  </div>
                } @empty {
                  <p class="muted">Pas encore d’avis.</p>
                }
              </div>
            </section>
          </div>
          <aside class="panel sticky">
            @if (p.packages.length) {
              <h2>Ses forfaits</h2>
              @for (k of p.packages; track k.id) {
                <div class="price">
                  <span>{{ k.name }}</span><strong>{{ k.price | money }}</strong>
                </div>
              }
            } @else {
              <h2>Un prix sur mesure</h2>
              <p>{{ p.firstName }} travaille sur devis.</p>
            }
            @if (!api.isPro()) {
              @if (p.packages.length) {
                <a class="button" [routerLink]="['/reserver', p.id]">Réserver un forfait</a>
              }
              @for (c of p.categories; track c) {
                <a class="button soft" [routerLink]="['/demander', c]">Demander des devis{{ p.categories.length > 1 ? ' (' + name(c) + ')' : '' }}</a>
              }
              <p class="muted">Votre demande de devis part à tous les prestataires de la zone, {{ p.firstName }} compris.</p>
            }
            @if (hours(); as h) {
              <p class="muted">{{ h }}</p>
            }
          </aside>
        </div>
      }
    </div>
  `,
  styles: `
    .works {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
      gap: 14px;
    }
    figure {
      margin: 0;
    }
    .works img {
      display: block;
      width: 100%;
      aspect-ratio: 3 / 2;
      object-fit: cover;
      border-radius: 10px;
      background: var(--line);
    }
  `,
})
export class ProviderPage {
  readonly id = input.required<string>();
  protected readonly api = inject(Api);
  protected readonly list = list;
  protected readonly provider = resource({ params: () => this.id(), loader: ({ params }) => this.api.get<Provider>(`/providers/${params}`) });
  private readonly categories = resource({ loader: () => this.api.get<Category[]>('/categories') });
  protected readonly hours = computed(() => (this.provider.hasValue() ? openingHours(this.provider.value().availability) : null));
  protected name(code: string) {
    return (
      (this.categories.hasValue() &&
        this.categories
          .value()
          .find((c) => c.code === code)
          ?.name.toLowerCase()) ||
      code
    );
  }
}

/** « Disponible du lundi au samedi, de 8 h à 18 h. », ou le détail quand les jours diffèrent. */
export function openingHours(slots: Slot[]): string | null {
  if (!slots.length) return null;
  const h = (t: string) => t.slice(0, 5).replace(/^0/, '').replace(/:00$/, ' h').replace(':', ' h ');
  const span = (s: Slot) => `de ${h(s.startTime)} à ${h(s.endTime)}`;
  const days = slots.map((s) => s.weekday);
  const same = slots.every((s, i) => span(s) === span(slots[0]) && s.weekday === days[0] + i);
  if (same && slots.length > 1) return `Disponible du ${DAYS[days[0] - 1]} au ${DAYS[days.at(-1)! - 1]}, ${span(slots[0])}.`;
  return `Disponible ${slots.map((s) => `le ${DAYS[s.weekday - 1]} ${span(s)}`).join(', ')}.`;
}

/** Débuts possibles d'un forfait : toutes les heures, dans les horaires du prestataire et dans le futur. */
export function startsFor(key: string, slots: Slot[], minutes: number, now = new Date()): Date[] {
  const read = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const out: Date[] = [];
  for (const s of slots.filter((s) => s.weekday === weekday(key))) {
    for (let m = read(s.startTime); m + minutes <= read(s.endTime); m += 60) if (atNiamey(key, m) > now) out.push(atNiamey(key, m));
  }
  return out;
}

@Component({
  imports: [Load, Choices, Icon, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <app-load [of]="provider" />
      @if (provider.hasValue()) {
        @let p = provider.value();
        <h1>Réserver {{ p.firstName }} {{ p.lastName }}</h1>
        @if (!pack()) {
          <p class="panel">{{ p.firstName }} ne propose pas de forfait pour le moment.</p>
        } @else {
          <form class="split" (submit)="$event.preventDefault(); book($event)">
            <div class="stack" style="gap: 24px">
              <fieldset>
                <legend>Quelle prestation ?</legend>
                <div class="stack">
                  @for (k of p.packages; track k.id) {
                    <button type="button" class="card" [attr.aria-pressed]="k.id === pack()!.id" (click)="pack.set(k)">
                      <span>{{ k.name }}</span><strong>{{ k.price | money }}</strong>
                    </button>
                  }
                </div>
              </fieldset>
              @if (!days().length) {
                <p class="notice">Aucun créneau dans les deux prochaines semaines.</p>
              } @else {
                <app-choices label="Quel jour ?" [options]="days()" [(value)]="date" />
                @if (hours().length) {
                  <app-choices label="À quelle heure ?" [options]="hours()" [(value)]="start" />
                }
                <app-choices label="Où ?" [options]="modes" [(value)]="mode" />
                @if (mode() === 'AT_HOME') {
                  <div class="two">
                    <label class="field"
                      >Adresse<input name="address" required maxlength="300" placeholder="Rue, repère" [value]="me()?.address ?? ''"
                    /></label>
                    <label class="field">Quartier<input name="district" maxlength="100" [value]="me()?.district ?? ''" /></label>
                  </div>
                }
              }
            </div>
            <aside class="panel sticky">
              <h2>Votre réservation</h2>
              <p class="line"><app-icon name="tools" /> {{ pack()!.name }}</p>
              <p class="line"><app-icon name="clock" /> {{ when() }}</p>
              <p class="line"><app-icon name="place" /> {{ mode() === 'AT_HOME' ? 'Chez vous' : 'À l’atelier' }}</p>
              <p class="sum">{{ pack()!.price | money }}</p>
              @if (action.error(); as e) {
                <p class="error" role="alert">{{ e }}</p>
              }
              <button type="submit" [disabled]="action.busy() || !days().length">Réserver</button>
              <p class="muted">Vous payez à la fin, par mobile money ou en espèces.</p>
            </aside>
          </form>
        }
      }
    </div>
  `,
})
export class ReservePage {
  readonly id = input.required<string>();
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly toast = inject(Toast);
  protected readonly me = this.api.me;
  protected readonly action = new Action();
  protected readonly modes: Choice<Mode>[] = [
    { value: 'AT_HOME', label: 'Chez moi' },
    { value: 'AT_WORKSHOP', label: 'À l’atelier' },
  ];
  protected readonly provider = resource({ params: () => this.id(), loader: ({ params }) => this.api.get<Provider>(`/providers/${params}`) });
  private readonly data = computed(() => (this.provider.hasValue() ? this.provider.value() : null));
  protected readonly pack = linkedSignal<Package | null>(() => this.data()?.packages[0] ?? null);
  protected readonly mode = signal<Mode | null>('AT_HOME');
  private starts(key: string) {
    return startsFor(key, this.data()?.availability ?? [], this.pack()?.durationMinutes ?? 0);
  }
  protected readonly days = computed(() =>
    Array.from({ length: 14 }, (_, i) => addDays(today(), i))
      .filter((d) => this.starts(d).length)
      .map((d) => ({ value: d, label: dayName(d) })),
  );
  protected readonly date = linkedSignal<Choice<string>[], string | null>({
    source: this.days,
    computation: (days, before) => days.find((d) => d.value === before?.value)?.value ?? null,
  });
  protected readonly hours = computed(() => (this.date() ? this.starts(this.date()!).map((d) => ({ value: d.toISOString(), label: hour(d) })) : []));
  protected readonly start = linkedSignal<Choice<string>[], string | null>({ source: this.hours, computation: () => null });
  protected readonly when = computed(() => (this.start() ? `${dayName(this.date()!)} à ${hour(this.start()!)}` : 'Choisissez un jour et une heure'));

  protected book(e: Event) {
    const form = new FormData(e.target as HTMLFormElement);
    return this.action.run(async () => {
      if (!this.start()) throw new ApiError('Choisissez un jour et une heure.');
      const b = await this.api.post<{ id: number }>('/bookings', {
        packageId: this.pack()!.id,
        start: this.start(),
        serviceMode: this.mode(),
        address: text(form.get('address')) || null,
        district: text(form.get('district')) || null,
      });
      this.toast.show('C’est réservé.');
      this.router.navigate(['/missions', b.id]);
    });
  }
}

const long = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
function dayName(key: string) {
  const near = day(key);
  return near === 'Aujourd’hui' || near === 'Demain' ? near : long.format(new Date(key)).replace(/^./, (c) => c.toUpperCase());
}
