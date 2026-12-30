import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Api, ApiError } from './api';
import { Action, DialogHost, Toast } from './ui';

@Component({
  selector: 'app-login',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="login">
      <img src="logo-blanc.png" alt="Groupe Innasso Solution" width="200" />
      <form class="panel" (submit)="$event.preventDefault(); sent() ? verify(code.value) : send(phone.value)">
        <h1>Administration</h1>
        <label class="field" [hidden]="sent()"
          >Votre numéro, avec l’indicatif<input #phone type="tel" value="+227 " autocomplete="tel" [required]="!sent()"
        /></label>
        <label class="field" [hidden]="!sent()"
          >Code reçu par SMS<input #code inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" [required]="sent()"
        /></label>
        @if (action.error(); as e) {
          <p class="error" role="alert">{{ e }}</p>
        }
        <button type="submit" [disabled]="action.busy()">{{ sent() ? 'Se connecter' : 'Recevoir le code' }}</button>
        @if (sent()) {
          <button type="button" class="plain" (click)="sent.set(false); code.value = ''">Changer de numéro</button>
        }
      </form>
    </main>
  `,
})
export class Login {
  private readonly api = inject(Api);
  protected readonly action = new Action();
  protected readonly sent = signal(false);
  private phone = '';

  protected send(phone: string) {
    this.phone = phone.replace(/\s/g, '');
    return this.action.run(async () => {
      if (!/^\+[1-9]\d{7,14}$/.test(this.phone)) throw new ApiError('Entrez le numéro complet, par exemple +227 90 00 00 00.');
      await this.api.post('/auth/code', { phone: this.phone });
      this.sent.set(true);
    });
  }
  protected verify(code: string) {
    return this.action.run(() => this.api.login(this.phone, code));
  }
}

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Login, DialogHost],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!api.ready()) {
      <p class="center" role="status">Chargement…</p>
    } @else if (api.startError(); as e) {
      <main class="center" role="alert">
        <p>{{ e }}</p>
        <button type="button" (click)="api.start()">Réessayer</button>
      </main>
    } @else if (api.me(); as me) {
      <a class="skip" href="#contenu" (click)="$event.preventDefault(); main.focus()">Aller au contenu</a>
      <div class="shell">
        <nav aria-label="Administration">
          <img src="logo-blanc.png" alt="Groupe Innasso Solution" width="166" />
          @for (l of links; track l.path) {
            <a [routerLink]="l.path" routerLinkActive="active" ariaCurrentWhenActive="page">{{ l.name }}</a>
          }
          <div class="who">
            <span>{{ me.firstName }} {{ me.lastName }}</span>
            <button type="button" (click)="api.logout()">Se déconnecter</button>
          </div>
        </nav>
        <main #main tabindex="-1"><router-outlet /></main>
      </div>
      <app-dialog />
    } @else {
      <app-login />
    }
    <div class="toast" role="status" aria-live="polite" [class.on]="toast.text()">{{ toast.text() }}</div>
  `,
})
export class App {
  protected readonly api = inject(Api);
  protected readonly toast = inject(Toast);
  protected readonly links = [
    { path: '/prestataires', name: 'Prestataires' },
    { path: '/utilisateurs', name: 'Utilisateurs' },
    { path: '/catalogue', name: 'Catalogue' },
    { path: '/missions', name: 'Demandes et missions' },
    { path: '/litiges', name: 'Litiges' },
    { path: '/paiements', name: 'Paiements' },
    { path: '/indicateurs', name: 'Indicateurs' },
  ];

  constructor() {
    this.api.start();
  }
}
