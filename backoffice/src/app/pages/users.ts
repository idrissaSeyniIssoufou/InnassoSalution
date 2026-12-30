import { ChangeDetectionStrategy, Component, inject, resource, signal } from '@angular/core';
import { Api, Page, UserRow } from '../api';
import { DayPipe, Dialogs, Load, Toast } from '../ui';

@Component({
  imports: [Load, DayPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <h1>Utilisateurs</h1>
      <div class="filters">
        <form class="row" role="search" (submit)="$event.preventDefault(); set({ q: q.value })">
          <label class="field">Nom ou téléphone<input #q type="search" maxlength="100" (search)="set({ q: q.value })" /></label>
          <button type="submit" class="soft" style="align-self: flex-end">Rechercher</button>
        </form>
        <fieldset>
          <legend>Rôle</legend>
          <div class="choices">
            @for (r of roles; track r.value) {
              <button type="button" [attr.aria-pressed]="filter().role === r.value" (click)="set({ role: r.value })">{{ r.name }}</button>
            }
          </div>
        </fieldset>
        <fieldset>
          <legend>État</legend>
          <div class="choices">
            @for (s of statuses; track s.value) {
              <button type="button" [attr.aria-pressed]="filter().status === s.value" (click)="set({ status: s.value })">{{ s.name }}</button>
            }
          </div>
        </fieldset>
      </div>
      <app-load [of]="list" />
      @if (list.hasValue()) {
        @if (!list.value().items.length) {
          <p class="panel">Personne ne correspond à cette recherche.</p>
        } @else {
          <div class="table">
            <table>
              <thead>
                <tr>
                  <th scope="col">Nom</th>
                  <th scope="col">Téléphone</th>
                  <th scope="col">Rôle</th>
                  <th scope="col">Inscription</th>
                  <th scope="col" class="num">Missions</th>
                  <th scope="col">État</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                @for (u of list.value().items; track u.id) {
                  <tr>
                    <th scope="row">{{ u.firstName }} {{ u.lastName }}</th>
                    <td class="nowrap">{{ u.phone }}</td>
                    <td>{{ roleNames[u.role] }}</td>
                    <td class="nowrap">{{ u.createdAt | day }}</td>
                    <td class="num">{{ u.missionsCount }}</td>
                    <td>
                      @if (u.status === 'SUSPENDED') {
                        <span class="tag bad">Suspendu</span>
                      } @else {
                        <span class="tag good">Actif</span>
                      }
                    </td>
                    <td>
                      @if (u.id !== api.me()?.id) {
                        <button type="button" class="soft" [attr.aria-label]="verb(u) + ' ' + u.firstName + ' ' + u.lastName" (click)="toggle(u)">
                          {{ verb(u) }}
                        </button>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
        <div class="row">
          @if (filter().page > 0) {
            <button type="button" class="soft" (click)="set({ page: filter().page - 1 })">Plus récents</button>
          }
          @if (list.value().more) {
            <button type="button" class="soft" (click)="set({ page: filter().page + 1 })">Plus anciens</button>
          }
        </div>
      }
    </div>
  `,
})
export class UsersPage {
  protected readonly api = inject(Api);
  private readonly dialogs = inject(Dialogs);
  private readonly toast = inject(Toast);
  protected readonly roles = [
    { value: '', name: 'Tous' },
    { value: 'CLIENT', name: 'Clients' },
    { value: 'PROVIDER', name: 'Prestataires' },
  ];
  protected readonly statuses = [
    { value: '', name: 'Tous' },
    { value: 'ACTIVE', name: 'Actifs' },
    { value: 'SUSPENDED', name: 'Suspendus' },
  ];
  protected readonly roleNames = { CLIENT: 'Client', PROVIDER: 'Prestataire', ADMIN: 'Administration' };
  protected readonly filter = signal({ q: '', role: '', status: '', page: 0 });
  protected readonly list = resource({ params: () => this.filter(), loader: ({ params }) => this.api.get<Page<UserRow>>('/admin/users', params) });

  protected set(change: Partial<{ q: string; role: string; status: string; page: number }>) {
    this.filter.update((f) => ({ ...f, page: 0, ...change }));
  }
  protected verb = (u: UserRow) => (u.status === 'SUSPENDED' ? 'Réactiver' : 'Suspendre');

  protected toggle(u: UserRow) {
    const back = u.status === 'SUSPENDED';
    this.dialogs.ask({
      title: `${this.verb(u)} ${u.firstName} ${u.lastName}\u00a0?`,
      body: back
        ? 'Ce compte pourra se connecter de nouveau.'
        : 'Ce compte n’aura plus accès à l’application, tout de suite. Ses missions en cours ne sont pas annulées.',
      reason: back ? undefined : 'Motif, gardé dans le journal',
      action: this.verb(u),
      danger: !back,
      run: async (reason) => {
        await this.api.post(`/admin/users/${u.id}/status`, { approved: back, reason: reason || null });
        this.toast.show(back ? 'Compte réactivé.' : 'Compte suspendu.');
        this.list.reload();
      },
    });
  }
}
