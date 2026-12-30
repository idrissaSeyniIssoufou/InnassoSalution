import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, resource, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Api, ApiError, Category, Package, Profile, ProviderDocument, Slot, User, Work } from '../api';
import { Action, amount, Avatar, Choices, Dialogs, Icon, Load, MoneyPipe, Position, PositionField, shrink, text, Toast } from '../ui';
import { Verification } from './pro';

const DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const duration = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ''}`);

interface Opening {
  open: boolean;
  start: string;
  end: string;
}
/** Une plage par jour. Sans horaires enregistrés, on propose du lundi au samedi. */
export function openings(slots: Slot[]): Opening[] {
  return DAYS.map((_, i) => {
    const own = slots.filter((s) => s.weekday === i + 1);
    const times = (k: 'startTime' | 'endTime') => own.map((s) => s[k].slice(0, 5)).sort();
    return { open: slots.length ? own.length > 0 : i < 6, start: times('startTime')[0] ?? '08:00', end: times('endTime').at(-1) ?? '18:00' };
  });
}

@Component({
  imports: [RouterLink, Load, Avatar, Icon, MoneyPipe, Verification, Choices],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <app-load [of]="profile" />
      @if (profile.hasValue()) {
        @let p = profile.value();
        @let u = api.me()!;
        <div class="row between">
          <div class="person">
            <app-avatar [name]="u.firstName + ' ' + u.lastName" [file]="u.avatarFileId" [size]="92" />
            <div>
              <h1>{{ u.firstName }} {{ u.lastName }}</h1>
              <p>{{ p.headline }}</p>
              @if (p.verificationStatus === 'APPROVED') {
                <p class="ok"><app-icon name="check" size="16" /> Vérifié</p>
              }
            </div>
          </div>
          <div class="row">
            <label class="button soft file"
              >{{ u.avatarFileId ? 'Changer mon portrait' : 'Ajouter mon portrait'
              }}<input type="file" accept="image/jpeg,image/png,image/webp" (change)="portrait($any($event.target))"
            /></label>
            @if (p.verificationStatus === 'APPROVED') {
              <a class="button soft" [routerLink]="['/prestataires', u.id]">Voir comme un client</a>
            }
          </div>
        </div>
        @if (action.error(); as e) {
          <p class="error" role="alert">{{ e }}</p>
        }
        <app-verification [profile]="p" />
        <div class="row">
          <a class="button soft" routerLink="/pro/activite">Modifier mon activité</a>
          <a class="button soft" routerLink="/pro/justificatifs">Mes justificatifs</a>
          <a class="button soft" routerLink="/compte">Mon compte</a>
        </div>
        <div class="split">
          <div class="stack" style="gap: 24px">
            <section class="panel">
              <h2>Vos forfaits</h2>
              <p class="muted">Les clients peuvent les réserver sans demander de devis, pendant vos horaires.</p>
              @for (k of p.packages; track k.id) {
                <div class="price" style="align-items: center">
                  <span
                    ><strong>{{ k.name }}</strong
                    ><br /><span class="muted">{{ duration(k.durationMinutes) }}</span></span
                  >
                  <span class="row" style="flex-wrap: nowrap"
                    ><strong>{{ k.price | money }}</strong
                    ><button type="button" class="plain" [attr.aria-label]="'Retirer le forfait ' + k.name" (click)="removePackage(k)">Retirer</button></span
                  >
                </div>
              }
              @if (adding()) {
                <form class="stack" (submit)="$event.preventDefault(); addPackage($event, p)">
                  <div class="two">
                    <label class="field">Nom<input name="name" required maxlength="150" placeholder="Vidange" /></label>
                    <label class="field">Prix en FCFA<input name="price" inputmode="numeric" required maxlength="12" /></label>
                  </div>
                  <app-choices label="Durée" [options]="durations" [(value)]="minutes" />
                  @if (p.categories.length > 1) {
                    <label class="field"
                      >Métier
                      <select name="category">
                        @for (c of p.categories; track c) {
                          <option [value]="c">{{ tradeName(c) }}</option>
                        }
                      </select>
                    </label>
                  }
                  <div class="row">
                    <button type="submit" [disabled]="action.busy()">Ajouter</button
                    ><button type="button" class="plain" (click)="adding.set(false)">Retour</button>
                  </div>
                </form>
              } @else {
                <button type="button" class="soft" (click)="adding.set(true)"><app-icon name="plus" /> Ajouter un forfait</button>
              }
            </section>
            <section class="stack">
              <h2>Photos de vos travaux</h2>
              <p class="muted">Ces photos sont visibles par tout le monde. {{ p.portfolio.length }} sur 20.</p>
              <div class="photos">
                @for (w of p.portfolio; track w.id) {
                  <div class="photo">
                    <img [src]="'/api/v1/files/' + w.fileId" [alt]="w.caption || 'Réalisation'" />
                    <span class="muted">{{ w.caption }}</span>
                    <button type="button" class="soft" [attr.aria-label]="'Supprimer la photo ' + (w.caption ?? '')" (click)="removeWork(w)">Supprimer</button>
                  </div>
                }
                @if (p.portfolio.length < 20) {
                  <label class="add"
                    ><app-icon name="camera" size="24" /> Ajouter une photo<input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      (change)="addWork($any($event.target))"
                  /></label>
                }
              </div>
            </section>
          </div>
          <form class="panel" (submit)="$event.preventDefault(); saveHours()">
            <h2>Vos horaires</h2>
            <p class="muted">Les clients ne peuvent réserver que pendant ces heures.</p>
            @for (d of week(); track $index; let i = $index) {
              <div class="day">
                <label class="check"
                  ><input type="checkbox" [checked]="d.open" (change)="setDay(i, { open: $any($event.target).checked })" /> {{ days[i] }}</label
                >
                @if (d.open) {
                  <input
                    type="time"
                    required
                    [attr.aria-label]="days[i] + ', ouverture'"
                    [value]="d.start"
                    (change)="setDay(i, { start: $any($event.target).value })"
                  />
                  <input
                    type="time"
                    required
                    [attr.aria-label]="days[i] + ', fermeture'"
                    [value]="d.end"
                    (change)="setDay(i, { end: $any($event.target).value })"
                  />
                } @else {
                  <span class="muted">Fermé</span>
                }
              </div>
            }
            @if (hoursAction.error(); as e) {
              <p class="error" role="alert">{{ e }}</p>
            }
            <button type="submit" [disabled]="hoursAction.busy()">Enregistrer mes horaires</button>
          </form>
        </div>
      }
    </div>
  `,
  styles: `
    .file {
      position: relative;
    }
    .day {
      display: grid;
      grid-template-columns: minmax(100px, 1fr) minmax(0, 126px) minmax(0, 126px);
      gap: 8px;
      align-items: center;
    }
    .day input[type='time'] {
      padding: 8px 6px;
    }
  `,
})
export class ProfilePage {
  protected readonly api = inject(Api);
  private readonly dialogs = inject(Dialogs);
  private readonly toast = inject(Toast);
  protected readonly action = new Action();
  protected readonly hoursAction = new Action();
  protected readonly days = DAYS;
  protected readonly duration = duration;
  protected readonly durations = [30, 60, 120, 240, 480].map((m) => ({ value: m, label: duration(m) }));
  protected readonly minutes = signal<number | null>(60);
  protected readonly adding = signal(false);
  protected readonly profile = resource({ loader: () => this.api.get<Profile>('/me/provider') });
  private readonly categories = resource({ loader: () => this.api.get<Category[]>('/categories') });
  private readonly slots = computed(() => (this.profile.hasValue() ? this.profile.value().availability : []), {
    equal: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });
  // Garde les horaires en cours de saisie quand le reste du profil est rechargé.
  protected readonly week = linkedSignal(() => openings(this.slots()));

