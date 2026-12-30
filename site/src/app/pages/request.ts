import { ChangeDetectionStrategy, Component, computed, inject, input, resource, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Api, ApiError, Category, Field, Mode, MyRequest, Quote } from '../api';
import {
  Action,
  amount,
  Avatar,
  Choice,
  Choices,
  DayField,
  DayPipe,
  Dialogs,
  Icon,
  Load,
  MomentPipe,
  money,
  MoneyPipe,
  PhotosField,
  Position,
  PositionField,
  Rating,
  Steps,
  text,
  Toast,
} from '../ui';

const EXAMPLES: Record<string, string> = { NOUNOU: 'Garde le mercredi', MENUISIER: 'Table et six chaises', MECANICIEN: 'Freins, Toyota Corolla' };
const YES_NO: Choice<string>[] = [
  { value: 'true', label: 'Oui' },
  { value: 'false', label: 'Non' },
];

@Component({
  imports: [Load, Choices, DayField, PhotosField, PositionField, Steps],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-steps [at]="1" />
    <div class="page">
      <app-load [of]="categories" />
      @if (category(); as c) {
        <h1>Demander des devis, {{ c.name.toLowerCase() }}</h1>
        <form class="split" (submit)="$event.preventDefault(); publish($event, c)">
          <div class="stack" style="gap: 20px">
            <label class="field">Votre besoin en quelques mots<input name="title" required maxlength="200" [placeholder]="examples[c.code] ?? ''" /></label>
            <label class="field">Expliquez<textarea name="description" required rows="4" maxlength="4000"></textarea></label>
            <div class="two">
              @for (f of c.fields; track f.id) {
                @let label = f.required ? f.label : f.label + ' (facultatif)';
                @if (options(f); as o) {
                  <app-choices [label]="label" [options]="o" [value]="picks()[f.id] ?? null" (valueChange)="pick(f.id, $event)" />
                } @else {
                  <label class="field"
                    >{{ label
                    }}<input
                      [name]="'f' + f.id"
                      [type]="f.type === 'DATE' ? 'date' : 'text'"
                      [attr.inputmode]="f.type === 'NUMBER' ? 'decimal' : null"
                      [attr.pattern]="f.type === 'NUMBER' ? '[0-9]+([.,][0-9]+)?' : null"
                      [title]="f.type === 'NUMBER' ? 'Un nombre' : ''"
                      [required]="f.required"
                      maxlength="500"
                  /></label>
                }
              }
            </div>
            <div class="two">
              <app-choices label="Où ?" [options]="modes()" [(value)]="mode" />
              <app-day label="Pour quand ? (facultatif)" [(value)]="date" />
            </div>
            <div class="two">
              <label class="field">Quartier<input name="district" required maxlength="100" [value]="me()?.district ?? ''" /></label>
              <label class="field">Ville<input name="city" required maxlength="100" [value]="me()?.city ?? 'Niamey'" /></label>
              @if (mode() === 'AT_HOME') {
                <label class="field">Adresse<input name="address" required maxlength="300" placeholder="Rue, repère" [value]="me()?.address ?? ''" /></label>
              }
            </div>
            <app-position [(value)]="position" />
            <div class="two">
              <label class="field">Budget minimum, en FCFA (facultatif)<input name="min" inputmode="numeric" maxlength="12" /></label>
              <label class="field">Budget maximum, en FCFA (facultatif)<input name="max" inputmode="numeric" maxlength="12" /></label>
            </div>
            <fieldset>
              <legend>Photos (facultatif)</legend>
              <app-photos [(photos)]="photos" />
            </fieldset>
            @if (action.error(); as e) {
              <p class="error" role="alert">{{ e }}</p>
            }
            <div class="row end">
              <button type="submit" [disabled]="action.busy()">{{ action.busy() ? 'Envoi en cours…' : 'Publier la demande' }}</button>
            </div>
          </div>
          <aside class="panel sticky">
            <h2>Ce qui se passe ensuite</h2>
            <p>Les prestataires vérifiés de votre zone reçoivent votre demande.</p>
            <p>Leurs devis arrivent dans « Mes devis ». Vous choisissez, ou non.</p>
            <p>Votre adresse exacte est donnée seulement au prestataire que vous choisissez.</p>
          </aside>
        </form>
      } @else if (categories.hasValue()) {
        <p class="panel">Ce métier n’est pas ouvert pour le moment.</p>
      }
    </div>
  `,
})
export class RequestPage {
  readonly code = input.required<string>();
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly toast = inject(Toast);
  protected readonly me = this.api.me;
  protected readonly examples = EXAMPLES;
  protected readonly action = new Action();
  protected readonly categories = resource({ loader: () => this.api.get<Category[]>('/categories') });
  protected readonly category = computed(() => (this.categories.hasValue() ? this.categories.value().find((c) => c.code === this.code()) : undefined));
  protected readonly modes = computed<Choice<Mode>[]>(() => [
    { value: 'AT_HOME', label: 'Chez moi' },
    { value: 'AT_WORKSHOP', label: this.code() === 'NOUNOU' ? 'Chez la nounou' : 'À l’atelier' },
  ]);
  protected readonly mode = signal<Mode | null>('AT_HOME');
  protected readonly date = signal<string | null>(null);
  protected readonly photos = signal<Blob[]>([]);
  protected readonly picks = signal<Record<number, string>>({});
  protected readonly position = signal<Position>({ latitude: this.me()?.latitude ?? null, longitude: this.me()?.longitude ?? null });

  protected options(f: Field): Choice<string>[] | null {
    return f.type === 'BOOLEAN' ? YES_NO : f.type === 'SELECT' ? (f.options ?? []).map((o) => ({ value: o, label: o })) : null;
  }
  protected pick(id: number, value: string | null) {
    this.picks.update((p) => ({ ...p, [id]: value! }));
  }

  protected publish(e: Event, c: Category) {
    const form = new FormData(e.target as HTMLFormElement);
    return this.action.run(async () => {
      const fields: Record<string, string> = {};
      for (const f of c.fields) {
        const v = this.options(f) ? (this.picks()[f.id] ?? '') : text(form.get(`f${f.id}`));
        if (v) fields[f.id] = f.type === 'NUMBER' ? v.replace(',', '.') : v;
        else if (f.required) throw new ApiError(`À compléter : ${f.label}.`);
      }
      const [min, max] = ['min', 'max'].map((k) => {
        const n = amount(form.get(k));
        if (n === null && text(form.get(k))) throw new ApiError('Écrivez le budget en chiffres, par exemple 20 000.');
        return n;
      });
      if (min !== null && max !== null && max < min) throw new ApiError('Le budget maximum doit dépasser le minimum.');
      const { id } = await this.api.post<{ id: number }>('/requests', {
        category: c.code,
        title: text(form.get('title')),
        description: text(form.get('description')),
        serviceMode: this.mode(),
        address: text(form.get('address')) || null,
        district: text(form.get('district')),
        city: text(form.get('city')),
        ...this.position(),
        budgetMin: min,
        budgetMax: max,
        desiredDate: this.date(),
        fields,
      });
      // La demande est déjà publiée : une photo qui échoue ne doit pas la faire publier deux fois.
      const sent = await sendPhotos(this.api, `/requests/${id}/photos`, this.photos());
      this.toast.show(sent ? 'Demande publiée.' : 'Demande publiée, mais des photos n’ont pas pu être envoyées.');
      this.router.navigate(['/demandes', id]);
    });
  }
}

/** Faux si au moins une photo n'est pas partie. */
export async function sendPhotos(api: Api, path: string, photos: Blob[]): Promise<boolean> {
  let ok = true;
  for (const p of photos) await api.upload(path, p).catch(() => (ok = false));
  return ok;
}

@Component({
  imports: [RouterLink, Load, DayPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="row between">
        <h1>Vos demandes de devis</h1>
        <a class="button soft" routerLink="/recherche">Nouvelle demande</a>
      </div>
      <app-load [of]="requests" />
      @if (requests.hasValue()) {
        <div class="grid">
          @for (r of requests.value(); track r.id) {
            <a class="panel" [routerLink]="['/demandes', r.id]">
              <h2>{{ r.title }}</h2>
              <p [class]="r.status === 'QUOTED' ? 'state' : 'muted'">{{ state(r) }}</p>
              <p class="muted">Publiée : {{ r.createdAt | day }}</p>
            </a>
          } @empty {
            <div class="panel">
              <p>Vous n’avez pas encore demandé de devis. Choisissez un métier pour commencer.</p>
              <a class="button" routerLink="/recherche">Trouver un artisan</a>
            </div>
          }
        </div>
      }
    </div>
  `,
})
export class RequestsPage {
  private readonly api = inject(Api);
  protected readonly requests = resource({ loader: () => this.api.get<MyRequest[]>('/requests') });
  protected state(r: MyRequest) {
    if (r.status === 'QUOTED') return `${r.quotesCount} devis à comparer`;
    return { PUBLISHED: 'En attente de devis', CONFIRMED: 'Prestataire choisi', COMPLETED: 'Terminée', CANCELLED: 'Annulée' }[r.status];
  }
}

