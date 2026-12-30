import { ChangeDetectionStrategy, Component, effect, inject, input, linkedSignal, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Api, ApiError, Role } from '../api';
import { home } from '../app.routes';
import { Action, Icon } from '../ui';

const COUNTRIES = [
  ['+227', 'Niger'],
  ['+229', 'Bénin'],
  ['+226', 'Burkina Faso'],
  ['+225', 'Côte d’Ivoire'],
  ['+33', 'France'],
  ['+223', 'Mali'],
  ['+234', 'Nigeria'],
  ['+221', 'Sénégal'],
  ['+228', 'Togo'],
];

/** Connexion et inscription : numéro, code SMS, puis nom et rôle pour un nouveau compte. */
@Component({
  imports: [RouterLink, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="login">
      <div class="brand">
        <img src="logo-blanc.png" alt="" width="320" height="125" />
        <p>{{ role() === 'PROVIDER' ? 'Recevez les demandes de votre quartier et fixez vos propres prix.' : 'Les bons artisans, près de chez vous.' }}</p>
      </div>
      <form class="stack" (submit)="$event.preventDefault(); next()">
        @switch (step()) {
          @case ('phone') {
            <h1>{{ role() === 'PROVIDER' ? 'Devenir prestataire' : 'Entrez votre numéro' }}</h1>
            <div class="phone">
              <label class="field"
                >Pays
                <select (change)="prefix.set($any($event.target).value)">
                  @for (c of countries; track c[0]) {
                    <option [value]="c[0]" [selected]="c[0] === prefix()">{{ c[1] }} {{ c[0] }}</option>
                  }
                </select>
              </label>
              <label class="field"
                >Numéro de téléphone<input
                  type="tel"
                  autocomplete="tel-national"
                  required
                  maxlength="16"
                  placeholder="90 00 00 00"
                  [value]="number()"
                  (input)="number.set($any($event.target).value)"
              /></label>
            </div>
            <p class="muted">Vous recevrez un code par SMS pour confirmer que ce numéro est le vôtre.</p>
          }
          @case ('code') {
            <h1>Entrez le code reçu</h1>
            <p>Envoyé par SMS au {{ prefix() }} {{ number() }}.</p>
            <label class="field"
              >Code à 6 chiffres<input
                class="code"
                inputmode="numeric"
                autocomplete="one-time-code"
                required
                pattern="[0-9]{6}"
                maxlength="6"
                title="6 chiffres"
                [value]="code()"
                (input)="code.set($any($event.target).value)"
            /></label>
          }
          @case ('name') {
            <h1>Créez votre compte</h1>
            <label class="field"
              >Prénom<input autocomplete="given-name" required maxlength="100" [value]="first()" (input)="first.set($any($event.target).value)"
            /></label>
            <label class="field"
              >Nom<input autocomplete="family-name" required maxlength="100" [value]="last()" (input)="last.set($any($event.target).value)"
            /></label>
            <fieldset>
              <legend>Que voulez-vous faire ?</legend>
              <div class="stack">
                <button type="button" class="card" [attr.aria-pressed]="picked() === 'CLIENT'" (click)="picked.set('CLIENT')">
                  <app-icon name="search" size="26" /><span><strong>Trouver un prestataire</strong>Vous avez besoin d’un service</span>
                </button>
                <button type="button" class="card" [attr.aria-pressed]="picked() === 'PROVIDER'" (click)="picked.set('PROVIDER')">
                  <app-icon name="tools" size="26" /><span><strong>Proposer mes services</strong>Vous êtes artisan ou nounou</span>
                </button>
              </div>
            </fieldset>
          }
        }
        @if (action.error(); as e) {
          <p class="error" role="alert">{{ e }}</p>
        }
        <button type="submit" [disabled]="action.busy()">
          {{ step() === 'phone' ? 'Recevoir le code' : step() === 'code' ? 'Se connecter' : 'Créer mon compte' }}
        </button>
        @if (step() === 'code') {
          <button type="button" class="soft" (click)="back()">Changer de numéro</button>
        }
        @if (step() === 'phone' && role() !== 'PROVIDER') {
          <p>Vous êtes artisan ? <a routerLink="/devenir-prestataire">Devenir prestataire</a></p>
        } @else if (step() === 'phone') {
          <p>Vous avez déjà un compte ? Entrez simplement votre numéro.</p>
        }
      </form>
    </div>
  `,
})
export class LoginPage {
  readonly role = input<Role>();
  readonly retour = input<string>();
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  protected readonly countries = COUNTRIES;
  protected readonly action = new Action();
  protected readonly step = signal<'phone' | 'code' | 'name'>('phone');
  protected readonly prefix = signal('+227');
  protected readonly number = signal('');
  protected readonly code = signal('');
  protected readonly first = signal('');
  protected readonly last = signal('');
  protected readonly picked = linkedSignal<Role | undefined>(() => this.role());

  constructor() {
    effect(() => {
      const me = this.api.me();
      if (!me) return;
      const back = this.retour();
      this.router.navigateByUrl(back?.startsWith('/') && !back.startsWith('//') ? back : home(me.role), { replaceUrl: true });
    });
  }

  protected back() {
    this.code.set('');
    this.step.set('phone');
  }

  protected next() {
    return this.action.run(async () => {
      const phone = this.prefix() + this.number().replace(/\D/g, '');
      if (this.step() === 'phone') {
        if (phone.length < 9) throw new ApiError('Entrez votre numéro de téléphone.');
        await this.api.post('/auth/code', { phone });
        this.step.set('code');
        return;
      }
      const role = this.picked();
      const signup = this.step() === 'name';
      if (signup && !role) throw new ApiError('Dites-nous si vous cherchez ou proposez des services.');
      try {
        await this.api.login(phone, this.code(), signup ? { firstName: this.first().trim(), lastName: this.last().trim(), role: role! } : undefined);
      } catch (e) {
        const status = e instanceof ApiError ? e.status : 0;
        // Numéro inconnu : le code est bon, il manque seulement l'identité.
        if (status === 409 && !signup) return this.step.set('name');
        // Code expiré pendant la saisie du nom : il en faut un autre.
        if (status === 400 && signup) this.back();
        throw e;
      }
    });
  }
}
