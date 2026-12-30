import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injectable,
  input,
  model,
  numberAttribute,
  Pipe,
  PipeTransform,
  resource,
  Resource,
  ResourceRef,
  signal,
  viewChild,
} from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { Api, ApiError, message } from './api';

const ZONE = 'Africa/Niamey';
const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
const dayKey = new Intl.DateTimeFormat('fr-CA', { timeZone: ZONE });
const dayMonth = new Intl.DateTimeFormat('fr-FR', { timeZone: ZONE, day: 'numeric', month: 'long' });
const dayMonthYear = new Intl.DateTimeFormat('fr-FR', { timeZone: ZONE, day: 'numeric', month: 'long', year: 'numeric' });
const time = new Intl.DateTimeFormat('fr-FR', { timeZone: ZONE, hour: 'numeric', minute: '2-digit', hourCycle: 'h23' });

export const money = (n: number) => `${number.format(n)}\u00a0FCFA`;

/** Jour à Niamey : « Aujourd’hui », « Hier », « 12 novembre ». */
export function day(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const days = Math.round((Date.parse(dayKey.format(now)) - Date.parse(dayKey.format(d))) / 86_400_000);
  if (days === 0) return 'Aujourd’hui';
  if (days === 1) return 'Hier';
  if (days === -1) return 'Demain';
  return dayKey.format(d).slice(0, 4) === dayKey.format(now).slice(0, 4) ? dayMonth.format(d) : dayMonthYear.format(d);
}
export const moment = (iso: string, now = new Date()) => `${day(iso, now)} à ${hour(iso)}`;

@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  transform = (n: number) => money(n);
}
/** Note moyenne, à une décimale. */
export const rating = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
@Pipe({ name: 'num' })
export class NumPipe implements PipeTransform {
  transform = (n: number) => number.format(n);
}
@Pipe({ name: 'day' })
export class DayPipe implements PipeTransform {
  transform = (iso: string) => day(iso);
}
@Pipe({ name: 'moment' })
export class MomentPipe implements PipeTransform {
  transform = (iso: string) => moment(iso);
}

/** Jour civil à Niamey, « 2026-11-12 ». */
export const today = (now = new Date()) => dayKey.format(now);
export const addDays = (key: string, n: number) => new Date(Date.parse(key) + n * 86_400_000).toISOString().slice(0, 10);
/** 1 = lundi. */
export const weekday = (key: string) => new Date(key).getUTCDay() || 7;
/** Instant correspondant à une heure lue sur une montre à Niamey (UTC+1 toute l'année). */
export const atNiamey = (key: string, minutes: number) => new Date(Date.parse(key) + (minutes - 60) * 60_000);
export const hour = (iso: string | Date) => time.format(new Date(iso)).replace(/:00$/, '\u00a0h').replace(':', '\u00a0h\u00a0');

/** Montant tapé à la main : « 20 000 » devient 20000. */
export function amount(text: FormDataEntryValue | null): number | null {
  const digits = String(text ?? '').replace(/[\s.]/g, '');
  return /^\d{1,9}$/.test(digits) ? Number(digits) : null;
}
export const text = (v: FormDataEntryValue | null) => String(v ?? '').trim();
export const list = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(', ');
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');

/** Réduit une photo avant l'envoi : les téléphones produisent des images de plusieurs mégaoctets. */
export async function shrink(file: File, max = 1600): Promise<Blob> {
  if (file.type === 'application/pdf') return file;
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new ApiError('Cette image ne peut pas être lue. Choisissez une photo JPEG ou PNG.');
  }
  const scale = Math.min(1, max / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new ApiError('Cette image ne peut pas être envoyée.'))), 'image/jpeg', 0.85));
}

export const METHODS: Record<string, string> = { CASH: 'Espèces', MOBILE_MONEY: 'Mobile money' };

/** Message court après une action réussie, lu par les lecteurs d'écran. */
@Injectable({ providedIn: 'root' })
export class Toast {
  readonly text = signal('');
  private timer?: ReturnType<typeof setTimeout>;
  show(text: string) {
    clearTimeout(this.timer);
    this.text.set(text);
    this.timer = setTimeout(() => this.text.set(''), 5000);
  }
}

