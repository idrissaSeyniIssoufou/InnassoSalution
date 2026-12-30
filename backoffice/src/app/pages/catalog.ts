import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, resource, signal } from '@angular/core';
import { Api, ApiError, Catalog, FieldType, Level, Question, Trade } from '../api';
import { Action, LEVELS, Load, Toast } from '../ui';

const EMPTY = { id: 0, code: '', name: '', description: '', verificationLevel: 'STANDARD', active: false, providersCount: 0, fields: [] } as const;

@Component({
  imports: [Load],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="row between">
        <h1>Catalogue des métiers</h1>
        <button type="button" class="soft" (click)="selected.set(0)">Ajouter un métier</button>
      </div>
      <app-load [of]="catalog" />
      @if (catalog.hasValue()) {
        <div class="split">
          <div class="table">
            <table>
              <thead>
                <tr>
                  <th scope="col">Métier</th>
                  <th scope="col">Niveau</th>
                  <th scope="col" class="num">Prestataires</th>
                  <th scope="col">État</th>
                </tr>
              </thead>
              <tbody>
                @for (t of catalog.value().trades; track t.id) {
                  <tr [class.on]="t.id === draft()?.id">
                    <th scope="row">
                      <button type="button" class="link" [attr.aria-pressed]="t.id === draft()?.id" (click)="selected.set(t.id)">{{ t.name }}</button>
                    </th>
                    <td>{{ levels[t.verificationLevel] }}</td>
                    <td class="num">{{ t.providersCount }}</td>
                    <td>
                      <span class="tag" [class.good]="t.active">{{ t.active ? 'Ouvert' : 'Fermé' }}</span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (draft(); as t) {
            <form class="panel" (submit)="$event.preventDefault(); save()">
              <h2>{{ t.id ? saved()?.name : 'Nouveau métier' }}</h2>
              <label class="field">Nom affiché<input required maxlength="150" [value]="t.name" (input)="edit({ name: text($event) })" /></label>
              <label class="field"
                >Description courte<input maxlength="500" [value]="t.description ?? ''" (input)="edit({ description: text($event) })" />
              </label>
              <label class="field"
                >Famille
                <select (change)="edit({ familyId: +text($event) })">
                  @for (f of catalog.value().families; track f.id) {
                    <option [value]="f.id" [selected]="f.id === t.familyId">{{ f.name }}</option>
                  }
                </select>
              </label>
              <fieldset>
                <legend>Niveau de vérification</legend>
                <div class="choices">
                  @for (l of levelKeys; track l) {
                    <button type="button" [attr.aria-pressed]="t.verificationLevel === l" (click)="edit({ verificationLevel: l })">{{ levels[l] }}</button>
                  }
                </div>
              </fieldset>
              <p class="muted">{{ needs[t.verificationLevel] }}</p>
              <label class="check"
                ><input type="checkbox" [checked]="t.active" (change)="edit({ active: $any($event.target).checked })" /> Ouvert aux clients et aux
                prestataires</label
              >

              <h3>Questions posées au client</h3>
              <p class="muted">Elles s’ajoutent au formulaire de demande pour ce métier.</p>
              @for (q of t.fields; track $index; let i = $index) {
                <fieldset class="question stack">
                  <legend>Question {{ i + 1 }}</legend>
                  <label class="field"
                    >Texte de la question<input required maxlength="150" [value]="q.label" (input)="question(i, { label: text($event) })"
                  /></label>
                  <label class="field"
                    >Type de réponse
                    <select (change)="question(i, { type: $any(text($event)) })">
                      @for (k of typeKeys; track k) {
                        <option [value]="k" [selected]="k === q.type">{{ types[k] }}</option>
                      }
                    </select>
                  </label>
                  @if (q.type === 'SELECT') {
                    <label class="field"
                      >Choix proposés, un par ligne<textarea
                        rows="3"
                        required
                        [value]="(q.options ?? []).join('\\n')"
                        (input)="question(i, { options: text($event).split('\\n') })"
                      ></textarea>
                    </label>
                  }
                  <div class="row between">
                    <label class="check"
                      ><input type="checkbox" [checked]="q.required" (change)="question(i, { required: $any($event.target).checked })" /> Réponse
                      obligatoire</label
                    >
                    <button type="button" class="plain" [attr.aria-label]="'Retirer la question ' + (i + 1)" (click)="remove(i)">Retirer</button>
                  </div>
                </fieldset>
              }
              @if (t.fields.length < 20) {
                <button type="button" class="soft" (click)="add()">Ajouter une question</button>
              }
              @if (action.error(); as e) {
                <p class="error" role="alert">{{ e }}</p>
              }
              <button type="submit" [disabled]="action.busy()">Enregistrer</button>
            </form>
          }
        </div>
      }
    </div>
  `,
  styles: `
    .question {
      padding: 14px;
      border: 1px solid var(--line);
      border-radius: 10px;
    }
  `,
})
export class CatalogPage {
  private readonly api = inject(Api);
  private readonly toast = inject(Toast);
  protected readonly action = new Action();
  protected readonly levels = LEVELS;
  protected readonly levelKeys = Object.keys(LEVELS) as Level[];
  protected readonly needs: Record<Level, string> = {
    STANDARD: 'Pièce d’identité.',
    ENHANCED: 'Pièce d’identité, justificatif de domicile, références et entretien.',
    PROFESSIONAL: 'Pièce d’identité, diplôme ou attestation, et entretien.',
  };
  protected readonly types: Record<FieldType, string> = { TEXT: 'Texte', NUMBER: 'Nombre', DATE: 'Date', SELECT: 'Liste de choix', BOOLEAN: 'Oui ou non' };
  protected readonly typeKeys = Object.keys(this.types) as FieldType[];

  protected readonly catalog = resource({ loader: () => this.api.get<Catalog>('/admin/categories') });
  /** 0 = un métier à créer. */
  protected readonly selected = signal<number | null>(null);
  protected readonly saved = computed<Trade | null>(() => {
    if (!this.catalog.hasValue()) return null;
    const { trades, families } = this.catalog.value();
    if (this.selected() === 0) return { ...EMPTY, familyId: families[0].id, fields: [] };
    return trades.find((t) => t.id === this.selected()) ?? trades[0] ?? null;
  });
  protected readonly draft = linkedSignal<Trade | null>(() => this.saved());

  protected text = (e: Event) => (e.target as HTMLInputElement).value;
  protected edit(change: Partial<Trade>) {
    this.draft.update((t) => t && { ...t, ...change });
  }
  protected question(index: number, change: Partial<Question>) {
    this.edit({ fields: this.draft()!.fields.map((q, i) => (i === index ? { ...q, ...change } : q)) });
  }
  protected add() {
    this.edit({ fields: [...this.draft()!.fields, { label: '', type: 'TEXT', required: false, options: null }] });
  }
  protected remove(index: number) {
    this.edit({ fields: this.draft()!.fields.filter((_, i) => i !== index) });
  }

  protected save() {
    const t = this.draft()!;
    const body = {
      ...t,
      fields: t.fields.map((q) => ({ ...q, options: q.type === 'SELECT' ? (q.options ?? []).map((o) => o.trim()).filter(Boolean) : null })),
    };
    return this.action.run(async () => {
      if (!t.name.trim()) throw new ApiError('Donnez un nom à ce métier.');
      const id = t.id || (await this.api.post<{ id: number }>('/admin/categories', body)).id;
      if (t.id) await this.api.put(`/admin/categories/${id}`, body);
      this.toast.show('Catalogue enregistré.');
      this.catalog.set(await this.api.get<Catalog>('/admin/categories'));
      this.selected.set(id);
    });
  }
}