  protected tradeName(code: string) {
    return (this.categories.hasValue() && this.categories.value().find((c) => c.code === code)?.name) || code;
  }
  protected setDay(i: number, change: Partial<Opening>) {
    this.week.update((w) => w.map((d, k) => (k === i ? { ...d, ...change } : d)));
  }
  protected saveHours() {
    return this.hoursAction.run(async () => {
      const slots = this.week().flatMap((d, i) => (d.open ? [{ weekday: i + 1, startTime: d.start, endTime: d.end }] : []));
      if (slots.some((s) => s.endTime <= s.startTime)) throw new ApiError('L’heure de fermeture doit suivre l’heure d’ouverture.');
      await this.api.put('/me/provider/availability', { slots });
      this.toast.show('Horaires enregistrés.');
      this.profile.reload();
    });
  }
  protected addPackage(e: Event, p: Profile) {
    const f = new FormData(e.target as HTMLFormElement);
    return this.action.run(async () => {
      const price = amount(f.get('price'));
      if (!price) throw new ApiError('Indiquez un prix en chiffres.');
      await this.api.post('/me/provider/packages', {
        category: f.get('category') ?? p.categories[0],
        name: text(f.get('name')),
        price,
        durationMinutes: this.minutes(),
      });
      this.adding.set(false);
      this.profile.reload();
    });
  }
  protected removePackage(k: Package) {
    this.dialogs.ask({
      title: `Retirer « ${k.name} »\u00a0?`,
      body: 'Les réservations déjà faites sont conservées.',
      action: 'Retirer',
      danger: true,
      run: async () => {
        await this.api.delete(`/me/provider/packages/${k.id}`);
        this.profile.reload();
      },
    });
  }
  protected addWork(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.dialogs.ask({
      title: 'Ajouter cette photo\u00a0?',
      reason: 'Que montre-t-elle\u00a0?',
      action: 'Ajouter',
      run: async (caption) => {
        await this.api.upload('/me/provider/portfolio', await shrink(file), { caption: caption.slice(0, 255) });
        this.profile.reload();
      },
    });
  }
  protected removeWork(w: Work) {
    this.dialogs.ask({
      title: 'Supprimer cette photo\u00a0?',
      action: 'Supprimer',
      danger: true,
      run: async () => {
        await this.api.delete(`/me/provider/portfolio/${w.id}`);
        this.profile.reload();
      },
    });
  }
  protected portrait(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    return this.action.run(async () => {
      await this.api.upload('/me/avatar', await shrink(file, 800), {}, 'PUT');
      this.api.me.set(await this.api.get<User>('/me'));
    });
  }
}

