import { ChangeDetectionStrategy, Component, computed, inject, resource } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Api, Category } from '../api';
import { Lang } from '../lang';
import { Avatar, Icon, Load, MoneyPipe } from '../ui';

@Component({
  imports: [RouterLink, Icon, Load, Avatar, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let t = lang.t();
    <section class="hero">
      <div class="in">
        <div>
          <h1>{{ t.h }}</h1>
          <p>{{ t.hp }}</p>
          <form role="search" (submit)="$event.preventDefault(); search(q.value)">
            <app-icon name="search" size="24" />
            <input #q type="search" maxlength="100" [attr.aria-label]="t.ph" [placeholder]="t.ph" list="metiers" />
            <datalist id="metiers">
              @for (c of trades(); track c.code) {
                <option [value]="lang.trade(c)[0]"></option>
              }
            </datalist>
            <button type="submit">{{ t.ch }}</button>
          </form>
        </div>
        <figure>
          <figcaption>
            <strong>{{ t.d3 }}</strong><span>{{ t.d3p }}</span>
          </figcaption>
          @for (d of sample; track d.name) {
            <div class="quote" [class.on]="$index === 1">
              <app-avatar [name]="d.name" />
              <div>
                <strong>{{ d.name }}</strong>
              </div>
              <strong>{{ d.amount | money }}</strong>
            </div>
          }
          <p class="ok"><app-icon name="check" /> {{ t.d3v }}</p>
        </figure>
      </div>
    </section>

    <section class="band">
      <h2>{{ t.s1 }}</h2>
      <app-load [of]="categories" />
      <div class="trades">
        @for (c of trades(); track c.code) {
          <a routerLink="/recherche" [queryParams]="{ metier: c.code }" [class]="'t' + ($index % 3)">
            <app-icon [name]="c.code" size="104" />
            <strong>{{ lang.trade(c)[0] }}</strong><span>{{ lang.trade(c)[1] }}</span>
          </a>
        }
      </div>
    </section>

    <section class="white">
      <div class="band">
        <h2>{{ t.s2 }}</h2>
        <ol class="how">
          <li>
            <span aria-hidden="true">1</span><strong>{{ t.e1 }}</strong>
            <p>{{ t.e1p }}</p>
          </li>
          <li>
            <span aria-hidden="true">2</span><strong>{{ t.e2 }}</strong>
            <p>{{ t.e2p }}</p>
          </li>
          <li>
            <span aria-hidden="true">3</span><strong>{{ t.e3 }}</strong>
            <p>{{ t.e3p }}</p>
          </li>
        </ol>
      </div>
    </section>

    <section class="band pair">
      <h2>{{ t.s3 }}</h2>
      <div class="trust">
        <div>
          <app-icon name="person" size="40" />
          <div>
            <strong>{{ t.g1 }}</strong>
            <p>{{ t.g1p }}</p>
          </div>
        </div>
        <div>
          <app-icon name="wallet" size="40" />
          <div>
            <strong>{{ t.g2 }}</strong>
            <p>{{ t.g2p }}</p>
          </div>
        </div>
        <div>
          <app-icon name="flag" size="40" />
          <div>
            <strong>{{ t.g3 }}</strong>
            <p>{{ t.g3p }}</p>
          </div>
        </div>
      </div>
    </section>

    @if (!api.me()) {
      <section class="call">
        <div class="band">
          <div>
            <h2>{{ t.s4 }}</h2>
            <p>{{ t.s4p }}</p>
          </div>
          <a class="button white" routerLink="/devenir-prestataire">{{ t.s4b }}</a>
        </div>
      </section>
    }

    <section class="band pair">
      <h2>{{ t.s5 }}</h2>
      <div>
        @for (
          q of [
            [t.q1, t.q1p],
            [t.q2, t.q2p],
            [t.q3, t.q3p],
          ];
          track $index
        ) {
          <details [open]="$first">
            <summary>{{ q[0] }}<app-icon name="plus" size="24" /></summary>
            <p>{{ q[1] }}</p>
          </details>
        }
      </div>
    </section>
  `,
  styleUrl: './home.css',
})
export class HomePage {
  protected readonly lang = inject(Lang);
  protected readonly api = inject(Api);
  private readonly router = inject(Router);
  /** Illustration : aucun prestataire réel. */
  protected readonly sample = [
    { name: 'Ibrahim Hassane', amount: 28000 },
    { name: 'Moussa Abdou', amount: 35000 },
    { name: 'Salif Oumarou', amount: 40000 },
  ];
  protected readonly categories = resource({ loader: () => this.api.get<Category[]>('/categories') });
  protected readonly trades = computed(() => (this.categories.hasValue() ? this.categories.value() : []));

  /** Le nom d'un métier, même incomplet ou sans accent, ouvre ce métier. */
  protected search(text: string) {
    const q = text.trim();
    const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const trade = q.length > 2 && this.trades().find((c) => [c.name, this.lang.trade(c)[0]].some((n) => plain(n).startsWith(plain(q).replace(/s$/, ''))));
    this.router.navigate(['/recherche'], { queryParams: trade ? { metier: trade.code } : { q: q || null } });
  }
}
