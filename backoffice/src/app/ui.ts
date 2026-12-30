import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injectable,
  input,
  Pipe,
  PipeTransform,
  resource,
  Resource,
  ResourceRef,
  signal,
  viewChild,
} from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { Api, message } from './api';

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
export const moment = (iso: string, now = new Date()) => `${day(iso, now)} à ${time.format(new Date(iso)).replace(':', '\u00a0h\u00a0')}`;

@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  transform = (n: number) => money(n);
}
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

export const LEVELS = { STANDARD: 'Standard', ENHANCED: 'Renforcé', PROFESSIONAL: 'Professionnel' };
export const METHODS: Record<string, string> = { CASH: 'Espèces', MOBILE_MONEY: 'Mobile money' };
export const PAYMENTS: Record<string, string> = { PENDING: 'En attente', CONFIRMED: 'Payé', FAILED: 'Échoué', REFUNDED: 'Remboursé' };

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

/** Photo ou justificatif PDF, chargé avec le jeton de l'administrateur. */
@Component({
  selector: 'app-file',
  imports: [Load],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-load [of]="blob" />
    @if (url(); as u) {
      @if (u.pdf) {
        <iframe [src]="u.safe" [title]="label()"></iframe>
      } @else {
        <img [src]="u.safe" [alt]="label()" />
      }
    }
  `,
})
export class FileView {
  readonly file = input.required<string>();
  readonly label = input.required<string>();
  private readonly api = inject(Api);
  private readonly sanitizer = inject(DomSanitizer);
  protected readonly blob = resource({ params: () => this.file(), loader: ({ params }) => this.api.file(params) });
  protected readonly url = computed(() => {
    if (!this.blob.hasValue()) return null;
    const blob = this.blob.value();
    // L'API réencode les images et ne sert que JPEG, PNG ou PDF ; tout autre type est refusé ici aussi.
    if (!['image/jpeg', 'image/png', 'application/pdf'].includes(blob.type)) return null;
    const raw = URL.createObjectURL(blob);
    return { raw, pdf: blob.type === 'application/pdf', safe: this.sanitizer.bypassSecurityTrustResourceUrl(raw) };
  });

  constructor() {
    effect((onCleanup) => {
      const raw = this.url()?.raw;
      if (raw) onCleanup(() => URL.revokeObjectURL(raw));
    });
  }
}
