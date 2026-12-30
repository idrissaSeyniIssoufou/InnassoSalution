import { ChangeDetectionStrategy, Component, computed, effect, inject, resource, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { Api, Category, Notice } from './api';
import { Lang } from './lang';
import { Avatar, DialogHost, Icon, Toast } from './ui';

interface Item {
  path: string;
  name: string;
  /** Sur téléphone. */
  short?: string;
}
const CLIENT: Item[] = [
  { path: '/recherche', name: 'Trouver un artisan', short: 'Trouver' },
  { path: '/demandes', name: 'Mes devis' },
  { path: '/missions', name: 'Mes missions' },
  { path: '/messages', name: 'Messages' },
];
const PRO: Item[] = [
  { path: '/pro', name: 'Demandes' },
  { path: '/missions', name: 'Missions' },
  { path: '/messages', name: 'Messages' },
  { path: '/pro/gains', name: 'Gains' },
  { path: '/pro/profil', name: 'Profil' },
];

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, DialogHost, Avatar, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="skip" href="#contenu" (click)="$event.preventDefault(); main.focus()">Aller au contenu</a>
    <header class="top">
      <a routerLink="/"><img src="logo.png" alt="Groupe Innasso Solution, accueil" width="140" height="55" /></a>
      <nav aria-label="Menu principal">
        @if (api.me()) {
          @for (l of api.isPro() ? pro : client; track l.path) {
            <a [routerLink]="l.path" routerLinkActive="active" ariaCurrentWhenActive="page" [routerLinkActiveOptions]="{ exact: l.path === '/pro' }"
              ><span class="full">{{ l.name }}</span
              ><span class="short">{{ l.short ?? l.name }}</span></a
            >
          }
        } @else {
          <a routerLink="/recherche" routerLinkActive="active">{{ t().n1 }}</a>
          <a routerLink="/devenir-prestataire" routerLinkActive="active">{{ t().n2 }}</a>
          <a routerLink="/aide" routerLinkActive="active">{{ t().n3 }}</a>
        }
      </nav>
      <div class="side">
        @if (atHome()) {
          <div class="langs" role="group" aria-label="Langue, language">
            <button type="button" lang="fr" [attr.aria-pressed]="lang.code() === 'fr'" aria-label="Français" (click)="lang.code.set('fr')">FR</button>
            <button type="button" lang="en" [attr.aria-pressed]="lang.code() === 'en'" aria-label="English" (click)="lang.code.set('en')">EN</button>
          </div>
        }
        @if (api.me(); as me) {
          <a class="bell" routerLink="/notifications" [attr.aria-label]="unread() ? 'Notifications, ' + unread() + ' non lues' : 'Notifications'">
            <app-icon name="bell" size="24" />
            @if (unread()) {
              <span class="count">{{ unread() }}</span>
            }
          </a>
          <a class="me" routerLink="/compte"
            ><span>{{ me.firstName }}</span> <app-avatar [name]="me.firstName + ' ' + me.lastName" [file]="me.avatarFileId" [size]="42"
          /></a>
        } @else if (api.ready() && !api.startError()) {
          <a class="button ink" routerLink="/connexion">{{ t().cx }}</a>
        }
      </div>
    </header>
    <main #main id="contenu" tabindex="-1">
      @if (api.startError(); as e) {
        <div class="page" role="alert">
          <h1>Connexion impossible</h1>
          <p>{{ e }}</p>
          <div><button type="button" (click)="retry()">Réessayer</button></div>
        </div>
      } @else {
        <router-outlet />
      }
    </main>
    @if (atHome()) {
      <footer class="big">
        <div class="cols">
          <div>
            <img src="logo-blanc.png" alt="Groupe Innasso Solution" width="200" height="78" />
            <p>{{ t().sl }}</p>
          </div>
          <div>
            <strong>{{ t().f1 }}</strong>
            @for (c of trades(); track c.code) {
              <a routerLink="/recherche" [queryParams]="{ metier: c.code }">{{ lang.trade(c)[0] }}</a>
            }
          </div>
          @if (!api.me()) {
            <div>
              <strong>{{ t().f2 }}</strong>
              <a routerLink="/devenir-prestataire">{{ t().s4b }}</a>
              <a routerLink="/connexion">{{ t().cx }}</a>
            </div>
          }

          <div>
            <strong>Innasso Solution</strong>
            <a routerLink="/aide">{{ t().f3 }}</a>
            <a routerLink="/conditions">{{ t().f4 }}</a>
          </div>
        </div>
        <div class="end">
          <span>© {{ year }} Groupe Innasso Solution</span><span>{{ t().f5 }}</span>
        </div>
      </footer>
    } @else {
      <footer class="small">
        <span>© {{ year }} Groupe Innasso Solution</span>
        <a routerLink="/aide">Aide et contact</a>
        <a routerLink="/conditions">Conditions et confidentialité</a>
        <span>Niger, prix en FCFA</span>
      </footer>
    }
    <app-dialog />
    <div class="toast" role="status" aria-live="polite" [class.on]="toast.text()">{{ toast.text() }}</div>
  `,
})
export class App {
  protected readonly api = inject(Api);
  protected readonly lang = inject(Lang);
  protected readonly toast = inject(Toast);
  private readonly router = inject(Router);
  protected readonly client = CLIENT;
  protected readonly pro = PRO;
  protected readonly year = new Date().getFullYear();

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: null },
  );
  protected readonly atHome = computed(() => /^\/([?#]|$)/.test(this.url() ?? 'x'));
  protected readonly t = computed(() => this.lang.t());
  private readonly categories = resource({ params: () => this.atHome() || undefined, loader: () => this.api.get<Category[]>('/categories') });
  protected readonly trades = computed(() => (this.categories.hasValue() ? this.categories.value().slice(0, 5) : []));

  // Relevé à chaque changement de page.
  private readonly notices = resource({
    params: () => (this.api.me() && this.url() ? { id: this.api.me()!.id, url: this.url() } : undefined),
    loader: () => this.api.get<Notice[]>('/notifications'),
  });
  protected readonly unread = computed(() =>
    this.api.me() && this.notices.hasValue() && this.url() !== '/notifications' ? this.notices.value().filter((n) => !n.isRead).length : 0,
  );

  constructor() {
    // L'accueil seul est traduit : ailleurs on revient au français.
    effect(() => {
      if (this.url() && !this.atHome()) this.lang.code.set('fr');
      document.documentElement.lang = this.lang.code();
    });
    effect(() => {
      if (!this.api.expired()) return;
      const back = untracked(() => this.router.url);
      this.api.expired.set(false);
      this.toast.show('Reconnectez-vous pour continuer.');
      this.router.navigate(['/connexion'], { queryParams: { retour: back } });
    });
  }

  protected async retry() {
    const url = location.pathname + location.search;
    await this.api.restart();
    if (!this.api.startError()) this.router.navigateByUrl(this.router.parseUrl(url).queryParams['retour'] ?? url);
  }
}
