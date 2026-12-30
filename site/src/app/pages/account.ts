import { ChangeDetectionStrategy, Component, inject, resource, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Api, Notice, User } from '../api';
import { Action, Load, MomentPipe, Position, PositionField, text, Toast } from '../ui';

@Component({
  imports: [PositionField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let u = user();
    <div class="page" style="max-width: 860px">
      <h1>Mon compte</h1>
      <form class="panel" (submit)="$event.preventDefault(); save($event)">
        <div class="two">
          <label class="field">Prénom<input name="firstName" required maxlength="100" autocomplete="given-name" [value]="u.firstName" /></label>
          <label class="field">Nom<input name="lastName" required maxlength="100" autocomplete="family-name" [value]="u.lastName" /></label>
          <label class="field">Quartier<input name="district" maxlength="100" placeholder="Plateau" [value]="u.district ?? ''" /></label>
          <label class="field">Ville<input name="city" required maxlength="100" [value]="u.city ?? 'Niamey'" /></label>
        </div>
        <label class="field"
          >{{ pro() ? 'Adresse de votre atelier' : 'Adresse' }}<input name="address" maxlength="300" placeholder="Rue, repère" [value]="u.address ?? ''"
        /></label>
        @if (pro()) {
          <p class="muted">L’adresse n’est donnée qu’aux clients qui viennent à l’atelier.</p>
        }
        <app-position [(value)]="position" />
        <p class="muted">Téléphone : {{ u.phone }}</p>
        @if (action.error(); as e) {
          <p class="error" role="alert">{{ e }}</p>
        }
        <div class="row between">
          <button type="submit" [disabled]="action.busy()">Enregistrer</button>
          <button type="button" class="outline" (click)="leave()">Se déconnecter</button>
        </div>
      </form>
    </div>
  `,
})
export class AccountPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly toast = inject(Toast);
  protected readonly pro = this.api.isPro;
  protected readonly action = new Action();
  protected readonly user = signal(this.api.me()!);
  protected readonly position = signal<Position>({ latitude: this.user().latitude, longitude: this.user().longitude });

  protected save(e: Event) {
    const f = new FormData(e.target as HTMLFormElement);
    const get = (k: string) => text(f.get(k));
    return this.action.run(async () => {
      const saved = await this.api.put<User>('/me', {
        firstName: get('firstName'),
        lastName: get('lastName'),
        email: this.user().email,
        address: get('address') || null,
        district: get('district') || null,
        city: get('city'),
        ...this.position(),
      });
      this.user.set(saved);
      this.api.me.set(saved);
      this.toast.show('Compte enregistré.');
    });
  }
  protected async leave() {
    await this.router.navigateByUrl('/');
    this.api.logout();
  }
}

@Component({
  imports: [Load, MomentPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page" style="max-width: 860px">
      <h1>Notifications</h1>
      <app-load [of]="notices" />
      @if (notices.hasValue()) {
        @for (n of notices.value(); track n.id) {
          <div class="panel" style="gap: 2px" [style.background]="n.isRead ? null : '#e3f1f0'">
            <h2>{{ n.title }}</h2>
            @if (n.body) {
              <p class="pre">{{ n.body }}</p>
            }
            <p class="muted">{{ n.createdAt | moment }}</p>
          </div>
        } @empty {
          <p class="panel">Aucune notification pour le moment.</p>
        }
      }
    </div>
  `,
})
export class NoticesPage {
  private readonly api = inject(Api);
  protected readonly notices = resource({
    loader: async () => {
      const list = await this.api.get<Notice[]>('/notifications');
      if (list.some((n) => !n.isRead)) await this.api.post('/notifications/read');
      return list;
    },
  });
}