/** Une action à la fois : bloque les doubles clics et garde l'erreur à afficher. */
export class Action {
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  async run(work: () => Promise<unknown>): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    this.error.set(null);
    try {
      await work();
      return true;
    } catch (e) {
      this.error.set(message(e));
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}

export interface Question {
  title: string;
  body?: string;
  action: string;
  danger?: boolean;
  /** Demande un texte obligatoire, avec ce libellé. */
  reason?: string;
  run: (reason: string) => Promise<unknown>;
}

@Injectable({ providedIn: 'root' })
export class Dialogs {
  readonly question = signal<Question | null>(null);
  ask(q: Question) {
    this.question.set(q);
  }
}

/** Fenêtre de confirmation. Elle reste ouverte tant que l'action n'a pas réussi. */
@Component({
  selector: 'app-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog aria-labelledby="dialog-title" (close)="dialogs.question.set(null)" (cancel)="action.busy() && $event.preventDefault()">
      @if (dialogs.question(); as q) {
        <form (submit)="$event.preventDefault(); send(q)">
          <h2 id="dialog-title">{{ q.title }}</h2>
          @if (q.body) {
            <p>{{ q.body }}</p>
          }
          @if (q.reason) {
            <label class="field"
              >{{ q.reason }}<textarea rows="3" maxlength="500" required [value]="text()" (input)="text.set($any($event.target).value)"></textarea>
            </label>
          }
          @if (action.error(); as e) {
            <p class="error" role="alert">{{ e }}</p>
          }
          <div class="row end">
            <button type="button" class="plain" [disabled]="action.busy()" (click)="dialog.close()">Retour</button>
            <button type="submit" [class.danger]="q.danger" [disabled]="action.busy() || (q.reason && !text().trim())">{{ q.action }}</button>
          </div>
        </form>
      }
    </dialog>
  `,
})
export class DialogHost {
  protected readonly dialogs = inject(Dialogs);
  protected readonly action = new Action();
  protected readonly text = signal('');
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    effect(() => {
      const el = this.dialog().nativeElement;
      if (this.dialogs.question()) {
        this.text.set('');
        this.action.error.set(null);
        if (!el.open) el.showModal();
      } else if (el.open) el.close();
    });
  }

  protected async send(q: Question) {
    if (await this.action.run(() => q.run(this.text().trim()))) this.dialog().nativeElement.close();
  }
}

/** Attente ou erreur d'un chargement, avec un nouvel essai. */
@Component({
  selector: 'app-load',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (of().error(); as e) {
      <div class="panel" role="alert">
        <p>{{ text(e) }}</p>
        <button type="button" class="soft" (click)="retry()">Réessayer</button>
      </div>
    } @else if (of().isLoading() && !of().hasValue()) {
      <p class="muted" role="status">Chargement…</p>
    }
  `,
})
export class Load {
  readonly of = input.required<Resource<unknown>>();
  protected readonly text = message;
  protected retry() {
    (this.of() as ResourceRef<unknown>).reload();
  }
}

/** Photo privée, chargée avec le jeton du compte connecté. */
@Component({
  selector: 'app-photo',
  imports: [Load],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-load [of]="blob" />
    @if (url(); as u) {
      <a [href]="u.safe" target="_blank" rel="noopener"><img [src]="u.safe" [alt]="label()" /></a>
    }
  `,
})
export class Photo {
  readonly file = input.required<string>();
  readonly label = input.required<string>();
  private readonly api = inject(Api);
  private readonly sanitizer = inject(DomSanitizer);
  protected readonly blob = resource({ params: () => this.file(), loader: ({ params }) => this.api.file(params) });
  protected readonly url = computed(() => {
    if (!this.blob.hasValue() || !['image/jpeg', 'image/png'].includes(this.blob.value().type)) return null;
    const raw = URL.createObjectURL(this.blob.value());
    return { raw, safe: this.sanitizer.bypassSecurityTrustUrl(raw) };
  });

  constructor() {
    effect((onCleanup) => {
      const raw = this.url()?.raw;
      if (raw) onCleanup(() => URL.revokeObjectURL(raw));
    });
  }
}

const ICONS = {
  search: '<circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/>',
  place: '<path d="M12 21c-5-6-7-9-7-12a7 7 0 0114 0c0 3-2 6-7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  check: '<path d="M5 13l4 4L19 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 20c1-5 15-5 16 0"/>',
  wallet: '<path d="M4 7h16v12H4zM4 7l11-3v3M15 13h5"/>',
  flag: '<path d="M6 21V4h12l-3 4 3 4H6"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  camera: '<path d="M4 8h4l1.5-2h5L16 8h4v11H4z"/><circle cx="12" cy="13" r="3"/>',
  bell: '<path d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15zM10 21h4"/>',
  phone: '<path d="M8 3h8v18H8zM11 18h2"/>',
  mail: '<path d="M4 6h16v12H4zM4 7l8 6 8-6"/>',
  tools: '<path d="M4 9h16v10H4zM9 9V6h6v3M4 13h16"/>',
  MECANICIEN: '<path d="M20 7.5a5 5 0 01-6.5 5L7 19a2.1 2.1 0 01-3-3l6.5-6.5a5 5 0 016-6.5l-3 3 .5 3 3 .5z"/>',
  MENUISIER: '<path d="M3 9l12-3 1 9-2 1-1.5-1.5L11 16l-1.5-1.5L8 16l-1.5-1.5L5 16zM15 6l5-1 1 8-5 2zM18 8.5v3"/>',
  NOUNOU: '<circle cx="12" cy="12" r="8"/><path d="M9 11v.5M15 11v.5M9 15c2 2 4 2 6 0M12 4c-2 1-1 3 .5 2.5"/>',
};

@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[innerHTML]': 'svg()' },
  template: '',
})
export class Icon {
  /** Un métier inconnu reçoit une boîte à outils. */
  readonly name = input.required<string>();
  readonly size = input(20, { transform: numberAttribute });
  private readonly sanitizer = inject(DomSanitizer);
  // Seuls les dessins ci-dessus passent ici, jamais un texte reçu.
  protected readonly svg = computed(() =>
    this.sanitizer.bypassSecurityTrustHtml(
      `<svg width="${this.size()}" height="${this.size()}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[this.name() as keyof typeof ICONS] ?? ICONS.tools}</svg>`,
    ),
  );
}

