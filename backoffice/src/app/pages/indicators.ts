import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, resource, signal } from '@angular/core';
import { Api, Indicators } from '../api';
import { Load, NumPipe } from '../ui';

const short = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const month = new Intl.DateTimeFormat('fr-FR', { month: 'long', timeZone: 'UTC' });

/** Haut de l'échelle : un nombre rond, divisible en quatre graduations entières. */
export function scale(max: number): number {
  let step = 1;
  for (let i = 0; step * 4 < max; i++) step = [1, 2, 5][i % 3] * 10 ** Math.floor(i / 3);
  return step * 4;
}

@Component({
  imports: [Load, NumPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <h1>Indicateurs</h1>
      <fieldset>
        <legend>Période</legend>
        <div class="choices">
          @for (p of periods; track p.value) {
            <button type="button" [attr.aria-pressed]="period() === p.value" (click)="period.set(p.value)">{{ p.name }}</button>
          }
        </div>
      </fieldset>
      <app-load [of]="data" />
      @if (data.hasValue()) {
        @let f = data.value().figures;
        <dl class="figures">
          <div>
            <dd>{{ f.activeProviders | num }}</dd>
            <dt>{{ f.activeProviders > 1 ? 'prestataires vérifiés et disponibles' : 'prestataire vérifié et disponible' }} aujourd’hui</dt>
          </div>
          <div>
            <dd>{{ share(f.requestsQuoted, f.requests) }}</dd>
            <dt>des demandes ont reçu un devis</dt>
          </div>
          <div>
            <dd>{{ share(f.requestsBooked, f.requests) }}</dd>
            <dt>des demandes sont devenues une mission</dt>
          </div>
          <div>
            <dd>{{ f.rating === null ? 'Aucune' : (f.rating | num) + ' sur 5' }}</dd>
            <dt>note moyenne ({{ f.reviews }} avis)</dt>
          </div>
        </dl>

        <section class="panel">
          <h2>Missions terminées par {{ period() === 'YEAR' ? 'mois' : 'semaine' }}</h2>
          @if (picked(); as p) {
            <p aria-live="polite">{{ p.name }} : {{ p.missions }} {{ p.missions > 1 ? 'missions' : 'mission' }}</p>
          }
          <div class="chart">
            <div class="axis" aria-hidden="true">
              @for (t of ticks(); track t) {
                <span>{{ t }}</span>
              }
            </div>
            <div class="bars">
              @for (b of bars(); track b.start) {
                <button
                  type="button"
                  [attr.aria-label]="b.name + ', ' + b.missions + ' missions'"
                  [attr.aria-pressed]="b.start === picked()?.start"
                  (click)="chosen.set(b.start)"
                  (mouseenter)="chosen.set(b.start)"
                >
                  <span class="bar" [style.height.%]="b.height"></span><span class="label">{{ b.label }}</span>
                </button>
              }
            </div>
          </div>
        </section>

        <h2>Par métier</h2>
        <div class="table">
          <table>
            <thead>
              <tr>
                <th scope="col">Métier</th>
                <th scope="col" class="num">Missions terminées</th>
                <th scope="col" class="num">Note</th>
                <th scope="col" class="num">Litiges</th>
              </tr>
            </thead>
            <tbody>
              @for (t of data.value().trades; track t.name) {
                <tr>
                  <th scope="row">{{ t.name }}</th>
                  <td class="num">{{ t.missions | num }}</td>
                  <td class="num">{{ t.rating === null ? 'Aucune' : (t.rating | num) }}</td>
                  <td class="num">{{ t.disputes }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </div>
  `,
  styles: `
    .figures {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 24px;
    }
    .figures dd {
      font-size: 34px;
      font-weight: 700;
      line-height: 1.1;
    }
    .figures > div {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .chart {
      display: flex;
      gap: 10px;
    }
    .axis {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      height: 200px;
      margin-top: -10px;
      padding-bottom: 0;
      color: var(--muted);
      font-size: 14px;
      text-align: right;
      height: 220px;
    }
    .bars {
      flex: 1;
      min-width: 0;
      display: flex;
      background: repeating-linear-gradient(var(--line) 0 1px, transparent 1px 50px) top / 100% 201px no-repeat;
    }
    .bars button {
      flex: 1;
      min-width: 0;
      padding: 0;
      background: none;
      display: flex;
      flex-direction: column;
      align-items: center;
      font-weight: 400;
      color: var(--ink);
      border-radius: 4px;
    }
    .bar {
      width: 24px;
      max-width: 70%;
      border-radius: 4px 4px 0 0;
      background: #068380;
      box-sizing: border-box;
    }
    .bars button::before {
      content: '';
      flex: 1;
    }
    .bars button {
      height: 230px;
    }
    .label {
      height: 30px;
      flex: none;
      padding-top: 6px;
      font-size: 14px;
      white-space: nowrap;
    }
    .bars button[aria-pressed='true'] .bar {
      background: var(--ink);
    }
    .bars button[aria-pressed='true'] .label {
      font-weight: 700;
    }
    @media (max-width: 700px) {
      .label {
        font-size: 12px;
        white-space: normal;
        word-spacing: 100vw;
        line-height: 1.1;
      }
    }
  `,
})
export class IndicatorsPage {
  private readonly api = inject(Api);
  protected readonly periods = [
    { value: 'WEEKS', name: '8 dernières semaines' },
    { value: 'MONTH', name: 'Ce mois-ci' },
    { value: 'YEAR', name: 'Cette année' },
  ];
  protected readonly period = signal('WEEKS');
  protected readonly data = resource({
    params: () => ({ period: this.period() }),
    loader: ({ params }) => this.api.get<Indicators>('/admin/indicators', params),
  });

  private readonly top = computed(() => scale(Math.max(1, ...(this.data.hasValue() ? this.data.value().points : []).map((p) => p.missions))));
  protected readonly ticks = computed(() => [4, 3, 2, 1, 0].map((i) => (this.top() / 4) * i));
  protected readonly bars = computed(() =>
    (this.data.hasValue() ? this.data.value().points : []).map((p) => {
      const d = new Date(p.start);
      const monthly = this.period() === 'YEAR';
      return {
        ...p,
        label: monthly ? new Intl.DateTimeFormat('fr-FR', { month: 'short', timeZone: 'UTC' }).format(d) : short.format(d),
        name: monthly ? month.format(d).replace(/^./, (c) => c.toUpperCase()) : `Semaine du ${short.format(d)}`,
        height: (p.missions / this.top()) * 87, // 87 % de 230 px : la zone au-dessus des libellés
      };
    }),
  );
  /** La dernière période est montrée d'abord. */
  protected readonly chosen = linkedSignal(() => this.bars().at(-1)?.start);
  protected readonly picked = computed(() => this.bars().find((b) => b.start === this.chosen()));

  protected share = (part: number, all: number) => (all === 0 ? 'Aucune' : `${Math.round((part / all) * 100)}\u00a0%`);
}
