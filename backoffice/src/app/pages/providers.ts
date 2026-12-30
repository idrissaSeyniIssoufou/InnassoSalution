import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, resource, signal } from '@angular/core';
import { Api, PendingProvider, ProviderDocument } from '../api';
import { Action, DayPipe, Dialogs, FileView, LEVELS, Load, Toast } from '../ui';

const DOCUMENTS: Record<string, string> = {
  ID_CARD: 'Pièce d’identité',
  PROOF_OF_ADDRESS: 'Justificatif de domicile',
  REFERENCE: 'Référence d’une famille',
  DIPLOMA: 'Diplôme',
  CERTIFICATE: 'Attestation professionnelle',
};

@Component({
  imports: [Load, DayPipe, FileView],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <h1>{{ list.hasValue() ? title() : 'Prestataires' }}</h1>
      <app-load [of]="list" />
      @if (list.hasValue()) {
        @if (!rows().length) {
          <p class="panel">Tout est examiné. Les nouveaux dossiers apparaîtront ici.</p>
        } @else {
          <div class="split">
            <div class="table">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Prestataire</th>
                    <th scope="col">Métier</th>
                    <th scope="col">Niveau</th>
                    <th scope="col">Inscrit</th>
                    <th scope="col">État</th>
                  </tr>
                </thead>
                <tbody>
                  @for (p of rows(); track p.id) {
                    <tr [class.on]="p.id === current()?.id">
                      <th scope="row">
                        <button type="button" class="link" [attr.aria-pressed]="p.id === current()?.id" (click)="selected.set(p.id)">
                          {{ p.firstName }} {{ p.lastName }}
                        </button>
                      </th>
                      <td>{{ p.categories }}</td>
                      <td>{{ levels[p.verificationLevel] }}</td>
                      <td class="nowrap">{{ p.createdAt | day }}</td>
                      <td>
                        @if (p.missing.length) {
                          <span class="tag bad">Pièce manquante</span>
                        } @else {
                          <span class="tag wait">À vérifier</span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (current(); as p) {
              <section class="panel" [attr.aria-label]="'Dossier de ' + p.firstName + ' ' + p.lastName">
                <div>
                  <h2>{{ p.firstName }} {{ p.lastName }}</h2>
                  <p class="muted">{{ summary(p) }}</p>
                </div>
                <dl class="facts">
                  <dt>Téléphone</dt>
                  <dd>{{ p.phone }}</dd>
                  <dt>Activité</dt>
                  <dd>{{ p.headline }}</dd>
                  @if (p.bio) {
                    <dt>Présentation</dt>
                    <dd class="pre">{{ p.bio }}</dd>
                  }
                </dl>
                @if (p.missing.length) {
                  <p class="notice">Il manque : {{ p.missing.join(', ') }}.</p>
                }
                <app-load [of]="documents" />
                @if (documents.hasValue()) {
                  @for (d of documents.value(); track d.id) {
                    <div class="stack">
                      <div class="row between">
                        <div>
                          <h3>{{ names[d.documentType] }}</h3>
                          <span class="muted">{{ d.submittedAt | day }}{{ d.status === 'REJECTED' ? ', refusé' : '' }}</span>
                        </div>
                        <button type="button" class="soft" [attr.aria-expanded]="opened() === d.id" (click)="opened.set(opened() === d.id ? null : d.id)">
                          {{ opened() === d.id ? 'Fermer' : 'Ouvrir' }}
                        </button>
                      </div>
                      @if (opened() === d.id) {
                        <app-file [file]="d.fileId" [label]="names[d.documentType]" />
                      }
                    </div>
                  } @empty {
                    <p class="muted">Aucun document envoyé.</p>
                  }
                }
                @if (p.verificationLevel !== 'STANDARD') {
                  <label class="check"
                    ><input type="checkbox" [checked]="interview()" (change)="interview.set($any($event.target).checked)" /> Entretien effectué</label
                  >
                }
                @if (action.error(); as e) {
                  <p class="error" role="alert">{{ e }}</p>
                }
                <div class="row">
                  <button
                    type="button"
                    [disabled]="action.busy() || p.missing.length > 0 || (p.verificationLevel !== 'STANDARD' && !interview())"
                    (click)="approve(p)"
                  >
                    Approuver
                  </button>
                  <button type="button" class="outline" [disabled]="action.busy()" (click)="reject(p)">Rejeter</button>
                </div>
              </section>
            }
          </div>
        }
      }
    </div>
  `,
})
export class ProvidersPage {
  private readonly api = inject(Api);
  private readonly dialogs = inject(Dialogs);
  private readonly toast = inject(Toast);
  protected readonly levels = LEVELS;
  protected readonly names = DOCUMENTS;
  protected readonly action = new Action();

  protected readonly list = resource({ loader: () => this.api.get<PendingProvider[]>('/admin/providers/pending') });
  protected readonly rows = computed(() => (this.list.hasValue() ? this.list.value() : []));
  protected readonly title = computed(() => {
    const n = this.rows().length;
    return n === 0 ? 'Aucun dossier à examiner' : n === 1 ? '1 dossier à examiner' : `${n} dossiers à examiner`;
  });
  protected readonly selected = signal<number | null>(null);
  protected readonly current = computed(() => this.rows().find((p) => p.id === this.selected()) ?? this.rows()[0]);
  private readonly currentId = computed(() => this.current()?.id);
  protected readonly documents = resource({
    params: () => this.currentId(),
    loader: ({ params }) => this.api.get<ProviderDocument[]>(`/admin/providers/${params}/documents`),
  });
  // Tout repart de zéro quand on change de dossier.
  protected readonly opened = linkedSignal<number | undefined, number | null>({ source: this.currentId, computation: () => null });
  protected readonly interview = linkedSignal({ source: this.currentId, computation: () => false });

  protected summary(p: PendingProvider) {
    const years = p.experienceYears === null ? null : `${p.experienceYears} ${p.experienceYears > 1 ? 'ans' : 'an'} d’expérience`;
    return [p.categories, p.district, p.city, years].filter(Boolean).join(', ');
  }

  protected async approve(p: PendingProvider) {
    const reason = this.interview() ? 'Entretien effectué' : null;
    if (await this.action.run(() => this.api.post(`/admin/providers/${p.id}/verification`, { approved: true, reason }))) {
      this.toast.show(`${p.firstName} ${p.lastName} reçoit maintenant les demandes de sa zone.`);
      this.list.reload();
    }
  }

  protected reject(p: PendingProvider) {
    this.dialogs.ask({
      title: `Rejeter le dossier de ${p.firstName} ${p.lastName}\u00a0?`,
      reason: 'Motif, envoyé au prestataire',
      action: 'Rejeter',
      danger: true,
      run: async (reason) => {
        await this.api.post(`/admin/providers/${p.id}/verification`, { approved: false, reason });
        this.toast.show('Dossier rejeté. Le prestataire peut le corriger.');
        this.list.reload();
      },
    });
  }
}