/** Portrait public, ou initiales. */
@Component({
  selector: 'app-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[style.width.px]': 'size()', '[style.height.px]': 'size()', '[style.font-size.px]': 'size() * 0.38' },
  template: `
    @if (file(); as f) {
      <img [src]="'/api/v1/files/' + f" alt="" />
    } @else {
      {{ initials(name()) }}
    }
  `,
})
export class Avatar {
  readonly name = input.required<string>();
  readonly file = input<string | null>(null);
  readonly size = input(48);
  protected readonly initials = initials;
}

@Component({
  selector: 'app-rating',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="#068380">
      <path d="M12 3l2.7 5.7 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.600 3 1.200-6.200L3 9.500l6.300-.8z" />
    </svg>
    @if (single()) {
      {{ value() }} sur 5
    } @else if (count()) {
      {{ rating(value()) }} ({{ count() }} avis)
    } @else {
      Pas encore d’avis
    }
  `,
})
export class Rating {
  readonly value = input.required<number>();
  readonly count = input.required<number>();
  /** Un seul avis, et non une moyenne. */
  readonly single = input(false);
  protected readonly rating = rating;
}

export interface Choice<T> {
  value: T;
  label: string;
}

/** Boutons à choix unique. */
@Component({
  selector: 'app-choices',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <fieldset>
      <legend [class.hidden]="hideLabel()">{{ label() }}</legend>
      <div class="choices">
        @for (o of options(); track o.value) {
          <button type="button" [attr.aria-pressed]="o.value === value()" (click)="value.set(o.value)">{{ o.label }}</button>
        }
      </div>
    </fieldset>
  `,
})
export class Choices<T> {
  readonly label = input.required<string>();
  readonly hideLabel = input(false, { transform: booleanAttribute });
  readonly options = input.required<readonly Choice<T>[]>();
  readonly value = model.required<T | null>();
}