@Component({
  imports: [Load, Choices, PositionField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <app-load [of]="data" />
      @if (data.hasValue()) {
        @let p = data.value().profile;
        @let u = me()!;
        <h1>{{ p ? 'Votre activité' : 'Créez votre profil' }}</h1>
        <form class="split" (submit)="$event.preventDefault(); save($event)">
          <div class="panel">
            <fieldset>
              <legend>Vos métiers (un ou plusieurs)</legend>
              <div class="choices">
                @for (c of data.value().categories; track c.code) {
                  <button type="button" [attr.aria-pressed]="trades().includes(c.code)" (click)="toggle(c.code)">{{ c.name }}</button>
                }
              </div>
            </fieldset>
            <label class="field"
              >Votre activité en une phrase<input
                name="headline"
                required
                maxlength="200"
                placeholder="Freins, moteur et entretien"
                [value]="p?.headline ?? ''"
            /></label>
            <label class="field">Présentez-vous (facultatif)<textarea name="bio" rows="3" maxlength="2000" [value]="p?.bio ?? ''"></textarea></label>
            <div class="two">
              <label class="field">Années d’expérience<input name="years" type="number" min="0" max="80" [value]="p?.experienceYears ?? ''" /></label>
              <label class="field"
                >Tarif horaire en FCFA (facultatif)<input name="rate" inputmode="numeric" maxlength="12" [value]="p?.hourlyRate ?? ''"
              /></label>
              <label class="field">Quartier<input name="district" required maxlength="100" [value]="u.district ?? ''" /></label>
              <label class="field">Ville<input name="city" required maxlength="100" [value]="u.city ?? 'Niamey'" /></label>
            </div>
            <app-position [(value)]="position" />
            <p class="muted">Votre position sert à trouver les demandes proches. Les clients voient seulement la distance.</p>
            <app-choices label="Jusqu’où vous déplacez-vous ?" [options]="radii()" [(value)]="radius" />
            @if (action.error(); as e) {
              <p class="error" role="alert">{{ e }}</p>
            }
            <button type="submit" [disabled]="action.busy()">{{ p ? 'Enregistrer' : 'Continuer' }}</button>
          </div>
          <aside class="panel sticky">
            @if (p) {
              <h2>Ajouter un métier</h2>
              <p>Notre équipe vérifie de nouveau votre profil. Vous ne recevez pas de demandes en attendant.</p>
            } @else {
              <h2>Ce qui se passe ensuite</h2>
              <p>Vous ajoutez vos justificatifs. Seule notre équipe peut les voir, jamais les clients.</p>
              <p>Une fois votre profil validé, vous recevez les demandes de votre zone.</p>
            }
          </aside>
        </form>
      }
    </div>
  `,
})
export class ActivityPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly dialogs = inject(Dialogs);
  private readonly toast = inject(Toast);
  protected readonly me = this.api.me;
  protected readonly action = new Action();
  protected readonly data = resource({
    loader: async () => {
      const [categories, profile] = await Promise.all([
        this.api.get<Category[]>('/categories'),
        this.api.get<Profile>('/me/provider').catch((e) => {
          if (e instanceof ApiError && e.status === 404) return null;
          throw e;
        }),
      ]);
      return { categories, profile };
    },
  });
  private readonly profile = computed(() => (this.data.hasValue() ? this.data.value().profile : null));
  protected readonly trades = linkedSignal<string[]>(() => this.profile()?.categories ?? []);
  protected readonly radius = linkedSignal<number | null>(() => this.profile()?.interventionRadiusKm ?? 10);
  protected readonly radii = computed(() =>
    [...new Set([5, 10, 20, 50, this.profile()?.interventionRadiusKm ?? 10])].sort((a, b) => a - b).map((r) => ({ value: r, label: `${r} km` })),
  );
  protected readonly position = signal<Position>({ latitude: this.me()!.latitude, longitude: this.me()!.longitude });

  protected toggle(code: string) {
    this.trades.update((t) => (t.includes(code) ? t.filter((c) => c !== code) : [...t, code]));
  }

  protected save(e: Event) {
    const f = new FormData(e.target as HTMLFormElement);
    const p = this.profile();
    return this.action.run(async () => {
      if (!this.trades().length) throw new ApiError('Choisissez au moins un métier.');
      const rate = amount(f.get('rate'));
      if (rate === null && text(f.get('rate'))) throw new ApiError('Écrivez le tarif horaire en chiffres.');
      const write = async () => {
        const u = this.me()!;
        this.api.me.set(
          await this.api.put<User>('/me', {
            firstName: u.firstName,
            lastName: u.lastName,
            email: u.email,
            address: u.address,
            district: text(f.get('district')),
            city: text(f.get('city')),
            ...this.position(),
          }),
        );
        await this.api.put('/me/provider', {
          headline: text(f.get('headline')),
          bio: text(f.get('bio')) || null,
          experienceYears: text(f.get('years')) ? Number(f.get('years')) : null,
          hourlyRate: rate,
          interventionZone: p?.interventionZone ?? null,
          interventionRadiusKm: this.radius(),
          acceptsNewRequests: p?.acceptsNewRequests ?? true,
          categories: this.trades(),
        });
        this.toast.show('Profil enregistré.');
        this.router.navigateByUrl(p ? '/pro/profil' : '/pro/justificatifs');
      };
      if (p?.verificationStatus === 'APPROVED' && this.trades().some((t) => !p.categories.includes(t))) {
        this.dialogs.ask({
          title: 'Ajouter un métier\u00a0?',
          body: 'Notre équipe devra vérifier votre profil de nouveau. Vous ne recevrez pas de demandes en attendant.',
          action: 'Continuer',
          run: write,
        });
      } else await write();
    });
  }
}

const DOCUMENTS: Record<string, [string, string]> = {
  ID_CARD: ['Pièce d’identité', 'Passeport, ou carte nationale recto et verso'],
  PROOF_OF_ADDRESS: ['Justificatif de domicile', ''],
  REFERENCE: ['Référence d’une famille', ''],
  DIPLOMA: ['Diplôme', 'Un diplôme ou une attestation suffit'],
  CERTIFICATE: ['Attestation professionnelle', 'Un diplôme ou une attestation suffit'],
};
const NEEDED = { STANDARD: ['ID_CARD'], ENHANCED: ['ID_CARD', 'PROOF_OF_ADDRESS', 'REFERENCE'], PROFESSIONAL: ['ID_CARD', 'DIPLOMA', 'CERTIFICATE'] };

@Component({
  imports: [Load, Icon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page" style="max-width: 860px">
      <h1>Vos justificatifs</h1>
      <p>Envoyez une photo ou un PDF de chaque document. Seule notre équipe peut les voir, jamais les clients.</p>
      <app-load [of]="data" />
      @if (data.hasValue()) {
        @let docs = data.value().docs;
        @if (!docs.length) {
          <label class="check"
            ><input type="checkbox" [checked]="agreed()" (change)="agreed.set($any($event.target).checked)" /> J’accepte que mes documents soient conservés pour
            vérifier mon identité.</label
          >
        }
        @if (action.error(); as e) {
          <p class="error" role="alert">{{ e }}</p>
        }
        @for (t of types(); track t) {
          <section class="panel">
            <div class="row between">
              <div>
                <h2>{{ names[t][0] }}</h2>
                <p class="muted">{{ names[t][1] }}</p>
              </div>
              <label class="button soft file" [class.off]="!consent() || action.busy()"
                >{{ action.busy() ? 'Envoi…' : 'Ajouter'
                }}<input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  [attr.aria-label]="'Ajouter : ' + names[t][0]"
                  [disabled]="!consent() || action.busy()"
                  (change)="add(t, $any($event.target))"
              /></label>
            </div>
            @for (d of docs; track d.id) {
              @if (d.documentType === t) {
                <div class="row between">
                  @if (d.status === 'APPROVED') {
                    <span class="ok"><app-icon name="check" /> Validé</span>
                  } @else {
                    <span [class.reddish]="d.status === 'REJECTED'">{{
                      d.status === 'REJECTED' ? 'Refusé : ' + (d.rejectionReason ?? 'à refaire') : 'Envoyé, à vérifier'
                    }}</span>
                    <button type="button" class="plain" [attr.aria-label]="'Retirer : ' + names[t][0]" [disabled]="action.busy()" (click)="remove(d)">
                      Retirer
                    </button>
                  }
                </div>
              }
            }
          </section>
        }
        <div><a class="button" routerLink="/pro/profil">Compléter mon profil</a></div>
      }
    </div>
  `,
  styles: `
    .file {
      position: relative;
    }
    .off {
      opacity: 0.55;
      cursor: default;
    }
  `,
})
export class DocumentsPage {
  private readonly api = inject(Api);
  protected readonly action = new Action();
  protected readonly names = DOCUMENTS;
  protected readonly agreed = signal(false);
  protected readonly data = resource({
    loader: async () => {
      const [profile, docs] = await Promise.all([this.api.get<Profile>('/me/provider'), this.api.get<ProviderDocument[]>('/me/provider/documents')]);
      return { profile, docs };
    },
  });
  /** L'accord est déjà enregistré dès le premier envoi. */
  protected readonly consent = computed(() => this.agreed() || (this.data.hasValue() && this.data.value().docs.length > 0));
  protected readonly types = computed(() =>
    this.data.hasValue() ? [...new Set([...NEEDED[this.data.value().profile.verificationLevel], ...this.data.value().docs.map((d) => d.documentType)])] : [],
  );

  protected add(type: string, input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    return this.action.run(async () => {
      await this.api.upload('/me/provider/documents', await shrink(file, 2400), { type, consent: 'true' });
      this.data.reload();
    });
  }
  protected remove(d: ProviderDocument) {
    return this.action.run(async () => {
      await this.api.delete(`/me/provider/documents/${d.id}`);
      this.data.reload();
    });
  }
}