@Component({
  imports: [RouterLink, Load, Choices, Avatar, Rating, Icon, MoneyPipe, MomentPipe, Steps],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (request()?.status !== 'CANCELLED') {
      <app-steps [at]="request()?.status === 'CONFIRMED' ? 3 : request()?.status === 'COMPLETED' ? 4 : 2" />
    }
    <div class="page">
      <app-load [of]="data" />
      @if (request(); as r) {
        <div class="row between">
          <div>
            <h1>
              {{
                r.status === 'CANCELLED'
                  ? 'Demande annulée'
                  : quotes().length === 0
                    ? 'En attente de devis'
                    : quotes().length + ' devis ' + (quotes().length > 1 ? 'reçus' : 'reçu')
              }}
            </h1>
            <p class="muted">{{ r.title }}</p>
          </div>
          @if (quotes().length > 1) {
            <app-choices label="Classer par" [options]="sorts" [(value)]="sort" />
          }
        </div>
        @if (action.error(); as e) {
          <p class="error" role="alert">{{ e }}</p>
        }
        @if (!quotes().length && open()) {
          <div class="panel">
            <p>Votre demande est visible par les prestataires de votre zone. Leurs devis apparaîtront ici.</p>
            <div><button type="button" class="soft" (click)="data.reload()">Actualiser</button></div>
          </div>
        }
        <div class="grid">
          @for (q of sorted(); track q.id) {
            <article class="panel">
              <div class="person">
                <app-avatar [name]="q.firstName + ' ' + q.lastName" />
                <div>
                  <h2>
                    <a [routerLink]="['/prestataires', q.providerId]">{{ q.firstName }} {{ q.lastName }}</a>
                  </h2>
                  <span class="ok"><app-icon name="check" size="16" /> Vérifié</span>
                </div>
              </div>
              <p class="sum">{{ q.amount | money }}</p>
              <dl class="facts">
                <dt>Avis</dt>
                <dd><app-rating [value]="q.averageRating" [count]="q.reviewsCount" /></dd>
                <dt>Disponible</dt>
                <dd>{{ q.availableAt ? (q.availableAt | moment) : 'Date à convenir' }}</dd>
                @if (q.experienceYears; as y) {
                  <dt>Expérience</dt>
                  <dd>{{ y }} {{ y > 1 ? 'ans' : 'an' }}</dd>
                }
              </dl>
              @if (q.message) {
                <p class="pre">« {{ q.message }} »</p>
              }
              @if (q.status === 'ACCEPTED') {
                <p class="ok"><app-icon name="check" /> Devis accepté</p>
                <a class="button soft" routerLink="/missions">Voir mes missions</a>
              } @else if (q.status === 'REJECTED' || !open()) {
                <p class="muted">Non retenu</p>
              } @else {
                <button type="button" style="margin-top: auto" [attr.aria-label]="'Accepter le devis de ' + q.firstName" (click)="accept(q)">
                  Accepter ce devis
                </button>
              }
            </article>
          }
        </div>
        @if (open()) {
          <div><button type="button" class="outline" (click)="cancel()">Annuler la demande</button></div>
        }
      }
    </div>
  `,
})
export class QuotesPage {
  readonly id = input.required<string>();
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly dialogs = inject(Dialogs);
  private readonly toast = inject(Toast);
  protected readonly action = new Action();
  protected readonly sorts = ['Prix', 'Note', 'Délai'].map((s) => ({ value: s, label: s }));
  protected readonly sort = signal<string | null>('Prix');
  protected readonly data = resource({
    params: () => this.id(),
    loader: async ({ params }) => {
      const [requests, quotes] = await Promise.all([this.api.get<MyRequest[]>('/requests'), this.api.get<Quote[]>(`/requests/${params}/quotes`)]);
      const request = requests.find((r) => String(r.id) === params);
      if (!request) throw new ApiError('Demande introuvable.', 404);
      return { request, quotes };
    },
  });
  protected readonly request = computed(() => (this.data.hasValue() ? this.data.value().request : null));
  protected readonly quotes = computed(() => (this.data.hasValue() ? this.data.value().quotes : []));
  protected readonly open = computed(() => ['PUBLISHED', 'QUOTED'].includes(this.request()?.status ?? ''));
  protected readonly sorted = computed(() => {
    const far = '9999';
    const by = this.sort();
    return [...this.quotes()].sort((a, b) =>
      by === 'Note' ? b.averageRating - a.averageRating : by === 'Délai' ? (a.availableAt ?? far).localeCompare(b.availableAt ?? far) : a.amount - b.amount,
    );
  });

  protected accept(q: Quote) {
    this.dialogs.ask({
      title: `Accepter le devis de ${q.firstName}\u00a0?`,
      body: `${money(q.amount)}, à payer une fois le travail terminé. Les autres devis seront refusés.`,
      action: 'Accepter',
      run: async () => {
        const b = await this.api.post<{ id: number }>(`/quotes/${q.id}/accept`);
        this.toast.show(`Devis accepté. Nous prévenons ${q.firstName}.`);
        this.router.navigate(['/missions', b.id]);
      },
    });
  }
  protected cancel() {
    this.dialogs.ask({
      title: 'Annuler cette demande\u00a0?',
      action: 'Annuler la demande',
      danger: true,
      run: async () => {
        await this.api.post(`/requests/${this.id()}/cancel`);
        this.router.navigate(['/demandes']);
      },
    });
  }
}