/** Aujourd'hui, demain, ou une date au choix. */
@Component({
  selector: 'app-day',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <fieldset>
      <legend>{{ label() }}</legend>
      <div class="choices">
        <button type="button" [attr.aria-pressed]="value() === now" (click)="value.set(now)">Aujourd’hui</button>
        <button type="button" [attr.aria-pressed]="value() === next" (click)="value.set(next)">Demain</button>
        <input type="date" aria-label="Autre date" [min]="now" [value]="value() ?? ''" (change)="value.set($any($event.target).value || null)" />
      </div>
    </fieldset>
  `,
})
export class DayField {
  readonly label = input.required<string>();
  readonly value = model.required<string | null>();
  protected readonly now = today();
  protected readonly next = addDays(this.now, 1);
}

/** Photos à joindre, réduites dès leur choix. */
@Component({
  selector: 'app-photos',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="photos">
      @for (p of previews(); track p) {
        <div class="photo">
          <img [src]="p" [alt]="'Photo ' + ($index + 1)" />
          <button type="button" class="soft" [attr.aria-label]="'Retirer la photo ' + ($index + 1)" (click)="remove($index)">Retirer</button>
        </div>
      }
      @if (photos().length < max) {
        <label class="add"
          ><app-icon name="camera" size="24" /> Ajouter une photo<input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            (change)="add($any($event.target))"
        /></label>
      }
    </div>
    @if (action.error(); as e) {
      <p class="error" role="alert">{{ e }}</p>
    }
  `,
})
export class PhotosField {
  readonly photos = model.required<Blob[]>();
  protected readonly max = 5;
  protected readonly action = new Action();
  private readonly sanitizer = inject(DomSanitizer);
  private readonly urls = computed(() => this.photos().map((p) => URL.createObjectURL(p)));
  protected readonly previews = computed(() => this.urls().map((u) => this.sanitizer.bypassSecurityTrustUrl(u)));

  constructor() {
    effect((onCleanup) => {
      const urls = this.urls();
      onCleanup(() => urls.forEach((u) => URL.revokeObjectURL(u)));
    });
  }
  protected add(input: HTMLInputElement) {
    const files = [...(input.files ?? [])];
    input.value = '';
    return this.action.run(async () => {
      for (const f of files.slice(0, this.max - this.photos().length)) {
        const small = await shrink(f);
        this.photos.update((l) => [...l, small]);
      }
    });
  }
  protected remove(i: number) {
    this.photos.update((l) => l.filter((_, k) => k !== i));
  }
}

export interface Position {
  latitude: number | null;
  longitude: number | null;
}

/** Position précise, facultative. Sans elle, la ville suffit. */
@Component({
  selector: 'app-position',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="row">
      @if (value().latitude !== null) {
        <span class="ok"><app-icon name="check" /> Position enregistrée</span>
        <button type="button" class="plain" (click)="value.set({ latitude: null, longitude: null })">Retirer</button>
      } @else {
        <button type="button" class="soft" [disabled]="action.busy()" (click)="find()">
          <app-icon name="place" /> {{ action.busy() ? 'Recherche de votre position…' : 'Utiliser ma position' }}
        </button>
      }
    </div>
    @if (action.error(); as e) {
      <p class="error" role="alert">{{ e }}</p>
    }
  `,
})
export class PositionField {
  readonly value = model.required<Position>();
  protected readonly action = new Action();
  protected find() {
    return this.action.run(async () => {
      const p = await new Promise<GeolocationPosition>((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, { timeout: 15_000 })).catch(() => {
        throw new ApiError('Position introuvable. Autorisez-la dans votre navigateur, ou indiquez seulement votre quartier.');
      });
      this.value.set({ latitude: p.coords.latitude, longitude: p.coords.longitude });
    });
  }
}

/** Les quatre étapes d'une demande. */
@Component({
  selector: 'app-steps',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ol aria-label="Étapes">
      @for (s of names; track s) {
        <li [class.done]="$index + 1 < at()" [attr.aria-current]="$index + 1 === at() ? 'step' : null">
          <span class="dot">
            @if ($index + 1 < at()) {
              <app-icon name="check" size="16" />
            } @else {
              {{ $index + 1 }}
            }</span
          >{{ s }}
        </li>
      }
    </ol>
  `,
})
export class Steps {
  /** De 1 à 4 ; 5 quand tout est fini. */
  readonly at = input.required<number>();
  protected readonly names = ['Demande', 'Devis', 'Mission', 'Paiement'];
}
