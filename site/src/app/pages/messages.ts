import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  OnInit,
  resource,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api, Booking, Message, message } from '../api';
import { Action, Avatar, Icon, Load, MomentPipe, Photo, shrink } from '../ui';

/** Une conversation. Recréée à chaque changement de mission. */
@Component({
  selector: 'app-chat',
  imports: [RouterLink, Icon, MomentPipe, Photo],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header>
      <h2>{{ pro() ? booking().clientName : booking().providerName }}</h2>
      <a [routerLink]="['/missions', booking().id]">{{ booking().title }}</a>
    </header>
    <ol #log tabindex="0" aria-label="Messages" aria-live="polite">
      @for (m of messages(); track m.id) {
        <li [class.mine]="m.senderId === api.me()?.id">
          <span class="hidden">{{ m.senderId === api.me()?.id ? 'Vous' : 'Reçu' }}</span>
          @if (m.imageFileId) {
            <app-photo [file]="m.imageFileId" label="Photo de la conversation" />
          }
          @if (m.content) {
            <p class="pre">{{ m.content }}</p>
          }
          <small>{{ m.createdAt | moment }}</small>
        </li>
      } @empty {
        @if (loaded()) {
          <li class="empty muted">Écrivez le premier message.</li>
        }
      }
    </ol>
    @if (action.error() || error(); as e) {
      <p class="error" role="alert">{{ e }}</p>
    }
    @if (booking().status !== 'CANCELLED') {
      <div class="row quick">
        @for (q of pro() ? ['J’arrive', 'J’ai terminé'] : ['D’accord, merci', 'Où êtes-vous ?']; track q) {
          <button type="button" class="soft" [disabled]="action.busy()" (click)="send(q)">{{ q }}</button>
        }
      </div>
      <form (submit)="$event.preventDefault(); send(field.value, field)">
        <label class="pick" title="Envoyer une photo"
          ><app-icon name="camera" size="26" /><span class="hidden">Envoyer une photo</span
          ><input type="file" accept="image/jpeg,image/png,image/webp" [disabled]="action.busy()" (change)="photo($any($event.target))"
        /></label>
        <input #field aria-label="Votre message" placeholder="Votre message" maxlength="2000" autocomplete="off" />
        <button type="submit" [disabled]="action.busy()">Envoyer</button>
      </form>
    }
  `,
  styleUrl: './chat.css',
})
export class Chat implements OnInit {
  readonly booking = input.required<Booking>();
  protected readonly api = inject(Api);
  protected readonly pro = this.api.isPro;
  protected readonly action = new Action();
  protected readonly messages = signal<Message[]>([]);
  protected readonly loaded = signal(false);
  protected readonly error = signal<string | null>(null);
  private readonly log = viewChild.required<ElementRef<HTMLElement>>('log');
  private fetching: Promise<void> | null = null;

  constructor() {
    // En attendant les notifications, on relève les nouveaux messages tant que la page est affichée.
    const timer = setInterval(() => document.visibilityState === 'visible' && this.fetch(), 5000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    effect(() => {
      if (!this.messages().length) return;
      const el = untracked(this.log).nativeElement;
      setTimeout(() => el.scrollTo({ top: el.scrollHeight }));
    });
    // Une photo agrandit la liste quand elle finit de se charger.
    afterNextRender(() => {
      const el = this.log().nativeElement;
      el.addEventListener('load', () => el.scrollTo({ top: el.scrollHeight }), true);
    });
  }
  ngOnInit() {
    this.fetch();
  }

  private get path() {
    return `/bookings/${this.booking().id}/messages`;
  }
  /** Un seul relevé à la fois, pour ne jamais ajouter deux fois le même message. */
  private fetch(): Promise<void> {
    return (this.fetching ??= this.load().finally(() => (this.fetching = null)));
  }
  private async load() {
    try {
      const news = await this.api.get<Message[]>(this.path, { after: this.messages().at(-1)?.id ?? 0 });
      if (news.length) this.messages.update((m) => [...m, ...news]);
      this.loaded.set(true);
      this.error.set(null);
    } catch (e) {
      this.error.set(message(e));
    }
  }
  /** Le relevé en cours a pu partir avant l'envoi : on en refait un ensuite. */
  private async refresh() {
    await this.fetching;
    await this.fetch();
  }

  protected send(value: string, field?: HTMLInputElement) {
    const content = value.trim();
    if (!content) return;
    return this.action.run(async () => {
      await this.api.post(this.path, { content });
      if (field) field.value = '';
      await this.refresh();
    });
  }
  protected photo(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    return this.action.run(async () => {
      await this.api.upload(`${this.path}/photo`, await shrink(file));
      await this.refresh();
    });
  }
}

@Component({
  imports: [RouterLink, Load, Avatar, Chat],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <h1>Messages</h1>
      <app-load [of]="bookings" />
      @if (bookings.hasValue()) {
        @if (!list().length) {
          <p class="panel">Vous pourrez écrire dès qu’une mission est prévue.</p>
        } @else {
          <div class="box" [class.open]="!!id()">
            <nav aria-label="Conversations">
              @for (b of list(); track b.id) {
                <a [routerLink]="['/messages', b.id]" [class.on]="b.id === current()?.id" [attr.aria-current]="b.id === current()?.id ? 'true' : null">
                  <app-avatar [name]="pro() ? b.clientName : b.providerName" />
                  <span
                    ><strong>{{ pro() ? b.clientName : b.providerName }}</strong
                    >{{ b.title }}</span
                  >
                </a>
              }
            </nav>
            @for (b of current() ? [current()!] : []; track b.id) {
              <app-chat [booking]="b" />
            } @empty {
              <p class="pane muted">Cette conversation n’existe plus.</p>
            }
          </div>
          @if (id()) {
            <a class="back" routerLink="/messages">Toutes les conversations</a>
          }
        }
      }
    </div>
  `,
  styleUrl: './messages.css',
})
export class MessagesPage {
  readonly id = input<string>();
  private readonly api = inject(Api);
  protected readonly pro = this.api.isPro;
  protected readonly bookings = resource({ loader: () => this.api.get<Booking[]>('/bookings') });
  protected readonly list = computed(() =>
    (this.bookings.hasValue() ? this.bookings.value() : []).filter((b) => b.status !== 'CANCELLED' || String(b.id) === this.id()),
  );
  protected readonly current = computed(() => (this.id() ? this.list().find((b) => String(b.id) === this.id()) : this.list()[0]));
}
