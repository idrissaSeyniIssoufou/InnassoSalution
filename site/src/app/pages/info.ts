import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../ui';

/** Coordonnées affichées sur la page d'aide. À compléter avant la mise en ligne. */
const CONTACT = { phone: '[numéro à compléter]', email: '[adresse à compléter]', address: '[adresse à Niamey à compléter]' };

@Component({
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <h1>Comment pouvons-nous vous aider ?</h1>
      <div class="split">
        <div>
          @for (q of questions; track q[0]) {
            <details [open]="$first">
              <summary>{{ q[0] }}<app-icon name="plus" size="24" /></summary>
              <p>{{ q[1] }}</p>
            </details>
          }
        </div>
        <aside class="panel">
          <h2>Nous contacter</h2>
          <p class="line">
            <app-icon name="phone" /><span><strong>Téléphone</strong><br />{{ contact.phone }}</span>
          </p>
          <p class="line">
            <app-icon name="mail" /><span><strong>E-mail</strong><br />{{ contact.email }}</span>
          </p>
          <p class="line">
            <app-icon name="place" /><span><strong>Adresse</strong><br />{{ contact.address }}</span>
          </p>
        </aside>
      </div>
    </div>
  `,
})
export class HelpPage {
  protected readonly contact = CONTACT;
  protected readonly questions = [
    [
      'Comment accepter un devis ?',
      'Ouvrez « Mes devis », comparez les offres, puis appuyez sur « Accepter ce devis ». Le prestataire est prévenu tout de suite.',
    ],
    ['Quand dois-je payer ?', 'À la fin du travail, par mobile money ou en espèces.'],
    ['Le travail est mal fait, que faire ?', 'Ouvrez la mission, puis « Signaler un problème ». Notre équipe contacte les deux personnes.'],
    [
      'Comment les prestataires sont-ils vérifiés ?',
      'Notre équipe contrôle leur pièce d’identité. Pour les nounous, elle demande aussi un justificatif de domicile et des références.',
    ],
    [
      'Comment devenir prestataire ?',
      'Créez votre profil et ajoutez vos justificatifs. Vous recevez les demandes de votre zone dès que notre équipe a validé votre dossier.',
    ],
  ];
}

/** Plan des maquettes : le texte définitif doit être écrit et validé par un juriste. */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div>
        <h1>Conditions et confidentialité</h1>
        <p class="muted">[Texte à compléter et à faire valider par un juriste]</p>
      </div>
      <div class="two" style="gap: 28px 56px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr))">
        @for (s of sections; track s[0]) {
          <section>
            <h2>{{ s[0] }}</h2>
            <p>{{ s[1] }}</p>
          </section>
        }
      </div>
    </div>
  `,
})
export class LegalPage {
  protected readonly sections = [
    ['Notre rôle', 'Nous mettons en relation des clients et des prestataires indépendants.'],
    ['Vos données', 'Numéro de téléphone, adresse et messages servent au bon déroulement des missions.'],
    ['Prix et commission', 'Le client paie le prix du devis. La commission est déduite de la part du prestataire.'],
    ['Pièces d’identité', 'Seule l’équipe de vérification y a accès, jamais les clients.'],
    ['Annulation et litige', '[Délais et remboursements à définir]'],
    ['Vos droits', '[Durée de conservation, accès et suppression à définir]'],
  ];
}

@Component({
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <h1>Cette page n’existe pas</h1>
      <p>L’adresse a peut-être changé.</p>
      <div><a class="button" routerLink="/">Retour à l’accueil</a></div>
    </div>
  `,
})
export class NotFoundPage {}
